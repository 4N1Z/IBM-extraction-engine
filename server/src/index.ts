import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { config, doclingEnabled, watsonxConfigured, watsonxEnabled, watsonxOutage } from "./config.js";
import * as audit from "./engine/audit.js";
import { renderPages } from "./engine/pdf.js";
import { RULES } from "./engine/rules.js";
import { SPECS, type DocType } from "./engine/schemas.js";
import { decide, finalize, newState, normalizeFor, processFile, replay, rescore, type FileState } from "./engine/pipeline.js";
import { fileDir, getFile, listFiles, saveFile, setPinned } from "./store.js";
import { demoRouter, seedSnapshots } from "./demo.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 40 * 1024 * 1024 } });

const load = (id: string): FileState | null => {
  const row = getFile(id);
  return row ? (JSON.parse(row.state) as FileState) : null;
};
const save = (s: FileState) => saveFile(s.id, s.name, s.sha256, s.status, { ...s, _pages: undefined });
const strip = (s: FileState) => {
  const { _pages, ...rest } = s;
  return rest;
};
const wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) =>
  Promise.resolve(fn(req, res)).catch(next);

function startFile(name: string, pdf: Buffer): FileState {
  if (pdf.subarray(0, 5).toString() !== "%PDF-") throw Object.assign(new Error("Only PDF bundles are supported in the demo"), { status: 415 });
  const id = `f_${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`;
  fs.mkdirSync(fileDir(id), { recursive: true });
  fs.writeFileSync(path.join(fileDir(id), "original.pdf"), pdf);
  const sha = crypto.createHash("sha256").update(pdf).digest("hex");
  const s = newState(id, name, sha);
  save(s);
  audit.log(id, "engine", "file.received", { target: name, after: { name, bytes: pdf.length, sha256: sha } });
  // background task; the screen polls GET /files/:id every second
  setImmediate(() => processFile(id).catch((e) => console.error("pipeline", id, e)));
  return s;
}

/* ---------- health and config ---------- */

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    watsonx: { enabled: watsonxEnabled(), configured: watsonxConfigured(), unavailable: watsonxConfigured() && !watsonxEnabled() ? watsonxOutage.reason : null, url: config.watsonx.url, model: config.watsonx.model, visionModel: config.watsonx.visionModel },
    docling: { enabled: doclingEnabled() },
    auditKey: audit.publicKeyFingerprint(),
    rules: RULES,
    specs: SPECS,
    thresholds: config.confidence,
    reviewer: config.reviewer,
  });
});

app.use(demoRouter);
seedSnapshots();

/* ---------- samples ---------- */

const sampleIds = () =>
  fs.existsSync(config.samplesDir)
    ? fs.readdirSync(config.samplesDir).filter((f) => /^shipment_[a-z]\.pdf$/.test(f)).map((f) => f.slice(9, 10)).sort()
    : [];

app.get("/samples", (_req, res) => {
  const out = sampleIds().map((id) => {
    const pdf = path.join(config.samplesDir, `shipment_${id}.pdf`);
    const ans = path.join(config.samplesDir, `shipment_${id}.answers.json`);
    const meta = fs.existsSync(ans) ? JSON.parse(fs.readFileSync(ans, "utf8")) : {};
    return { id, name: `shipment_${id}.pdf`, purpose: meta.purpose ?? "", note: meta.note ?? "", demo: meta.demo ?? false, expect: meta.expect ?? null, available: fs.existsSync(pdf), bytes: fs.existsSync(pdf) ? fs.statSync(pdf).size : 0 };
  });
  res.json(out);
});

app.get("/samples/:id.pdf", (req, res) => {
  const p = path.join(config.samplesDir, `shipment_${req.params.id.replace(/[^a-z]/g, "").slice(0, 1)}.pdf`);
  if (!fs.existsSync(p)) return res.status(404).end();
  res.type("application/pdf").sendFile(p);
});

app.post("/samples/:id/run", wrap((req, res) => {
  const id = req.params.id.replace(/[^a-z]/g, "").slice(0, 1);
  const p = path.join(config.samplesDir, `shipment_${id}.pdf`);
  if (!fs.existsSync(p)) return res.status(404).json({ error: "Run `npm run samples` first" });
  const s = startFile(`shipment_${id}.pdf`, fs.readFileSync(p));
  res.status(202).json({ file_id: s.id });
}));

/* ---------- files ---------- */

app.post("/files", upload.single("file"), wrap((req, res) => {
  if (!req.file) return res.status(400).json({ error: "Attach a PDF as 'file'" });
  const s = startFile(req.file.originalname, req.file.buffer);
  res.status(202).json({ file_id: s.id });
}));

app.get("/files", (_req, res) => res.json(listFiles()));

app.get("/files/:id", (req, res) => {
  const s = load(req.params.id);
  if (!s) return res.status(404).json({ error: "Not found" });
  res.json(strip(s));
});

app.get("/files/:id/original.pdf", (req, res) => {
  const p = path.join(fileDir(req.params.id), "original.pdf");
  if (!fs.existsSync(p)) return res.status(404).end();
  res.type("application/pdf").sendFile(p);
});

