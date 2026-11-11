"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fmtValue, type FileState, type Health, type RuleResult } from "@/lib/api";
import { Button, Dot } from "./ui";

/**
 * Auto demo. On a file opened with ?tour=1 (from /demo) it plays the rest of the
 * story by itself on timers once the recorded run finishes: open a field, show the
 * checks, correct the mismatch, approve, verify the audit chain. No overlay, just a
 * small status pill with pause and stop. The actions are real API calls, so the
 * audit trail it ends on is genuine.
 */

export type TabKey = "review" | "checks" | "audit" | "output";
export interface TourControls {
  setTab: (t: TabKey) => void;
  openField: (path: string) => void;
  correct: (path: string, value: string, reason: string) => Promise<void>;
  openApprove: () => void;
  setOverride: (text: string) => void;
  approve: (reason?: string) => Promise<void>;
}

interface Step {
  key: string;
  target?: string | string[];
  title: string;
  body: (f: FileState) => string;
  /** runs before the hold; may itself wait (typing, clicks) */
  run?: (h: Helpers) => Promise<void> | void;
  hold: number;
}
interface Helpers {
  ctl: TourControls;
  file: () => FileState;
  wait: (ms: number) => Promise<void>;
  type: (text: string, set: (t: string) => void) => Promise<void>;
}

const DOC: Record<string, string> = { invoice: "Invoice", packing_list: "Packing list", bill_of_lading: "Bill of lading" };
const sec = (n: number | null | undefined) => (n == null ? "" : `${(n / 1000).toFixed(1)} s`);

function plan(file: FileState, health: Health): Step[] {
  const docs = [...file.docs];
  const failing = file.rules.filter((r) => r.outcome === "fail");
  const flagged = file.rules.filter((r) => r.outcome !== "pass");
  // the headline catch: a failed cross-document check with a concrete pair of values
  const catchRule: RuleResult | undefined = failing.find((r) => r.id === "R4" && r.pairs.length) ?? failing.find((r) => r.pairs.length);
  const pair = catchRule?.pairs[0];
  // fix the packing-list side when the quantity disagrees (the demo's story)
  const fix = catchRule?.id === "R4" && pair
    ? (pair.left.path.startsWith("packing_list") ? { path: pair.left.path, to: pair.right.value } : { path: pair.right.path, to: pair.left.value })
    : null;
  const firstField = (() => {
    const inv = docs.find((d) => d.type === "invoice") ?? docs[0];
    if (!inv) return null;
    const key = health.specs[inv.type].header.find((s) => inv.header[s.key]?.evidence?.bbox)?.key;
    return key ? `${inv.type}.header.${key}` : null;
  })();
  const fieldCount = docs.reduce((n, d) => n + Object.keys(d.header).length + d.lines.reduce((m, l) => m + Object.keys(l).length, 0), 0);

  const steps: Step[] = [
    {
      key: "pipeline",
      target: "pipeline",
      title: "The engine ran, end to end",
      body: (f) => `${f.pages.length} pages through five stages in ${sec(f.totalMs)}: Docling parsed the pages, ${f.engine.reader.replace(/^ibm\//, "")} read every field, eleven rules cross-checked them. ${
        f.route === "straight-through" ? "Nothing needed a person, so it went straight through." : `It went to a person because: ${f.reasons.join("; ")}.`
      }`,
      hold: 3500,
    },
    {
      key: "docs",
      target: "docs",
      title: "One PDF, split into documents",
      body: () => `The bundle was labelled page by page and split: ${docs.map((d) => `${DOC[d.type]} on page${d.pages.length > 1 ? "s" : ""} ${d.pages.join(", ")}`).join(" · ")}. ${fieldCount} fields extracted.`,
      run: ({ ctl }) => ctl.setTab("review"),
      hold: 3500,
    },
  ];

  if (firstField)
    steps.push({
      key: "evidence",
      target: ["viewer", "fields"],
      title: "Every value shows where it came from",
      body: () => "Each field carries the page, the box it was read from and a confidence score. Select any value and its source lights up on the page.",
      run: ({ ctl }) => ctl.openField(firstField),
      hold: 3500,
    });

  steps.push({
    key: "checks",
    target: "checks-list",
    title: "Eleven checks across documents",
    body: () => `Plain code, no AI: totals, quantities, weights, containers, IDs and references compared across the invoice, packing list and bill of lading. ${flagged.length ? `${flagged.length} flagged: ${flagged.map((r) => r.id).join(", ")}.` : "All pass."}`,
    run: ({ ctl }) => ctl.setTab("checks"),
    hold: 3500,
  });

  if (catchRule && pair)
    steps.push({
      key: "catch",
      target: "rule-detail",
      title: `Caught: ${catchRule.name}`,
      body: () => `${pair.label}: ${fmtValue(pair.left.value)} on one document, ${fmtValue(pair.right.value)} on the other. Shown side by side with both sources, so a person can decide in seconds.`,
      hold: 3500,
    });

  if (fix)
    steps.push({
      key: "correct",
      target: ["fields", "viewer"],
      title: "A person corrects it",
      body: (f) => {
        const r4 = f.rules.find((r) => r.id === catchRule!.id);
        return `The reviewer sets the packing-list quantity to ${fmtValue(fix.to)}, with a reason. The correction is signed into the audit trail and the checks re-run${r4?.outcome === "pass" ? `: ${catchRule!.id} now passes.` : "."}`;
      },
      run: async ({ ctl, wait }) => {
        ctl.openField(fix.path);
        await wait(2200);
        await ctl.correct(fix.path, String(fix.to), `Exporter confirmed ${fmtValue(fix.to)} loaded; packing list typo`);
      },
      hold: 3500,
    });

  if (file.status !== "approved")
    steps.push({
      key: "approve",
      target: "approve",
      title: "Approve, with a reason when needed",
      body: (f) => {
        const open = f.rules.filter((r) => r.outcome === "fail" && r.severity === "error");
        return open.length
          ? `${open.map((r) => r.id).join(", ")} is still open, so approving needs an override reason. It is signed under the reviewer's name.`
          : "No errors are open. Approval is signed under the reviewer's name and the JSON goes out.";
      },
      run: async ({ ctl, file: cur, wait, type }) => {
        ctl.openApprove();
        await wait(1200);
        const open = cur().rules.filter((r) => r.outcome === "fail" && r.severity === "error");
        let reason: string | undefined;
        if (open.length) {
          reason = "B/L gross weight includes pallets; carrier note attached.";
          await type(reason, ctl.setOverride);
        }
        await wait(1600);
        await ctl.approve(reason);
      },
      hold: 1200,
    });

  steps.push(
    {
      key: "output",
      target: "output",
      title: file.status === "approved" ? "Approved straight through" : "Validated JSON out",
      body: (f) => `Structured JSON, ready for the ERP, with a SHA-256 hash of exactly what was sent (${(f.outputHash ?? "").slice(0, 12)}…).`,
      run: ({ ctl }) => ctl.setTab("output"),
      hold: 3500,
    },
    {
      key: "audit",
      target: "audit-head",
      title: "A trail nobody can quietly edit",
      body: () => "Every action, the engine's and the reviewer's, is hash-chained and signed with Ed25519. Verify re-checks the whole chain; replay rebuilds the approved JSON from the log.",
      run: async ({ ctl, wait }) => {
        ctl.setTab("audit");
        await wait(1400);
        (document.querySelector('[data-tour="verify"] button') as HTMLButtonElement | null)?.click();
        await wait(1600);
        (document.querySelector('[data-tour="replay"] button') as HTMLButtonElement | null)?.click();
      },
      hold: 3500,
    },
  );
  return steps;
}

