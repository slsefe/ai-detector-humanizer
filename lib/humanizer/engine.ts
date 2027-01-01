// Browser-side engine for the draft-revision tool. Two pinned open models run
// in the visitor's browser: the Desklib ai-text-detector (ONNX) scores the
// text, a Qwen2.5-Instruct ONNX rewriter rewrites it — the 1.5B checkpoint on
// WebGPU, the 0.5B checkpoint where only CPU WASM fits. No text leaves the page.
import {
  env,
  pipeline,
  type TextClassificationPipeline,
  type TextGenerationPipeline,
} from "@huggingface/transformers";
import {
  DETECTOR_MODEL,
  REWRITE_MODEL,
  REWRITE_MODEL_WASM,
  REWRITE_REVISION,
  REWRITE_WASM_REVISION,
} from "./model-info";
import {
  buildRewriteMessages,
  cleanRewrite,
  countWords,
  lightRewrite,
  missingFacts,
  rewriteTokenBudget,
  splitParagraphs,
  type ToneId,
} from "./text";

export { DETECTOR_MODEL, REWRITE_MODEL, MODEL_VERSION } from "./model-info";

env.allowLocalModels = false;
// This page does not require cross-origin isolation. Run ORT in a single
// thread rather than relying on threaded WASM initialization in that context.
if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;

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

type PipelineOptions = NonNullable<Parameters<typeof pipeline>[2]>;

// This export of Desklib includes the tokenizer and the graph, but no
// config.json. The graph has one AI logit; use sigmoid, not a one-class softmax.
const detectorOptions = {
  revision: "c70d913faedf75bd47f0dca342f43f1165ee9595",
  dtype: "q8" as "q8",
  config: {
    model_type: "deberta-v2",
    architectures: ["DebertaV2ForSequenceClassification"],
    max_position_embeddings: 512,
    problem_type: "multi_label_classification",
    id2label: { 0: "AI" },
  } as unknown as PipelineOptions["config"],
};
type ProgressEvent = { status: string; file?: string; loaded?: number; total?: number };

export type HumanizerEngine = {
  device: "webgpu" | "wasm";
  score: (text: string) => Promise<number>;
  rewrite: (text: string, tone: ToneId) => Promise<string>;
};

// Only one model is resident at a time: the detector's q8 export (~476 MB) and
// a Qwen rewrite checkpoint together exceed what a 32-bit WASM heap can
// allocate. The browser cache keeps the weights, so swapping costs seconds.
let device: "webgpu" | "wasm" = "wasm";
let detector: TextClassificationPipeline | null = null;
let rewriter: TextGenerationPipeline | null = null;
let onProgress: ((progress: EngineProgress) => void) | null = null;
let cached: Promise<HumanizerEngine> | null = null;
const detectorFiles = new Map<string, { loaded: number; total: number }>();
const rewriterFiles = new Map<string, { loaded: number; total: number }>();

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

function report(stage: EngineStage, seen: Map<string, { loaded: number; total: number }>) {
  let loaded = 0;
  let total = 0;
  for (const entry of seen.values()) {
    loaded += entry.loaded;
    total += entry.total;
  }
  if (total > 0 && onProgress) onProgress({ stage, label: stage, loaded, total });
}

async function disposeModel(pipeline: TextClassificationPipeline | TextGenerationPipeline | null): Promise<void> {
  if (!pipeline) return;
  const holder = pipeline as unknown as { model?: { dispose?: () => Promise<void> } };
  try {
    if (holder.model && typeof holder.model.dispose === "function") await holder.model.dispose();
  } catch {
    // Freeing the session is best-effort; the next load succeeds regardless.
  }
}

/**
 * Serve the ONNX Runtime wasm binary from the site itself. `next build` emits
 * one ~29 MB ort-*.wasm asset; the postbuild step splits it under
 * /ort-wasm/ (no single dist file over 25 MiB). The parts are joined here and
 * handed to ORT as `wasmBinary`, so the runtime never fetches a 29 MB asset.
 */
async function preloadOrtBinary(): Promise<void> {
  const wasm = env.backends.onnx.wasm;
  if (!wasm || typeof window === "undefined") return;
  try {
    const response = await fetch("/ort-wasm/manifest.json");
    if (!response.ok) return;
    const manifest = (await response.json()) as {
      sha256?: string;
      parts?: { name: string; size: number }[];
    };
    if (!manifest?.sha256 || !manifest.parts?.length) return;
    const buffers: ArrayBuffer[] = [];
    for (const part of manifest.parts) {
      const partResponse = await fetch(`/ort-wasm/${part.name}`);
      if (!partResponse.ok) throw new Error(`part ${part.name} unavailable`);
      buffers.push(await partResponse.arrayBuffer());
    }
    const total = buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0);
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const buffer of buffers) {
      joined.set(new Uint8Array(buffer), offset);
      offset += buffer.byteLength;
    }
    const digest = await crypto.subtle.digest("SHA-256", joined);
    const hex = Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    if (hex !== manifest.sha256) throw new Error("runtime binary checksum mismatch");
    (wasm as { wasmBinary?: Uint8Array }).wasmBinary = joined;
  } catch (error) {
    console.warn("ORT runtime binary not preloaded; using the default asset path.", error);
  }
}

