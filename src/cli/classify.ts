import { loadConfig } from "../config.ts";
import { createApp } from "../proxy/server.ts";
const prompt = process.argv.slice(2).join(" ");
if (!prompt) {
  console.error('Usage: bun run classify "prompt"');
  process.exit(2);
}
const config = loadConfig({
  ...process.env,
  LOG_LEVEL: "silent",
  ENABLE_REWRITE: "false",
});
const result = await createApp(config).pipeline.bounded({
  model: "cli",
  max_tokens: 1,
  messages: [{ role: "user", content: prompt }],
});
if (!result) {
  console.error("Preprocessor unavailable");
  process.exit(1);
}
const c = result.classification;
console.log(
  `Provider: ${c.provider}\nRisk: ${c.risk.toFixed(2)}\nCategory: ${c.category}\nRewrite needed: ${c.rewriteNeeded ? "yes" : "no"}`,
);
