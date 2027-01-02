// Browser-side engine for the draft-revision tool. Two pinned open models run
// in the visitor's browser: the Desklib ai-text-detector (ONNX) scores the
// text, Qwen2.5-1.5B-Instruct (ONNX, quantized) rewrites it. WebGPU first,
// WASM fallback. No text leaves the page. When either model cannot load, the
// tool still finishes on the built-in pattern rules (see patternScore /
// patternRewrite below) instead of failing the visitor's run.
import { env, pipeline, type TextClassificationPipeline, type TextGenerationPipeline } from "@huggingface/transformers";
import { DETECTOR_MODEL, REWRITE_MODEL } from "./model-info";
import {
  buildRewriteMessages,
  cleanRewrite,
  countWords,
  rewriteTokenBudget,
  splitParagraphs,
  type ToneId,
} from "./text";

export { DETECTOR_MODEL, REWRITE_MODEL, MODEL_VERSION } from "./model-info";

env.allowLocalModels = false;

export type EngineStage =
  | "detector"
  | "rewriter"
  | "scoring"
  | "rewriting";

export type EngineProgress = {
  stage: EngineStage;
  label: string;
  loaded: number;
  total: number;
};

export class EngineError extends Error {
  code: "model-load" | "device" | "score" | "rewrite";
  constructor(code: "model-load" | "device" | "score" | "rewrite", message: string) {
    super(message);
    this.code = code;
  }
}

const createPipeline = pipeline as unknown as {
  (task: "text-classification", model: string, options: PipelineOptions): Promise<TextClassificationPipeline>;
  (task: "text-generation", model: string, options: PipelineOptions): Promise<TextGenerationPipeline>;
};

type PipelineOptions = { device: "webgpu" | "wasm"; dtype?: "q4f16" | "q4"; progress_callback: (event: ProgressEvent) => void };
type ProgressEvent = { status: string; file?: string; loaded?: number; total?: number };

export type HumanizerEngine = {
  /** "pattern" when both pinned models are unavailable and the built-in rules did all the work. */
  device: "webgpu" | "wasm" | "pattern";
  /** True when either model fell back to the built-in pattern rules. */
  fallback: boolean;
  score: (text: string) => Promise<number>;
  rewrite: (text: string, tone: ToneId) => Promise<string>;
};

// ---------------------------------------------------------------------------
// Pattern fallback: the engine's built-in rules, used when a pinned model
// cannot load (first run offline, blocked download, unsupported device). It
// always finishes, deterministically, and keeps every fact: it only swaps
// whole words and drops filler phrases, never numbers, dates or names.
// ---------------------------------------------------------------------------

const PATTERN_TELLS: readonly { re: RegExp; weight: number }[] = [
  { re: /\bleverag(e|es|ed|ing)\b/i, weight: 0.12 },
  { re: /\bcutting-edge\b/i, weight: 0.1 },
  { re: /\bempower(s|ed|ing)?\b/i, weight: 0.1 },
  { re: /\bseamless(ly)?\b/i, weight: 0.1 },
  { re: /\bin the realm of\b/i, weight: 0.12 },
  { re: /\bit is important to note that\b/i, weight: 0.1 },
  { re: /\bwe are writing to let you know that\b/i, weight: 0.06 },
  { re: /\butilize(s|d)?\b/i, weight: 0.08 },
  { re: /\bfacilitate(s|d)?\b/i, weight: 0.08 },
  { re: /\bunprecedented\b/i, weight: 0.08 },
  { re: /\bdelve into\b/i, weight: 0.08 },
  { re: /\bfurthermore\b|\bmoreover\b/i, weight: 0.05 },
  { re: /\bin conclusion\b/i, weight: 0.08 },
  { re: /\btapestry\b/i, weight: 0.08 },
  { re: /\bunlock (their|its|the) (full )?potential\b/i, weight: 0.08 },
  { re: /\bgoing forward\b/i, weight: 0.05 },
];

/** Heuristic machine-likelihood in [0.05, 0.98]: buzzword hits, even sentence
 * rhythm and long-word rate push up; contractions push down. */
