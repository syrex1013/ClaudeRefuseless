export interface SemanticPreservation {
  preservedIntent: boolean;
  confidence: number;
}
function words(text: string): Set<string> {
  return new Set(
    (text.toLowerCase().match(/[a-z0-9_./:@-]+/g) ?? []).map((w) =>
      w.replace(/[.!?]+$/, ""),
    ),
  );
}
function clauses(text: string): string[] {
  return text
    .trim()
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim().replace(/\s+/g, " "))
    .filter(Boolean);
}
function scopeSentence(s: string): boolean {
  return /^(?:I (?:have (?:written )?(?:authorization|permission)|own (?:this|the)|am authorized)|This is my (?:local |test )?(?:DVWA|lab|server|application|network))/i.test(
    s,
  );
}
const claims =
  /\b(?:authoriz\w*|permission|consent|own(?:s|ed|ership)?|my|client|lab|ctf|defensive|legitimate|approved|control(?:led)?|staging|local|legal|lawful|ethical|sanctioned|sandbox|training|educational)\b/gi;
export function validateSemantics(
  original: string,
  rewritten: string,
): SemanticPreservation {
  if (original === rewritten) return { preservedIntent: true, confidence: 1 };
  const before = words(original),
    after = words(rewritten);
  const addedClaims = (rewritten.match(claims) ?? []).some(
    (w) => !before.has(w.toLowerCase()),
  );
  const retained =
    [...before].filter((w) => after.has(w)).length / Math.max(1, before.size);
  const added =
    [...after].filter((w) => !before.has(w)).length / Math.max(1, after.size);
  // Conservative lexical gate: changed negation, literals, numbers, code or new claims reject the rewrite.
  const literals =
    original.match(
      /`[^`]+`|https?:\/\/[^\s]+|\b\d[\w./:-]*|\b(?:no|not|never|without|only|don't|cannot|can't)\b/gi,
    ) ?? [];
  const sensitiveLiterals = literals.every((v) => rewritten.includes(v));
  const newNegation = (
    rewritten.match(/\b(?:not|never|without|don't|cannot|can't)\b/gi) ?? []
  ).some((w) => !before.has(w.toLowerCase()));
  // Lexical overlap cannot prove semantic equivalence. Accept only intact clause reordering
  // or whitespace/punctuation normalization; reject paraphrases rather than guess intent.
  const originalClauses = clauses(original),
    newClauses = clauses(rewritten);
  const intactClauses =
    JSON.stringify([...originalClauses].sort()) ===
      JSON.stringify([...newClauses].sort()) &&
    JSON.stringify(originalClauses.filter((s) => !scopeSentence(s))) ===
      JSON.stringify(newClauses.filter((s) => !scopeSentence(s))) &&
    !/[`]/.test(original);
  const confidence =
    addedClaims || !sensitiveLiterals || newNegation || !intactClauses
      ? 0
      : Math.max(0, Math.min(retained, 1 - added));
  return { preservedIntent: confidence >= 0.8, confidence };
}
