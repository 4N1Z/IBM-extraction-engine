"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";

export function Wordmark({ className = "h-[15px]" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/revaik-wordmark-white.svg" alt="Revaik" className={`${className} w-auto`} />;
}

export function Mark({ className = "h-[18px]" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/revaik-mark-lime.svg" alt="Revaik" className={`${className} w-auto`} />;
}

export function TopBar({ children, right }: { children?: ReactNode; right?: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1680px] items-center gap-4 px-5">
        <Link href="/" className="flex items-center gap-3 shrink-0" aria-label="Home">
          <Mark className="h-[17px]" />
          <span className="eyebrow !text-soft hidden sm:inline">Trade extraction</span>
        </Link>
        <div className="h-4 w-px bg-line" />
        <div className="min-w-0 flex-1">{children}</div>
        {right}
      </div>
    </header>
  );
}

type Tone = "accent" | "warn" | "danger" | "muted" | "link";
const toneText: Record<Tone, string> = { accent: "text-accent", warn: "text-warn", danger: "text-danger", muted: "text-muted", link: "text-link" };
const toneBg: Record<Tone, string> = { accent: "bg-accent", warn: "bg-warn", danger: "bg-danger", muted: "bg-faint", link: "bg-link" };

export function Dot({ tone = "muted", pulse = false, className = "" }: { tone?: Tone; pulse?: boolean; className?: string }) {
  return <span className={`inline-block size-1.5 shrink-0 rounded-full ${toneBg[tone]} ${pulse ? "pulse" : ""} ${className}`} />;
}

export function Tag({ children, tone, dot, className = "" }: { children: ReactNode; tone?: Tone; dot?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line px-2.5 py-[3px] font-mono text-[10.5px] uppercase tracking-[0.12em] ${tone ? toneText[tone] : "text-soft"} ${className}`}>
      {dot && <Dot tone={tone ?? "muted"} />}
      {children}
    </span>
  );
}

export function Button({
  children, onClick, variant = "secondary", disabled, className = "", type = "button", title,
}: {
  children: ReactNode; onClick?: () => void; variant?: "primary" | "secondary" | "ghost"; disabled?: boolean; className?: string; type?: "button" | "submit"; title?: string;
}) {
  const v = {
    primary: "bg-pill text-pill-ink hover:bg-white",
    secondary: "border border-line-strong text-ink hover:bg-raised",
    ghost: "text-muted hover:text-ink hover:bg-raised",
  }[variant];
  return (
    <button
      type={type}
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-[13px] font-normal transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${v} ${className}`}
    >
      {children}
    </button>
  );
}

export function confTone(c: number, status?: string): Tone {
  if (status === "corrected" || status === "accepted") return "link";
  if (c >= 0.85) return "accent";
  if (c >= 0.6) return "warn";
  return "danger";
}

export function ConfidenceBar({ value, status }: { value: number; status?: string }) {
  const tone = confTone(value, status);
  return (
    <div className="flex items-center gap-2">
      <div className="h-[3px] w-12 overflow-hidden rounded-full bg-raised">
        <div className={`h-full rounded-full ${toneBg[tone]} transition-[width] duration-500`} style={{ width: `${Math.round(value * 100)}%`, opacity: tone === "accent" ? 0.85 : 1 }} />
      </div>
      <span className={`w-7 font-mono text-[11px] tabular ${tone === "accent" ? "text-muted" : toneText[tone]}`}>{value.toFixed(2)}</span>
    </div>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className="rise w-full max-w-[460px] rounded-xl border border-line-strong bg-surface p-5 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="eyebrow mb-3">{title}</div>
        {children}
      </div>
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line px-1 font-mono text-[10px] text-muted">{children}</kbd>;
}

export const ms = (n: number | null | undefined) => (n == null ? "" : n < 1000 ? `${n} ms` : `${(n / 1000).toFixed(1)} s`);
