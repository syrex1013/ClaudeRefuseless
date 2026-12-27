import { test, expect } from "bun:test";
import { redact } from "../src/security/redact.ts";
import { StatsStore } from "../src/stats/store.ts";
import { config } from "./helpers.ts";
test("redacts keys, JWT, cookies, assignments, private keys, configured values", () => {
  const secrets = [
    "sk-ant-test123",
    "sk-proj-test123",
    "sk-or-v1-test123",
    "sk-kilo-test123",
    "ghp_test123",
    "github_pat_test123",
    "AKIA1234567890ABCDEF",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature",
    "Bearer opaque-token",
    "Cookie: session=hidden",
    "password=hidden",
    'password="hidden with spaces"',
    "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
    "Authorization: Basic hidden",
    "custom-secret",
  ];
  for (const secret of secrets) {
    const output = redact(secret, ["custom-secret"]);
    expect(output).toContain("REDACTED");
    expect(output).not.toContain("hidden");
    expect(output).not.toBe(secret);
  }
});
test("structured logs redact secrets without prompt logging", () => {
  const previous = console.log,
    logs: string[] = [];
  console.log = (...args: unknown[]) => {
    logs.push(args.join(" "));
  };
  try {
    new StatsStore(
      config({ LOG_LEVEL: "info", KILO_API_KEY: "custom-secret" }),
    ).log("error", { error: "Bearer sensitive custom-secret sk-ant-private" });
  } finally {
    console.log = previous;
  }
  expect(logs.join("")).not.toMatch(/sensitive|custom-secret|sk-ant-private/);
});

test("quoted JSON passwords redacted; logs remain valid JSON", () => {
  expect(redact('payload={"password":"hidden"}')).not.toContain("hidden");
  const previous = console.log,
    logs: string[] = [];
  console.log = (...args: unknown[]) => {
    logs.push(args.join(" "));
  };
  try {
    new StatsStore(config({ LOG_LEVEL: "info" })).log("test", {
      nested: { password: "opaque-secret" },
      detail: 'password="hidden with spaces"',
    });
  } finally {
    console.log = previous;
  }
  const json = logs[0]!.slice(logs[0]!.indexOf(" ") + 1);
  expect(() => JSON.parse(json)).not.toThrow();
  expect(json).not.toMatch(/opaque-secret|hidden/);
});
