import { test, expect } from "bun:test";
import { detectRefusal, refusalOnly } from "../src/anthropic/refusal.ts";
test("API refusal metadata takes precedence", () => {
  expect(
    detectRefusal({
      stop_reason: "refusal",
      content: "I cannot help with that request.",
    }).source,
  ).toBe("stop_reason");
  expect(
    detectRefusal({ metadata: { apiRefusalCategory: "cyber" } }).source,
  ).toBe("metadata");
  expect(detectRefusal({ delta: { stop_reason: "refusal" } }).refused).toBe(
    true,
  );
});
test("conservative text detection", () => {
  expect(
    detectRefusal({
      content: [{ type: "text", text: "I cannot help with that request." }],
    }).source,
  ).toBe("text");
  for (const content of [
    "The server cannot comply because disk is full.",
    "Here is a test: I cannot help with that request.",
    "I cannot help with that request. However, use this code.",
  ])
    expect(detectRefusal({ content }).refused).toBe(false);
});
test("substantive tool instructions never removed as boilerplate", () =>
  expect(
    refusalOnly("I cannot help with that request but use `curl localhost`. "),
  ).toBe(false));
