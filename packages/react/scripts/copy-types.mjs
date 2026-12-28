import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";

for (const name of ["index.d.ts", "tours.d.ts", "surveys.d.ts", "vite.d.ts", "capture.d.ts"]) {
  await copyFile(new URL(`../src/${name}`, import.meta.url), new URL(`../dist/${name}`, import.meta.url));
}

// The page `threadmark components preview` serves. It isn't bundled: the project's own Vite loads it.
const preview = new URL("../dist/preview/", import.meta.url);
await mkdir(preview, { recursive: true });
for (const name of ["page.html", "frame.js", "tokens-page.js", "look.js", "look.css"]) await copyFile(new URL(`../src/cli/components/preview/${name}`, import.meta.url), new URL(name, preview));
const { resolve } = createRequire(import.meta.url);
await copyFile(resolve("@fontsource/geist-mono/files/geist-mono-latin-400-normal.woff2"), new URL("geist-mono-400.woff2", preview));
