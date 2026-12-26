import { mkdir, writeFile, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
await mkdir(".local/runtime", { recursive: true });
await writeFile(
  ".local/runtime/package.json",
  JSON.stringify({ private: true }),
);
const installed = spawnSync(
  process.platform === "win32" ? "npm.cmd" : "npm",
  [
    "install",
    "--prefix",
    ".local/runtime",
    "--ignore-scripts",
    "node-llama-cpp@3.22.5",
  ],
  { stdio: "inherit", shell: process.platform === "win32" },
);
if (installed.status !== 0)
  throw Error(
    "Install node-llama-cpp and its platform prebuild in .local/runtime",
  );
const path = ".local/qwen.gguf";
const url =
  "https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q8_0.gguf";
const bytes = await readFile(path).catch(async () => {
  console.log("Downloading the optional Qwen3 0.6B model (639 MB)");
  const response = await fetch(url);
  if (!response.ok)
    throw Error("Download failed. Place the official GGUF at " + path);
  return Buffer.from(await response.arrayBuffer());
});
if (
  createHash("sha256").update(bytes).digest("hex") !==
  "9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031"
)
  throw Error("Model file differs from tested release");
await writeFile(path, bytes);
console.log(
  "Verified. Set GGUF_PATH=.local/qwen.gguf and MODEL_LABEL=Qwen3-0.6B-Q8_0 in .env before starting.",
);
