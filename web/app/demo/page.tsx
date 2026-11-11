"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, type Snapshot } from "@/lib/api";
import { Button, Dot, Tag, TopBar, ms } from "@/components/ui";

type Recordable = { id: string; name: string; recordedAt: string; totalMs: number | null; route: string | null; flagged: string[] };

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Demo backup. Replays a recorded engine run with its real timings and results,
 * without calling IBM. Everything after the run (correct, approve, audit, verify, replay) is live.
 */
export default function DemoPage() {
  const router = useRouter();
  const [snaps, setSnaps] = useState<Snapshot[]>([]);
  const [files, setFiles] = useState<Recordable[]>([]);
  const [speed, setSpeed] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.snapshots().then(setSnaps).catch(() => setError("The engine is not running. Start it with `npm run dev`."));
    api.recordable().then(setFiles).catch(() => {});
  }, []);
  useEffect(load, [load]);

  const run = async (id: string) => {
    setBusy(id);
    try {
      const { file_id } = await api.runSnapshot(id, speed);
      router.push(`/files/${file_id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  const record = async (fileId: string) => {
    setBusy(fileId);
    setError(null);
    try {
      await api.snapshot(fileId);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  };

  const recorded = new Set(snaps.map((s) => s.sourceFileId));

  return (
    <>
      <TopBar
        right={
          <div className="flex items-center gap-1 rounded-full border border-line p-0.5">
            {[[1, "Recorded timing"], [0.5, "2× faster"]].map(([v, label]) => (
              <button key={String(v)} onClick={() => setSpeed(v as number)} className={`h-7 rounded-full px-3 text-[12px] ${speed === v ? "bg-raised text-ink" : "text-muted hover:text-ink"}`}>
                {label}
              </button>
            ))}
          </div>
        }
      >
        <span className="eyebrow">Demo backup</span>
      </TopBar>

      <main className="mx-auto max-w-[1180px] px-5 pb-24">
        <section className="grid gap-8 pt-14 pb-10 md:grid-cols-[1.4fr_1fr] md:items-end">
          <h1 className="headline text-[40px] leading-[1.05] md:text-[48px]">Replay a recorded run.</h1>
          <p className="max-w-[460px] text-[14px] leading-relaxed text-muted">
            For when the venue network or IBM Cloud lets you down. The stages play back with the timings and results the engine
            produced earlier. Corrections, approval, the signed audit trail and replay all run live. The file is marked as a recorded run.
          </p>
        </section>

        {error && <div className="mb-6 rounded-lg border border-danger/30 bg-danger/[0.06] px-4 py-3 text-[13px] text-danger">{error}</div>}

        <div className="eyebrow mb-3">Recorded runs · {snaps.length}</div>
        {snaps.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line px-6 py-10 text-center text-[13px] text-muted">
            Nothing recorded yet. Process a sample, then press <span className="text-ink">Save to demo</span> on the file, or record one below.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-3">
            {snaps.map((s) => (
              <div key={s.id} className="flex flex-col rounded-xl border border-line bg-surface p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="eyebrow truncate">{s.name}</span>
                  <Tag tone={s.route === "straight-through" ? "accent" : "warn"} dot>{s.route === "straight-through" ? "Straight through" : "To a person"}</Tag>
                </div>
                <div className="mt-3 text-[16px] text-ink">{s.label}</div>
                <dl className="mt-3 flex-1 space-y-1 text-[12.5px]">
                  <div className="flex gap-2"><dt className="w-20 text-faint">Recorded</dt><dd className="text-soft">{when(s.recordedAt)}</dd></div>
                  <div className="flex gap-2"><dt className="w-20 text-faint">Run time</dt><dd className="text-soft">{ms(s.totalMs)} · {s.pages} pages</dd></div>
                  <div className="flex gap-2"><dt className="w-20 text-faint">Flags</dt><dd className="text-soft">{s.flagged.length ? s.flagged.join(", ") : "none"}</dd></div>
                  <div className="flex gap-2"><dt className="w-20 text-faint">Engine</dt><dd className="truncate text-soft">{s.engine.reader.replace(/ibm\//g, "")}</dd></div>
                </dl>
                <div className="mt-5 flex items-center gap-2">
                  <Button variant={s.flagged.includes("R4") ? "primary" : "secondary"} disabled={!!busy} onClick={() => run(s.id)}>
                    {busy === s.id ? "Starting…" : "Run"}
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 6 6 6-6 6" /></svg>
                  </Button>
                  <button
                    className="px-2 text-[12.5px] text-faint hover:text-danger"
                    onClick={async () => { if (confirm(`Delete the recording "${s.label}"?`)) { await api.deleteSnapshot(s.id); load(); } }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <section className="mt-14">
          <div className="eyebrow mb-3">Record a finished run</div>
          <div className="border-t border-line">
            {files.length === 0 && <div className="py-6 text-[13px] text-faint">No finished runs yet. Run a sample from the <Link href="/" className="text-link">home screen</Link> first.</div>}
            {files.map((f) => (
              <div key={f.id} className="flex items-center gap-4 border-b border-line py-3">
                <Dot tone={f.route === "straight-through" ? "accent" : "warn"} className="ml-1" />
                <Link href={`/files/${f.id}`} className="min-w-0 flex-1 truncate text-[14px] text-ink hover:underline">{f.name}</Link>
                <span className="hidden font-mono text-[11px] text-faint sm:inline">{f.flagged.join(", ") || "clean"}</span>
                <span className="font-mono text-[11px] text-muted">{ms(f.totalMs)}</span>
                <span className="w-28 text-right text-[12px] text-muted">{when(f.recordedAt)}</span>
                <Button variant="secondary" disabled={!!busy || recorded.has(f.id)} onClick={() => record(f.id)}>
                  {recorded.has(f.id) ? "Recorded" : busy === f.id ? "Recording…" : "Record"}
                </Button>
              </div>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
