/**
 * The deterministic reader: finds printed labels and table columns on the
 * positioned page cells. No AI. On digital pages it is the independent second
 * reading that Granite's answer is compared against; offline it is the only reading.
 */
import { labelKey, type Cell, type ParsedPage, type Row } from "./layout.js";
import { SPECS, type BBox, type DocType } from "./schemas.js";

export interface RawRead {
  raw: string;
  page: number;
  bbox: BBox;
}
export interface DocRead {
  header: Record<string, RawRead | null>;
  lines: Record<string, RawRead | null>[];
}

const COLS: Record<DocType, { anchor: string[]; map: [RegExp, string][] }> = {
  invoice: {
    anchor: ["description", "qty"],
    map: [[/^(no|sl|s ?no|sr)\b/, "line_no"], [/descr/, "description"], [/hs/, "hs_code"], [/^(qty|quantity)/, "quantity"], [/^unit$|^uom/, "unit"], [/unit price|rate|price/, "unit_price"], [/amount|value/, "amount"]],
  },
  packing_list: {
    anchor: ["description", "gross"],
    map: [[/^(no|sl|s ?no|sr)\b/, "line_no"], [/descr/, "description"], [/hs/, "hs_code"], [/^(qty|quantity)/, "quantity"], [/^unit$|^uom/, "unit"], [/pkgs|packages|cartons/, "packages"], [/net/, "net_weight_kg"], [/gross/, "gross_weight_kg"], [/marks/, "carton_marks"]],
  },
  bill_of_lading: {
    anchor: ["container", "seal"],
    map: [[/container/, "container_no"], [/seal/, "seal_no"], [/packages|pkgs/, "packages"], [/gross|weight/, "gross_weight_kg"]],
  },
};

/** Every printed label we know of, so a row of labels (boxed forms) is recognised as one. */
const KNOWN_LABELS = new Set(
  [
    ...Object.values(SPECS).flatMap((s) => s.header.flatMap((f) => f.labels ?? [])),
    "Payment", "Date of Issue", "Place of Issue", "Exporter Address", "Consignee Address", "Shipper Address", "Notify Party", "Voyage No",
  ].map(labelKey),
);

/** A boxed form prints the value under its label: the nearest cell below, left-aligned with it. */
function valueBelow(rows: Row[], r: Row, label: Cell): RawRead | null {
  let best: { c: Cell; row: Row } | null = null;
  for (const row of rows) {
    if (row.page !== r.page) continue;
    for (const c of row.cells) {
      const dy = c.bbox[1] - label.bbox[3];
      if (dy < -1 || dy > 22 || Math.abs(c.bbox[0] - label.bbox[0]) > 8 || KNOWN_LABELS.has(labelKey(c.text))) continue;
      if (!best || c.bbox[1] < best.c.bbox[1]) best = { c, row };
    }
  }
  return best ? { raw: best.c.text, page: r.page, bbox: best.c.bbox } : null;
}

function findLabel(rows: Row[], labels: string[]): RawRead | null {
  const keys = labels.map(labelKey);
  for (const key of keys) {
    for (const r of rows) {
      const nLabels = r.cells.filter((c) => KNOWN_LABELS.has(labelKey(c.text))).length;
      // a boxed form prints a row of labels only; "Label value Label value" is not one
      const labelRow = nLabels >= 2 && nLabels > r.cells.length / 2;
      for (let i = 0; i < r.cells.length; i++) {
        const k = labelKey(r.cells[i].text);
        if (k === key) {
          const v = r.cells[i + 1];
          if (v && !labelRow && !KNOWN_LABELS.has(labelKey(v.text))) return { raw: v.text, page: r.page, bbox: v.bbox };
          const below = valueBelow(rows, r, r.cells[i]);
          if (below) return below;
          if (v && !labelRow) return { raw: v.text, page: r.page, bbox: v.bbox };
        } else if (k.startsWith(key + " ") && !/^[a-z ]+$/.test(k)) {
          // label and value in one cell, e.g. "Invoice No. MLE/EXP/2026/0412"
          const rawText = r.cells[i].text.replace(new RegExp(`^.{${key.length}}[.:]*\\s*`, "i"), "").trim();
          const consumed = r.cells[i].text.length - rawText.length;
          const c = r.cells[i];
          const frac = consumed / Math.max(1, c.text.length);
          if (rawText) return { raw: rawText, page: r.page, bbox: [c.bbox[0] + (c.bbox[2] - c.bbox[0]) * frac, c.bbox[1], c.bbox[2], c.bbox[3]] };
        }
      }
    }
  }
  return null;
}

const center = (c: Cell) => (c.bbox[0] + c.bbox[2]) / 2;

function readTable(type: DocType, pages: ParsedPage[]): Record<string, RawRead | null>[] {
  const spec = COLS[type];
  const out: Record<string, RawRead | null>[] = [];
  for (const p of pages) {
    const hi = p.rows.findIndex((r) => {
      const t = r.cells.map((c) => labelKey(c.text)).join(" | ");
      return r.cells.length >= 3 && spec.anchor.every((a) => t.includes(a));
    });
    if (hi < 0) continue;
    const header = p.rows[hi];
    const cols = header.cells
      .map((c) => ({ c, key: spec.map.find(([re]) => re.test(labelKey(c.text)))?.[1] }))
      .filter((x): x is { c: Cell; key: string } => Boolean(x.key));
    let misses = 0;
    for (let i = hi + 1; i < p.rows.length; i++) {
      const r = p.rows[i];
      if (/^total/i.test(r.cells[0].text)) break;
      if (r.cells.length < Math.min(3, cols.length)) {
        // a wrapped description continues the previous line
        const desc = cols.find((c) => c.key === "description");
        const prev = out[out.length - 1];
        if (r.cells.length === 1 && desc && prev?.description && Math.abs(r.cells[0].bbox[0] - prev.description.bbox[0]) < 6) {
          prev.description = { ...prev.description, raw: `${prev.description.raw} ${r.cells[0].text}`, bbox: [prev.description.bbox[0], prev.description.bbox[1], Math.max(prev.description.bbox[2], r.cells[0].bbox[2]), r.cells[0].bbox[3]] };
          continue;
        }
        if (++misses >= 2) break;
        continue;
      }
      misses = 0;
      const rec: Record<string, RawRead | null> = {};
      for (const cell of r.cells) {
        // nearest header by centre, with left-edge alignment as a tie-breaker
        let best = cols[0];
        let bestD = Infinity;
        for (const col of cols) {
          const d = Math.min(Math.abs(center(col.c) - center(cell)), Math.abs(col.c.bbox[0] - cell.bbox[0]), Math.abs(col.c.bbox[2] - cell.bbox[2]));
          if (d < bestD) { bestD = d; best = col; }
        }
        if (!rec[best.key]) rec[best.key] = { raw: cell.text, page: p.page, bbox: cell.bbox };
      }
      out.push(rec);
    }
  }
  return out;
}

export function readDoc(type: DocType, pages: ParsedPage[]): DocRead {
  const rows = pages.flatMap((p) => p.rows);
  const header: Record<string, RawRead | null> = {};
  for (const f of SPECS[type].header) header[f.key] = f.labels ? findLabel(rows, f.labels) : null;
  // the packing list's "Date" must not pick up another date label
  if (type === "packing_list") header.date = findLabel(rows, ["Packing List Date", "PL Date", "Date"]);
  return { header, lines: readTable(type, pages) };
}
