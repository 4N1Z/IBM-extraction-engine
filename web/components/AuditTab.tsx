"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmtValue, type AuditEntry, type ChainCheck, type FileState, type Health } from "@/lib/api";
import { pathLabel } from "./FieldPanel";
import { Button, Tag, ms } from "./ui";

const DOC: Record<string, string> = { invoice: "invoice", packing_list: "packing list", bill_of_lading: "bill of lading" };

function describe(e: AuditEntry, health: Health): string {
  const a = e.after ?? {};
  switch (e.action) {
    case "file.received": return `Received ${a.name ?? e.target} (${Math.round((a.bytes ?? 0) / 1024)} KB)`;
    case "file.parsed": return `Parsed ${a.pages} pages with ${a.parser}${a.scanned_pages?.length ? ` · ${a.scanned_pages.length} scanned` : ""}`;
    case "doc.classified": return `Classified the ${DOC[e.target ?? ""] ?? e.target} on page${a.pages?.length > 1 ? "s" : ""} ${a.pages?.join(", ")} by ${a.method}`;
    case "field.extracted": {
      const n = Object.keys(a.values?.header ?? {}).length + (a.values?.lines ?? []).reduce((s: number, l: object) => s + Object.keys(l).length, 0);
      return `Extracted ${n} fields from the ${DOC[e.target ?? ""]} with ${String(a.reader).replace(/^ibm\//, "")}${a.ms ? ` in ${ms(a.ms)}` : ""}`;
    }
    case "fallback.run": return `Vision check on the ${DOC[e.target ?? ""]}: ${a.fields} fields, ${a.agreed} agree, ${a.disagreed} differ`;
    case "rule.failed": return `${e.target} ${a.outcome === "fail" ? "failed" : "warned"}: ${a.message}`;
    case "field.corrected": return `Corrected ${pathLabel(e.target ?? "", health.specs)}: ${fmtValue(e.before?.value)} → ${fmtValue(a.value)}`;
    case "field.accepted": return `Accepted ${pathLabel(e.target ?? "", health.specs)} (${fmtValue(a.value)})`;
    case "file.approved": return e.actor === "engine" ? "Approved straight through: no errors, every field above threshold" : `Approved${a.open_errors?.length ? ` with ${a.open_errors.join(", ")} open (override)` : ""}`;
    case "output.sent": return `Sent structured JSON by API · sha256 ${String(a.hash).slice(0, 12)}…`;
    case "file.failed": return `Processing failed`;
    default: return e.action;
  }
}

