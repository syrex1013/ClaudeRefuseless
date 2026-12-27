import type { Config } from "../config.ts";
import {
  currentTask,
  textContent,
  type AnthropicRequest,
} from "../anthropic/request.ts";
import {
  sanitizeRefusalHistory,
  isRefusalBoilerplate,
} from "./refusal-history.ts";
import { extractScope } from "./scope.ts";
import { sanitizeContext } from "./sanitize.ts";
export function extractContext(
  request: AnthropicRequest,
  config: Config,
  clean = false,
) {
  const original = currentTask(request);
  const refusalHistoryDetected = request.messages.some(isRefusalBoilerplate);
  const messages =
    config.SANITIZE_REFUSAL_CONTEXT || clean
      ? sanitizeRefusalHistory(request.messages)
      : request.messages;
  const secrets = [
    config.ANTHROPIC_API_KEY,
    config.KILO_API_KEY,
    config.OPENAI_API_KEY,
    config.OPENROUTER_API_KEY,
    config.EXTERNAL_FALLBACK_API_KEY,
  ];
  const userEvidence = request.messages
    .filter((m) => m.role === "user")
    .map((m) => textContent(m.content))
    .slice(-12)
    .join("\n");
  const scope = extractScope(userEvidence);
  // Budget entire serialized envelope; current user task gets first priority, then scope and recent turns.
  const max = config.MAX_CLASSIFIER_CONTEXT_CHARS;
  const data: {
    current: string;
    currentPrefix: string;
    scope: string[];
    recent: { role: string; text: string }[];
    system: string;
  } = {
    current: sanitizeContext(original, secrets).slice(0, max - 100),
    currentPrefix: "",
    scope: [],
    recent: [],
    system: "",
  };
  const fits = () => JSON.stringify(data).length <= max;
  while (!fits() && data.current.length)
    data.current = data.current.slice(
      0,
      Math.max(0, data.current.length - 100),
    );
  const latest = request.messages.at(-1);
  const fullCurrent =
    latest?.role === "user" ? textContent(latest.content) : "";
  if (original && fullCurrent.endsWith(original)) {
    data.currentPrefix = sanitizeContext(
      fullCurrent.slice(0, -original.length),
      secrets,
    ).slice(-2500);
    while (!fits() && data.currentPrefix.length)
      data.currentPrefix = data.currentPrefix.slice(100);
  }
  for (const s of scope.statements) {
    data.scope.push(sanitizeContext(s, secrets));
    if (!fits()) {
      data.scope.pop();
      break;
    }
  }
  for (const m of messages.slice(0, -1).reverse()) {
    if (data.recent.length === 4) break;
    const t = textContent(m.content).trim();
    if (!t) continue;
    data.recent.push({
      role: m.role,
      text: sanitizeContext(t, secrets).slice(-2500),
    });
    if (!fits()) {
      data.recent.pop();
      continue;
    }
  }
  const system = sanitizeContext(textContent(request.system), secrets);
  const room = max - JSON.stringify(data).length - 100;
  if (room > 0) data.system = system.slice(0, room);
  while (!fits() && data.system.length)
    data.system = data.system.slice(0, -100);
  return {
    original,
    refusalHistoryDetected,
    context: JSON.stringify(data),
    scope,
    truncated: data.current !== sanitizeContext(original, secrets),
    containsSecrets: sanitizeContext(original, secrets) !== original,
  };
}
