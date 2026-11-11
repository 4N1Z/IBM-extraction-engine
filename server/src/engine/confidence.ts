/**
 * confidence = 0.4·A + 0.3·R + 0.2·Q + 0.1·E, from evidence we can check,
 * never from the model's opinion of itself.
 *   A agreement: 1 both readings match, 0.6 only one reading, 0 they disagree
 *   R rules:     1 every touching rule passes, 0.5 a warning, 0 an error
 *   Q page:      1.0 digital, 0.7 scanned
 *   E evidence:  1 source text found on the page, else 0
 */
import { config } from "../config.js";
import type { ParsedPage } from "./layout.js";
import { sameValue } from "./normalize.js";
import type { RuleResult } from "./rules.js";
import { SPECS, type ExtractedDoc, type Field, type FieldKind } from "./schemas.js";

export function agreement(kind: FieldKind, f: Field): number {
  const vals = f.readings.filter((r) => r.value !== null);
  if (vals.length < 2) return 0.6; // only one reading exists
  return vals.every((r) => sameValue(kind, r.value, vals[0].value)) ? 1 : 0;
}

export function ruleScore(path: string, rules: RuleResult[]): number {
  let r = 1;
  for (const res of rules) {
    if (!res.fields.includes(path) || res.outcome === "pass") continue;
    // a "could not check" warning is about missing data, not this field
    if (res.message.startsWith("Could not check")) continue;
    const touched = res.pairs.length ? res.pairs.some((p) => p.left.path === path || p.right.path === path) : true;
    if (!touched) continue;
    r = Math.min(r, res.severity === "error" && res.outcome === "fail" ? 0 : 0.5);
  }
  return r;
}

export function scoreField(kind: FieldKind, f: Field, path: string, rules: RuleResult[], quality: Map<number, number>, pages: number[]) {
  const { wA, wR, wQ, wE, accept } = config.confidence;
  if (f.status === "corrected" || f.status === "accepted") return; // a person has decided
  const A = agreement(kind, f);
  const R = ruleScore(path, rules);
  const Q = f.evidence ? (quality.get(f.evidence.page) ?? 1) : Math.min(...pages.map((p) => quality.get(p) ?? 1));
  const E = f.evidence ? 1 : 0;
  f.parts = { A, R, Q, E };
  f.confidence = f.value === null ? 0 : Math.round((wA * A + wR * R + wQ * Q + wE * E) * 100) / 100;
  f.status = f.confidence >= accept ? "ok" : "review";
}

export function scoreDoc(doc: ExtractedDoc, rules: RuleResult[], pages: ParsedPage[]) {
  const quality = new Map(pages.map((p) => [p.page, p.quality]));
  const spec = SPECS[doc.type];
  for (const s of spec.header) scoreField(s.kind, doc.header[s.key], `${doc.type}.header.${s.key}`, rules, quality, doc.pages);
  doc.lines.forEach((l, i) => spec.line.forEach((s) => l[s.key] && scoreField(s.kind, l[s.key], `${doc.type}.lines.${i}.${s.key}`, rules, quality, doc.pages)));
  const all = [...Object.values(doc.header), ...doc.lines.flatMap((l) => Object.values(l))];
  doc.status = all.some((f) => f.status === "review") ? "review" : "ok";
}

export const band = (c: number) => (c >= config.confidence.accept ? "ok" : c >= config.confidence.red ? "review" : "red");
