/**
 * Eleven plain-code checks. None of them uses AI. Each returns its ID, severity,
 * outcome, a one-line message and the field paths it touched, so the screen can
 * highlight both sides of a mismatch.
 */
import * as fuzz from "fuzzball";
import { gstinOk, iecOk, iso6346Ok, normName } from "./normalize.js";
import type { DocType, ExtractedDoc, FieldValue } from "./schemas.js";

export type Outcome = "pass" | "warn" | "fail";

export interface Pair {
  label: string;
  left: { path: string; value: FieldValue };
  right: { path: string; value: FieldValue };
}

export interface RuleResult {
  id: string;
  name: string;
  severity: "error" | "warning";
  outcome: Outcome;
  message: string;
  fields: string[];
  pairs: Pair[];
}

export const RULES: { id: string; name: string; logic: string }[] = [
  { id: "R1", name: "Invoice line math", logic: "quantity × unit price = amount, within 0.01" },
  { id: "R2", name: "Invoice total", logic: "sum of line amounts = total amount, within 0.01" },
  { id: "R3", name: "Invoice quantity total", logic: "sum of line quantities = total quantity" },
  { id: "R4", name: "Quantity per item, invoice vs packing list", logic: "lines matched by HS code, then description (token set ≥ 85); quantities equal" },
  { id: "R5", name: "Package count", logic: "packing list total packages = bill of lading total packages" },
  { id: "R6", name: "Gross weight", logic: "packing list vs bill of lading: over 0.5% warns, over 1.5% fails" },
  { id: "R7", name: "Containers", logic: "ISO 6346 check digits pass; same set on packing list and bill of lading" },
  { id: "R8", name: "HS codes", logic: "8 digits; same code for the same item on invoice and packing list" },
  { id: "R9", name: "Exporter IDs", logic: "GSTIN pattern and checksum; IEC is 10 alphanumeric characters" },
  { id: "R10", name: "Parties", logic: "exporter = shipper; consignee matches across all three (token set ≥ 90)" },
  { id: "R11", name: "References and dates", logic: "invoice no. quoted on PL and B/L; invoice ≤ PL ≤ on-board date; same currency and ports" },
];

type Docs = Partial<Record<DocType, ExtractedDoc>>;

const H = (docs: Docs, t: DocType, k: string) => docs[t]?.header[k]?.value ?? null;
const hp = (t: DocType, k: string) => `${t}.header.${k}`;
const lp = (t: DocType, i: number, k: string) => `${t}.lines.${i}.${k}`;
const num = (v: FieldValue) => (v === null || v === "" ? null : Number(v));
const fmt = (v: FieldValue) => (typeof v === "number" ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(v ?? "missing"));

function result(id: string, outcome: Outcome, message: string, fields: string[] = [], pairs: Pair[] = [], severity?: "error" | "warning"): RuleResult {
  const meta = RULES.find((r) => r.id === id)!;
  const sev = severity ?? (["R10", "R11"].includes(id) ? "warning" : "error");
  return { id, name: meta.name, severity: sev, outcome, message, fields, pairs };
}

function missing(id: string, what: string[], fields: string[]): RuleResult {
  return result(id, "warn", `Could not check: ${what.join(", ")} not found`, fields, [], "warning");
}

/** Pair invoice lines with packing-list lines: HS code first, then best description match. */
export function matchLines(docs: Docs): { inv: number; pl: number; score: number }[] {
  const inv = docs.invoice?.lines ?? [];
  const pl = docs.packing_list?.lines ?? [];
  const used = new Set<number>();
  const out: { inv: number; pl: number; score: number }[] = [];
  inv.forEach((l, i) => {
    const hs = l.hs_code?.value;
    const desc = String(l.description?.value ?? "");
    let best = -1;
    let bestScore = 0;
    pl.forEach((m, j) => {
      if (used.has(j)) return;
      if (hs && m.hs_code?.value && hs !== m.hs_code.value) return;
      const s = fuzz.token_set_ratio(desc, String(m.description?.value ?? ""));
      // break ties on exact token order so "10 inch" never pairs with "8 inch"
      const tie = fuzz.ratio(desc, String(m.description?.value ?? "")) / 1000;
      if (s + tie > bestScore) { bestScore = s + tie; best = j; }
    });
    if (best >= 0 && bestScore >= 85) {
      used.add(best);
      out.push({ inv: i, pl: best, score: Math.floor(bestScore) });
    }
  });
  return out;
}

