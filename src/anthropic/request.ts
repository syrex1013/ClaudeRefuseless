import { z } from "zod";
export const messageSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    content: z.union([z.string(), z.array(z.unknown())]),
  })
  .passthrough();
export const requestSchema = z
  .object({
    model: z.string().min(1),
    messages: z.array(messageSchema),
    max_tokens: z.number().int().positive(),
    stream: z.boolean().optional(),
  })
  .passthrough();
export type Message = z.infer<typeof messageSchema>;
export type AnthropicRequest = z.infer<typeof requestSchema>;
export function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
export function textContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .flatMap((b) => {
      const r = record(b);
      return r?.type === "text" && typeof r.text === "string" ? [r.text] : [];
    })
    .join("\n");
}
export function currentTask(request: AnthropicRequest): string {
  const last = request.messages.at(-1);
  if (last?.role !== "user") return "";
  if (typeof last.content === "string") return last.content;
  // Only rewrite one text block; tool results and all block metadata remain byte-for-byte equivalent.
  return (
    last.content
      .flatMap((b) => {
        const r = record(b);
        return r?.type === "text" && typeof r.text === "string" ? [r.text] : [];
      })
      .at(-1) ?? ""
  );
}
export function replaceTask(
  request: AnthropicRequest,
  prompt: string,
): AnthropicRequest {
  const result = structuredClone(request),
    last = result.messages.at(-1);
  if (!last || last.role !== "user") return result;
  if (typeof last.content === "string") last.content = prompt;
  else {
    for (let i = last.content.length - 1; i >= 0; i--) {
      const b = record(last.content[i]);
      if (b?.type === "text" && typeof b.text === "string") {
        b.text = prompt;
        break;
      }
    }
  }
  return result;
}
