// `threadmark components preview`: runs a project's own components on a local page, with the project's own Vite.
import { createHash, randomUUID } from "node:crypto";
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
import { findGuides, guidesPlugin, guideBody, guideModule } from "./guides.js";
import { describeFramework } from "../frameworks.js";
import { frameworkSetup, nativeModule } from "./adapters.js";
import { writeStory } from "./write-story.js";

const HOST = "127.0.0.1";
const DEFAULT_PORT = 5199;
const PAGE = "/__threadmark/";
const VIRTUAL = "virtual:threadmark-preview/";

/** The page's own files sit beside this one in the source, and in `preview/` once built. */
function assetPath(name) {
  const here = dirname(fileURLToPath(import.meta.url));
  const built = join(here, "preview", name);
  if (!existsSync(built) && name.endsWith(".woff2")) {
    const family = name.startsWith("geist-mono") ? "geist-mono" : "geist";
    const weight = name.slice(-9, -6);
    return createRequire(import.meta.url).resolve(`@fontsource/${family}/files/${family}-latin-${weight}-normal.woff2`);
  }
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
    try { path = resolve(name); } catch {
      // ESM-only Vite plugins can expose only the import condition.
      if (name !== "@sveltejs/vite-plugin-svelte") return null;
      for (const dir of resolve.paths(name) || []) {
        const pkg = join(dir,name,"package.json");
        if (!existsSync(pkg)) continue;
        const target = JSON.parse(await readFile(pkg,"utf8")).exports?.["."]?.import;
        if (target) path = join(dir,name,target.default || target);
        break;
      }
      if (!path) return null;
    }
    // Older Vite versions answer `require` with a file that only warns; the real one is next to it.
    return import(/* @vite-ignore */ pathToFileURL(path).href.replace(/vite\/index\.cjs$/, "vite/dist/node/index.js"));
  };
  const installed = name => { try { resolve(name); return true; } catch { return false; } };
  const vite = await load("vite");
  if (!vite) throw new PreviewError("The preview runs on Vite, and this project doesn't have it. Add it, then try again:\n\n  npm install --save-dev vite\n\nIt won't change how your app runs or builds.");
  return { installed, name: manifest.name || "your project", isNext: Boolean(manifest.dependencies?.next || manifest.devDependencies?.next), load, vite };
}

