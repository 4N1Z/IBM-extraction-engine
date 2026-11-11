/**
 * Field accuracy against the hand-made answer keys, per field and overall.
 * Runs the real pipeline (Docling + Granite when configured) on every sample.
 * Run after every change to extract.ts or confidence.ts; the score must not drop.
 *   npm run eval            all three shipments
 *   npm run eval -- b       one shipment
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "../src/config.js";
import * as audit from "../src/engine/audit.js";
import { sameValue } from "../src/engine/normalize.js";
import { newState, processFile } from "../src/engine/pipeline.js";
import { SPECS, type DocType } from "../src/engine/schemas.js";
import { fileDir, saveFile } from "../src/store.js";

const UPLOAD = path.join(config.samplesDir, "upload");
const all = fs.readdirSync(config.samplesDir).filter((f) => f.endsWith(".answers.json")).map((f) => f.replace(/^shipment_|\.answers\.json$/g, "")).sort();
const uploads = fs.existsSync(UPLOAD) ? fs.readdirSync(UPLOAD).filter((f) => f.endsWith(".answers.json")).map((f) => f.replace(/\.answers\.json$/, "")).sort() : [];
// `npm run eval -- upload` scores the upload pack (samples/upload); otherwise shipment ids
const argv = process.argv.slice(2);
const ids = argv.includes("upload") ? uploads : argv.length ? argv : all;
const fileFor = (id: string, ext: string) => (uploads.includes(id) ? path.join(UPLOAD, `${id}.${ext}`) : path.join(config.samplesDir, `shipment_${id}.${ext}`));
const perField = new Map<string, { ok: number; n: number }>();
let ok = 0, n = 0;
const misses: string[] = [];

for (const id of ids) {
  const pdf = fs.readFileSync(fileFor(id, "pdf"));
  const key = JSON.parse(fs.readFileSync(fileFor(id, "answers.json"), "utf8"));
  const fid = `eval_${id.replace(/[^A-Za-z0-9]/g, "").slice(0, 12)}_${crypto.randomBytes(3).toString("hex")}`;
  fs.mkdirSync(fileDir(fid), { recursive: true });
  fs.writeFileSync(path.join(fileDir(fid), "original.pdf"), pdf);
  const st = newState(fid, `eval:${path.basename(fileFor(id, "pdf"))}`, crypto.createHash("sha256").update(pdf).digest("hex"));
  saveFile(fid, st.name, st.sha256, st.status, st);
  audit.log(fid, "engine", "file.received", { target: st.name });
  const s = await processFile(fid);
  let sOk = 0, sN = 0;
  for (const t of ["invoice", "packing_list", "bill_of_lading"] as DocType[]) {
    const spec = SPECS[t];
    const doc = s.docs.find((d) => d.type === t);
    const want = key[t];
    if (!want) continue; // this bundle does not contain that document
    const tally = (field: string, kind: any, got: any, exp: any) => {
      const good = sameValue(kind, got ?? null, exp ?? null);
      const k = `${t}.${field}`;
      const pf = perField.get(k) ?? { ok: 0, n: 0 };
      pf.n++; n++; sN++;
      if (good) { pf.ok++; ok++; sOk++; } else misses.push(`${id} ${k}: got ${JSON.stringify(got)} want ${JSON.stringify(exp)}`);
      perField.set(k, pf);
    };
    for (const f of spec.header) tally(f.key, f.kind, doc?.header[f.key]?.value, want.header[f.key]);
    want.lines.forEach((wl: any, i: number) => {
      for (const f of spec.line) tally(`lines.${f.key}`, f.kind, doc?.lines[i]?.[f.key]?.value, wl[f.key]);
    });
  }
  const fails = s.rules.filter((r) => r.outcome !== "pass").map((r) => r.id);
  const expected = key.expect?.flagged ?? [];
  const asExpected = JSON.stringify(fails) === JSON.stringify(expected) ? "as expected" : `EXPECTED ${expected.join(", ") || "none"}`;
  console.log(`${id}: ${sOk}/${sN} fields (${((sOk / sN) * 100).toFixed(1)}%) · ${(s.totalMs! / 1000).toFixed(1)} s · route ${s.route} · rules flagged: ${fails.join(", ") || "none"} (${asExpected})`);
}

console.log("\nper field (below 100% only):");
for (const [k, v] of [...perField.entries()].sort()) if (v.ok < v.n) console.log(`  ${k.padEnd(42)} ${v.ok}/${v.n}`);
if (misses.length) console.log("\nmisses:\n  " + misses.join("\n  "));
console.log(`\nOVERALL ${ok}/${n} = ${((ok / n) * 100).toFixed(1)}%   (target 95%, on our synthetic sample documents only)`);
console.log(`engine: ${config.docling.url ? "Docling" : "text layer"} + ${config.watsonx.apiKey ? config.watsonx.model : "deterministic reader"}`);