const rendering = new Map<string, Promise<Map<number, Buffer>>>();
app.get("/files/:id/pages/:n.png", wrap(async (req, res) => {
  const dir = path.join(fileDir(req.params.id), "pages");
  const n = Number(req.params.n);
  const p = path.join(dir, `${n}.png`);
  if (!fs.existsSync(p)) {
    const pdfPath = path.join(fileDir(req.params.id), "original.pdf");
    if (!fs.existsSync(pdfPath)) return res.status(404).end();
    // render all pages once, at 150 dpi
    let job = rendering.get(req.params.id);
    if (!job) {
      job = renderPages(fs.readFileSync(pdfPath), 150).then((m) => {
        fs.mkdirSync(dir, { recursive: true });
        for (const [k, b] of m) fs.writeFileSync(path.join(dir, `${k}.png`), b);
        return m;
      });
      rendering.set(req.params.id, job);
      job.finally(() => rendering.delete(req.params.id));
    }
    await job;
    if (!fs.existsSync(p)) return res.status(404).end();
  }
  res.set("Cache-Control", "public, max-age=86400").type("image/png").sendFile(p);
}));

function fieldAt(s: FileState, p: string) {
  const [type, part, a, b] = p.split(".");
  const d = s.docs.find((x) => x.type === (type as DocType));
  if (!d) return null;
  return part === "header" ? d.header[a] : d.lines[Number(a)]?.[b];
}

app.patch("/files/:id/fields/:path", wrap((req, res) => {
  const s = load(req.params.id);
  if (!s) return res.status(404).json({ error: "Not found" });
  if (s.status === "approved") return res.status(409).json({ error: "File is already approved" });
  const reason = String(req.body?.reason ?? "").trim();
  if (!reason) return res.status(400).json({ error: "A reason is required to correct a field" });
  const f = fieldAt(s, req.params.path);
  if (!f) return res.status(404).json({ error: "Unknown field" });
  const value = normalizeFor(req.params.path, req.body?.value);
  const actor = String(req.body?.actor || config.reviewer);
  const before = f.value;
  f.value = value;
  f.raw = Array.isArray(value) ? value.join(", ") : value === null ? null : String(value);
  f.status = "corrected";
  f.readings.push({ by: actor, value });
  audit.log(s.id, actor, "field.corrected", { target: req.params.path, before: { value: before }, after: { value }, reason });
  s._pages = loadPages(s.id);
  rescore(s);
  decide(s);
  save(s);
  res.json(strip(s));
}));

app.post("/files/:id/fields/:path/accept", wrap((req, res) => {
  const s = load(req.params.id);
  if (!s) return res.status(404).json({ error: "Not found" });
  const f = fieldAt(s, req.params.path);
  if (!f) return res.status(404).json({ error: "Unknown field" });
  const actor = String(req.body?.actor || config.reviewer);
  f.status = "accepted";
  audit.log(s.id, actor, "field.accepted", { target: req.params.path, after: { value: f.value, confidence: f.confidence } });
  s._pages = loadPages(s.id);
  rescore(s);
  decide(s);
  save(s);
  res.json(strip(s));
}));

app.post("/files/:id/approve", wrap((req, res) => {
  const s = load(req.params.id);
  if (!s) return res.status(404).json({ error: "Not found" });
  if (s.status === "approved") return res.status(409).json({ error: "Already approved" });
  if (s.status !== "review") return res.status(409).json({ error: "File is still processing" });
  const override = String(req.body?.reason ?? "").trim() || null;
  const errors = s.rules.filter((r) => r.outcome === "fail" && r.severity === "error");
  if (errors.length && !override) return res.status(409).json({ error: `Open errors (${errors.map((r) => r.id).join(", ")}). Approving needs an override reason.` });
  finalize(s, String(req.body?.actor || config.reviewer), override);
  save(s);
  res.json(strip(s));
}));

app.get("/files/:id/audit", (req, res) => {
  if (!getFile(req.params.id)) return res.status(404).json({ error: "Not found" });
  res.json({ entries: audit.entries(req.params.id).reverse(), chain: audit.verify(req.params.id), publicKey: audit.publicKeyPem() });
});

app.post("/files/:id/audit/verify", (req, res) => res.json(audit.verify(req.params.id)));

app.get("/files/:id/replay", (req, res) => {
  const s = load(req.params.id);
  if (!s) return res.status(404).json({ error: "Not found" });
  if (s.status !== "approved") return res.status(409).json({ error: "Replay compares against the approved output; approve first" });
  res.json(replay(s));
});

app.get("/files/:id/output", (req, res) => {
  const s = load(req.params.id);
  if (!s) return res.status(404).json({ error: "Not found" });
  if (!s.output) return res.status(409).json({ error: "No approved output yet" });
  res.json(s.output);
});

app.post("/files/:id/pin", (req, res) => {
  setPinned(req.params.id, Boolean(req.body?.pinned ?? true));
  res.json({ ok: true });
});

function loadPages(id: string) {
  const p = path.join(fileDir(id), "parsed.json");
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")).primary : [];
}

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(err.status ?? 500).json({ error: err.message ?? "Server error" });
});

app.listen(config.port, () => {
  console.log(`Revaik extraction engine on http://localhost:${config.port}`);
  console.log(`  watsonx.ai: ${watsonxEnabled() ? `${config.watsonx.model} @ ${config.watsonx.url}` : "not configured (deterministic reader)"}`);
  console.log(`  Docling:    ${doclingEnabled() ? config.docling.url : "not configured (PDF text layer)"}`);
});
