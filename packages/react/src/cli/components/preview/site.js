import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { readProjectTokens } from "../command.js";
import { sortTokens } from "../token-kinds.js";
import { guideBody } from "./guides.js";

const VIRTUAL = "virtual:threadmark-preview/";
const format = "threadmark.site/1";
const json = data => JSON.stringify(data, null, 2) + "\n";
const csp = '<meta http-equiv="Content-Security-Policy" content="connect-src \'self\' data: blob:; object-src \'none\'; base-uri \'self\'">';
const stat = path => lstat(path).catch(error => { if (error.code !== "ENOENT") throw error; });

// Use Vite's production module graph. Never ship the preview server, its
// writer, a list of absolute source paths or a copy of the app's public dir.
export async function buildSite({ out, version, catalog, project, setup, plugins, assetPath }) {
  const { root, first, project: name, guides, libraries, load, adoption, htmlClass, head } = catalog;
  const dest = join(out, version);
  if (/^(?:index\.html|versions\.json)$/i.test(version)) throw Error("Use a version label distinct from the site index.");
  if (await stat(out) && !(await stat(out)).isDirectory()) throw Error("Choose a directory for the library.");
  await mkdir(out, { recursive: true });
  const lock = join(out, ".threadmark-build.lock");
  await writeFile(lock, String(process.pid), { flag: "wx" });
  let stage;
  try {
    if (await stat(dest)) throw Error("Version already exists. Choose another version.");
    const manifest = join(out, "versions.json");
    const prior = await stat(manifest);
    let versions = [];
    if (prior) {
      if (!prior.isFile()) throw Error("Invalid library index.");
      const info = JSON.parse(await readFile(manifest, "utf8"));
      if (info.format !== format || info.project !== name || !Array.isArray(info.versions)) throw Error("Choose the output folder for this project.");
      versions = info.versions;
    } else if ((await readdir(out)).some(file => file !== ".threadmark-build.lock")) {
      throw Error("Use an empty directory or an existing Threadmark library.");
    }
    stage = await mkdtemp(join(out, ".pending-"));
    const save = async (file, body) => {
      const path = resolve(stage, file);
      if (relative(stage, path).startsWith("..")) throw Error("Invalid asset path.");
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, body, { flag: "wx" });
    };
    const input = { tokens: VIRTUAL + "tokens" };
    let count = 0, stories = 0;
    const projectId = createHash("sha256").update(name + "\n" + version).digest("hex").slice(0, 32);
    for (const [library] of libraries.entries()) {
      const data = await load(library);
      const content = json({ project:name, projectId, libraries, library, adoption, guides, version, ...data });
      if (library === first) await save("data.json", content);
      await save("data-" + library + ".json", content);
      for (const [index, component] of data.components.entries()) {
        count++;
        const key = library + "-" + index;
        input["frame-" + key] = VIRTUAL + key;
        if (component.recordings?.length) input.record = VIRTUAL + "record";
        for (const [story] of (component.stories || []).entries()) {
          stories++;
          input["frame-" + key + "-" + story] = VIRTUAL + key + "-" + story;
        }
      }
    }
    for (const [index] of guides.entries()) input["guide-" + index] = VIRTUAL + "guide-" + index;
    // Vite normally merges named Rollup inputs with the app's main pages.
    // Replace them after config resolution to avoid publishing those pages.
    const entries = { name:"threadmark-library-entries", enforce:"post",
      configResolved(config) {
        config.build.rollupOptions.input = input;
        config.build.rollupOptions.output = {
          format:"es", entryFileNames:"[name].js",
          // Eager URL maps shared by mutually importing components must
          // initialize before either component evaluates its module scope.
          manualChunks(id) {
            if (/\.(?:png|jpe?g|gif|webp|avif|ico)(?:\?url)?$/i.test(id)) return "image-urls";
          },
        };
      },
    };
    const built = await project.vite.build({
      ...setup, root, plugins:[...plugins, entries], base: "./", publicDir:false, logLevel:"error",
      build: { outDir:stage, emptyOutDir:false, write:false, copyPublicDir:false, sourcemap:false, target:"esnext",
        lib:false, cssCodeSplit:true, rollupOptions:{ input, preserveEntrySignatures:"strict", output:{ format:"es", entryFileNames:"[name].js" } } },
    });
    const output = [built].flat().flatMap(bundle => bundle.output);
    const byFile = new Map(output.map(file => [file.fileName, file]));
    for (const file of output) {
      if (file.type === "asset" && !file.fileName.startsWith("assets/")) continue;
      await save(file.fileName, file.type === "asset" ? file.source : file.code);
    }
    for (const key of Object.keys(input)) {
      if (key === "record") continue;
      const css = new Set(), visited = new Set();
      function visit(file) {
        if (!file || visited.has(file)) return;
        visited.add(file);
        for (const child of file.imports || []) visit(byFile.get(child));
        for (const path of file.viteMetadata?.importedCss || []) css.add(path);
      }
      const entry = byFile.get(key + ".js");
      if (!entry) throw Error("Missing library entry " + key);
      visit(entry);
      const links = [...css].map(path => '<link rel="stylesheet" href="./' + path + '">').join("");
      const body = key === "tokens" ? '<div id="threadmark-tokens"></div>' : key.startsWith("guide-") ? guideBody : '<div id="threadmark-preview"></div>';
      const html = `<!doctype html><html lang="en" class="${htmlClass}"><head><meta charset="utf-8">${csp}<meta name="viewport" content="width=device-width,initial-scale=1">${head}${links}<title>Threadmark · ${version}</title></head><body>${body}<script type="module" src="./${key}.js"></script></body></html>`;
      await save(key + ".html", html);
    }
    const page = catalog.page.replace("<head>", '<head>' + csp + '<meta name="threadmark-version" content="' + version + '">').replaceAll("/__threadmark/geist", "./geist");
    await save("index.html", page);
    await save("tokens.json", json({ project: name, kinds: sortTokens(await readProjectTokens(root)) }));
    for (const file of ["look.css","editor.js","workspace.js","checks.js","library.js","library.html","geist-400.woff2","geist-500.woff2","geist-600.woff2","geist-mono-400.woff2"]) {
      await save(file, await readFile(assetPath(file)));
    }
    await save("look.js", catalog.look);
    const require = createRequire(import.meta.url);
    await save("axe.js", await readFile(require.resolve("axe-core/axe.min.js")));
    await save("capture.js", await readFile(require.resolve("modern-screenshot/dist/index.js")));
    const revision = { format, project: name, version, count, stories, guides: guides.length };
    await save("manifest.json", json(revision));
    const next = { format, project: name, versions: [version, ...versions], latest:version };
    const temp = ".update-" + randomUUID();
    await writeFile(join(out, temp), json(next), { flag:"wx" });
    await writeFile(join(out, temp + ".html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Component library</title><meta http-equiv="refresh" content="0;url=./${version}/"></head><body><a href="./${version}/">Open ${version}</a></body></html>`, { flag:"wx" });
    await rename(stage, dest);
    stage = null;
    await rename(join(out, temp), manifest);
    await rename(join(out, temp + ".html"), join(out, "index.html"));
    return { ...revision, path:dest };
  } finally {
    if (stage) await rm(stage, { recursive:true, force:true });
    await rm(lock, { force:true });
  }
}
