import { readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { displayPath, walkFiles } from "../files.js";
import { formatScan } from "./report.js";
import { FORMAT, scanComponents } from "./scan.js";
import { readTokens } from "./tokens.js";

const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
export const DEFAULT_FILE = "threadmark.components.json";

const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const NOT_CODE = /\.d\.[cm]?ts$|\.min\.[cm]?js$|(?:^|\/)[\w.-]+\.config\.[cm]?[jt]s$/;
const STYLES = /\.(?:css|scss|less)$/;
const PROJECT_JSON = /(?:^|\/)(?:package|components|[jt]sconfig[\w.-]*)\.json$/;
const OTHER_FRAMEWORK = /\.(?:vue|svelte|astro)$/;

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
export async function scanProject(root) {
  const { files, load, skipped } = await openProject(root);
  const sources = await load(({ file }) => CODE.test(file) && !NOT_CODE.test(file));
  const stylesheets = await load(isStylesheet);
  const json = await load(({ file }) => PROJECT_JSON.test(file));
  // Loaded only for this command, so `threadmark tours check` stays quick.
  const parser = await import("@babel/parser");
  const scan = scanComponents({ parser: parser.parse ? parser : parser.default, sources, stylesheets, json });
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
export async function runScan({ root, cwd, out, json, stdout, stderr }) {
  const target = out ? resolve(cwd, out) : resolve(root, DEFAULT_FILE);
  if (!json && !(await canReplace(target))) {
    stderr.write(`${shown(cwd, target)} already exists and isn't a component scan, so it was left alone. Choose another file with --out.\n`);
    return 2;
  }
  const scan = await scanProject(root);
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
