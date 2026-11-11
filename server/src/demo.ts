/**
 * Demo backup. A snapshot keeps one finished run (PDF, parsed pages, page images
 * and the engine's results). Running it creates a new file that replays the
 * stages with the recorded timings and the recorded results, without calling
 * IBM. From then on it is an ordinary file: corrections, approval, the signed
 * audit chain, verify and replay all run for real.
 *
 * The run is marked as a replay (state.replayOf, and the reason on file.received),
 * so the screen and the audit trail never pass it off as a live extraction.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import { config } from "./config.js";
import * as audit from "./engine/audit.js";
import { renderPages } from "./engine/pdf.js";
import { finalize, values, type FileState } from "./engine/pipeline.js";
import { fileDir, getFile, saveFile } from "./store.js";

const DEMO_DIR = path.join(config.dataDir, "demo");
// Built-in recordings shipped with the repo (synthetic shipments A, B, C), so a fresh
// host has a demo before anyone records one. Page images render on first view.
const SEED_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "demo-seed");

/** Copy any built-in recording that is missing (and was not deleted) into the demo folder. */
export function seedSnapshots() {
  if (!fs.existsSync(SEED_DIR)) return;
  fs.mkdirSync(DEMO_DIR, { recursive: true });
  for (const id of fs.readdirSync(SEED_DIR)) {
    const dest = path.join(DEMO_DIR, id);
    if (fs.existsSync(dest) || fs.existsSync(path.join(DEMO_DIR, `.removed-${id}`))) continue;
    fs.mkdirSync(dest, { recursive: true });
    // meta.json last: a snapshot is listed only once it is complete
    for (const f of ["original.pdf", "parsed.json", "processed.json", "meta.json"]) fs.copyFileSync(path.join(SEED_DIR, id, f), path.join(dest, f));
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface SnapshotMeta {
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

function readMeta(id: string): SnapshotMeta | null {
  const p = path.join(DEMO_DIR, id, "meta.json");
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null;
}

export function listSnapshots(): SnapshotMeta[] {
  if (!fs.existsSync(DEMO_DIR)) return [];
  return fs
    .readdirSync(DEMO_DIR)
    .map(readMeta)
    .filter((m): m is SnapshotMeta => Boolean(m))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export async function createSnapshot(fileId: string, label?: string): Promise<SnapshotMeta> {
  const src = fileDir(fileId);
  const processed = path.join(src, "processed.json");
  if (!fs.existsSync(processed)) throw Object.assign(new Error("This file has no finished engine run to record"), { status: 409 });
  const snap: FileState & { recordedAt: string } = JSON.parse(fs.readFileSync(processed, "utf8"));
  if (snap.replayOf) throw Object.assign(new Error("This file is itself a replay; record the original run"), { status: 409 });
  const id = `s_${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
  const dir = path.join(DEMO_DIR, id);
  fs.mkdirSync(path.join(dir, "pages"), { recursive: true });
  fs.copyFileSync(path.join(src, "original.pdf"), path.join(dir, "original.pdf"));
  fs.copyFileSync(path.join(src, "parsed.json"), path.join(dir, "parsed.json"));
  fs.copyFileSync(processed, path.join(dir, "processed.json"));
  // page images too, so the demo needs nothing but this folder
  const imgs = await renderPages(fs.readFileSync(path.join(dir, "original.pdf")), 150);
  for (const [n, b] of imgs) fs.writeFileSync(path.join(dir, "pages", `${n}.png`), b);
  const meta: SnapshotMeta = {
    id,
    label: label?.trim() || snap.name.replace(/\.pdf$/i, ""),
    name: snap.name,
    recordedAt: snap.recordedAt,
    sourceFileId: fileId,
    totalMs: snap.totalMs,
    route: snap.route,
    flagged: snap.rules.filter((r) => r.outcome !== "pass").map((r) => r.id),
    pages: snap.pages.length,
    engine: snap.engine,
  };
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta, null, 2));
  return meta;
}

/** Start a replay of a snapshot as a new file. speed 1 = recorded timings. */
export function runSnapshot(snapId: string, speed = 1): string {
  const meta = readMeta(snapId);
  if (!meta) throw Object.assign(new Error("Snapshot not found"), { status: 404 });
  const dir = path.join(DEMO_DIR, snapId);
  const snap: FileState & { recordedAt: string } = JSON.parse(fs.readFileSync(path.join(dir, "processed.json"), "utf8"));

  const id = `f_${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`;
  const dest = fileDir(id);
  fs.mkdirSync(path.join(dest, "pages"), { recursive: true });
  fs.copyFileSync(path.join(dir, "original.pdf"), path.join(dest, "original.pdf"));
  fs.copyFileSync(path.join(dir, "parsed.json"), path.join(dest, "parsed.json"));
  if (fs.existsSync(path.join(dir, "pages"))) for (const f of fs.readdirSync(path.join(dir, "pages"))) fs.copyFileSync(path.join(dir, "pages", f), path.join(dest, "pages", f));

  const s: FileState = {
    ...snap,
    id,
    status: "processing",
    route: null,
    reasons: [],
    stages: snap.stages.map((st) => ({ ...st, status: "pending", ms: null, detail: "" })),
    pages: [],
    docs: [],
    rules: [],
    output: null,
    outputHash: null,
    approval: null,
    error: null,
    startedAt: new Date().toISOString(),
    totalMs: null,
    replayOf: { snapshot: meta.label, recordedAt: snap.recordedAt },
  };
  const save = () => saveFile(s.id, s.name, s.sha256, s.status, s);
  save();
  audit.log(id, "engine", "file.received", {
    target: s.name,
    after: { name: s.name, bytes: fs.statSync(path.join(dest, "original.pdf")).size, sha256: s.sha256 },
    reason: `Replay of the run recorded ${new Date(snap.recordedAt).toISOString()}`,
  });

  setImmediate(async () => {
    const t0 = Date.now();
    for (const [i, rec] of snap.stages.entries()) {
      const st = s.stages[i];
      if (rec.status === "skipped") {
        st.status = "skipped";
        st.detail = rec.detail;
        save();
        continue;
      }
      st.status = "running";
      save();
      await sleep(Math.min(Math.max((rec.ms ?? 0) * speed, 250), 20_000));
      st.status = rec.status === "error" ? "error" : "done";
      st.ms = rec.ms;
      st.detail = rec.detail;
      switch (rec.key) {
        case "ingest":
          s.pages = snap.pages.map((p) => ({ ...p, label: "", method: "" }));
          audit.log(id, "engine", "file.parsed", { target: s.name, after: { pages: snap.pages.length, parser: snap.engine.parser, ms: rec.ms, scanned_pages: snap.pages.filter((p) => p.quality < 1).map((p) => p.page) } });
          break;
        case "classify":
          s.pages = snap.pages;
          for (const d of snap.docs) audit.log(id, "engine", "doc.classified", { target: d.type, after: { pages: d.pages, method: d.method } });
          break;
        case "extract":
          s.docs = snap.docs;
          for (const d of snap.docs) audit.log(id, "engine", "field.extracted", { target: d.type, after: { reader: snap.engine.reader, values: values(d) } });
          break;
        case "validate":
          s.rules = snap.rules;
          break;
        case "fallback":
          for (const d of snap.docs) {
            const fields = [...Object.values(d.header), ...d.lines.flatMap((l) => Object.values(l))].filter((f) => f.readings.some((r) => r.by === "granite-vision"));
            if (fields.length) audit.log(id, "engine", "fallback.run", { target: d.type, after: { doc: d.type, fields: fields.length, agreed: fields.filter((f) => f.parts?.A === 1).length, disagreed: fields.filter((f) => f.parts?.A === 0).length, model: snap.engine.visionModel } });
          }
          break;
      }
      save();
    }
    for (const r of snap.rules.filter((x) => x.outcome !== "pass"))
      audit.log(id, "engine", "rule.failed", { target: r.id, after: { severity: r.severity, outcome: r.outcome, message: r.message, pairs: r.pairs } });
    s.route = snap.route;
    s.reasons = snap.reasons;
    s.totalMs = Date.now() - t0;
    if (s.route === "straight-through") finalize(s, "engine", null);
    else s.status = "review";
    save();
  });
  return id;
}

export const demoRouter = Router();

demoRouter.get("/demo/snapshots", (_req, res) => res.json(listSnapshots()));

demoRouter.post("/demo/snapshots", async (req, res, next) => {
  try {
    const fileId = String(req.body?.fileId ?? "");
    if (!getFile(fileId)) return res.status(404).json({ error: "File not found" });
    res.status(201).json(await createSnapshot(fileId, req.body?.label));
  } catch (e) {
    next(e);
  }
});

demoRouter.post("/demo/snapshots/:id/run", (req, res, next) => {
  try {
    const speed = Math.min(Math.max(Number(req.body?.speed ?? 1), 0.1), 2);
    res.status(202).json({ file_id: runSnapshot(req.params.id, speed) });
  } catch (e) {
    next(e);
  }
});

demoRouter.delete("/demo/snapshots/:id", (req, res) => {
  const dir = path.join(DEMO_DIR, req.params.id.replace(/[^a-z0-9_]/gi, ""));
  if (!fs.existsSync(path.join(dir, "meta.json"))) return res.status(404).json({ error: "Not found" });
  fs.rmSync(dir, { recursive: true, force: true });
  // a deleted built-in recording stays deleted across restarts
  if (fs.existsSync(path.join(SEED_DIR, path.basename(dir)))) fs.writeFileSync(path.join(DEMO_DIR, `.removed-${path.basename(dir)}`), "");
  res.json({ ok: true });
});

/** Files whose engine run can be recorded (finished, not themselves replays). */
demoRouter.get("/demo/recordable", (_req, res) => {
  const dirs = fs.existsSync(path.join(config.dataDir, "files")) ? fs.readdirSync(path.join(config.dataDir, "files")) : [];
  const out = dirs
    .filter((id) => fs.existsSync(path.join(fileDir(id), "processed.json")))
    .map((id) => {
      const s = JSON.parse(fs.readFileSync(path.join(fileDir(id), "processed.json"), "utf8")) as FileState & { recordedAt: string };
      return { id, name: s.name, recordedAt: s.recordedAt, totalMs: s.totalMs, route: s.route, replay: Boolean(s.replayOf), flagged: s.rules.filter((r) => r.outcome !== "pass").map((r) => r.id) };
    })
    .filter((f) => !f.replay && !f.name.startsWith("eval:"))
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
    .slice(0, 20);
  res.json(out);
});
