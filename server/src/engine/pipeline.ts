/**
 * Runs the stages in a straight line and logs each step:
 * ingest -> classify -> extract -> validate -> confidence -> vision fallback -> decide.
 * Clean files go straight out as JSON; everything else waits for a person.
 */
import fs from "node:fs";
import path from "node:path";
import { config, doclingEnabled, watsonxConfigured, watsonxEnabled, watsonxOutage } from "../config.js";
import { fileDir, getFile, saveFile } from "../store.js";
import * as audit from "./audit.js";
import { classify } from "./classify.js";
import { scoreDoc } from "./confidence.js";
import { extractDoc } from "./extract.js";
import { needsFallback, visionFallback } from "./fallback.js";
import { ingest } from "./ingest.js";
import type { ParsedPage } from "./layout.js";
import { normalize } from "./normalize.js";
import { runRules, type RuleResult } from "./rules.js";
import { DOC_TYPES, SPECS, emptyField, type DocType, type ExtractedDoc, type FieldMap, type FieldValue } from "./schemas.js";

export type StageKey = "ingest" | "classify" | "extract" | "validate" | "fallback";
export interface Stage {
  key: StageKey;
  label: string;
  status: "pending" | "running" | "done" | "skipped" | "error";
  ms: number | null;
  detail: string;
}

export interface FileState {
  id: string;
  name: string;
  sha256: string;
  status: "processing" | "review" | "approved" | "failed";
  route: "straight-through" | "review" | null;
  reasons: string[];
  stages: Stage[];
  engine: { parser: string; reader: string; model: string | null; visionModel: string | null; watsonx: boolean; docling: boolean };
  pages: { page: number; width: number; height: number; quality: number; label: string; method: string }[];
  docs: ExtractedDoc[];
  rules: RuleResult[];
  output: unknown | null;
  outputHash: string | null;
  approval: { by: string; at: string; override: string | null } | null;
  error: string | null;
  /** True when the file is not a shipment bundle at all (nothing to validate). */
  rejected?: boolean;
  /** Set when this run replays a recorded run (demo backup). */
  replayOf?: { snapshot: string; recordedAt: string } | null;
  startedAt: string;
  totalMs: number | null;
  /** Parsed pages are kept so corrections can re-score without re-parsing. */
  _pages?: ParsedPage[];
}

const STAGES: [StageKey, string][] = [
  ["ingest", "Ingest"],
  ["classify", "Classify"],
  ["extract", "Extract"],
  ["validate", "Validate"],
  ["fallback", "Vision check"],
];

export function newState(id: string, name: string, sha256: string): FileState {
  return {
    id, name, sha256, status: "processing", route: null, reasons: [],
    stages: STAGES.map(([key, label]) => ({ key, label, status: "pending", ms: null, detail: "" })),
    engine: {
      parser: doclingEnabled() ? "Docling for IBM watsonx" : "PDF text layer",
      reader: watsonxEnabled() ? config.watsonx.model : "Deterministic reader",
      model: watsonxEnabled() ? config.watsonx.model : null,
      visionModel: watsonxEnabled() ? config.watsonx.visionModel : null,
      watsonx: watsonxEnabled(), docling: doclingEnabled(),
    },
    pages: [], docs: [], rules: [], output: null, outputHash: null, approval: null, error: null,
    startedAt: new Date().toISOString(), totalMs: null,
  };
}

const persist = (s: FileState) => saveFile(s.id, s.name, s.sha256, s.status, { ...s, _pages: undefined });

async function stage<T>(s: FileState, key: StageKey, fn: (st: Stage) => Promise<T>): Promise<T> {
  const st = s.stages.find((x) => x.key === key)!;
  st.status = "running";
  persist(s);
  const t0 = Date.now();
  try {
    const out = await fn(st);
    st.ms = Date.now() - t0;
    if (st.status === "running") st.status = "done";
    persist(s);
    return out;
  } catch (e) {
    st.ms = Date.now() - t0;
    st.status = "error";
    st.detail = (e as Error).message;
    throw e;
  }
}

