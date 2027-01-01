// Shared text helpers for the draft-revision tool: paragraph splitting, word
// counting, fact tokens worth guarding, and per-tone rewrite prompts. Pure
// functions, no model code — the engine imports these.

export type ToneId = "plain" | "friendly" | "formal" | "concise";

export const TONES: { id: ToneId; label: string }[] = [
  { id: "plain", label: "Plain professional" },
  { id: "friendly", label: "Friendly" },
  { id: "formal", label: "Formal" },
  { id: "concise", label: "Concise" },
];

export const SHORT_TEXT_WORDS = 40;

/** Split into blocks the way the tool shows them: double newline first, then
 * single newlines inside long blocks. Empty blocks are dropped. */
export function splitParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
}

export function countWords(text: string): number {
  const matches = text.match(/[\p{L}\p{N}'’-]+/gu);
  return matches ? matches.length : 0;
}

/** Fact tokens a rewrite must not lose: money, percentages, month-day dates,
 * years, and quoted strings. Kept conservative on purpose — these are tokens
 * the tool can verify mechanically, so every chip is honest. */
export function factTokens(text: string): string[] {
  const found: string[] = [];
  const push = (value: string) => {
    const token = value.trim();
    if (token && !found.some((existing) => existing.toLowerCase() === token.toLowerCase())) found.push(token);
  };
  for (const match of text.matchAll(/\$\s?\d[\d.,]*/g)) push(match[0]);
  for (const match of text.matchAll(/\d+(?:\.\d+)?\s?%/g)) push(match[0]);
  for (const match of text.matchAll(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?\b/g)) push(match[0]);
  for (const match of text.matchAll(/\b\d{4}\b/g)) push(match[0]);
  for (const match of text.matchAll(/"([^"]{2,80})"/g)) push(`"${match[1]}"`);
  return found;
}

/** Facts missing from a candidate rewrite, compared case-insensitively. */
export function missingFacts(source: string, candidate: string): string[] {
  const lower = candidate.toLowerCase();
  return factTokens(source).filter((token) => !lower.includes(token.toLowerCase()));
}

const SYSTEM_PROMPT =
  "You rewrite English prose for a working writer. Keep every fact, number, " +
  "date, name and quotation exactly as given. Never add facts that are not " +
  "in the draft. Keep the paragraph breaks. Reply with the rewritten text " +
  "only — no commentary, no notes, no quotation marks around it.";

const TONE_PROMPTS: Record<ToneId, string> = {
  plain:
    "Rewrite the draft in a plain professional voice: direct sentences and " +
    "neutral wording, no slang, no filler.",
  friendly:
    "Rewrite the draft in a friendly, warm voice: natural contractions and " +
    "a welcoming tone, still professional and truthful.",
  formal:
    "Rewrite the draft in a formal voice: complete sentences, a precise " +
    "formal register, no contractions.",
  concise:
    "Rewrite the draft concisely: cut filler words and keep the meaning, " +
    "names, numbers, dates and quotes exactly. Shortest correct form.",
};

export function buildRewriteMessages(text: string, tone: ToneId): { role: "system" | "user"; content: string }[] {
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `${TONE_PROMPTS[tone]}\n\nDraft:\n${text}` },
  ];
}

/** Strip chatter some small models add around the rewrite. */
export function cleanRewrite(output: string): string {
  let value = output.trim();
  value = value.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/i, "");
  value = value.replace(/^(?:here(?:'s| is) the (?:rewritten|revised)[^:\n]*:)\s*/i, "");
  value = value.replace(/^(?:rewritten (?:draft|text)[^:\n]*:)\s*/i, "");
  if (value.startsWith('"') && value.endsWith('"') && !value.slice(1, -1).includes('"')) {
    value = value.slice(1, -1);
  }
  return value.trim();
}

/** Rough token budget for a chunk so generation stays inside the window. */
export function rewriteTokenBudget(text: string): number {
  const words = countWords(text);
  return Math.min(1024, Math.max(96, Math.ceil(words * 2.4)));
}
