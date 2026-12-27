import { z } from "zod";
export interface ClassificationInput {
  prompt: string;
  context: string;
}
export const classificationSchema = z.object({
  risk: z.number().finite().min(0).max(1),
  category: z.enum(["low", "medium", "high"]),
  rewrite_needed: z.boolean(),
  reasons: z.array(z.string().max(500)).max(12),
});
export interface ClassificationResult {
  risk: number;
  category: "low" | "medium" | "high";
  rewriteNeeded: boolean;
  reasons: string[];
  provider: string;
}
export interface RefusalClassifier {
  classify(input: ClassificationInput): Promise<ClassificationResult>;
}
export function category(
  risk: number,
  rewrite = 0.4,
  high = 0.72,
): ClassificationResult["category"] {
  return risk < rewrite ? "low" : risk < high ? "medium" : "high";
}