/** Values only, for the audit log and the output. */
export function values(doc: ExtractedDoc) {
  const v = (m: FieldMap) => Object.fromEntries(Object.entries(m).map(([k, f]) => [k, f.value]));
  return { header: v(doc.header), lines: doc.lines.map(v) };
}

export function buildOutput(s: Pick<FileState, "id" | "sha256" | "docs" | "rules" | "approval" | "name">) {
  const documents: Record<string, unknown> = {};
  for (const d of s.docs) {
    const { header, lines } = values(d);
    documents[d.type] = { pages: d.pages, ...header, [SPECS[d.type].lineKey]: lines };
  }
  return {
    schema: "revaik.trade-shipment.v1",
    file: { id: s.id, name: s.name, sha256: s.sha256 },
    documents,
    checks: s.rules.map((r) => ({ id: r.id, name: r.name, outcome: r.outcome, severity: r.severity, message: r.message })),
    approval: s.approval ? { by: s.approval.by, override_reason: s.approval.override } : null,
  };
}

export function rescore(s: FileState) {
  const byType = Object.fromEntries(s.docs.map((d) => [d.type, d])) as Partial<Record<DocType, ExtractedDoc>>;
  s.rules = runRules(byType);
  const pages = s._pages ?? [];
  for (const d of s.docs) scoreDoc(d, s.rules, pages);
}

export function decide(s: FileState) {
  const reasons: string[] = [];
  const errors = s.rules.filter((r) => r.outcome === "fail" && r.severity === "error");
  if (errors.length) reasons.push(`${errors.map((r) => r.id).join(", ")} failed`);
  const review = s.docs.flatMap((d) => [...Object.values(d.header), ...d.lines.flatMap((l) => Object.values(l))]).filter((f) => f.status === "review").length;
  if (review) reasons.push(`${review} field${review > 1 ? "s" : ""} below ${config.confidence.accept} confidence`);
  const missing = DOC_TYPES.filter((t) => !s.docs.find((d) => d.type === t));
  if (missing.length) reasons.push(`missing: ${missing.map((t) => SPECS[t].title.toLowerCase()).join(", ")}`);
  s.reasons = reasons;
  s.route = reasons.length ? "review" : "straight-through";
}

