// The pinned models behind the free path, as their own module so pages can
// name them without loading the transformers runtime — the engine imports that
// and is loaded dynamically on first run.
export const DETECTOR_MODEL = "ns1703/desklib-ai-text-detector-onnx";
export const REWRITE_MODEL = "onnx-community/Qwen2.5-1.5B-Instruct";
export const REWRITE_REVISION = "d54957e3af1be04546436e874a60fe386041b244";
// CPU/WASM devices cannot hold the 1.5B checkpoint's weights; the same
// Qwen2.5-Instruct family ships a 0.5B ONNX export that fits next to the
// detector's sessions in a 32-bit WASM heap.
export const REWRITE_MODEL_WASM = "onnx-community/Qwen2.5-0.5B-Instruct";
export const REWRITE_WASM_REVISION = "22942cb7d7ba4cc81bb4673549ca4d4614469b5e";
export const MODEL_VERSION =
  "Desklib ai-text-detector v1.01 · Qwen2.5-Instruct (in-browser)";
