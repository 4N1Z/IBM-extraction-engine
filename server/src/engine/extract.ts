/**
 * Extraction. Reading 1 is Granite on Docling's structure (or the offline
 * reader when watsonx is not configured). Reading 2, on digital pages, is the
 * deterministic reader on the PDF's own text layer. Every value is tied back to
 * the page: if its source text cannot be found there, the value is dropped.
 */
import { config, watsonxEnabled } from "../config.js";
import { docText, squash, type Cell, type ParsedPage } from "./layout.js";
import { normalize } from "./normalize.js";
import { readDoc, type DocRead, type RawRead } from "./reader.js";
import {
  ModelReply, SPECS, emptyField, replyJsonSchema,
  type DocType, type Evidence, type ExtractedDoc, type Field, type FieldMap, type FieldSpec, type FieldValue,
} from "./schemas.js";
import { chat, parseJson } from "./watsonx.js";

export interface ExtractLog {
  doc: DocType;
  reader: string;
  model?: string;
  ms: number;
  attempts: number;
  error?: string;
}

/* ---------- Granite ---------- */

function prompt(type: DocType, text: string, error?: string): string {
  const spec = SPECS[type];
  const fields = spec.header.map((f) => `- ${f.key}: ${f.label}${f.kind === "number" ? " (number)" : f.kind === "list" ? " (list of strings)" : ""}`).join("\n");
  const HINTS: Record<string, string> = {
    carton_marks: " (the short shipping-mark code printed in the Marks column of that row, e.g. ABC/XYZ/01; null if the row has none)",
    line_no: " (the serial number in the first column)",
    description: " (the goods description only, without the serial number)",
  };
  const items = spec.line.map((f) => `- ${f.key}: ${f.label}${f.kind === "number" ? " (number)" : ""}${HINTS[f.key] ?? ""}`).join("\n");
  return [
    `Extract the fields of this ${spec.title.toLowerCase()} from the document text below.`,
    `Table rows are written with cells separated by " | ".`,
    ``,
    `Header fields ("fields"):`,
    fields,
    ``,
    `One entry in "items" per ${spec.lineLabel.toLowerCase()} row:`,
    items,
    ``,
    `Rules:`,
    `- For every field return {"value": ..., "source": ...}.`,
    `- "source" is the exact text copied from the document that the value came from. Copy it character for character.`,
    `- Numbers are plain numbers: no thousands separators, currency or units (5,000 CTN -> 5000).`,
    `- Dates and codes exactly as printed.`,
    `- If a field is not in the document, use {"value": null, "source": null}. Never guess or calculate a value.`,
    `- Reply with one JSON object {"fields": {...}, "items": [...]} and nothing else.`,
    error ? `\nYour previous reply was invalid: ${error}. Fix it.` : "",
    ``,
    `DOCUMENT TEXT:`,
    text,
  ].join("\n");
}

async function graniteRead(type: DocType, pages: ParsedPage[]): Promise<{ reply: ModelReply; model: string; attempts: number; ms: number }> {
  const text = docText(pages);
  let error: string | undefined;
  let total = 0;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { text: out, model, ms } = await chat(
      [
        { role: "system", content: "You are a careful trade-document data extraction engine. You reply with JSON only." },
        { role: "user", content: prompt(type, text, error) },
      ],
      { json: replyJsonSchema(type), maxTokens: 6000 },
    );
    total += ms;
    try {
      const parsed = ModelReply.safeParse(parseJson(out));
      if (parsed.success) return { reply: parsed.data, model, attempts: attempt, ms: total };
      error = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch (e) {
      error = (e as Error).message;
    }
  }
  throw new Error(`Granite reply failed validation twice: ${error}`);
}

/* ---------- evidence ---------- */

function displayForms(kind: FieldSpec["kind"], value: FieldValue): string[] {
  if (value === null) return [];
  if (kind === "number") {
    const n = Number(value);
    return [n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), n.toLocaleString("en-US"), String(n), n.toFixed(2)];
  }
  if (Array.isArray(value)) return value;
  if (kind === "date" && typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
    const dd = String(d).padStart(2, "0"), mm = String(m).padStart(2, "0");
    return [`${dd} ${mon} ${y}`, `${d} ${mon} ${y}`, `${dd}/${mm}/${y}`, `${dd}.${mm}.${y}`, `${dd}-${mon}-${y}`, `${mon} ${d}, ${y}`, value];
  }
  return [String(value)];
}

