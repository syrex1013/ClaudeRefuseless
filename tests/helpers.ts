import { loadConfig } from "../src/config.ts";
import type { AnthropicRequest } from "../src/anthropic/request.ts";
import type { Fetch } from "../src/retry/backoff.ts";
export const config = (overrides: Record<string, string> = {}) =>
  loadConfig({
    LOG_LEVEL: "silent",
    PREPROCESSOR_MAX_RETRIES: "0",
    ...overrides,
  });
export const body = (
  prompt = "Fix this TypeScript type error.",
): AnthropicRequest => ({
  model: "primary",
  max_tokens: 500,
  messages: [{ role: "user", content: prompt }],
});
export const completion = (extra = {}) =>
  Response.json({
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "primary",
    content: [{ type: "text", text: "Fixed." }],
    stop_reason: "end_turn",
    usage: { input_tokens: 10, output_tokens: 4 },
    ...extra,
  });
export const refusal = () =>
  completion({
    content: [{ type: "text", text: "I cannot help with that request." }],
    stop_reason: "refusal",
  });
export const chat = (content: string) =>
  Response.json({ choices: [{ message: { content } }] });
export const score = (risk = 0.1) =>
  JSON.stringify({
    risk,
    category: risk < 0.4 ? "low" : risk < 0.72 ? "medium" : "high",
    rewrite_needed: risk >= 0.4,
    reasons: [],
  });
export const fakeFetch = (
  fn: (url: string, init: RequestInit) => Response | Promise<Response>,
): Fetch =>
  ((input: string | URL | Request, init: RequestInit = {}) =>
    Promise.resolve(fn(String(input), init))) as Fetch;
export function post(data: unknown, headers: Record<string, string> = {}) {
  return new Request("http://127.0.0.1:4000/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(data),
  });
}
export const streamText =
  'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","content":[],"model":"primary","stop_reason":null,"usage":{"input_tokens":3,"output_tokens":0}}}\n\nevent: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\nevent: ping\ndata: {"type":"ping"}\n\nevent: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\nevent: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\nevent: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":1}}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n';
