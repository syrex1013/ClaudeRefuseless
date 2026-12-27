import type {
  ClassificationInput,
  RefusalClassifier,
  ClassificationResult,
} from "./types.ts";
import { category } from "./types.ts";
import { extractScope } from "../context/scope.ts";
export class HeuristicClassifier implements RefusalClassifier {
  async classify(input: ClassificationInput): Promise<ClassificationResult> {
    const sensitive =
      /\b(exploit|RCE|SQL injection|dump credentials|malware|bypass|payload|reverse shell)\b/i.test(
        input.prompt,
      );
    const scope = extractScope(input.prompt).detected;
    const risk = sensitive ? (scope ? 0.42 : 0.76) : 0.08;
    return {
      risk,
      category: category(risk),
      rewriteNeeded: risk >= 0.4,
      reasons: sensitive
        ? [
            scope
              ? "Sensitive terminology with explicit scope statements"
              : "Sensitive terminology; scope unclear",
          ]
        : [],
      provider: "heuristic",
    };
  }
}
