// The component scan reads syntax only. Project compilers and runtimes are
// resolved later, when someone actually starts a preview or a build.
import { parseDocument } from "htmlparser2";
import { bare, children, fileName, literal, property, typeArguments, typeName } from "./parse.js";
import { createResolver, folderOf } from "./resolve.js";

const details = new WeakMap();
const key = (node) => node?.name ?? node?.value;
const members = (node) => node?.properties || node?.members || node?.body?.body || [];
const declaration = (node) => node.declaration || node;
const safe = (name) =>
  typeof name === "string" &&
  /^[A-Za-z_][\w-]*$/.test(name) &&
  !/^(?:on[A-Z]|__proto__|constructor$|prototype$|innerHTML$|outerHTML$|srcdoc$|v-|bind-|ref$|key$)/i.test(name);
const camel = (name) => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
const typeOf = (value) => (Array.isArray(value) ? "array" : typeof value);

function constant(value, depth = 0) {
  if (depth > 6) return;
  const node = bare(value);
  if (node?.type === "ArrayExpression") {
    const items = node.elements.map((item) => constant(item, depth + 1));
    if (!items.includes(undefined)) return items;
  }
  if (node?.type === "ObjectExpression") {
    const result = {};
    for (const item of node.properties) {
      const name = key(item.key),
        part = constant(item.value, depth + 1);
      if (!safe(name) || item.computed || part === undefined) return;
      result[name] = part;
    }
    return result;
  }
  return literal(node);
}

function input(entry, name, annotation, initial, required, info = {}) {
  if (!safe(name)) return;
  const choices = annotation?.types?.map((type) => literal(type.literal));
  const values = choices?.every((value) => ["string", "number"].includes(typeof value)) ? choices : undefined;
  const primitive = annotation?.type?.match(/^TS(String|Boolean|Number|Object)Keyword$/)?.[1];
  const type = (
    info.type ||
    primitive ||
    (annotation?.type === "TSArrayType" ? "array" : typeName(annotation)) ||
    (initial !== undefined ? typeOf(initial) : values ? typeof values[0] : "string")
  ).toLowerCase();
  const kind = { boolean: "flag", number: "number", object: "object", array: "array" }[type] || "text";
  entry.inputs.set(name, {
    name,
    kind,
    type: values ? values.map((v) => JSON.stringify(v)).join(" | ") : type,
    default: initial,
    required,
    values,
    flag: kind === "flag",
    attribute: info.attribute,
  });
}

function script(parser, source, file) {
  return parser.parse(source, {
    sourceType: "module",
    plugins: ["decorators-legacy", "typescript", ...(/\.ts$/.test(file) ? [] : ["jsx"])],
  }).program.body;
}

function singleFile(parser, entry, scripts) {
  for (const source of scripts) {
    const body = script(parser, source, entry.file + ".ts");
    const nodes = body.map(declaration);
    const shape = (node) => {
      const ref = node?.type === "TSTypeReference" && nodes.find((item) => item.id?.name === typeName(node));
      return members(ref ? ref.typeAnnotation || ref : node);
    };
    const defaults = new Map();
    const typed = (node) => {
      for (const item of shape(node)) {
        const name = key(item.key);
        input(entry, name, item.typeAnnotation?.typeAnnotation, defaults.get(name), !item.optional);
      }
    };
    const vue = (call) => {
      const definition = call?.type === "CallExpression" ? call.arguments[0] : call;
      for (const item of definition?.elements || []) input(entry, literal(item));
      for (const prop of members(definition)) {
        const config = prop.value;
        input(
          entry,
          key(prop.key),
          property(config, "type") || config,
          constant(property(config, "default")),
          literal(property(config, "required")) === true,
        );
      }
    };
    for (const statement of body) {
      const node = declaration(statement);
      if (statement.type === "ImportDeclaration") {
        for (const item of statement.specifiers)
          entry.imports.set(item.local.name, { path: statement.source.value, key: key(item.imported) || "default" });
      }
      if (entry.framework === "vue" && statement.type === "ExportDefaultDeclaration") {
        const config = node.arguments?.[0] ?? node;
        vue(property(config, "props"));
        for (const item of members(property(config, "components"))) {
          const named = entry.imports.get(item.value?.name);
          if (named) entry.imports.set(key(item.key), named);
        }
      }
      for (const item of node.declarations || []) {
        if (entry.framework === "svelte" && statement.type === "ExportNamedDeclaration" && node.kind === "let") {
          input(entry, item.id.name, item.id.typeAnnotation?.typeAnnotation, constant(item.init), !item.init);
        }
        if (item.id.type === "ObjectPattern" && ["$props", "defineProps"].includes(typeName(item.init?.callee))) {
          for (const part of item.id.properties) {
            const name = key(part.key);
            const initial = constant(part.value?.right);
            if (initial !== undefined) defaults.set(name, initial);
            input(entry, name, null, initial, !part.value?.right);
          }
          typed(item.id.typeAnnotation?.typeAnnotation);
        }
      }
      if (entry.framework === "vue") {
        function visit(part) {
          if (part.type === "CallExpression") {
            const name = typeName(part.callee);
            if (name === "withDefaults")
              for (const prop of members(part.arguments[1])) defaults.set(key(prop.key), constant(prop.value));
            if (name === "defineProps") {
              vue(part);
              typed(typeArguments(part)[0]);
            }
          }
          for (const child of children(part)) visit(child);
        }
        visit(node);
      }
    }
  }
}

