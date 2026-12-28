// Turns an import such as "./button", "@/ui/button", or "@acme/ui" into a file in the project.
// Works on a set of known paths, so it never touches the disk.

const EXTENSIONS = ["", ".tsx", ".ts", ".jsx", ".js", ".mjs", ".mts", ".cjs", ".cts"];

export const folderOf = (path) => path.split("/").slice(0, -1).join("/");

export function joinPath(...parts) {
  const out = [];
  for (const part of parts.join("/").split("/")) {
    if (!part || part === ".") continue;
    if (part === ".." && out.length && out.at(-1) !== "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

function matchPattern(pattern, text) {
  const [before, after] = pattern.split("*");
  if (after === undefined) return pattern === text ? "" : null;
  return text.length >= before.length + after.length && text.startsWith(before) && text.endsWith(after) ? text.slice(before.length, text.length - after.length) : null;
}

function exportTargets(entry) {
  if (typeof entry === "string") return [entry];
  if (Array.isArray(entry)) return entry.flatMap(exportTargets);
  return entry && typeof entry === "object" ? Object.values(entry).flatMap(exportTargets) : [];
}

/**
 * @param files    every source path in the project, relative to its root
 * @param configs  [{ file, data }] tsconfig and jsconfig files
 * @param packages [{ file, data }] package.json files
 */
export function createResolver({ files, configs = [], packages = [] }) {
  const known = new Set(files);
  const asFile = (path) => {
    for (const extension of EXTENSIONS) if (known.has(path + extension)) return path + extension;
    for (const extension of EXTENSIONS.slice(1)) if (known.has(joinPath(path, `index${extension}`))) return joinPath(path, `index${extension}`);
    // TypeScript lets `./button.js` mean button.ts or button.tsx.
    const swapped = path.match(/^(.*)\.([cm]?)jsx?$/);
    return swapped ? [`${swapped[1]}.${swapped[2]}ts`, `${swapped[1]}.tsx`].find((candidate) => known.has(candidate)) || null : null;
  };

  const aliases = configs.flatMap(({ file, data }) => {
    const options = data?.compilerOptions || {};
    const base = joinPath(folderOf(file), options.baseUrl || ".");
    const rules = Object.entries(options.paths || {}).map(([pattern, targets]) => ({ folder: folderOf(file), base, pattern, targets: [].concat(targets || []) }));
    if (options.baseUrl) rules.push({ folder: folderOf(file), base, pattern: "*", targets: ["*"] });
    return rules;
  }).sort((a, b) => b.folder.length - a.folder.length || Number(a.pattern === "*") - Number(b.pattern === "*") || b.pattern.length - a.pattern.length);

  const workspaces = packages.filter(({ data }) => typeof data?.name === "string").map(({ file, data }) => ({ name: data.name, folder: folderOf(file), data }));

  const inWorkspace = (source) => {
    const found = workspaces.find(({ name }) => source === name || source.startsWith(`${name}/`));
    if (!found) return null;
    const rest = source.slice(found.name.length + 1);
    const { exports, source: sourceField, main, module } = found.data;
    const candidates = [];
    if (exports && typeof exports === "object") {
      for (const [key, entry] of Object.entries(exports)) {
        if (!key.startsWith(".")) continue;
        const middle = matchPattern(key, rest ? `./${rest}` : ".");
        if (middle !== null) candidates.push(...exportTargets(entry).map((target) => target.replaceAll("*", middle)));
      }
      if (!rest && !Object.keys(exports).some((key) => key.startsWith("."))) candidates.push(...exportTargets(exports));
    } else if (typeof exports === "string" && !rest) candidates.push(exports);
    if (!rest) candidates.push(...[sourceField, module, main].filter((item) => typeof item === "string"), "src/index", "index");
    else candidates.push(rest, `src/${rest}`);
    // Built files aren't scanned, so a "dist" path is tried in "src" too.
    for (const candidate of candidates.flatMap((item) => [item, item.replace(/^(\.\/)?(?:dist|build|lib)\//, "src/")])) {
      const file = asFile(joinPath(found.folder, candidate));
      if (file) return file;
    }
    return null;
  };

  /** The project file an import points at, or null when it comes from an outside package. */
  return function resolve(from, source) {
    if (source.startsWith(".")) return asFile(joinPath(folderOf(from), source));
    for (const { folder, base, pattern, targets } of aliases) {
      if (folder && !from.startsWith(`${folder}/`)) continue;
      const middle = matchPattern(pattern, source);
      if (middle === null) continue;
      for (const target of targets) {
        const file = asFile(joinPath(base, String(target).replace("*", middle)));
        if (file) return file;
      }
    }
    const workspace = inWorkspace(source);
    if (workspace) return workspace;
    // "@/x" and "~/x" are usually set in a bundler config, which is code and isn't read.
    const short = source.match(/^[@~]\/(.+)$/);
    if (!short) return null;
    for (let folder = folderOf(from); ; folder = folderOf(folder)) {
      const file = asFile(joinPath(folder, "src", short[1])) || asFile(joinPath(folder, short[1]));
      if (file || !folder) return file;
    }
  };
}
