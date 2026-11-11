export {};
/**
 * Records the demo backups: runs files live through the engine (which must be running)
 * and saves each finished run as a /demo snapshot, replacing an older one with the same label.
 *   npm run demo:record              shipments A, B and C
 *   npm run demo:record -- upload    the upload pack (samples/upload), uploaded as on stage
 *   npm run demo:record -- a upload  both
 * Do it on the demo laptop, the day before, while watsonx.ai has quota.
 */
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.ENGINE_URL ?? "http://localhost:4000";
const UPLOAD = path.resolve(import.meta.dirname, "../../samples/upload");
const LABELS: Record<string, string> = {
  a: "Shipment A · clean run",
  b: "Shipment B · planted mismatch",
  c: "Shipment C · scanned",
  "MLE-EXP-0472_clean.pdf": "Upload · clean (MLE-EXP-0472)",
  "MLE-EXP-0479_short-shipped.pdf": "Upload · short shipment, R4 (MLE-EXP-0479)",
  "MLE-EXP-0485_bl-errors.pdf": "Upload · wrong consignee + container, R7 R10 (MLE-EXP-0485)",
  "IHS-EXP-0031_spices-clean.pdf": "Upload · new exporter, spices (IHS-EXP-0031)",
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2).length ? process.argv.slice(2) : ["a", "b", "c"];
const jobs = args.flatMap((a) => (a === "upload" ? fs.readdirSync(UPLOAD).filter((f) => f.endsWith(".pdf")).sort() : [a]));

async function start(job: string): Promise<string> {
  if (!job.endsWith(".pdf")) return ((await (await fetch(`${BASE}/samples/${job}/run`, { method: "POST" })).json()) as any).file_id;
  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(path.join(UPLOAD, job))], { type: "application/pdf" }), job);
  return ((await (await fetch(`${BASE}/files`, { method: "POST", body: form })).json()) as any).file_id;
}

for (const job of jobs) {
  const file_id = await start(job);
  let s: any;
  do {
    await sleep(2000);
    s = await (await fetch(`${BASE}/files/${file_id}`)).json();
  } while (s.status === "processing");
  if (s.status === "failed") {
    console.log(`${job}: run failed (${s.error}); not recorded`);
    continue;
  }
  if (!s.engine.watsonx) console.log(`${job}: note, this run did not use Granite (${s.engine.reader})`);
  const label = LABELS[job] ?? (job.endsWith(".pdf") ? `Upload · ${job}` : `Shipment ${job.toUpperCase()}`);
  const old = ((await (await fetch(`${BASE}/demo/snapshots`)).json()) as any[]).filter((x) => x.label === label);
  const res = await fetch(`${BASE}/demo/snapshots`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileId: file_id, label }) });
  const m: any = await res.json();
  if (res.ok) for (const o of old) await fetch(`${BASE}/demo/snapshots/${o.id}`, { method: "DELETE" });
  console.log(res.ok ? `${m.label}: ${(m.totalMs / 1000).toFixed(1)} s · ${m.route} · flags ${m.flagged.join(", ") || "none"} · snapshot ${m.id}${old.length ? " (replaced the older one)" : ""}` : `${job}: ${m.error}`);
}
