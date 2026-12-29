// `threadmark components scan`: which components does this project have, and where are they used?
// Pure functions over file contents; command.js does the file system work.

import { bare, defaultProps, fileName, isComponentName, literal, looksLikeComponent, namesInside, property, readLooseJson, readModule, rootTag, typeArguments, typeName } from "./parse.js";
import { createResolver, folderOf, joinPath } from "./resolve.js";
import { discoverFrameworks } from "./frameworks.js";
import { readTokens } from "./tokens.js";
import { indexStories, STORY_FILE, THREADMARK_STORY } from "./stories.js";

export const FORMAT = "threadmark.components/1";

/** Stories, tests, and playgrounds show components off, so they don't count as real use. */
export const EXAMPLE_FILE = /(?:^|\/)(?:__tests__|__mocks__|__fixtures__|tests?|e2e|cypress|\.storybook|stories|storybook|playground|fixtures?)\/|(?:^|[/._-])(?:stories|story|test|spec|playground|fixture|mock)\.[^/]+$/i;
/** Folder names that hold a design system on their own, and ones that also collect one-off pieces. */
const SYSTEM_FOLDER = /^(?:ui|ui-kit|uikit|kit|ds|design-?system|primitives|atoms|molecules|organisms)$/i;
const SHARED_FOLDER = /^(?:components?|common|shared|elements|widgets)$/i;
const CONTROLS = ["button", "input", "select", "textarea", "dialog", "table"];
const ICON_FOLDER = /(?:^|\/)(?:icons?|svgs?)(?:\/|$)/i;
const ICON_PACKAGE = /icon|lucide|phosphor/i;
const MAX_VALUES = 40;

const byUses = (a, b) => b.uses - a.uses || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.file < b.file ? -1 : 1);
const add = (counts, key, by = 1) => { counts[key] = (counts[key] || 0) + by; };
const sorted = (counts) => Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)));

/** Follows names across files: imports, re-exports, barrels, aliases, lazy(), and members such as Card.Header. */
export function createLinker(modules, resolve) {
  const exported = (file, name, seen = new Set()) => {
    const key = `${file}#${name}`;
    const module = modules.get(file);
    if (!module || seen.has(key)) return null;
    seen.add(key);
    const entry = module.exports[name];
    if (entry?.local) return local(module, entry.local, seen);
    if (entry) return outside(module, entry, seen);
    if (name === "default") return null;
    for (const source of module.stars) {
      const target = resolve(file, source);
      const found = target && exported(target, name, seen);
      if (found) return found;
    }
    return null;
  };
  const outside = (module, { source, name }, seen) => {
    const file = resolve(module.file, source);
    if (!file) return source.startsWith(".") ? null : { package: source, name };
    return name === "*" ? { namespace: file } : exported(file, name, seen);
  };
  const local = (module, name, seen = new Set()) => {
    const value = module.values[name];
    if (value?.lazy) return outside(module, value.lazy, seen);
    if (value) return { module, value };
    return module.imports[name] ? outside(module, module.imports[name], seen) : null;
  };
  /** @returns {{ module, value, part? } | { package, name } | null} */
  const tag = (module, parts) => {
    let found = local(module, parts[0]);
    for (let index = 1; index < parts.length && found; index += 1) {
      if (found.namespace) found = exported(found.namespace, parts[index]);
      else if (found.package) found = { package: found.package, name: found.name === "*" ? parts[index] : `${found.name}.${parts[index]}` };
      else if (found.value.members?.[parts[index]]) found = local(found.module, found.value.members[parts[index]]);
      else found = { ...found, part: [found.part, parts[index]].filter(Boolean).join(".") };
    }
    return found?.namespace ? null : found;
  };
  const type = (module, name) => {
    if (module.types[name]) return { module, node: module.types[name] };
    const imported = module.imports[name];
    const follow = (file, wanted, seen = new Set()) => {
      const target = modules.get(file);
      if (!target || seen.has(`${file}#${wanted}`)) return null;
      seen.add(`${file}#${wanted}`);
      const entry = target.exports[wanted];
      const known = target.types[entry?.local || wanted];
      if (known) return { module: target, node: known };
      const via = entry?.source ? entry : target.imports[entry?.local || wanted];
      const sources = via ? [[via.source, via.name]] : target.stars.map((source) => [source, wanted]);
      for (const [source, next] of sources) {
        const file2 = resolve(target.file, source);
        const found = file2 && follow(file2, next, seen);
        if (found) return found;
      }
      return null;
    };
    const file = imported && resolve(module.file, imported.source);
    return file ? follow(file, imported.name) : null;
  };
  return { tag, local, type };
}