const decorator = (node, name) =>
  node.decorators?.find((item) => typeName(item.expression.callee).split(".").pop() === name)?.expression;
function angularInputs(entry, node, config) {
  for (const field of property(config, "inputs")?.elements || []) {
    const value = literal(field);
    if (typeof value === "string") input(entry, value.split(":").at(-1).trim());
  }
  for (const field of node.body.body) {
    const name = key(field.key),
      call = field.value;
    const argument = decorator(field, "Input");
    const signal = /^input(?:\.required)?$/.test(typeName(call?.callee));
    if (!argument && !signal && !entry.inputs.has(name)) continue;
    const required = signal && typeName(call.callee) === "input.required";
    const options = signal ? call.arguments[required ? 0 : 1] : argument?.arguments[0];
    const alias = literal(property(options, "alias")) || literal(options) || name;
    input(
      entry,
      alias,
      signal ? typeArguments(call)[0] : field.typeAnnotation?.typeAnnotation,
      required ? undefined : constant(signal ? call.arguments[0] : call),
      required || literal(property(options, "required")) === true,
    );
  }
}

function elementInputs(entry, node) {
  for (const field of node?.body.body || []) {
    const name = key(field.key);
    const value = field.value || field.body?.body.find((item) => item.type === "ReturnStatement")?.argument;
    if (field.static && name === "observedAttributes") {
      for (const attr of value?.elements || []) {
        const name = literal(attr);
        const type = /^(?:disabled|checked|selected|hidden|open|required|readonly|multiple|autofocus)$/.test(name)
          ? "boolean"
          : "string";
        input(entry, name, null, undefined, false, { attribute: true, type });
      }
    } else if (field.static && name === "properties") {
      for (const item of members(value)) input(entry, key(item.key), property(item.value, "type") || item.value);
    } else if (decorator(field, "property") || field.kind === "set") {
      input(
        entry,
        name,
        property(decorator(field, "property")?.arguments[0], "type") || field.typeAnnotation?.typeAnnotation,
        constant(field.value),
      );
    }
  }
}

function readTags(parser, file, text, offset = 0) {
  const doc = parseDocument(text, {
    lowerCaseTags: false,
    lowerCaseAttributeNames: false,
    recognizeSelfClosing: true,
    withStartIndices: true,
    withEndIndices: true,
  });
  const scripts = [],
    tags = [];
  let cursor = 0,
    line = offset + 1;
  function visit(node) {
    if (node.name === "script") {
      scripts.push(node.children[0]?.data || "");
      return;
    }
    if (node.name === "style") return;
    if (node.name && node.attribs) {
      const start = node.startIndex;
      line += text.slice(cursor, start).split("\n").length - 1;
      cursor = start;
      const args = {};
      for (const [attr, textValue] of Object.entries(node.attribs)) {
        // In <Item count={2}/> an HTML parser treats the slash as part of
        // the unquoted value. Svelte treats it as the closing delimiter.
        const raw = textValue.replace(/\}\/$/, "}");
        const name = attr.replace(/^(?:v-bind:|:|\[|\.)/, "").replace(/\]$/, "");
        if (!safe(name) || /^(?:class|style|slot|id|data-|aria-)/.test(name)) continue;
        let value = raw || true;
        if (name !== attr || raw.startsWith("{")) {
          if (raw.includes("{{")) continue;
          try {
            value = constant(parser.parseExpression(raw.replace(/^\{(.*)\}$/s, "$1")));
          } catch {
            continue;
          }
        }
        if (value !== undefined) args[name] = value;
      }
      const content = node.children
        .filter((child) => child.type === "text")
        .map((child) => child.data)
        .join("")
        .trim();
      if (content && !/[{}]/.test(content)) args.children = content;
      tags.push({
        tag: node.name,
        file,
        line,
        args,
        source: node.endIndex - start < 2000 ? text.slice(start, node.endIndex + 1) : undefined,
      });
    }
    for (const child of node.children || []) visit(child);
  }
  visit(doc);
  return { scripts, tags };
}

