import { redact } from "../security/redact.ts";
export function sanitizeContext(
  text: string,
  secrets: readonly string[] = [],
): string {
  return redact(text.replace(/\u0000/g, ""), secrets);
}
