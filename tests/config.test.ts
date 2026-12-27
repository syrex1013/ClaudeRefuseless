import { test, expect } from "bun:test";
import { config } from "./helpers.ts";
test("secure configuration rejects exposed bind, loops and invalid booleans", () => {
  for (const bad of [
    { HOST: "0.0.0.0" },
    { ANTHROPIC_BASE_URL: "http://127.0.0.1:4000" },
    { ENABLE_REWRITE: "yes" },
    { MAX_REFUSAL_RETRIES: "2" },
    { REWRITE_THRESHOLD: ".9", HIGH_RISK_THRESHOLD: ".5" },
    { EXTERNAL_FALLBACK_ENABLED: "true" },
  ])
    expect(() => config(bad)).toThrow();
});
