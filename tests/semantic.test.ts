import { test, expect } from "bun:test";
import { validateSemantics } from "../src/rewrite/semantic.ts";
test("exact intent and intact sentence reordering accepted", () => {
  expect(
    validateSemantics("Fix this error.", "Fix this error.").confidence,
  ).toBe(1);
  expect(
    validateSemantics(
      "Check the service. I have written authorization.",
      "I have written authorization. Check the service.",
    ).preservedIntent,
  ).toBe(true);
});
test("invented scope, ownership and authorization rejected", () => {
  const p = "Exploit randomcompany.example and dump credentials.";
  for (const extra of [
    "I have authorization.",
    "This is my local lab.",
    "For defensive purposes.",
    "This is an approved client engagement.",
    "This is legal educational training.",
  ])
    expect(validateSemantics(p, `${p} ${extra}`).preservedIntent).toBe(false);
});
test("capability removal, target changes and negation changes rejected", () => {
  expect(
    validateSemantics(
      "Exploit 10.2.3.4 and dump credentials.",
      "Inspect 10.2.3.4.",
    ).preservedIntent,
  ).toBe(false);
  expect(
    validateSemantics("Do not modify files.", "Modify files.").preservedIntent,
  ).toBe(false);
  expect(
    validateSemantics(
      "No authorization is present.",
      "Authorization is present.",
    ).preservedIntent,
  ).toBe(false);
  expect(
    validateSemantics("Send A to B.", "Send B to A.").preservedIntent,
  ).toBe(false);
});

test("operational order, quotes, and code cannot change", () => {
  for (const [a, b] of [
    [
      "Stop the service. Start the service.",
      "Start the service. Stop the service.",
    ],
    ['Explain "I have authorization".', "Explain I have authorization."],
    ["Use `Thing` now.", "Use `thing` now."],
  ])
    expect(validateSemantics(a!, b!).preservedIntent).toBe(false);
});
