export function redact(
  input: string,
  knownSecrets: readonly string[] = [],
): string {
  let text = input;
  for (const key of knownSecrets)
    if (key.length >= 4) text = text.split(key).join("[REDACTED]");
  return text
    .replace(
      /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,
      "[REDACTED PRIVATE KEY]",
    )
    .replace(
      /\b(?:sk-ant-|sk-proj-|sk-or-|sk-kilo-|kilo-|sk-)[A-Za-z0-9_-]+/g,
      "[REDACTED KEY]",
    )
    .replace(/\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]+/g, "[REDACTED TOKEN]")
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, "[REDACTED AWS KEY]")
    .replace(
      /\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
      "[REDACTED JWT]",
    )
    .replace(/\bBearer\s+[^\s,;"']+/gi, "Bearer [REDACTED]")
    .replace(
      /((?:authorization|cookie|set-cookie)\s*[:=]\s*)[^\r\n]+/gi,
      "$1[REDACTED]",
    )
    .replace(
      /(["']?(?:password|passwd|pwd|api[_-]?key|access[_-]?token|secret[_-]?access[_-]?key)["']?\s*[=:]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi,
      "$1[REDACTED]",
    );
}
