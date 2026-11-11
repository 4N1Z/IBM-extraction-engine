"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Health, type Sample } from "@/lib/api";
import { Button, Dot, Tag, TopBar } from "@/components/ui";
import { EngineChips } from "@/components/engine";

const STATUS_TONE: Record<string, "accent" | "warn" | "danger" | "muted"> = { approved: "accent", review: "warn", failed: "danger", processing: "muted" };

function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

export default function Home() {
  const router = useRouter();
  const [health, setHealth] = useState<Health | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [files, setFiles] = useState<{ id: string; name: string; created: string; status: string; pinned: number }[]>([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.health().then(setHealth).catch(() => setError("The extraction engine is not running. Start it with `npm run dev` in /server."));
    api.samples().then(setSamples).catch(() => {});
    api.files().then(setFiles).catch(() => {});
  }, []);

  const start = useCallback(async (p: Promise<{ file_id: string }>, key: string) => {
    setBusy(key);
    setError(null);
    try {
      const { file_id } = await p;
      router.push(`/files/${file_id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }, [router]);

  const onFiles = (list: FileList | null) => {
    const f = list?.[0];
    if (!f) return;
    if (!/\.pdf$/i.test(f.name)) return setError("Drop a PDF bundle (invoice, packing list and bill of lading in one file).");
    start(api.upload(f), "upload");
  };

  const pinned = files.filter((f) => f.pinned && !f.name.startsWith("eval:"));
  const recent = files.filter((f) => !f.pinned && !f.name.startsWith("eval:")).slice(0, 8);

  return (
    <>
      <TopBar right={<EngineChips health={health} />}>
        <span className="eyebrow">Prototype on synthetic documents</span>
      </TopBar>

      <main className="mx-auto max-w-[1180px] px-5 pb-24">
        <section className="grid gap-10 pt-16 pb-12 md:grid-cols-[1.6fr_1fr] md:items-end">
          <div>
            <div className="mb-5 flex items-center gap-2">
              <Dot tone="accent" />
              <span className="eyebrow">Huddle Global 2026 · IBM · Trade pack</span>
            </div>
            <h1 className="headline text-[42px] leading-[1.05] md:text-[52px]">
              Documents in.<br />Verified, structured data out.
            </h1>
            <a href="/demo?start=1" className="mt-6 inline-flex h-10 items-center gap-2 rounded-full bg-pill px-5 text-[14px] text-pill-ink transition-colors hover:bg-white">
              Play the demo
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
            </a>
          </div>
          <p className="max-w-[440px] text-[15px] leading-relaxed text-muted">
            One shipment as one PDF: commercial invoice, packing list and bill of lading. Docling parses it, Granite fills the
            schema, and eleven rule checks decide what a person needs to see.
          </p>
        </section>

        <section
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); onFiles(e.dataTransfer.files); }}
          onClick={() => input.current?.click()}
          className={`dots group relative flex h-[220px] cursor-pointer flex-col items-center justify-center rounded-2xl border transition-colors ${
            over ? "border-accent/60 bg-accent/[0.03]" : "border-line hover:border-line-strong"
          }`}
        >
          <input ref={input} type="file" accept="application/pdf" className="hidden" onChange={(e) => onFiles(e.target.files)} />
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" className={`mb-4 ${over ? "text-accent" : "text-muted group-hover:text-soft"}`}>
            <path d="M12 16V4m0 0-4 4m4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" strokeLinecap="round" />
          </svg>
          <div className="text-[17px] text-ink">{busy === "upload" ? "Uploading…" : "Drop a shipment PDF here"}</div>
          <div className="mt-1.5 text-[13px] text-muted">or click to choose a file · one bundle, up to 40 MB</div>
        </section>

        {error && <div className="mt-4 rounded-lg border border-danger/30 bg-danger/[0.06] px-4 py-3 text-[13px] text-danger">{error}</div>}

        <section className="mt-14">
          <div className="mb-4 flex items-baseline justify-between">
            <div className="eyebrow">Sample shipments · fictional companies</div>
            <div className="hidden font-mono text-[11px] text-faint sm:block">Malabar Leafware Exports, Kochi → Gulf Hospitality Supplies LLC, Dubai</div>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {samples.filter((s) => s.demo).map((s) => (
              <div key={s.id} className="flex flex-col rounded-xl border border-line bg-surface p-5">
                <div className="flex items-center justify-between">
                  <span className="eyebrow">Shipment {s.id.toUpperCase()}</span>
                  {s.id === "b" && <Tag tone="accent">Main demo</Tag>}
                </div>
                <div className="mt-3 text-[16px] font-normal text-ink">{s.purpose}</div>
                <p className="mt-1.5 flex-1 text-[13px] leading-relaxed text-muted">{s.note}</p>
                <div className="mt-5 flex items-center gap-2">
                  <Button variant={s.id === "b" ? "primary" : "secondary"} disabled={!s.available || !!busy} onClick={() => start(api.runSample(s.id), s.id)}>
                    {busy === s.id ? "Starting…" : "Run"}
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 6 6 6-6 6" /></svg>
                  </Button>
                  <a href={`/api/samples/${s.id}.pdf`} target="_blank" className="px-2 text-[13px] text-muted hover:text-ink">View PDF</a>
                </div>
              </div>
            ))}
          </div>
        </section>

        {samples.some((s) => !s.demo) && (
          <section className="mt-14">
            <div className="mb-3 flex items-baseline justify-between">
              <div className="eyebrow">Test files · edge cases</div>
              <div className="hidden font-mono text-[11px] text-faint sm:block">expected flags from each answer key</div>
            </div>
            <div className="border-t border-line">
              {samples.filter((s) => !s.demo).map((s) => (
                <div key={s.id} className="flex items-center gap-4 border-b border-line py-3">
                  <span className="w-6 font-mono text-[12px] text-muted">{s.id.toUpperCase()}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] text-ink">{s.purpose}</div>
                    <div className="truncate text-[12.5px] text-muted">{s.note}</div>
                  </div>
                  <span className="hidden w-36 text-right font-mono text-[11px] text-faint md:block">{s.expect?.flagged.length ? s.expect.flagged.join(", ") : "all pass"}</span>
                  <a href={`/api/samples/${s.id}.pdf`} target="_blank" className="hidden px-1 text-[12.5px] text-muted hover:text-ink sm:block">PDF</a>
                  <Button variant="secondary" disabled={!s.available || !!busy} onClick={() => start(api.runSample(s.id), s.id)}>{busy === s.id ? "Starting…" : "Run"}</Button>
                </div>
              ))}
            </div>
          </section>
        )}

        {pinned.length > 0 && (
          <section className="mt-14">
            <div className="eyebrow mb-3">Pre-processed backups · open instantly</div>
            <FileRows files={pinned} />
          </section>
        )}

        <section className="mt-14">
          <div className="eyebrow mb-3">Recent files</div>
          {recent.length ? <FileRows files={recent} /> : <div className="border-t border-line py-6 text-[13px] text-faint">Nothing processed yet.</div>}
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3 px-5 py-6">
          <span className="eyebrow">Built on IBM Granite and Docling</span>
          <span className="eyebrow">Revaik · Kochi</span>
        </div>
      </footer>
    </>
  );
}

function FileRows({ files }: { files: { id: string; name: string; created: string; status: string; pinned: number }[] }) {
  return (
    <div className="border-t border-line">
      {files.map((f) => (
        <Link key={f.id} href={`/files/${f.id}`} className="group flex items-center gap-4 border-b border-line py-3 hover:bg-surface/60">
          <Dot tone={STATUS_TONE[f.status] ?? "muted"} pulse={f.status === "processing"} className="ml-1" />
          <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{f.name}</span>
          <span className="font-mono text-[11px] text-faint">{f.id}</span>
          <Tag tone={STATUS_TONE[f.status]}>{f.status === "approved" ? "Approved" : f.status === "review" ? "In review" : f.status}</Tag>
          <span className="w-20 text-right text-[12px] text-muted">{timeAgo(f.created)}</span>
        </Link>
      ))}
    </div>
  );
}