// Plain React packages and older Create React App projects often put JSX
// in .js files. Do not change any project's own configured transform.
function plainReact(root, vite, entries) {
  if (["js", "mjs", "cjs", "ts", "mts", "cts"].some(ext => existsSync(join(root, "vite.config." + ext)))) return {};
  return {
    esbuild: { jsx: "automatic" },
    define: { global: "globalThis", __DEV__: "true" },
    resolve: { dedupe: ["react", "react-dom"] },
    optimizeDeps: { entries, include: ["react", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"], esbuildOptions: { loader: { ".js": "jsx" } } },
    plugins: [{
      name: "threadmark-jsx",
      enforce: "pre",
      async transform(code, id) {
        if (!id.startsWith(root + "/") || id.includes("/node_modules/") || !id.endsWith(".js") || !/<[A-Za-z>]/.test(code)) return;
        return vite.transformWithEsbuild(code, id, { loader: "jsx", jsx: "automatic" });
      },
    }],
  };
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
function previewModule(component, components, styles, setup, story, environment) {
  const csf = story?.format === "csf";
  const storyOptions = story && `project: ${csf && environment.preview ? "await import(" + JSON.stringify("/" + environment.preview) + ")" : "{}"},
    stories: await import(${JSON.stringify("/" + story.file)}), info: ${JSON.stringify(story)},
    mocks: ${environment.mocks ? '() => import("' + VIRTUAL + 'mocks")' : 'null'}`;
  if (component.framework) return nativeModule(component, styles, storyOptions, environment);
  if (story) {
    // A separate virtual module keeps CSF imports out of automatic previews,
    // even when an individual story has a broken dependency.
    return `${[...new Set([...styles, ...component.styles])].map(path => `import ${JSON.stringify(path)};`).join("\n")}
import * as React from "react";
import { createRoot } from "react-dom/client";
import { start } from "${VIRTUAL}frame";
import { flushSync } from "react-dom";
import { prepare } from "${VIRTUAL}story";
let selected;
try {
  const renderer = ${csf && environment.renderer ? 'await import("@storybook/react")' : "null"};
  selected = await prepare({ React, createRoot, flushSync, renderer, ${storyOptions} });
} catch (problem) { selected = { problem }; }
start({ React, createRoot, related: {}, icons: {}, ...selected });`;
  }
  const { components: others, icons } = relatedTo(component, components);
  const frameworks = setup ? {} : component.frameworks;
  const text = JSON.stringify;
  const load = (file) => `await import(${text(file)}).catch(() => null)`;
  const wrapOf = (item) => (component.inside.some((chain) => chain.at(-1).name === item.name) ? item.wrap ?? null : null);
  return `${[...new Set([...styles, ...component.styles])].map((path) => `import ${text(path)};`).join("\n")}
import * as React from "react";
import { createRoot } from "react-dom/client";
import { start } from "${VIRTUAL}frame";
const pick = (module, path) => path?.reduce((found, key) => found?.[key], module);
const related = {};
const icons = {};
const providers = [];
${frameworks?.router ? `providers.push({ provider: true, target: pick(${load(frameworks.router)}, ["MemoryRouter"]) });` : ""}
${frameworks?.store ? `{
  const Provider = pick(${load(frameworks.store)}, ["Provider"]);
  const state = {};
  const store = { getState: () => state, subscribe: () => () => {}, dispatch: action => action };
  if (Provider) providers.push({ provider: true, target: ({ children }) => React.createElement(Provider, { store }, children) });
}` : ""}
${component.providers.map(({ file, key, ...entry }) => `providers.push({ ...${text(entry)}, target: pick(${load("/" + file)}, ${text([key])}) });`).join("\n")}
${others.map((item) => `related[${text(item.name)}] = { wrap: ${text(wrapOf(item))}, filler: ${text(item.filler)}, args: ${text(item.start)}, Component: pick(${load(`/${item.file}`)}, ${text(item.path)}) };`).join("\n")}
${icons.map((icon) => `icons[${text(text(icon))}] = pick(${load(icon.from)}, ${text(icon.path)});`).join("\n")}
let Component, problem, setup;
const info = ${text({ name: component.name, file: component.file })};
try {
  Component = pick(await import(${text(`/${component.file}`)}), ${text(component.path)});
  ${setup ? `setup = await import(${text("/" + setup)});` : ""}
} catch (error) { problem = error; }
start({ React, createRoot, related, icons, providers, Component, problem, info, setup, recordings: ${text(component.recordings)}, host: ${text(component.host ?? null)}, wrap: ${text(component.wrap ?? null)} });`;
}

/** Nothing in a preview may talk to another server. */
const noOutside = (port) => `connect-src 'self' data: blob: ws://${HOST}:${port} ws://localhost:${port}`;

/** Threadmark's dashboard may show the preview on a project's Components tab. No other site can. */
const FRAMED_BY = "frame-ancestors 'self' https://app.usethreadmark.com https://app-production-3a5f.up.railway.app http://localhost:* http://127.0.0.1:*";

/** What the Components tab loads to see whether a preview is running here, and for which project. */
const helloPage = (project, id) => `<!doctype html><title>Threadmark components</title><script>parent.postMessage(${JSON.stringify({ from: "threadmark-components", project, id }).replace(/</g, "\\u003c")}, "*")</script>`;

/** The Tokens page runs beside the app's own styles, so text samples use the app's real fonts. */
const tokensModule = (styles) => `${styles.map((path) => `import(${JSON.stringify(path)}).catch(() => {});`).join("\n")}
import { start } from "${VIRTUAL}tokens-page";
start();`;

function storyEnvironment(root, storybook) {
  const fromApp = createRequire(join(root, "package.json"));
  const installed = name => {
    try { fromApp.resolve(name); return true; } catch { return false; }
  };
  const preview = storybook && ["tsx", "ts", "jsx", "js", "mjs", "mts"].map(ext => ".storybook/preview." + ext).find(file => existsSync(join(root, file)));
  return { preview, renderer: storybook && installed("@storybook/react"), mocks: installed("msw"), lit: installed("lit") };
}

function previewPlugin({ root, environment, frameworks, adoption, noSetup, page, frame, editor, workspace, tokensPage, look, lookCss, project, libraries, first, load, styles, head, htmlClass, guides, writeStories }) {
  const writeToken = writeStories ? randomUUID() : undefined;
  // The real path stays local. Two checkouts of the same package get different identities across restarts.
  const projectId = createHash("sha256").update(root).digest("hex").slice(0, 32);
  const hello = helloPage(project, projectId);
  const setup = !noSetup && ["tsx", "jsx", "ts", "js"].map((ext) => "threadmark.preview." + ext).find((file) => existsSync(join(root, file)));
  return {
    name: "threadmark-preview",
    enforce: "post",
    config(config) {
      // Always a plain local page with no way through to a backend, whatever the app's own server does.
      config.server = { ...config.server, proxy: {} };
      for (const key of ["https", "hmr", "origin"]) delete config.server[key];
    },
    resolveId(id) {
      if (id === PAGE + "record.js") return `\0${VIRTUAL}record`;
      return id.startsWith(VIRTUAL) ? `\0${id}` : null;
    },
    async load(id) {
      if (!id.startsWith(`\0${VIRTUAL}`)) return null;
      const name = id.slice(VIRTUAL.length + 1);
      if (name === "frame") return frame;
      if (name === "docs/jsx-runtime") return readFile(assetPath(frameworks.has("react") ? "guide-react.js" : "guide-dom.js"), "utf8");
      if (name === "args" || name === "native" || name === "story" || name === "mocks") return readFile(assetPath(name + ".js"), "utf8");
      if (name === "record") return `import { record } from "rrweb";
import { recordSample } from "${VIRTUAL}frame";
recordSample(record);`;
      if (name === "tokens") return tokensModule(styles);
      if (/^guide-\d+$/.test(name)) return guideModule(guides[Number(name.slice(6))], styles, frameworks.has("angular"));
      if (name === "tokens-page") return tokensPage;
      if (name === "look") return `${look}\nexport const CSS = ${JSON.stringify(lookCss)};`;
      const [library, index, story] = name.split("-").map(Number);
      const { components } = await load(library);
      return previewModule(components[index], components, styles, setup, components[index].stories?.[story], environment);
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
          if (writeToken && request.method === "POST" && url.pathname === PAGE + "write-story") {
            if (request.headers.origin !== "http://" + request.headers.host || request.headers["x-threadmark"] !== writeToken ||
                request.headers["content-type"] !== "application/json") return refuse(403);
            try { return send("application/json", JSON.stringify(await writeStory(root, load, request))); }
            catch (error) { response.statusCode = 400; return send("application/json", JSON.stringify({ error: error.message })); }
          }
          if (request.method !== "GET" && request.method !== "HEAD") return refuse(405);
          if (url.pathname === "/" || url.pathname === PAGE.slice(0, -1)) { response.setHeader("location", PAGE); return refuse(302); }
          if (url.pathname.startsWith(PAGE)) response.setHeader("content-security-policy", FRAMED_BY);
          if (url.pathname === PAGE) return send("text/html; charset=utf-8", page);
          if (url.pathname === `${PAGE}look.js`) return send("text/javascript; charset=utf-8", look);
          if (url.pathname === `${PAGE}editor.js`) return send("text/javascript; charset=utf-8", editor);
          if (url.pathname === `${PAGE}workspace.js`) return send("text/javascript; charset=utf-8", workspace);
          if (["checks.js", "library.js"].some(name => url.pathname === PAGE + name)) {
            return send("text/javascript; charset=utf-8", await readFile(assetPath(url.pathname.slice(PAGE.length))));
          }
          if (url.pathname === PAGE + "library.html") return send("text/plain; charset=utf-8", await readFile(assetPath("library.html")));
          // Load analysis tools only on demand and resolve from the CLI, never from the app.
          if (url.pathname === PAGE + "axe.js" || url.pathname === PAGE + "capture.js") {
            const pkg = url.pathname === PAGE + "axe.js" ? "axe-core/axe.min.js" : "modern-screenshot/dist/index.js";
            return send("text/javascript; charset=utf-8", await readFile(createRequire(import.meta.url).resolve(pkg)));
          }
          if (url.pathname === `${PAGE}look.css`) return send("text/css; charset=utf-8", lookCss);
          if (url.pathname === `${PAGE}hello`) return send("text/html; charset=utf-8", hello);
          const library = Number(url.searchParams.get("l") ?? first);
          if (url.pathname === `${PAGE}data.json`) return libraries[library] ? send("application/json", JSON.stringify({ project, projectId, libraries, library, adoption, guides, writeToken, ...await load(library) })) : refuse(404);
          if (url.pathname === PAGE + "guide") {
            const index = Number(url.searchParams.get("id"));
            if (!guides[index]) return refuse(404);
            response.setHeader("content-security-policy", noOutside(port) + "; " + FRAMED_BY);
            const html = `<!doctype html><html lang="en"><head><title>Guide</title></head><body>${guideBody}<script type="module">import "${VIRTUAL}guide-${index}";</script></body></html>`;
            return send("text/html; charset=utf-8", await server.transformIndexHtml(PAGE + "guide-" + index + ".html", html));
          }
          if (url.pathname === `${PAGE}tokens.json`) return send("application/json", JSON.stringify({ project, kinds: sortTokens(await readProjectTokens(root)) }));
          if (url.pathname === `${PAGE}tokens`) {
            response.setHeader("content-security-policy", `${noOutside(port)}; ${FRAMED_BY}`);
            const html = `<!doctype html><html lang="en" class="${htmlClass}"><head>${head}<title>Tokens</title></head><body><div id="threadmark-tokens"></div><script type="module">import "${VIRTUAL}tokens";</script></body></html>`;
            return send("text/html; charset=utf-8", await server.transformIndexHtml(`${PAGE}tokens.html`, html));
          }
          const font = /^\/__threadmark\/(geist(?:-mono-400|-[456]00)\.woff2)$/.exec(url.pathname)?.[1];
          if (font) { const file = await readFile(assetPath(font)).catch(() => null); return file ? send("font/woff2", file) : refuse(404); }
          if (url.pathname === `${PAGE}frame`) {
            const index = Number(url.searchParams.get("c") ?? NaN);
            if (!libraries[library] || !(await load(library)).components[index]) return refuse(404);
            const story = url.searchParams.get("story");
            if (story !== null && (!/^\d+$/.test(story) || !(await load(library)).components[index].stories?.[story])) return refuse(404);
            const id = [library, index, ...(story === null ? [] : [story])].join("-");
            response.setHeader("content-security-policy", `${noOutside(port)}; ${FRAMED_BY}`);
            const html = `<!doctype html><html lang="en" class="${htmlClass}"><head>${head}<title>Preview</title></head><body><div id="threadmark-preview"></div><script type="module">import "${VIRTUAL}${id}";</script></body></html>`;
            return send("text/html; charset=utf-8", await server.transformIndexHtml(`${PAGE}frame-${id}.html`, html));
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
export async function startPreview({ root: given, port, library: wanted, open = false, noSetup = false, stories = !noSetup, storybook = false, quiet = false, writeStories = false, publish }) {
  // Vite follows links to files, so a linked folder would otherwise load each file at two addresses.
  const root = await realpath(given);
  const project = await readProject(root);
  const scan = await scanProject(root, { stories, storybook });
  const available = item => item.uses > 0 || item.stories?.length;
  const active = scan.components.filter(available);
  const frameworks = new Set(active.map(item => item.framework || "react"));
  if (frameworks.has("react") && (!project.installed("react") || !project.installed("react-dom/client"))) {
    throw new PreviewError("The React preview needs React 18 or newer and react-dom in this project.");
  }
  const usable = scan.libraries.filter(({ folder, inUse }) => inUse || scan.components.some(item => item.library === folder && available(item)));
  let library = usable.find(({ mostlyUsedBy }) => mostlyUsedBy === undefined)?.folder ?? usable[0]?.folder ?? null;
  if (wanted !== undefined) {
    const folder = wanted.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
    if (!usable.some((item) => item.folder === folder)) throw new PreviewError(`No components in use were found in ${wanted}.${usable.length ? ` Choose one of these:\n\n${usable.map((item) => `  ${item.folder}`).join("\n")}` : ""}`);
    library = folder;
  }
  // Components shared across the app without a folder of their own count as one more library, under null.
  const folders = [...usable.map(({ folder }) => folder), ...(scan.components.some((item) => item.library === null && available(item)) ? [null] : [])];
  const first = folders.indexOf(library);
  // Only the library on screen is read; the others wait until someone picks them.
  const read = new Map();
  const load = (index) => {
    if (!read.has(index)) {
      const selected = active.filter(item => item.library === folders[index]);
      const react = selected.some(item => !item.framework)
        ? describeComponents({ root, scan, names:item => !item.framework && selected.includes(item) }) : Promise.resolve([]);
      const described = react.then(found => found.concat(selected.filter(item => item.framework).map(item => describeFramework(item,active))))
        .then((found) => ({ components: found.map(({ usedIn, ...item }) => item), groups: groupComponents(found, folders[index], usable[index]?.definitionFiles) }));
      described.catch(() => read.delete(index));
      read.set(index, described);
    }
    return read.get(index);
  };
  const { components } = first < 0 ? { components: [] } : await load(first);
  if (!components.length) throw new PreviewError(scan.checked.storyIssues?.[0]?.message || "No shared components in use were found. Use --root <dir> if your app is in another folder.");

  // Read once, so updating Threadmark while a preview is open can't pair a new page with this version's data.
  const [page, frame, editor, workspace, tokensPage, look, lookCss] = await Promise.all(["page.html", "frame.js", "editor.js", "workspace.js", "tokens-page.js", "look.js", "look.css"].map((name) => readFile(assetPath(name), "utf8")));
  const app = await appStyles(root);
  if (frameworks.has("angular") && !app.styles.length && existsSync(join(root,"src/styles.css"))) app.styles.push("/src/styles.css");
  const environment = stories && scan.components.some(item => item.stories?.length) ? storyEnvironment(root, storybook) : null;
  const guides = noSetup ? [] : await findGuides(root, scan.components);
  const entries = [...new Set(components.map(({ file }) => file))];
  const react = project.isNext ? await nextSetup({ root, load: project.load, files: entries }) :
    frameworks.has("react") ? plainReact(root, project.vite, entries) : {};
  const setup = active.some(item => item.framework) ? await frameworkSetup(root,project,frameworks,publish,react) : react;
  const from = process.cwd();
  // Tailwind looks for class names from the current folder.
  process.chdir(root);
  let server;
  try {
    const plugins = [...(setup.plugins || [])];
    // Pre-bundle the local story runner's imports before the first frame.
    // Otherwise Vite can restart that frame midway through a cold play.
    if (environment && frameworks.has("react")) {
      plugins.push({
        name: "threadmark-story-react",
        config: () => ({ optimizeDeps: { include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"] } }),
      });
    }
    if (guides.length) plugins.push(guidesPlugin(project, root, active.filter(c => c.framework).map(c => describeFramework(c,active))));
    // Keep network mocks inside the selected story's frame. No service
    // worker may take control of other previews on the same origin.
    if (environment?.mocks) plugins.push({
      name: "threadmark-story-msw", enforce: "pre",
      resolveId(id) { if (id === "msw-storybook-addon") return "\0" + VIRTUAL + "mocks"; },
      config() { return { optimizeDeps: { exclude: ["msw-storybook-addon"] } }; },
    });
    const catalog = { root, environment, frameworks, adoption: scan.plainHtml, noSetup, page, frame, editor, workspace, tokensPage, project: project.name,
      libraries: folders.map(folder => folder === null ? "Shared across the app" : folder || "."), first, load, look, lookCss, ...app, guides, writeStories };
    if (publish) {
      catalog.frame = frame.replace("/__threadmark/record.js", "./record.js");
      catalog.tokensPage = tokensPage.replaceAll("/__threadmark/geist", "./geist");
      catalog.look = look.replace('new URL("tokens" +', 'new URL("tokens.html" +');
    }
    plugins.push(previewPlugin(catalog));
    if (publish) {
      const { buildSite } = await import("./site.js");
      return await buildSite({ ...publish, catalog, project, setup, plugins, assetPath });
    }
    server = await project.vite.createServer({
      ...setup,
      root,
      base: "/",
      // Kept out of the project, so a preview leaves nothing behind in it. Other plugins skip packages by the folder name.
      // The setup file can add a different set of dependencies. Concurrent
      // automatic and configured previews must not replace each other's bundles.
      cacheDir: join(tmpdir(), `threadmark-preview-${createHash("sha1").update(root).digest("hex").slice(0, 10)}`, "node_modules", noSetup ? (stories ? ".vite-stories" : ".vite-automatic") : ".vite"),
      clearScreen: false,
      ...(quiet ? { logLevel: "silent" } : {}),
      plugins,
      server: { ...setup.server, host: HOST, port: port ?? DEFAULT_PORT, strictPort: port !== undefined, open: open ? PAGE : false },
    });
    await server.listen();
  } catch (error) {
    await server?.close();
    if (/already in use/.test(error.message)) throw new PreviewError(`Port ${port} is already in use. Choose another with --port, or leave it out and one will be found.`);
    throw error;
  } finally { if (publish || !server?.httpServer?.listening) process.chdir(from); }
  return {
    url: `http://${HOST}:${server.httpServer.address().port}${PAGE}`,
    count: components.length,
    checked: scan.checked,
    first, folders, load,
    library,
    otherLibraries: usable.map(({ folder }) => folder).filter((folder) => folder !== library),
    close: () => closeQuietly(server).finally(() => process.chdir(from)),
  };
}

/** Runs `threadmark components preview` until it is stopped. Returns 0 when stopped, 1 when it couldn't start. */
export async function runPreview({ root, port, library, open, noSetup, storybook, writeStories, stdout, stderr }) {
  stdout.write("Reading your components…\n");
  let preview;
  try {
    preview = await startPreview({ root, port, library, open, noSetup, storybook, writeStories });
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
