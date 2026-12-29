import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { checkTours, formatReport } from "./checkTours.js";
import { runScan } from "./components/command.js";
import { displayPath as display, findProjectFiles } from "./files.js";

const MAX_SOURCE_BYTES = 2 * 1024 * 1024;

const USAGE = `Usage: threadmark tours check [--root <dir>] [--json]
       threadmark components scan [--root <dir>] [--storybook] [--out <file>] [--json]
       threadmark components check [--root <dir>] [--library <folder>] [--stories [--storybook]] [--a11y] [--browser <list>] [--theme <list>] [--viewport <list>] [--variants <file>] [--baseline <file>] [--update-baseline] [--json] [--out <file>]
       threadmark components build --out <dir> --version <label> [--root <dir>] [--no-setup | --storybook]
       threadmark components preview [--root <dir>] [--library <folder>] [--port <number>] [--open] [--no-setup | --storybook] [--write-stories]

tours check
Checks every *.tour.json (or *.tour.js / *.tour.ts exporting defineTour()) under the root:
each tour must be valid, and every step's target must appear in the code as
threadmarkTarget("id") or data-threadmark-id="id". Exits 1 when something needs fixing.

  --root <dir>  Folder to check. Defaults to the current folder.
  --json        Print the report as JSON.

components scan
Lists shared React, Vue, Svelte and Angular components and Web Components.
Reports options, usage and design tokens. Saves threadmark.components.json.
Code is read, never run, and nothing is uploaded.

  --storybook   Include Storybook CSF alongside *.threadmark.* stories.
  --root <dir>  Folder to scan. Defaults to the current folder.
  --out <file>  Where to save. Defaults to threadmark.components.json in the scanned folder.
  --json        Print the result as JSON instead of saving it.

components check
Renders all in-use components in local Chromium without setup or stories. Requires
Playwright and Chromium in the app. Returns 1 on failure, including an empty run.

  --root <dir>        App folder. Defaults to the current folder.
  --library <folder>  Check one library.
  --stories           Check Threadmark stories and run their play tests separately.
  --storybook         With --stories, also check Storybook CSF.
  --browser <list>    chromium,firefox,webkit (default chromium).
  --theme <list>      light,dark. Sets the color scheme and data-theme.
  --viewport <list>   Comma-separated sizes such as 390x844,1280x800.
  --variants <file>   Check exported saved states separately from automatic previews.
  --a11y              Fail on axe violations and list incomplete checks.
  --baseline <file>   Compare pixels and inventory with a saved baseline.
  --update-baseline   Save that baseline only after a successful run.
  --json              Print JSON instead of a summary.
  --out <file>        Also write a JSON report.

components build
Build a versioned interactive website for a static host. Include the entire
output directory so visitors can switch releases. Existing versions are immutable.

  --root <dir>        App folder. Defaults to the current folder.
  --out <dir>         Empty folder or a previous Threadmark site.
  --version <label>   New version, such as v1.2 or a commit identifier.
  --storybook         Include Storybook CSF alongside Threadmark stories.
  --no-setup          Build automatic previews only, without stories, MDX or setup.

components preview
Shows your components using Vite and the project's own framework. Supports React
(including Next.js), Vue, Svelte, Angular and Web Components. Controls start from
values used in your code. The preview is local and read-only by default.

  --root <dir>        Folder of the app to preview. Defaults to the current folder.
  --library <folder>  Which component folder to show. Defaults to the most used one.
  --port <number>     Port for the page. Defaults to 5199, or the next one free.
  --open              Open the page in your browser.
  --storybook         Include Storybook CSF alongside Threadmark stories.
  --no-setup          Preview automatically without stories, MDX or setup.
  --write-stories     Save reviewed variants as Threadmark stories or export CSF.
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
  if (!["tours check", "components scan", "components check", "components preview", "components build"].includes(command)) {
    stderr.write(`Unknown command: ${command}\n\n${USAGE}`);
    return 2;
  }
  let root = cwd;
  let json = false;
  let out;
  let port;
  let library;
  let open = false;
  let noSetup = false, storybook = false;
  const previewing = command === "components preview";
  const checking = command === "components check";
  const building = command === "components build";
  const settings = {};
  let writeStories = false, version;
  let stories = false, a11y = false, updateBaseline = false, baseline;
  for (let index = 2; index < args.length; index += 1) {
    if (args[index] === "--json" && !previewing) json = true;
    else if (args[index] === "--root" && args[index + 1] && !args[index + 1].startsWith("--")) root = resolve(cwd, args[(index += 1)]);
    else if ((checking || building || command === "components scan") && args[index] === "--out" && args[index + 1] && !args[index + 1].startsWith("--")) out = args[(index += 1)];
    else if (checking && /^--(browser|theme|viewport|variants)$/.test(args[index]) && args[index + 1] && !args[index + 1].startsWith("--")) settings[args[index].slice(2)] = args[++index];
    else if (building && args[index] === "--version" && args[index + 1]) version = args[++index];
    else if (previewing && args[index] === "--write-stories") writeStories = true;
    else if (command.startsWith("components ") && args[index] === "--storybook") storybook = true;
    else if (checking && args[index] === "--stories") stories = true;
    else if (checking && args[index] === "--a11y") a11y = true;
    else if (checking && args[index] === "--baseline" && args[index + 1] && !args[index + 1].startsWith("--")) baseline = args[(index += 1)];
    else if (checking && args[index] === "--update-baseline") updateBaseline = true;
    else if (previewing && args[index] === "--open") open = true;
    else if ((previewing || building) && args[index] === "--no-setup") noSetup = true;
    else if ((previewing || checking) && args[index] === "--library" && args[index + 1] && !args[index + 1].startsWith("--")) library = args[(index += 1)];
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

  if (storybook && noSetup) { stderr.write("--storybook cannot be used with --no-setup.\n"); return 2; }
  if (command === "components scan") return runScan({ root, cwd, out, json, storybook, stdout, stderr });

  if (checking) {
    if (storybook && !stories) { stderr.write("Use --stories --storybook to include Storybook in story checks.\n"); return 2; }
    if (updateBaseline && !baseline) { stderr.write("--update-baseline needs --baseline <file>.\n"); return 2; }
    const { runChecks } = await import("./components/check.js");
    return runChecks({ root, cwd, json, out, library, stories, storybook, a11y, baseline, updateBaseline, stdout, stderr, ...settings });
  }

  if (building) {
    if (!out || !version || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(version)) {
      stderr.write("Use --out <directory> and --version <label>, for example --version v1.2.\n");
      return 2;
    }
    const { startPreview } = await import("./components/preview/server.js");
    try {
      const result = await startPreview({ root, noSetup, storybook, publish: { out: resolve(cwd, out), version } });
      stdout.write((json ? JSON.stringify(result) : "Built " + result.count + " components in " + result.path) + "\n");
      return 0;
    } catch (error) {
      stderr.write(error.message + "\n");
      return 1;
    }
  }

  if (previewing) {
    // Loaded only for this command, so the others stay quick.
    const { runPreview } = await import("./components/preview/server.js");
    return runPreview({ root, port, library, open, noSetup, storybook, writeStories, stdout, stderr });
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
