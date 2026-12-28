import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { checkTours, formatReport } from "./checkTours.js";
import { runScan } from "./components/command.js";
import { displayPath as display, findProjectFiles } from "./files.js";

const MAX_SOURCE_BYTES = 2 * 1024 * 1024;

const USAGE = `Usage: threadmark tours check [--root <dir>] [--json]
       threadmark components scan [--root <dir>] [--out <file>] [--json]
       threadmark components preview [--root <dir>] [--library <folder>] [--port <number>] [--open]

tours check
Checks every *.tour.json (or *.tour.js / *.tour.ts exporting defineTour()) under the root:
each tour must be valid, and every step's target must appear in the code as
threadmarkTarget("id") or data-threadmark-id="id". Exits 1 when something needs fixing.

  --root <dir>  Folder to check. Defaults to the current folder.
  --json        Print the report as JSON.

components scan
Lists the React components this project shares, the options each one takes, how often
it's used and where, and the project's design tokens. Saves threadmark.components.json.
Code is read, never run, and nothing is uploaded.

  --root <dir>  Folder to scan. Defaults to the current folder.
  --out <file>  Where to save. Defaults to threadmark.components.json in the scanned folder.
  --json        Print the result as JSON instead of saving it.

components preview
Shows those components live on a local page, with controls to change them. There are no
stories to write: it starts from the values your code already uses. Needs Vite and React
in the project, and also works with Next.js. Your components run on this computer only,
and can't reach your API or change your files.

  --root <dir>        Folder of the app to preview. Defaults to the current folder.
  --library <folder>  Which component folder to show. Defaults to the most used one.
  --port <number>     Port for the page. Defaults to 5199, or the next one free.
  --open              Open the page in your browser.
`;

async function loadTour(path) {
  if (path.endsWith(".json")) return JSON.parse(await readFile(path, "utf8"));
  const module = await import(pathToFileURL(path).href);
  return module.default ?? Object.values(module).find((value) => value && typeof value === "object" && Array.isArray(value.steps));
}

/** Runs the CLI. Returns the exit code: 0 all good, 1 something needs fixing or nothing was found, 2 usage error. */
export async function main(argv, { cwd = process.cwd(), stdout = process.stdout, stderr = process.stderr } = {}) {
  const args = [...argv];
  if (!args.length || args.includes("--help") || args.includes("-h")) {
    stdout.write(USAGE);
    return args.length ? 0 : 2;
  }
  const command = args.slice(0, 2).join(" ");
  if (!["tours check", "components scan", "components preview"].includes(command)) {
    stderr.write(`Unknown command: ${command}\n\n${USAGE}`);
    return 2;
  }
  let root = cwd;
  let json = false;
  let out;
  let port;
  let library;
  let open = false;
  const previewing = command === "components preview";
  for (let index = 2; index < args.length; index += 1) {
    if (args[index] === "--json" && !previewing) json = true;
    else if (args[index] === "--root" && args[index + 1]) root = resolve(cwd, args[(index += 1)]);
    else if (command === "components scan" && args[index] === "--out" && args[index + 1]) out = args[(index += 1)];
    else if (previewing && args[index] === "--open") open = true;
    else if (previewing && args[index] === "--library" && args[index + 1]) library = args[(index += 1)];
    else if (previewing && args[index] === "--port" && args[index + 1]) {
      port = Number(args[(index += 1)]);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        stderr.write(`Not a port number: ${args[index]}. Use a number from 1 to 65535.\n`);
        return 2;
      }
    }
    else {
      stderr.write(`Unknown option: ${args[index]}\n\n${USAGE}`);
      return 2;
    }
  }
  if (!(await stat(root).catch(() => null))?.isDirectory()) {
    stderr.write(`Not a folder: ${root}\n`);
    return 2;
  }

  if (command === "components scan") return runScan({ root, cwd, out, json, stdout, stderr });

  if (previewing) {
    // Loaded only for this command, so the others stay quick.
    const { runPreview } = await import("./components/preview/server.js");
    return runPreview({ root, port, library, open, stdout, stderr });
  }

  const found = await findProjectFiles(root);

  const tourFiles = await Promise.all(found.tours.map(async (path) => {
    const file = display(root, path);
    try {
      const data = await loadTour(path);
      return data ? { file, data } : { file, loadError: "no tour exported" };
    } catch (error) {
      const message = String(error?.message || error).split("\n")[0];
      return { file, loadError: path.endsWith(".json") ? `invalid JSON (${message})` : message };
    }
  }));
  const sources = [];
  for (const path of found.sources) {
    const size = (await stat(path).catch(() => null))?.size ?? Infinity;
    if (size > MAX_SOURCE_BYTES) continue;
    sources.push({ file: display(root, path), text: await readFile(path, "utf8").catch(() => "") });
  }

  const report = checkTours({ tourFiles, sources });
  stdout.write(json ? `${JSON.stringify(report, null, 2)}\n` : formatReport(report));
  return report.ok ? 0 : 1;
}
