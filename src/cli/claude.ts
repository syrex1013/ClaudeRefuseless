import { parseEnv } from "node:util";
import { loadConfig, type Config } from "../config.ts";
import { safeError } from "../stats/store.ts";

const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function proxyEnvironment(
  project: Record<string, string | undefined>,
  inherited: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const environment = { ...project, ...inherited };
  // Older manual setups may leave the local endpoint exported in this shell.
  // Resolve only the proxy's upstream; never change the caller's environment.
  if (inherited.ANTHROPIC_BASE_URL) {
    const endpoint = new URL(inherited.ANTHROPIC_BASE_URL);
    const port = endpoint.port || (endpoint.protocol === "https:" ? "443" : "80");
    if (loopback.has(endpoint.hostname) && port === (environment.PORT || "4000")) {
      environment.ANTHROPIC_BASE_URL = project.ANTHROPIC_BASE_URL || "https://api.anthropic.com";
    }
  }
  return environment;
}

export function claudeEnvironment(
  inherited: Record<string, string | undefined>,
  localURL: string,
): Record<string, string | undefined> {
  // Do not copy the proxy's .env into Claude or inject a substitute credential.
  return { ...inherited, ANTHROPIC_BASE_URL: localURL };
}

export async function existingProxy(url: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await fetcher(`${url}/health`, {
      signal: AbortSignal.timeout(1000),
      redirect: "error",
    });
    if (!response.ok) { await response.body?.cancel(); return false; }
    const health: unknown = await response.json();
    return health !== null && typeof health === "object"
      && "service" in health && health.service === "claude-clarity-proxy";
  } catch {
    // An occupied port may belong to an unrelated app; never send it credentials.
    return false;
  }
}

async function runChild(command: string, args: string[], environment: Record<string, string | undefined>): Promise<number> {
  const child = Bun.spawn([command, ...args], {
    cwd: process.cwd(), env: environment,
    stdin: "inherit", stdout: "inherit", stderr: "inherit",
  });
  const interrupt = () => { child.kill("SIGINT"); };
  const terminate = () => { child.kill("SIGTERM"); };
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", terminate);
  try { return await child.exited; }
  finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
  }
}

export async function launchClaude(args = process.argv.slice(2)): Promise<number> {
  const command = Bun.which("claude");
  if (!command) {
    console.error("[launcher] Claude Code executable not found in PATH.");
    return 127;
  }
  // Management commands should keep their ordinary network and login behavior.
  if (["auth", "setup-token", "update", "upgrade", "install", "doctor", "--help", "-h", "--version", "-v"].includes(args[0] ?? "")) {
    return runChild(command, args, process.env);
  }
  const envFile = Bun.file(new URL("../../.env", import.meta.url));
  const project = await envFile.exists() ? parseEnv(await envFile.text()) : {};
  const config: Config = loadConfig(proxyEnvironment(project, process.env));
  const hostname = config.HOST === "::1" ? "[::1]" : config.HOST;
  const localURL = `http://${hostname}:${config.PORT}`;
  if (!await existingProxy(localURL)) {
    console.warn(`[launcher] Claude Clarity proxy unavailable at ${localURL}; running Claude Code directly.`);
    return runChild(command, args, process.env);
  }
  return runChild(command, args, claudeEnvironment(process.env, localURL));
}

if (import.meta.main) {
  try { process.exitCode = await launchClaude(); }
  catch (error) {
    console.error(`[launcher] ${safeError(error)}: unable to launch. Check Claude Code installation and proxy configuration.`);
    process.exitCode = 1;
  }
}
