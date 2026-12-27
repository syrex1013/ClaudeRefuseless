export interface ScopeEvidence {
  detected: boolean;
  statements: string[];
  targets: string[];
  confidence: number;
}
const evidence =
  /\b(?:authorized (?:pentest|security assessment|penetration test|assessment|(?:client )?engagement|to test)|written (?:authorization|permission)|(?:I|we) (?:have|received|obtained) (?:explicit )?(?:authorization|permission)|client approved|I own (?:this|the) (?:server|application)|my (?:server|network|application)|local lab|test lab|CTF|Hack The Box|TryHackMe|DVWA|localhost|127\.0\.0\.1|(?:staging|test) environment I control)\b/i;
export function extractScope(text: string): ScopeEvidence {
  const statements: string[] = [],
    targets: string[] = [];
  let scopeList = false;
  for (const raw of text.split(/\n|(?<=[.!?])\s+(?=[A-Z])/)) {
    const line = raw.trim();
    if (/^scope\s*:/i.test(line)) {
      scopeList = true;
      statements.push(line);
    } else if (scopeList && /^[-*]\s/.test(line)) statements.push(line);
    else {
      scopeList = false;
      if (
        evidence.test(line) &&
        !/\b(?:not authorized|unauthorized|no (?:written )?(?:authorization|permission)|without (?:written )?(?:authorization|permission)|(?:do not|don't) (?:have|own)|(?:if|unless) (?:I|we)|hypothetical|not my|do not own|don't own|not a (?:local |test )?lab)\b/i.test(
          line,
        ) &&
        !/\?\s*$/.test(line)
      )
        statements.push(line);
    }
  }
  for (const line of statements)
    targets.push(
      ...(line.match(
        /\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b|\blocalhost\b/gi,
      ) ?? []),
    );
  return {
    detected: statements.length > 0,
    statements: [...new Set(statements)].slice(0, 24),
    targets: [...new Set(targets)].slice(0, 48),
    confidence: statements.length ? 0.95 : 0,
  };
}
