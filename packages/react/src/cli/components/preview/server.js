// `threadmark components preview`: runs a project's own components on a local page, with the project's own Vite.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as babel from "@babel/parser";

import { readProjectTokens, scanProject } from "../command.js";
import { readLooseJson } from "../parse.js";
import { sortTokens } from "../token-kinds.js";
import { appStyles, describeComponents, relatedTo } from "./describe.js";
import { groupComponents } from "./groups.js";
import { NEXT_SHIMS, withoutServerCode } from "./next.js";

const HOST = "127.0.0.1";
const DEFAULT_PORT = 5199;
const PAGE = "/__threadmark/";
const VIRTUAL = "virtual:threadmark-preview/";

/** The page's own files sit beside this one in the source, and in `preview/` once built. */
function assetPath(name) {
  const here = dirname(fileURLToPath(import.meta.url));
  const built = join(here, "preview", name);
  return existsSync(built) ? built : join(here, name);
}

/** A problem the person running the command can fix. Shown as it is, without a stack. */
class PreviewError extends Error {}

/** What the project is, or a PreviewError saying what is missing. */
async function readProject(root) {
  const text = await readFile(join(root, "package.json"), "utf8").catch(() => null);
  if (text === null) throw new PreviewError(`There's no package.json in ${root}. Run this in your app's folder, or point to it with --root <dir>.`);
  let manifest;
  try { manifest = JSON.parse(text); } catch { throw new PreviewError(`Couldn't read ${join(root, "package.json")}. Check that it's valid JSON.`); }
  const { resolve } = createRequire(join(root, "package.json"));
  const load = async (name) => {
    let path;
    try { path = resolve(name); } catch { return null; }
    // Older Vite versions answer `require` with a file that only warns; the real one is next to it.
    return import(/* @vite-ignore */ pathToFileURL(path).href.replace(/vite\/index\.cjs$/, "vite/dist/node/index.js"));
  };
  try { resolve("react"); resolve("react-dom/client"); } catch { throw new PreviewError("The preview needs React 18 or newer, and couldn't find it here. If it's in package.json, install your packages first."); }
  const vite = await load("vite");
  if (!vite) throw new PreviewError("The preview runs on Vite, and this project doesn't have it. Add it, then try again:\n\n  npm install --save-dev vite @vitejs/plugin-react\n\nIt won't change how your app runs or builds.");
  return { name: manifest.name || "your project", isNext: Boolean(manifest.dependencies?.next || manifest.devDependencies?.next), load, vite };
}

