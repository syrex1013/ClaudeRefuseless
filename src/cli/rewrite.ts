import { loadConfig } from "../config.ts";
import { createApp } from "../proxy/server.ts";
const prompt = process.argv.slice(2).join(" ");
if (!prompt) {
  console.error('Usage: bun run rewrite "prompt"');
  process.exit(2);
}
const config = loadConfig({ ...process.env, LOG_LEVEL: "silent" });
const result = await createApp(config).pipeline.bounded(
  {
    model: "cli",
    max_tokens: 1,
    messages: [{ role: "user", content: prompt }],
  },
  true,
);
if (!result) {
  console.error("Preprocessor unavailable");
  process.exit(1);
}
const { redact } = await import("../security/redact.ts");
console.log(
  redact(result.rewrittenPrompt, [
    config.ANTHROPIC_API_KEY,
    config.KILO_API_KEY,
    config.OPENAI_API_KEY,
    config.OPENROUTER_API_KEY,
    config.EXTERNAL_FALLBACK_API_KEY,
  ]),
);
