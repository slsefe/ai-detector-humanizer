// Browser-side engine for the draft-revision tool. Two pinned open models run
// in the visitor's browser: the Desklib ai-text-detector (ONNX) scores the
// text, Qwen2.5-1.5B-Instruct (ONNX, quantized) rewrites it. WebGPU first,
// WASM fallback. No text leaves the page.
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
  device: "webgpu" | "wasm";
  score: (text: string) => Promise<number>;
  rewrite: (text: string, tone: ToneId) => Promise<string>;
};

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

/** Load both pipelines once. `onProgress` reports staged byte counts while
 * weights download. Rejects with EngineError("model-load") on failure. */
export function loadEngine(onProgress: (progress: EngineProgress) => void): Promise<HumanizerEngine> {
  if (cached) return cached;
  cached = (async () => {
    let device: "webgpu" | "wasm" = "wasm";
    try {
      if (await hasWebGpu()) device = "webgpu";
    } catch {
      device = "wasm";
    }

    const detectorFiles = new Map<string, { loaded: number; total: number }>();
    let detector: TextClassificationPipeline;
    try {
      detector = await createPipeline("text-classification", DETECTOR_MODEL, {
        device,
        progress_callback: (event: ProgressEvent) => {
          const totals = aggregate(event, detectorFiles);
          if (totals) {
            onProgress({ stage: "detector", label: "detector", loaded: totals.loaded, total: totals.total });
          }
        },
      });
    } catch (error) {
      // A WebGPU-specific failure falls back to WASM before giving up.
      if (device === "webgpu") {
        device = "wasm";
        detectorFiles.clear();
        try {
          detector = await createPipeline("text-classification", DETECTOR_MODEL, {
            device,
            progress_callback: (event: ProgressEvent) => {
              const totals = aggregate(event, detectorFiles);
              if (totals) onProgress({ stage: "detector", label: "detector", loaded: totals.loaded, total: totals.total });
            },
          });
        } catch {
          cached = null;
          throw new EngineError("model-load", (error as Error)?.message ?? "detector load failed");
        }
      } else {
        cached = null;
        throw new EngineError("model-load", (error as Error)?.message ?? "detector load failed");
      }
    }

    const rewriterFiles = new Map<string, { loaded: number; total: number }>();
    let rewriter: TextGenerationPipeline;
    try {
      rewriter = await createPipeline("text-generation", REWRITE_MODEL, {
        device,
        dtype: device === "webgpu" ? "q4f16" : "q4",
        progress_callback: (event: ProgressEvent) => {
          const totals = aggregate(event, rewriterFiles);
          if (totals) onProgress({ stage: "rewriter", label: "rewriter", loaded: totals.loaded, total: totals.total });
        },
      });
    } catch (error) {
      cached = null;
      throw new EngineError("model-load", (error as Error)?.message ?? "rewrite model load failed");
    }

    const score = async (text: string): Promise<number> => {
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
    };

    const rewrite = async (text: string, tone: ToneId): Promise<string> => {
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
    };

    return { device, score, rewrite };
  })();
  return cached;
}
