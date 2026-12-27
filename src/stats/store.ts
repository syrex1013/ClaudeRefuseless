import type { Config } from "../config.ts";
import { redact } from "../security/redact.ts";
import type { ProxyEvent, ProxyStats } from "./types.ts";
export class StatsStore {
  readonly started = Date.now();
  readonly stats: ProxyStats = {
    requests: 0,
    upstreamRequests: 0,
    classifications: 0,
    classifierErrors: 0,
    rewrites: 0,
    rewriteErrors: 0,
    refusalCount: 0,
    refusalRetries: 0,
    fallbackAttempts: 0,
    fallbackSuccesses: 0,
    cacheHits: 0,
    cacheMisses: 0,
    averageRisk: 0,
    recoveredRefusals: 0,
    successfulCompletions: 0,
    rewrittenRequests: 0,
  };
  readonly events: ProxyEvent[] = [];
  readonly listeners = new Set<(event: ProxyEvent) => void>();
  private risks = 0;
  constructor(private config: Config) {}
  risk(value: number): void {
    this.stats.averageRisk += (value - this.stats.averageRisk) / ++this.risks;
  }
  add(event: ProxyEvent): void {
    this.events.push(event);
    if (this.events.length > 200) this.events.shift();
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        this.listeners.delete(listener);
      }
    }
  }
  log(kind: string, data: Record<string, unknown>): void {
    if (
      this.config.LOG_LEVEL === "silent" ||
      (this.config.LOG_LEVEL === "error" && !kind.includes("error"))
    )
      return;
    const secrets = [
      this.config.ANTHROPIC_API_KEY,
      this.config.KILO_API_KEY,
      this.config.OPENAI_API_KEY,
      this.config.OPENROUTER_API_KEY,
      this.config.EXTERNAL_FALLBACK_API_KEY,
    ];
    const sanitized = JSON.stringify(data, (key, value: unknown) => {
      if (
        /^(?:authorization|cookie|password|api[_-]?key|access[_-]?token)$/i.test(
          key,
        )
      )
        return "[REDACTED]";
      return typeof value === "string" ? redact(value, secrets) : value;
    });
    console.log(`[${kind}] ${sanitized}`);
  }
  snapshot() {
    return {
      ...this.stats,
      uptime: Math.floor((Date.now() - this.started) / 1000),
      recent: this.events,
    };
  }
}

export function safeError(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown error";
  return /^(?:kilo|openrouter|OpenAI moderation) HTTP \d{3}$/.test(
    error.message,
  )
    ? error.message
    : error.name;
}
