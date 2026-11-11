import { watsonxEnabled } from "../config.js";
import { pageText, type ParsedPage } from "./layout.js";
import type { DocType } from "./schemas.js";
import { chat, parseJson } from "./watsonx.js";

type Label = DocType | "other";

// A title (weight 4) must look like a document heading, not a sentence that mentions it.
const KEYWORDS: Record<DocType, [RegExp, number][]> = {
  invoice: [[/^\s*(commercial |tax |proforma )?invoice\b/im, 4], [/\|\s*commercial invoice\s*(\||$)/im, 4], [/\binvoice no/i, 1], [/unit price/i, 1], [/amount in words/i, 1]],
  packing_list: [[/^\s*packing list\b/im, 4], [/\|\s*packing list\s*(\||$)/im, 4], [/net (wt|weight)/i, 1], [/gross (wt|weight)/i, 0.5], [/\bmarks\b/i, 0.5]],
  bill_of_lading: [[/^\s*bill of lading\b/im, 4], [/\|\s*bill of lading\s*(\||$)/im, 4], [/\bshipper\b/i, 1], [/notify party/i, 1], [/\bvessel\b/i, 1], [/seal no/i, 0.5]],
};

export interface PageLabel {
  page: number;
  label: Label;
  method: "keyword" | "model" | "continuation";
  scores: Record<DocType, number>;
}

export interface DocGroup {
  type: DocType;
  pages: number[];
  method: "keyword" | "model";
}

async function askGranite(text: string): Promise<Label> {
  const { text: reply } = await chat(
    [
      { role: "system", content: "You classify pages of trade shipment documents. Reply with JSON only." },
      {
        role: "user",
        content:
          `Is this page part of one of these trade documents: a commercial invoice, a packing list, or a bill of lading? ` +
          `Only answer a document type if the page IS that document (a form with its fields, tables or terms), not if it merely mentions it. ` +
          `Slides, letters, articles, certificates and anything else are "other".\n` +
          `Answer {"label": "invoice" | "packing_list" | "bill_of_lading" | "other"}.\n\nPAGE TEXT:\n${text.slice(0, 6000)}`,
      },
    ],
    { json: true, maxTokens: 50 },
  );
  const l = (parseJson(reply) as { label?: string }).label ?? "other";
  return (["invoice", "packing_list", "bill_of_lading"].includes(l) ? l : "other") as Label;
}

export async function classify(pages: ParsedPage[]): Promise<{ labels: PageLabel[]; docs: DocGroup[] }> {
  const model = watsonxEnabled();
  const first = await Promise.all(
    pages.map(async (p): Promise<PageLabel> => {
      const text = pageText(p);
      const scores = Object.fromEntries(
        (Object.keys(KEYWORDS) as DocType[]).map((t) => [t, KEYWORDS[t].reduce((s, [re, w]) => s + (re.test(text) ? w : 0), 0)]),
      ) as Record<DocType, number>;
      const ranked = (Object.entries(scores) as [DocType, number][]).sort((a, b) => b[1] - a[1]);
      const [top, second] = ranked;
      if (top[1] >= 4 && top[1] >= second[1] * 2) return { page: p.page, label: top[0], method: "keyword", scores };
      // not clearly ahead, or no title at all: the model decides, and may say "other"
      if (model && text.trim()) {
        try {
          return { page: p.page, label: await askGranite(text), method: "model", scores };
        } catch {
          // watsonx.ai unavailable: decide by keywords, as offline
        }
      }
      return { page: p.page, label: top[1] > 0 ? top[0] : "other", method: "keyword", scores };
    }),
  );
  // offline (or watsonx.ai just became unavailable): an untitled page continues the previous document
  const offline = !model || !watsonxEnabled();
  const labels = first.map((l, i) => {
    if (offline && l.method !== "model" && l.label === "other" && i > 0 && first[i - 1].label !== "other" && Math.max(...Object.values(l.scores)) === 0 && pages[i].cells.length > 0)
      return { ...l, label: first[i - 1].label, method: "continuation" as const };
    return l;
  });
  const docs: DocGroup[] = [];
  for (const t of ["invoice", "packing_list", "bill_of_lading"] as DocType[]) {
    const ls = labels.filter((l) => l.label === t);
    if (ls.length) docs.push({ type: t, pages: ls.map((l) => l.page).sort((a, b) => a - b), method: ls.some((l) => l.method === "model") ? "model" : "keyword" });
  }
  return { labels, docs };
}
