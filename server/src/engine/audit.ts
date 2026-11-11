/**
 * Hash-chained, Ed25519-signed audit log.
 *   hash      = SHA-256(prev_hash + canonical JSON of the entry)
 *   signature = Ed25519(hash), with a key created at first run
 * Verify re-checks every hash, link and signature. Replay rebuilds the final
 * JSON from the logged extraction plus the logged corrections.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { db } from "../store.js";

const KEY_DIR = path.join(config.dataDir, "keys");
const PRIV = path.join(KEY_DIR, "audit-ed25519.pem");
const PUB = path.join(KEY_DIR, "audit-ed25519.pub.pem");

function keys() {
  if (!fs.existsSync(PRIV)) {
    fs.mkdirSync(KEY_DIR, { recursive: true });
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
    fs.writeFileSync(PRIV, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    fs.writeFileSync(PUB, publicKey.export({ type: "spki", format: "pem" }));
  }
  return { priv: crypto.createPrivateKey(fs.readFileSync(PRIV)), pub: crypto.createPublicKey(fs.readFileSync(PUB)) };
}
const K = keys();

export const publicKeyPem = () => fs.readFileSync(PUB, "utf8");
export const publicKeyFingerprint = () => crypto.createHash("sha256").update(K.pub.export({ type: "spki", format: "der" })).digest("hex").slice(0, 16);

/** Canonical JSON: sorted keys, no whitespace. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as any)[k])}`).join(",")}}`;
}

export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const genesis = (fileId: string) => sha256(`genesis:${fileId}`);

export interface AuditEntry {
  file_id: string;
  seq: number;
  ts: string;
  actor: string;
  action: string;
  target: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  prev_hash: string;
  hash: string;
  signature: string;
}

const body = (e: Omit<AuditEntry, "prev_hash" | "hash" | "signature">) =>
  canonical({ file_id: e.file_id, seq: e.seq, ts: e.ts, actor: e.actor, action: e.action, target: e.target, before: e.before, after: e.after, reason: e.reason });

export function log(fileId: string, actor: string, action: string, opts: { target?: string; before?: unknown; after?: unknown; reason?: string } = {}): AuditEntry {
  const last = db.prepare(`SELECT seq, hash FROM audit WHERE file_id = ? ORDER BY seq DESC LIMIT 1`).get(fileId) as { seq: number; hash: string } | undefined;
  const e = {
    file_id: fileId,
    seq: (last?.seq ?? 0) + 1,
    ts: new Date().toISOString(),
    actor,
    action,
    target: opts.target ?? null,
    before: opts.before ?? null,
    after: opts.after ?? null,
    reason: opts.reason ?? null,
  };
  const prev_hash = last?.hash ?? genesis(fileId);
  const hash = sha256(prev_hash + body(e));
  const signature = crypto.sign(null, Buffer.from(hash, "hex"), K.priv).toString("base64");
  db.prepare(
    `INSERT INTO audit (file_id, seq, ts, actor, action, target, before, after, reason, prev_hash, hash, signature) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(e.file_id, e.seq, e.ts, e.actor, e.action, e.target, JSON.stringify(e.before), JSON.stringify(e.after), e.reason, prev_hash, hash, signature);
  return { ...e, prev_hash, hash, signature };
}

export function entries(fileId: string): AuditEntry[] {
  return (db.prepare(`SELECT * FROM audit WHERE file_id = ? ORDER BY seq`).all(fileId) as any[]).map((r) => ({
    ...r,
    before: JSON.parse(r.before ?? "null"),
    after: JSON.parse(r.after ?? "null"),
  }));
}

export interface ChainCheck {
  ok: boolean;
  count: number;
  checkedAt: string;
  head: string | null;
  key: string;
  problems: { seq: number; problem: string }[];
}

export function verify(fileId: string): ChainCheck {
  const list = entries(fileId);
  const problems: ChainCheck["problems"] = [];
  let prev = genesis(fileId);
  for (const e of list) {
    if (e.prev_hash !== prev) problems.push({ seq: e.seq, problem: "broken link to the previous entry" });
    const h = sha256(e.prev_hash + body(e));
    if (h !== e.hash) problems.push({ seq: e.seq, problem: "content does not match its hash" });
    if (!crypto.verify(null, Buffer.from(e.hash, "hex"), K.pub, Buffer.from(e.signature, "base64")))
      problems.push({ seq: e.seq, problem: "signature does not verify" });
    prev = e.hash;
  }
  return { ok: problems.length === 0, count: list.length, checkedAt: new Date().toISOString(), head: list.at(-1)?.hash ?? null, key: publicKeyFingerprint(), problems };
}
