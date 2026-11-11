"use client";

import type { Health } from "@/lib/api";
import { Tag } from "./ui";

export function EngineChips({ health }: { health: Health | null }) {
  if (!health) return null;
  return (
    <div className="hidden items-center gap-2 lg:flex">
      <Tag dot tone={health.docling.enabled ? "accent" : "muted"}>{health.docling.enabled ? "Docling · IBM" : "PDF text layer"}</Tag>
      <span title={health.watsonx.unavailable ? `${health.watsonx.unavailable}. Running on Docling and the deterministic reader.` : undefined}>
        <Tag dot tone={health.watsonx.enabled ? "accent" : "muted"}>
          {health.watsonx.enabled ? health.watsonx.model.replace(/^ibm\//, "") : health.watsonx.unavailable ? "Granite unavailable · offline reader" : "offline reader"}
        </Tag>
      </span>
    </div>
  );
}
