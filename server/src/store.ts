import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";

fs.mkdirSync(config.dataDir, { recursive: true });
export const db = new DatabaseSync(path.join(config.dataDir, "demo.sqlite"));

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, sha256 TEXT NOT NULL, created TEXT NOT NULL,
    status TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit (
    file_id TEXT NOT NULL, seq INTEGER NOT NULL, ts TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
    target TEXT, before TEXT, after TEXT, reason TEXT, prev_hash TEXT NOT NULL, hash TEXT NOT NULL, signature TEXT NOT NULL,
    PRIMARY KEY (file_id, seq)
  );
  -- the audit table is append-only
  CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
`);

export const fileDir = (id: string) => path.join(config.dataDir, "files", id);

export interface FileRow {
  id: string;
  name: string;
  sha256: string;
  created: string;
  status: string;
  pinned: number;
  state: string;
}

export function saveFile(id: string, name: string, sha256: string, status: string, state: unknown) {
  db.prepare(
    `INSERT INTO files (id, name, sha256, created, status, state) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET status = excluded.status, state = excluded.state, sha256 = excluded.sha256`,
  ).run(id, name, sha256, new Date().toISOString(), status, JSON.stringify(state));
}

export function getFile(id: string): FileRow | undefined {
  return db.prepare(`SELECT * FROM files WHERE id = ?`).get(id) as FileRow | undefined;
}

export function listFiles(): Omit<FileRow, "state">[] {
  return db.prepare(`SELECT id, name, sha256, created, status, pinned FROM files ORDER BY created DESC LIMIT 50`).all() as any;
}

export function setPinned(id: string, pinned: boolean) {
  db.prepare(`UPDATE files SET pinned = ? WHERE id = ?`).run(pinned ? 1 : 0, id);
}