const tagKey = (name) => name.replace(/-/g, "").toLowerCase();
function preset(entry, site) {
  const args = {};
  for (const [raw, value] of Object.entries(site.args)) {
    const name = entry.framework === "vue" ? camel(raw) : raw;
    const field = entry.inputs.get(name);
    if (!field) {
      if (name !== "children" && entry.framework === "angular") continue;
      input(entry, name, null, undefined, undefined, {
        type: typeOf(value),
        attribute: entry.framework === "web-components",
      });
    }
    args[name] =
      field?.kind === "number" && Number.isFinite(Number(value))
        ? Number(value)
        : field?.kind === "flag" && value === "false"
          ? false
          : value;
  }
  return { ...site, args };
}

// Keep raw usage snippets and literal arguments out of the portable scan file.
export function describeFramework(component, all) {
  const { inputs, sites } = details.get(component);
  const { file, line, name, selector, framework, exportName, usedIn, uses, flags, options } = component;
  const controls = [...inputs.values()];
  const examples = sites.slice(0, 8).map(({ file, line, args }) => ({ file, line, args }));
  const filler = {};
  for (const item of controls) {
    if (item.default !== undefined) filler[item.name] = item.default;
    else if (item.required || item.name === "children")
      filler[item.name] =
        item.values?.[0] ??
        {
          number: 1,
          flag: false,
          object: {},
          array: [],
          text: item.name === "children" ? "Example text" : fileName(item.name),
        }[item.kind];
  }
  const start = { ...filler, ...examples[0]?.args };
  return {
    file,
    line,
    name,
    selector,
    framework,
    exportName,
    stories: component.stories,
    usedIn,
    uses,
    files: Object.keys(usedIn).length,
    flags,
    options,
    controls,
    examples,
    start,
    filler,
    styles: [],
    inside: [],
    unfilled: [],
    docs: {
      summary: { vue: "Vue", svelte: "Svelte", angular: "Angular", "web-components": "Web Component" }[framework],
      props: controls.map((item) => ({
        ...item,
        status:
          item.required == null ? "Inferred" : item.required && item.default === undefined ? "Required" : "Optional",
      })),
      usages: sites.slice(0, 8).map(({ file, line, source }, index) => ({ file, line, source, index })),
    },
    relations: {
      consumers: Object.entries(usedIn).map(([path, count]) => ({
        file: path,
        count,
        lines: sites.filter((site) => site.file === path).map((site) => site.line),
      })),
      children: all
        .filter((other) => other.usedIn[file])
        .map((other) => ({
          file: other.file,
          name: other.name,
          line: other.line,
          library: other.library,
          count: other.usedIn[file],
        })),
    },
  };
}

