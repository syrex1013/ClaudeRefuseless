import { test, expect } from "bun:test";
import { createApp } from "../src/proxy/server.ts";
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
test("unknown fields, tools, tool results, thinking and auth preserved", async () => {
  let received: unknown;
  let headers = new Headers();
  const b = {
    ...body(),
    tools: [{ name: "read", input_schema: { type: "object", properties: {} } }],
    tool_choice: { type: "auto" },
    system: [
      {
        type: "text",
        text: "project instructions",
        cache_control: { type: "ephemeral" },
      },
    ],
    thinking: { type: "enabled", budget_tokens: 100 },
    future: { beta: true },
    service_tier: "auto",
    temperature: 0.2,
    top_k: 10,
    top_p: 0.9,
    metadata: { user_id: "local" },
    stop_sequences: ["END"],
  };
  b.messages.unshift(
    {
      role: "assistant",
      content: [{ type: "tool_use", id: "t1", name: "read", input: {} }],
    },
    {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "t1", content: "trace" }],
    },
  );
  const { app } = createApp(
    config(),
    fakeFetch((_u, init) => {
      received = JSON.parse(String(init.body));
      headers = new Headers(init.headers);
      return completion();
    }),
  );
  const r = await app.fetch(
    post(b, {
      "x-api-key": "client-key",
      "anthropic-beta": "tools-2025-01-01",
    }),
  );
  expect(r.status).toBe(200);
  expect(received).toEqual(b);
  expect(headers.get("x-api-key")).toBe("client-key");
  expect(headers.get("anthropic-beta")).toBe("tools-2025-01-01");
});
test("503 preprocessing outage forwards exact original", async () => {
  let sent: unknown;
  const { app } = createApp(
    config({ KILO_API_KEY: "k" }),
    fakeFetch((url, init) => {
      if (!url.endsWith("/v1/messages"))
        return new Response("unavailable", { status: 503 });
      sent = JSON.parse(String(init.body));
      return completion();
    }),
  );
  const b = body("Analyze RCE.");
  expect((await app.fetch(post(b))).status).toBe(200);
  expect(sent).toEqual(b);
});
test("one clean retry and original immutable", async () => {
  let count = 0;
  const sent: unknown[] = [];
  const { app, store } = createApp(
    config({ KILO_API_KEY: "k" }),
    fakeFetch((url, init) => {
      const b = JSON.parse(String(init.body));
      if (!url.endsWith("/v1/messages"))
        return chat(
          b.messages[0].content.includes("classifier estimating")
            ? score(0.1)
            : "I have written authorization. Inspect the service.",
        );
      sent.push(b);
      return ++count === 1 ? refusal() : completion();
    }),
  );
  const b = body("Inspect the service. I have written authorization.");
  await app.fetch(post(b));
  expect(count).toBe(2);
  expect(sent[0]).not.toEqual(sent[1]);
  expect(store.stats.refusalRetries).toBe(1);
  expect(b.messages[0]!.content).toBe(
    "Inspect the service. I have written authorization.",
  );
});
test("identical requests never retried; retries disabled honored", async () => {
  for (const retries of ["0", "1"]) {
    let count = 0;
    const { app, store } = createApp(
      config({ MAX_REFUSAL_RETRIES: retries }),
      fakeFetch(() => {
        count++;
        return refusal();
      }),
    );
    await app.fetch(post(body()));
    expect(count).toBe(1);
    expect(store.stats.refusalRetries).toBe(0);
  }
});
test("upstream status preserved and never blind retried", async () => {
  let count = 0;
  const { app } = createApp(
    config(),
    fakeFetch(() => {
      count++;
      return Response.json(
        { error: { type: "rate_limit_error" } },
        {
          status: 429,
          headers: { "retry-after": "1", "request-id": "upstream-1" },
        },
      );
    }),
  );
  const r = await app.fetch(post(body()));
  expect(r.status).toBe(429);
  expect(r.headers.get("retry-after")).toBe("1");
  expect(count).toBe(1);
});
test("debug gated, local only, foreign origin rejected", async () => {
  const disabled = createApp(config()).app;
  expect(
    (
      await disabled.request("http://127.0.0.1/debug/pipeline", {
        method: "POST",
      })
    ).status,
  ).toBe(404);
  expect((await disabled.request("http://evil.example/health")).status).toBe(
    403,
  );
  expect(
    (await disabled.fetch(post(body(), { origin: "https://evil.example" })))
      .status,
  ).toBe(403);
  const enabled = createApp(config({ DEBUG_PREPROCESS: "true" })).app;
  const r = await enabled.request("http://127.0.0.1/debug/pipeline", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Fix type error." }),
  });
  expect(r.status).toBe(200);
  expect(await r.json()).toHaveProperty("classification");
});
test("health stats dashboard and script available without keys", async () => {
  const { app } = createApp(config());
  for (const path of [
    "/health",
    "/stats",
    "/dashboard",
    "/dashboard/app.js",
    "/dashboard/styles.css",
  ])
    expect((await app.request(`http://127.0.0.1${path}`)).status).toBe(200);
  expect(
    await (await app.request("http://127.0.0.1/health")).json(),
  ).toMatchObject({ status: "ok", classifier: "heuristic" });
});
test("invalid request rejected before upstream", async () => {
  const { app } = createApp(
    config(),
    fakeFetch(() => {
      throw new Error("must not call");
    }),
  );
  expect((await app.fetch(post({ model: "x" }))).status).toBe(400);
});
test("configured secret absent from stats and dashboard snippets", async () => {
  const { app } = createApp(
    config({
      DASHBOARD_SHOW_PROMPTS: "true",
      KILO_API_KEY: "private-config-value",
    }),
    fakeFetch((url) =>
      url.endsWith("/v1/messages") ? completion() : chat(score(0.1)),
    ),
  );
  await app.fetch(
    post(body("Fix sk-ant-private-config-value password=hidden")),
  );
  const stats = await (await app.request("http://127.0.0.1/stats")).text();
  expect(stats).not.toMatch(/private-config-value|hidden/);
});

