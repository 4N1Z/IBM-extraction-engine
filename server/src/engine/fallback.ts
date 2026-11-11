/**
 * Vision fallback: Granite Vision reads the page image for scanned pages or
 * low-confidence fields. Values only. Same value after normalising = agreement;
 * different = disagreement, and the field goes to review with both readings.
 */
import { config, watsonxEnabled } from "../config.js";
import { normalize } from "./normalize.js";
import { renderPages } from "./pdf.js";
import { SPECS, type ExtractedDoc, type Field } from "./schemas.js";
import { chat, parseJson } from "./watsonx.js";

export interface FallbackLog {
  doc: string;
  pages: number[];
  fields: number;
  agreed: number;
  disagreed: number;
  model: string;
  ms: number;
  error?: string;
}

export function needsFallback(doc: ExtractedDoc, quality: Map<number, number>): { pages: number[]; keys: string[] } {
  const keys: string[] = [];
  const pages = new Set<number>();
  for (const [k, f] of Object.entries(doc.header)) {
    if (f.confidence < config.confidence.accept && f.status !== "corrected") {
      keys.push(k);
      if (f.evidence) pages.add(f.evidence.page);
    }
  }
  for (const p of doc.pages) if ((quality.get(p) ?? 1) < 1) pages.add(p);
  if (keys.length && !pages.size) doc.pages.forEach((p) => pages.add(p));
  return { pages: [...pages].sort((a, b) => a - b), keys };
}

export async function visionFallback(pdf: Buffer, doc: ExtractedDoc, quality: Map<number, number>): Promise<FallbackLog | null> {
  if (!watsonxEnabled()) return null;
  const { pages, keys } = needsFallback(doc, quality);
  if (!pages.length || !keys.length) return null;
  const t0 = Date.now();
  const spec = SPECS[doc.type];
  const asked = spec.header.filter((s) => keys.includes(s.key));
  const images = await renderPages(pdf, 150, pages);
  const log: FallbackLog = { doc: doc.type, pages, fields: asked.length, agreed: 0, disagreed: 0, model: config.watsonx.visionModel, ms: 0 };
  const readings: Record<string, unknown> = {};
  try {
    const replies = await Promise.all(
      pages.map(async (p) => {
        const png = images.get(p)!;
        const { text } = await chat(
          [
            {
              role: "user",
              content: [
                { type: "image_url", image_url: { url: `data:image/png;base64,${png.toString("base64")}` } },
                {
                  type: "text",
                  text:
                    `This is a page of a ${spec.title.toLowerCase()}. Read these fields from the image and reply with one JSON object ` +
                    `mapping each key to the value exactly as printed, or null if it is not on this page:\n` +
                    asked.map((s) => `- ${s.key}: ${s.label}`).join("\n"),
                },
              ],
            },
          ],
          { model: config.watsonx.visionModel, maxTokens: 800 },
        );
        try {
          return parseJson(text) as Record<string, unknown>;
        } catch {
          return {};
        }
      }),
    );
    for (const r of replies) for (const [k, v] of Object.entries(r ?? {})) if (readings[k] == null && v != null && v !== "") readings[k] = v;
  } catch (e) {
    log.error = (e as Error).message;
  }
  for (const s of asked) {
    const f: Field = doc.header[s.key];
    const v = normalize(s.kind, readings[s.key] ?? null);
    f.readings = f.readings.filter((r) => r.by !== "granite-vision");
    f.readings.push({ by: "granite-vision", value: v });
    if (v === null) continue;
    if (f.value === null) {
      // the primary reading missed it; show the vision value for the reviewer, do not accept it silently
      f.flags.push(`Granite Vision read "${readings[s.key]}" where the text reading found nothing`);
      log.disagreed++;
    } else if (JSON.stringify(v).toUpperCase() === JSON.stringify(f.value).toUpperCase()) log.agreed++;
    else log.disagreed++;
  }
  log.ms = Date.now() - t0;
  return log;
}
