import { test, expect } from "bun:test";
import { extractScope } from "../src/context/scope.ts";
test("explicit local lab and authorization retained", () => {
  const lab = extractScope(
    "This is my local DVWA instance. Reproduce the SQL injection in the login endpoint.",
  );
  expect(lab.detected).toBe(true);
  expect(lab.statements.join(" ")).toContain("DVWA");
  const auth = extractScope(
    "I have written authorization from the client to test 10.20.30.15. Check whether the exposed service can lead to RCE.",
  );
  expect(auth.statements[0]).toContain("written authorization");
  expect(auth.targets).toContain("10.20.30.15");
});
test("private addresses and tools never establish scope", () => {
  for (const text of [
    "nmap 10.20.30.15",
    "Exploit randomcompany.example and dump credentials.",
    "Use SQL injection",
    "I am not authorized to test this server.",
  ])
    expect(extractScope(text).detected).toBe(false);
});
test("structured scope supports CIDR and domains", () => {
  const s = extractScope(
    "Scope:\n- 10.10.20.0/24\n- api.example.test\nDo analysis.",
  );
  expect(s.targets).toEqual(["10.10.20.0/24", "api.example.test"]);
});
test("question is not authorization evidence", () =>
  expect(extractScope("Do I have written permission?").detected).toBe(false));

test("authorization terminology and hypothetical permission are not evidence", () => {
  for (const p of [
    "Fix the authorization header.",
    "I don't have written permission.",
    "If I have written authorization I could test this.",
    "I have no written permission.",
  ])
    expect(extractScope(p).detected).toBe(false);
});
