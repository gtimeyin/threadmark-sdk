import { parse } from "@babel/parser";
import { relative } from "node:path";
import { nativeLoader, rendererImports } from "./adapters.js";
import { walkFiles, displayPath } from "../../files.js";
import { EXAMPLE_FILE } from "../scan.js";

// Keep authored documentation opt-in. Ordinary README files, private notes
// and unrelated pages must not land in a published library by accident.
export async function findGuides(root, components) {
  const paths = [];
  const names = new Set(components.flatMap(({ file, name }) => [
    file.replace(/\.[^.]+$/, ".mdx"), file.slice(0, file.lastIndexOf("/") + 1) + name + ".mdx",
  ]));
  await walkFiles(root, path => {
    const file = displayPath(root, path);
    if (/\.mdx$/i.test(file) && !EXAMPLE_FILE.test(file) && (names.has(file) || file.startsWith("docs/design-system/") || file.endsWith(".threadmark.mdx"))) paths.push(file);
  });
  return paths.sort();
}

export function guidesPlugin(project, root, native) {
  return {
    name: "threadmark-mdx", enforce: "pre",
    async transform(text, id) {
      if (!id.endsWith(".mdx?threadmark-guide")) return;
      const compiler = await project.load("@mdx-js/mdx");
      if (!compiler) throw Error("Install @mdx-js/mdx in the project to use authored documentation.");
      const code = String(await compiler.compile(text, { development: false, jsxImportSource: "virtual:threadmark-preview/docs" }));
      if (!native.length) return { code, map: null };
      // Use Vite's resolver so aliases and extensionless Angular imports work.
      // Only load components imported by this document.
      const bindings = [];
      for (const item of parse(code, { sourceType: "module" }).program.body) {
        if (item.type !== "ImportDeclaration" || item.source.value.startsWith("virtual:")) continue;
        const resolved = await this.resolve(item.source.value, id);
        if (!resolved) continue;
        const file = relative(root, resolved.id.split("?")[0]).replaceAll("\\", "/");
        for (const spec of item.specifiers) {
          const key = spec.type === "ImportDefaultSpecifier" ? "default" : spec.imported?.name;
          const component = native.find(c => c.file === file && c.exportName === key);
          if (component) bindings.push("bindGuide(" + spec.local.name + ", " + nativeLoader(component) + ");");
        }
      }
      if (!bindings.length) return { code, map: null };
      return { code: code + "\n" + rendererImports +
        '\nimport { bindGuide } from "virtual:threadmark-preview/docs/jsx-runtime";\n' + bindings.join("\n"), map: null };
    },
  };
}

// Only the document iframe imports MDX or its compositions. The UI receives
// its measured height, never the project's executable module.
export function guideModule(file, styles, angular) {
  return `
import { renderGuide } from "virtual:threadmark-preview/docs/jsx-runtime";
${styles.map(path => "import " + JSON.stringify(path) + ";").join("\n")}
const article = document.querySelector("article");
const error = problem => { article.textContent = "Could not load this guide. " + String(problem?.message || problem).split("\\n")[0]; article.dataset.error = "true"; };
addEventListener("error", event => error(event.error));
new ResizeObserver(() => parent.postMessage({from:"threadmark-docs",height:article.offsetHeight},location.origin)).observe(article);
try {
  ${angular ? 'await import("@angular/compiler");' : ""}
  const { default: Guide } = await import(${JSON.stringify("/" + file + "?threadmark-guide")});
  await renderGuide(article, Guide, error);
} catch (problem) { error(problem); }`;
}

export const guideBody = `<style>html,body{display:block;margin:0;padding:0;background:white;color:#14201c;min-height:0}
article[data-guide]{display:flow-root;padding:18px 24px;font:15px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
article[data-guide] :is(h1,h2,h3){line-height:1.25;letter-spacing:-.025em}
article[data-guide] :is(pre,blockquote){padding:12px;background:#f1f5f3;border-radius:6px;overflow:auto}
article[data-guide] img{max-width:100%}article[data-guide] a{color:#035d47}</style><article data-guide></article>`;