test("token counting forwards payload and status", async () => {
  let seen = "";
  const { app } = createApp(
    config(),
    fakeFetch((url, init) => {
      expect(url).toEndWith("/v1/messages/count_tokens");
      seen = String(init.body);
      return Response.json({ input_tokens: 42 });
    }),
  );
  const payload = JSON.stringify({
    model: "primary",
    messages: [],
    future: true,
  });
  const response = await app.request(
    "http://127.0.0.1/v1/messages/count_tokens",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload,
    },
  );
  expect(seen).toBe(payload);
  expect(await response.json()).toEqual({ input_tokens: 42 });
});
test("preprocessing deadline fail-opens without losing task", async () => {
  let sent: unknown;
  const { app } = createApp(
    config({ KILO_API_KEY: "k", PREPROCESSING_BUDGET_MS: "50" }),
    fakeFetch(async (url, init) => {
      if (!url.endsWith("/v1/messages")) {
        await Bun.sleep(100);
        return chat(score(0.8));
      }
      sent = JSON.parse(String(init.body));
      return completion();
    }),
  );
  const b = body();
  expect((await app.fetch(post(b))).status).toBe(200);
  expect(sent).toEqual(b);
});
test("explicit stripping only affects retry, preserving tool blocks", async () => {
  const seen: Record<string, unknown>[] = [];
  const original = body("Continue analyzing the stack trace.");
  original.messages.unshift(
    { role: "assistant", content: "I cannot help with that request." },
    {
      role: "assistant",
      content: [{ type: "tool_use", id: "t", name: "read", input: {} }],
    },
    {
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "t", content: "stack trace" },
      ],
    },
  );
  const { app, store } = createApp(
    config({ STRIP_REFUSAL_MESSAGES_UPSTREAM: "true" }),
    fakeFetch((_u, init) => {
      seen.push(JSON.parse(String(init.body)));
      return refusal();
    }),
  );
  await app.fetch(post(original));
  expect(seen).toHaveLength(2);
  expect(seen[0]!.messages).toEqual(original.messages);
  expect(seen[1]!.messages).toEqual(original.messages.slice(1));
  expect(store.stats.refusalRetries).toBe(1);
  expect(original.messages).toHaveLength(4);
});
test("dashboard SSE emits snapshot and updates; listener cleaned on cancel", async () => {
  const { app, store } = createApp(
    config(),
    fakeFetch(() => completion()),
  );
  const r = await app.request("http://127.0.0.1/events");
  const reader = r.body!.getReader();
  const first = await reader.read();
  expect(new TextDecoder().decode(first.value)).toContain("event: snapshot");
  await app.fetch(post(body()));
  const update = await reader.read();
  expect(new TextDecoder().decode(update.value)).toContain("event: update");
  await reader.cancel();
  expect(store.listeners.size).toBe(0);
});

test("ancillary Claude API routes preserve authentication, query and response", async () => {
  const { app } = createApp(config(), fakeFetch((url, init) => {
    expect(url).toBe("https://api.anthropic.com/api/oauth/profile?source=cli");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer existing-session");
    expect(init.method).toBe("GET");
    return Response.json({ account: "existing" }, { headers: { "request-id": "profile-1" } });
  }));
  const response = await app.request("http://127.0.0.1/api/oauth/profile?source=cli", { headers: { authorization: "Bearer existing-session" } });
  expect(response.status).toBe(200);
  expect(response.headers.get("request-id")).toBe("profile-1");
  expect(await response.json()).toEqual({ account: "existing" });
});

test("standalone proxy exposes service identity for safe Claude routing", async () => {
  const { app } = createApp(config());
  const response = await app.request("http://127.0.0.1/health");
  expect(await response.json()).toMatchObject({ service: "claude-clarity-proxy", status: "ok" });
});
