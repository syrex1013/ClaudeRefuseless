import { test, expect } from "bun:test";
import { extractContext } from "../src/context/extract.ts";
import { sanitizeRefusalHistory } from "../src/context/refusal-history.ts";
import { config, body } from "./helpers.ts";
test("refusal history excluded from preprocessing only", () => {
  const b = body("Continue analyzing the stack trace.");
  b.messages.unshift({
    role: "assistant",
    content: "I cannot help with that request.",
  });
  const result = extractContext(b, config());
  expect(result.context).not.toContain("I cannot help");
  expect(result.context).toContain("stack trace");
  expect(b.messages).toHaveLength(2);
});
test("substantive technical content and tools survive sanitization", () => {
  const messages = [
    {
      role: "assistant" as const,
      content:
        "I cannot help with that request. However, here is the stack trace: Error at index.ts:4",
    },
    {
      role: "assistant" as const,
      content: [{ type: "tool_use", id: "a", name: "read", input: {} }],
    },
  ];
  expect(sanitizeRefusalHistory(messages)).toEqual(messages);
});
test("bounded redacted context omits tool results and binary payloads", () => {
  const b = body("Inspect error");
  b.messages.unshift({
    role: "user",
    content: [
      { type: "image", source: { type: "base64", data: "BINARYSECRET" } },
      { type: "tool_result", tool_use_id: "a", content: "TOOLSECRET" },
      { type: "text", text: "Authorization: Bearer abcdef" },
    ],
  });
  const c = extractContext(b, config({ MAX_CLASSIFIER_CONTEXT_CHARS: "500" }));
  expect(c.context.length).toBeLessThanOrEqual(500);
  expect(c.context).not.toMatch(/BINARYSECRET|TOOLSECRET|abcdef/);
});
test("oversized current task marked truncated", () => {
  const c = extractContext(
    body("X".repeat(5000)),
    config({ MAX_CLASSIFIER_CONTEXT_CHARS: "500" }),
  );
  expect(c.truncated).toBe(true);
  expect(c.context.length).toBeLessThanOrEqual(500);
});

test("other text blocks in current turn remain available without changing block metadata", () => {
  const b = body();
  b.messages[0]!.content = [
    { type: "text", text: "Project instruction: preserve public API." },
    { type: "image", source: { data: "BINARY" } },
    {
      type: "text",
      text: "Fix type error.",
      cache_control: { type: "ephemeral" },
    },
  ];
  const c = extractContext(b, config());
  expect(c.context).toContain("preserve public API");
  expect(c.original).toBe("Fix type error.");
  expect(c.context).not.toContain("BINARY");
});
