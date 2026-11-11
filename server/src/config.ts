import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// In the repo, the root is one level above server/. When hosted with server/ as the
// root directory (e.g. Railway), there is no repo root, so everything lives in server/.
const IN_REPO = fs.existsSync(path.join(SERVER, "..", "web", "package.json"));
const ROOT = IN_REPO ? path.resolve(SERVER, "..") : SERVER;
dotenv.config({ path: [path.join(ROOT, ".env"), path.join(SERVER, ".env")], quiet: true } as any);
const env = (k: string, d = "") => (process.env[k] ?? d).trim();

export const config = {
  root: ROOT,
  dataDir: path.resolve(ROOT, env("DATA_DIR", "data")),
  // repo: <root>/samples (committed); hosted: server/samples/out, built by `npm run build`
  samplesDir: path.resolve(env("SAMPLES_DIR") || (IN_REPO ? path.join(ROOT, "samples") : path.join(SERVER, "samples", "out"))),
  port: Number(env("PORT", "4000")),

  watsonx: {
    apiKey: env("WATSONX_API_KEY"),
    url: env("WATSONX_URL", "https://us-south.ml.cloud.ibm.com").replace(/\/$/, ""),
    projectId: env("WATSONX_PROJECT_ID"),
    spaceId: env("WATSONX_SPACE_ID"),
    version: env("WATSONX_VERSION", "2024-10-08"),
    model: env("WATSONX_MODEL", "ibm/granite-4-h-small"),
    visionModel: env("WATSONX_VISION_MODEL", "ibm/granite-vision-3-3-2b"),
    iamUrl: env("IBM_IAM_URL", "https://iam.cloud.ibm.com/identity/token"),
  },

  docling: {
    url: env("DOCLING_SERVICE_URL").replace(/\/$/, ""),
    apiKey: env("DOCLING_SERVICE_API_KEY"),
    timeoutMs: Number(env("DOCLING_TIMEOUT_MS", "90000")),
  },

  /** Confidence weights and thresholds. Tune against the answer keys, then freeze. */
  confidence: {
    wA: 0.4, wR: 0.3, wQ: 0.2, wE: 0.1,
    accept: 0.85,
    red: 0.6,
  },

  reviewer: env("REVIEWER_NAME", "Aniz B N"),
};

/**
 * Set when watsonx.ai refuses (token quota used up, auth, rate limit that outlasts the retries,
 * network down). Until it expires the engine runs on Docling + the deterministic reader, and says so.
 */
export const watsonxOutage = { until: 0, reason: "" };
export const watsonxConfigured = () => Boolean(config.watsonx.apiKey && (config.watsonx.projectId || config.watsonx.spaceId));
export const watsonxEnabled = () => watsonxConfigured() && Date.now() >= watsonxOutage.until;
export function markWatsonxOutage(reason: string, ms: number) {
  watsonxOutage.until = Math.max(watsonxOutage.until, Date.now() + ms);
  watsonxOutage.reason = reason;
  console.warn(`watsonx.ai paused for ${Math.round(ms / 60000)} min: ${reason}`);
}
export const doclingEnabled = () => Boolean(config.docling.url && config.docling.apiKey);
