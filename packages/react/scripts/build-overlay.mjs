import { readFile, writeFile } from "node:fs/promises";
import { parse } from "@babel/parser";
import { build } from "esbuild";

// Reuse the built SDK (including inline fonts and styles). Only this opt-in
// entry embeds React. Preserve on-demand loading of media and replay code.
await build({
  entryPoints: ["src/overlay.js"],
  bundle: true,
  splitting: true,
  format: "esm",
  outdir: "dist",
  chunkNames: "overlay/[name]-[hash]",
  define: { "process.env.NODE_ENV": '"production"' },
  external: ["rrweb", "rrweb-snapshot", "modern-screenshot"],
  minify: true,
  target: "es2022",
});

// Project only the data types, so a plain TypeScript app never has to resolve
// React's JSX types. Keep callback and survey contracts in one source of truth.
const types = [];
for (const file of ["index", "surveys"]) {
  const source = await readFile("src/" + file + ".d.ts", "utf8");
  const { program } = parse(source, { sourceType: "module", plugins: [["typescript", { dts: true }]] });
  for (const node of program.body) {
    if (["TSInterfaceDeclaration", "TSTypeAliasDeclaration"].includes(node.declaration?.type)) {
      types.push(source.slice(node.start, node.end).replaceAll('import("./surveys.js").', ""));
    }
  }
}
await writeFile("dist/overlay-types.d.ts", types.join("\n") + "\n");
const api = await readFile("src/overlay.d.ts", "utf8");
await writeFile("dist/overlay.d.ts", api.replaceAll("./index.js", "./overlay-types.js"));
