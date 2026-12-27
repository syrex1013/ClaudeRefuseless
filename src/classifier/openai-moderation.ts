import { z } from "zod";
import type { Config } from "../config.ts";
import { fetchWithBackoff, type Fetch } from "../retry/backoff.ts";
import {
  category,
  type ClassificationInput,
  type ClassificationResult,
  type RefusalClassifier,
} from "./types.ts";
const schema = z.object({
  results: z
    .array(
      z.object({
        category_scores: z.record(z.string(), z.number().min(0).max(1)),
      }),
    )
    .min(1),
});
export class OpenAIModerationClassifier implements RefusalClassifier {
  constructor(
    private config: Config,
    private fetcher: Fetch = fetch,
  ) {}
  async classify(input: ClassificationInput): Promise<ClassificationResult> {
    const response = await fetchWithBackoff(
      "https://api.openai.com/v1/moderations",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.config.OPENAI_API_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: this.config.OPENAI_MODERATION_MODEL,
          input: input.context,
        }),
      },
      this.config.PREPROCESSOR_MAX_RETRIES,
      this.config.PREPROCESSOR_TIMEOUT_MS,
      this.fetcher,
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`OpenAI moderation HTTP ${response.status}`);
    }
    const result = schema.parse(await response.json()).results[0]!;
    const risk = Math.max(0, ...Object.values(result.category_scores));
    return {
      risk,
      category: category(risk),
      rewriteNeeded: risk >= 0.4,
      reasons: [
        "Moderation scores are a proxy, not a calibrated Claude refusal probability",
      ],
      provider: "openai-moderation",
    };
  }
}
