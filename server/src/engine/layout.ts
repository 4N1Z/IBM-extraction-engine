/**
 * A parser-neutral page model. Docling output and the PDF text layer both
 * become positioned cells, grouped into rows. The rows give the model a
 * table-preserving text ("a | b | c") and give us bounding boxes for evidence.
 */
import type { BBox } from "./schemas.js";

export interface Cell {
  text: string;
  bbox: BBox;
}

export interface Row {
  page: number;
  cells: Cell[];
  bbox: BBox;
  text: string; // cells joined with " | "
}

export interface ParsedPage {
  page: number;
  width: number;
  height: number;
  /** 1.0 when the page has a digital text layer, 0.7 when it was read by OCR. */
  quality: number;
  cells: Cell[];
  rows: Row[];
}

export const union = (a: BBox, b: BBox): BBox => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

/** Merge PDF text runs that sit next to each other into one cell. */
export function mergeRuns(items: Cell[], gap = 4): Cell[] {
  const rows = toRows(0, items, 0);
  const out: Cell[] = [];
  for (const r of rows) {
    let cur: Cell | null = null;
    for (const c of r.cells) {
      if (cur !== null && c.bbox[0] - cur.bbox[2] <= gap) {
        const space: string = c.bbox[0] - cur.bbox[2] > 0.8 && !cur.text.endsWith(" ") ? " " : "";
        cur = { text: cur.text + space + c.text, bbox: union(cur.bbox, c.bbox) };
      } else {
        if (cur) out.push(cur);
        cur = { ...c };
      }
    }
    if (cur) out.push(cur);
  }
  return out.map((c) => ({ ...c, text: c.text.replace(/\s+/g, " ").trim() })).filter((c) => c.text);
}

export function toRows(page: number, cells: Cell[], _unused = 0): Row[] {
  const sorted = [...cells].sort((a, b) => (a.bbox[1] + a.bbox[3]) / 2 - (b.bbox[1] + b.bbox[3]) / 2);
  const rows: Cell[][] = [];
  for (const c of sorted) {
    const cy = (c.bbox[1] + c.bbox[3]) / 2;
    const h = c.bbox[3] - c.bbox[1];
    const row = rows.find((r) => {
      const ry = (r[0].bbox[1] + r[0].bbox[3]) / 2;
      return Math.abs(ry - cy) < Math.max(3, Math.min(h, r[0].bbox[3] - r[0].bbox[1]) * 0.5);
    });
    if (row) row.push(c);
    else rows.push([c]);
  }
  return rows
    .map((r) => {
      const cs = r.sort((a, b) => a.bbox[0] - b.bbox[0]);
      return { page, cells: cs, bbox: cs.map((c) => c.bbox).reduce(union), text: cs.map((c) => c.text).join(" | ") };
    })
    .sort((a, b) => a.bbox[1] - b.bbox[1]);
}

export function pageText(p: ParsedPage): string {
  return p.rows.map((r) => r.text).join("\n");
}

export function docText(pages: ParsedPage[]): string {
  return pages.map((p) => `=== Page ${p.page} ===\n${pageText(p)}`).join("\n\n");
}

export const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
export const labelKey = (s: string) => s.toLowerCase().replace(/[’'.:]/g, "").replace(/\s+/g, " ").trim();
