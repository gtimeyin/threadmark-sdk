// Finds tour files and source files in a project. Shared by the `threadmark` commands and the Vite plugin.

import { readdir } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";

export const SKIPPED_DIRECTORIES = new Set([
  "node_modules", ".git", "dist", "build", "out", ".next", ".nuxt", ".svelte-kit", ".turbo", ".vercel",
  ".output", "coverage", ".cache", "storybook-static", "test-results", "playwright-report",
]);
const SOURCE_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".vue", ".svelte", ".astro", ".html", ".htm", ".mdx"]);
export const TOUR_FILE = /\.tour\.(json|js|mjs|ts|mts)$/;

/** Calls `visit(path, name)` for every file under `directory`, skipping dependency, build, and hidden folders. */
export async function walkFiles(directory, visit) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name) && !entry.name.startsWith(".")) await walkFiles(path, visit);
    } else if (entry.isFile()) visit(path, entry.name);
  }
}

/** Absolute paths of tour files (and, when asked, source files) under `root`, sorted. */
export async function findProjectFiles(root, { sources = true } = {}) {
  const found = { tours: [], sources: [] };
  await walkFiles(root, (path, name) => {
    if (TOUR_FILE.test(name)) found.tours.push(path);
    else if (sources && SOURCE_EXTENSIONS.has(extname(name)) && !name.endsWith(".d.ts")) found.sources.push(path);
  });
  found.tours.sort();
  found.sources.sort();
  return found;
}

export const displayPath = (root, path) => relative(root, path).split(sep).join("/");
