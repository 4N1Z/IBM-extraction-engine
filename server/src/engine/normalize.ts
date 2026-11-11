import type { FieldKind, FieldValue } from "./schemas.js";

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Dates to ISO (YYYY-MM-DD). Accepts "14 Oct 2026", "Oct 14, 2026", "14/10/2026", "14.10.2026", ISO. */
export function normDate(s: string): string | null {
  const t = s.trim().replace(/,/g, " ").replace(/\s+/g, " ");
  let m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = t.match(/(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s](\d{4})/);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[2].slice(0, 3).toLowerCase()])}-${pad(+m[1])}`;
  m = t.match(/([A-Za-z]{3,9})\s(\d{1,2})\s(\d{4})/);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[1].slice(0, 3).toLowerCase()])}-${pad(+m[2])}`;
  m = t.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/); // Indian documents print day first
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return null;
}

/** Numbers without commas, currency or units. Pounds are converted to kg. */
export function normNumber(v: string | number): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  v = String(v);
  const lbs = /\b(lbs?|pounds?)\b/i.test(v);
  const m = v.replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  if (!m) return null;
  const n = parseFloat(m[0]);
  return lbs ? Math.round(n * 0.45359237 * 100) / 100 : n;
}

const PORTS: Record<string, string> = {
  cochin: "INCOK", kochi: "INCOK", "cochin port": "INCOK", "jebel ali": "AEJEA", jeddah: "SAJED", rotterdam: "NLRTM", dubai: "AEDXB", "nhava sheva": "INNSA", mundra: "INMUN",
};

/** Ports to UN/LOCODE where printed (or where the name is unambiguous). */
export function normPort(s: string): string {
  const code = s.match(/\b([A-Z]{2}\s?[A-Z0-9]{3})\b(?=\)?\s*$)/) ?? s.match(/\(([A-Z]{2}\s?[A-Z0-9]{3})\)/);
  if (code) return code[1].replace(/\s/g, "");
  const low = s.toLowerCase();
  for (const [name, c] of Object.entries(PORTS)) if (low.includes(name)) return c;
  return s.trim().toUpperCase();
}

/** Names upper-cased and trimmed, for matching only. */
export function normName(s: string): string {
  return s.toUpperCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
}

export function normCode(s: string): string {
  return s.trim().replace(/\s+/g, " ").toUpperCase();
}

export function normalize(kind: FieldKind, v: unknown): FieldValue {
  // models sometimes wrap a value: {"value": ...}
  if (v && typeof v === "object" && !Array.isArray(v)) v = (v as any).value ?? null;
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" && typeof v !== "number" && !Array.isArray(v)) v = String(v);
  if (kind === "list") {
    const arr = Array.isArray(v) ? v.map(String) : String(v).split(/[,;\n]| and /);
    const out = arr.map((x) => x.replace(/\s+/g, "").toUpperCase()).filter(Boolean);
    return out.length ? out : null;
  }
  if (kind === "number") return normNumber(v as string | number);
  const s = String(v).trim();
  if (!s) return null;
  if (kind === "date") return normDate(s);
  if (kind === "port") return normPort(s);
  if (kind === "code") return normCode(s);
  return s.replace(/\s+/g, " ");
}

/** Equality after normalisation, used to compare two readings of the same field. */
export function sameValue(kind: FieldKind, a: FieldValue, b: FieldValue): boolean {
  if (a === null || b === null) return a === b;
  if (kind === "number") return Math.abs(Number(a) - Number(b)) < 0.005;
  if (kind === "list") return [...(a as string[])].sort().join(",") === [...(b as string[])].sort().join(",");
  return normName(String(a)) === normName(String(b));
}

/* ---------- identifiers ---------- */

/** ISO 6346 container check digit, e.g. CSQU3054383 -> 3 */
export function iso6346CheckDigit(first10: string): number {
  const values: Record<string, number> = {};
  let v = 10;
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    if (v % 11 === 0) v++;
    values[ch] = v++;
  }
  const total = [...first10].reduce((sum, ch, i) => sum + (/[A-Z]/.test(ch) ? values[ch] : Number(ch)) * 2 ** i, 0);
  return (total % 11) % 10;
}

export function iso6346Ok(c: string): boolean {
  const s = c.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{4}\d{7}$/.test(s)) return false;
  return iso6346CheckDigit(s.slice(0, 10)) === Number(s[10]);
}

const GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function gstinCheckChar(first14: string): string {
  let total = 0;
  [...first14].forEach((ch, i) => {
    const p = GST_CHARS.indexOf(ch) * (i % 2 ? 2 : 1);
    total += Math.floor(p / 36) + (p % 36);
  });
  return GST_CHARS[(36 - (total % 36)) % 36];
}

export function gstinOk(g: string): boolean {
  const s = g.replace(/\s/g, "").toUpperCase();
  return GSTIN_RE.test(s) && gstinCheckChar(s.slice(0, 14)) === s[14];
}

export function iecOk(s: string): boolean {
  return /^[A-Z0-9]{10}$/.test(s.replace(/\s/g, "").toUpperCase());
}