/** Reads what a component accepts from its TypeScript types and its cva() call. */
function createPropReader(link) {
  const merge = (...lists) => Object.assign({}, ...lists);

  function variantsOf(found) {
    const config = found?.value?.variants;
    const props = {};
    const defaults = property(config, "defaultVariants") || property(config, "defaults");
    for (const item of bare(property(config, "variants"))?.properties || []) {
      const values = (bare(item.value)?.properties || []).map((entry) => String(entry.key?.name ?? entry.key?.value)).filter((value) => value !== "undefined");
      const name = item.key?.name ?? item.key?.value;
      const fallback = literal(property(defaults, name));
      if (values.length && values.every((value) => value === "true" || value === "false")) props[name] = { flag: true, default: fallback === true };
      else if (values.length) props[name] = { values, ...(fallback === undefined ? {} : { default: String(fallback) }) };
    }
    return props;
  }

  /** The values a prop's type allows: a list of strings, "flag" for a boolean, or null when it's open-ended. */
  function valuesOf(node, module, depth = 0) {
    if (!node || depth > 12) return null;
    if (node.type === "TSParenthesizedType") return valuesOf(node.typeAnnotation, module, depth + 1);
    if (node.type === "TSBooleanKeyword") return "flag";
    if (node.type === "TSLiteralType") {
      const value = literal(node.literal);
      return value === undefined ? null : typeof value === "boolean" ? "flag" : [value];
    }
    if (node.type === "TSUnionType") {
      const parts = node.types.filter((item) => !/^TS(?:Undefined|Null)Keyword$/.test(item.type)).map((item) => valuesOf(item, module, depth + 1));
      if (parts.length && parts.every((part) => part === "flag")) return "flag";
      const values = [...new Set(parts.filter(Array.isArray).flat())];
      // `"sm" | "lg" | (string & {})` still names the values that matter; `"auto" | number` doesn't.
      return values.length > 1 && parts.filter((part) => part === null).length <= 1 ? values : parts.length === 1 ? parts[0] : null;
    }
    if (node.type === "TSTypeOperator" && node.operator === "keyof") {
      const target = node.typeAnnotation?.type === "TSTypeQuery" && link.local(module, typeName(node.typeAnnotation));
      return target?.value?.object ? target.value.object.properties.map((item) => String(item.key?.name ?? item.key?.value)) : null;
    }
    if (node.type === "TSIndexedAccessType") {
      const object = node.objectType?.type === "TSParenthesizedType" ? node.objectType.typeAnnotation : node.objectType;
      if (object?.type === "TSTypeQuery" && node.indexType.type === "TSNumberKeyword") {
        const values = (link.local(module, typeName(object))?.value?.array?.elements || []).map(literal);
        return values.length && values.every((value) => typeof value === "string") ? values : null;
      }
      const key = node.indexType.type === "TSLiteralType" && literal(node.indexType.literal);
      const prop = key && propsOf(node.objectType, module, depth + 1)[key];
      return prop ? (prop.flag ? "flag" : prop.values) : null;
    }
    if (node.type === "TSTypeReference") {
      if (/^(?:NonNullable|Exclude|Extract)$/.test(typeName(node))) return valuesOf(typeArguments(node)[0], module, depth + 1);
      const target = link.type(module, typeName(node));
      return target?.node.type === "TSTypeAliasDeclaration" ? valuesOf(target.node.typeAnnotation, target.module, depth + 1) : null;
    }
    return null;
  }

  function members(list, module, depth) {
    const props = {};
    for (const item of list) {
      if (item.type !== "TSPropertySignature" || item.computed) continue;
      const values = valuesOf(item.typeAnnotation?.typeAnnotation, module, depth + 1);
      if (values === "flag") props[item.key.name ?? item.key.value] = { flag: true };
      else if (values?.length > 1) props[item.key.name ?? item.key.value] = { values };
    }
    return props;
  }

  function propsOf(node, module, depth = 0) {
    if (!node || depth > 12) return {};
    if (node.type === "TSParenthesizedType") return propsOf(node.typeAnnotation, module, depth + 1);
    if (node.type === "TSTypeLiteral") return members(node.members, module, depth);
    if (node.type === "TSIntersectionType" || node.type === "TSUnionType") return merge(...node.types.map((item) => propsOf(item, module, depth + 1)));
    if (node.type === "TSTypeAliasDeclaration") return propsOf(node.typeAnnotation, module, depth + 1);
    if (node.type === "TSInterfaceDeclaration") {
      return merge(...(node.extends || []).map((item) => propsOf(item, module, depth + 1)), members(node.body.body, module, depth));
    }
    // Parameters<typeof Button>[0]
    if (node.type === "TSIndexedAccessType" && typeName(node.objectType) === "Parameters") return propsOf(node.objectType, module, depth + 1);
    if (node.type !== "TSTypeReference" && node.type !== "TSExpressionWithTypeArguments" && node.type !== "TSClassImplements" && node.type !== "TSInterfaceHeritage") return {};
    const name = typeName(node).split(".").at(-1);
    const [first, second] = typeArguments(node);
    if (name === "VariantProps") return first?.type === "TSTypeQuery" ? variantsOf(link.local(module, typeName(first))) : {};
    if (/^(?:ComponentProps|ComponentPropsWithRef|ComponentPropsWithoutRef|Parameters)$/.test(name)) {
      const target = first?.type === "TSTypeQuery" && link.tag(module, typeName(first).split("."));
      return target?.value ? read(target, depth + 1) : {};
    }
    if (/^(?:Partial|Required|Readonly|PropsWithChildren|PropsWithRef|PropsWithoutRef)$/.test(name)) return propsOf(first, module, depth + 1);
    if (name === "Omit" || name === "Pick") {
      const listed = second?.type === "TSUnionType" ? second.types : [second];
      const names = new Set(listed.map((item) => literal(item?.literal)));
      return Object.fromEntries(Object.entries(propsOf(first, module, depth + 1)).filter(([key]) => names.has(key) === (name === "Pick")));
    }
    const target = link.type(module, typeName(node));
    return target ? propsOf(target.node, target.module, depth + 1) : {};
  }

  /** @returns { [prop]: { values, default? } | { flag: true } } */
  function read({ module, value }, depth = 0) {
    if (depth > 12) return {};
    if (value.alias) {
      const target = link.tag(module, value.alias);
      return target?.value && target.value !== value ? merge(read(target, depth + 1), propsOf(value.propsType, module, depth)) : propsOf(value.propsType, module, depth);
    }
    const param = value.fn?.params?.[0];
    const annotation = (param?.type === "AssignmentPattern" ? param.left : param)?.typeAnnotation?.typeAnnotation;
    const classProps = /^Class/.test(value.fn?.type) ? (value.fn.superTypeParameters ?? value.fn.superTypeArguments)?.params?.[0] : undefined;
    const props = merge(propsOf(value.propsType, module, depth), propsOf(annotation ?? classProps, module, depth));
    // Plain JavaScript has no types, so a cva() call the component uses is the best evidence.
    if (value.fn && !Object.values(props).some((prop) => prop.values)) {
      for (const name of namesInside(value.fn)) {
        const found = module.values[name]?.variants || module.imports[name] ? link.local(module, name) : null;
        if (found?.value?.variants) Object.assign(props, variantsOf(found));
      }
    }
    for (const [name, fallback] of Object.entries(defaultProps(value))) {
      if (props[name]?.values || props[name]?.flag) props[name] = { ...props[name], default: fallback };
    }
    return props;
  }
  return read;
}

