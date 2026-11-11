/**
 * Checks the IBM connections before a demo: IAM token, watsonx region and
 * models, a Granite chat call, and a Docling conversion of shipment A.
 * Run: npm run probe            (prints no secrets)
 */
import fs from "node:fs";
import path from "node:path";
import { config } from "../src/config.js";
import { convertWithDocling, doclingPages } from "../src/engine/docling.js";
import { chat, iamToken, listGraniteModels } from "../src/engine/watsonx.js";

const REGIONS = ["us-south", "eu-de", "eu-gb", "jp-tok", "au-syd", "ca-tor"];
const ok = (s: string) => console.log(`  ✓ ${s}`);
const bad = (s: string) => console.log(`  ✗ ${s}`);

console.log("watsonx.ai");
try {
  await iamToken();
  ok("IAM token");
  let found = "";
  for (const r of [new URL(config.watsonx.url).host.split(".")[0], ...REGIONS]) {
    config.watsonx.url = `https://${r}.ml.cloud.ibm.com`;
    try {
      const { text, ms } = await chat([{ role: "user", content: 'Reply with {"ok": true}' }], { json: true, maxTokens: 20 });
      ok(`chat on ${r} with ${config.watsonx.model}: ${text.trim().slice(0, 40)} (${ms} ms)`);
      found = r;
      break;
    } catch (e) {
      const m = (e as Error).message;
      if (/model|not supported|not found.*model/i.test(m) && !/project/i.test(m)) {
        bad(`${r}: ${m.slice(0, 160)}`);
        found = r;
        break;
      }
    }
  }
  if (!found) bad("no region accepted the project; check WATSONX_PROJECT_ID and that a watsonx.ai Runtime service is associated with the project");
  else {
    if (`https://${found}.ml.cloud.ibm.com` !== process.env.WATSONX_URL) console.log(`  → set WATSONX_URL=https://${found}.ml.cloud.ibm.com in .env`);
    const models = await listGraniteModels();
    console.log("  Granite models in this region:");
    for (const m of models) console.log(`    ${m.id}  [${m.functions.join(", ")}]`);
    for (const want of [config.watsonx.model, config.watsonx.visionModel])
      models.find((m) => m.id === want) ? ok(`${want} available`) : bad(`${want} not listed in ${found}; pick another id from the list`);
  }
} catch (e) {
  bad((e as Error).message.slice(0, 300));
}

console.log("\nDocling");
if (!config.docling.url) bad("DOCLING_SERVICE_URL not set");
else {
  try {
    const pdf = fs.readFileSync(path.join(config.samplesDir, "shipment_a.pdf"));
    const { doc, ms } = await convertWithDocling(pdf, "shipment_a.pdf");
    const pages = doclingPages(doc, new Map());
    ok(`converted shipment_a.pdf in ${ms} ms: ${pages.length} pages, ${pages.reduce((a, p) => a + p.cells.length, 0)} positioned items`);
    console.log("  first rows of page 1:");
    for (const r of pages[0]?.rows.slice(0, 8) ?? []) console.log(`    ${r.text}`);
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(path.join(config.dataDir, "probe-docling.json"), JSON.stringify(doc, null, 1));
  } catch (e) {
    bad((e as Error).message.slice(0, 300));
  }
}
