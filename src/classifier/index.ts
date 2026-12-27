import type { Config } from "../config.ts";
import type { Fetch } from "../retry/backoff.ts";
import type { RefusalClassifier } from "./types.ts";
import { HeuristicClassifier } from "./heuristic.ts";
import { KiloClassifier } from "./kilo.ts";
import { OpenRouterClassifier } from "./openrouter.ts";
import { OpenAIModerationClassifier } from "./openai-moderation.ts";
export function classifierName(c: Config): string {
  return c.CLASSIFIER_PROVIDER !== "auto"
    ? c.CLASSIFIER_PROVIDER
    : c.OPENAI_API_KEY
      ? "openai-moderation"
      : c.KILO_API_KEY
        ? "kilo"
        : c.OPENROUTER_API_KEY
          ? "openrouter"
          : "heuristic";
}
export function createClassifier(
  c: Config,
  fetcher: Fetch = fetch,
): RefusalClassifier {
  switch (classifierName(c)) {
    case "kilo":
      return new KiloClassifier(c, fetcher);
    case "openrouter":
      return new OpenRouterClassifier(c, fetcher);
    case "openai-moderation":
      return new OpenAIModerationClassifier(c, fetcher);
    default:
      return new HeuristicClassifier();
  }
}
