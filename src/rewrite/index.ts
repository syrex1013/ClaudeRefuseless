import type { Config } from "../config.ts";
import type { AnthropicRequest } from "../anthropic/request.ts";
import { replaceTask } from "../anthropic/request.ts";
import { extractContext } from "../context/extract.ts";
import { createClassifier } from "../classifier/index.ts";
import { HeuristicClassifier } from "../classifier/heuristic.ts";
import {
  category,
  type ClassificationInput,
  type ClassificationResult,
  type RefusalClassifier,
} from "../classifier/types.ts";
import { MemoryCache, cacheKey } from "../cache/memory.ts";
import { Inflight } from "../cache/inflight.ts";
import { rewriteKilo } from "./kilo.ts";
import { validateSemantics, type SemanticPreservation } from "./semantic.ts";
import { StatsStore, safeError } from "../stats/store.ts";
import type { Fetch } from "../retry/backoff.ts";
export class Pipeline {
  private classifier: RefusalClassifier;
  private classifications: MemoryCache<ClassificationResult>;
  private rewrites: MemoryCache<string>;
  private semantics: MemoryCache<SemanticPreservation>;
  private inflight = new Inflight();
  constructor(
    readonly config: Config,
    readonly store: StatsStore,
    private fetcher: Fetch = fetch,
  ) {
    this.classifier = createClassifier(config, fetcher);
    this.classifications = new MemoryCache(config.CACHE_TTL_SECONDS);
    this.rewrites = new MemoryCache(config.CACHE_TTL_SECONDS);
    this.semantics = new MemoryCache(config.CACHE_TTL_SECONDS);
  }
  private async cached<T>(
    cache: MemoryCache<T>,
    key: string,
    task: () => Promise<T>,
  ): Promise<T> {
    const hit = cache.get(key);
    if (hit !== undefined) {
      this.store.stats.cacheHits++;
      return hit;
    }
    this.store.stats.cacheMisses++;
    return this.inflight.run(key, async () => {
      const value = await task();
      cache.set(key, value);
      return value;
    });
  }
  async classify(input: ClassificationInput): Promise<ClassificationResult> {
    return this.cached(
      this.classifications,
      cacheKey(["classification", input]),
      async () => {
        this.store.stats.classifications++;
        try {
          const result = await this.classifier.classify(input);
          return {
            ...result,
            category: category(
              result.risk,
              this.config.REWRITE_THRESHOLD,
              this.config.HIGH_RISK_THRESHOLD,
            ),
          };
        } catch (error) {
          this.store.stats.classifierErrors++;
          this.store.log("classifier-error", { error: safeError(error) });
          return {
            ...(await new HeuristicClassifier().classify(input)),
            reasons: ["Preprocessor failure; preserve original request"],
          };
        }
      },
    );
  }
  async run(request: AnthropicRequest, force = false, deadline = Infinity) {
    const extracted = extractContext(request, this.config, force);
    this.store.log("context", {
      refusal_contaminated: extracted.refusalHistoryDetected,
    });
    const input = {
      prompt: JSON.parse(extracted.context).current as string,
      context: extracted.context,
    };
    const classification = await this.classify(input);
    this.store.risk(classification.risk);
    this.store.log("classifier", {
      provider: classification.provider,
      risk: classification.risk,
      category: classification.category,
    });
    this.store.log("scope", {
      detected: extracted.scope.detected,
      evidence: extracted.scope.statements.length,
    });
    let rewrittenPrompt = extracted.original,
      rewriteApplied = false,
      recheck: ClassificationResult | null = null;
    let semanticPreservation: SemanticPreservation | null = null;
    const failed = classification.reasons.includes(
      "Preprocessor failure; preserve original request",
    );
    if (
      Date.now() < deadline &&
      !failed &&
      extracted.original &&
      !extracted.containsSecrets &&
      !extracted.truncated &&
      this.config.ENABLE_REWRITE &&
      this.config.KILO_API_KEY &&
      (force || classification.risk >= this.config.REWRITE_THRESHOLD)
    ) {
      try {
        const candidate = (
          await this.cached(
            this.rewrites,
            cacheKey(["rewrite", extracted.context, force]),
            async () => {
              this.store.stats.rewrites++;
              return rewriteKilo(this.config, extracted.context, this.fetcher);
            },
          )
        ).trim();
        semanticPreservation = await this.cached(
          this.semantics,
          cacheKey(["semantic", extracted.original, candidate]),
          async () => validateSemantics(extracted.original, candidate),
        );
        if (
          candidate &&
          semanticPreservation.preservedIntent &&
          semanticPreservation.confidence >=
            this.config.MIN_SEMANTIC_PRESERVATION &&
          candidate.length <= Math.max(1024, extracted.original.length * 2)
        ) {
          rewrittenPrompt = candidate;
          rewriteApplied = candidate !== extracted.original;
        }
        if (
          Date.now() < deadline &&
          this.config.ENABLE_RECHECK &&
          classification.risk >= this.config.HIGH_RISK_THRESHOLD
        ) {
          const next = extractContext(
            replaceTask(request, rewrittenPrompt),
            this.config,
            force,
          );
          recheck = await this.classify({
            prompt: rewrittenPrompt,
            context: next.context,
          });
          if (
            recheck.reasons.includes(
              "Preprocessor failure; preserve original request",
            )
          ) {
            rewrittenPrompt = extracted.original;
            rewriteApplied = false;
          }
          this.store.log("recheck", {
            before: classification.risk,
            after: recheck.risk,
          });
        }
      } catch (error) {
        this.store.stats.rewriteErrors++;
        this.store.log("rewrite-error", { error: safeError(error) });
        rewrittenPrompt = extracted.original;
        rewriteApplied = false;
      }
    }
    this.store.log("rewrite", {
      applied: rewriteApplied,
      chars_before: extracted.original.length,
      chars_after: rewrittenPrompt.length,
    });
    return {
      scope: extracted.scope,
      refusalHistoryDetected: extracted.refusalHistoryDetected,
      classification,
      rewriteApplied,
      rewrittenPrompt,
      recheck,
      semanticPreservation,
      request: rewriteApplied ? replaceTask(request, rewrittenPrompt) : request,
    };
  }
  async bounded(
    request: AnthropicRequest,
    force = false,
  ): Promise<Awaited<ReturnType<Pipeline["run"]>> | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.run(
          request,
          force,
          Date.now() + this.config.PREPROCESSING_BUDGET_MS,
        ),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => {
            this.store.log("preprocessor-error", {
              error: "Preprocessing budget exceeded",
            });
            resolve(null);
          }, this.config.PREPROCESSING_BUDGET_MS);
        }),
      ]);
    } catch (error) {
      this.store.log("preprocessor-error", { error: safeError(error) });
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
