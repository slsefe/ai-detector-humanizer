// Split the ONNX Runtime wasm binary emitted by `next build` into parts under
// dist/ort-wasm/ (no single dist file over 25 MiB) and remove the oversized
// emitted asset. The page joins the parts, verifies the sha256 and hands the
// binary to ORT as env.backends.onnx.wasm.wasmBinary — see
// lib/humanizer/engine.ts (preloadOrtBinary).
import { createHash, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const media = join(process.cwd(), "dist", "_next", "static", "media");
let entries = [];
try {
  entries = readdirSync(media);
} catch {
  // No media directory: nothing to split.
}
const wasmFiles = entries.filter((name) => name.endsWith(".wasm"));
if (!wasmFiles.length) {
  console.log("ort-wasm-parts: no emitted wasm found; nothing to do");
  process.exit(0);
}
const outDir = join(process.cwd(), "dist", "ort-wasm");
mkdirSync(outDir, { recursive: true });
const PART_BYTES = 20 * 1024 * 1024;
for (const name of wasmFiles) {
  const bytes = readFileSync(join(media, name));
  const parts = [];
  for (let index = 0, offset = 0; offset < bytes.length; index += 1, offset += PART_BYTES) {
    const partName = `${name}.part${String(index).padStart(2, "0")}`;
    writeFileSync(
      join(outDir, partName),
      bytes.subarray(offset, Math.min(offset + PART_BYTES, bytes.length)),
    );
    parts.push({ name: partName, size: Math.min(PART_BYTES, bytes.length - offset) });
  }
  writeFileSync(
    join(outDir, "manifest.json"),
    JSON.stringify(
      {
        source: name,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        size: bytes.length,
        parts,
      },
      null,
      2,
    ),
  );
  console.log(`ort-wasm-parts: ${name} -> ${parts.length} parts (${bytes.length} bytes)`);
  rmSync(join(media, name));
}
