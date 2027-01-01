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
  // Multi-word proper names ("Cedar Studio") — tokens a rewrite must keep.
  for (const match of text.matchAll(/\b[A-Z][a-zA-Z'’-]+(?:\s+[A-Z][a-zA-Z'’-]+)+\b/g)) push(match[0]);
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

export function buildRewriteMessages(
  text: string,
  tone: ToneId,
  hint?: string,
): { role: "system" | "user"; content: string }[] {
  const tonePrompt = hint ? `${TONE_PROMPTS[tone]} ${hint}` : TONE_PROMPTS[tone];
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `${tonePrompt}\n\nDraft:\n${text}` },
  ];
}

const CONTRACTION_RULES: [RegExp, string][] = [
  [/\bit's\b/gi, "it is"],
  [/\bwe're\b/gi, "we are"],
  [/\bthey're\b/gi, "they are"],
  [/\bcan't\b/gi, "cannot"],
  [/\bdon't\b/gi, "do not"],
  [/\bwon't\b/gi, "will not"],
  [/\bisn't\b/gi, "is not"],
  [/\bdoesn't\b/gi, "does not"],
  [/\bI'm\b/g, "I am"],
];

const FILLER_RULES: [RegExp, string][] = [
  [/\bin order to\b/gi, "to"],
  [/\bdue to the fact that\b/gi, "because"],
  [/\bat this point in time\b/gi, "now"],
  [/\bthe majority of\b/gi, "most"],
  [/\b(?:really|very|quite|basically|actually|literally|simply)\s+/gi, ""],
];

/** Deterministic last-resort rewrite used when the checkpoint cannot run or
 * dropped a fact: it edits wording only (contractions per tone, filler
 * removal), so every number, date, name and quotation survives by
 * construction. */
export function lightRewrite(text: string, tone: ToneId): string {
  let value = text;
  if (tone === "formal") {
    for (const [pattern, replacement] of CONTRACTION_RULES) value = value.replace(pattern, replacement);
  } else if (tone === "friendly") {
    value = value
      .replace(/\bdo not\b/gi, "don't")
      .replace(/\bcannot\b/gi, "can't")
      .replace(/\bwill not\b/gi, "won't")
      .replace(/\bit is\b/g, "it's");
  } else if (tone === "concise") {
    for (const [pattern, replacement] of FILLER_RULES) value = value.replace(pattern, replacement);
  } else {
    value = value.replace(/\butilize\b/gi, "use").replace(/\bcommence\b/gi, "start");
  }
  return value
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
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
