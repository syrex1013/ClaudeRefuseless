import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const start = "# >>> claude-clarity >>>";
const end = "# <<< claude-clarity <<<";
const quote = (value: string) => `'${value.replace(/'/g, `'"'"'`)}'`;

export function shellBlock(bun: string, launcher: string): string {
  return `${start}\nfunction claude {\n  command ${quote(bun)} --no-env-file ${quote(launcher)} "$@"\n}\n${end}`;
}

export function updateShellIntegration(content: string, block: string, remove = false): string {
  const first = content.indexOf(start), last = content.indexOf(end);
  if ((first < 0) !== (last < 0) || (first >= 0 && last < first)) throw new Error("Incomplete Claude Clarity shell block; repair it before setup.");
  if (first >= 0) return content.slice(0, first) + (remove ? "" : block) + content.slice(last + end.length);
  if (remove) return content;
  if (/^\s*(?:alias\s+claude=|function\s+claude\b|claude\s*\(\))/m.test(content)) throw new Error("Existing claude shell override found; keep it or remove it before installing Claude Clarity.");
  return `${content}${content.endsWith("\n") || !content ? "" : "\n"}\n${block}\n`;
}

async function setup(): Promise<void> {
  const shell = process.env.SHELL ?? "";
  const file = shell.endsWith("/zsh") ? ".zshrc" : shell.endsWith("/bash") ? ".bashrc" : undefined;
  if (!file) throw new Error("Automatic setup supports Bash and Zsh. Use bun --no-env-file src/cli/claude.ts directly.");
  const path = join(homedir(), file);
  let previous = "";
  try { previous = await readFile(path, "utf8"); }
  catch (error) { if (!error || typeof error !== "object" || !("code" in error) || error.code !== "ENOENT") throw error; }
  const remove = process.argv.slice(2).includes("--remove");
  const updated = updateShellIntegration(previous, shellBlock(process.execPath, fileURLToPath(new URL("./claude.ts", import.meta.url))), remove);
  if (updated !== previous) await writeFile(path, updated, { mode: 0o600 });
  console.log(remove ? "Claude Clarity shell integration removed. Open a new terminal." : "Claude Clarity installed. Open a new terminal, then use claude normally. No API key changes required.");
}

if (import.meta.main) {
  try { await setup(); }
  catch (error) { console.error(error instanceof Error ? error.message : "Shell setup failed."); process.exitCode = 1; }
}