export function discoverFrameworks({
  parser,
  sources,
  configs,
  packages,
  modules,
  isExample,
  unreadable,
  summariseProps,
}) {
  const found = [],
    usage = [],
    singles = new Map();
  const resolve = createResolver({ files: sources.map((item) => item.file), configs, packages });
  const add = (file, name, framework, selector, line = 1, exportName = "default") => {
    const entry = {
      file,
      name,
      framework,
      selector,
      line,
      exportName,
      inputs: new Map(),
      imports: new Map(),
      sites: [],
    };
    found.push(entry);
    return entry;
  };
  const html = new Map();
  for (const { file, text } of sources) {
    if (isExample(file)) continue;
    if (file.endsWith(".html")) {
      html.set(file, text);
      continue;
    }
    if (/\.(vue|svelte)$/.test(file)) {
      const framework = file.split(".").pop();
      const { tags, scripts } = readTags(parser, file, text);
      const entry = add(file, fileName(file), framework, fileName(file));
      singles.set(file, entry);
      try {
        singleFile(parser, entry, scripts);
      } catch {
        unreadable.push(file);
      }
      if (tags.some((item) => item.tag === "slot") && !entry.inputs.has("children")) input(entry, "children");
      usage.push(...tags);
      continue;
    }
    if (!/customElements\s*\.|@(?:\w+\.)?(?:Component|customElement)\s*\(|\bhtml\s*\x60|\.innerHTML\s*=/.test(text))
      continue;
    let body;
    try {
      body = script(parser, text, file);
    } catch {
      continue;
    } // Already reported by readModule.
    const classes = body.map(declaration).filter((item) => /ClassDeclaration/.test(item.type));
    const register = (tag, node, line) => {
      if (typeof tag !== "string" || !/^[a-z][\w.-]*-[\w.-]*$/.test(tag)) return;
      const entry = add(file, node?.id?.name || fileName(tag), "web-components", tag, line, node?.id?.name);
      elementInputs(entry, node);
    };
    for (const node of classes) {
      const component = decorator(node, "Component")?.arguments[0];
      const custom = decorator(node, "customElement");
      if (custom) register(literal(custom.arguments[0]), node, node.loc.start.line);
      if (!component) continue;
      const selector = literal(property(component, "selector"));
      if (typeof selector !== "string" || !/^[A-Za-z][\w-]*$/.test(selector)) continue;
      const inline = property(component, "template");
      const markup = literal(inline);
      if (typeof markup === "string") usage.push(...readTags(parser, file, markup, inline.loc.start.line - 1).tags);
      const name = node.id?.name;
      const exported = Object.entries(modules.get(file)?.exports || {}).find(([, item]) => item.local === name);
      if (!exported) continue;
      const entry = add(file, name, "angular", selector, node.loc.start.line, exported[0]);
      angularInputs(entry, node, component);
      if (markup?.includes("<ng-content")) input(entry, "children");
    }
    function walk(node) {
      if (node.type === "CallExpression" && /(^|\.)customElements\.define$/.test(typeName(node.callee))) {
        const [tag, type] = node.arguments;
        register(
          literal(tag),
          type?.type === "ClassExpression" ? type : classes.find((item) => item.id?.name === type?.name),
          node.loc.start.line,
        );
      }
      const template =
        node.type === "TaggedTemplateExpression" && typeName(node.tag) === "html"
          ? node.quasi
          : node.type === "AssignmentExpression" && node.left.property?.name === "innerHTML"
            ? node.right
            : null;
      if (template) {
        const markup = literal(template) ?? template.quasis?.map((q) => q.value.cooked).join("{dynamic}");
        if (markup) usage.push(...readTags(parser, file, markup, template.loc.start.line - 1).tags);
      }
      for (const child of children(node)) walk(child);
    }
    for (const node of body) walk(node);
  }
  const elements = new Map();
  for (const entry of found)
    if (["angular", "web-components"].includes(entry.framework)) {
      elements.set(entry.selector, elements.has(entry.selector) ? null : entry);
    }
  if (elements.size) {
    for (const [file, text] of html) usage.push(...readTags(parser, file, text).tags);
    for (const [file, module] of modules)
      if (!isExample(file)) {
        for (const use of module.uses)
          if (use.plain && elements.has(use.parts[0])) {
            usage.push({ file, tag: use.parts[0], line: use.line, args: use.props });
          }
      }
  }
  function imported(file, ref, seen = new Set()) {
    const path = resolve(file, ref.path);
    if (!path || seen.has(path)) return;
    if (singles.has(path)) return ref.key === "default" ? singles.get(path) : undefined;
    const match = found.find((item) => item.file === path && item.exportName === ref.key);
    if (match) return match;
    seen.add(path);
    const module = modules.get(path);
    const out = module?.exports[ref.key];
    const target = out?.local ? module.imports[out.local] : out;
    if (target?.source) return imported(path, { path: target.source, key: target.name }, seen);
  }
  for (const site of usage) {
    const owner = singles.get(site.file);
    const binding = owner && [...owner.imports].find(([key]) => tagKey(key) === tagKey(site.tag));
    let entry = binding ? imported(site.file, binding[1]) : elements.get(site.tag);
    if (!entry && owner?.framework === "vue" && !binding) {
      const candidates = [...singles.values()].filter(
        (item) => item.framework === "vue" && tagKey(item.name) === tagKey(site.tag),
      );
      if (candidates.length === 1) entry = candidates[0];
    }
    if (!entry || entry === owner || (entry.framework === "angular" && /(?:^|\/)index\.html$/.test(site.file)))
      continue;
    entry.sites.push(preset(entry, site));
  }
  const entries = new Map();
  const components = found.map((entry) => {
    const { file, line, framework, selector, exportName, inputs, sites } = entry;
    const usedIn = {};
    sites.sort((a, b) => Object.keys(b.args).length - Object.keys(a.args).length);
    for (const site of sites) usedIn[site.file] = (usedIn[site.file] || 0) + 1;
    const declared = Object.fromEntries([...inputs].filter(([, value]) => value.flag || value.values));
    const props = summariseProps(
      declared,
      sites.map(({ args }) => ({ props: args })),
    );
    const folder = folderOf(file);
    const library = folder.match(/^(.*?(?:^|\/)(?:components?|ui|design-system|elements|lib|shared))(?=\/|$)/i)?.[1];
    const component = {
      name: entry.name,
      file,
      line,
      framework,
      selector,
      exportName,
      library: library ?? null,
      uses: sites.length,
      usedIn,
      ...props,
    };
    details.set(component, entry);
    entries.set(entry, component);
    return component;
  });

  function resolveStory(module, name, tag) {
    if (typeof tag === "string") {
      const element = elements.get(tag);
      return element?.framework === "web-components" ? entries.get(element) : undefined;
    }
    const [binding, part, extra] = name?.split(".") || [];
    const ref = module.imports[binding];
    if (!ref || extra || (ref.name === "*") !== !!part) return;
    return entries.get(imported(module.file, { path: ref.source, key: part || ref.name }));
  }
  return { components, resolveStory };
}
