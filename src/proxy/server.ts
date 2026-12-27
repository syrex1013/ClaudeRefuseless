import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Config } from "../config.ts";
import { StatsStore, safeError } from "../stats/store.ts";
import { Pipeline } from "../rewrite/index.ts";
import { classifierName } from "../classifier/index.ts";
import { upstreamHeaders, responseHeaders } from "../anthropic/client.ts";
import { handleMessage, errorResponse } from "./handler.ts";
import type { Fetch } from "../retry/backoff.ts";
const local = (host: string) =>
  ["127.0.0.1", "localhost", "[::1]", "::1"].includes(host);
const debugSchema = z.object({ prompt: z.string().min(1).max(100000) });
export function createApp(
  config: Config,
  fetcher: Fetch = fetch,
) {
  const app = new Hono(),
    store = new StatsStore(config),
    pipeline = new Pipeline(config, store, fetcher);
  app.use("*", async (c, next) => {
    const url = new URL(c.req.url),
      origin = c.req.header("origin"),
      host = c.req.header("host");
    if (
      !local(url.hostname) ||
      (host && !local(new URL(`http://${host}`).hostname))
    )
      return c.json({ error: "Loopback access required" }, 403);
    // Prevent browser cross-site writes and DNS rebinding against local credentials.
    if (origin && origin !== url.origin)
      return c.json({ error: "Cross-origin access denied" }, 403);
    c.header("x-content-type-options", "nosniff");
    c.header("referrer-policy", "no-referrer");
    c.header("cache-control", "no-store");
    await next();
  });
  app.use(
    "*",
    bodyLimit({
      maxSize: 32 * 1024 * 1024,
      onError: () =>
        errorResponse(
          413,
          "invalid_request_error",
          "Request exceeds 32 MiB limit",
        ),
    }),
  );
  app.get("/health", (c) =>
    c.json({
      status: "ok",
      service: "claude-clarity-proxy",
      anthropic: config.ANTHROPIC_API_KEY ? "configured" : "client-credentials",
      classifier: classifierName(config),
      rewriter:
        config.ENABLE_REWRITE && config.KILO_API_KEY ? "kilo" : "disabled",
      uptime: Math.floor((Date.now() - store.started) / 1000),
    }),
  );
  app.get("/stats", (c) => c.json(store.snapshot()));
  // Claude Code may count tokens before sending a completion; preserve this API verbatim.
  app.post("/v1/messages/count_tokens", async (c) => {
    try {
      const response = await fetcher(
        `${config.ANTHROPIC_BASE_URL.replace(/\/$/, "")}/v1/messages/count_tokens`,
        {
          method: "POST",
          headers: upstreamHeaders(c.req.raw.headers, config),
          body: await c.req.text(),
          signal: AbortSignal.any([
            c.req.raw.signal,
            AbortSignal.timeout(config.UPSTREAM_TIMEOUT_MS),
          ]),
          redirect: "manual",
        },
      );
      return new Response(response.body, {
        status: response.status,
        headers: responseHeaders(response.headers),
      });
    } catch (error) {
      store.log("upstream-error", { error: safeError(error) });
      return errorResponse(
        502,
        "api_error",
        "Anthropic token counting unavailable",
      );
    }
  });
  app.post("/v1/messages", (c) =>
    handleMessage(c.req.raw, config, store, pipeline, fetcher),
  );
  if (config.DEBUG_PREPROCESS)
    app.post("/debug/:operation", async (c) => {
      const operation = c.req.param("operation");
      if (!["classify", "rewrite", "pipeline"].includes(operation))
        return c.notFound();
      let prompt: string;
      try {
        prompt = debugSchema.parse(await c.req.json()).prompt;
      } catch {
        return c.json({ error: "Expected JSON prompt string" }, 400);
      }
      const result = await pipeline.bounded(
        {
          model: "debug",
          max_tokens: 1,
          messages: [{ role: "user", content: prompt }],
        },
        operation === "rewrite",
      );
      if (!result)
        return c.json(
          {
            error: "Preprocessing unavailable; Messages API remains fail-open",
          },
          503,
        );
      const { request: _request, ...output } = result;
      return c.json(
        operation === "classify"
          ? result.classification
          : operation === "rewrite"
            ? {
                rewrittenPrompt: result.rewrittenPrompt,
                rewriteApplied: result.rewriteApplied,
                semanticPreservation: result.semanticPreservation,
              }
            : output,
      );
    });
  if (config.DASHBOARD_ENABLED) {
    app.get("/dashboard", async (c) => {
      c.header(
        "content-security-policy",
        "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
      return c.html(
        await Bun.file(
          new URL("../dashboard/index.html", import.meta.url),
        ).text(),
      );
    });
    app.get("/dashboard/styles.css", async (c) =>
      c.body(
        await Bun.file(
          new URL("../dashboard/styles.css", import.meta.url),
        ).text(),
        200,
        { "content-type": "text/css" },
      ),
    );
    let dashboardScript: string | undefined;
    app.get("/dashboard/app.js", async (c) => {
      dashboardScript ??= new Bun.Transpiler({
        loader: "ts",
        target: "browser",
      }).transformSync(
        await Bun.file(new URL("../dashboard/app.ts", import.meta.url)).text(),
      );
      return c.body(dashboardScript, 200, {
        "content-type": "text/javascript",
      });
    });
    app.get("/events", (c) => {
      if (store.listeners.size >= 50)
        return c.json({ error: "Dashboard connection limit" }, 429);
      const encoder = new TextEncoder();
      let timer: ReturnType<typeof setInterval> | undefined;
      let listener: ((event: unknown) => void) | undefined;
      const cleanup = () => {
        clearInterval(timer);
        if (listener) store.listeners.delete(listener);
      };
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const push = (text: string) => {
            if ((controller.desiredSize ?? 0) < -5) {
              cleanup();
              controller.close();
              return;
            }
            try {
              controller.enqueue(encoder.encode(text));
            } catch {
              cleanup();
            }
          };
          push(
            `event: snapshot\ndata: ${JSON.stringify(store.snapshot())}\n\n`,
          );
          listener = (event) =>
            push(
              `event: update\ndata: ${JSON.stringify({ event, stats: store.stats })}\n\n`,
            );
          store.listeners.add(listener);
          timer = setInterval(() => push(": heartbeat\n\n"), 15000);
        },
        cancel: cleanup,
      });
      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache, no-transform",
          "x-accel-buffering": "no",
        },
      });
    });
  }
  // Preserve ancillary account/model API calls made by Claude Code while only
  // Messages completions enter preprocessing. Destination stays configuration-bound.
  app.all("/api/*", passthrough);
  app.all("/v1/*", passthrough);
  async function passthrough(c: Context): Promise<Response> {
    const url = new URL(c.req.url);
    try {
      const response = await fetcher(`${config.ANTHROPIC_BASE_URL.replace(/\/$/, "")}${url.pathname}${url.search}`, {
        method: c.req.method,
        headers: upstreamHeaders(c.req.raw.headers, config),
        ...(!["GET", "HEAD"].includes(c.req.method) ? { body: await c.req.arrayBuffer() } : {}),
        signal: AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(config.UPSTREAM_TIMEOUT_MS)]),
        redirect: "manual",
      });
      return new Response(response.body, { status: response.status, headers: responseHeaders(response.headers) });
    } catch (error) {
      store.log("upstream-error", { error: safeError(error) });
      return errorResponse(502, "api_error", "Anthropic API unavailable");
    }
  }
  app.notFound((c) =>
    c.json(
      {
        type: "error",
        error: { type: "not_found_error", message: "Endpoint not found" },
      },
      404,
    ),
  );
  app.onError((error, c) => {
    store.log("server-error", { error: safeError(error) });
    return c.json(
      {
        type: "error",
        error: { type: "api_error", message: "Local proxy error" },
      },
      500,
    );
  });
  return { app, store, pipeline };
}
