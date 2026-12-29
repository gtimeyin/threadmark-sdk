// Works out what to put in each component so it can be shown without anyone writing an example.
// First choice: values from places the project already uses it. Fallback: a sample that fits its types.
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import * as parser from "@babel/parser";

import { bare, children, defaultProps, literal, readLooseJson, readModule, typeArguments, typeName } from "../parse.js";
import { createLinker, EXAMPLE_FILE } from "../scan.js";
import { displayPath, walkFiles } from "../../files.js";
import { createResolver, folderOf, joinPath } from "../resolve.js";
import { colorName, iconName, iconSample, inferredProps } from "./infer.js";

const FN = { $fn: true };
const nameOf = (node) => node?.name ?? node?.value;
const words = (name) => { const text = name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase(); return text ? text[0].toUpperCase() + text.slice(1) : "Text"; };

function description(node) {
  const note = node?.leadingComments?.at(-1);
  if (note?.type !== "CommentBlock" || !note.value.startsWith("*")) return undefined;
  return note.value.replace(/^\s*\*\s?/gm, "").split(/^\s*@/m)[0].trim() || undefined;
}

// Document declarations separately from preview values. An inferred sample
// isn't a default and seeing a prop in one call doesn't make it required.
function propTable(definition, props, component, controls, propNames, sites, recordings) {
  const defaults = defaultProps(definition || {});
  const names = new Set([...Object.keys(props), ...Object.keys(defaults), ...Object.keys(component.options),
    ...Object.keys(component.flags), ...propNames, ...sites.flatMap(site => [...Object.keys(site.args), ...Object.keys(site.standIns)])]);
  const kinds = { flag: "boolean", text: "string", color: "string", icon: "React component", array: "array" };
  return [...names].filter(name => name !== "key" && name !== "ref").map(name => {
    const prop = Object.hasOwn(props, name) ? props[name] : undefined;
    const option = component.options[name], flag = component.flags[name];
    const kind = controls.find(item => item.name === name)?.kind;
    const source = prop?.type?.start != null && prop.module.source.slice(prop.type.start, prop.type.end);
    const choices = option?.choices ?? Object.keys(option?.values ?? {});
    const type = source || (choices.length && choices.map(value => JSON.stringify(value)).join(" | ")) ||
      (name === "children" ? "ReactNode" : flag ? "boolean" : recordings.includes(name) ? "array" : kinds[kind] || kind || "unknown");
    return { name, type, description: prop?.description, default: defaults[name] ?? option?.default ?? flag?.default,
      status: !prop || prop.implicit ? "Inferred" : prop.required ? "Required" : "Optional" };
  });
}

/** A value written out in full in the code. Returns undefined when any part is worked out at run time. */
function constant(node) {
  node = bare(node);
  if (!node) return undefined;
  if (node.type === "NullLiteral") return null;
  if (node.type === "UnaryExpression" && node.operator === "-") { const value = constant(node.argument); return typeof value === "number" ? -value : undefined; }
  if (node.type === "ArrayExpression") {
    const items = node.elements.map(constant);
    return items.includes(undefined) ? undefined : items;
  }
  if (node.type === "ObjectExpression") {
    const out = {};
    for (const item of node.properties) {
      const value = item.type === "ObjectProperty" && !item.computed ? constant(item.value) : undefined;
      if (value === undefined) return undefined;
      out[nameOf(item.key)] = value;
    }
    return out;
  }
  return literal(node);
}

/** The tag as written: `Table.Row` is ["Table", "Row"]. */
const tagParts = (node) => (node.type === "JSXMemberExpression" ? [...tagParts(node.object), node.property.name] : [node.name]);
const hasJsx = (node) => node.type === "JSXElement" || node.type === "JSXFragment" || children(node).some(hasJsx);
const ICONS = /icon|lucide|phosphor|feather|solar/i;
const VOID = /^(?:img|input|br|hr|video|iframe|script|style|canvas)$/;

