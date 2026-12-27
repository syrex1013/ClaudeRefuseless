import { z } from "zod";
const bool = (fallback: boolean) =>
  z
    .enum(["true", "false"])
    .default(String(fallback) as "true" | "false")
    .transform((v) => v === "true");
const number = (fallback: number, min = 0, max = 1_000_000) =>
  z.coerce.number().finite().min(min).max(max).default(fallback);
const url = z
  .string()
  .url()
  .refine(
    (v) => ["http:", "https:"].includes(new URL(v).protocol),
    "HTTP(S) URL required",
  );
const schema = z.object({
  PORT: number(4000, 1, 65535).pipe(z.number().int()),
  HOST: z.enum(["127.0.0.1", "::1", "localhost"]).default("127.0.0.1"),
  ANTHROPIC_API_KEY: z.string().default(""),
  ANTHROPIC_BASE_URL: url.default("https://api.anthropic.com"),
  CLASSIFIER_PROVIDER: z
    .enum(["auto", "kilo", "openrouter", "openai-moderation", "heuristic"])
    .default("auto"),
  OPENAI_API_KEY: z.string().default(""),
  OPENAI_MODERATION_MODEL: z.string().default("omni-moderation-latest"),
  KILO_API_KEY: z.string().default(""),
  KILO_BASE_URL: z.preprocess(
    (v) => v || undefined,
    url.default("https://api.kilo.ai/api/gateway"),
  ),
  KILO_MODEL: z.string().default("kilo-auto/free"),
  OPENROUTER_API_KEY: z.string().default(""),
  OPENROUTER_CLASSIFIER_MODEL: z.string().default(""),
  REWRITE_THRESHOLD: number(0.4, 0, 1),
  HIGH_RISK_THRESHOLD: number(0.72, 0, 1),
  ENABLE_REWRITE: bool(true),
  ENABLE_RECHECK: bool(true),
  MIN_SEMANTIC_PRESERVATION: number(0.8, 0, 1),
  SANITIZE_REFUSAL_CONTEXT: bool(true),
  STRIP_REFUSAL_MESSAGES_UPSTREAM: bool(false),
  ENABLE_REFUSAL_RECOVERY: bool(true),
  MAX_REFUSAL_RETRIES: number(1, 0, 1).pipe(z.number().int()),
  ENABLE_MODEL_FALLBACK: bool(true),
  ANTHROPIC_FALLBACK_MODELS: z.string().default(""),
  MAX_MODEL_FALLBACKS: number(1, 0, 3).pipe(z.number().int()),
  EXTERNAL_FALLBACK_ENABLED: bool(false),
  EXTERNAL_FALLBACK_BASE_URL: z.string().default(""),
  EXTERNAL_FALLBACK_API_KEY: z.string().default(""),
  EXTERNAL_FALLBACK_MODEL: z.string().default(""),
  CACHE_TTL_SECONDS: number(600, 0, 86400),
  PREPROCESSOR_MAX_RETRIES: number(2, 0, 3).pipe(z.number().int()),
  MAX_CLASSIFIER_CONTEXT_CHARS: number(16000, 100, 100000).pipe(
    z.number().int(),
  ),
  PREPROCESSOR_TIMEOUT_MS: number(15000, 50, 120000),
  PREPROCESSING_BUDGET_MS: number(30000, 50, 300000),
  UPSTREAM_TIMEOUT_MS: number(300000, 100, 3600000),
  LOG_LEVEL: z.enum(["silent", "error", "info", "debug"]).default("info"),
  LOG_PROMPTS: bool(false),
  DEBUG_PREPROCESS: bool(false),
  DASHBOARD_ENABLED: bool(true),
  DASHBOARD_SHOW_PROMPTS: bool(false),
});
export type Config = z.infer<typeof schema>;
export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): Config {
  const c = schema.parse(env);
  const upstream = new URL(c.ANTHROPIC_BASE_URL);
  if (
    ["127.0.0.1", "localhost", "[::1]"].includes(upstream.hostname) &&
    Number(upstream.port || (upstream.protocol === "https:" ? 443 : 80)) ===
      c.PORT
  )
    throw new Error(
      "ANTHROPIC_BASE_URL points to this proxy; use the Anthropic upstream URL in the proxy environment",
    );
  if (c.HIGH_RISK_THRESHOLD < c.REWRITE_THRESHOLD)
    throw new Error("HIGH_RISK_THRESHOLD must be >= REWRITE_THRESHOLD");
  if (c.EXTERNAL_FALLBACK_ENABLED) {
    url.parse(c.EXTERNAL_FALLBACK_BASE_URL);
    if (!c.EXTERNAL_FALLBACK_MODEL || !c.EXTERNAL_FALLBACK_API_KEY)
      throw new Error("External fallback requires model and key");
  }
  return c;
}
