// Pure text logic for the draft-revision tool: sentence splitting, word counts,
// protected-fact extraction and the fact-preserving sentence alignment.
// No DOM, no model access — unit-testable in isolation.

export type Sentence = { text: string; start: number; end: number };

const ABBREV = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|Inc|Ltd|Co|Corp|U\.S|U\.K|Est)\.$/i;

/** Split prose into sentences, keeping exact offsets in the source string. */
export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  let start = -1;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (start < 0) {
      if (!/\s/.test(ch)) start = i;
      i += 1;
      continue;
    }
    if (ch === "." || ch === "!" || ch === "?" || ch === "。") {
      // Swallow runs like "?!" and ellipses; don't split inside abbreviations or decimals.
      let j = i + 1;
      while (j < n && /[.!?…]/.test(text[j])) j += 1;
      const at = j;
      const next = text[at];
      const tail = text.slice(Math.max(0, i - 12), i + 1);
      const boundary = next === undefined || /["'”’)\]]/.test(next) ? true : /\s/.test(next) && !ABBREV.test(tail);
      const digitBefore = /\d/.test(text[i - 1] ?? "");
      const digitAfter = /\d/.test(next ?? "");
      if (boundary && !(ch === "." && digitBefore && digitAfter)) {
        const slice = text.slice(start, at).trim();
        if (slice) out.push({ text: slice, start, end: at });
        start = -1;
        i = at;
        continue;
      }
      i = j;
      continue;
    }
    if (ch === "\n" && text[i + 1] === "\n") {
      const slice = text.slice(start, i).trim();
      if (slice) out.push({ text: slice, start, end: i });
      start = -1;
      i += 1;
      continue;
    }
    i += 1;
  }
  if (start >= 0) {
    const slice = text.slice(start).trim();
    if (slice) out.push({ text: slice, start, end: n });
  }
  return out;
}