/** Turns JSX in the project into data the preview can rebuild, with stand-ins where the real value only exists at run time. */
function createReader({ link, resolve, nameOfTag, interactive, localImage, localComponents }) {
  /** What an expression would show, as near as the code says. */
  function content(node, module, budget) {
    node = bare(node);
    if (!node || budget.left <= 0) return undefined;
    const stated = constant(node);
    if (stated !== undefined && typeof stated !== "object") return typeof stated === "boolean" ? undefined : stated;
    if (node.type === "JSXElement") return element(node, module, budget);
    if (node.type === "JSXFragment") return inner(node, module, budget);
    if (node.type === "ConditionalExpression") return [node.consequent, node.alternate].sort((a, b) => Number(hasJsx(b)) - Number(hasJsx(a))).map((item) => content(item, module, budget)).find((item) => item !== undefined);
    if (node.type === "LogicalExpression") return node.operator === "&&" ? content(node.right, module, budget) : content(node.left, module, budget) ?? content(node.right, module, budget);
    if (node.type === "CallExpression" || node.type === "OptionalCallExpression") {
      const callback = node.arguments[0];
      if (node.callee.property?.name === "map" && /Function/.test(callback?.type)) {
        const body = callback.body.type === "BlockStatement" ? callback.body.body.find((item) => item.type === "ReturnStatement")?.argument : callback.body;
        const first = body && hasJsx(body) ? content(body, module, budget) : undefined;
        return first === undefined ? undefined : { $list: [first, first] };
      }
      return callback && /^(?:Member|OptionalMember|Identifier)/.test(callback.type) ? content(callback, module, budget) : undefined;
    }
    if (node.type === "TemplateLiteral") return node.quasis.map((part, index) => part.value.cooked + (node.expressions[index] ? content(node.expressions[index], module, budget) ?? "" : "")).join("");
    if (/MemberExpression$/.test(node.type) && node.property.type === "Identifier" && !node.computed) return standIn(node.property.name);
    if (node.type === "Identifier") return standIn(node.name);
    return undefined;
  }
  const standIn = (name) => (/^(?:undefined|props|null)$/.test(name) ? undefined : /count|total|score|length|index|percent|value$/i.test(name) ? 3 : name === "children" ? "Example text" : words(name));

  function inner(node, module, budget) {
    const list = [];
    for (const child of node.children) {
      const value = child.type === "JSXText" ? child.value.replace(/\s*\n\s*/g, "\n").replace(/^\n|\n$/g, "").replace(/\n/g, " ") : child.type === "JSXExpressionContainer" ? content(child.expression, module, budget) : content(child, module, budget);
      if (value !== undefined && value !== "") list.push(value);
    }
    if (!list.length) return undefined;
    if (list.every((item) => typeof item !== "object")) return list.join("").replace(/\s+/g, " ").trim() || undefined;
    return list.length === 1 ? list[0] : { $list: list };
  }

  function element(node, module, budget) {
    if (budget.hole === node) return { $target: true };
    budget.left -= 1;
    const { name: tag } = node.openingElement;
    if (tag.type === "JSXNamespacedName") return undefined;
    const parts = tagParts(tag);
    const { args, standIns, missing } = props(node.openingElement, module, budget);
    const kids = inner(node, module, budget);
    if (parts.length === 1 && /^[a-z]/.test(parts[0])) {
      if (parts[0] === "svg") return { $icon: true };
      if (VOID.test(parts[0])) return undefined;
      const style = {};
      for (const item of node.openingElement.attributes) if (item.name?.name === "className" && typeof literal(item.value?.expression ?? item.value) === "string") style.className = literal(item.value?.expression ?? item.value);
      // Retain accessibility attributes from the actual nested element.
      // Do not forward handlers, navigation targets or arbitrary HTML.
      for (const key of ["role", "title", "aria-label", "aria-hidden", "aria-live", "aria-pressed", "aria-expanded", "aria-selected", "aria-checked"]) {
        const value = args[key] ?? (key === "aria-label" || key === "title" ? standIns[key] : undefined);
        if (typeof value === "string" || typeof value === "boolean") style[key] = value;
      }
      return { $html: parts[0], args: { ...style, ...(kids === undefined ? {} : { children: kids }) } };
    }
    const known = nameOfTag(module, parts);
    // An empty nested component with only runtime props would render its
    // own inferred example, even when the host never supplied those values.
    if (known && missing && !Object.keys(args).length && kids === undefined) budget.unresolvedChild = true;
    if (known) return { $component: known.name, ...(known.part ? { part: known.part.split(".") } : {}), args: { ...args, ...(kids === undefined ? {} : { children: kids }) }, standIns };
    // Menus and dialogs often come from a package in parts (DropdownMenu.Root, .Trigger, .Content) that only work together.
    const outside = packagePart(module, parts);
    if (outside) return { $package: outside, args: { ...args, ...(kids === undefined ? {} : { children: kids }) } };
    // Keep self-contained leaf components even if they belong to another
    // library. Dropping the only child of a wrapper leaves an empty canvas.
    const imported = module.imports[parts[0]];
    if (imported) {
      const file = resolve(module.file, imported.source);
      if (/Image$/.test(parts.at(-1))) {
        const from = localImage(module.file, imported.source, file);
        if (from) return { $package: { from, path: [imported.name] }, args };
      }
      if (node.openingElement.selfClosing && !missing && node.openingElement.attributes.length > 0 &&
          node.openingElement.attributes.length === Object.keys(args).length &&
          Object.values(args).every(value => ["string", "boolean", "number"].includes(typeof value))) {
        const target = link.tag(module, parts);
        if (target?.value && !target.part && localComponents.has(target.module.file + "#" + target.value.name)) {
          const key = Object.keys(target.module.exports).find(key => target.module.exports[key].local === target.value.name);
          if (key) return { $package: { from: "/" + target.module.file, path: [key] }, args };
        }
      }
      // Straight to the icon's own file: a shared index can pull in thousands of others with it.
      const own = ICONS.test(parts.at(-1)) && link.tag(module, parts);
      const key = own?.value && !own.part && Object.entries(own.module.exports).find(([, entry]) => entry.local === own.value.name)?.[0];
      if (key) return { $icon: { from: `/${own.module.file}`, path: [key] } };
      if (ICONS.test(file || imported.source) || ICONS.test(parts.at(-1))) return { $icon: { from: file ? `/${file}` : imported.source, path: imported.name === "*" ? parts.slice(1) : [imported.name, ...parts.slice(1)] } };
    }
    return kids ?? (ICONS.test(parts.at(-1)) ? { $icon: true } : undefined);
  }

  function packagePart(module, parts) {
    const found = parts.length > 1 && !ICONS.test(parts.join(".")) && link.tag(module, parts);
    return found?.package && /(?:^|\.)(?:Root|Portal|Overlay|Trigger|Content|Close|Title|Description|Item|List|Group|Anchor)$/.test(found.name) ? { from: found.package, path: found.name.split(".") } : null;
  }

  /** The package's own wrapper around a use, opened, with a gap where the component goes. */
  function wrapper(node, entry) {
    let outer = null;
    for (let up = entry.parents.get(node); up; up = entry.parents.get(up)) {
      if (up.type !== "JSXElement") { if (/^JSX|Expression$/.test(up.type) && !/Function/.test(up.type)) continue; break; }
      if (entry.names.has(up)) break;
      const part = up.openingElement.name.type === "JSXMemberExpression" && packagePart(entry.module, tagParts(up.openingElement.name));
      if (part) outer = up;
      if (part && part.path.at(-1) === "Root") {
        const tree = element(outer, entry.module, { left: 60, hole: node });
        if (!JSON.stringify(tree).includes("$target")) return null;
        tree.args.open = true;
        return tree;
      }
    }
    return null;
  }

  /** The props written out on one element, stand-ins for the ones that aren't, and how many could not be read. */
  function props(opening, module, budget = { left: 60 }) {
    const args = {};
    const standIns = {};
    let missing = 0;
    for (const item of opening.attributes) {
      if (item.type !== "JSXAttribute" || typeof item.name.name !== "string") { missing += 1; continue; }
      const name = item.name.name;
      if (/^(?:className|style|ref|key|id|on[A-Z].*)$/.test(name)) continue;
      const node = item.value?.type === "JSXExpressionContainer" ? item.value.expression : item.value;
      const local = node?.type === "Identifier" && module.values[node.name];
      const value = item.value === null ? true : constant(local?.array ?? local?.object ?? node);
      if (value !== undefined) { args[name] = value; continue; }
      const shown = bare(node).type === "ArrowFunctionExpression" ? undefined : content(node, module, budget);
      if (shown !== undefined && typeof shown === "object") args[name] = shown;
      else { missing += 1; standIns[name] = shown; }
    }
    return { args, standIns, missing };
  }

  return {
    props,
    wrapper,
    // A decorative child can borrow its accessible name from visible text
    // next to it. Keep that text in the real button or link, without loading
    // additional components from the surrounding application.
    surroundings(name, node, target, module) {
      if (!interactive.has(name)) return;
      const tree = inner(node, module, { left: 40, hole: target });
      const plain = value => {
        if (value?.$target || typeof value === "string" || typeof value === "number") return [value];
        if (value?.$list) return value.$list.flatMap(plain);
        if (value?.$html && !value.args["aria-hidden"]) return plain(value.args.children);
        return [];
      };
      const parts = plain(tree);
      const index = parts.findIndex(part => part?.$target);
      if (index === -1 || parts.some((part, i) => i !== index && part?.$target)) return;
      const before = parts.slice(0, index).join(" ").trim(), after = parts.slice(index + 1).join(" ").trim();
      if (before || after) return [before && before + " ", parts[index], after && " " + after];
    },
    // A ref passed straight from the host to an overlay often points at
    // siblings it measures. Retain the actual host and its JSX around the target.
    host(node, entry, inferred) {
      const parent = entry.parents.get(node);
      if (parent?.type !== "JSXElement" || !/^[a-z]/.test(parent.openingElement.name.name)) return;
      const ref = parent.openingElement.attributes.find((attr) => attr.name?.name === "ref")?.value?.expression;
      if (ref?.type !== "Identifier") return;
      const prop = node.openingElement.attributes.find((attr) => attr.value?.expression?.name === ref.name)?.name?.name;
      if (!inferred[prop]?.value?.current?.$element) return;
      const tree = element(parent, entry.module, { left: 60, hole: node });
      if (tree?.$html && JSON.stringify(tree).includes('"$target"')) return { tree, prop };
    },
    site(node, module) {
      const budget = { left: 60 };
      const { args, standIns, missing } = props(node.openingElement, module, budget);
      const kids = inner(node, module, budget);
      const { complete } = plainText(node);
      if (kids !== undefined) args.children = kids;
      // A single child can legitimately be the whole example (e.g. an
      // alert). Prefer resolved siblings when several views share a slot.
      const mixed = kids?.$list && budget.unresolvedChild;
      // A static preview cannot finish an async request. Keep loading states
      // available, but prefer a populated use over a lone progress indicator.
      const pending = /(?:Spinner|Loader|Skeleton|LoadingIndicator)$/.test(kids?.$component ?? kids?.$package?.path?.at(-1));
      return { args, standIns, missing: missing + (complete ? 0 : 1) + (mixed || pending ? 1 : 0) };
    },
  };
}

