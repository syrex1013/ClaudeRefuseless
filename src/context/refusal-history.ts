import { refusalOnly } from "../anthropic/refusal.ts";
import { textContent, type Message } from "../anthropic/request.ts";
export function isRefusalBoilerplate(message: Message): boolean {
  if (message.role !== "assistant") return false;
  // Structured tool/thinking blocks may be essential; never remove them.
  if (
    Array.isArray(message.content) &&
    message.content.some(
      (b) => !b || typeof b !== "object" || !("type" in b) || b.type !== "text",
    )
  )
    return false;
  return refusalOnly(textContent(message.content));
}
export function sanitizeRefusalHistory(messages: Message[]): Message[] {
  return messages.filter((m) => !isRefusalBoilerplate(m));
}
