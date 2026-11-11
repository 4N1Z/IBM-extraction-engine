/**
 * PDF helpers on pdf.js: page images (for the review screen and the vision
 * fallback) and the embedded text layer with positions (page quality and the
 * second, deterministic reading on digital pages).
 */
import { createRequire } from "node:module";
import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { BBox } from "./schemas.js";

const require = createRequire(import.meta.url);
const PDFJS_DIR = path.dirname(require.resolve("pdfjs-dist/package.json"));
const STANDARD_FONTS = path.join(PDFJS_DIR, "standard_fonts").split(path.sep).join("/") + "/";

export interface TextItem {
  text: string;
  bbox: BBox; // PDF points, top-left origin
}

export interface PageText {
  page: number; // 1-based
  width: number;
  height: number;
  items: TextItem[];
}

async function open(data: Uint8Array) {
  return getDocument({
    data: new Uint8Array(data), // pdf.js detaches the buffer it is given
    standardFontDataUrl: STANDARD_FONTS,
    useSystemFonts: false,
    isEvalSupported: false,
    verbosity: 0,
  }).promise;
}

export async function readTextLayer(data: Uint8Array): Promise<PageText[]> {
  const doc = await open(data);
  const out: PageText[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items: TextItem[] = [];
    for (const it of tc.items as any[]) {
      if (typeof it.str !== "string" || !it.str.trim()) continue;
      const [, , , d, e, f] = it.transform as number[];
      const h = Math.abs(it.height || d || 8);
      const y1 = vp.height - f + h * 0.22; // descender
      items.push({ text: it.str, bbox: [e, y1 - h * 1.12, e + it.width, y1] });
    }
    out.push({ page: n, width: vp.width, height: vp.height, items });
  }
  await doc.destroy();
  return out;
}

export async function pageCount(data: Uint8Array): Promise<number> {
  const doc = await open(data);
  const n = doc.numPages;
  await doc.destroy();
  return n;
}

/** Render pages to PNG. dpi 150 for the screen and the vision model. */
export async function renderPages(data: Uint8Array, dpi = 150, only?: number[]): Promise<Map<number, Buffer>> {
  const doc = await open(data);
  const out = new Map<number, Buffer>();
  const scale = dpi / 72;
  for (let n = 1; n <= doc.numPages; n++) {
    if (only && !only.includes(n)) continue;
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale });
    const factory = (doc as any).canvasFactory;
    const { canvas, context } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport, canvas } as any).promise;
    out.set(n, canvas.toBuffer("image/png"));
    page.cleanup();
  }
  await doc.destroy();
  return out;
}
