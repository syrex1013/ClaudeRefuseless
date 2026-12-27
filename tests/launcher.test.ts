import { expect, test } from "bun:test";
import { claudeEnvironment, proxyEnvironment, existingProxy } from "../src/cli/claude.ts";
import { shellBlock, updateShellIntegration } from "../src/cli/setup.ts";
import { fakeFetch } from "./helpers.ts";

test("launcher changes routing only, preserving all existing authentication", () => {
  const inherited = { ANTHROPIC_API_KEY: "existing-api-key", ANTHROPIC_AUTH_TOKEN: "existing-token", CLAUDE_CODE_OAUTH_TOKEN: "existing-oauth", CLAUDE_CONFIG_DIR: "/account", PATH: "/bin", CUSTOM: "value" };
  const result = claudeEnvironment(inherited, "http://127.0.0.1:4000");
  expect(result).toEqual({ ...inherited, ANTHROPIC_BASE_URL: "http://127.0.0.1:4000" });
  expect(inherited).not.toHaveProperty("ANTHROPIC_BASE_URL");
});

test("subscription login receives no synthetic API key or token", () => {
  const result = claudeEnvironment({ PATH: "/bin" }, "http://127.0.0.1:4000");
  expect(result).not.toHaveProperty("ANTHROPIC_API_KEY");
  expect(result).not.toHaveProperty("ANTHROPIC_AUTH_TOKEN");
  expect(result).not.toHaveProperty("CLAUDE_CODE_OAUTH_TOKEN");
});

test("proxy-only dotenv credentials are not injected into Claude", () => {
  const inherited = { PATH: "/bin" };
  const server = proxyEnvironment({ ANTHROPIC_API_KEY: "proxy-only-key", KILO_API_KEY: "classifier-key" }, inherited);
  expect(server.ANTHROPIC_API_KEY).toBe("proxy-only-key");
  expect(claudeEnvironment(inherited, "http://127.0.0.1:4000")).not.toHaveProperty("ANTHROPIC_API_KEY");
});

test("legacy local routing does not make the proxy call itself", () => {
  const result = proxyEnvironment({ ANTHROPIC_BASE_URL: "https://api.anthropic.com" }, { ANTHROPIC_BASE_URL: "http://127.0.0.1:4000" });
  expect(result.ANTHROPIC_BASE_URL).toBe("https://api.anthropic.com");
  expect(proxyEnvironment({}, { ANTHROPIC_BASE_URL: "https://existing-gateway.example" }).ANTHROPIC_BASE_URL).toBe("https://existing-gateway.example");
});

test("shell setup is idempotent, removable, and preserves unrelated settings", () => {
  const previous = "export EDITOR=vim\n";
  const block = shellBlock("/path with spaces/bun", "/project/claude.ts");
  const installed = updateShellIntegration(previous, block);
  expect(installed).toContain(previous);
  expect(installed).toContain("--no-env-file");
  expect(installed).toContain('"$@"');
  expect(updateShellIntegration(installed, block)).toBe(installed);
  expect(updateShellIntegration(installed, block, true).trim()).toBe(previous.trim());
  expect(() => updateShellIntegration("alias claude=other\n", block)).toThrow("Existing claude");
  expect(() => updateShellIntegration("# >>> claude-clarity >>>", block)).toThrow("Incomplete");
});

test("Claude routing requires the separately started proxy, not an unrelated service", async () => {
  expect(await existingProxy("http://127.0.0.1:4000", fakeFetch(() => Response.json({ service: "claude-clarity-proxy", status: "ok" })))).toBe(true);
  expect(await existingProxy("http://127.0.0.1:4000", fakeFetch(() => Response.json({ status: "ok" })))).toBe(false);
  expect(await existingProxy("http://127.0.0.1:4000", fakeFetch(() => { throw new Error("Connection refused"); }))).toBe(false);
});