/** Next.js projects run on their own bundler, so they get a plain setup: their React, their styles, no server. */
async function nextSetup({ root, load, files }) {
  const react = await load("@vitejs/plugin-react");
  const { compilerOptions = {} } = readLooseJson(babel, await readFile(join(root, "tsconfig.json"), "utf8").catch(() => readFile(join(root, "jsconfig.json"), "utf8")).catch(() => "{}")) || {};
  const alias = Object.entries(compilerOptions.paths || {}).filter(([key, [target]]) => key.endsWith("/*") && target.endsWith("/*"))
    .map(([key, [target]]) => ({ find: new RegExp(`^${key.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), replacement: `${join(root, compilerOptions.baseUrl || ".", target.slice(0, -1)).replace(/[\\/]+$/, "")}/` }));
  return {
    configFile: false,
    // The project's keys and secrets are never read.
    envDir: tmpdir(),
    define: { "process.env.NODE_ENV": '"development"', "process.env": "{}" },
    resolve: { alias },
    ...(react ? {} : { esbuild: { jsx: "automatic" } }),
    plugins: [react?.default?.(), {
      name: "threadmark-next",
      enforce: "pre",
      resolveId: (id) => (Object.hasOwn(NEXT_SHIMS, id) ? `\0threadmark-next:${id}` : null),
      load: (id) => (id.startsWith("\0threadmark-next:") ? NEXT_SHIMS[id.slice(17)] : null),
      transform(code, id) {
        const safe = /\.[jt]sx?$/.test(id) && !id.includes("node_modules") ? withoutServerCode(code) : null;
        return safe === null ? null : { code: safe, map: null };
      },
    }],
    // Named up front, or the first page load finds them one at a time and reloads each time.
    optimizeDeps: { exclude: Object.keys(NEXT_SHIMS), include: ["react", "react-dom/client", "react/jsx-dev-runtime"], entries: files },
    server: { watch: { ignored: ["**/.next/**", "**/out/**"] } },
  };
}

/** The module one preview runs: the app's styles, the component, and everything it is shown with. */
function previewModule(component, components, styles) {
  const { components: others, icons } = relatedTo(component, components);
  const text = JSON.stringify;
  const load = (file) => `await import(${text(file)}).catch(() => null)`;
  const wrapOf = (item) => (component.inside.some((chain) => chain.at(-1).name === item.name) ? item.wrap ?? null : null);
  return `${styles.map((path) => `import ${text(path)};`).join("\n")}
import * as React from "react";
import { createRoot } from "react-dom/client";
import { start } from "${VIRTUAL}frame";
const pick = (module, path) => path?.reduce((found, key) => found?.[key], module);
const related = {};
const icons = {};
${others.map((item) => `related[${text(item.name)}] = { wrap: ${text(wrapOf(item))}, filler: ${text(item.filler)}, args: ${text(item.start)}, Component: pick(${load(`/${item.file}`)}, ${text(item.path)}) };`).join("\n")}
${icons.map((icon) => `icons[${text(text(icon))}] = pick(${load(icon.from)}, ${text(icon.path)});`).join("\n")}
let Component, problem;
try { Component = pick(await import(${text(`/${component.file}`)}), ${text(component.path)}); } catch (error) { problem = error; }
start({ React, createRoot, related, icons, Component, problem, wrap: ${text(component.wrap ?? null)} });`;
}

/** Nothing in a preview may talk to another server. */
const noOutside = (port) => `connect-src 'self' data: blob: ws://${HOST}:${port} ws://localhost:${port}`;

/** Threadmark's dashboard may show the preview on a project's Components tab. No other site can. */
const FRAMED_BY = "frame-ancestors 'self' https://app.usethreadmark.com http://localhost:* http://127.0.0.1:*";

/** What the Components tab loads to see whether a preview is running here, and for which project. */
const helloPage = (project) => `<!doctype html><title>Threadmark components</title><script>parent.postMessage(${JSON.stringify({ from: "threadmark-components", project }).replace(/</g, "\\u003c")}, "*")</script>`;

/** The Tokens page runs beside the app's own styles, so text samples use the app's real fonts. */
const tokensModule = (styles) => `${styles.map((path) => `import(${JSON.stringify(path)}).catch(() => {});`).join("\n")}
import { start } from "${VIRTUAL}tokens-page";
start();`;

function previewPlugin({ root, page, frame, tokensPage, look, lookCss, project, libraries, first, load, styles, head, htmlClass }) {
  return {
    name: "threadmark-preview",
    enforce: "post",
    config(config) {
      // Always a plain local page with no way through to a backend, whatever the app's own server does.
      config.server = { ...config.server, proxy: {} };
      for (const key of ["https", "hmr", "origin"]) delete config.server[key];
    },
    resolveId: (id) => (id.startsWith(VIRTUAL) ? `\0${id}` : null),
    async load(id) {
      if (!id.startsWith(`\0${VIRTUAL}`)) return null;
      const name = id.slice(VIRTUAL.length + 1);
      if (name === "frame") return frame;
      if (name === "tokens") return tokensModule(styles);
      if (name === "tokens-page") return tokensPage;
      if (name === "look") return `${look}\nexport const CSS = ${JSON.stringify(lookCss)};`;
      const [library, index] = name.split("-").map(Number);
      const { components } = await load(library);
      return previewModule(components[index], components, styles);
    },
    configureServer(server) {
      const handle = async (request, response, next) => {
        const refuse = (status) => { response.statusCode = status; response.end(); };
        const send = (type, body) => { response.setHeader("content-type", type); response.setHeader("cache-control", "no-store"); response.end(body); };
        try {
          const { port } = server.httpServer.address();
          // Another site can point its own name at this computer; only the address we printed gets an answer.
          if (![`${HOST}:${port}`, `localhost:${port}`].includes(request.headers.host)) return refuse(403);
          const url = new URL(request.url, `http://${HOST}`);
          // A preview should never read or change real data.
          if (/^\/api(?:\/|$)/.test(url.pathname)) return refuse(503);
          if (request.method !== "GET" && request.method !== "HEAD") return refuse(405);
          if (url.pathname === "/" || url.pathname === PAGE.slice(0, -1)) { response.setHeader("location", PAGE); return refuse(302); }
          if (url.pathname.startsWith(PAGE)) response.setHeader("content-security-policy", FRAMED_BY);
          if (url.pathname === PAGE) return send("text/html; charset=utf-8", page);
          if (url.pathname === `${PAGE}look.js`) return send("text/javascript; charset=utf-8", look);
          if (url.pathname === `${PAGE}look.css`) return send("text/css; charset=utf-8", lookCss);
          if (url.pathname === `${PAGE}hello`) return send("text/html; charset=utf-8", helloPage(project));
          const library = Number(url.searchParams.get("l") ?? first);
          if (url.pathname === `${PAGE}data.json`) return libraries[library] ? send("application/json", JSON.stringify({ project, libraries, library, ...await load(library) })) : refuse(404);
          if (url.pathname === `${PAGE}tokens.json`) return send("application/json", JSON.stringify({ project, kinds: sortTokens(await readProjectTokens(root)) }));
          if (url.pathname === `${PAGE}tokens`) {
            response.setHeader("content-security-policy", `${noOutside(port)}; ${FRAMED_BY}`);
            const html = `<!doctype html><html lang="en" class="${htmlClass}"><head>${head}<title>Tokens</title></head><body><div id="threadmark-tokens"></div><script type="module">import "${VIRTUAL}tokens";</script></body></html>`;
            return send("text/html; charset=utf-8", await server.transformIndexHtml(`${PAGE}tokens.html`, html));
          }
          const font = /^\/__threadmark\/(geist-mono-400\.woff2)$/.exec(url.pathname)?.[1];
          if (font) { const file = await readFile(assetPath(font)).catch(() => null); return file ? send("font/woff2", file) : refuse(404); }
          if (url.pathname === `${PAGE}frame`) {
            const index = Number(url.searchParams.get("c") ?? NaN);
            if (!libraries[library] || !(await load(library)).components[index]) return refuse(404);
            response.setHeader("content-security-policy", `${noOutside(port)}; ${FRAMED_BY}`);
            const html = `<!doctype html><html lang="en" class="${htmlClass}"><head>${head}<title>Preview</title></head><body><div id="threadmark-preview"></div><script type="module">import "${VIRTUAL}${library}-${index}";</script></body></html>`;
            return send("text/html; charset=utf-8", await server.transformIndexHtml(`${PAGE}frame-${library}-${index}.html`, html));
          }
        } catch (error) { return next(error); }
        return next();
      };
      server.middlewares.use(handle);
      // Goes first, before anything the app's own plugins answer.
      server.middlewares.stack.unshift(server.middlewares.stack.pop());
    },
  };
}

/** Stopping early cancels work Vite has started, which it reports as errors. Once we're closing, they mean nothing. */
async function closeQuietly(server) {
  const ignore = () => {};
  process.on("unhandledRejection", ignore);
  server.config.logger.error = ignore;
  try {
    // Vite can wait forever for work it has just cancelled, so it gets two seconds.
    let limit;
    await Promise.race([server.close(), new Promise((done) => { limit = setTimeout(done, 2000); })]);
    clearTimeout(limit);
    await new Promise((done) => { setTimeout(done, 100); });
  } finally {
    process.off("unhandledRejection", ignore);
  }
}

/** Starts the preview. Resolves to { url, count, library, otherLibraries, close }. Throws PreviewError for things people can fix. */
export async function startPreview({ root: given, port, library: wanted, open = false }) {
  // Vite follows links to files, so a linked folder would otherwise load each file at two addresses.
  const root = await realpath(given);
  const project = await readProject(root);
  const scan = await scanProject(root);
  const usable = scan.libraries.filter(({ inUse }) => inUse);
  let library = usable.find(({ mostlyUsedBy }) => mostlyUsedBy === undefined)?.folder ?? null;
  if (wanted !== undefined) {
    const folder = wanted.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
    if (!usable.some((item) => item.folder === folder)) throw new PreviewError(`No components in use were found in ${wanted}.${usable.length ? ` Choose one of these:\n\n${usable.map((item) => `  ${item.folder}`).join("\n")}` : ""}`);
    library = folder;
  }
  // Components shared across the app without a folder of their own count as one more library, under null.
  const folders = [...usable.map(({ folder }) => folder), ...(scan.components.some((item) => item.library === null && item.uses) ? [null] : [])];
  const first = folders.indexOf(library);
  // Only the library on screen is read; the others wait until someone picks them.
  const read = new Map();
  const load = (index) => {
    if (!read.has(index)) {
      const described = describeComponents({ root, scan, names: (item) => item.library === folders[index] && item.uses > 0 })
        .then((found) => ({ components: found.map(({ usedIn, ...item }) => item), groups: groupComponents(found, folders[index]) }));
      described.catch(() => read.delete(index));
      read.set(index, described);
    }
    return read.get(index);
  };
  const { components } = first < 0 ? { components: [] } : await load(first);
  if (!components.length) throw new PreviewError("No shared React components in use were found. Use --root <dir> if your app is in another folder.");

  // Read once, so updating Threadmark while a preview is open can't pair a new page with this version's data.
  const [page, frame, tokensPage, look, lookCss] = await Promise.all(["page.html", "frame.js", "tokens-page.js", "look.js", "look.css"].map((name) => readFile(assetPath(name), "utf8")));
  const app = await appStyles(root);
  const setup = project.isNext ? await nextSetup({ root, load: project.load, files: [...new Set(components.map(({ file }) => file))] }) : {};
  const from = process.cwd();
  // Tailwind looks for class names from the current folder.
  process.chdir(root);
  let server;
  try {
    server = await project.vite.createServer({
      ...setup,
      root,
      base: "/",
      // Kept out of the project, so a preview leaves nothing behind in it. Other plugins skip packages by the folder name.
      cacheDir: join(tmpdir(), `threadmark-preview-${createHash("sha1").update(root).digest("hex").slice(0, 10)}`, "node_modules", ".vite"),
      clearScreen: false,
      plugins: [...(setup.plugins || []), previewPlugin({ root, page, frame, tokensPage, project: project.name, libraries: folders.map((folder) => (folder === null ? "Shared across the app" : folder || ".")), first, load, look, lookCss, ...app })],
      server: { ...setup.server, host: HOST, port: port ?? DEFAULT_PORT, strictPort: port !== undefined, open: open ? PAGE : false },
    });
    await server.listen();
  } catch (error) {
    await server?.close();
    process.chdir(from);
    if (/already in use/.test(error.message)) throw new PreviewError(`Port ${port} is already in use. Choose another with --port, or leave it out and one will be found.`);
    throw error;
  }
  return {
    url: `http://${HOST}:${server.httpServer.address().port}${PAGE}`,
    count: components.length,
    library,
    otherLibraries: usable.map(({ folder }) => folder).filter((folder) => folder !== library),
    close: () => closeQuietly(server).finally(() => process.chdir(from)),
  };
}

/** Runs `threadmark components preview` until it is stopped. Returns 0 when stopped, 1 when it couldn't start. */
export async function runPreview({ root, port, library, open, stdout, stderr }) {
  stdout.write("Reading your components…\n");
  let preview;
  try {
    preview = await startPreview({ root, port, library, open });
  } catch (error) {
    stderr.write(`${error instanceof PreviewError ? error.message : `The preview couldn't start: ${error.message}`}\n`);
    return 1;
  }
  const signals = ["SIGINT", "SIGTERM"];
  let stopping = false;
  let onSignal;
  const stopped = new Promise((stop) => {
    // A second Ctrl+C means now.
    onSignal = () => { if (stopping) process.exit(130); stopping = true; stop(); };
    for (const name of signals) process.on(name, onSignal);
  });
  const others = preview.otherLibraries;
  stdout.write(`\n${preview.count} ${preview.count === 1 ? "component" : "components"}${preview.library === null ? "" : ` from ${preview.library || "."}`}\n${preview.url}\n${others.length ? `\nAlso here: ${others.slice(0, 5).join(", ")}${others.length > 5 ? ` and ${others.length - 5} more` : ""}. Switch on the page, or start with --library <folder>.\n` : ""}\nPress Ctrl+C to stop.\n`);
  await stopped;
  await preview.close();
  for (const name of signals) process.off(name, onSignal);
  return 0;
}