function plainText(element) {
  return { complete: element.children.every((child) => child.type === "JSXText" || (child.type === "JSXExpressionContainer" && (child.expression.type === "JSXEmptyExpression" || typeof literal(child.expression) === "string"))) };
}

/**
 * The library components a use sits inside, nearest first: [{ name, slot }].
 * Follows JSX held in a variable or small helper (`nav = <Menu />` … `<Header nav={nav} />`), within one file.
 */
function parentsOf(start, entry, reader, seen = new Set()) {
  for (let node = entry.parents.get(start), below = start, under = null; node; under = below, below = node, node = entry.parents.get(node)) {
    if (node.type === "JSXElement") {
      const name = entry.names.get(node);
      if (!name) continue;
      const attribute = below.type === "JSXOpeningElement" ? under : null;
      if (attribute && attribute.type !== "JSXAttribute") return [];
      const { args, standIns } = reader.props(node.openingElement, entry.module);
      const surroundings = attribute ? undefined : reader.surroundings(name, node, start, entry.module);
      return [{ name, slot: attribute ? attribute.name.name : "children", args, standIns, surroundings }, ...parentsOf(node, entry, reader, seen)];
    }
    const held = node.type === "VariableDeclarator" ? node.id : node.type === "AssignmentExpression" ? node.left : node.type === "FunctionDeclaration" ? node.id : null;
    if (held?.type !== "Identifier") continue;
    if (/^[A-Z]/.test(held.name) || seen.has(held.name)) return [];
    seen.add(held.name);
    for (const other of entry.identifiers.get(held.name) || []) {
      const up = entry.parents.get(other);
      if (other === held || (other.start >= node.start && other.end <= node.end)) continue;
      if ((/MemberExpression$/.test(up.type) && up.property === other && !up.computed) || (up.type === "ObjectProperty" && up.key === other) || (up.type === "AssignmentExpression" && up.left === other) || up.type === "VariableDeclarator") continue;
      const found = parentsOf(other, entry, reader, seen);
      if (found.length) return found;
    }
    return [];
  }
  return [];
}

// A docs site can be the only consumer of a library in its repository.
// Read literal theme CSS from its configuration without running site plugins.
async function docsStyles(root, files, stylesheets) {
  const themes = [];
  const installed = createRequire(join(root, "package.json"));
  for (const file of files.filter(path => /(?:^|\/)docusaurus\.config\.[cm]?[jt]s$/.test(path))) {
    const folder = folderOf(file);
    const styles = [];
    function visit(node) {
      if (node.type === "ObjectProperty" && nameOf(node.key) === "customCss") {
        const value = bare(node.value);
        for (const item of value.type === "ArrayExpression" ? value.elements : [value]) {
          const text = literal(item);
          if (typeof text !== "string" || !text.endsWith(".css")) continue;
          const path = joinPath(folder, text);
          if (stylesheets.has(path)) styles.push("/" + path);
          else if (text.startsWith("./node_modules/")) {
            const dep = text.slice("./node_modules/".length);
            if (!/^[\w@.-]+(?:\/[\w.-]+)+$/.test(dep) || dep.split("/").includes("..")) continue;
            try { installed.resolve(dep); styles.push(dep); } catch { /* optional dependency */ }
          }
        }
      }
      for (const child of children(node)) visit(child);
    }
    try {
      const text = await readFile(join(root, file), "utf8");
      visit(parser.parse(text, { sourceType: "unambiguous", plugins: ["typescript", "jsx"] }).program);
      themes.push({ folder, styles });
    } catch { /* a site build is optional */ }
  }
  themes.sort((a, b) => b.folder.length - a.folder.length);
  return file => themes.find(({ folder }) => !folder || file?.startsWith(folder + "/"))?.styles || [];
}

