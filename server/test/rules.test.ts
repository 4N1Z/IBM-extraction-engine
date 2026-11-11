import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { gstinOk, iecOk, iso6346Ok, normDate, normNumber, normPort } from "../src/engine/normalize.js";
import { runRules } from "../src/engine/rules.js";
import { emptyField, type DocType, type ExtractedDoc, type FieldMap } from "../src/engine/schemas.js";

const SAMPLES = path.resolve(import.meta.dirname, "../../samples");

/** Build extracted documents straight from an answer key, so the rules are tested without any model. */
export function docsFromAnswers(id: string, file = path.join(SAMPLES, `shipment_${id}.answers.json`)): Partial<Record<DocType, ExtractedDoc>> {
  const key = JSON.parse(fs.readFileSync(file, "utf8"));
  const mk = (m: Record<string, unknown>): FieldMap => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...emptyField(), value: v as any }]));
  const out: Partial<Record<DocType, ExtractedDoc>> = {};
  for (const t of ["invoice", "packing_list", "bill_of_lading"] as DocType[])
    if (key[t]) out[t] = { id: t, type: t, pages: [], method: "keyword", header: mk(key[t].header), lines: key[t].lines.map(mk), status: "ok", notes: [] };
  return out;
}

test("ISO 6346 check digit", () => {
  assert.equal(iso6346Ok("CSQU3054383"), true);
  assert.equal(iso6346Ok("CSQU3054384"), false);
  assert.equal(iso6346Ok("CSQU305438"), false);
});

test("GSTIN checksum and IEC format", () => {
  assert.equal(gstinOk("27AAPFU0939F1ZV"), true); // widely published valid example
  assert.equal(gstinOk("27AAPFU0939F1ZX"), false);
  assert.equal(gstinOk("32AAMFM4821Q1ZV"), true); // the demo exporter
  assert.equal(iecOk("AAMFM4821Q"), true);
  assert.equal(iecOk("AAMFM4821"), false);
});

test("normalisation", () => {
  assert.equal(normDate("14 Oct 2026"), "2026-10-14");
  assert.equal(normDate("14/10/2026"), "2026-10-14");
  assert.equal(normDate("Oct 14, 2026"), "2026-10-14");
  assert.equal(normNumber("USD 38,905.00"), 38905);
  assert.equal(normNumber("42,778.80 KGS"), 42778.8);
  assert.equal(normNumber("1,000 LBS"), 453.59);
  assert.equal(normPort("Cochin Port, India (INCOK)"), "INCOK");
  assert.equal(normPort("Jebel Ali, UAE"), "AEJEA");
});

test("shipment A passes all eleven rules", () => {
  const rules = runRules(docsFromAnswers("a"));
  assert.equal(rules.length, 11);
  assert.deepEqual(rules.filter((r) => r.outcome !== "pass").map((r) => `${r.id}: ${r.message}`), []);
});

test("shipment B fails exactly R4 and R6", () => {
  const rules = runRules(docsFromAnswers("b"));
  assert.deepEqual(rules.filter((r) => r.outcome !== "pass").map((r) => r.id), ["R4", "R6"]);
  const r4 = rules.find((r) => r.id === "R4")!;
  assert.equal(r4.pairs[0].left.value, 5000);
  assert.equal(r4.pairs[0].right.value, 4800);
  assert.equal(rules.find((r) => r.id === "R6")!.severity, "error");
});

const keyFiles = [SAMPLES, path.join(SAMPLES, "upload")].flatMap((d) =>
  fs.existsSync(d) ? fs.readdirSync(d).filter((x) => x.endsWith(".answers.json")).map((x) => path.join(d, x)) : [],
);
for (const f of keyFiles) {
  const key = JSON.parse(fs.readFileSync(f, "utf8"));
  test(`shipment ${key.shipment.toUpperCase()} (${key.purpose}) flags exactly ${key.expect.flagged.join(", ") || "nothing"}`, () => {
    const flagged = runRules(docsFromAnswers(key.shipment, f)).filter((r) => r.outcome !== "pass").map((r) => r.id);
    assert.deepEqual(flagged, key.expect.flagged);
  });
}

test("a bad GSTIN fails R9 (test file only, never in the demo)", () => {
  const d = docsFromAnswers("a");
  d.invoice!.header.exporter_gstin.value = "32AAMFM4821Q1ZX";
  assert.equal(runRules(d).find((r) => r.id === "R9")!.outcome, "fail");
});
