import { copyFile, mkdir } from "node:fs/promises";

// Serve the original worklet: bundling/minifying its WASM factory breaks it.
await mkdir(new URL("../public/audio/", import.meta.url), { recursive: true });
await copyFile(
  new URL("../node_modules/signalsmith-stretch/SignalsmithStretch.mjs", import.meta.url),
  new URL("../public/audio/signalsmith-stretch.mjs", import.meta.url),
);