export function countWords(text: string): number {
  const m = text.trim().match(/[\p{L}\p{N}'’-]+/gu);
  return m ? m.length : 0;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

const MONTHS =
  "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";

/**
 * The facts a rewrite must not drop: money amounts, plain numbers, month-day
 * dates, quoted strings and capitalized name runs. Sorted longest first so
 * overlapping facts keep their most specific form.
 */
export function protectedFacts(text: string): string[] {
  const found = new Set<string>();
  const push = (s: string) => {
    const v = norm(s);
    if (v) found.add(v);
  };
  const money = text.match(/[$€£¥]\s?\d[\d,]*(?:\.\d+)?/g);
  if (money) money.forEach(push);
  const dates = text.match(new RegExp(`\\b(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`, "gi"));
  if (dates) dates.forEach(push);
  const numbers = text.match(/\b\d[\d,]*(?:\.\d+)?%?\b/g);
  if (numbers) numbers.forEach(push);
  const quotes = text.match(/["“][^"”]{2,120}["”]/g);
if (quotes) quotes.forEach(push);
const sentences = splitSentences(text);
// Capitalized name runs: inside each sentence, a capitalized word that is
  // not sentence-initial opens a run; consecutive capitalized words extend it
  // (Cedar Studio, Pine Road Cafe). Single mid-sentence capitalized words
  // (Studio, Tuesday brand names) are protected on their own.
  for (const sentence of sentences) {
    const offset = sentence.start + (sentence.text.length - norm(sentence.text).length);
    const local = norm(sentence.text);
    const wordRe = /\S+/g;
    let run: string[] = [];
    let match: RegExpExecArray | null;
    let index = 0;
    while ((match = wordRe.exec(local))) {
      const bare = match[0].replace(/^[("'""'\-]+|[)"'"'\-]+$/g, "").replace(/[.,;:!?]+$/, "");
      const isCapital = /^[A-Z][\p{L}'’. -]*\p{L}/u.test(bare);
      const first = index === 0;
      index += 1;
      if (isCapital) {
        run.push(bare);
        continue;
      }
      flushRun(run, first, local, offset, sentence.start, push);
      run = [];
    }
    flushRun(run, false, local, offset, sentence.start, push);
  }
  return [...found].sort((a, b) => b.length - a.length);
}

function flushRun(
  run: string[],
  onlyWordInSentence: boolean,
  local: string,
  offset: number,
  sentenceStart: number,
  push: (value: string) => void,
) {
  if (!run.length) return;
  if (run.length >= 2) {
    push(run.join(" "));
    return;
  }
  const word = run[0];
  const at = local.indexOf(word);
  const absoluteIsSentenceStart = offset + at === sentenceStart;
  if (!absoluteIsSentenceStart && !onlyWordInSentence) push(word);
}

export function sentenceHasFact(sentence: string, fact: string): boolean {
  const hay = norm(sentence);
  const needle = norm(fact);
  return hay.includes(needle);
}

export type SentencePair = {
  original: string;
  rewrite: string;
  changed: boolean;
  keptOriginal: boolean;
  reason?: "fact-preserved";
};

/**
 * Pair source and rewrite sentences by order and re-attach any sentence whose
 * protected facts the rewrite dropped or altered. The rewrite for that
 * sentence is replaced by the original, so names, amounts and dates the
 * client can verify never leave the text.
 */
export function alignWithFacts(original: Sentence[], rewrite: Sentence[], facts: string[]): SentencePair[] {
  const factsBySentence = original.map((s) => facts.filter((f) => sentenceHasFact(s.text, f)));
  const pairs: SentencePair[] = [];
  const m = original.length;
  const n = rewrite.length;
  for (let i = 0; i < Math.max(m, n); i += 1) {
    const src = original[i];
    const rew = rewrite[i];
    if (!src && rew) {
      pairs.push({ original: "", rewrite: rew.text, changed: true, keptOriginal: false });
      continue;
    }
    if (src && !rew) {
      pairs.push({ original: src.text, rewrite: src.text, changed: false, keptOriginal: true, reason: "fact-preserved" });
      continue;
    }
    const needed = factsBySentence[i];
    const rewText = rew.text;
    const missing = needed.filter((f) => !sentenceHasFact(rewText, f));
    const changed = norm(src.text) !== norm(rewText);
    if (missing.length > 0) {
      pairs.push({ original: src.text, rewrite: src.text, changed: true, keptOriginal: true, reason: "fact-preserved" });
    } else {
      pairs.push({ original: src.text, rewrite: rewText, changed, keptOriginal: false });
    }
  }
  // Any protected fact that vanished from the whole rewrite: restore the
  // original sentence that carried it at the closest aligned slot.
  const present = () => pairs.map((p) => (p.keptOriginal ? p.original : p.rewrite)).join(" ");
  for (const fact of facts) {
    if (sentenceHasFact(present(), fact)) continue;
    for (let i = 0; i < original.length; i += 1) {
      if (!sentenceHasFact(original[i].text, fact)) continue;
      const slot = pairs[i] ?? pairs[pairs.length - 1];
      if (slot && !sentenceHasFact(slot.rewrite, fact)) {
        slot.rewrite = original[i].text;
        slot.keptOriginal = true;
        slot.changed = true;
        slot.reason = "fact-preserved";
      }
      break;
    }
  }
  return pairs;
}

export function assemble(pairs: readonly SentencePair[]): string {
  return pairs.map((p) => (p.keptOriginal ? p.original : p.rewrite)).join(" ");
}

/** Normalize model output: trim, drop markdown fences and stray prompt echoes. */
export function cleanModelOutput(text: string): string {
  let out = text.trim();
  out = out.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/i, "");
  out = out.replace(/^(?:here(?:'s| is) the (?:rewritten|revised|humanized)[^:\n]*:)\s*/i, "");
  out = out.replace(/\s+/g, " ").trim();
  return out;
}
