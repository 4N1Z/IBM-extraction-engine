"use client";

import { useEffect, useRef, useState } from "react";
import { READER_LABEL, fmtValue, type DocSpec, type ExtractedDoc, type Field, type FileState } from "@/lib/api";
import { Button, ConfidenceBar, Tag, confTone } from "./ui";

export function pathLabel(path: string, specs: Record<string, DocSpec>): string {
  const [type, part, a, b] = path.split(".");
  const spec = specs[type];
  if (!spec) return path;
  if (part === "header") return `${spec.short} · ${spec.header.find((f) => f.key === a)?.label ?? a}`;
  return `${spec.short} · ${spec.lineLabel} ${Number(a) + 1} · ${spec.line.find((f) => f.key === b)?.label ?? b}`;
}

const rulesTouching = (file: FileState, path: string) => file.rules.filter((r) => r.outcome !== "pass" && (r.pairs.length ? r.pairs.some((p) => p.left.path === path || p.right.path === path) : r.fields.includes(path)));

export function FieldPanel({
  file, doc, spec, selected, onSelect, onCorrect, onAccept, busy,
}: {
  file: FileState;
  doc: ExtractedDoc;
  spec: DocSpec;
  selected: string | null;
  onSelect: (path: string) => void;
  onCorrect: (path: string, value: string, reason: string) => Promise<void>;
  onAccept: (path: string) => Promise<void>;
  busy: boolean;
}) {
  const [filter, setFilter] = useState<"all" | "review">("all");
  const all = [...Object.values(doc.header), ...doc.lines.flatMap((l) => Object.values(l))];
  const reviewCount = all.filter((f) => f.status === "review").length;
  const show = (f: Field) => filter === "all" || f.status === "review" || f.status === "corrected";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-line px-4">
        <span className="eyebrow">{all.length} fields</span>
        <div className="flex items-center gap-0.5 rounded-full border border-line p-0.5">
          {(["all", "review"] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={`h-6 rounded-full px-2.5 text-[11.5px] ${filter === f ? "bg-raised text-ink" : "text-muted hover:text-ink"}`}>
              {f === "all" ? "All" : `Needs review${reviewCount ? ` · ${reviewCount}` : ""}`}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-10">
        <Group title="Header">
          {spec.header.map((s, n) => {
            const f = doc.header[s.key];
            const path = `${doc.type}.header.${s.key}`;
            if (!f || !show(f)) return null;
            return <FieldRow key={path} delay={n * 30} file={file} path={path} label={s.label} kind={s.kind} f={f} active={selected === path} onSelect={onSelect} onCorrect={onCorrect} onAccept={onAccept} busy={busy} />;
          })}
        </Group>
        {doc.lines.map((l, i) => {
          const anchor = l.description?.value ?? l.container_no?.value;
          const rows = spec.line.map((s) => ({ s, f: l[s.key], path: `${doc.type}.lines.${i}.${s.key}` })).filter((x) => x.f && show(x.f));
          if (!rows.length) return null;
          return (
            <Group key={i} title={`${spec.lineLabel} ${i + 1}`} sub={anchor ? String(anchor) : undefined}>
              {rows.map(({ s, f, path }) => (
                <FieldRow key={path} delay={Math.min(spec.header.length * 30 + (i * spec.line.length + spec.line.indexOf(s)) * 25, 1400)} file={file} path={path} label={s.label} kind={s.kind} f={f} active={selected === path} onSelect={onSelect} onCorrect={onCorrect} onAccept={onAccept} busy={busy} />
              ))}
            </Group>
          );
        })}
        {filter === "review" && reviewCount === 0 && <div className="px-4 py-10 text-center text-[13px] text-muted">Nothing waits for review in this document.</div>}
      </div>
    </div>
  );
}

function Group({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-line">
      <div className="sticky top-0 z-10 flex items-baseline gap-2 bg-bg/95 px-4 pt-4 pb-2 backdrop-blur">
        <span className="eyebrow">{title}</span>
        {sub && <span className="truncate text-[12px] text-faint">{sub}</span>}
      </div>
      <div className="pb-2">{children}</div>
    </div>
  );
}

function FieldRow({
  file, path, label, kind, f, active, onSelect, onCorrect, onAccept, busy, delay = 0,
}: {
  delay?: number;
  file: FileState; path: string; label: string; kind: string; f: Field; active: boolean;
  onSelect: (p: string) => void; onCorrect: (p: string, v: string, r: string) => Promise<void>; onAccept: (p: string) => Promise<void>; busy: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState("");
  const [reason, setReason] = useState("");
  const touched = rulesTouching(file, path);
  const tone = confTone(f.confidence, f.status);
  const locked = file.status === "approved";

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    if (!active) setEditing(false);
  }, [active]);

  const startEdit = () => {
    setVal(Array.isArray(f.value) ? f.value.join(", ") : f.value === null ? "" : String(f.value));
    setReason("");
    setEditing(true);
  };

  return (
    <div ref={ref} style={{ animationDelay: `${delay}ms` }} className={`rise mx-2 rounded-lg transition-colors ${active ? "bg-surface ring-1 ring-line-strong" : "hover:bg-surface/60"}`}>
      <button onClick={() => onSelect(path)} className="flex w-full items-center gap-3 px-2.5 py-2 text-left">
        <span className={`size-1.5 shrink-0 rounded-full ${touched.some((r) => r.severity === "error" && r.outcome === "fail") ? "bg-danger" : tone === "accent" ? "bg-faint" : tone === "link" ? "bg-link" : tone === "warn" ? "bg-warn" : "bg-danger"}`} />
        <div className="min-w-0 flex-1">
          <div className="text-[11.5px] text-muted">{label}</div>
          <div className={`truncate text-[14px] ${f.value === null ? "text-faint" : "text-ink"} ${kind === "number" ? "tabular" : ""}`}>
            {fmtValue(f.value)}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <ConfidenceBar value={f.confidence} status={f.status} />
          <span className="font-mono text-[10px] text-faint">{f.evidence ? `P${f.evidence.page}` : "no source"}</span>
        </div>
      </button>

      {active && (
        <div className="rise space-y-3 px-2.5 pb-3">
          <div className="flex flex-wrap gap-1.5">
            {f.status === "corrected" && <Tag tone="link">Corrected</Tag>}
            {f.status === "accepted" && <Tag tone="link">Accepted</Tag>}
            {f.status === "review" && <Tag tone={tone === "danger" ? "danger" : "warn"}>Review</Tag>}
            {f.status === "ok" && <Tag tone="accent">Accepted by engine</Tag>}
            {touched.map((r) => <Tag key={r.id} tone={r.outcome === "fail" ? "danger" : "warn"}>{r.id} {r.outcome === "fail" ? "failed" : "warning"}</Tag>)}
          </div>

          {f.evidence && (
            <div className="rounded-md border border-line bg-bg px-2.5 py-2">
              <div className="eyebrow mb-1 !text-[10px]">Source · page {f.evidence.page}</div>
              <div className="font-mono text-[12px] text-soft">“{f.evidence.text}”</div>
            </div>
          )}

          <div>
            <div className="eyebrow mb-1.5 !text-[10px]">Readings</div>
            <div className="space-y-1">
              {f.readings.map((r, i) => {
                const agrees = r.value !== null && f.value !== null && JSON.stringify(r.value).toUpperCase() === JSON.stringify(f.value).toUpperCase();
                return (
                  <div key={i} className="flex items-center justify-between gap-3 text-[12.5px]">
                    <span className="text-muted">{READER_LABEL[r.by] ?? r.by}</span>
                    <span className={`truncate font-mono text-[12px] ${r.value === null ? "text-faint" : agrees ? "text-soft" : "text-warn"}`}>{fmtValue(r.value)}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {f.parts && (
            <div className="grid grid-cols-4 gap-1 rounded-md border border-line p-1.5 text-center">
              {([["A", "Agreement", 0.4], ["R", "Rules", 0.3], ["Q", "Page", 0.2], ["E", "Evidence", 0.1]] as const).map(([k, name, w]) => (
                <div key={k} title={`${name}, weight ${w}`}>
                  <div className="font-mono text-[10px] text-faint">{name}</div>
                  <div className={`font-mono text-[12.5px] ${(f.parts as any)[k] < 0.7 ? "text-warn" : "text-soft"}`}>{(f.parts as any)[k].toFixed(1)}</div>
                </div>
              ))}
            </div>
          )}

          {f.flags.map((fl, i) => <div key={i} className="rounded-md border border-warn/25 bg-warn/[0.06] px-2.5 py-1.5 text-[12px] text-warn">{fl}</div>)}

          {!locked && !editing && (
            <div className="flex gap-2">
              {f.status === "review" && <Button variant="secondary" disabled={busy} onClick={() => onAccept(path)}>Accept</Button>}
              <Button variant="secondary" disabled={busy} onClick={startEdit}>Correct</Button>
            </div>
          )}
          {editing && (
            <form
              className="space-y-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!reason.trim()) return;
                await onCorrect(path, val, reason.trim());
                setEditing(false);
              }}
            >
              <input autoFocus value={val} onChange={(e) => setVal(e.target.value)} className="h-9 w-full rounded-md border border-line-strong bg-bg px-2.5 text-[14px] text-ink outline-none focus:border-soft" />
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" className="h-9 w-full rounded-md border border-line bg-bg px-2.5 text-[13px] text-ink outline-none placeholder:text-faint focus:border-soft" />
              <div className="flex gap-2">
                <Button type="submit" variant="primary" disabled={busy || !reason.trim()}>Save correction</Button>
                <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
