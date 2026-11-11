/**
 * Docling for IBM watsonx client (hosted docling-serve API).
 *   POST {url}/v1/convert/file/async   multipart: files, options (JSON string)
 *   GET  {url}/v1/status/poll/{task_id}
 *   GET  {url}/v1/result/{task_id}     -> artifacts with download URIs
 * Auth: X-Api-Key. We ask for the DoclingDocument JSON, which keeps every
 * text item's page and bounding box (prov[].bbox) for the review screen.
 *
 * Also works against a self-hosted docling-serve, whose result inlines
 * document.json_content instead of returning artifact URIs.
 */
import { config } from "../config.js";
import type { Cell, ParsedPage } from "./layout.js";
import { mergeRuns, toRows } from "./layout.js";
import type { BBox } from "./schemas.js";

const headers = () => ({ "X-Api-Key": config.docling.apiKey, Accept: "application/json" });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function convertWithDocling(pdf: Buffer, filename: string): Promise<{ doc: any; markdown: string | null; ms: number; taskId: string }> {
  const t0 = Date.now();
  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), filename);
  // The hosted service reads conversion options as plain form fields (as docling-serve does);
  // a JSON "options" part was ignored in testing and only Markdown came back.
  form.append("to_formats", "json");
  form.append("to_formats", "md");
  form.append("do_ocr", "true");
  form.append("do_table_structure", "true");
  form.append("image_export_mode", "placeholder");
  const sub = await fetch(`${config.docling.url}/v1/convert/file/async`, { method: "POST", headers: headers(), body: form });
  if (!sub.ok) throw new Error(`Docling submit ${sub.status}: ${(await sub.text()).slice(0, 300)}`);
  const { task_id } = (await sub.json()) as { task_id: string };

  let wait = 700;
  for (;;) {
    if (Date.now() - t0 > config.docling.timeoutMs) throw new Error("Docling conversion timed out");
    await sleep(wait);
    wait = Math.min(wait * 1.4, 4000);
    const st = await fetch(`${config.docling.url}/v1/status/poll/${task_id}`, { headers: headers() });
    if (st.status === 429) continue;
    if (!st.ok) throw new Error(`Docling status ${st.status}: ${(await st.text()).slice(0, 300)}`);
    const s = (await st.json()) as { task_status: string; error_message?: string };
    if (s.task_status === "success") break;
    if (s.task_status === "failure") throw new Error(`Docling task failed: ${s.error_message ?? "unknown"}`);
  }

  const rr = await fetch(`${config.docling.url}/v1/result/${task_id}`, { headers: headers() });
  if (!rr.ok) throw new Error(`Docling result ${rr.status}: ${(await rr.text()).slice(0, 300)}`);
  const result = (await rr.json()) as any;

  // self-hosted docling-serve: inline document
  if (result.document?.json_content) {
    return { doc: result.document.json_content, markdown: result.document.md_content ?? null, ms: Date.now() - t0, taskId: task_id };
  }
  // Docling for IBM watsonx: artifacts with expiring download URIs
  const d = result.documents?.[0];
  if (!d || d.status === "failure") throw new Error(`Docling could not convert the file: ${JSON.stringify(d?.errors ?? result.failure ?? {})}`);
  const art = (t: string) => d.artifacts?.find((a: any) => a.artifact_type === t || a.mime_type?.includes(t));
  const jsonArt = art("json");
  if (!jsonArt) throw new Error("Docling result has no JSON artifact");
  const doc = await (await fetch(jsonArt.uri)).json();
  const mdArt = art("markdown");
  const markdown = mdArt ? await (await fetch(mdArt.uri)).text() : null;
  return { doc, markdown, ms: Date.now() - t0, taskId: task_id };
}

function toTopLeft(b: any, pageH: number): BBox {
  const origin = String(b.coord_origin ?? "BOTTOMLEFT").toUpperCase();
  if (origin.includes("BOTTOM")) return [b.l, pageH - b.t, b.r, pageH - b.b];
  return [b.l, b.t, b.r, b.b];
}

/** DoclingDocument JSON -> positioned cells per page. */
export function doclingPages(doc: any, quality: Map<number, number>): ParsedPage[] {
  const sizes = new Map<number, { w: number; h: number }>();
  for (const [k, p] of Object.entries<any>(doc.pages ?? {})) sizes.set(Number(p.page_no ?? k), { w: p.size.width, h: p.size.height });
  const cells = new Map<number, Cell[]>();
  const tableCells = new Map<number, Cell[]>();
  const push = (page: number, text: string, b: any, into = cells) => {
    const sz = sizes.get(page);
    if (!sz || !text?.trim() || !b) return;
    if (!into.has(page)) into.set(page, []);
    into.get(page)!.push({ text: text.trim(), bbox: toTopLeft(b, sz.h) });
  };
  for (const t of doc.texts ?? []) {
    const text: string = t.orig ?? t.text ?? "";
    const prov: any[] = t.prov ?? [];
    // one item can span several boxes ("Currency" ... "USD"); charspan says which characters sit in which box
    for (const p of prov) push(p.page_no, prov.length > 1 && p.charspan ? text.slice(p.charspan[0], p.charspan[1]) : text, p.bbox);
  }
  for (const tb of doc.tables ?? []) {
    const page = tb.prov?.[0]?.page_no;
    for (const c of tb.data?.table_cells ?? []) if (c.bbox) push(page, c.text, c.bbox, tableCells);
  }
  for (const kv of doc.key_value_items ?? []) for (const p of kv.prov ?? []) push(p.page_no, kv.text ?? "", p.bbox);
  return [...sizes.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([page, sz]) => {
      // free text runs are merged; table cells already are cells and touch each other, so they stay apart
      const tc = tableCells.get(page) ?? [];
      const inTable = (c: Cell) => tc.some((t) => c.bbox[0] >= t.bbox[0] - 1 && c.bbox[2] <= t.bbox[2] + 1 && c.bbox[1] >= t.bbox[1] - 1 && c.bbox[3] <= t.bbox[3] + 1 && t.text.includes(c.text));
      const cs = [...mergeRuns((cells.get(page) ?? []).filter((c) => !inTable(c)), 1.5), ...tc];
      return { page, width: sz.w, height: sz.h, quality: quality.get(page) ?? 0.7, cells: cs, rows: toRows(page, cs) };
    });
}