/** Props that only ever take a few written values, for components with no types to read. */
function guessOptions(uses) {
  const seen = {};
  for (const { props } of uses) {
    for (const [name, value] of Object.entries(props)) {
      if (typeof value !== "string" || !/^[a-zA-Z][\w-]{0,23}$/.test(value) || /^(?:id|key|name|type|className|class|href|to|src|alt|title|label|placeholder|role|htmlFor|value|style|slot|as|aria-.*|data-.*|.*(?:Id|Label|Title|Text|Name|ClassName))$/.test(name)) continue;
      (seen[name] ||= {})[value] = (seen[name][value] || 0) + 1;
    }
  }
  return Object.fromEntries(Object.entries(seen)
    .filter(([, values]) => { const counts = Object.values(values); return counts.length > 1 && counts.length <= 8 && counts.reduce((a, b) => a + b) >= counts.length * 2; })
    .map(([name, values]) => [name, { values: Object.keys(values).sort(), guessed: true }]));
}

function summariseProps(declared, uses) {
  const options = {};
  const flags = {};
  const all = Object.values(declared).some((prop) => prop.values) ? declared : { ...guessOptions(uses), ...declared };
  for (const [name, prop] of Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (prop.flag) {
      const flag = { uses: 0, varies: 0 };
      if (prop.default === true) flag.default = true;
      for (const { props } of uses) {
        if (props[name] === true) flag.uses += 1;
        else if (name in props && props[name] !== false) flag.varies += 1;
      }
      flags[name] = flag;
      continue;
    }
    if (prop.values.length > MAX_VALUES) continue;
    const option = { values: Object.fromEntries(prop.values.map((value) => [value, 0])), varies: 0 };
    // Object keys erase the distinction between a numeric literal and its string spelling.
    if (prop.values.some((value) => typeof value === "number")) option.choices = prop.values;
    if (prop.default !== undefined) option.default = prop.default;
    if (prop.guessed) option.guessed = true;
    let unset = 0;
    for (const { props, spread } of uses) {
      const value = name in props ? props[name] : spread ? undefined : prop.default ?? null;
      if (value === null) unset += 1;
      else if (value !== undefined && String(value) in option.values) option.values[String(value)] += 1;
      else option.varies += 1;
    }
    if (unset) option.unset = unset;
    options[name] = option;
  }
  return { options, flags };
}

