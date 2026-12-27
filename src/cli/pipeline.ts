import { loadConfig } from "../config.ts";
import { createApp } from "../proxy/server.ts";
const prompt = process.argv.slice(2).join(" ");
if (!prompt) {
  console.error('Usage: bun run pipeline "prompt"');
  process.exit(2);
}
const result = await createApp(
  loadConfig({ ...process.env, LOG_LEVEL: "silent" }),
).pipeline.bounded({
  model: "cli",
  max_tokens: 1,
  messages: [{ role: "user", content: prompt }],
});
if (!result) {
  console.error("Preprocessor unavailable");
  process.exit(1);
}
const { redact } = await import("../security/redact.ts");
console.log(
  `Original Risk: ${result.classification.risk.toFixed(2)}\nScope Evidence: ${redact(JSON.stringify(result.scope))}\nRewrite: ${redact(result.rewrittenPrompt)}\nNew Risk: ${result.recheck?.risk.toFixed(2) ?? "not rechecked"}\nSemantic Preservation: ${JSON.stringify(result.semanticPreservation)}`,
);