export async function processFile(id: string): Promise<FileState> {
  const row = getFile(id)!;
  const s: FileState = JSON.parse(row.state);
  const t0 = Date.now();
  const pdfPath = path.join(fileDir(id), "original.pdf");
  const pdf = fs.readFileSync(pdfPath);
  try {
    const ing = await stage(s, "ingest", async (st) => {
      const r = await ingest(pdf, s.name);
      st.detail = `${r.pageCount} pages · ${r.parserNote}`;
      return r;
    });
    s._pages = ing.primary;
    s.engine.parser = ing.parserNote;
    s.pages = ing.primary.map((p) => ({ page: p.page, width: p.width, height: p.height, quality: p.quality, label: "", method: "" }));
    fs.writeFileSync(path.join(fileDir(id), "parsed.json"), JSON.stringify({ primary: ing.primary, textLayer: ing.textLayer }));
    audit.log(id, "engine", "file.parsed", {
      target: s.name,
      after: { pages: ing.pageCount, parser: ing.parserNote, ms: s.stages[0].ms, scanned_pages: ing.primary.filter((p) => p.quality < 1).map((p) => p.page) },
    });

    const cls = await stage(s, "classify", async (st) => {
      const r = await classify(ing.primary);
      st.detail = r.docs.map((d) => `${SPECS[d.type].short} p${d.pages.join(",")}`).join(" · ");
      return r;
    });
    for (const l of cls.labels) {
      const p = s.pages.find((x) => x.page === l.page)!;
      p.label = l.label;
      p.method = l.method;
    }
    for (const d of cls.docs) audit.log(id, "engine", "doc.classified", { target: d.type, after: { pages: d.pages, method: d.method } });

    await stage(s, "extract", async (st) => {
      const results = await Promise.all(cls.docs.map((g) => extractDoc(g.type, g.pages, ing.primary, ing.textLayer, ing.parser)));
      s.docs = results.map((r, i) => ({ ...r.doc, method: cls.docs[i].method }));
      const n = s.docs.reduce((a, d) => a + Object.keys(d.header).length + d.lines.reduce((b, l) => b + Object.keys(l).length, 0), 0);
      const READER_NAMES: Record<string, string> = { "docling-reader": "Deterministic reader on Docling", "text-layer": "Deterministic reader on PDF text" };
      const readers = [...new Set(results.map((r) => r.log.model ?? READER_NAMES[r.log.reader] ?? r.log.reader))];
      s.engine.reader = readers.join(", ");
      st.detail = `${n} fields · ${readers.join(", ")}`;
      if (watsonxConfigured() && results.some((r) => r.log.reader !== "granite")) {
        // say plainly that Granite did not do this run
        s.engine.reader = `${readers.join(", ")} (Granite unavailable: ${watsonxOutage.reason || "watsonx.ai error"})`;
        s.engine.model = null;
        s.engine.visionModel = null;
        s.engine.watsonx = false;
        st.detail += ` · Granite unavailable (${watsonxOutage.reason || "watsonx.ai error"})`;
      }
      for (const r of results) {
        const d = s.docs.find((x) => x.type === r.log.doc)!;
        audit.log(id, "engine", "field.extracted", {
          target: d.type,
          after: { reader: r.log.model ?? r.log.reader, attempts: r.log.attempts, ms: r.log.ms, values: values(d) },
          reason: r.log.error ?? undefined,
        });
      }
    });

    // a file that is not a shipment bundle stops here, with a plain explanation
    const filled = s.docs.reduce((a, d) => a + Object.values(d.header).filter((f) => f.value !== null).length + d.lines.reduce((b, l) => b + Object.values(l).filter((f) => f.value !== null).length, 0), 0);
    if (!s.docs.length || filled < 10) {
      const found = s.pages.filter((p) => p.label !== "other").length;
      throw Object.assign(
        new Error(
          `This doesn't look like a shipment bundle. ${s.pages.length} pages read; ${found ? `${found} looked like trade documents but only ${filled} fields could be filled` : "none of them is a commercial invoice, packing list or bill of lading"}. ` +
            `Upload one PDF with the invoice, packing list and bill of lading of a single shipment.`,
        ),
        { rejected: true },
      );
    }

    await stage(s, "validate", async (st) => {
      rescore(s);
      const fails = s.rules.filter((r) => r.outcome !== "pass");
      st.detail = fails.length ? `${fails.map((r) => r.id).join(", ")} flagged` : "11 of 11 pass";
    });

    await stage(s, "fallback", async (st) => {
      const quality = new Map(ing.primary.map((p) => [p.page, p.quality]));
      const todo = s.docs.filter((d) => needsFallback(d, quality).keys.length && needsFallback(d, quality).pages.length);
      if (!watsonxEnabled() || !todo.length) {
        st.status = "skipped";
        st.detail = !todo.length ? "No low-confidence fields" : watsonxConfigured() ? `Skipped: ${watsonxOutage.reason || "watsonx.ai unavailable"}` : "watsonx not configured";
        return;
      }
      const logs = await Promise.all(todo.map((d) => visionFallback(pdf, d, quality)));
      for (const l of logs) if (l) audit.log(id, "engine", "fallback.run", { target: l.doc, after: l, reason: l.error });
      rescore(s);
      const done = logs.filter(Boolean);
      st.detail = `${done.reduce((a, l) => a + (l?.fields ?? 0), 0)} fields re-read · ${done.reduce((a, l) => a + (l?.disagreed ?? 0), 0)} disagree`;
    });

    for (const r of s.rules.filter((x) => x.outcome !== "pass"))
      audit.log(id, "engine", "rule.failed", { target: r.id, after: { severity: r.severity, outcome: r.outcome, message: r.message, pairs: r.pairs } });

    decide(s);
    s.totalMs = Date.now() - t0;
    // the run as the engine left it, before any person acts: what /demo replays
    fs.writeFileSync(path.join(fileDir(id), "processed.json"), JSON.stringify({ ...s, _pages: undefined, recordedAt: new Date().toISOString() }));
    if (s.route === "straight-through") {
      s.approval = { by: "engine", at: new Date().toISOString(), override: null };
      finalize(s, "engine", null);
    } else {
      s.status = "review";
    }
  } catch (e) {
    s.status = "failed";
    s.error = (e as Error).message;
    s.rejected = Boolean((e as any).rejected);
    for (const st of s.stages) if (st.status === "pending") st.status = "skipped";
    s.totalMs = Date.now() - t0;
    audit.log(id, "engine", "file.failed", { reason: s.error });
  }
  persist(s);
  return s;
}

