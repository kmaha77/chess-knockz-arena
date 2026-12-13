import { mkdir, copyFile, access } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const src = resolve("node_modules/stockfish/bin");
const dest = resolve("public/engine");
const files = ["stockfish-19-lite-single.js", "stockfish-19-lite-single.wasm"];

await mkdir(dest, { recursive: true });
const shippedFilesReady = await Promise.all(files.map(file =>
  access(resolve(dest, file)).then(() => true).catch(() => false)
));

if (shippedFilesReady.every(Boolean)) {
  console.log("Stockfish 19 lite single-threaded WASM engine already exists in public/engine.");
} else {
  if (!existsSync(src)) {
    throw new Error("Stockfish engine files are missing. Restore both shipped files in public/engine or install the matching Stockfish package.");
  }
  for (const file of files) {
    await copyFile(resolve(src, file), resolve(dest, file));
  }
  console.log("Copied Stockfish 19 lite single-threaded WASM engine.");
}
