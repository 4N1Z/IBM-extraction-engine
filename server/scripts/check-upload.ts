export {};
/**
 * Checks the upload pack (samples/upload) through the real upload route, exactly as a
 * drag-and-drop on stage does: POST /files, wait, then score every field against the
 * answer key and compare the flagged rules with the expected ones.
 * The engine must be running.  Run: npm run upload:check [-- rounds]
 */
import fs from "node:fs";
import path from "node:path";
import { sameValue } from "../src/engine/normalize.js";
import { SPECS, type DocType } from "../src/engine/schemas.js";

const BASE = process.env.ENGINE_URL ?? "http://localhost:4000";
const DIR = path.resolve(import.meta.dirname, "../../samples/upload");
const rounds = Number(process.argv[2] ?? 1);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".pdf")).sort();
let allGood = true;

for (let round = 1; round <= rounds; round++) {
  for (const f of files) {
    const key = JSON.parse(fs.readFileSync(path.join(DIR, f.replace(/\.pdf$/, ".answers.json")), "utf8"));
    const form = new FormData();
    form.append("file", new Blob([fs.readFileSync(path.join(DIR, f))], { type: "application/pdf" }), f);
    const t0 = Date.now();
    const { file_id } = (await (await fetch(`${BASE}/files`, { method: "POST", body: form })).json()) as { file_id: string };
    let s: any;
    do {
      await sleep(1500);
      s = await (await fetch(`${BASE}/files/${file_id}`)).json();
    } while (s.status === "processing");
    if (s.status === "failed") {
      console.log(`✗ ${f}: failed (${s.error})`);
      allGood = false;
      continue;
    }
    let ok = 0, n = 0;
    const misses: string[] = [];
    for (const t of ["invoice", "packing_list", "bill_of_lading"] as DocType[]) {
      const want = key[t];
      if (!want) continue;
      const doc = s.docs.find((d: any) => d.type === t);
      const tally = (field: string, kind: any, got: any, exp: any) => {
        n++;
        if (sameValue(kind, got ?? null, exp ?? null)) ok++;
        else misses.push(`${t}.${field}: got ${JSON.stringify(got)} want ${JSON.stringify(exp)}`);
      };
      for (const fs_ of SPECS[t].header) tally(fs_.key, fs_.kind, doc?.header[fs_.key]?.value, want.header[fs_.key]);
      want.lines.forEach((wl: any, i: number) => {
        for (const fl of SPECS[t].line) tally(`lines.${i}.${fl.key}`, fl.kind, doc?.lines[i]?.[fl.key]?.value, wl[fl.key]);
      });
    }
    const flagged = s.rules.filter((r: any) => r.outcome !== "pass").map((r: any) => r.id);
    const flagsOk = JSON.stringify(flagged) === JSON.stringify(key.expect.flagged);
    const routeOk = s.route === key.expect.route;
    const good = ok === n && flagsOk && routeOk;
    allGood &&= good;
    console.log(
      `${good ? "✓" : "✗"} r${round} ${f.padEnd(34)} ${ok}/${n} fields · ${((Date.now() - t0) / 1000).toFixed(1)} s · ${s.route}${routeOk ? "" : ` (want ${key.expect.route})`} · flags ${flagged.join(", ") || "none"}${flagsOk ? "" : ` (want ${key.expect.flagged.join(", ") || "none"})`}`,
    );
    for (const m of misses) console.log(`    ${m}`);
  }
}
console.log(allGood ? "\nALL GOOD: every file matched its answer key exactly." : "\nSOME FILES DID NOT MATCH (see above).");
process.exit(allGood ? 0 : 1);
