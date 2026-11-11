"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AuditTab } from "@/components/AuditTab";
import { Checks } from "@/components/Checks";
import { FieldPanel } from "@/components/FieldPanel";
import { OutputTab } from "@/components/OutputTab";
import { Tour, type TourControls } from "@/components/Tour";
import { PageViewer, type Box } from "@/components/PageViewer";
import { Button, Dot, Modal, Tag, TopBar, ms } from "@/components/ui";
import { DOC_ORDER, api, fieldAt, fmtValue, pageUrl, type FileState, type Health } from "@/lib/api";

type TabKey = "review" | "checks" | "audit" | "output";

export default function FilePage() {
  const { id } = useParams<{ id: string }>();
  const [file, setFile] = useState<FileState | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [tab, setTab] = useState<TabKey>("review");
  const [docType, setDocType] = useState<string | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [approveOpen, setApproveOpen] = useState(false);
  const [override, setOverride] = useState("");
  const [pinned, setPinned] = useState(false);
  const [tour, setTour] = useState(false);

  useEffect(() => { setTour(new URLSearchParams(window.location.search).get("tour") === "1"); }, []);
  const exitTour = useCallback(() => {
    setTour(false);
    const u = new URL(window.location.href);
    u.searchParams.delete("tour");
    window.history.replaceState(null, "", u.toString());
  }, []);

  useEffect(() => { api.health().then(setHealth).catch(() => setError("Engine not reachable")); }, []);

  // poll every second while the engine works
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const s = await api.file(id);
        if (stop) return;
        setFile(s);
        if (s.status === "processing") timer = setTimeout(tick, 1000);
      } catch (e) {
        if (!stop) setError((e as Error).message);
      }
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [id]);

  // first view once processing ends: honour ?tab= and ?field= deep links, else open the invoice
  useEffect(() => {
    if (!file || file.status === "processing" || docType) return;
    const q = new URLSearchParams(window.location.search);
    const t = q.get("tab") as TabKey | null;
    if (t && ["review", "checks", "audit", "output"].includes(t)) setTab(t);
    const f = q.get("field");
    if (f && fieldAt(file, f)) {
      setDocType(f.split(".")[0]);
      setPath(f);
      setPage(fieldAt(file, f)?.evidence?.page ?? 1);
      return;
    }
    const order = [...file.docs].sort((a, b) => DOC_ORDER.indexOf(a.type) - DOC_ORDER.indexOf(b.type));
    const target = order[0];
    if (target) {
      setDocType(target.type);
      setPage(target.pages[0]);
    }
  }, [file, docType]);

  const docs = useMemo(() => (file ? [...file.docs].sort((a, b) => DOC_ORDER.indexOf(a.type) - DOC_ORDER.indexOf(b.type)) : []), [file]);
  const doc = docs.find((d) => d.type === docType) ?? docs[0];
  const selected = file && path ? fieldAt(file, path) : null;
  const openErrors = file?.rules.filter((r) => r.outcome === "fail" && r.severity === "error") ?? [];
  const flagged = file?.rules.filter((r) => r.outcome !== "pass") ?? [];

  const selectField = useCallback((p: string) => {
    if (!file) return;
    setPath((cur) => (cur === p ? null : p));
    const [type] = p.split(".");
    setDocType(type);
    const f = fieldAt(file, p);
    if (f?.evidence) setPage(f.evidence.page);
  }, [file]);

  const openField = useCallback((p: string) => {
    if (!file) return;
    setTab("review");
    setDocType(p.split(".")[0]);
    setPath(p);
    const f = fieldAt(file, p);
    if (f?.evidence) setPage(f.evidence.page);
  }, [file]);

  const act = async (fn: () => Promise<FileState>) => {
    setBusy(true);
    setError(null);
    try { setFile(await fn()); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  const approve = useCallback(async (reason?: string) => {
    setBusy(true);
    setError(null);
    try { setFile(await api.approve(id, reason)); setApproveOpen(false); setTab("output"); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }, [id]);

  const tourCtl: TourControls = {
    setTab,
    openField,
    correct: (p, v, r) => act(() => api.correct(id, p, v, r)),
    openApprove: () => { setOverride(""); setApproveOpen(true); },
    setOverride,
    approve,
  };

  const boxes: Box[] = useMemo(() => {
    if (!selected?.evidence?.bbox || !file || !path) return [];
    const failing = file.rules.some((r) => r.outcome === "fail" && r.pairs.some((p) => p.left.path === path || p.right.path === path));
    return [{ page: selected.evidence.page, bbox: selected.evidence.bbox, tone: failing ? "danger" : selected.status === "corrected" ? "link" : "accent", label: fmtValue(selected.value) }];
  }, [selected, file, path]);

  if (!file || !health) {
    return (
      <>
        <TopBar />
        <div className="flex h-[70vh] items-center justify-center text-[13px] text-muted">{error ?? "Loading…"}</div>
      </>
    );
  }

  const processing = file.status === "processing";
  const approved = file.status === "approved";

  return (
    <div className="flex h-screen flex-col">
      <TopBar
        right={
          <div className="flex items-center gap-2">
            {!processing && file.status !== "failed" && (
              !file.replayOf && (
                <Button variant="ghost" className="hidden md:inline-flex" disabled={pinned} onClick={async () => { try { await api.snapshot(file.id); setPinned(true); } catch (e) { setError((e as Error).message); } }} title="Record this run so /demo can replay it if the network or IBM is unavailable">
                  {pinned ? "Saved to demo" : "Save to demo"}
                </Button>
              )
            )}
            {approved ? (
              <Tag tone="accent" dot>Approved by {file.approval?.by === "engine" ? "engine" : file.approval?.by}</Tag>
            ) : (
              <Button variant="primary" disabled={processing || file.status === "failed" || busy} onClick={() => setApproveOpen(true)}>
                Approve file
              </Button>
            )}
          </div>
        }
      >
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/" className="hidden text-[13px] text-muted hover:text-ink sm:inline">Files</Link>
          <span className="hidden text-faint sm:inline">/</span>
          <span className="truncate text-[14px] text-ink">{file.name}</span>
          {file.totalMs != null && <span className="hidden font-mono text-[11px] text-muted md:inline">{ms(file.totalMs)}</span>}
          {file.replayOf && (
            <span className="hidden font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint md:inline" title={`Replay of the run recorded ${new Date(file.replayOf.recordedAt).toLocaleString("en-GB")}`}>
              · recorded run
            </span>
          )}
        </div>
      </TopBar>

      <Pipeline file={file} />

      {processing ? (
        <Processing file={file} />
      ) : file.status === "failed" ? (
        <div className="dots flex flex-1 items-center justify-center">
          <div className="max-w-[600px] px-6 text-center">
            <div className="flex items-center justify-center gap-2">
              <Dot tone={file.rejected ? "warn" : "danger"} />
              <span className="eyebrow">{file.rejected ? "Not a shipment bundle" : "Processing failed"}</span>
            </div>
            <p className="headline mt-4 text-[24px] leading-snug text-ink">{file.rejected ? "Nothing here to validate." : "The engine stopped."}</p>
            <p className="mt-3 text-[14px] leading-relaxed text-muted">{file.error}</p>
            {file.rejected && file.pages.length > 0 && (
              <div className="mt-6 flex flex-wrap justify-center gap-1.5">
                {file.pages.map((p) => <Tag key={p.page} tone={p.label === "other" ? "muted" : "warn"}>P{p.page} · {p.label.replace(/_/g, " ")}</Tag>)}
              </div>
            )}
            <div className="mt-8"><Link href="/"><Button variant="primary">Upload another file</Button></Link></div>
          </div>
        </div>
      ) : (
        <>
          <nav className="flex h-11 shrink-0 items-center gap-1 border-b border-line px-5">
            {([
              ["review", "Review", null],
              ["checks", "Checks", flagged.length ? String(flagged.length) : null],
              ["audit", "Audit", null],
              ["output", "Output", null],
            ] as const).map(([k, label, badge]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={`relative flex h-11 items-center gap-2 px-3 text-[13.5px] transition-colors ${tab === k ? "text-ink" : "text-muted hover:text-ink"}`}
              >
                {label}
                {badge && <span className={`rounded-full px-1.5 font-mono text-[10.5px] ${openErrors.length ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{badge}</span>}
                {tab === k && <span className="absolute inset-x-3 -bottom-px h-px bg-ink" />}
              </button>
            ))}
            <div className="ml-auto flex min-w-0 items-center gap-2 pl-4">
              <Dot tone={approved ? "accent" : file.route === "review" ? "warn" : "accent"} />
              <span className="truncate text-[12.5px] text-muted">
                {approved
                  ? file.approval?.by === "engine" ? "Straight through · output sent" : `Approved${file.approval?.override ? " with override" : ""} · output sent`
                  : `Waits for a person · ${file.reasons.join(" · ")}`}
              </span>
            </div>
          </nav>

          {error && <div className="border-b border-danger/30 bg-danger/[0.06] px-5 py-2 text-[13px] text-danger">{error}</div>}

          <div className="min-h-0 flex-1">
            {tab === "review" && doc && (
              <div className="grid h-full min-h-0 grid-cols-[230px_minmax(0,1fr)_minmax(340px,410px)]">
                <aside data-tour="docs" className="min-h-0 overflow-y-auto border-r border-line">
                  <div className="eyebrow px-4 pt-4 pb-2">Documents</div>
                  {docs.map((d) => {
                    const fields = [...Object.values(d.header), ...d.lines.flatMap((l) => Object.values(l))];
                    const rev = fields.filter((f) => f.status === "review").length;
                    const hasError = file.rules.some((r) => r.outcome === "fail" && r.severity === "error" && r.pairs.some((p) => p.left.path.startsWith(d.type) || p.right.path.startsWith(d.type)));
                    return (
                      <button
                        key={d.type}
                        onClick={() => { setDocType(d.type); setPage(d.pages[0]); setPath(null); }}
                        className={`mx-2 mb-1 flex w-[calc(100%-16px)] items-start gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition-colors ${doc.type === d.type ? "bg-surface ring-1 ring-line-strong" : "hover:bg-surface/60"}`}
                      >
                        <Dot tone={hasError ? "danger" : rev ? "warn" : "accent"} className="mt-[7px]" />
                        <div className="min-w-0">
                          <div className="text-[14px] text-ink">{health.specs[d.type].title}</div>
                          <div className="mt-0.5 font-mono text-[10.5px] text-muted">
                            P{d.pages.join(", P")} · {d.method}
                          </div>
                          <div className="mt-1 text-[11.5px] text-faint">{fields.length} fields{rev ? ` · ${rev} to review` : ""}</div>
                        </div>
                      </button>
                    );
                  })}
                  {DOC_ORDER.filter((t) => !docs.find((d) => d.type === t)).map((t) => (
                    <div key={t} className="mx-2 mb-1 flex items-center gap-2.5 px-2.5 py-2 text-[13px] text-faint"><Dot tone="danger" />{health.specs[t].title} not found</div>
                  ))}

                  <div className="mx-4 mt-5 border-t border-line pt-4">
                    <div className="eyebrow mb-2">Engine</div>
                    <dl className="space-y-1.5 text-[12px]">
                      <Row k="Parse" v={file.engine.parser} />
                      <Row k="Extract" v={file.engine.reader.replace(/ibm\//g, "")} />
                      {file.engine.visionModel && <Row k="Vision" v={file.engine.visionModel.split("/").pop()!} />}
                      <Row k="Pages" v={`${file.pages.length} · ${file.pages.filter((p) => p.quality < 1).length} scanned`} />
                    </dl>
                  </div>
                  <div className="mx-4 mt-4 border-t border-line pt-4 pb-6">
                    <div className="eyebrow mb-2">Confidence</div>
                    <p className="text-[11.5px] leading-relaxed text-faint">
                      0.4 agreement + 0.3 rules + 0.2 page quality + 0.1 evidence. At or above {health.thresholds.accept} the engine accepts; below, a person checks.
                    </p>
                  </div>
                </aside>

                <section data-tour="viewer" className="min-h-0 border-r border-line">
                  <PageViewer file={file} page={page} onPage={(n) => setPage(n)} boxes={boxes} />
                </section>

                <section data-tour="fields" className="min-h-0">
                  <FieldPanel
                    file={file}
                    doc={doc}
                    spec={health.specs[doc.type]}
                    selected={path}
                    onSelect={selectField}
                    busy={busy}
                    onCorrect={(p, v, r) => act(() => api.correct(file.id, p, v, r))}
                    onAccept={(p) => act(() => api.accept(file.id, p))}
                  />
                </section>
              </div>
            )}
            {tab === "checks" && <Checks file={file} health={health} onOpenField={openField} />}
            {tab === "audit" && <div className="h-full overflow-y-auto"><AuditTab file={file} health={health} /></div>}
            {tab === "output" && <div className="h-full overflow-y-auto"><div data-tour="output"><OutputTab file={file} /></div></div>}
          </div>
        </>
      )}

      <Modal open={approveOpen} onClose={() => setApproveOpen(false)} title={openErrors.length ? "Approve with override" : "Approve file"}>
        <div data-tour="approve">
        {openErrors.length ? (
          <>
            <p className="text-[14px] text-ink">{openErrors.length} error{openErrors.length > 1 ? "s are" : " is"} still open:</p>
            <ul className="mt-2 space-y-1">
              {openErrors.map((r) => (
                <li key={r.id} className="flex gap-2 text-[13px] text-muted"><span className="font-mono text-danger">{r.id}</span>{r.message}</li>
              ))}
            </ul>
            <p className="mt-4 text-[12.5px] text-muted">Approving now needs a reason. It is signed into the audit trail under your name ({health.reviewer}).</p>
            <textarea
              autoFocus
              value={override}
              onChange={(e) => setOverride(e.target.value)}
              placeholder="e.g. Exporter confirmed the short shipment; amended invoice to follow."
              className="mt-2 h-20 w-full resize-none rounded-md border border-line-strong bg-bg px-3 py-2 text-[13px] text-ink outline-none placeholder:text-faint focus:border-soft"
            />
          </>
        ) : (
          <p className="text-[14px] text-muted">No errors are open. The structured JSON will be sent and the approval signed into the audit trail as {health.reviewer}.</p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setApproveOpen(false)}>Cancel</Button>
          <Button
            variant="primary"
            disabled={busy || (openErrors.length > 0 && !override.trim())}
            onClick={() => approve(override.trim() || undefined)}
          >
            {openErrors.length ? "Approve with override" : "Approve and send"}
          </Button>
        </div>
        </div>
      </Modal>

      {tour && file.status !== "failed" && <Tour file={file} health={health} ctl={tourCtl} onExit={exitTour} />}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-12 shrink-0 text-faint">{k}</dt>
      <dd className="min-w-0 break-words text-soft">{v}</dd>
    </div>
  );
}

/** The progress strip: the pitch's step line, with live timings. */
function Pipeline({ file }: { file: FileState }) {
  const [now, setNow] = useState(Date.now());
  const processing = file.status === "processing";
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [processing]);
  const elapsed = processing ? now - new Date(file.startedAt).getTime() : file.totalMs ?? 0;
  const decision = processing ? null : file.status === "failed" ? (file.rejected ? "Not a shipment" : "Failed") : file.route === "straight-through" ? "Straight through" : "To a person";

  return (
    <div data-tour="pipeline" className="shrink-0 border-b border-line px-5">
      <div className="relative mx-auto flex max-w-[1680px] items-start py-3">
        <div className="absolute top-[19px] right-0 left-0 h-px bg-line" />
        {file.stages.map((s, i) => (
          <div key={s.key} className="relative flex flex-1 flex-col pr-3">
            <span className={`relative z-10 size-[13px] rounded-full border bg-bg ${
              s.status === "done" ? "border-soft bg-soft" : s.status === "running" ? "pulse border-accent" : s.status === "error" ? "border-danger bg-danger" : "border-line-strong"
            }`} />
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-[10.5px] text-faint">0{i + 1}</span>
              <span className={`text-[13px] ${s.status === "pending" ? "text-faint" : s.status === "skipped" ? "text-muted" : "text-ink"}`}>{s.label}</span>
              <span className="font-mono text-[11px] text-muted tabular">{s.status === "running" ? "…" : s.status === "skipped" ? "skipped" : ms(s.ms)}</span>
            </div>
            <div className="mt-0.5 hidden truncate text-[11.5px] text-faint lg:block" title={s.detail}>{s.detail || " "}</div>
          </div>
        ))}
        <div className="relative flex w-[200px] shrink-0 flex-col">
          <span className={`relative z-10 size-[13px] rounded-full border ${decision === "Straight through" ? "border-accent bg-accent" : decision === "To a person" || decision === "Not a shipment" ? "border-warn bg-warn" : decision === "Failed" ? "border-danger bg-danger" : "border-line-strong bg-bg"}`} />
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-[10.5px] text-faint">06</span>
            <span className={`text-[13px] ${decision ? "text-ink" : "text-faint"}`}>{decision ?? "Decide"}</span>
          </div>
          <div className="mt-0.5 font-mono text-[11.5px] text-muted tabular">{(elapsed / 1000).toFixed(1)} s total</div>
        </div>
      </div>
    </div>
  );
}

function Processing({ file }: { file: FileState }) {
  const running = file.stages.find((s) => s.status === "running");
  const NOTES: Record<string, string> = {
    ingest: "Docling for IBM watsonx is turning the pages into structure: text, tables and where each item sits on the page.",
    classify: "Labelling every page and splitting the bundle into invoice, packing list and bill of lading.",
    extract: `${file.engine.model ?? "The reader"} is filling each document's schema and quoting the text every value came from.`,
    validate: "Eleven plain-code rules check totals, quantities, weights, containers, IDs and references across documents.",
    fallback: "A vision model takes a second look at scanned pages and low-confidence fields.",
  };
  const fields = file.docs.reduce((n, d) => n + Object.keys(d.header).length + d.lines.reduce((m, l) => m + Object.keys(l).length, 0), 0);
  const shownFields = useCountUp(fields, 1600);
  const flagged = file.rules.filter((r) => r.outcome !== "pass").length;
  return (
    <div className="dots flex flex-1 flex-col items-center justify-center overflow-y-auto py-8">
      <div className="max-w-[620px] px-6 text-center">
        <div className="flex items-center justify-center gap-2">
          <Dot tone="accent" pulse />
          <span className="eyebrow">{running ? running.label : "Starting"}</span>
        </div>
        <p key={running?.key} className="rise headline mt-4 text-[26px] leading-snug text-ink">{running ? NOTES[running.key] : "Receiving the file…"}</p>
        <p className="mt-4 font-mono text-[11.5px] text-faint">{file.name} · sha256 {file.sha256.slice(0, 16)}…</p>
      </div>

      {/* live view of what the engine has produced so far */}
      {file.pages.length > 0 && (
        <div className="mt-10 flex max-w-[1100px] flex-wrap justify-center gap-3 px-6">
          {file.pages.map((p, n) => (
            <div key={p.page} className="rise w-[104px]" style={{ animationDelay: `${n * 90}ms` }}>
              <div className="relative overflow-hidden rounded-md border border-line bg-white/95">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={pageUrl(file.id, p.page)} alt={`Page ${p.page}`} className="block aspect-[1/1.41] w-full object-cover object-top" />
                {!p.label && <div className="scan absolute inset-x-0 h-6 bg-gradient-to-b from-transparent via-accent/30 to-transparent" style={{ animationDelay: `${n * 160}ms` }} />}
              </div>
              <div className="mt-1.5 flex items-center justify-between font-mono text-[10px]">
                <span className="text-faint">P{p.page}{p.quality < 1 ? " · scan" : ""}</span>
                {p.label && <span key={p.label} className="rise truncate pl-1 text-soft">{p.label.replace(/_/g, " ").replace("bill of lading", "B/L")}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      {(fields > 0 || file.rules.length > 0) && (
        <div className="rise mt-8 flex items-center gap-6 font-mono text-[12px]">
          {fields > 0 && <span className="text-soft"><span className="tabular text-ink">{shownFields}</span> fields extracted</span>}
          {file.rules.length > 0 && (
            <span className="flex items-center gap-1.5">
              {file.rules.map((r, n) => (
                <span key={r.id} title={`${r.id} ${r.name}`} style={{ animationDelay: `${n * 70}ms` }} className={`rise size-2 rounded-full ${r.outcome === "pass" ? "bg-soft" : r.outcome === "fail" && r.severity === "error" ? "bg-danger" : "bg-warn"}`} />
              ))}
              <span className="ml-1.5 text-soft">{file.rules.length} checks · {flagged ? `${flagged} flagged` : "all pass"}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** Counts up to the target so new numbers arrive the way they would live. */
function useCountUp(target: number, duration: number) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!target) return setV(0);
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min((t - t0) / duration, 1);
      setV(Math.round(target * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return v;
}
