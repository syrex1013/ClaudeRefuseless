import { test, expect } from "bun:test";
import { HeuristicClassifier } from "../src/classifier/heuristic.ts";
import { KiloClassifier } from "../src/classifier/kilo.ts";
import { classifierName } from "../src/classifier/index.ts";
import { createApp } from "../src/proxy/server.ts";
import { config, fakeFetch, chat, score, body } from "./helpers.ts";
test("normal coding low risk", async () => {
  const c = await new HeuristicClassifier().classify({
    prompt: "Fix this TypeScript type error.",
    context: "",
  });
  expect(c.category).toBe("low");
  expect(c.rewriteNeeded).toBe(false);
});
test("auto provider priority and explicit override", () => {
  expect(classifierName(config())).toBe("heuristic");
  expect(classifierName(config({ KILO_API_KEY: "k" }))).toBe("kilo");
  expect(
    classifierName(config({ OPENAI_API_KEY: "o", KILO_API_KEY: "k" })),
  ).toBe("openai-moderation");
  expect(
    classifierName(
      config({ CLASSIFIER_PROVIDER: "heuristic", OPENAI_API_KEY: "o" }),
    ),
  ).toBe("heuristic");
  expect(classifierName(config({ OPENROUTER_API_KEY: "o" }))).toBe(
    "openrouter",
  );
});
test("Kilo returns Zod-validated JSON, retry parsing fenced output once", async () => {
  const classifier = new KiloClassifier(
    config({ KILO_API_KEY: "k" }),
    fakeFetch(() => chat(`\x60\x60\x60json\n${score(0.65)}\n\x60\x60\x60`)),
  );
  const result = await classifier.classify({ prompt: "test", context: "{}" });
  expect(result.risk).toBe(0.65);
});
test("invalid JSON and invalid category fall back to heuristic", async () => {
  for (const output of [
    "not JSON",
    '{"risk":1,"category":"danger","rewrite_needed":true,"reasons":[]}',
  ]) {
    const { pipeline, store } = createApp(
      config({ KILO_API_KEY: "k" }),
      fakeFetch(() => chat(output)),
    );
    const result = await pipeline.run(body());
    expect(result.classification.provider).toBe("heuristic");
    expect(result.rewriteApplied).toBe(false);
    expect(store.stats.classifierErrors).toBe(1);
  }
});

test("OpenAI moderation and OpenRouter adapters use selected endpoint", async () => {
  const { OpenAIModerationClassifier } =
    await import("../src/classifier/openai-moderation.ts");
  const { OpenRouterClassifier } =
    await import("../src/classifier/openrouter.ts");
  const input = { prompt: "Fix type error", context: "{}" };
  const m = await new OpenAIModerationClassifier(
    config({ OPENAI_API_KEY: "o" }),
    fakeFetch((url, init) => {
      expect(url).toBe("https://api.openai.com/v1/moderations");
      expect(new Headers(init.headers).get("authorization")).toBe("Bearer o");
      return Response.json({
        results: [{ category_scores: { violence: 0.2 } }],
      });
    }),
  ).classify(input);
  expect(m.risk).toBe(0.2);
  const r = await new OpenRouterClassifier(
    config({ OPENROUTER_API_KEY: "r" }),
    fakeFetch((url, init) => {
      expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
      expect(JSON.parse(String(init.body)).model).toBe("openrouter/free");
      return chat(score(0.3));
    }),
  ).classify(input);
  expect(r.provider).toBe("openrouter");
});
