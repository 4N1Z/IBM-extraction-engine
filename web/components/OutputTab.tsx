"use client";

import { useMemo, useState } from "react";
import type { FileState } from "@/lib/api";
import { Button, Tag } from "./ui";

/** Minimal JSON colouring: keys soft, strings ink, numbers lime-free (link), null faint. */
function highlight(json: string) {
  const esc = json.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return esc.replace(/("(?:\\.|[^"\\])*")(\s*:)?|\b(-?\d+(?:\.\d+)?)\b|\b(null|true|false)\b/g, (m, str, colon, num, lit) => {
    if (str && colon) return `<span class="text-muted">${str}</span>${colon}`;
    if (str) return `<span class="text-ink">${str}</span>`;
    if (num) return `<span class="text-link">${num}</span>`;
    if (lit) return `<span class="text-faint">${lit}</span>`;
    return m;
  });
}

export function OutputTab({ file }: { file: FileState }) {
  const [copied, setCopied] = useState(false);
  const draft = useMemo(() => {
    if (file.output) return file.output;
    const documents: Record<string, unknown> = {};
    for (const d of file.docs) {
      const v = (m: Record<string, { value: unknown }>) => Object.fromEntries(Object.entries(m).map(([k, f]) => [k, f.value]));
      documents[d.type] = { pages: d.pages, ...v(d.header), [d.type === "bill_of_lading" ? "containers" : "lines"]: d.lines.map(v) };
    }
    return { schema: "revaik.trade-shipment.v1", file: { id: file.id, name: file.name, sha256: file.sha256 }, documents, approval: null };
  }, [file]);
  const text = JSON.stringify(draft, null, 2);

  return (
    <div className="mx-auto max-w-[1100px] px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="eyebrow">Output · GET /files/{file.id}/output</span>
            {file.output ? <Tag tone="accent" dot>Approved</Tag> : <Tag tone="warn" dot>Draft, not approved</Tag>}
          </div>
          <h2 className="headline mt-2 text-[28px]">Structured JSON, ready for the core system.</h2>
          {file.outputHash && <div className="mt-1.5 font-mono text-[11.5px] text-muted">sha256 {file.outputHash}</div>}
        </div>
        <div className="flex gap-2">
          <Button onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>{copied ? "Copied" : "Copy"}</Button>
          <Button
            variant="primary"
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
              a.download = `${file.name.replace(/\.pdf$/i, "")}.json`;
              a.click();
            }}
          >
            Download
          </Button>
        </div>
      </div>
      <pre className="mt-6 max-h-[calc(100vh-280px)] overflow-auto rounded-xl border border-line bg-surface p-5 font-mono text-[12px] leading-[1.65]" dangerouslySetInnerHTML={{ __html: highlight(text) }} />
    </div>
  );
}