export function Tour({ file, health, ctl, onExit }: { file: FileState; health: Health; ctl: TourControls; onExit: () => void }) {
  const fileRef = useRef(file);
  fileRef.current = file;
  const ctlRef = useRef(ctl);
  ctlRef.current = ctl;
  const paused = useRef(false);
  const skip = useRef(false);
  const alive = useRef(true);

  const ready = file.status !== "processing";
  const steps = useMemo(() => (ready ? plan(file, health) : []), [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const [i, setI] = useState(-1);
  const [progress, setProgress] = useState(0);
  const [isPaused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const done = ready && i >= steps.length;

  const wait = useCallback(async (msTotal: number, track = false) => {
    let t = 0;
    while (t < msTotal && alive.current && !skip.current) {
      await new Promise((r) => setTimeout(r, 100));
      if (!paused.current) t += 100;
      if (track) setProgress(Math.min(t / msTotal, 1));
    }
  }, []);

  // the runner: one step at a time, each runs its action, then holds
  useEffect(() => {
    if (!ready || steps.length === 0) return;
    alive.current = true;
    (async () => {
      await wait(900);
      for (let n = 0; n < steps.length && alive.current; n++) {
        setI(n);
        setProgress(0);
        skip.current = false;
        const s = steps[n];
        if (s.run) {
          setBusy(true);
          try {
            await s.run({
              ctl: ctlRef.current,
              file: () => fileRef.current,
              wait: (m) => wait(m),
              type: async (text, set) => {
                for (let c = 1; c <= text.length && alive.current; c++) {
                  set(text.slice(0, c));
                  if (!skip.current) await wait(28);
                }
              },
            });
          } catch { /* a failed action should not stop the walkthrough */ }
          setBusy(false);
        }
        skip.current = false;
        await wait(s.hold, true);
      }
      if (alive.current) setI(steps.length);
    })();
    return () => { alive.current = false; };
  }, [ready, steps, wait]);

  const togglePause = () => { paused.current = !paused.current; setPaused(paused.current); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "TEXTAREA" || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === " ") { e.preventDefault(); togglePause(); }
      if (e.key === "ArrowRight") skip.current = true;
      if (e.key === "Escape") onExit();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onExit]);

  const step = i >= 0 && i < steps.length ? steps[i] : null;
  const label = !ready
    ? `${file.stages.find((x) => x.status === "running")?.label ?? "Starting"}…`
    : done ? "Finished" : step?.title ?? "Starting…";

  // one small pill: what is happening now, plus pause and stop. The screen does the rest.
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[70] flex justify-center px-4">
      <div className="rise pointer-events-auto relative flex items-center gap-3 overflow-hidden rounded-full border border-line-strong bg-surface/95 py-2 pr-2 pl-4 shadow-2xl backdrop-blur">
        <Dot tone="accent" pulse={!done && !isPaused} />
        <span className="eyebrow !text-soft">Auto demo</span>
        <span key={label} className="rise max-w-[420px] truncate text-[13px] text-ink">{label}</span>
        {ready && !done && <span className="font-mono text-[11px] text-faint">{i + 1}/{steps.length}</span>}
        {done ? (
          <>
            <Button variant="ghost" onClick={onExit}>Close</Button>
            <Button variant="primary" onClick={() => { window.location.href = "/demo?start=1"; }}>Play again</Button>
          </>
        ) : (
          <>
            {ready && <Button variant="ghost" onClick={togglePause}>{isPaused ? "Resume" : "Pause"}</Button>}
            <Button variant="ghost" onClick={onExit}>Stop</Button>
          </>
        )}
        {ready && !done && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-accent/70" style={{ width: `${(busy ? 0 : progress) * 100}%` }} />}
      </div>
    </div>
  );
}
