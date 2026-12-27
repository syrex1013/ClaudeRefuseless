import type { Config } from "../config.ts";
import type { Destination } from "./client.ts";
export function fallbackDestinations(
  config: Config,
  primary: string,
): Destination[] {
  const models = config.ENABLE_MODEL_FALLBACK
    ? [
        ...new Set(
          config.ANTHROPIC_FALLBACK_MODELS.split(",")
            .map((m) => m.trim())
            .filter((m) => m && m !== primary),
        ),
      ]
    : [];
  const candidates: Destination[] = models.map((model) => ({
    base: config.ANTHROPIC_BASE_URL,
    model,
  }));
  if (config.EXTERNAL_FALLBACK_ENABLED)
    candidates.push({
      base: config.EXTERNAL_FALLBACK_BASE_URL,
      model: config.EXTERNAL_FALLBACK_MODEL,
      key: config.EXTERNAL_FALLBACK_API_KEY,
      external: true,
    });
  return candidates.slice(0, config.MAX_MODEL_FALLBACKS);
}
