// Reads one source file into plain facts: what it imports, exports, defines, and renders.
// Code is only parsed, never run. Linking files together happens in scan.js.

const COMPONENT_NAME = /^[A-Z](?=.*[a-z]|$)/;
const WRAPPERS = new Set(["forwardRef", "memo", "observer", "withRouter"]);

export const isComponentName = (name) => COMPONENT_NAME.test(name || "");

const nameOf = (node) => node?.name ?? node?.value;
const isFunction = (node) => /^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression|ObjectMethod|ClassMethod|ClassPrivateMethod)$/.test(node?.type);
const calleeName = (node) => (node?.type === "MemberExpression" ? nameOf(node.property) : nameOf(node));
export const typeArguments = (node) => (node?.typeParameters ?? node?.typeArguments)?.params || [];

/** Strips `x as T`, `x satisfies T`, `x!`, and parentheses. */
export function bare(node) {
  while (/^(?:TSAsExpression|TSSatisfiesExpression|TSNonNullExpression|ParenthesizedExpression|TSTypeAssertion)$/.test(node?.type)) node = node.expression;
  return node;
}

export function children(node) {
  const found = [];
  for (const key in node) {
    if (key === "loc" || key === "extra" || key.endsWith("Comments")) continue;
    const value = node[key];
    if (Array.isArray(value)) found.push(...value.filter((item) => item && typeof item.type === "string"));
    else if (value && typeof value.type === "string") found.push(value);
  }
  return found;
}

/** A string, number, or boolean written directly in the code, or undefined. */
export function literal(node) {
  node = bare(node);
  if (node?.type === "UnaryExpression" && node.operator === "-" && node.argument.type === "NumericLiteral") return -node.argument.value;
  if (/^(?:StringLiteral|NumericLiteral|BooleanLiteral)$/.test(node?.type)) return node.value;
  if (node?.type === "TemplateLiteral" && !node.expressions.length) return node.quasis[0].value.cooked;
  return undefined;
}

export function property(object, name) {
  return bare(object)?.properties?.find((item) => nameOf(item.key) === name)?.value;
}

/** Every name a pattern binds: `a`, `{ a, b: c }`, `[d]`, `e = 1`, `...f`. */
function boundNames(pattern, into) {
  if (!pattern) return into;
  if (pattern.type === "Identifier") into.add(pattern.name);
  else if (pattern.type === "ObjectPattern") pattern.properties.forEach((item) => boundNames(item.type === "RestElement" ? item.argument : item.value, into));
  else if (pattern.type === "ArrayPattern") pattern.elements.forEach((item) => boundNames(item, into));
  else if (pattern.type === "AssignmentPattern") boundNames(pattern.left, into);
  else if (pattern.type === "RestElement") boundNames(pattern.argument, into);
  return into;
}