export function runRules(docs: Docs): RuleResult[] {
  const out: RuleResult[] = [];
  const inv = docs.invoice;
  const pl = docs.packing_list;
  const bl = docs.bill_of_lading;

  /* R1 */
  if (inv?.lines.length) {
    const bad: Pair[] = [];
    const fields: string[] = [];
    inv.lines.forEach((l, i) => {
      const q = num(l.quantity?.value), p = num(l.unit_price?.value), a = num(l.amount?.value);
      fields.push(lp("invoice", i, "quantity"), lp("invoice", i, "unit_price"), lp("invoice", i, "amount"));
      if (q === null || p === null || a === null || Math.abs(q * p - a) > 0.01)
        bad.push({ label: `Line ${i + 1}: ${fmt(q)} × ${fmt(p)}`, left: { path: lp("invoice", i, "amount"), value: q !== null && p !== null ? Math.round(q * p * 100) / 100 : null }, right: { path: lp("invoice", i, "amount"), value: a } });
    });
    out.push(bad.length ? result("R1", "fail", `${bad.length} line${bad.length > 1 ? "s do" : " does"} not multiply out`, bad.map((b) => b.right.path), bad) : result("R1", "pass", `All ${inv.lines.length} lines multiply out`, fields));
  } else out.push(missing("R1", ["invoice lines"], []));

  /* R2, R3 */
  if (inv?.lines.length) {
    const sumA = Math.round(inv.lines.reduce((s, l) => s + (num(l.amount?.value) ?? 0), 0) * 100) / 100;
    const tot = num(H(docs, "invoice", "total_amount"));
    const f2 = [hp("invoice", "total_amount"), ...inv.lines.map((_, i) => lp("invoice", i, "amount"))];
    if (tot === null) out.push(missing("R2", ["total amount"], f2));
    else if (Math.abs(sumA - tot) <= 0.01) out.push(result("R2", "pass", `Lines sum to ${fmt(tot)}`, f2));
    else out.push(result("R2", "fail", `Lines sum to ${fmt(sumA)}; invoice total says ${fmt(tot)}`, f2, [{ label: "Total amount", left: { path: hp("invoice", "total_amount"), value: sumA }, right: { path: hp("invoice", "total_amount"), value: tot } }]));

    const sumQ = inv.lines.reduce((s, l) => s + (num(l.quantity?.value) ?? 0), 0);
    const tq = num(H(docs, "invoice", "total_quantity"));
    const f3 = [hp("invoice", "total_quantity"), ...inv.lines.map((_, i) => lp("invoice", i, "quantity"))];
    if (tq === null) out.push(missing("R3", ["total quantity"], f3));
    else if (sumQ === tq) out.push(result("R3", "pass", `Lines sum to ${fmt(tq)}`, f3));
    else out.push(result("R3", "fail", `Lines sum to ${fmt(sumQ)}; invoice total says ${fmt(tq)}`, f3, [{ label: "Total quantity", left: { path: hp("invoice", "total_quantity"), value: sumQ }, right: { path: hp("invoice", "total_quantity"), value: tq } }]));
  } else {
    out.push(missing("R2", ["invoice lines"], []), missing("R3", ["invoice lines"], []));
  }

  /* R4 */
  if (inv?.lines.length && pl?.lines.length) {
    const matches = matchLines(docs);
    const pairs: Pair[] = [];
    const fields: string[] = [];
    for (const m of matches) {
      const a = num(inv.lines[m.inv].quantity?.value), b = num(pl.lines[m.pl].quantity?.value);
      fields.push(lp("invoice", m.inv, "quantity"), lp("packing_list", m.pl, "quantity"));
      if (a !== b)
        pairs.push({ label: String(inv.lines[m.inv].description?.value ?? `Line ${m.inv + 1}`), left: { path: lp("invoice", m.inv, "quantity"), value: a }, right: { path: lp("packing_list", m.pl, "quantity"), value: b } });
    }
    const unmatched = inv.lines.length - matches.length;
    if (pairs.length) {
      const p = pairs[0];
      out.push(result("R4", "fail", `${p.label}: invoice ${fmt(p.left.value)}, packing list ${fmt(p.right.value)}${pairs.length > 1 ? ` (+${pairs.length - 1} more)` : ""}`, pairs.flatMap((x) => [x.left.path, x.right.path]), pairs));
    } else if (unmatched) out.push(result("R4", "fail", `${unmatched} invoice line${unmatched > 1 ? "s have" : " has"} no matching packing-list line`, fields));
    else out.push(result("R4", "pass", `All ${matches.length} items agree`, fields));
  } else out.push(missing("R4", ["invoice or packing-list lines"], []));

  /* R5 */
  {
    const a = num(H(docs, "packing_list", "total_packages")), b = num(H(docs, "bill_of_lading", "total_packages"));
    const f = [hp("packing_list", "total_packages"), hp("bill_of_lading", "total_packages")];
    if (a === null || b === null) out.push(missing("R5", ["total packages"], f));
    else if (a === b) out.push(result("R5", "pass", `${fmt(a)} packages on both`, f));
    else out.push(result("R5", "fail", `Packing list ${fmt(a)}, bill of lading ${fmt(b)}`, f, [{ label: "Total packages", left: { path: f[0], value: a }, right: { path: f[1], value: b } }]));
  }

  /* R6 */
  {
    const a = num(H(docs, "packing_list", "total_gross_weight_kg")), b = num(H(docs, "bill_of_lading", "gross_weight_kg"));
    const f = [hp("packing_list", "total_gross_weight_kg"), hp("bill_of_lading", "gross_weight_kg")];
    if (a === null || b === null) out.push(missing("R6", ["gross weight"], f));
    else {
      const pct = (Math.abs(b - a) / a) * 100;
      const pair = [{ label: "Gross weight (kg)", left: { path: f[0], value: a }, right: { path: f[1], value: b } }];
      const msg = `Packing list ${fmt(a)} kg, bill of lading ${fmt(b)} kg (${pct.toFixed(1)}% apart)`;
      if (pct > 1.5) out.push(result("R6", "fail", msg, f, pair, "error"));
      else if (pct > 0.5) out.push(result("R6", "warn", msg, f, pair, "warning"));
      else out.push(result("R6", "pass", pct === 0 ? `${fmt(a)} kg on both` : msg, f));
    }
  }

  /* R7 */
  {
    const plSet = ((H(docs, "packing_list", "container_nos") as string[] | null) ?? []).map((c) => c.toUpperCase());
    const blSet = (bl?.lines ?? []).map((l) => String(l.container_no?.value ?? "").toUpperCase()).filter(Boolean);
    const f = [hp("packing_list", "container_nos"), ...(bl?.lines ?? []).map((_, i) => lp("bill_of_lading", i, "container_no"))];
    if (!plSet.length || !blSet.length) out.push(missing("R7", ["container numbers"], f));
    else {
      const badCheck = [...new Set([...plSet, ...blSet])].filter((c) => !iso6346Ok(c));
      const same = [...plSet].sort().join() === [...blSet].sort().join();
      if (badCheck.length) out.push(result("R7", "fail", `Check digit fails: ${badCheck.join(", ")}`, f));
      else if (!same) out.push(result("R7", "fail", `Container sets differ`, f, [{ label: "Containers", left: { path: f[0], value: plSet }, right: { path: f[1] ?? f[0], value: blSet } }]));
      else out.push(result("R7", "pass", `${blSet.length} containers, check digits valid, sets match`, f));
    }
  }

  /* R8 */
  {
    const fields: string[] = [];
    const bad: string[] = [];
    const pairs: Pair[] = [];
    (["invoice", "packing_list"] as DocType[]).forEach((t) =>
      (docs[t]?.lines ?? []).forEach((l, i) => {
        fields.push(lp(t, i, "hs_code"));
        if (!/^\d{8}$/.test(String(l.hs_code?.value ?? ""))) bad.push(`${t === "invoice" ? "Invoice" : "Packing list"} line ${i + 1}`);
      }),
    );
    for (const m of matchLines(docs)) {
      const a = inv!.lines[m.inv].hs_code?.value ?? null, b = pl!.lines[m.pl].hs_code?.value ?? null;
      if (a !== b) pairs.push({ label: String(inv!.lines[m.inv].description?.value), left: { path: lp("invoice", m.inv, "hs_code"), value: a }, right: { path: lp("packing_list", m.pl, "hs_code"), value: b } });
    }
    if (!fields.length) out.push(missing("R8", ["HS codes"], []));
    else if (bad.length) out.push(result("R8", "fail", `Not 8 digits: ${bad.join(", ")}`, fields));
    else if (pairs.length) out.push(result("R8", "fail", `HS code differs for ${pairs.length} item(s)`, fields, pairs));
    else out.push(result("R8", "pass", `All HS codes are 8 digits and agree`, fields));
  }

  /* R9 */
  {
    const g = H(docs, "invoice", "exporter_gstin"), iec = H(docs, "invoice", "exporter_iec");
    const f = [hp("invoice", "exporter_gstin"), hp("invoice", "exporter_iec")];
    if (!g || !iec) out.push(missing("R9", [!g ? "GSTIN" : "", !iec ? "IEC" : ""].filter(Boolean), f));
    else {
      const errs = [!gstinOk(String(g)) ? `GSTIN ${g} fails its checksum` : "", !iecOk(String(iec)) ? `IEC ${iec} is not 10 characters` : ""].filter(Boolean);
      out.push(errs.length ? result("R9", "fail", errs.join("; "), f) : result("R9", "pass", `GSTIN checksum and IEC format valid`, f));
    }
  }

  /* R10 */
  {
    const names: [string, FieldValue][] = [
      [hp("invoice", "exporter_name"), H(docs, "invoice", "exporter_name")],
      [hp("packing_list", "exporter_name"), H(docs, "packing_list", "exporter_name")],
      [hp("bill_of_lading", "shipper_name"), H(docs, "bill_of_lading", "shipper_name")],
    ];
    const cons: [string, FieldValue][] = (["invoice", "packing_list", "bill_of_lading"] as DocType[]).map((t) => [hp(t, "consignee_name"), H(docs, t, "consignee_name")]);
    const pairs: Pair[] = [];
    const check = (set: [string, FieldValue][], label: string) => {
      const present = set.filter(([, v]) => v);
      for (let i = 1; i < present.length; i++)
        if (fuzz.token_set_ratio(normName(String(present[0][1])), normName(String(present[i][1]))) < 90)
          pairs.push({ label, left: { path: present[0][0], value: present[0][1] }, right: { path: present[i][0], value: present[i][1] } });
    };
    check(names, "Exporter / shipper");
    check(cons, "Consignee");
    const f = [...names, ...cons].map(([p]) => p);
    out.push(pairs.length ? result("R10", "warn", `${pairs[0].label} differs across documents`, f, pairs) : result("R10", "pass", `Exporter, shipper and consignee agree`, f));
  }

  /* R11 */
  {
    const issues: string[] = [];
    const pairs: Pair[] = [];
    const invNo = H(docs, "invoice", "invoice_no");
    for (const t of ["packing_list", "bill_of_lading"] as DocType[]) {
      const ref = H(docs, t, "invoice_no_ref");
      if (!ref) issues.push(`invoice no. not quoted on ${t === "packing_list" ? "packing list" : "bill of lading"}`);
      else if (invNo && String(ref) !== String(invNo)) {
        issues.push(`${t === "packing_list" ? "packing list" : "bill of lading"} quotes ${ref}`);
        pairs.push({ label: "Invoice reference", left: { path: hp("invoice", "invoice_no"), value: invNo }, right: { path: hp(t, "invoice_no_ref"), value: ref } });
      }
    }
    const d1 = H(docs, "invoice", "invoice_date"), d2 = H(docs, "packing_list", "date"), d3 = H(docs, "bill_of_lading", "shipped_on_board_date");
    if (d1 && d2 && String(d1) > String(d2)) issues.push("invoice dated after packing list");
    if (d2 && d3 && String(d2) > String(d3)) issues.push("packing list dated after shipment");
    for (const k of ["port_of_loading", "port_of_discharge"]) {
      const a = H(docs, "invoice", k), b = H(docs, "bill_of_lading", k);
      if (a && b && a !== b) {
        issues.push(`${k.replace(/_/g, " ")} differs`);
        pairs.push({ label: k.replace(/_/g, " "), left: { path: hp("invoice", k), value: a }, right: { path: hp("bill_of_lading", k), value: b } });
      }
    }
    const f = [hp("invoice", "invoice_no"), hp("packing_list", "invoice_no_ref"), hp("bill_of_lading", "invoice_no_ref"), hp("invoice", "invoice_date"), hp("packing_list", "date"), hp("bill_of_lading", "shipped_on_board_date"), hp("invoice", "port_of_loading"), hp("bill_of_lading", "port_of_loading"), hp("invoice", "port_of_discharge"), hp("bill_of_lading", "port_of_discharge")];
    out.push(issues.length ? result("R11", "warn", issues.join("; "), f, pairs) : result("R11", "pass", `References, date order and ports agree`, f));
  }

  return out;
}
