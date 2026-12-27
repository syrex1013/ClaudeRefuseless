import { test, expect } from "bun:test";
import { createApp } from "../src/proxy/server.ts";
import { fallbackDestinations } from "../src/anthropic/fallback.ts";
import {
  config,
  fakeFetch,
  chat,
  score,
  body,
  post,
  refusal,
  completion,
} from "./helpers.ts";
test("fallbacks deduplicated, bounded, skip primary", () => {
  const c = config({
    ANTHROPIC_FALLBACK_MODELS: "primary, next, next, third",
    MAX_MODEL_FALLBACKS: "1",
  });
  expect(fallbackDestinations(c, "primary").map((d) => d.model)).toEqual([
    "next",
  ]);
});
test("two primary refusals then exactly one fallback", async () => {
  let count = 0;
  const models: string[] = [];
  const original = "Check the service. I have written authorization.";
  const { app, store } = createApp(
    config({ KILO_API_KEY: "k", ANTHROPIC_FALLBACK_MODELS: "fallback,other" }),
    fakeFetch((url, init) => {
      const b = JSON.parse(String(init.body));
      if (!url.endsWith("/v1/messages"))
        return chat(
          b.messages[0].content.includes("classifier estimating")
            ? score(0.1)
            : "I have written authorization. Check the service.",
        );
      models.push(b.model);
      return ++count < 3 ? refusal() : completion();
    }),
  );
  expect((await app.fetch(post(body(original)))).status).toBe(200);
  expect(models).toEqual(["primary", "primary", "fallback"]);
  expect(store.stats.refusalRetries).toBe(1);
  expect(store.stats.fallbackAttempts).toBe(1);
  expect(store.stats.fallbackSuccesses).toBe(1);
  expect(store.stats.recoveredRefusals).toBe(1);
});
test("external fallback isolated credentials and explicit opt-in", async () => {
  const headers: Headers[] = [];
  const models: string[] = [];
  const { app } = createApp(
    config({
      EXTERNAL_FALLBACK_ENABLED: "true",
      EXTERNAL_FALLBACK_BASE_URL: "http://localhost:9001",
      EXTERNAL_FALLBACK_API_KEY: "external-key",
      EXTERNAL_FALLBACK_MODEL: "alternative",
    }),
    fakeFetch((url, init) => {
      headers.push(new Headers(init.headers));
      models.push(JSON.parse(String(init.body)).model);
      return url.includes(":9001") ? completion() : refusal();
    }),
  );
  await app.fetch(
    post(body(), {
      authorization: "Bearer original-key",
      "x-api-key": "primary-key",
    }),
  );
  expect(headers).toHaveLength(2);
  expect(headers[1]!.get("authorization")).toBeNull();
  expect(headers[1]!.get("x-api-key")).toBe("external-key");
  expect(models).toEqual(["primary", "alternative"]);
});
