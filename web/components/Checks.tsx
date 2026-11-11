"use client";

import { useEffect, useState } from "react";
import { fieldAt, fmtValue, type FileState, type Health, type RuleResult } from "@/lib/api";
import { pathLabel } from "./FieldPanel";
import { PageViewer } from "./PageViewer";
import { Button, Tag } from "./ui";

const OUTCOME = {
  pass: { tone: "muted" as const, text: "Pass" },
  warn: { tone: "warn" as const, text: "Warning" },
  fail: { tone: "danger" as const, text: "Error" },
};

const DOC_NAME: Record<string, string> = { invoice: "Invoice", packing_list: "Packing list", bill_of_lading: "Bill of lading" };

export function Checks({ file, health, onOpenField }: { file: FileState; health: Health; onOpenField: (path: string) => void }) {
  const firstBad = file.rules.find((r) => r.outcome === "fail") ?? file.rules.find((r) => r.outcome === "warn") ?? file.rules[0];
  const [sel, setSel] = useState<string | undefined>(firstBad?.id);
  useEffect(() => {
    if (!sel && firstBad) setSel(firstBad.id);
  }, [firstBad, sel]);
  const rule = file.rules.find((r) => r.id === sel);
  const passed = file.rules.filter((r) => r.outcome === "pass").length;

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(320px,400px)_1fr]">
      <div data-tour="checks-list" className="min-h-0 overflow-y-auto border-r border-line">
        <div className="flex h-10 items-center justify-between border-b border-line px-4">
          <span className="eyebrow">11 rule checks · plain code, no AI</span>
          <span className="font-mono text-[11px] text-muted">{passed}/11 pass</span>
        </div>
        {file.rules.map((r, n) => {
          const o = OUTCOME[r.outcome];
          return (
            <button
              key={r.id}
              onClick={() => setSel(r.id)}
              style={{ animationDelay: `${n * 45}ms` }}
              className={`rise flex w-full items-start gap-3 border-b border-line px-4 py-3 text-left transition-colors ${sel === r.id ? "bg-surface" : "hover:bg-surface/50"}`}
            >
              <span className={`mt-0.5 w-7 shrink-0 font-mono text-[11.5px] ${r.outcome === "pass" ? "text-faint" : o.tone === "danger" ? "text-danger" : "text-warn"}`}>{r.id}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] text-ink">{r.name}</div>
                <div className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-muted">{r.message}</div>
              </div>
              {r.outcome === "pass" ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mt-0.5 shrink-0 text-faint"><path d="m5 12 5 5L20 7" /></svg>
              ) : (
                <Tag tone={o.tone} className="shrink-0">{o.text}</Tag>
              )}
            </button>
          );
        })}
      </div>

      <div data-tour="rule-detail" className="min-h-0 overflow-y-auto">{rule && <RuleDetail file={file} health={health} rule={rule} onOpenField={onOpenField} />}</div>
    </div>
  );
}

function RuleDetail({ file, health, rule, onOpenField }: { file: FileState; health: Health; rule: RuleResult; onOpenField: (p: string) => void }) {
  const meta = health.rules.find((r) => r.id === rule.id);
  const o = OUTCOME[rule.outcome];
  return (
    <div className="rise p-6" key={rule.id}>
      <div className="flex items-center gap-3">
        <span className={`font-mono text-[13px] ${rule.outcome === "pass" ? "text-muted" : o.tone === "danger" ? "text-danger" : "text-warn"}`}>{rule.id}</span>
        <Tag tone={rule.outcome === "pass" ? "muted" : o.tone} dot>{rule.outcome === "pass" ? "Pass" : o.text}</Tag>
      </div>
      <h2 className="headline mt-3 text-[28px] leading-tight">{rule.name}</h2>
      <p className="mt-2 max-w-[720px] text-[14px] text-muted">{rule.message}</p>
      {meta && <div className="mt-3 font-mono text-[11.5px] text-faint">Logic: {meta.logic}</div>}

      {rule.pairs.length > 0 && (
        <div className="mt-8 space-y-8">
          {rule.pairs.slice(0, 3).map((p, i) => {
            const L = fieldAt(file, p.left.path);
            const R = fieldAt(file, p.right.path);
            const same = p.left.path === p.right.path; // a computed value against the printed one
            return (
              <div key={i}>
                <div className="eyebrow mb-3">{p.label}</div>
                <div className="grid gap-3 lg:grid-cols-2">
                  {[
                    { side: p.left, f: L, title: same ? "Computed from the lines" : DOC_NAME[p.left.path.split(".")[0]] },
                    { side: p.right, f: R, title: same ? "Printed on the document" : DOC_NAME[p.right.path.split(".")[0]] },
                  ].map(({ side, f, title }, k) => (
                    <div key={k} className="overflow-hidden rounded-xl border border-line bg-surface">
                      <div className="flex items-end justify-between gap-3 border-b border-line px-4 py-3">
                        <div>
                          <div className="eyebrow !text-[10px]">{title}</div>
                          <div className={`mt-1 text-[30px] font-light leading-none tabular ${rule.outcome === "fail" ? "text-danger" : rule.outcome === "warn" ? "text-warn" : "text-ink"}`}>
                            {fmtValue(side.value)}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono text-[10.5px] text-faint">{f?.evidence ? `Page ${f.evidence.page}` : ""}</div>
                          <button onClick={() => onOpenField(side.path)} className="mt-1 text-[12px] text-link hover:underline">{pathLabel(side.path, health.specs).split(" · ").slice(1).join(" · ")} →</button>
                        </div>
                      </div>
                      <div className="h-[340px]">
                        {f?.evidence?.bbox && !(same && k === 0) ? (
                          <PageViewer
                            file={file}
                            page={f.evidence.page}
                            showStrip={false}
                            initialZoom={1.5}
                            caption={`“${f.evidence.text}”`}
                            boxes={[{ page: f.evidence.page, bbox: f.evidence.bbox, tone: rule.outcome === "fail" ? "danger" : "warn", label: fmtValue(side.value) }]}
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center px-6 text-center text-[13px] text-muted">
                            {same && k === 0 ? "Calculated by the rule from the extracted lines." : "No source location for this value."}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {rule.id === "R4" && i === 0 && (
                  <p className="mt-3 text-[13px] text-muted">
                    Both values were read correctly from their own pages. The documents disagree with each other, and the rule caught it.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {rule.pairs.length === 0 && rule.fields.length > 0 && (
        <div className="mt-8">
          <div className="eyebrow mb-2">Fields checked</div>
          <div className="flex flex-wrap gap-1.5">
            {[...new Set(rule.fields)].slice(0, 24).map((p) => (
              <Button key={p} variant="ghost" className="!h-7 !px-2.5 !text-[12px]" onClick={() => onOpenField(p)}>
                {pathLabel(p, health.specs)}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