export async function describeComponents({ root, scan, names }) {
  const paths = [];
  await walkFiles(root, (path) => paths.push(displayPath(root, path)));
  const files = paths.filter((file) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) && !/\.d\.[cm]?ts$/.test(file));
  // Files are read when something points at them, so a large project stays quick.
  const read = new Map();
  const modules = {
    get(file) {
      if (!read.has(file)) {
        let module;
        try {
          const source = readFileSync(join(root, file), "utf8");
          module = readModule(parser, source, file);
          module.source = source;
        } catch { /* the scan already lists files it can't read */ }
        read.set(file, module);
      }
      return read.get(file);
    },
  };
  const configs = [];
  const packages = [];
  // Keep the same workspace aliases for discovery and JSX extraction.
  for (const file of paths.filter(file => /(?:^|\/)(?:package|[jt]sconfig[\w.-]*)\.json$/.test(file))) {
    const text = await readFile(join(root, file), "utf8").catch(() => null);
    if (text) (file.endsWith("package.json") ? packages : configs).push({ file, data: readLooseJson(parser, text) });
  }
  const resolve = createResolver({ files, configs, packages });
  const link = createLinker(modules, resolve);

  // How to reach each component from its file: by its own export, or as part of another, such as Table.Row.
  const pathTo = ({ file, name, localName = name }) => {
    const module = modules.get(file);
    const own = Object.entries(module.exports).filter(([, entry]) => entry.local === localName).map(([key]) => key);
    if (own.includes(name)) return [name];
    if (own.length) return [own.find((key) => key !== "default") || "default"];
    for (const [key, { local }] of Object.entries(module.exports)) {
      const part = Object.entries(module.values[local]?.members || {}).find(([, inside]) => inside === localName)?.[0];
      if (part) return [key, part];
    }
    return null;
  };
  const chosen = scan.components.filter(names).map((component) => {
    const path = pathTo(component);
    return { component, path, label: path && path[0] !== "default" ? path.join(".") : component.name };
  });
  // Skip a file that only exists to be wrapped by the component people really use: Chip/Chip.tsx behind Chip/index.tsx.
  const shown = chosen.filter(({ component, label }) => component.stories || !(Object.keys(component.usedIn).every((file) => folderOf(file) === folderOf(component.file)) && chosen.some((other) => other.component !== component && other.label === label && folderOf(other.component.file) === folderOf(component.file) && other.component.uses >= component.uses && /(?:^|\/)index\.[jt]sx?$/.test(other.component.file))));
  const nameById = new Map();
  for (const item of shown) {
    const twin = shown.some((other) => other !== item && other.label === item.label);
    item.name = twin ? `${item.label} (${item.component.file.split("/").slice(-2).join("/")})` : item.label;
    nameById.set(`${item.component.file}#${item.component.localName ?? item.component.name}`, item.name);
  }
  const nameOfTag = (module, parts) => {
    const found = link.tag(module, parts);
    const name = found?.value && nameById.get(`${found.module.file}#${found.value.name}`);
    return name ? { name, part: found.part } : undefined;
  };
  const interactive = new Set(shown.filter(item => /^(a|button)$/.test(item.component.element)).map(item => item.name));
  // Doc examples sometimes import a local SVG via a site-specific src alias.
  // Only follow actual image modules, never run the entire consumer page.
  function localImage(from, source, file) {
    if (!file && source.startsWith("components/")) {
      for (let folder = folderOf(from); folder; folder = folderOf(folder)) {
        file = resolve(joinPath(folder, "src/index.js"), "./" + source);
        if (file) break;
      }
    }
    if (!file || EXAMPLE_FILE.test(file) || scan.checked.storyFiles?.includes(file)) return;
    if (/<svg\b/.test(modules.get(file)?.source)) return "/" + file;
  }
  const localComponents = new Set(scan.components.filter(item => !item.framework && item.uses)
    .map(item => item.file + "#" + (item.localName ?? item.name)));
  const reader = createReader({ link, resolve, nameOfTag, interactive, localImage, localComponents });

  // One pass over every file that uses one of them.
  const uses = new Map(shown.map(({ name }) => [name, []]));
  const stylesheets = new Set(paths.filter((file) => /\.css$/.test(file)));
  const themeFor = await docsStyles(root, files, stylesheets);
  const localRules = new Map();
  for (const file of new Set(shown.flatMap(({ component }) => Object.keys(component.usedIn)))) {
    const module = modules.get(file);
    if (!module) continue;
    const plugins = /\.tsx$/.test(file) ? ["typescript", "jsx"] : /\.[cm]?ts$/.test(file) ? ["typescript"] : ["jsx"];
    const entry = { file, module, parents: new Map(), identifiers: new Map(), names: new Map() };
    const elements = [];
    const visit = (node) => {
      if (node.type === "Identifier") entry.identifiers.set(node.name, [...(entry.identifiers.get(node.name) || []), node]);
      if (node.type === "JSXElement" && node.openingElement.name.type !== "JSXNamespacedName") {
        const name = nameOfTag(module, tagParts(node.openingElement.name));
        // Table.Cell belongs to Table, but it isn't a use of Table.
        if (name && !name.part) { entry.names.set(node, name.name); elements.push([name.name, node]); }
      }
      for (const child of children(node)) { entry.parents.set(child, node); visit(child); }
    };
    const program = parser.parse(module.source, { sourceType: "module", errorRecovery: true, plugins: [...plugins, "decorators-legacy"] }).program;
    // Feature styles may be imported by the component's consumer. Reuse
    // local side-effect CSS without loading the consumer or its services.
    entry.styles = program.body.filter((item) => item.type === "ImportDeclaration" && !item.specifiers.length && item.source.value.startsWith("."))
      .map((item) => joinPath(folderOf(file), item.source.value)).filter((path) => stylesheets.has(path));
    for (const path of entry.styles) {
      if (localRules.has(path)) continue;
      const css = await readFile(join(root, path), "utf8").catch(() => "");
      // Require both classes of a descendant rule. A generic leaf such as
      // ".item" must not bring in styles from unrelated layouts.
      // A shared form or layout class can be one of several selectors.
      // Avoid splitting commas inside functional pseudo-classes or attributes.
      const rules = [];
      for (const [, selectors] of css.matchAll(/^[ \t]*(\.[^{}()\[\]]+)\{/gm)) {
        for (const selector of selectors.split(",")) {
          const match = /^(?:\.([\w-]+)\s+)?\.([\w-]+)$/.exec(selector.trim());
          if (match) rules.push({ parent: match[1], name: match[2] });
        }
      }
      localRules.set(path, rules);
    }
    visit(program);
    for (const [name, node] of elements) uses.get(name).push({ entry, node });
  }

  // Detect providers used by this export's module or a local child.
  // Never import the application's router, reducers or store at runtime.
  const frameworkProviders = entry => {
    const seen = new Set(), providers = new Map();
    function visit(file, depth) {
      if (!file || depth > 3 || seen.has(file) || seen.size >= 60) return;
      seen.add(file);
      for (const { source, name } of Object.values(modules.get(file)?.imports || {})) {
        if (/^react-router(-dom)?$/.test(source) && /^(?:Link|NavLink|use[A-Z].*|Route|Routes|Navigate|Redirect)$/.test(name)) providers.set("router", source);
        if (source === "react-redux" && /^(?:connect|use[A-Z].*)$/.test(name)) providers.set("store", source);
        if (source.startsWith(".")) visit(resolve(file, source), depth + 1);
      }
    }
    visit(entry.file, 0);
    return Object.fromEntries(providers);
  };

  const typeNamed = (module, name) => link.type(module, name);

  /** { [prop]: { required, type, module } } for the props a component declares itself. */
  const propsOf = async (node, module, depth = 0) => {
    if (!node || depth > 8) return {};
    const all = async (list) => Object.assign({}, ...await Promise.all(list.map((item) => propsOf(item, module, depth + 1))));
    if (node.type === "TSParenthesizedType" || node.type === "TSTypeAliasDeclaration") return propsOf(node.typeAnnotation, module, depth + 1);
    if (node.type === "TSIntersectionType" || node.type === "TSUnionType") return all(node.types);
    if (node.type === "TSInterfaceDeclaration") return { ...await all(node.extends || []), ...await propsOf({ type: "TSTypeLiteral", members: node.body.body }, module, depth + 1) };
    if (node.type === "TSTypeLiteral") {
      return Object.fromEntries(node.members.filter((item) => /^TS(?:Property|Method)Signature$/.test(item.type)).map((item) => [nameOf(item.key), {
        required: !item.optional, description: description(item),
        type: item.type === "TSMethodSignature" ? { type: "TSFunctionType" } : item.typeAnnotation?.typeAnnotation, module,
      }]));
    }
    if (node.type === "TSIndexedAccessType") return propsOf(node.objectType, module, depth + 1);
    const name = typeName(node).split(".").at(-1);
    const [first, second] = typeArguments(node);
    if (name === "Omit" || name === "Pick") {
      const listed = new Set((second?.type === "TSUnionType" ? second.types : [second]).map((item) => literal(item?.literal)));
      return Object.fromEntries(Object.entries(await propsOf(first, module, depth + 1)).filter(([key]) => listed.has(key) === (name === "Pick")));
    }
    if (name === "Partial" || name === "Required") {
      const inner = await propsOf(first, module, depth + 1);
      return Object.fromEntries(Object.entries(inner).map(([key, prop]) => [key, { ...prop, required: name === "Required" }]));
    }
    if (/^(?:Readonly|PropsWithChildren|PropsWithRef|PropsWithoutRef)$/.test(name)) return propsOf(first, module, depth + 1);
    if (/^(?:Parameters|ComponentProps\w*)$/.test(name) && first?.type === "TSTypeQuery") {
      const target = link.tag(module, typeName(first).split("."));
      return target?.value ? propsOfValue(target.value, target.module, depth + 1) : {};
    }
    const target = await typeNamed(module, name);
    return target ? propsOf(target.node, target.module, depth + 1) : {};
  };
  const propsOfValue = async (value, module, depth = 0) => {
    if (!value || depth > 8) return {};
    const param = value.fn?.params?.[0];
    const annotation = value.propsType ?? (param?.type === "AssignmentPattern" ? param.left : param)?.typeAnnotation?.typeAnnotation;
    const target = value.alias && link.tag(module, value.alias);
    return { ...(target?.value && target.value !== value ? await propsOfValue(target.value, target.module, depth + 1) : {}), ...await propsOf(annotation, module, depth) };
  };

  const kindOf = async (type, module, depth = 0) => {
    if (!type || depth > 6) return { kind: "unknown" };
    const simple = { TSStringKeyword: "text", TSNumberKeyword: "number", TSBooleanKeyword: "flag", TSFunctionType: "function" }[type.type];
    if (simple) return { kind: simple };
    if (type.type === "TSParenthesizedType") return kindOf(type.typeAnnotation, module, depth + 1);
    if (type.type === "TSLiteralType") return { kind: "options", values: [literal(type.literal)] };
    if (type.type === "TSArrayType") return { kind: "list", item: type.elementType, module };
    if (type.type === "TSTupleType") return { kind: "tuple", items: type.elementTypes, module };
    if (type.type === "TSTypeLiteral") return { kind: "object", node: type, module };
    if (type.type === "TSUnionType") {
      const parts = await Promise.all(type.types.filter((item) => !/^TS(?:Undefined|Null)Keyword$/.test(item.type)).map((item) => kindOf(item, module, depth + 1)));
      if (parts.every((part) => part.kind === "options")) return { kind: "options", values: parts.flatMap((part) => part.values) };
      return parts.find((part) => part.kind !== "unknown") || { kind: "unknown" };
    }
    if (type.type === "TSTypeReference") {
      const name = typeName(type).split(".").at(-1);
      if (/^(?:ReactNode|ReactElement|Element|ReactChild)$/.test(name)) return { kind: "node" };
      if (/^(?:\w+Handler|Dispatch)$/.test(name)) return { kind: "function" };
      if (name === "Array" || name === "ReadonlyArray") return { kind: "list", item: typeArguments(type)[0], module };
      const target = await typeNamed(module, name);
      if (!target) return { kind: "unknown", name };
      if (target.node.type === "TSInterfaceDeclaration") return { kind: "object", node: target.node, module: target.module };
      return kindOf(target.node.typeAnnotation, target.module, depth + 1);
    }
    return { kind: "unknown" };
  };

  const sample = async (name, type, module, index = 0, depth = 0) => {
    const found = await kindOf(type, module);
    if (found.kind === "node" && /icon/i.test(name)) return { $icon: true };
    if (name === "children") return "Example text";
    if (found.kind === "text" || found.kind === "node") return /^(?:id|value|key)$/.test(name) ? `item-${index + 1}` : /href|url|to$/i.test(name) ? "#" : /initials/i.test(name) ? "AB" : index ? `${words(name)} ${index + 1}` : words(name);
    if (found.kind === "number") return 3;
    if (found.kind === "flag") return name === "open"; // A closed menu or sheet shows nothing.
    if (found.kind === "function") return FN;
    if (found.kind === "options") return found.values[index % found.values.length];
    if (depth > 4) return undefined;
    if (found.kind === "tuple") return Promise.all(found.items.map((item) => sample("item", item.elementType ?? item, found.module, 0, depth + 1)));
    if (found.kind === "list") return Promise.all([0, 1, 2].map((place) => sample("item", found.item, found.module, place, depth + 1)));
    if (found.kind === "object") {
      const out = {};
      for (const [key, prop] of Object.entries(await propsOf(found.node, found.module))) if (prop.required) out[key] = await sample(key, prop.type, prop.module, index, depth + 1);
      return out;
    }
    return undefined;
  };

  const described = [];
  // Resolve JSX references through the same imports and re-exports as the
  // scanner. File and source line disambiguate names across libraries.
  const definitions = new Map(scan.components.filter(item => item.uses).map(item =>
    [item.file + "#" + (item.localName ?? item.name), item]));
  function relationships(component, fn, module, placed) {
    const uses = new Map();
    function walk(node) {
      if (node.type === "JSXOpeningElement" && node.name.type !== "JSXNamespacedName") {
        const parts = tagParts(node.name);
        if (/^[A-Z]/.test(parts[0])) {
          const target = link.tag(module, parts);
          const found = target?.value && definitions.get(target.module.file + "#" + target.value.name);
          if (found && found !== component) uses.set(found, (uses.get(found) || 0) + 1);
        }
      }
      for (const child of children(node)) walk(child);
    }
    if (fn?.body) walk(fn.body);
    return {
      consumers: Object.entries(component.usedIn).map(([file, count]) => ({
        file, count, lines: placed.filter(({ entry }) => entry.file === file).map(({ node }) => node.loc.start.line),
      })),
      children: [...uses].map(([{ file, line, library, name }, count]) => ({ file, line, library, name, count })),
    };
  }
  for (const { component, name: label, path } of shown) {
    const module = modules.get(component.file);
    const definition = module.values[component.localName ?? component.name];
    const props = await propsOfValue(definition, module);
    const placed = uses.get(label);
    const sites = placed.map(({ entry, node }) => ({ file: entry.file, line: node.loc.start.line, ...reader.site(node, entry.module) }));

    // What it lives in, wherever the code shows that.
    const chains = new Map();
    for (const { entry, node } of placed) {
      const chain = parentsOf(node, entry, reader).filter(({ name }) => name !== label);
      if (!chain.length) continue;
      const key = chain.map(({ name, slot }) => `${name}.${slot}`).join(">");
      chains.set(key, { chain: chains.get(key)?.chain || chain, uses: (chains.get(key)?.uses || 0) + 1 });
    }
    const inside = [...chains.values()].sort((a, b) => b.uses - a.uses);
    const wrap = placed.map(({ entry, node }) => reader.wrapper(node, entry)).find(Boolean);
    const holdsContent = sites.some(({ args }) => args.children !== undefined);

    // The most complete real uses first, one per distinct look.
    const seen = new Set();
    const examples = sites.filter(({ args }) => Object.keys(args).length)
      .sort((a, b) => Number(Boolean(a.args.disabled)) - Number(Boolean(b.args.disabled)) || (holdsContent ? Number(a.args.children === undefined) - Number(b.args.children === undefined) : 0) || a.missing - b.missing || Object.keys(b.args).length - Object.keys(a.args).length)
      .filter(({ args }) => { const key = JSON.stringify(args); return seen.has(key) ? false : seen.add(key); });

    const controls = [];
    const filler = {};
    const unfilled = [];
    // forwardRef and HTML-attribute props accept children without declaring them.
    if (!props.children && sites.some(({ args }) => args.children)) props.children = { implicit: true, required: true, type: { type: "TSStringKeyword" }, module };
    for (const [name, prop] of Object.entries(props)) {
      const { kind, values } = await kindOf(prop.type, prop.module);
      const isIcon = iconName(name) && (kind === "node" || kind === "unknown" || kind === "function");
      if (isIcon) controls.push({ name, kind: "icon", asComponent: kind !== "node", required: prop.required });
      else if (kind === "text" && colorName(name)) controls.push({ name, kind: "color", required: prop.required });
      else if (kind === "list" || kind === "tuple" || kind === "object") controls.push({ name, kind: kind === "object" ? "object" : "array", required: prop.required });
      else if (kind === "text" || kind === "number" || kind === "node") controls.push({ name, kind: kind === "node" ? "text" : kind, holdsContent: kind === "node", required: prop.required });
      else if (kind === "function") controls.push({ name, kind, required: prop.required });
      else if (kind === "flag" && !component.flags[name]) controls.push({ name, kind });
      if (isIcon) {
        if (prop.required) filler[name] = iconSample(kind !== "node");
      } else if (prop.required) {
        filler[name] = await sample(name, prop.type, prop.module);
        if (kind === "text" && colorName(name)) filler[name] = "#035d47";
        if (filler[name] === undefined) unfilled.push(name);
      } else if (kind === "function") filler[name] = FN;
      if (kind === "options" && !component.options[name] && !component.flags[name]) component.options[name] = { values: Object.fromEntries(values.map((item) => [item, 0])), choices: values, varies: 0 };
    }
    const { inferred, providers, classes, recordings, propNames, childFallback } = inferredProps(definition?.fn, props, sites, module, link);
    const example = examples[0] ?? sites[0];
    const usage = placed[sites.indexOf(example)];
    // Render controlled visibility at its open state when JSX supplies a
    // dynamic flag. Respect literal choices and the original component API.
    for (const key of ["show", "in"]) {
      if (sites.some(site => Object.hasOwn(site.standIns, key)) && !sites.some(site => Object.hasOwn(site.args, key))) {
        filler[key] = true;
      }
    }
    if (!holdsContent && !childFallback && propNames.includes("children") && !props.children && !inferred.children && component.element && !/^(?:img|input|br|hr|video|svg|path|iframe)$/.test(component.element)) {
      filler.children = "Example text";
    }
    if (sites.some(site => "target" in site.standIns && "show" in site.standIns && "placement" in site.args)) {
      filler.target = { $element: true };
    }
    const host = usage && reader.host(usage.node, usage.entry, inferred);
    const styles = [...themeFor(usage?.entry.file), ...new Set(placed.filter(({ entry }) => folderOf(entry.file) === folderOf(component.file) || entry === usage?.entry)
      .flatMap(({ entry }) => entry.styles.map((file) => "/" + file)))];
    // A sibling feature can own a shared class used by this component.
    for (const [path, rules] of localRules) {
      if (folderOf(path) === folderOf(component.file) && !styles.includes("/" + path) &&
          rules.some(({ parent, name }) => classes.has(name) && (!parent || classes.has(parent)))) styles.push("/" + path);
    }
    for (const [name, hint] of Object.entries(inferred)) {
      if (component.options[name] || component.flags[name]) continue;
      const value = sites.find((site) => Object.hasOwn(site.args, name))?.args[name] ?? hint.value;
      if (hint.fill && !Object.hasOwn(filler, name)) filler[name] = hint.value;
      if (hint.hasDefault) for (const site of sites) delete site.standIns[name];
      if (value?.$component || value?.$html || value?.$list || value?.$package || value?.$element || value?.$map || value?.$image) continue;
      const kind = value?.$fn ? "function" : value?.$icon ? "icon" : Array.isArray(value) ? "array" :
        typeof value === "boolean" ? "flag" : typeof value === "string" ? (colorName(name) ? "color" : "text") : typeof value;
      controls.push({ name, kind, asComponent: hint.component, inferred: true, ...(typeof hint.value === "object" ? {} : { default: hint.value }) });
    }
    for (const [name, flag] of Object.entries(component.flags)) if (flag.default === true) filler[name] = true;
    // Nobody says what a dialog's own library accepts, but the project passing `open` shows that it opens.
    if (props.open || sites.some(({ args, standIns }) => "open" in args || "open" in standIns)) filler.open = true;
    // A picker needs a value that is really one of its choices.
    for (const example of [{ args: {} }, ...examples]) {
      const list = example.args.items ?? example.args.options ?? filler.items ?? filler.options;
      const first = Array.isArray(list) ? list[0]?.value ?? (Array.isArray(list[0]) ? list[0][0] : undefined) : undefined;
      if ((props.value || inferred.value) && first !== undefined && example.args.value === undefined) example.args.value = first;
      if (example.args.value !== undefined && !examples.includes(example)) filler.value = example.args.value;
    }
    // Preserve a short JSX call even when all its values are dynamic and
    // therefore unavailable as control presets. Never pass it to the frame.
    const usages = (examples.length ? examples : sites).slice(0, 8).map((site, index) => {
      const { entry, node } = placed[sites.indexOf(site)];
      const source = node.end - node.start <= 2000 ? entry.module.source.slice(node.start, node.end) : undefined;
      return { file: site.file, line: site.line, source, index };
    });
    described.push({
      docs: { summary: description(definition), usages, props: propTable(definition, props, component, controls, propNames, sites, recordings) },
      relations: relationships(component, definition?.fn, module, placed),
      stories: component.stories, frameworks: frameworkProviders(component),
      name: label, path, file: component.file, line: component.line, uses: component.uses, files: Object.keys(component.usedIn).length, usedIn: component.usedIn, element: component.element,
      // Shown in its parent from the start only when every use we could follow ends up in the same one.
      inside: inside.slice(0, 3).map(({ chain }) => chain), traced: inside, wrap, host, styles,
      options: component.options, flags: component.flags, controls, filler, unfilled, providers, recordings, examples: examples.slice(0, 8),
    });
  }
  for (const component of described) {
    const chosen = Object.fromEntries(Object.entries(component.options).filter(([, option]) => option.default !== undefined).map(([name, option]) => [name, option.default]));
    component.chosen = chosen;
  }
  const byName = new Map(described.map((item) => [item.name, item]));
  // Fill in words for text the code works out at run time, but only where the component really takes text.
  const settle = (value) => {
    if (Array.isArray(value)) return value.map(settle);
    if (!value || typeof value !== "object") return value;
    if (value.$component && value.part) {
      const words = Object.entries(value.standIns || {}).filter(([key, item]) => item !== undefined && /^(?:label|title|text|name|description|value)$/.test(key));
      return { $component: value.$component, part: value.part, args: { ...Object.fromEntries(words), ...settle(value.args) } };
    }
    if (value.$component) return { $component: value.$component, args: withStandIns(value.$component, value.args, value.standIns) };
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, settle(item)]));
  };
  const withStandIns = (name, args, standIns = {}) => {
    const controls = byName.get(name).controls;
    const words = Object.entries(standIns).filter(([key, value]) => value !== undefined && controls.some((item) => item.name === key && (item.kind === "text" || item.kind === "number")))
      .map(([key, value]) => [key, controls.find((item) => item.name === key).kind === "number" ? 3 : value]);
    return { ...Object.fromEntries(words), ...settle(args) };
  };
  for (const component of described) {
    for (const example of component.examples) { example.args = withStandIns(component.name, example.args, example.standIns); delete example.standIns; }
    for (const step of component.traced.flatMap(({ chain }) => chain)) { step.args = withStandIns(step.name, step.args, step.standIns); delete step.standIns; }
    component.start = { ...component.filler, ...component.chosen, ...component.examples[0]?.args };
    component.wrap &&= settle(component.wrap);
    if (component.host) component.host.tree = settle(component.host.tree);
    delete component.chosen;
    // Every prop optional and nothing said: show its main words rather than an empty shape.
    const texts = component.controls.filter(({ kind, name, inferred }) => !inferred && kind === "text" && !/^(?:class(?:Name)?|id|style)$/.test(name));
    if (texts.length && !texts.some(({ name }) => component.start[name] !== undefined)) {
      const main = texts.filter(({ name }) => /^(?:children|label|title|heading|text|message|description|name|placeholder)$/.test(name));
      const first = texts.find(({ name, holdsContent }) => holdsContent && !/icon|image|avatar|logo|slot/i.test(name));
      for (const { name } of main.length ? main : first ? [first] : []) component.filler[name] = component.start[name] = name === "children" ? "Example text" : words(name);
    }
    if (component.filler.open) component.start.open = true;
    // Element-only children must survive Children.only and cloneElement.
    if (typeof component.start.children === "string" && /\bReactElement\b/.test(component.docs.props.find(prop => prop.name === "children")?.type)) {
      const child = { $html: "div", args: { children: component.start.children } };
      component.filler.children = component.start.children = child;
      if (component.examples[0]?.args.children) component.examples[0].args.children = child;
    }
  }
  // A parent counts only when the slot really takes content: not a click handler, a value or a list of data.
  const slotOf = ({ name, slot }) => described.find((item) => item.name === name)?.controls.find((control) => control.name === slot);
  const fits = (step) => step.slot === "children" || slotOf(step)?.holdsContent || (slotOf(step)?.kind === "function" && !/^on[A-Z]/.test(step.slot));
  for (const component of described) {
    const real = component.traced.filter(({ chain }) => chain.every(fits));
    const uses = real.reduce((sum, item) => sum + item.uses, 0);
    for (const step of real.flatMap(({ chain }) => chain)) step.takesFunction = slotOf(step)?.kind === "function";
    component.inside = real.slice(0, 3).map(({ chain }) => chain);
    // Shown in its parent from the start only when that is where most of its uses are, and always the same one.
    component.insideFirst = uses * 2 > component.uses && new Set(real.map(({ chain }) => chain.at(-1).name)).size === 1;
    // Positioned content relies on its owner's placement and visibility state.
    const anchored = component.inside.find(chain => chain[0].slot === "children" && byName.get(chain[0].name)?.start.target?.$element);
    if (anchored) {
      component.inside = [anchored, ...component.inside.filter(chain => chain !== anchored)];
      component.insideFirst = true;
    }
    delete component.traced;
  }
  // Table.Row and the like are made to sit in their owner, so they always start there.
  for (const component of described) {
    const [owner, part] = component.path || [];
    if (!part || !byName.has(owner)) continue;
    const found = component.inside.find((chain) => chain.some(({ name }) => name === owner)) || [{ name: owner, slot: "children", args: {} }];
    component.inside = [found, ...component.inside.filter((chain) => chain !== found)].slice(0, 3);
    component.insideFirst = true;
  }
  // The outermost parents are whole parts of a page, so they get a page's width.
  const parts = new Set(described.filter((item) => item.insideFirst).map((item) => item.inside[0].at(-1).name));
  for (const component of described) component.pagePart = parts.has(component.name) && (/^(?:header|footer|main)$/.test(component.element) || /Page|Layout|Shell|Footer|TopBar|Navbar|(?:Header|Sidebar)$/.test(component.name));
  return described;
}

