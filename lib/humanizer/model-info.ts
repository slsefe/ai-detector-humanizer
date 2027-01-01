// The two pinned models behind the free path, as their own module so pages can
// name them without loading the transformers runtime — the engine imports that
// and is loaded dynamically on first run.
export const DETECTOR_MODEL = "ns1703/desklib-ai-text-detector-onnx";
export const REWRITE_MODEL = "onnx-community/Qwen2.5-1.5B-Instruct";
export const MODEL_VERSION = "Desklib ai-text-detector v1.01 · Qwen2.5-1.5B-Instruct (in-browser)";
