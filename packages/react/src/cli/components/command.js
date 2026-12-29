import { readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { displayPath, walkFiles } from "../files.js";
import { formatScan } from "./report.js";
import { EXAMPLE_FILE, FORMAT, scanComponents } from "./scan.js";
import { readTokens } from "./tokens.js";
import { storyPatterns, STORY_FILE, THREADMARK_STORY } from "./stories.js";

const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
export const DEFAULT_FILE = "threadmark.components.json";

const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const NOT_CODE = /\.d\.[cm]?ts$|\.min\.[cm]?js$|(?:^|\/)[\w.-]+\.config\.[cm]?[jt]s$/;
const STYLES = /\.(?:css|scss|less)$/;
const PROJECT_JSON = /(?:^|\/)(?:package|components|[jt]sconfig[\w.-]*)\.json$/;
const OTHER_FRAMEWORK = /\.astro$/;

/** Lists the project's files, with a loader that skips anything too large to be written by hand. */
async function openProject(root) {
  const paths = [];
  await walkFiles(root, (path) => paths.push(path));
  const files = paths.map((path) => ({ path, file: displayPath(root, path) })).sort((a, b) => (a.file < b.file ? -1 : 1));
  const skipped = { tooLarge: 0 };
  const load = async (wanted) => {
    const loaded = [];
    for (const { path, file } of files.filter(wanted)) {
      const size = (await stat(path).catch(() => null))?.size;
      if (size === undefined) continue;
      if (size > MAX_SOURCE_BYTES) skipped.tooLarge += 1;
      else loaded.push({ file, text: await readFile(path, "utf8").catch(() => "") });
    }
    return loaded;
  };
  return { files, load, skipped };
}

const isStylesheet = ({ file }) => STYLES.test(file) && !/\.min\.css$/.test(file);

/** Only the project's design tokens, read afresh. */
export async function readProjectTokens(root) {
  const { load } = await openProject(root);
  return readTokens(await load(isStylesheet));
}

/** Reads the project's files and scans them. Returns the result without writing anything. */
export async function scanProject(root, { stories = true, storybook = false } = {}) {
  const { files, load, skipped } = await openProject(root);
  const parser = await import("@babel/parser");
  const babel = parser.parse ? parser : parser.default;
  // Literal custom globs also identify files to exclude from app usage and
  // automatic checks. Never execute the config, even with --storybook.
  let matches = file => STORY_FILE.test(file);
  let configIssue;
  for (const ext of ["ts", "js", "mts", "mjs", "cts", "cjs"]) {
    const file = ".storybook/main." + ext;
    try {
      const source = await readFile(resolve(root, file), "utf8");
      matches = storyPatterns(babel, source) ?? matches;
    } catch (error) {
      if (error.code === "ENOENT") continue;
      configIssue = { file, message: error.message };
    }
    break;
  }
  const storyFiles = new Set(files.filter(({ file }) => CODE.test(file) && (THREADMARK_STORY.test(file) || matches(file))).map(item => item.file));
  const sources = await load(({ file }) => {
    if (!CODE.test(file) && !/\.(?:vue|svelte|html)$/.test(file)) return false;
    if (NOT_CODE.test(file) || /^threadmark\.preview\.[cm]?[jt]sx?$/.test(file)) return false;
    if (storyFiles.has(file)) return stories && (THREADMARK_STORY.test(file) || storybook);
    if (STORY_FILE.test(file)) return false;
    return stories || !EXAMPLE_FILE.test(file);
  });
  const stylesheets = await load(isStylesheet);
  const json = await load(({ file }) => PROJECT_JSON.test(file));
  const scan = scanComponents({ parser: babel, sources, stylesheets, json, stories, storybook, storyFiles });
  if (stories && storybook && configIssue) (scan.checked.storyIssues ??= []).push(configIssue);
  // Automatic checks use the complete denylist, including custom CSF paths.
  const paths = [...storyFiles].filter(file => !stories || storybook || THREADMARK_STORY.test(file));
  if (paths.length) scan.checked.storyFiles = paths;
  const otherFrameworks = files.filter(({ file }) => OTHER_FRAMEWORK.test(file)).length;
  return { ...scan, checked: { ...scan.checked, otherFrameworks, tooLarge: skipped.tooLarge } };
}

/** True when `path` is free, or holds an earlier scan that is safe to replace. */
async function canReplace(path) {
  let text;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    return error.code === "ENOENT";
  }
  try {
    return String(JSON.parse(text)?.format || "").startsWith(FORMAT.split("/")[0]);
  } catch {
    return false;
  }
}

/** A path as someone would type it from `cwd`, or in full when it's somewhere else. */
const shown = (cwd, path) => (displayPath(cwd, path).startsWith("../") ? path : displayPath(cwd, path));

/** Runs `threadmark components scan`. Returns 0 when components were found, 1 when not, 2 for a problem with the output file. */
export async function runScan({ root, cwd, out, json, storybook, stdout, stderr }) {
  const target = out ? resolve(cwd, out) : resolve(root, DEFAULT_FILE);
  if (!json && !(await canReplace(target))) {
    stderr.write(`${shown(cwd, target)} already exists and isn't a component scan, so it was left alone. Choose another file with --out.\n`);
    return 2;
  }
  const scan = await scanProject(root, { storybook });
  if (json) {
    stdout.write(`${JSON.stringify(scan, null, 2)}\n`);
    return scan.components.length ? 0 : 1;
  }
  if (!scan.components.length) {
    stdout.write(formatScan(scan));
    return 1;
  }
  try {
    await writeFile(target, `${JSON.stringify(scan, null, 2)}\n`, "utf8");
  } catch (error) {
    stderr.write(`Couldn't save ${shown(cwd, target)}: ${error.message}\n`);
    return 2;
  }
  stdout.write(formatScan(scan, { savedTo: shown(cwd, target) }));
  return 0;
}
