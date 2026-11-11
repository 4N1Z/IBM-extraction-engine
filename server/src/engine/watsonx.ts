/**
 * watsonx.ai client: IBM Cloud IAM token exchange plus the chat API
 * (POST /ml/v1/text/chat). Granite fills the schema; Granite Vision reads page images.
 */
import { config, markWatsonxOutage } from "../config.js";

let token: { value: string; expires: number } | null = null;

export async function iamToken(): Promise<string> {
  if (token && Date.now() < token.expires - 60_000) return token.value;
  const res = await fetch(config.watsonx.iamUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "urn:ibm:params:oauth:grant-type:apikey", apikey: config.watsonx.apiKey }),
  });
  if (!res.ok) {
    markWatsonxOutage(`IBM Cloud sign-in failed (${res.status})`, 5 * 60_000);
    throw new Error(`IBM IAM token request failed: ${res.status} ${await res.text()}`);
  }
  const j = (await res.json()) as { access_token: string; expires_in?: number; expiration?: number };
  const expires = j.expiration ? j.expiration * 1000 : Date.now() + (j.expires_in ?? 3600) * 1000;
  token = { value: j.access_token, expires };
  return token.value;
}

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | Part[];
}

export interface ChatOptions {
  model?: string;
  json?: boolean | Record<string, unknown>; // true: json_object; object: json_schema
  maxTokens?: number;
  timeLimitMs?: number;
}

/**
 * Trial and lite plans allow about 2 requests per second per instance. Every call goes
 * through this gate: starts are spaced out and a 429 is retried with backoff.
 */
const MIN_GAP_MS = Number(process.env.WATSONX_MIN_GAP_MS ?? 550);
let nextSlot = 0;
async function gate() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + MIN_GAP_MS;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

export async function chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<{ text: string; model: string; ms: number }> {
  const t0 = Date.now();
  const body: Record<string, unknown> = {
    model_id: opts.model ?? config.watsonx.model,
    messages,
    temperature: 0,
    max_tokens: opts.maxTokens ?? 4000,
    time_limit: opts.timeLimitMs ?? 60_000,
  };
  if (config.watsonx.projectId) body.project_id = config.watsonx.projectId;
  else body.space_id = config.watsonx.spaceId;
  if (opts.json === true) body.response_format = { type: "json_object" };
  else if (opts.json) body.response_format = { type: "json_schema", json_schema: { name: "extraction", schema: opts.json, strict: false } };

  const url = `${config.watsonx.url}/ml/v1/text/chat?version=${config.watsonx.version}`;
  const call = async () => {
    await gate();
    try {
      return await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${await iamToken()}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      });
    } catch (e) {
      if ((e as Error).message.startsWith("IBM IAM")) throw e;
      markWatsonxOutage("watsonx.ai could not be reached", 2 * 60_000);
      throw new Error(`watsonx.ai could not be reached: ${(e as Error).message}`);
    }
  };
  let res = await call();
  if (res.status === 400 && body.response_format && /response_format|json_schema/i.test(await res.clone().text())) {
    // some models reject json_schema; fall back to plain JSON mode
    body.response_format = { type: "json_object" };
    res = await call();
  }
  for (let attempt = 1; attempt <= 5 && (res.status === 429 || res.status >= 500); attempt++) {
    await new Promise((r) => setTimeout(r, 700 * attempt));
    res = await call();
  }
  if (!res.ok) {
    const text = (await res.text()).slice(0, 400);
    if (/token_quota_reached/.test(text)) markWatsonxOutage("watsonx.ai token quota used up", 60 * 60_000);
    else if (res.status === 401 || res.status === 403) markWatsonxOutage(`watsonx.ai refused the request (${res.status})`, 5 * 60_000);
    else if (res.status === 429) markWatsonxOutage("watsonx.ai rate limit", 60_000);
    throw new Error(`watsonx chat ${res.status}: ${text}`);
  }
  const j = (await res.json()) as any;
  const text: string = j.choices?.[0]?.message?.content ?? "";
  return { text, model: j.model_id ?? body.model_id, ms: Date.now() - t0 };
}

/** Pull the first JSON object out of a model reply (tolerates code fences and preambles). */
export function parseJson(text: string): unknown {
  const t = text.replace(/```(?:json)?/g, "").trim();
  try {
    return JSON.parse(t);
  } catch {
    const s = t.indexOf("{");
    const e = t.lastIndexOf("}");
    if (s >= 0 && e > s) return JSON.parse(t.slice(s, e + 1));
    throw new Error("No JSON object in model reply");
  }
}

export async function listGraniteModels(): Promise<{ id: string; functions: string[] }[]> {
  const res = await fetch(`${config.watsonx.url}/ml/v1/foundation_model_specs?version=${config.watsonx.version}&limit=200`, {
    headers: { Authorization: `Bearer ${await iamToken()}` },
  });
  if (!res.ok) throw new Error(`model specs ${res.status}: ${await res.text()}`);
  const j = (await res.json()) as any;
  return (j.resources ?? [])
    .filter((m: any) => /granite/i.test(m.model_id))
    .map((m: any) => ({ id: m.model_id, functions: (m.functions ?? []).map((f: any) => f.id) }));
}