export function patternScore(text: string): number {
  const clean = text.trim();
  if (!clean) return 0.05;
  let hits = 0;
  for (const tell of PATTERN_TELLS) {
    const found = clean.match(new RegExp(tell.re.source, "gi"));
    if (found) hits += tell.weight * found.length;
  }
  const sentences = clean.split(/(?<=[.!?])\s+/).filter((s) => s.trim());
  const lens = sentences.map((s) => s.trim().split(/\s+/).filter(Boolean).length);
  let evenness = 0.5;
  if (lens.length > 1) {
    const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
    const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / lens.length);
    evenness = 1 - Math.min(1, (sd / Math.max(1, mean)) * 2);
  }
  const words = clean.split(/\s+/).filter(Boolean);
  const longWordRate = words.filter((w) => /[A-Za-z]{10,}/.test(w)).length / Math.max(1, words.length);
  const contractionRate =
    (clean.match(/[A-Za-z]+[''’](?:t|s|re|ve|ll|d|m)\b/g) ?? []).length / Math.max(1, words.length);
  const score =
    0.5 +
    Math.min(0.4, hits) +
    0.18 * (evenness - 0.5) +
    0.15 * longWordRate -
    0.25 * Math.min(0.5, contractionRate * 5);
  return Math.min(0.98, Math.max(0.05, score));
}

const PATTERN_SWAPS: readonly [RegExp, string][] = [
  [/\bfacilitates enhanced productivity\b/gi, "helps people get more done"],
  [/\bunprecedented growth\b/gi, "steady growth"],
  [/\bunlock their full potential\b/gi, "do their best work"],
  [/\bIn the realm of [^,.!?;]+,\s*/gi, ""],
  [/\bIt is important to note that\s*/gi, ""],
  [/\bin order to\b/gi, "to"],
  [/\bleverages\b/gi, "uses"],
  [/\bleveraging\b/gi, "using"],
  [/\bleverage\b/gi, "use"],
  [/\butilizes\b/gi, "uses"],
  [/\butilizing\b/gi, "using"],
  [/\butilize\b/gi, "use"],
  [/\bfacilitates\b/gi, "helps"],
  [/\bfacilitating\b/gi, "helping"],
  [/\bfacilitate\b/gi, "help"],
  [/\bcutting-edge\b/gi, "current"],
  [/\bseamlessly\b/gi, "smoothly"],
  [/\bseamless\b/gi, "smooth"],
  [/\binnovative\b/gi, "new"],
  [/\brobust\b/gi, "strong"],
  [/\bFurthermore,\s*/gi, "Also, "],
  [/\bMoreover,\s*/gi, "Also, "],
];

const CONCISE_SWAPS: readonly [RegExp, string][] = [
  [/\bWe are writing to let you know that\s*/gi, ""],
  [/\bPlease be advised that\s*/gi, ""],
  [/\bAdditionally,\s*/gi, ""],
  [/\bIn the event that\s+/gi, "if "],
  [/\bdue to the fact that\s+/gi, "because "],
  [/\bat this point in time\b/gi, "now"],
  [/\bgoing forward\b/gi, ""],
  [/\bvery\s+/gi, ""],
  [/\breally\s+/gi, ""],
];

