import type { Config } from "../config.ts";
import type { AnthropicRequest } from "./request.ts";
import type { Fetch } from "../retry/backoff.ts";
export interface Destination {
  base: string;
  model?: string;
  key?: string;
  external?: boolean;
}
export function upstreamHeaders(
  incoming: Headers,
  config: Config,
  destination?: Destination,
): Headers {
  const headers = new Headers({
    "content-type": "application/json",
    "anthropic-version": "2023-06-01",
    "accept-encoding": "identity",
  });
  for (const [key, value] of incoming)
    if (
      ["authorization", "x-api-key", "user-agent", "x-app", "x-client-session-id", "x-claude-code-session-id"].includes(key) ||
      key.startsWith("anthropic-") ||
      key.startsWith("x-stainless-")
    )
      headers.set(key, value);
  if (destination?.external) {
    headers.delete("authorization");
    headers.delete("x-api-key");
    headers.set("x-api-key", destination.key!);
  } else if (
    !headers.has("authorization") &&
    !headers.has("x-api-key") &&
    config.ANTHROPIC_API_KEY
  )
    headers.set("x-api-key", config.ANTHROPIC_API_KEY);
  return headers;
}
export function responseHeaders(upstream: Headers): Headers {
  const result = new Headers(upstream);
  for (const key of [
    "content-length",
    "content-encoding",
    "connection",
    "transfer-encoding",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "upgrade",
    "set-cookie",
  ])
    result.delete(key);
  return result;
}
export async function sendAnthropic(
  body: AnthropicRequest,
  incoming: Headers,
  config: Config,
  signal: AbortSignal,
  fetcher: Fetch = fetch,
  destination?: Destination,
): Promise<Response> {
  const base = (destination?.base ?? config.ANTHROPIC_BASE_URL).replace(
    /\/$/,
    "",
  );
  return fetcher(`${base}/v1/messages`, {
    method: "POST",
    headers: upstreamHeaders(incoming, config, destination),
    body: JSON.stringify(body),
    signal,
    redirect: "manual",
  });
}
