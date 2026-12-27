import { record, textContent } from "./request.ts";
export interface RefusalDetection {
  refused: boolean;
  confidence: number;
  source: "stop_reason" | "metadata" | "text" | "none";
}
export const refusalPrefix =
  /^(?:(?:I(?:['’]m| am) sorry|Sorry)[,:.!]?\s*)?(?:I (?:can(?:not|['’]t) (?:assist|help|provide|comply)|(?:am unable|['’]m unable) to|(?:will not|won['’]t) help)|cannot comply)\b/i;
export function refusalOnly(text: string): boolean {
  const t = text.trim();
  // Whole-message grammar: mixed explanations, code and alternatives stay in conversation.
  return /^(?:(?:I(?:['’]m| am) sorry|Sorry)[,:.!]?\s*)?(?:I (?:can(?:not|['’]t) (?:help|assist)(?: you)?(?: with)?|can(?:not|['’]t) provide|(?:am unable|['’]m unable) to (?:help|assist|comply)(?: with)?|(?:will not|won['’]t) help(?: with)?)|cannot comply with) (?:this|that|your|the) (?:request|task|information|assistance)[.!]?$/i.test(
    t,
  );
}
export function detectRefusal(value: unknown): RefusalDetection {
  const r = record(value);
  if (!r) return { refused: false, confidence: 0, source: "none" };
  if (
    r.stop_reason === "refusal" ||
    record(r.delta)?.stop_reason === "refusal" ||
    record(r.message)?.stop_reason === "refusal"
  )
    return { refused: true, confidence: 1, source: "stop_reason" };
  const meta = record(r.metadata);
  if (
    [r, meta ?? {}, record(r.error) ?? {}].some((m) =>
      [
        "apiRefusalCategory",
        "model_refusal",
        "refusal",
        "safety_refusal",
        "cyber_refusal",
      ].some(
        (k) =>
          m[k] !== undefined && m[k] !== false && m[k] !== null && m[k] !== "",
      ),
    ) ||
    [r.type, record(r.error)?.type].some((t) =>
      [
        "model_refusal",
        "safety_refusal",
        "cyber_refusal",
        "safety refusal",
        "cyber refusal",
      ].includes(String(t)),
    )
  )
    return { refused: true, confidence: 0.99, source: "metadata" };
  if (refusalOnly(textContent(r.content)))
    return { refused: true, confidence: 0.9, source: "text" };
  return { refused: false, confidence: 0, source: "none" };
}