/** The design system folder a file belongs to, going by folder names. */
function namedFolder(file) {
  const parts = folderOf(file).split("/");
  let end = -1;
  let system = false;
  parts.forEach((part, index) => {
    if (SYSTEM_FOLDER.test(part)) system = true;
    if (SYSTEM_FOLDER.test(part) || SHARED_FOLDER.test(part)) end = index;
  });
  return end < 0 ? null : { folder: parts.slice(0, end + 1).join("/"), system };
}

/**
 * @param parser      the `@babel/parser` module
 * @param sources     [{ file, text }] JavaScript and TypeScript, paths relative to the project root
 * @param stylesheets [{ file, text }]
 * @param json        [{ file, text }] package.json, tsconfig*.json, jsconfig.json, components.json
 */
export function scanComponents({ parser, sources, stylesheets = [], json = [], stories = true, storybook = false, storyFiles }) {
  const read = json.map(({ file, text }) => ({ file, data: readLooseJson(parser, text) })).filter(({ data }) => data && typeof data === "object");
  const named = (pattern) => read.filter(({ file }) => pattern.test(file));
  const modules = new Map();
  const unreadable = [];
  for (const { file, text } of sources) {
    if (/\.(?:vue|svelte|html)$/.test(file)) continue;
    try {
      const story = THREADMARK_STORY.test(file) || storybook && (storyFiles?.has(file) ?? STORY_FILE.test(file));
      modules.set(file, readModule(parser, text, file, stories && story));
    } catch {
      unreadable.push(file);
    }
  }
  const resolve = createResolver({
    files: [...modules.keys()],
    configs: named(/(?:^|\/)[jt]sconfig[^/]*\.json$/),
    packages: named(/(?:^|\/)package\.json$/),
  });
  const link = createLinker(modules, resolve);
  const readProps = createPropReader(link);

  const found = new Map();
  const entryFor = ({ module, value }) => {
    const id = `${module.file}#${value.name}`;
    if (!found.has(id)) found.set(id, { id, module, value, uses: [], examples: 0, usedIn: {}, parts: {} });
    return found.get(id);
  };
  const packages = {};
  const isExample = file => EXAMPLE_FILE.test(file) || THREADMARK_STORY.test(file) || storyFiles?.has(file);
  const { components: native, resolveStory } = discoverFrameworks({ parser, sources, modules, isExample, unreadable, summariseProps,
    configs:named(/(?:^|\/)[jt]sconfig[^/]*\.json$/), packages:named(/(?:^|\/)package\.json$/) });
  const storyIssues = [];
  const plain = Object.fromEntries(CONTROLS.map((tag) => [tag, {}]));
  let untraced = 0;

  for (const module of modules.values()) {
    const example = isExample(module.file);
    if (module.storyStatements) {
      try {
        const { target, native, stories: items } = indexStories(module, link, resolveStory);
        if (!native && isExample(target.module.file)) throw Error("The component must be defined outside the story.");
        const entry = native ?? entryFor(target);
        (entry.stories ??= []).push(...items);
      } catch (error) { storyIssues.push({ file: module.file, message: error.message }); }
    }
    for (const use of module.uses) {
      if (use.plain) {
        if (!example && plain[use.parts[0]] && !(use.parts[0] === "input" && use.props.type === "hidden")) add(plain[use.parts[0]], module.file);
        continue;
      }
      const target = use.inner ? null : link.tag(module, use.parts);
      if (!target) { if (!example) untraced += 1; continue; }
      if (target.package) {
        if (example || target.package === "react" || target.package.startsWith("node:")) continue;
        add(packages[target.package] ||= {}, target.name === "default" ? use.parts.join(".") : target.name);
        continue;
      }
      if (isExample(target.module.file)) continue;
      const entry = entryFor(target);
      if (example) entry.examples += 1;
      else if (target.part) add(entry.parts, target.part);
      else { entry.uses.push(use); add(entry.usedIn, module.file); }
    }
  }
  // Components nobody renders yet still belong in the list when they're exported.
  for (const module of modules.values()) {
    if (isExample(module.file)) continue;
    for (const { local } of Object.values(module.exports)) {
      const value = local && module.values[local];
      if (value && looksLikeComponent(value)) entryFor({ module, value });
    }
  }

  // Which folders are the design system? shadcn says so, some folders are named for it, and others earn it by being shared.
  const shadcn = named(/(?:^|\/)components\.json$/).flatMap(({ file, data }) => {
    const alias = data.aliases?.ui || (data.aliases?.components && `${data.aliases.components}/ui`);
    if (!alias) return [];
    const base = folderOf(file);
    const tail = alias.replace(/^[@~]\//, "");
    // Resolve the alias through any file inside that folder, so path settings and workspaces both work.
    const folders = new Set([...modules.keys()].map(folderOf));
    return [...folders].filter((folder) => [joinPath(base, tail), joinPath(base, "src", tail)].includes(folder)
      || [...modules.keys()].some((path) => folderOf(path) === folder && resolve(joinPath(base, "components.json"), `${alias}/${path.split("/").pop().replace(/\.[^.]+$/, "")}`) === path));
  });
  // A component consumed in two files is shared even when one of those
  // consumers is defined alongside its export. Multiple local calls alone
  // still count as a private implementation detail.
  const sharedBeyondOwnFile = (entry) => Object.keys(entry.usedIn).length > 1;
  const byFolder = new Map();
  const iconFolders = {};
  for (const entry of found.values()) {
    if (!isComponentName(entry.value.name) || entry.value.context) continue;
    // A helper that never leaves its own file is a detail of that file, not something the project shares.
    const names = Object.entries(entry.module.exports).filter(([, { local }]) => local === entry.value.name).map(([name]) => name);
    const isPublic = names.length > 0;
    entry.name = names.includes(entry.value.name) ? entry.value.name : names.find(isComponentName) || entry.value.name;
    if (!isPublic && !Object.keys(entry.usedIn).some((file) => file !== entry.module.file)) continue;
    // Hundreds of icons say little about a design system and would bury the rest, so they're only counted.
    if (ICON_FOLDER.test(folderOf(entry.module.file))) {
      const icons = iconFolders[folderOf(entry.module.file)] ||= { icons: 0, inUse: 0, uses: 0 };
      icons.icons += 1;
      icons.inUse += entry.uses.length ? 1 : 0;
      icons.uses += entry.uses.length;
      continue;
    }
    const guess = namedFolder(entry.module.file);
    // components/Button/Button.tsx and components/button/index.tsx belong to components/.
    const own = folderOf(entry.module.file);
    const plainFolder = fileName(`${own}/index.js`) === entry.value.name ? folderOf(own) : own;
    const inShadcn = shadcn.filter((folder) => entry.module.file.startsWith(`${folder}/`)).sort((a, b) => b.length - a.length)[0];
    entry.folder = inShadcn ?? guess?.folder ?? plainFolder;
    const group = byFolder.get(entry.folder) || { folder: entry.folder, kind: inShadcn ? "shadcn" : "internal", system: false, entries: [] };
    group.system ||= Boolean(inShadcn || guess?.system);
    group.entries.push(entry);
    byFolder.set(entry.folder, group);
  }
  for (const group of byFolder.values()) {
    const shared = group.entries.filter(sharedBeyondOwnFile);
    group.isLibrary = group.system ? group.entries.length > 1 : shared.length >= 5 && shared.length / group.entries.length >= 0.6;
    // A library inferred from usage can be a single ui.jsx next to App.jsx and views/.
    // Only the files that supplied shared components belong to it.
    if (group.isLibrary && !group.system) group.definitionFiles = new Set(shared.map((entry) => entry.module.file));
  }

  const listed = [...found.values()].filter((entry) => {
    const group = byFolder.get(entry.folder);
    return group && (entry.stories || (group.definitionFiles ? group.definitionFiles.has(entry.module.file) : group.isLibrary || sharedBeyondOwnFile(entry)));
  });
  const rootOf = (module, value, depth = 0) => {
    const parts = value.alias && !value.fn ? value.alias : rootTag(value);
    if (!parts || depth > 6) return null;
    if (parts.length === 1 && /^[a-z]/.test(parts[0])) return parts[0];
    const target = link.tag(module, parts);
    return target?.value && target.value !== value ? rootOf(target.module, target.value, depth + 1) : null;
  };
  const components = listed.map((entry) => {
    const { module, value } = entry;
    const library = byFolder.get(entry.folder).isLibrary ? entry.folder : null;
    const element = rootOf(module, value);
    return {
      name: entry.name,
      ...(entry.name !== value.name ? { localName: value.name } : {}),
      file: module.file,
      line: value.line,
      library,
      uses: entry.uses.length,
      ...(entry.examples ? { exampleUses: entry.examples } : {}),
      ...(entry.stories ? { stories: entry.stories } : {}),
      ...(element ? { element } : {}),
      ...summariseProps(readProps({ module, value }), entry.uses),
      ...(Object.keys(entry.parts).length ? { parts: sorted(entry.parts) } : {}),
      usedIn: sorted(entry.usedIn),
    };
  }).sort(byUses);

  const libraryGroups = [...byFolder.values()].filter((group) => group.isLibrary);
  const definitions = new Map(components.filter((item) => item.library !== null).map((item) => [item.file, item.library]));
  const libraryOf = (file) => definitions.get(file) ?? libraryGroups.find((group) => group.system && file.startsWith(`${group.folder}/`))?.folder;
  const libraries = libraryGroups.map((group) => {
    const mine = components.filter((component) => component.library === group.folder);
    const from = {};
    for (const component of mine) for (const [file, count] of Object.entries(component.usedIn)) {
      const folder = libraryOf(file);
      if (folder !== undefined) add(from, folder, count);
    }
    const uses = mine.reduce((sum, component) => sum + component.uses, 0);
    const [topFolder, topUses] = Object.entries(from).filter(([folder]) => folder !== group.folder && byFolder.get(folder)?.isLibrary).sort((a, b) => b[1] - a[1])[0] || [];
    const outside = uses - (from[group.folder] || 0);
    return { folder: group.folder, kind: group.kind, components: mine.length, inUse: mine.filter((component) => component.uses).length, uses, outside, ...(topUses / outside >= 0.6 ? { mostlyUsedBy: topFolder } : {}) };
  }).sort((a, b) => Number(Boolean(a.mostlyUsedBy)) - Number(Boolean(b.mostlyUsedBy)) || b.outside - a.outside || (a.folder < b.folder ? -1 : 1))
    .map(({ folder, outside, ...library }) => {
      const files = byFolder.get(folder).definitionFiles;
      return { folder, ...library, ...(files ? { definitionFiles: [...files].sort() } : {}) };
    });

  for (const item of native) {
    if (!item.uses && item.library === null && !item.stories?.length) continue;
    if (components.some(other => other.file === item.file && other.name === item.name)) continue;
    components.push(item);
    if (item.library === null) continue;
    let group = libraries.find(group => group.folder === item.library);
    if (!group) {
      group = { folder:item.library, kind:"internal", components:0, inUse:0, uses:0 };
      libraries.push(group);
    }
    group.components++;
    if (item.uses) group.inUse++;
    group.uses += item.uses;
  }
  if (native.length) components.sort(byUses);
  // Preserve declaration order within each format, including in static builds.
  if (storybook) for (const component of components) {
    component.stories?.sort((a, b) => Number(a.format === "csf") - Number(b.format === "csf"));
  }

  const plainHtml = {};
  for (const [tag, files] of Object.entries(plain)) {
    const outside = Object.entries(files).filter(([file]) => libraryOf(file) === undefined);
    if (!outside.length) continue;
    const main = libraries.filter((library) => !library.mostlyUsedBy).map(({ folder }) => folder);
    // A feature-specific action such as BackToResults isn't a general Button.
    const candidates = components.filter((component) => component.element === tag && component.uses && component.library !== null
      && (byFolder.get(component.library)?.system || component.name.toLowerCase() === tag));
    const match = candidates.find((component) => main.includes(component.library)) || candidates[0];
    plainHtml[tag] = { uses: outside.reduce((sum, [, count]) => sum + count, 0), ...(match ? { component: match.name } : {}), files: sorted(Object.fromEntries(outside)) };
  }

  return {
    format: FORMAT,
    libraries,
    components,
    icons: Object.entries(iconFolders).map(([folder, counts]) => ({ folder, ...counts })).sort((a, b) => b.uses - a.uses || (a.folder < b.folder ? -1 : 1)),
    plainHtml,
    packages: Object.entries(packages).map(([name, counts]) => ({
      name,
      uses: Object.values(counts).reduce((sum, count) => sum + count, 0),
      // An icon package can list hundreds of names, which says nothing about the design system.
      ...(ICON_PACKAGE.test(name) ? { icons: Object.keys(counts).length } : { components: sorted(counts) }),
    })).sort((a, b) => b.uses - a.uses || (a.name < b.name ? -1 : 1)),
    tokens: readTokens(stylesheets),
    checked: { files: sources.length - unreadable.length, stylesheets: stylesheets.length, untraced, unreadable: unreadable.sort(), ...(storyIssues.length ? { storyIssues } : {}) },
  };
}