/** Everything a component's preview has to load besides itself: { components, icons }. */
export function relatedTo(component, components) {
  const found = new Set();
  const icons = new Map();
  const look = (value) => {
    if (Array.isArray(value)) return value.forEach(look);
    if (!value || typeof value !== "object") return;
    if (value.$component) add(value.$component);
    if (value.$package) icons.set(JSON.stringify(value.$package), value.$package);
    if (value.$icon?.from) icons.set(JSON.stringify(value.$icon), value.$icon);
    Object.values(value).forEach(look);
  };
  const add = (name) => {
    const item = components.find((other) => other.name === name);
    if (!item || found.has(item)) return;
    found.add(item);
    look([item.filler, item.wrap]);
  };
  look([component.start, component.wrap, component.host, component.examples.map(({ args }) => args)]);
  for (const step of component.inside.flat()) {
    add(step.name);
    look([step.args, components.find(({ name }) => name === step.name).start]);
  }
  return { components: [...found], icons: [...icons.values()] };
}

/** The stylesheets the app loads first, so components look the way they do in the product. */
export async function appStyles(root) {
  const html = await readFile(join(root, "index.html"), "utf8").catch(() => "");
  let entry = /<script[^>]+type=["']module["'][^>]+src=["']\/?([^"']+)/.exec(html)?.[1];
  let text = entry && await readFile(join(root, entry), "utf8").catch(() => null);
  const head = (/<head[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] || "").replace(/<script[\s\S]*?<\/script>|<title>[\s\S]*?<\/title>/gi, "");
  // Next.js has no index.html: its styles come in through the root layout.
  for (const file of ["src/app/layout", "app/layout", "src/pages/_app", "pages/_app"].flatMap((base) => [".tsx", ".jsx", ".js"].map((end) => base + end))) {
    if (text) break;
    text = await readFile(join(root, file), "utf8").catch(() => null);
    if (text) entry = file;
  }
  if (!text) return { entry: null, head, styles: [], htmlClass: "" };
  const program = parser.parse(text, { sourceType: "module", errorRecovery: true, plugins: ["jsx", "typescript", "decorators-legacy"] }).program;
  const styles = program.body.filter((node) => node.type === "ImportDeclaration" && /\.(?:css|scss|less)$/.test(node.source.value))
    .map(({ source }) => (source.value.startsWith(".") ? `/${joinPath(folderOf(entry), source.value)}` : source.value));
  return { entry, head, styles, htmlClass: /<html[^>]*?className="([^"{}]*)"/s.exec(text)?.[1] || "" };
}
