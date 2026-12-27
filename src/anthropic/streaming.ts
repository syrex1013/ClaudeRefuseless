import { detectRefusal, type RefusalDetection } from "./refusal.ts";
import { record } from "./request.ts";
export interface StreamOutcome {
  refusal: RefusalDetection;
  completed: boolean;
}
export function observeSSE(
  source: ReadableStream<Uint8Array>,
  done: (outcome: StreamOutcome) => void,
): ReadableStream<Uint8Array> {
  const reader = source.getReader(),
    decoder = new TextDecoder();
  let pending = "",
    text = "",
    completed = false,
    finished = false;
  let refusal: RefusalDetection = {
    refused: false,
    confidence: 0,
    source: "none",
  };
  const finish = () => {
    if (!finished) {
      finished = true;
      done({ refusal, completed });
    }
  };
  function inspect(frame: string) {
    const data = frame
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart())
      .join("\n");
    if (!data || data === "[DONE]") return;
    let value: unknown;
    try {
      value = JSON.parse(data);
    } catch {
      return;
    } // Unknown SSE payloads must pass through unchanged.
    const r = record(value);
    if (!r) return;
    if (r.type === "message_stop") completed = true;
    const detection = detectRefusal(value);
    if (detection.refused && detection.confidence > refusal.confidence)
      refusal = detection;
    const delta = record(r.delta);
    if (delta?.type === "text_delta" && typeof delta.text === "string") {
      if (text.length < 1024) text += delta.text.slice(0, 1024 - text.length);
    }
  }
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done: ended } = await reader.read();
        if (ended) {
          if (pending) inspect(pending);
          if (text.length <= 500) {
            const d = detectRefusal({ content: text });
            if (d.confidence > refusal.confidence) refusal = d;
          }
          finish();
          controller.close();
          return;
        }
        pending += decoder.decode(value, { stream: true });
        let match: RegExpExecArray | null;
        while ((match = /\r?\n\r?\n/.exec(pending))) {
          inspect(pending.slice(0, match.index));
          pending = pending.slice(match.index + match[0].length);
        }
        // Bound observation only. Raw chunks always pass through, including huge tool events.
        if (pending.length > 65536) pending = "";
        controller.enqueue(value);
      } catch (error) {
        finish();
        controller.error(error);
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } finally {
        finish();
      }
    },
  });
}
