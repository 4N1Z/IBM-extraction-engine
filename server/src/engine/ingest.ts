import crypto from "node:crypto";
import { config, doclingEnabled } from "../config.js";
import { convertWithDocling, doclingPages } from "./docling.js";
import { mergeRuns, toRows, type ParsedPage } from "./layout.js";
import { readTextLayer } from "./pdf.js";

export interface Ingested {
  sha256: string;
  pageCount: number;
  /** What the engine reads: Docling's structure when available. */
  primary: ParsedPage[];
  /** The PDF's own text layer (empty on scanned pages). Used for quality and as a second reading. */
  textLayer: ParsedPage[];
  parser: "docling" | "text-layer";
  parserNote: string;
  doclingMs?: number;
}

export async function ingest(pdf: Buffer, filename: string): Promise<Ingested> {
  const sha256 = crypto.createHash("sha256").update(pdf).digest("hex");
  const layer = await readTextLayer(pdf);
  const textLayer: ParsedPage[] = layer.map((p) => {
    const cells = mergeRuns(p.items);
    const digital = cells.length >= 8;
    return { page: p.page, width: p.width, height: p.height, quality: digital ? 1.0 : 0.7, cells, rows: toRows(p.page, cells) };
  });
  const quality = new Map(textLayer.map((p) => [p.page, p.quality]));

  if (doclingEnabled()) {
    const { doc, ms } = await convertWithDocling(pdf, filename);
    const primary = doclingPages(doc, quality);
    // keep page numbering aligned with the PDF even if Docling skipped a blank page
    for (const t of textLayer) if (!primary.find((p) => p.page === t.page)) primary.push({ ...t, cells: [], rows: [] });
    primary.sort((a, b) => a.page - b.page);
    return { sha256, pageCount: textLayer.length, primary, textLayer, parser: "docling", parserNote: "Docling for IBM watsonx", doclingMs: ms };
  }
  return {
    sha256,
    pageCount: textLayer.length,
    primary: textLayer,
    textLayer,
    parser: "text-layer",
    parserNote: "PDF text layer (Docling not configured)",
  };
}

export { config };
