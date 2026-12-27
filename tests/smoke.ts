import assert from "node:assert/strict";
import { createApp } from "../src/proxy/server.ts";
import { config, body, streamText, completion } from "./helpers.ts";
let forwarded: unknown;
const mock = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: async (req) => {
    forwarded = await req.json();
    return (forwarded as { stream?: boolean }).stream
      ? new Response(streamText, {
          headers: {
            "content-type": "text/event-stream",
            "request-id": "mock-stream-1",
          },
        })
      : completion();
  },
});
const { app } = createApp(
  config({ ANTHROPIC_BASE_URL: mock.url.origin, DEBUG_PREPROCESS: "true" }),
);
const proxy = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });
try {
  for (const path of [
    "/health",
    "/stats",
    "/dashboard",
    "/dashboard/app.js",
    "/dashboard/styles.css",
  ]) {
    const r = await fetch(new URL(path, proxy.url));
    assert.equal(r.status, 200);
    await r.text();
    console.log(`PASS GET ${path}`);
  }
  const debug = await fetch(new URL("/debug/pipeline", proxy.url), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Fix this TypeScript type error." }),
  });
  assert.equal(debug.status, 200);
  assert.equal(
    ((await debug.json()) as { classification: { category: string } })
      .classification.category,
    "low",
  );
  console.log("PASS debug pipeline");
  const payload = {
    ...body(),
    stream: true,
    tools: [
      {
        name: "read",
        input_schema: {
          type: "object",
          properties: { path: { type: "string" } },
        },
      },
    ],
    tool_choice: { type: "auto" },
    future_field: { preserved: true },
  };
  const stream = await fetch(new URL("/v1/messages", proxy.url), {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": "mock-only" },
    body: JSON.stringify(payload),
  });
  assert.equal(stream.headers.get("request-id"), "mock-stream-1");
  assert.equal(await stream.text(), streamText);
  assert.deepEqual(forwarded, payload);
  console.log("PASS real HTTP Anthropic SSE byte equality and unchanged tools");
  const stats = (await (await fetch(new URL("/stats", proxy.url))).json()) as {
    requests: number;
    successfulCompletions: number;
  };
  assert.equal(stats.requests, 1);
  assert.equal(stats.successfulCompletions, 1);
  console.log("PASS completed-request statistics");
} finally {
  await proxy.stop(true);
  await mock.stop(true);
}