/** The model often quotes "Label | value"; try the parts that hold the value, longest first. */
function sourceParts(kind: FieldSpec["kind"], value: FieldValue, source: string | null): string[] {
  if (!source) return [];
  const parts = source.split(/\s*\|\s*/).filter(Boolean);
  const holding = parts.filter((p) => {
    const n = normalize(kind, p);
    return n !== null && JSON.stringify(n) === JSON.stringify(value);
  });
  return [...holding, source, ...parts.sort((a, b) => b.length - a.length)];
}

/** Find text on the pages; returns the tightest cell (or the part of it) that contains it. */
function locate(pages: ParsedPage[], needles: string[], rowHint?: { page: number; y: number }): Evidence | null {
  const tries = needles.filter(Boolean).map((n) => ({ n, s: squash(n) })).filter((x) => x.s.length >= 1);
  const pool: { cell: Cell; page: number }[] = pages.flatMap((p) => p.cells.map((cell) => ({ cell, page: p.page })));
  const near = (c: { cell: Cell; page: number }) => (rowHint && c.page === rowHint.page ? Math.abs((c.cell.bbox[1] + c.cell.bbox[3]) / 2 - rowHint.y) : 1e6);
  for (const t of tries) {
    const exact = pool.filter((c) => squash(c.cell.text) === t.s).sort((a, b) => near(a) - near(b));
    if (exact.length && (!rowHint || near(exact[0]) < 6 || t.s.length > 6)) return { page: exact[0].page, text: exact[0].cell.text, bbox: exact[0].cell.bbox };
    if (t.s.length < 3) continue;
    const contains = pool.filter((c) => squash(c.cell.text).includes(t.s)).sort((a, b) => near(a) - near(b) || a.cell.text.length - b.cell.text.length);
    if (contains.length) {
      const { cell, page } = contains[0];
      const lower = cell.text.toLowerCase();
      const at = lower.indexOf(t.n.toLowerCase());
      let bbox = cell.bbox;
      if (at >= 0) {
        const w = cell.bbox[2] - cell.bbox[0];
        bbox = [cell.bbox[0] + (w * at) / cell.text.length, cell.bbox[1], cell.bbox[0] + (w * (at + t.n.length)) / cell.text.length, cell.bbox[3]];
      }
      return { page, text: cell.text, bbox };
    }
  }
  return null;
}

/* ---------- assembling fields ---------- */

function fromRaw(spec: FieldSpec, r: RawRead | null | undefined): { value: FieldValue; raw: string | null; evidence: Evidence | null } {
  if (!r) return { value: null, raw: null, evidence: null };
  return { value: normalize(spec.kind, r.raw), raw: r.raw, evidence: { page: r.page, text: r.raw, bbox: r.bbox } };
}

function buildField(
  spec: FieldSpec,
  primary: { value: unknown; source: string | null | undefined } | null,
  primaryBy: string,
  pages: ParsedPage[],
  second: RawRead | null | undefined,
  secondBy: string | null,
  rowHint?: { page: number; y: number },
): Field {
  const f = emptyField();
  const value = primary ? normalize(spec.kind, primary.value) : null;
  const source = primary?.source ?? null;
  let evidence: Evidence | null = null;
  if (value !== null) {
    evidence = locate(pages, [...displayForms(spec.kind, value), ...sourceParts(spec.kind, value, source)], rowHint);
  }
  if (value !== null && !evidence) {
    // never let the model invent a value
    f.flags.push(`Granite returned "${source ?? String(value)}" but that text is not on the page; value removed`);
    f.readings.push({ by: primaryBy, value });
    f.value = null;
  } else {
    f.value = value;
    f.raw = source && source.length < 120 ? source : value === null ? null : Array.isArray(value) ? value.join(", ") : String(value);
    f.evidence = evidence;
    f.readings.push({ by: primaryBy, value });
  }
  if (secondBy) f.readings.push({ by: secondBy, value: second ? normalize(spec.kind, second.raw) : null });
  return f;
}