async function createDetector(): Promise<TextClassificationPipeline> {
  const run = (target: "webgpu" | "wasm") =>
    createPipeline("text-classification", DETECTOR_MODEL, {
      ...detectorOptions,
      device: target,
      progress_callback: (event: ProgressEvent) => {
        aggregate(event, detectorFiles);
        report("detector", detectorFiles);
      },
    });
  try {
    return await run(device);
  } catch (error) {
    // A WebGPU-specific failure falls back to WASM before giving up.
    if (device === "webgpu") {
      device = "wasm";
      detectorFiles.clear();
      try {
        return await run("wasm");
      } catch {
        throw new EngineError("model-load", (error as Error)?.message ?? "detector load failed");
      }
    }
    throw new EngineError("model-load", (error as Error)?.message ?? "detector load failed");
  }
}

async function ensureDetector(): Promise<TextClassificationPipeline> {
  if (detector) return detector;
  if (rewriter) {
    await disposeModel(rewriter);
    rewriter = null;
  }
  detector = await createDetector();
  return detector;
}

async function ensureRewriter(): Promise<TextGenerationPipeline> {
  if (rewriter) return rewriter;
  if (detector) {
    await disposeModel(detector);
    detector = null;
  }
  const webgpu = device === "webgpu";
  try {
    rewriter = await createPipeline("text-generation", webgpu ? REWRITE_MODEL : REWRITE_MODEL_WASM, {
      revision: webgpu ? REWRITE_REVISION : REWRITE_WASM_REVISION,
      device,
      dtype: webgpu ? ("q4f16" as const) : ("q4" as const),
      progress_callback: (event: ProgressEvent) => {
        aggregate(event, rewriterFiles);
        report("rewriter", rewriterFiles);
      },
    });
  } catch (error) {
    throw new EngineError("model-load", (error as Error)?.message ?? "rewrite model load failed");
  }
  return rewriter;
}

/** Load the detector once. `onProgress` reports staged byte counts while the
 * weights download; the rewrite checkpoint loads on first `rewrite()`.
 * Rejects with EngineError("model-load") on failure. */
export function loadEngine(progressCallback: (progress: EngineProgress) => void): Promise<HumanizerEngine> {
  if (cached) return cached;
  cached = (async () => {
    onProgress = progressCallback;
    try {
      if (await hasWebGpu()) device = "webgpu";
    } catch {
      device = "wasm";
    }
    await preloadOrtBinary();
    await ensureDetector();

    const score = async (text: string): Promise<number> => {
      const current = await ensureDetector();
      const paragraphs = splitParagraphs(text);
      const blocks = paragraphs.length ? paragraphs : [text];
      let weighted = 0;
      let weight = 0;
      for (const block of blocks) {
        const words = Math.max(1, countWords(block));
        const results = (await (current as unknown as (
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
    };

    const rewrite = async (text: string, tone: ToneId): Promise<string> => {
      const current = await ensureRewriter();
      const run = async (hint?: string): Promise<string> => {
        const messages = buildRewriteMessages(text, tone, hint);
        const output = await (current as unknown as (
          messages: { role: string; content: string }[],
          options: Record<string, unknown>,
        ) => Promise<{ generated_text: { role: string; content: string }[] }[]>)(messages, {
          max_new_tokens: rewriteTokenBudget(text),
          do_sample: false,
          return_full_text: false,
        });
        const generated = output?.[0]?.generated_text?.at(-1)?.content;
        if (typeof generated !== "string" || !generated.trim()) {
          throw new EngineError("rewrite", "the rewrite model returned nothing");
        }
        return cleanRewrite(generated);
      };
      let candidate: string;
      try {
        candidate = await run();
        // Guard the facts the draft depends on: a checkpoint that dropped one
        // gets one retry with the exact strings it must keep.
        const missing = missingFacts(text, candidate);
        if (missing.length) {
          try {
            candidate = await run(`Keep these exact strings unchanged: ${missing.join(", ")}.`);
          } catch {
            // The first candidate stays; the light edit below repairs facts.
          }
        }
      } catch (error) {
        // The rewrite checkpoint does not fit or failed mid-run on this
        // device: free its memory and finish the run with a deterministic
        // light edit instead of dropping the whole task.
        console.warn("rewrite checkpoint unavailable; using the light edit path.", error);
        await disposeModel(current);
        rewriter = null;
        return lightRewrite(text, tone);
      }
      if (missingFacts(text, candidate).length) candidate = lightRewrite(text, tone);
      return candidate;
    };

    return { device, score, rewrite };
  })();
  cached.catch(() => {
    cached = null;
  });
  return cached;
}