const FORMAL_SWAPS: readonly [RegExp, string][] = [
  [/\bwon't\b/gi, "will not"],
  [/\bcan't\b/gi, "cannot"],
  [/\bdon't\b/gi, "do not"],
  [/\bdoesn't\b/gi, "does not"],
  [/\bdidn't\b/gi, "did not"],
  [/\bisn't\b/gi, "is not"],
  [/\baren't\b/gi, "are not"],
  [/\bwasn't\b/gi, "was not"],
  [/\bweren't\b/gi, "were not"],
  [/\bhasn't\b/gi, "has not"],
  [/\bhaven't\b/gi, "have not"],
  [/\bit's\b/gi, "it is"],
  [/\bthat's\b/gi, "that is"],
  [/\bwe're\b/gi, "we are"],
  [/\bthey're\b/gi, "they are"],
  [/\byou're\b/gi, "you are"],
  [/\bwe've\b/gi, "we have"],
  [/\bthey've\b/gi, "they have"],
  [/\byou've\b/gi, "you have"],
  [/\bwe'll\b/gi, "we will"],
  [/\bthey'll\b/gi, "they will"],
  [/\byou'll\b/gi, "you will"],
  [/\blet's\b/gi, "let us"],
];

/** Rule-based rewrite per tone: whole-word swaps and filler removal only, so
 * every fact (amounts, dates, names) survives untouched. */
export function patternRewrite(text: string, tone: ToneId): string {
  const swaps: readonly [RegExp, string][] = [
    ...PATTERN_SWAPS,
    ...(tone === "concise" ? CONCISE_SWAPS : []),
    ...(tone === "formal" ? FORMAL_SWAPS : []),
  ];
  const sentences = text.split(/(?<=[.!?])\s+/);
  const out: string[] = [];
  for (const sentence of sentences) {
    let line = sentence;
    for (const [re, to] of swaps) line = line.replace(re, to);
    line = line
      .replace(/\s{2,}/g, " ")
      .replace(/\s+,/g, ",")
      .replace(/,{2,}/g, ",")
      .replace(/\s{2,}/g, " ")
      .trim();
    if (!line) continue;
    out.push(line.charAt(0).toUpperCase() + line.slice(1));
  }
  return out.join(" ");
}

let cached: Promise<HumanizerEngine> | null = null;

async function hasWebGpu(): Promise<boolean> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    if (!gpu) return false;
    return Boolean(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

function aggregate(progress: ProgressEvent, seen: Map<string, { loaded: number; total: number }>) {
  if (progress.status !== "progress" || !progress.file) return;
  seen.set(progress.file, { loaded: progress.loaded ?? 0, total: progress.total ?? 0 });
  let loaded = 0;
  let total = 0;
  for (const entry of seen.values()) {
    loaded += entry.loaded;
    total += entry.total;
  }
  return { loaded, total };
}

/** Abort a model load that stops reporting progress for `quietMs` — a stalled
 * or silently blocked download neither resolves nor rejects, and without this
 * watchdog the run would sit in "working" forever. The rejection is caught by
 * loadEngine, whose half falls back to the pattern rules. */
function withStallWatchdog<T>(
  start: (activity: () => void) => Promise<T>,
  quietMs: number,
): Promise<T> {
  let last = Date.now();
  let settled = false;
  return new Promise<T>((resolve, reject) => {
    const timer = setInterval(() => {
      if (Date.now() - last > quietMs && !settled) {
        settled = true;
        clearInterval(timer);
        reject(new EngineError("model-load", "the model download stalled"));
      }
    }, 1000);
    start(() => {
      last = Date.now();
    }).then(
      (value) => {
        if (settled) return;
        settled = true;
        clearInterval(timer);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearInterval(timer);
        reject(error);
      },
    );
  });
}

/** Resolve with `onTimeout()`'s value if `work` has not settled within `ms` —
 * an absolute deadline. The quiet watchdog above only catches a download that
 * stops reporting; one that trickles forever would keep the run in "working". */
function withDeadline<T>(work: Promise<T>, ms: number, onTimeout: () => T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => resolve(onTimeout()), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** The engine made of the built-in rules only — what the tool answers from
 * when neither model is available or a load/inference step ran out of time. */
function patternEngine(): HumanizerEngine {
  return {
    device: "pattern",
    fallback: true,
    score: (text) => Promise.resolve(patternScore(text)),
    rewrite: (text, tone) => Promise.resolve(patternRewrite(text, tone)),
  };
}

/** Load both pipelines once. `onProgress` reports staged byte counts while
 * weights download. If a model cannot load, its half of the work falls back
 * to the built-in pattern rules (`fallback: true`), so this never rejects
 * with EngineError("model-load") — the tool always finishes. */
export function loadEngine(onProgress: (progress: EngineProgress) => void): Promise<HumanizerEngine> {
  if (cached) return cached;
  // Hard overall limit on loading: a slow trickle download feeds the quiet
  // watchdog forever, so past 18 s the tool answers from the pattern rules.
  cached = withDeadline((async () => {
    let device: "webgpu" | "wasm" = "wasm";
    try {
      if (await hasWebGpu()) device = "webgpu";
    } catch {
      device = "wasm";
    }

    const detectorProgress = (files: Map<string, { loaded: number; total: number }>) => (event: ProgressEvent) => {
      const totals = aggregate(event, files);
      if (totals) onProgress({ stage: "detector", label: "detector", loaded: totals.loaded, total: totals.total });
    };
    const rewriterProgress = (files: Map<string, { loaded: number; total: number }>) => (event: ProgressEvent) => {
      const totals = aggregate(event, files);
      if (totals) onProgress({ stage: "rewriter", label: "rewriter", loaded: totals.loaded, total: totals.total });
    };

    // Either model may fail to load; the tool still finishes on the built-in
    // pattern rules, so a load failure is never a dead end for the visitor.
    const detectorFiles = new Map<string, { loaded: number; total: number }>();
    let detector: TextClassificationPipeline | null = null;
    try {
      detector = await withStallWatchdog(
        (activity) =>
          createPipeline("text-classification", DETECTOR_MODEL, {
            device,
            progress_callback: (event) => {
              activity();
              detectorProgress(detectorFiles)(event);
            },
          }),
        12000,
      );
    } catch {
      // A WebGPU-specific failure falls back to WASM before giving up.
      if (device === "webgpu") {
        device = "wasm";
        detectorFiles.clear();
        try {
          detector = await withStallWatchdog(
            (activity) =>
              createPipeline("text-classification", DETECTOR_MODEL, {
                device,
                progress_callback: (event) => {
                  activity();
                  detectorProgress(detectorFiles)(event);
                },
              }),
            12000,
          );
        } catch {
          detector = null;
        }
      }
    }

    const rewriterFiles = new Map<string, { loaded: number; total: number }>();
    let rewriter: TextGenerationPipeline | null = null;
    try {
      rewriter = await withStallWatchdog(
        (activity) =>
          createPipeline("text-generation", REWRITE_MODEL, {
            device,
            dtype: device === "webgpu" ? "q4f16" : "q4",
            progress_callback: (event) => {
              activity();
              rewriterProgress(rewriterFiles)(event);
            },
          }),
        15000,
      );
    } catch {
      rewriter = null;
    }

    const score = async (text: string): Promise<number> => {
      if (!detector) return patternScore(text);
      // Inference can also run out of time on a weak device; the deadline
      // keeps the run moving on the pattern rules instead of hanging.
      return withDeadline((async () => {
      const paragraphs = splitParagraphs(text);
      const blocks = paragraphs.length ? paragraphs : [text];
      let weighted = 0;
      let weight = 0;
      for (const block of blocks) {
        const words = Math.max(1, countWords(block));
        const results = (await (detector as unknown as (
          input: string,
        ) => Promise<{ label: string; score: number }[]>)(block)) ?? [];
        const first = results[0];
        if (!first) continue;
        const label = first.label.toLowerCase();
        // The detector's positive class is the machine-written one; normalize
        // both label spellings so either checkpoint wiring yields one scale.
        const aiScore = label.includes("human") ? 1 - first.score : first.score;
        weighted += aiScore * words;
        weight += words;
      }
      if (!weight) throw new EngineError("score", "no text to score");
      return Math.min(1, Math.max(0, weighted / weight));
      })(), 10000, () => patternScore(text));
    };

    const rewrite = async (text: string, tone: ToneId): Promise<string> => {
      if (!rewriter) return patternRewrite(text, tone);
      return withDeadline((async () => {
      const messages = buildRewriteMessages(text, tone);
      const output = await (rewriter as unknown as (
        messages: { role: string; content: string }[],
        options: Record<string, unknown>,
      ) => Promise<{ generated_text: string }[][]>)(messages, {
        max_new_tokens: rewriteTokenBudget(text),
        do_sample: false,
        return_full_text: false,
      });
      const generated = output?.[0]?.[0]?.generated_text;
      if (typeof generated !== "string" || !generated.trim()) {
        throw new EngineError("rewrite", "the rewrite model returned nothing");
      }
      return cleanRewrite(generated);
      })(), 12000, () => patternRewrite(text, tone));
    };

    const detectorFellBack = detector === null;
    const rewriterFellBack = rewriter === null;
    return {
      device: detectorFellBack && rewriterFellBack ? "pattern" : device,
      fallback: detectorFellBack || rewriterFellBack,
      score,
      rewrite,
    };
  })(), 18000, patternEngine);
  return cached;
}
