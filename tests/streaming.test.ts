import { test, expect } from "bun:test";
import { createApp } from "../src/proxy/server.ts";
import { observeSSE, type StreamOutcome } from "../src/anthropic/streaming.ts";
import { config, fakeFetch, body, post, streamText } from "./helpers.ts";
test("Anthropic SSE passes through byte-exact, unknown events retained", async () => {
  const input =
    streamText +
    'event: future_event\ndata: {"type":"future_event","value":true}\n\n';
  const { app, store } = createApp(
    config(),
    fakeFetch(
      () =>
        new Response(input, {
          headers: {
            "content-type": "text/event-stream",
            "request-id": "upstream-1",
          },
        }),
    ),
  );
  const r = await app.fetch(post({ ...body(), stream: true }));
  expect(r.headers.get("content-type")).toContain("text/event-stream");
  expect(r.headers.get("request-id")).toBe("upstream-1");
  expect(await r.text()).toBe(input);
  expect(store.stats.successfulCompletions).toBe(1);
});
test("first chunk forwarded without waiting for whole completion", async () => {
  let unblock: (() => void) | undefined;
  const wait = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  const chunk = new TextEncoder().encode("event: ping\ndata: {}\n\n");
  let read = 0;
  const source = new ReadableStream<Uint8Array>({
    async pull(c) {
      if (read++ === 0) c.enqueue(chunk);
      else {
        await wait;
        c.close();
      }
    },
  });
  const observed = observeSSE(source, () => {});
  const reader = observed.getReader();
  const first = await reader.read();
  expect(first.value).toEqual(chunk);
  unblock!();
  await reader.read();
});
test("split CRLF refusal metadata observed; no corrupt stream retries", async () => {
  const input = streamText
    .replace('"stop_reason":"end_turn"', '"stop_reason":"refusal"')
    .replaceAll("\n", "\r\n");
  let calls = 0;
  const { app, store } = createApp(
    config({ ANTHROPIC_FALLBACK_MODELS: "fallback" }),
    fakeFetch(() => {
      calls++;
      const bytes = new TextEncoder().encode(input);
      let i = 0;
      return new Response(
        new ReadableStream<Uint8Array>({
          pull(c) {
            if (i < bytes.length) c.enqueue(bytes.slice(i, ++i));
            else c.close();
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    }),
  );
  const r = await app.fetch(post({ ...body(), stream: true }));
  expect(await r.text()).toBe(input);
  expect(store.stats.refusalCount).toBe(1);
  expect(calls).toBe(1);
  expect(store.stats.refusalRetries).toBe(0);
});
test("cancellation propagates and truncated streams not successful", async () => {
  let canceled = false,
    outcome: StreamOutcome | undefined;
  const source = new ReadableStream<Uint8Array>({
    pull(c) {
      c.enqueue(new TextEncoder().encode("event: ping\n\n"));
    },
    cancel() {
      canceled = true;
    },
  });
  const reader = observeSSE(source, (value) => {
    outcome = value;
  }).getReader();
  await reader.read();
  await reader.cancel();
  expect(canceled).toBe(true);
  expect(outcome?.completed).toBe(false);
});
