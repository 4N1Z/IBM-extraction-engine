export {};
/** Smoke test for /demo: replay a snapshot, then correct, approve, verify and replay. */
const BASE = process.env.ENGINE_URL ?? "http://localhost:4000";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const j = async (r: Promise<Response>) => (await r).json() as Promise<any>;
const post = (p: string, body: unknown, method = "POST") => j(fetch(`${BASE}${p}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

const snaps = await j(fetch(`${BASE}/demo/snapshots`));
const snap = snaps.find((s: any) => s.flagged.includes("R4")) ?? snaps[0];
const t0 = Date.now();
const { file_id } = await post(`/demo/snapshots/${snap.id}/run`, { speed: 0.3 });
let s: any;
const seen: string[] = [];
do {
  await sleep(400);
  s = await j(fetch(`${BASE}/files/${file_id}`));
  const running = s.stages.find((x: any) => x.status === "running")?.key;
  if (running && seen.at(-1) !== running) seen.push(running);
} while (s.status === "processing");
console.log(`replayed "${snap.label}" in ${((Date.now() - t0) / 1000).toFixed(1)} s · stages seen: ${seen.join(" → ")} · ${s.status} · flags ${s.rules.filter((r: any) => r.outcome !== "pass").map((r: any) => r.id).join(", ")} · replayOf ${s.replayOf?.snapshot}`);
s = await post(`/files/${file_id}/fields/${encodeURIComponent("packing_list.lines.0.quantity")}`, { value: "5000", reason: "Exporter confirmed 5,000 cartons loaded" }, "PATCH");
console.log(`after correction: flags ${s.rules.filter((r: any) => r.outcome !== "pass").map((r: any) => r.id).join(", ")}`);
s = await post(`/files/${file_id}/approve`, { reason: "B/L weight includes pallets; carrier note attached" });
console.log(`approved: ${s.status} · output ${s.outputHash?.slice(0, 16)}…`);
const v = await post(`/files/${file_id}/audit/verify`, {});
console.log(`verify: ok=${v.ok} entries=${v.count}`);
const r = await j(fetch(`${BASE}/files/${file_id}/replay`));
console.log(`replay: ok=${r.ok} corrections=${r.corrections}`);
const a = await j(fetch(`${BASE}/files/${file_id}/audit`));
console.log(`first audit entry: ${a.entries.at(-1).action} · reason: ${a.entries.at(-1).reason}`);
console.log(`file: ${file_id}`);