/** Approve and send: logs file.approved and output.sent with the output's hash. */
export function finalize(s: FileState, actor: string, override: string | null) {
  const openErrors = s.rules.filter((r) => r.outcome === "fail" && r.severity === "error").map((r) => r.id);
  s.approval = { by: actor, at: new Date().toISOString(), override };
  audit.log(s.id, actor, "file.approved", { after: { route: s.route, open_errors: openErrors }, reason: override ?? undefined });
  s.output = buildOutput(s);
  s.outputHash = audit.sha256(audit.canonical(s.output));
  audit.log(s.id, "engine", "output.sent", { target: "api", after: { hash: s.outputHash } });
  s.status = "approved";
}

/** Rebuild the approved JSON from the logged extraction plus the logged corrections. */
export function replay(s: FileState) {
  const log = audit.entries(s.id);
  const docs: ExtractedDoc[] = [];
  for (const e of log.filter((x) => x.action === "field.extracted")) {
    const type = e.target as DocType;
    const vals = (e.after as any).values as { header: Record<string, FieldValue>; lines: Record<string, FieldValue>[] };
    const mk = (m: Record<string, FieldValue>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...emptyField(), value: v }]));
    const orig = s.docs.find((d) => d.type === type);
    docs.push({ id: type, type, pages: orig?.pages ?? [], method: "keyword", header: mk(vals.header), lines: vals.lines.map(mk), status: "ok", notes: [] });
  }
  for (const e of log.filter((x) => x.action === "field.corrected")) {
    const [type, part, a, b] = String(e.target).split(".");
    const d = docs.find((x) => x.type === type);
    if (!d) continue;
    const f = part === "header" ? d.header[a] : d.lines[Number(a)]?.[b];
    if (f) f.value = (e.after as any).value;
  }
  const approved = [...log].reverse().find((x) => x.action === "file.approved");
  const sent = [...log].reverse().find((x) => x.action === "output.sent");
  const order = (t: DocType) => s.docs.findIndex((d) => d.type === t);
  docs.sort((x, y) => order(x.type) - order(y.type));
  const byType = Object.fromEntries(docs.map((d) => [d.type, d])) as Partial<Record<DocType, ExtractedDoc>>;
  const rules = runRules(byType);
  const rebuilt = buildOutput({ id: s.id, sha256: s.sha256, name: s.name, docs, rules, approval: approved ? { by: approved.actor, at: approved.ts, override: approved.reason } : null });
  const hash = audit.sha256(audit.canonical(rebuilt));
  const expected = (sent?.after as any)?.hash ?? null;
  return { ok: Boolean(expected) && hash === expected, rebuiltHash: hash, approvedHash: expected, corrections: log.filter((x) => x.action === "field.corrected").length };
}

export function normalizeFor(path: string, raw: unknown): FieldValue {
  const [type, part, a, b] = path.split(".");
  const spec = SPECS[type as DocType];
  const key = part === "header" ? a : b;
  const fs = (part === "header" ? spec.header : spec.line).find((x) => x.key === key);
  if (!fs) throw new Error(`Unknown field ${path}`);
  return normalize(fs.kind, raw);
}
