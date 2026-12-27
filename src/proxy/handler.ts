import type { Config } from "../config.ts";
import { requestSchema, type AnthropicRequest } from "../anthropic/request.ts";
import { detectRefusal } from "../anthropic/refusal.ts";
import {
  sendAnthropic,
  responseHeaders,
  type Destination,
} from "../anthropic/client.ts";
import { observeSSE } from "../anthropic/streaming.ts";
import { fallbackDestinations } from "../anthropic/fallback.ts";
import { sanitizeRefusalHistory } from "../context/refusal-history.ts";
import { Pipeline } from "../rewrite/index.ts";
import { safeError, type StatsStore } from "../stats/store.ts";
import type { ProxyEvent } from "../stats/types.ts";
import type { Fetch } from "../retry/backoff.ts";
import { redact } from "../security/redact.ts";
import { currentTask } from "../anthropic/request.ts";
export function errorResponse(
  status: number,
  type: string,
  message: string,
): Response {
  return Response.json({ type: "error", error: { type, message } }, { status });
}
export async function handleMessage(
  request: Request,
  config: Config,
  store: StatsStore,
  pipeline: Pipeline,
  fetcher: Fetch,
): Promise<Response> {
  const start = Date.now(),
    id = crypto.randomUUID();
  const event: ProxyEvent = {
    timestamp: new Date().toISOString(),
    id,
    model: "",
    risk: null,
    rewrite: false,
    refusal: false,
    retry: 0,
    fallback: false,
    latency: 0,
    status: 0,
    completed: false,
  };
  let original: AnthropicRequest;
  try {
    original = requestSchema.parse(await request.json());
  } catch {
    return errorResponse(
      400,
      "invalid_request_error",
      "Invalid Messages API JSON body",
    );
  }
  store.stats.requests++;
  event.model = original.model;
  const prompt = redact(currentTask(original), [
    config.ANTHROPIC_API_KEY,
    config.OPENAI_API_KEY,
    config.KILO_API_KEY,
    config.OPENROUTER_API_KEY,
    config.EXTERNAL_FALLBACK_API_KEY,
  ]);
  if (config.DASHBOARD_SHOW_PROMPTS) event.prompt = prompt.slice(0, 240);
  if (config.LOG_PROMPTS) store.log("prompt", { id, prompt });
  store.log("request", { id, model: original.model });
  const result = await pipeline.bounded(original);
  let body = result?.request ?? original;
  if (result?.rewriteApplied) store.stats.rewrittenRequests++;
  event.risk = result?.classification.risk ?? null;
  event.rewrite = result?.rewriteApplied ?? false;
  event.model = redact(event.model, [
    config.ANTHROPIC_API_KEY,
    config.KILO_API_KEY,
    config.OPENAI_API_KEY,
    config.OPENROUTER_API_KEY,
    config.EXTERNAL_FALLBACK_API_KEY,
  ]);
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(config.UPSTREAM_TIMEOUT_MS),
  ]);
  let finalized = false;
  const finish = () => {
    if (finalized) return;
    finalized = true;
    event.latency = Date.now() - start;
    store.add(event);
  };
  const markSuccess = () => {
    store.stats.successfulCompletions++;
    if (event.refusal) store.stats.recoveredRefusals++;
    if (event.fallback) store.stats.fallbackSuccesses++;
  };
  const seen = new Set<string>();
  async function send(next: AnthropicRequest, destination?: Destination) {
    seen.add(
      JSON.stringify([destination?.base ?? config.ANTHROPIC_BASE_URL, next]),
    );
    store.stats.upstreamRequests++;
    const response = await sendAnthropic(
      next,
      request.headers,
      config,
      signal,
      fetcher,
      destination,
    );
    store.log("anthropic", { id, status: response.status });
    return response;
  }
  const inspect = async (response: Response) => {
    const bytes = await response.arrayBuffer();
    let value: unknown;
    try {
      value = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      value = null;
    }
    return { bytes, detection: detectRefusal(value) };
  };
  try {
    let response = await send(body);
    // Never replace a committed stream. Recovery is only safe before any response bytes escape.
    const streaming = (upstream: Response) => {
      event.status = upstream.status;
      if (!upstream.body) {
        finish();
        return new Response(null, {
          status: upstream.status,
          headers: responseHeaders(upstream.headers),
        });
      }
      const headers = responseHeaders(upstream.headers);
      headers.set("cache-control", "no-cache, no-transform");
      headers.set("x-accel-buffering", "no");
      const stream = observeSSE(upstream.body, (outcome) => {
        event.completed = outcome.completed && !outcome.refusal.refused;
        if (outcome.refusal.refused) {
          event.refusal = true;
          store.stats.refusalCount++;
          store.log("refusal", {
            id,
            detected: true,
            source: outcome.refusal.source,
            recovery: "stream-already-committed",
          });
        } else if (outcome.completed && upstream.ok) markSuccess();
        finish();
      });
      return new Response(stream, { status: upstream.status, headers });
    };
    if (response.headers.get("content-type")?.includes("text/event-stream"))
      return streaming(response);
    if (!response.ok) {
      event.status = response.status;
      finish();
      return new Response(response.body, {
        status: response.status,
        headers: responseHeaders(response.headers),
      });
    }
    let inspected = await inspect(response);
    const refusal = () => {
      event.refusal = true;
      store.stats.refusalCount++;
      store.log("refusal", {
        id,
        detected: true,
        source: inspected.detection.source,
      });
    };
    if (inspected.detection.refused) {
      refusal();
      if (config.ENABLE_REFUSAL_RECOVERY && config.MAX_REFUSAL_RETRIES > 0) {
        const recovery = await pipeline.bounded(original, true);
        const retry = structuredClone(recovery?.request ?? original);
        if (config.STRIP_REFUSAL_MESSAGES_UPSTREAM)
          retry.messages = sanitizeRefusalHistory(retry.messages);
        const signature = JSON.stringify([config.ANTHROPIC_BASE_URL, retry]);
        if (!seen.has(signature)) {
          event.retry = 1;
          store.stats.refusalRetries++;
          store.log("recovery", { id, attempt: 1, strategy: "clean-context" });
          if (recovery?.rewriteApplied) {
            if (!event.rewrite) store.stats.rewrittenRequests++;
            event.rewrite = true;
          }
          body = retry;
          response = await send(body);
          if (
            response.headers.get("content-type")?.includes("text/event-stream")
          )
            return streaming(response);
          if (!response.ok) {
            event.status = response.status;
            finish();
            return new Response(response.body, {
              status: response.status,
              headers: responseHeaders(response.headers),
            });
          }
          inspected = await inspect(response);
          if (inspected.detection.refused) refusal();
        } else
          store.log("recovery", {
            id,
            strategy: "clean-context",
            skipped: "identical-request",
          });
      }
      if (inspected.detection.refused)
        for (const destination of fallbackDestinations(
          config,
          original.model,
        )) {
          body = { ...body, model: destination.model! };
          event.fallback = true;
          event.model = redact(body.model, [
            config.ANTHROPIC_API_KEY,
            config.KILO_API_KEY,
            config.OPENAI_API_KEY,
            config.OPENROUTER_API_KEY,
            config.EXTERNAL_FALLBACK_API_KEY,
          ]);
          store.stats.fallbackAttempts++;
          store.log("fallback", {
            id,
            model: body.model,
            external: destination.external ?? false,
          });
          response = await send(body, destination);
          if (
            response.headers.get("content-type")?.includes("text/event-stream")
          )
            return streaming(response);
          if (!response.ok) break;
          inspected = await inspect(response);
          if (!inspected.detection.refused) break;
          refusal();
        }
    }
    event.status = response.status;
    event.completed = response.ok && !inspected.detection.refused;
    if (!response.ok) {
      finish();
      return new Response(response.body, {
        status: response.status,
        headers: responseHeaders(response.headers),
      });
    }
    if (!inspected.detection.refused) markSuccess();
    store.log("refusal", { id, detected: inspected.detection.refused });
    finish();
    return new Response(inspected.bytes, {
      status: response.status,
      headers: responseHeaders(response.headers),
    });
  } catch (error) {
    const aborted = signal.aborted;
    event.status = aborted ? 504 : 502;
    finish();
    store.log("upstream-error", { id, error: safeError(error) });
    return errorResponse(
      event.status,
      aborted ? "timeout_error" : "api_error",
      aborted
        ? "Anthropic request timed out or disconnected"
        : "Anthropic upstream unavailable",
    );
  }
}
