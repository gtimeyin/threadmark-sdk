import * as parser from "@babel/parser";
import { literal, property, typeName } from "../parse.js";

// Attach JIT metadata to signal inputs and turn external resources into
// module imports relative to the owning component, including nested imports.
function angularResources() {
  return {
    name: "threadmark-angular-resources",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith(".ts") || id.includes("/node_modules/") || !code.includes("@Component")) return;
      const body = parser.parse(code, { sourceType: "module", plugins: ["decorators-legacy", "typescript"] }).program
        .body;
      const edits = [],
        imports = [];
      const resource = (path, suffix) => {
        if (typeof path !== "string" || /^(?:[a-z]+:|\/)/i.test(path))
          throw Error("Expected a relative Angular template or style path.");
        const name = "__tm_resource_" + imports.length;
        imports.push(
          "import " + name + " from " + JSON.stringify((path.startsWith(".") ? path : "./" + path) + suffix) + ";",
        );
        return name;
      };
      let signals = false;
      for (const statement of body) {
        const node = statement.declaration || statement;
        const config = node.decorators?.find((item) => typeName(item.expression.callee) === "Component")?.expression
          .arguments[0];
        if (!config) continue;
        for (const item of config.properties || []) {
          const key = item.key?.name || item.key?.value;
          if (key === "templateUrl")
            edits.push([item.start, item.end, "template: " + resource(literal(item.value), "?raw")]);
          if (key === "styleUrls" || key === "styleUrl") {
            const list = key === "styleUrls" ? item.value.elements : [item.value];
            if (!list) throw Error("Angular styleUrls must be a literal list.");
            edits.push([
              item.start,
              item.end,
              "styles: [" + list.map((value) => resource(literal(value), "?inline")).join(",") + "]",
            ]);
          }
        }
        for (const field of node.body.body) {
          const call = field.value,
            name = typeName(call?.callee);
          if (!["input", "input.required"].includes(name)) continue;
          const options = call.arguments[name === "input" ? 1 : 0];
          const alias = literal(property(options, "alias")) || field.key.name;
          edits.push([field.start, field.start, "@__tm_input({isSignal:true,alias:" + JSON.stringify(alias) + "}) "]);
          signals = true;
        }
      }
      if (!edits.length) return;
      for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0]))
        code = code.slice(0, start) + text + code.slice(end);
      if (signals) imports.push('import { Input as __tm_input } from "@angular/core";');
      return { code: imports.join("\n") + "\n" + code, map: null };
    },
  };
}

export async function frameworkSetup(root, project, frameworks, publish, base) {
  const { load, vite } = project;
  let config = {};
  // Respect project plugins and avoid applying a second SFC compiler.
  if (frameworks.has("vue") || frameworks.has("svelte")) {
    const env = publish ? { command: "build", mode: "production" } : { command: "serve", mode: "development" };
    const existing = await vite.loadConfigFromFile(env, undefined, root, "silent");
    if (existing) config = { ...existing.config, configFile: false };
  }
  const plugins = (await Promise.all([config.plugins || []].flat(Infinity))).flat(Infinity).filter(Boolean);
  const include = [];
  const need = async (name) => {
    const module = await load(name);
    if (!module) throw Error("Install " + name + " in this project to preview its components.");
    return module;
  };
  if (frameworks.has("vue")) {
    await need("vue");
    include.push("vue");
    if (!plugins.some((p) => p.name === "vite:vue")) plugins.push((await need("@vitejs/plugin-vue")).default());
  }
  if (frameworks.has("svelte")) {
    if (!plugins.some((p) => p.name?.startsWith("vite-plugin-svelte")))
      plugins.push((await need("@sveltejs/vite-plugin-svelte")).svelte());
  }
  if (frameworks.has("angular")) {
    for (const name of ["@angular/compiler", "@angular/core", "@angular/platform-browser"]) {
      if (!project.installed(name)) throw Error("Install " + name + " for the Angular preview.");
      include.push(name);
    }
    plugins.push(angularResources());
  }
  const settings = { plugins, optimizeDeps: { include, entries: [] } };
  if (frameworks.has("angular") || frameworks.has("web-components")) {
    settings.esbuild = {
      tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false } },
    };
  }
  return vite.mergeConfig(base, vite.mergeConfig({ ...config, plugins: [] }, settings));
}

export const rendererImports =
  'import { vueRenderer, svelteRenderer, angularRenderer, elementRenderer } from "virtual:threadmark-preview/native";';

export function nativeLoader(component, story = false) {
  const { framework, file, selector, exportName, controls } = component;
  const json = JSON.stringify;
  const source = "await import(" + json("/" + file) + ")";
  const target = "(" + source + ")[" + json(exportName) + "]";
  const adapters = {
    vue:
      "return vueRenderer(await import(" +
      json(story ? "vue/dist/vue.esm-bundler.js" : "vue") +
      "), " +
      target +
      ", report);",
    svelte: 'return svelteRenderer(await import("svelte"), ' + target + ");",
    angular:
      'await import("@angular/compiler"); return angularRenderer(await import("@angular/core"), await import("@angular/platform-browser"), ' +
      target +
      ", " +
      json(selector) +
      ");",
    "web-components":
      source +
      "; return elementRenderer(" +
      json(selector) +
      "," +
      json(controls.map(({ name, attribute }) => ({ name, attribute }))) +
      ");",
  };
  return "async report => { " + adapters[framework] + " }";
}

export function nativeModule(component, styles, storyOptions, environment) {
  const lit = component.framework === "web-components" && environment?.lit;
  const story = storyOptions
    ? `, async mount => {
    const { prepare } = await import("virtual:threadmark-preview/story");
    return prepare({ mount: storyMount(mount, ${lit ? '(await import("lit")).render' : "null"}), ${storyOptions} });
  }`
    : "";
  return `${styles.map((path) => "import " + JSON.stringify(path) + ";").join("\n")}
${rendererImports}
import { startNative, storyMount } from "virtual:threadmark-preview/native";
startNative(${JSON.stringify(component.controls.map((item) => item.name))}, ${nativeLoader(component, !!story)}${story});`;
}
