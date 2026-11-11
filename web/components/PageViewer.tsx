"use client";

import { useEffect, useRef, useState } from "react";
import { pageUrl, type BBox, type FileState } from "@/lib/api";

export interface Box {
  page: number;
  bbox: BBox;
  tone?: "accent" | "danger" | "warn" | "link";
  label?: string;
}

const TONES = {
  accent: { border: "border-accent", bg: "bg-accent/10", chip: "bg-accent text-pill-ink" },
  danger: { border: "border-danger", bg: "bg-danger/12", chip: "bg-danger text-pill-ink" },
  warn: { border: "border-warn", bg: "bg-warn/12", chip: "bg-warn text-pill-ink" },
  link: { border: "border-link", bg: "bg-link/10", chip: "bg-link text-pill-ink" },
};

const LABELS: Record<string, string> = { invoice: "Invoice", packing_list: "Packing list", bill_of_lading: "Bill of lading", other: "Other" };

export function PageViewer({
  file, page, onPage, boxes = [], showStrip = true, caption, initialZoom = 1,
}: {
  file: FileState;
  page: number;
  onPage?: (n: number) => void;
  boxes?: Box[];
  showStrip?: boolean;
  caption?: React.ReactNode;
  initialZoom?: number;
}) {
  const meta = file.pages.find((p) => p.page === page) ?? file.pages[0];
  const scroller = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(initialZoom);
  const [loaded, setLoaded] = useState<Record<number, boolean>>({});
  const onThis = boxes.filter((b) => b.page === page);
  const key = onThis.map((b) => b.bbox.join(",")).join("|");

  useEffect(() => {
    // centre the highlighted source in the viewport
    const t = setTimeout(() => first.current?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" }), 60);
    return () => clearTimeout(t);
  }, [key, page, zoom, loaded[page]]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!meta) return <div className="flex h-full items-center justify-center text-[13px] text-faint">No pages yet</div>;
  const pad = 2.5;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line px-2">
        {showStrip ? (
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {file.pages.map((p) => (
              <button
                key={p.page}
                onClick={() => onPage?.(p.page)}
                className={`flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 font-mono text-[11px] transition-colors ${
                  p.page === page ? "bg-raised text-ink" : "text-muted hover:text-ink"
                }`}
                title={`${LABELS[p.label] ?? ""} · ${p.quality < 1 ? "scanned (OCR)" : "digital text layer"}`}
              >
                P{p.page}
                {p.quality < 1 && <span className="text-warn">·scan</span>}
                {boxes.some((b) => b.page === p.page) && <span className="size-1 rounded-full bg-accent" />}
              </button>
            ))}
          </div>
        ) : (
          <div className="min-w-0 flex-1 truncate px-1 text-[12px] text-muted">{caption}</div>
        )}
        <div className="flex shrink-0 items-center gap-0.5 pl-2">
          <span className="mr-1 hidden font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint xl:inline">
            {LABELS[meta.label] ?? ""} · P{meta.page}
          </span>
          {[1, 1.5, 2].map((z) => (
            <button key={z} onClick={() => setZoom(z)} className={`h-6 rounded px-1.5 font-mono text-[10.5px] ${zoom === z ? "bg-raised text-ink" : "text-faint hover:text-ink"}`}>
              {z * 100}%
            </button>
          ))}
        </div>
      </div>

      <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto bg-[#08090a] p-4">
        <div className="relative mx-auto shadow-[0_0_0_1px_rgba(255,255,255,0.06),0_20px_60px_rgba(0,0,0,0.5)]" style={{ width: `${zoom * 100}%`, maxWidth: zoom === 1 ? 880 : undefined }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={page}
            src={pageUrl(file.id, page)}
            alt={`Page ${page}`}
            onLoad={() => setLoaded((l) => ({ ...l, [page]: true }))}
            className={`block w-full select-none bg-white transition-opacity duration-300 ${loaded[page] ? "opacity-100" : "opacity-0"}`}
            style={{ aspectRatio: `${meta.width} / ${meta.height}` }}
            draggable={false}
          />
          {!loaded[page] && <div className="absolute inset-0 animate-pulse bg-raised" />}
          {loaded[page] &&
            onThis.map((b, i) => {
              const t = TONES[b.tone ?? "accent"];
              const [x0, y0, x1, y1] = b.bbox;
              return (
                <div
                  key={`${key}-${i}`}
                  ref={i === 0 ? first : undefined}
                  className={`box-in pointer-events-none absolute rounded-[3px] border-[1.5px] ${t.border} ${t.bg}`}
                  style={{
                    left: `${((x0 - pad) / meta.width) * 100}%`,
                    top: `${((y0 - pad) / meta.height) * 100}%`,
                    width: `${((x1 - x0 + pad * 2) / meta.width) * 100}%`,
                    height: `${((y1 - y0 + pad * 2) / meta.height) * 100}%`,
                  }}
                >
                  {b.label && (
                    <span className={`absolute -top-[19px] left-[-1.5px] whitespace-nowrap rounded-[3px] px-1.5 py-[1px] font-mono text-[10px] ${t.chip}`}>{b.label}</span>
                  )}
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}