export function AuditTab({ file, health }: { file: FileState; health: Health }) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [check, setCheck] = useState<ChainCheck | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [replay, setReplay] = useState<{ ok: boolean; rebuiltHash: string; approvedHash: string; corrections: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  const load = useCallback(() => api.audit(file.id).then((r) => setEntries(r.entries)).catch((e) => setErr(e.message)), [file.id]);
  useEffect(() => { load(); }, [load, file.status, file.docs]);

  const verify = async () => {
    setVerifying(true);
    setCheck(null);
    await new Promise((r) => setTimeout(r, 450)); // let the room see it happen
    try { setCheck(await api.verify(file.id)); } catch (e) { setErr((e as Error).message); }
    setVerifying(false);
  };
  const doReplay = async () => {
    setErr(null);
    try { setReplay(await api.replay(file.id)); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <div className="mx-auto max-w-[1100px] px-6 py-8">
      <div data-tour="audit-head">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">Audit trail · {entries.length} entries</div>
          <h2 className="headline mt-2 text-[28px]">Nothing is approved without a trail.</h2>
          <p className="mt-1.5 max-w-[620px] text-[13.5px] text-muted">Each entry is hashed with the one before it (SHA-256) and signed with an Ed25519 key. Change any line and the chain breaks.</p>
        </div>
        <div className="flex items-center gap-2">
          {file.status === "approved" && <span data-tour="replay"><Button onClick={doReplay}>Replay</Button></span>}
          <span data-tour="verify"><Button variant="primary" onClick={verify} disabled={verifying}>{verifying ? "Verifying…" : "Verify chain"}</Button></span>
        </div>
      </div>

      {(check || replay || err) && (
        <div className="mt-6 space-y-2">
          {check && (
            <div className={`rise flex items-center gap-3 rounded-xl border px-4 py-3 ${check.ok ? "border-accent/30 bg-accent/[0.05]" : "border-danger/40 bg-danger/[0.06]"}`}>
              <span className={`flex size-7 items-center justify-center rounded-full ${check.ok ? "bg-accent text-pill-ink" : "bg-danger text-pill-ink"}`}>
                {check.ok ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"><path d="m5 12 5 5L20 7" /></svg> : "!"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] text-ink">{check.ok ? `Chain verified · ${check.count} entries · every hash and signature checks out` : `Chain broken at entry ${check.problems[0]?.seq}: ${check.problems[0]?.problem}`}</div>
                <div className="mt-0.5 truncate font-mono text-[11px] text-muted">head {check.head?.slice(0, 24)}… · Ed25519 key {check.key}</div>
              </div>
            </div>
          )}
          {replay && (
            <div className={`rise flex items-center gap-3 rounded-xl border px-4 py-3 ${replay.ok ? "border-line-strong bg-surface" : "border-danger/40 bg-danger/[0.06]"}`}>
              <span className="eyebrow !text-soft">Replay</span>
              <div className="min-w-0 flex-1 text-[13.5px] text-ink">
                {replay.ok ? `Rebuilt the approved JSON exactly from the logged extraction plus ${replay.corrections} correction${replay.corrections === 1 ? "" : "s"}.` : "Replay does not match the approved output."}
                <span className="ml-2 font-mono text-[11px] text-muted">{replay.rebuiltHash.slice(0, 16)}…</span>
              </div>
            </div>
          )}
          {err && <div className="text-[13px] text-danger">{err}</div>}
        </div>
      )}
      </div>

      <div className="mt-8 border-t border-line">
        {entries.map((e) => {
          const person = e.actor !== "engine";
          const bad = e.action === "rule.failed" || e.action === "file.failed";
          const broken = check && check.problems.some((p) => p.seq === e.seq);
          return (
            <div key={e.seq} className={`border-b border-line ${broken ? "bg-danger/[0.06]" : ""}`}>
              <button onClick={() => setOpen(open === e.seq ? null : e.seq)} className="grid w-full grid-cols-[18px_76px_1fr_auto] items-center gap-3 py-3 text-left hover:bg-surface/50 md:grid-cols-[18px_76px_1fr_auto_120px]">
                <span className={`ml-1 size-1.5 rounded-full ${person ? "bg-accent" : bad ? "bg-warn" : "bg-faint"}`} />
                <span className="font-mono text-[11.5px] text-muted tabular">{new Date(e.ts).toLocaleTimeString("en-GB")}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] text-ink">{describe(e, health)}</span>
                  {e.reason && <span className="block truncate text-[12px] text-muted">Reason: {e.reason}</span>}
                </span>
                <span className={`font-mono text-[10.5px] uppercase tracking-[0.12em] ${person ? "text-accent" : bad ? "text-warn" : "text-muted"}`}>{person ? e.actor : "Engine"}</span>
                <span className="hidden truncate text-right font-mono text-[10.5px] text-faint md:block">{e.hash.slice(0, 12)}…</span>
              </button>
              {open === e.seq && (
                <div className="rise mb-3 ml-[34px] grid gap-1 rounded-lg border border-line bg-surface p-3 font-mono text-[11px] text-muted">
                  <div>seq {e.seq} · {e.action} · {e.ts}</div>
                  <div className="truncate">prev_hash {e.prev_hash}</div>
                  <div className="truncate">hash&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; {e.hash}</div>
                  <div className="truncate">signature {e.signature}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