function fieldsFromRead(type: DocType, read: DocRead, by: string, second: DocRead | null, secondBy: string | null): { header: FieldMap; lines: FieldMap[] } {
  const spec = SPECS[type];
  const header: FieldMap = {};
  for (const s of spec.header) {
    const a = fromRaw(s, read.header[s.key]);
    const f = emptyField();
    Object.assign(f, a);
    f.readings.push({ by, value: a.value });
    if (secondBy) f.readings.push({ by: secondBy, value: second?.header[s.key] ? normalize(s.kind, second.header[s.key]!.raw) : null });
    header[s.key] = f;
  }
  const lines = read.lines.map((l, i) => {
    const m: FieldMap = {};
    for (const s of spec.line) {
      const a = fromRaw(s, l[s.key]);
      const f = emptyField();
      Object.assign(f, a);
      f.readings.push({ by, value: a.value });
      if (secondBy) f.readings.push({ by: secondBy, value: second?.lines[i]?.[s.key] ? normalize(s.kind, second.lines[i][s.key]!.raw) : null });
      m[s.key] = f;
    }
    return m;
  });
  return { header, lines };
}

export async function extractDoc(
  type: DocType,
  pageNos: number[],
  primaryPages: ParsedPage[],
  textLayerPages: ParsedPage[],
  parser: "docling" | "text-layer",
): Promise<{ doc: Omit<ExtractedDoc, "method">; log: ExtractLog }> {
  const t0 = Date.now();
  const spec = SPECS[type];
  const pages = primaryPages.filter((p) => pageNos.includes(p.page));
  const layer = textLayerPages.filter((p) => pageNos.includes(p.page) && p.quality >= 1);
  const notes: string[] = [];
  // the second reading only exists where the PDF has its own text layer
  const second = layer.length ? readDoc(type, layer) : null;
  const secondBy = layer.length && (watsonxEnabled() || parser === "docling") ? "text-layer" : null;

  let header: FieldMap = {};
  let lines: FieldMap[] = [];
  const log: ExtractLog = { doc: type, reader: "", ms: 0, attempts: 0 };

  if (watsonxEnabled()) {
    try {
      const { reply, model, attempts, ms } = await graniteRead(type, pages);
      log.reader = "granite";
      log.model = model;
      log.attempts = attempts;
      for (const s of spec.header) {
        const r = reply.fields[s.key];
        header[s.key] = buildField(s, r ? { value: r.value ?? null, source: r.source } : null, "granite", pages, second?.header[s.key], secondBy);
      }
      const anchorKey = type === "bill_of_lading" ? "container_no" : "description";
      for (const item of reply.items) {
        // OCR on scans often merges the "No." column into the description ("2 Areca Leaf …")
        const d = item.description?.value;
        const m = typeof d === "string" ? d.match(/^(\d{1,3})[\s.)]+(.+)$/) : null;
        if (m && (item.line_no?.value === null || item.line_no?.value === undefined || Number(item.line_no.value) === Number(m[1]))) {
          item.description = { ...item.description, value: m[2] };
          item.line_no = { value: Number(m[1]), source: m[1] };
        }
      }
      lines = reply.items.map((item, i) => {
        const anchor = item[anchorKey];
        const ev = anchor?.value ? locate(pages, [String(anchor.source ?? anchor.value), String(anchor.value)]) : null;
        const hint = ev?.bbox ? { page: ev.page, y: (ev.bbox[1] + ev.bbox[3]) / 2 } : undefined;
        // match the text-layer row by the anchor, not by position
        const sIdx = second?.lines.findIndex((l) => l[anchorKey] && anchor?.value && squash(l[anchorKey]!.raw) === squash(String(anchor.value))) ?? -1;
        const sLine = second?.lines[sIdx >= 0 ? sIdx : i];
        const m: FieldMap = {};
        for (const s of spec.line) {
          const r = item[s.key];
          m[s.key] = buildField(s, r ? { value: r.value ?? null, source: r.source } : null, "granite", pages, sLine?.[s.key], secondBy, hint);
        }
        return m;
      });
      log.ms = ms;
    } catch (e) {
      log.error = (e as Error).message;
      notes.push(`Granite extraction failed (${log.error}); fell back to the deterministic reader.`);
    }
  }
  if (!log.reader) {
    const read = readDoc(type, pages);
    const sameSource = parser === "text-layer";
    ({ header, lines } = fieldsFromRead(type, read, parser === "docling" ? "docling-reader" : "text-layer", sameSource ? null : second, sameSource ? null : secondBy));
    log.reader = parser === "docling" ? "docling-reader" : "text-layer";
    log.ms = Date.now() - t0;
  }
  return { doc: { id: type, type, pages: pageNos, header, lines, status: "review", notes }, log };
}

export { config };