/** Names bound inside a function, not counting functions nested in it. */
function functionScope(fn) {
  const names = new Set();
  fn.params.forEach((param) => boundNames(param, names));
  const visit = (node) => {
    if (node.type === "VariableDeclarator") boundNames(node.id, names);
    if (node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") names.add(node.id?.name);
    if (!isFunction(node)) children(node).forEach(visit);
  };
  children(fn.body).forEach(visit);
  if (fn.body.type !== "BlockStatement") visit(fn.body);
  return names;
}

function tagParts(node) {
  if (node.type === "JSXMemberExpression") return [...tagParts(node.object), node.property.name];
  return [node.type === "JSXNamespacedName" ? `${node.namespace.name}:${node.name.name}` : node.name];
}

function readAttributes(element) {
  const props = {};
  let spread = false;
  for (const attribute of element.attributes) {
    if (attribute.type === "JSXSpreadAttribute") { spread = true; continue; }
    const value = attribute.value === null ? true : literal(attribute.value.type === "JSXExpressionContainer" ? attribute.value.expression : attribute.value);
    // `undefined` here means the value is worked out while the page runs.
    props[attribute.name.type === "JSXNamespacedName" ? `${attribute.name.namespace.name}:${attribute.name.name.name}` : attribute.name.name] = value;
  }
  return { props, spread };
}

/** `lazy(() => import("./x"))`, with an optional `.then((m) => ({ default: m.Name }))`. */
function lazyTarget(call) {
  if (!["lazy", "dynamic", "loadable"].includes(calleeName(call.callee))) return null;
  let source = null;
  let name = "default";
  const visit = (node) => {
    if (node.type === "ImportExpression") source = literal(node.source);
    if (node.type === "CallExpression" && node.callee.type === "Import") source = literal(node.arguments[0]);
    if (node.type === "ObjectProperty" && nameOf(node.key) === "default" && node.value.type === "MemberExpression") name = nameOf(node.value.property);
    children(node).forEach(visit);
  };
  call.arguments.forEach(visit);
  return source ? { source, name } : null;
}

function memberMap(object) {
  const members = {};
  for (const item of object?.properties || []) {
    if (item.type === "ObjectProperty" && item.value.type === "Identifier") members[nameOf(item.key)] = item.value.name;
  }
  return members;
}

/** Works out what a top-level value is: a component function, a wrapper around one, an alias, or plain data. */
function describeValue(node, details = {}) {
  node = bare(node);
  if (!node) return details;
  if (isFunction(node) || node.type === "ClassExpression" || node.type === "ClassDeclaration") return { ...details, fn: node };
  if (node.type === "Identifier") return { ...details, alias: [node.name] };
  if (node.type === "MemberExpression" && !node.computed) {
    const parts = [];
    let current = node;
    while (current.type === "MemberExpression") { parts.unshift(nameOf(current.property)); current = bare(current.object); }
    return current.type === "Identifier" ? { ...details, alias: [current.name, ...parts] } : details;
  }
  if (node.type === "ObjectExpression") return { ...details, object: node, members: memberMap(node) };
  if (node.type === "ArrayExpression") return { ...details, array: node };
  if (node.type === "TaggedTemplateExpression") {
    const tag = node.tag.type === "MemberExpression" ? node.tag : node.tag.callee;
    const element = nameOf(tag?.object) === "styled" ? nameOf(tag.property) : literal(node.tag.arguments?.[0]);
    return /^styled\b/.test(nameOf(tag?.object) || calleeName(node.tag.callee) || "") ? { ...details, made: true, element } : details;
  }
  if (node.type !== "CallExpression") return details;
  const lazy = lazyTarget(node);
  if (lazy) return { ...details, lazy };
  const callee = calleeName(node.callee);
  if (callee === "createContext") return { ...details, context: true };
  if (callee === "cva" || callee === "tv") return { ...details, variants: callee === "cva" ? node.arguments[1] : node.arguments[0] };
  if (callee === "assign" && node.arguments.length > 1) {
    return { ...describeValue(node.arguments[0], details), members: memberMap(bare(node.arguments[1])) };
  }
  if (WRAPPERS.has(callee)) {
    // forwardRef<Element, Props>: the props come second.
    const types = typeArguments(node);
    return describeValue(node.arguments[0], { ...details, made: true, propsType: details.propsType ?? (callee === "forwardRef" ? types[1] : types[0]) });
  }
  const inner = node.arguments.filter((argument) => argument.type === "Identifier" && isComponentName(argument.name));
  return inner.length === 1 ? describeValue(inner[0], { ...details, made: true }) : details;
}

function parseWith(parser, text, plugins) {
  return parser.parse(text, { sourceType: "module", errorRecovery: true, allowReturnOutsideFunction: true, plugins: [...plugins, "decorators-legacy"] }).program;
}

function parseText(parser, text, file) {
  if (/\.[cm]?ts$/.test(file)) return parseWith(parser, text, ["typescript"]);
  if (file.endsWith(".tsx")) return parseWith(parser, text, ["typescript", "jsx"]);
  try {
    return parseWith(parser, text, ["jsx"]);
  } catch {
    return parseWith(parser, text, ["jsx", "flow"]);
  }
}

/** @param parser the `@babel/parser` module. Throws when the file can't be parsed. */
export function readModule(parser, text, file, story = false) {
  const program = parseText(parser, text, file);
  const module = { file, imports: {}, exports: {}, stars: [], values: {}, types: {}, uses: [] };
  if (story) module.storyStatements = program.body.filter(node => node.type === "ExpressionStatement").map(node => node.expression);

  const define = (name, node, id) => {
    const annotation = id?.typeAnnotation?.typeAnnotation;
    const fcProps = annotation && /(?:^|\.)(?:FC|FunctionComponent|VFC)$/.test(typeName(annotation)) ? typeArguments(annotation)[0] : undefined;
    module.values[name] = { name, line: node.loc.start.line, ...describeValue(node, fcProps ? { propsType: fcProps } : {}) };
    const call = story && bare(node);
    if (call?.type === "CallExpression") {
      const method = call.callee.property?.name;
      if (method === "bind") module.values[name].boundTemplate = true;
      if (method === "story" || method === "meta") {
        module.values[name].factory = method;
        const input = bare(call.arguments[0]);
        if (input?.type === "ObjectExpression") module.values[name].object = input;
      }
    }
  };
  const declare = (node) => {
    if (!node) return [];
    if (node.type === "VariableDeclaration") {
      return node.declarations.flatMap((item) => {
        if (item.id.type !== "Identifier") return [...boundNames(item.id, new Set())];
        define(item.id.name, item.init || item, item.id);
        module.values[item.id.name].line = item.loc.start.line;
        return [item.id.name];
      });
    }
    if (node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") {
      if (node.id) define(node.id.name, node);
      return node.id ? [node.id.name] : [];
    }
    if (/^TS(?:TypeAlias|Interface)Declaration$/.test(node.type)) {
      module.types[node.id.name] = node;
      return [node.id.name];
    }
    return node.id?.name ? [node.id.name] : [];
  };

  for (const node of program.body) {
    if (node.type === "ImportDeclaration") {
      for (const item of node.specifiers) {
        const name = item.type === "ImportNamespaceSpecifier" ? "*" : item.type === "ImportDefaultSpecifier" ? "default" : nameOf(item.imported);
        module.imports[item.local.name] = { source: node.source.value, name };
      }
    } else if (node.type === "ExportAllDeclaration") {
      if (node.exported) module.exports[nameOf(node.exported)] = { source: node.source.value, name: "*" };
      else module.stars.push(node.source.value);
    } else if (node.type === "ExportNamedDeclaration") {
      for (const name of declare(node.declaration)) module.exports[name] = { local: name };
      for (const item of node.specifiers) {
        const exported = nameOf(item.exported);
        if (item.type === "ExportNamespaceSpecifier") module.exports[exported] = { source: node.source.value, name: "*" };
        else module.exports[exported] = node.source ? { source: node.source.value, name: nameOf(item.local) } : { local: nameOf(item.local) };
      }
    } else if (node.type === "ExportDefaultDeclaration") {
      const value = bare(node.declaration);
      const described = value.id?.name ? null : describeValue(value);
      if (value.id?.name && value.type !== "ClassExpression") declare(value);
      // `export default memo(Button)` is still Button.
      const local = value.id?.name || (described.alias?.length === 1 ? described.alias[0] : null);
      if (local) module.exports.default = { local };
      else {
        const name = story ? "#default" : fileName(file);
        if (story) define(name, value);
        else module.values[name] ??= { name, line: node.loc.start.line, ...described };
        module.exports.default = { local: name };
      }
    } else declare(node);
    const declared = node.declaration ?? node;
    const comments = declared.leadingComments ?? node.leadingComments;
    if (comments && /^(?:Variable|Function|Class)Declaration$/.test(declared.type)) {
      const name = declared.id?.name ?? declared.declarations?.[0]?.id?.name ?? module.exports.default?.local;
      if (name && Object.hasOwn(module.values, name)) module.values[name].leadingComments = comments;
    }
  }

  const walk = (node, scopes) => {
    if (isFunction(node)) scopes = [...scopes, functionScope(node)];
    let element = null;
    let given = null;
    if (node.type === "JSXOpeningElement") {
      element = tagParts(node.name);
      given = readAttributes(node);
    } else if (node.type === "CallExpression" && calleeName(node.callee) === "createElement" && node.arguments[0]?.type === "Identifier") {
      element = [node.arguments[0].name];
      given = { props: {}, spread: node.arguments.length > 1 };
    }
    if (element) {
      const plain = element.length === 1 && /^[a-z]/.test(element[0]) && node.type === "JSXOpeningElement";
      // A name bound inside the function (`const Icon = item.icon`) can't be traced to one component.
      module.uses.push({ parts: element, line:node.loc.start.line, plain, inner: !plain && scopes.some((names) => names.has(element[0])), ...given });
    }
    children(node).forEach((child) => walk(child, scopes));
  };
  program.body.forEach((node) => walk(node, []));
  return module;
}

export function fileName(file) {
  const parts = file.split("/");
  const base = parts.pop().replace(/\.[^.]+$/, "");
  const name = base === "index" && parts.length ? parts.pop() : base;
  return name.replace(/(?:^|[-_.\s]+)(\w)/g, (_, letter) => letter.toUpperCase());
}

export function typeName(node) {
  const name = node?.typeName ?? node?.exprName ?? node?.expression ?? node;
  if (name?.type === "TSQualifiedName") return `${typeName(name.left)}.${name.right.name}`;
  if (name?.type === "MemberExpression") return `${typeName(name.object)}.${nameOf(name.property)}`;
  return name?.type === "Identifier" ? name.name : "";
}

const hasJsx = (node) => node.type === "JSXElement" || node.type === "JSXFragment" || children(node).some(hasJsx);

/** True when a value looks like a component even though nothing renders it. */
export function looksLikeComponent(value) {
  if (!isComponentName(value.name)) return false;
  return Boolean(value.made || value.lazy || (value.fn && hasJsx(value.fn)));
}

/** The tag a component renders at its root, as written: ["button"], ["DialogPrimitive", "Content"], or null. */
export function rootTag(value) {
  if (value.element) return [value.element];
  if (!value.fn) return null;
  const method = /^Class/.test(value.fn.type) ? value.fn.body.body.find((item) => nameOf(item.key) === "render") : value.fn;
  if (!method) return null;
  const results = [];
  const locals = {};
  const visit = (node) => {
    if (node.type === "ReturnStatement" && node.argument && hasJsx(node.argument)) results.push(node.argument);
    if (node.type === "VariableDeclarator" && node.id.type === "Identifier" && node.init) locals[node.id.name] = node.init;
    if (!isFunction(node)) children(node).forEach(visit);
  };
  if (method.body.type === "BlockStatement") children(method.body).forEach(visit);
  else results.push(method.body);
  const first = (node) => (node.type === "JSXElement" ? node : node.type === "JSXFragment" ? null : children(node).map(first).find(Boolean) || null);
  const element = results.length ? first(results.at(-1)) : null;
  if (!element) return null;
  const parts = tagParts(element.openingElement.name);
  // `const Comp = asChild ? Slot : "button"`
  if (parts.length === 1 && locals[parts[0]]) {
    const tag = [locals[parts[0]].consequent, locals[parts[0]].alternate, locals[parts[0]]].map(literal).find((item) => typeof item === "string");
    return tag ? [tag] : null;
  }
  return parts;
}

/** Values a component falls back to: `({ size = "medium" })` or `const { size = "medium" } = props`. */
export function defaultProps(value) {
  const defaults = {};
  const fn = value.fn;
  if (!fn?.params) return defaults;
  const patterns = [fn.params[0]?.type === "AssignmentPattern" ? fn.params[0].left : fn.params[0]];
  if (patterns[0]?.type === "Identifier" && fn.body.type === "BlockStatement") {
    for (const statement of fn.body.body) {
      for (const item of statement.declarations || []) if (item.init?.name === patterns[0].name) patterns.push(item.id);
    }
  }
  for (const pattern of patterns) {
    for (const item of pattern?.properties || []) {
      if (item.value?.type === "AssignmentPattern") {
        const fallback = literal(item.value.right);
        if (fallback !== undefined) defaults[nameOf(item.key)] = fallback;
      }
    }
  }
  return defaults;
}

/** Names used anywhere inside a component, to find the cva() call it relies on. */
export function namesInside(node, into = new Set()) {
  if (node?.type === "Identifier") into.add(node.name);
  if (node) children(node).forEach((child) => namesInside(child, into));
  return into;
}

/** Reads JSON that may hold comments and trailing commas, such as tsconfig.json. Returns null when it can't. */
export function readLooseJson(parser, text) {
  const toValue = (node) => {
    if (node.type === "ObjectExpression") return Object.fromEntries(node.properties.filter((item) => item.type === "ObjectProperty").map((item) => [nameOf(item.key), toValue(item.value)]));
    if (node.type === "ArrayExpression") return node.elements.map((item) => (item ? toValue(item) : null));
    return literal(node) ?? null;
  };
  try {
    return toValue(parser.parseExpression(text.replace(/^\uFEFF/, "")));
  } catch {
    return null;
  }
}
