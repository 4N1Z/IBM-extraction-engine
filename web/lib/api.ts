export type DocType = "invoice" | "packing_list" | "bill_of_lading";
export type BBox = [number, number, number, number];
export type FieldValue = string | number | string[] | null;

export interface Field {
  value: FieldValue;
  raw: string | null;
  evidence: { page: number; text: string; bbox: BBox | null } | null;
  confidence: number;
  status: "ok" | "review" | "corrected" | "accepted";
  readings: { by: string; value: FieldValue }[];
  parts?: { A: number; R: number; Q: number; E: number };
  flags: string[];
}
export type FieldMap = Record<string, Field>;

export interface ExtractedDoc {
  id: string;
  type: DocType;
  pages: number[];
  method: string;
  header: FieldMap;
  lines: FieldMap[];
  status: "ok" | "review";
  notes: string[];
}

export interface Pair {
  label: string;
  left: { path: string; value: FieldValue };
  right: { path: string; value: FieldValue };
}
export interface RuleResult {
  id: string;
  name: string;
  severity: "error" | "warning";
  outcome: "pass" | "warn" | "fail";
  message: string;
  fields: string[];
  pairs: Pair[];
}

export interface Stage {
  key: string;
  label: string;
  status: "pending" | "running" | "done" | "skipped" | "error";
  ms: number | null;
  detail: string;
}

export interface FileState {
  id: string;
  name: string;
  sha256: string;
  status: "processing" | "review" | "approved" | "failed";
  route: "straight-through" | "review" | null;
  reasons: string[];
  stages: Stage[];
  engine: { parser: string; reader: string; model: string | null; visionModel: string | null; watsonx: boolean; docling: boolean };
  pages: { page: number; width: number; height: number; quality: number; label: string; method: string }[];
  docs: ExtractedDoc[];
  rules: RuleResult[];
  output: unknown | null;
  outputHash: string | null;
  approval: { by: string; at: string; override: string | null } | null;
  error: string | null;
  rejected?: boolean;
  replayOf?: { snapshot: string; recordedAt: string } | null;
  startedAt: string;
  totalMs: number | null;
}

export interface FieldSpec { key: string; label: string; kind: string }
export interface DocSpec { title: string; short: string; header: FieldSpec[]; lineKey: string; lineLabel: string; line: FieldSpec[] }
export interface Health {
  ok: boolean;
  watsonx: { enabled: boolean; configured?: boolean; unavailable?: string | null; url: string; model: string; visionModel: string };
  docling: { enabled: boolean };
  auditKey: string;
  rules: { id: string; name: string; logic: string }[];
  specs: Record<DocType, DocSpec>;
  thresholds: { accept: number; red: number; wA: number; wR: number; wQ: number; wE: number };
  reviewer: string;
}

export interface AuditEntry {
  seq: number;
  ts: string;
  actor: string;
  action: string;
  target: string | null;
  before: any;
  after: any;
  reason: string | null;
  prev_hash: string;
  hash: string;
  signature: string;
}
export interface ChainCheck { ok: boolean; count: number; checkedAt: string; head: string | null; key: string; problems: { seq: number; problem: string }[] }

export interface Snapshot {
  id: string;
  label: string;
  name: string;
  recordedAt: string;
  sourceFileId: string;
  totalMs: number | null;
  route: string | null;
  flagged: string[];
  pages: number;
  engine: FileState["engine"];
}
export interface Sample { id: string; name: string; purpose: string; note: string; demo: boolean; expect: { flagged: string[]; route: string } | null; available: boolean; bytes: number }

export const API = "/api";

async function j<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any).error ?? `Request failed (${res.status})`);
  return body as T;
}

export const api = {
  health: () => fetch(`${API}/health`, { cache: "no-store" }).then((r) => j<Health>(r)),
  samples: () => fetch(`${API}/samples`, { cache: "no-store" }).then((r) => j<Sample[]>(r)),
  snapshots: () => fetch(`${API}/demo/snapshots`, { cache: "no-store" }).then((r) => j<Snapshot[]>(r)),
  recordable: () => fetch(`${API}/demo/recordable`, { cache: "no-store" }).then((r) => j<{ id: string; name: string; recordedAt: string; totalMs: number | null; route: string | null; flagged: string[] }[]>(r)),
  snapshot: (fileId: string, label?: string) =>
    fetch(`${API}/demo/snapshots`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileId, label }) }).then((r) => j<Snapshot>(r)),
  runSnapshot: (id: string, speed = 1) =>
    fetch(`${API}/demo/snapshots/${id}/run`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ speed }) }).then((r) => j<{ file_id: string }>(r)),
  deleteSnapshot: (id: string) => fetch(`${API}/demo/snapshots/${id}`, { method: "DELETE" }).then((r) => j<{ ok: boolean }>(r)),
  runSample: (id: string) => fetch(`${API}/samples/${id}/run`, { method: "POST" }).then((r) => j<{ file_id: string }>(r)),
  upload: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return fetch(`${API}/files`, { method: "POST", body: fd }).then((r) => j<{ file_id: string }>(r));
  },
  files: () => fetch(`${API}/files`, { cache: "no-store" }).then((r) => j<{ id: string; name: string; created: string; status: string; pinned: number }[]>(r)),
  file: (id: string) => fetch(`${API}/files/${id}`, { cache: "no-store" }).then((r) => j<FileState>(r)),
  correct: (id: string, path: string, value: string, reason: string) =>
    fetch(`${API}/files/${id}/fields/${encodeURIComponent(path)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value, reason }) }).then((r) => j<FileState>(r)),
  accept: (id: string, path: string) => fetch(`${API}/files/${id}/fields/${encodeURIComponent(path)}/accept`, { method: "POST" }).then((r) => j<FileState>(r)),
  approve: (id: string, reason?: string) =>
    fetch(`${API}/files/${id}/approve`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) }).then((r) => j<FileState>(r)),
  audit: (id: string) => fetch(`${API}/files/${id}/audit`, { cache: "no-store" }).then((r) => j<{ entries: AuditEntry[]; chain: ChainCheck }>(r)),
  verify: (id: string) => fetch(`${API}/files/${id}/audit/verify`, { method: "POST" }).then((r) => j<ChainCheck>(r)),
  replay: (id: string) => fetch(`${API}/files/${id}/replay`, { cache: "no-store" }).then((r) => j<{ ok: boolean; rebuiltHash: string; approvedHash: string; corrections: number }>(r)),
  pin: (id: string, pinned: boolean) => fetch(`${API}/files/${id}/pin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pinned }) }).then((r) => j<{ ok: boolean }>(r)),
};

export const pageUrl = (id: string, n: number) => `${API}/files/${id}/pages/${n}.png`;

/* ---------- helpers ---------- */

export function fieldAt(s: FileState, path: string): Field | null {
  const [type, part, a, b] = path.split(".");
  const d = s.docs.find((x) => x.type === type);
  if (!d) return null;
  return part === "header" ? (d.header[a] ?? null) : (d.lines[Number(a)]?.[b] ?? null);
}

export function fmtValue(v: FieldValue, kind?: string): string {
  if (v === null || v === undefined) return "—";
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "number") return v.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: kind === "money" ? 2 : 0 });
  return String(v);
}

export const DOC_ORDER: DocType[] = ["invoice", "packing_list", "bill_of_lading"];
export const READER_LABEL: Record<string, string> = {
  granite: "Granite",
  "text-layer": "PDF text layer",
  "granite-vision": "Vision model",
  "docling-reader": "Docling reader",
};
