// Read how a JavaScript component uses its props. Do not evaluate expressions or call project code.
import { bare, children, literal } from "../parse.js";

const nameOf = (node) => node?.name ?? node?.value;
const isMember = (node) => /MemberExpression$/.test(node?.type) && !node.computed;
const listMethods = new Set(["map", "filter", "forEach", "some", "every", "find", "findIndex", "reduce", "flatMap"]);
const dataKey = (name) => typeof name === "string" && !["__proto__", "constructor", "prototype"].includes(name);

const isCall = (node) => /^(Optional)?CallExpression$/.test(node?.type);
const resultOf = (fn) => fn?.body?.type === "BlockStatement"
  ? fn.body.body.find((item) => item.type === "ReturnStatement")?.argument : fn?.body;
const isElementMethod = /^(closest|querySelector|querySelectorAll|getBoundingClientRect)$/;

// Shapes are shared by reference across aliases, passed arguments and destructuring.
// Limit call depth, total work and output independently, including recursive JSX.
function shapeOf(fn, source, link) {
  const root = {};
  const contexts = new Map();
  const classes = new Set();
  const queue = [];
  let remaining = 20000;
  let reads = 50000;
  const field = (shape, key) => {
    if (!shape || !dataKey(key)) return;
    shape.fields ??= new Map();
    if (!shape.fields.has(key)) shape.fields.set(key, {});
    return shape.fields.get(key);
  };
  function bind(pattern, shape, scope) {
    if (!pattern) return;
    if (pattern.type === "AssignmentPattern") {
      if (shape) {
        shape.default ??= literal(pattern.right);
        if (pattern.right.type === "ArrayExpression") shape.item ??= {};
        if (pattern.right.type === "ObjectExpression" && !pattern.right.properties.length) shape.default ??= {};
      }
      return bind(pattern.left, shape, scope);
    }
    if (pattern.type === "Identifier") scope.set(pattern.name, shape);
    if (pattern.type === "ObjectPattern") for (const entry of pattern.properties) {
      if (entry.type === "ObjectProperty" && !entry.computed) bind(entry.value, field(shape, nameOf(entry.key)), scope);
    }
  }

  // Match useContext(X) and small hooks that return it. Only load public exports.
  function contextFor(call, module) {
    const name = call.callee.name ?? call.callee.property?.name;
    if (!/^use[A-Z]/.test(name)) return;
    if (name !== "useContext") {
      const hook = link.local(module, name);
      call = resultOf(hook?.value?.fn);
      if (!isCall(call) || (call.callee.name ?? call.callee.property?.name) !== "useContext") return;
      module = hook.module;
    }
    const id = call.arguments[0]?.name;
    const target = id && link.local(module, id);
    if (!target?.value?.context) return;
    const { module: owner, value } = target;
    if (!contexts.has(value)) {
      const exported = (local) => Object.keys(owner.exports).find((key) => owner.exports[key].local === local);
      const key = exported(value.name);
      const provider = !key && exported(value.name.replace(/Context$/, "") + "Provider");
      if (!key && !provider) return;
      const entry = { file: owner.file, key: key || provider, provider: Boolean(provider), shape: {} };
      // Mark the context before following the provider to break cycles.
      // Its own dependencies must wrap it, even if only the consumer was scanned.
      contexts.set(value, entry);
      if (provider && contexts.size <= 32) {
        const wrapper = owner.values[owner.exports[provider].local]?.fn;
        analyze(wrapper, owner, [{}], []);
        contexts.delete(value);
        contexts.set(value, entry);
      }
    }
    return contexts.get(value).shape;
  }

  function analyze(fn, module, args, ancestors) {
    if (!fn?.body || remaining <= 0 || ancestors.includes(fn)) return;
    if (fn.body.type === "ClassBody") {
      for (const method of fn.body.body) {
        if (method.type === "ClassMethod" && !method.static && method.kind !== "constructor") {
          analyze({ body: method.body, params: [], instance: true }, module, args, [...ancestors, fn]);
        }
      }
      return;
    }
    if (!fn.params) return;
    const depth = ancestors.length;
    const scope = new Map();
    const functions = new Map();
    const setters = new Map();
    const records = new Map();
    const follow = [];
    fn.params.forEach((param, index) => bind(param, args[index], scope));
    function read(node, locals) {
      node = bare(node);
      if (!node || --reads < 0) return;
      if (node.type === "Identifier" || node.type === "JSXIdentifier") return locals.get(node.name);
      if (fn.instance && node.object?.type === "ThisExpression" && node.property?.name === "props") return args[0];
      if (isMember(node)) return field(read(node.object, locals), nameOf(node.property));
      if (/MemberExpression$/.test(node.type) && node.computed) {
        const parent = read(node.object, locals);
        if (!parent) return;
        const key = literal(node.property);
        if (typeof key === "number") return parent.item ??= {};
        if (typeof key === "string") return field(parent, key);
        const index = read(node.property, locals);
        if (index) {
          // For records[link.from].name retain both the key's origin and
          // the record shape. Multiple keys can read the same dictionary.
          const keyName = node.property.name ?? node.property.property?.name;
          if (dataKey(keyName)) {
            parent.indices ??= new Map();
            parent.indices.set(index, keyName);
          }
          return parent.record ??= {};
        }
      }
      if (node.type === "LogicalExpression" && node.operator !== "&&") return read(node.left, locals);
      if (node.type === "ConditionalExpression") return read(node.consequent, locals) ?? read(node.alternate, locals);
      if (node.type === "AwaitExpression") {
        const value = read(node.argument, locals);
        if (value?.method) value.method.async = true;
        return value;
      }
      if (!isCall(node)) return;
      const callee = node.callee;
      const context = contextFor(node, module);
      if (context) return context;
      if (callee.name === "useMemo") return read(resultOf(node.arguments[0]), locals);
      let callback;
      if (isMember(callee)) {
        const parent = read(callee.object, locals);
        if (!parent) return;
        const method = callee.property.name;
        if (method === "toLocaleString") {
          parent.numeric = true;
          return { text: true };
        }
        if (["filter", "slice", "sort", "reverse", "toSorted"].includes(method)) return parent;
        if (method === "map") {
          const mapper = node.arguments[0];
          const result = resultOf(mapper);
          const name = mapper?.params?.[0]?.name;
          if (name && (result?.name === name || result?.type === "ObjectExpression" &&
            result.properties.some((p) => p.type === "SpreadElement" && p.argument.name === name))) return parent;
        }
        if (method === "flatMap") {
          const mapper = node.arguments[0];
          const result = resultOf(mapper);
          // A branch returning [item] preserves the input element shape.
          if ([result, result?.alternate, result?.consequent].some((branch) => branch?.type === "ArrayExpression" &&
            branch.elements[0]?.type === "Identifier" && branch.elements[0].name === mapper?.params?.[0]?.name)) return parent;
        }
        if (["find", "at"].includes(method)) return parent.item ??= {};
        if (listMethods.has(method) || ["then", "finally", "catch", "join", "includes"].includes(method)) return;
        callback = field(parent, method);
      } else callback = read(callee, locals);
      if (callback) {
        callback.callback = true;
        return callback.result ??= { method: callback };
      }
    }

    // Preserve the relationship between each awaited result and its consumer.
    // Optional requests should start in their explicit empty branch.
    function awaited(node, locals) {
      if (node?.type === "ConditionalExpression" && (node.alternate.type === "ArrayExpression" || node.alternate.name === "undefined")) {
        const flag = read(node.test, locals);
        if (flag) flag.optional = true;
        node = node.consequent;
      }
      if (isCall(node) && node.callee.property?.name === "catch") node = node.callee.object;
      const value = read(node, locals);
      if (value?.method) value.method.async = true;
      return value;
    }

    function declare({ id, init }, locals) {
      const call = init?.type === "AwaitExpression" ? init.argument : init;
      if (id.type === "ArrayPattern" && isCall(call)) {
        const [state, setter] = id.elements;
        if ((call.callee.name ?? call.callee.property?.name) === "useState" && state?.name && setter?.name) {
          setters.set(setter.name, { name: state.name, scope: locals });
          return;
        }
        if (call.callee.object?.name === "Promise" && call.callee.property?.name === "all" && call.arguments[0]?.type === "ArrayExpression") {
          call.arguments[0].elements.forEach((expr, i) => {
            const value = awaited(expr, locals);
            if (value) value.label = id.elements[i]?.name;
            bind(id.elements[i], value, locals);
          });
          return;
        }
      }
      bind(id, read(init, locals), locals);
    }

    // Follow async values into state, including an object of named results.
    // Other local state should not turn into generated props.
    function saveResult(setter, arg, locals) {
      if (!arg) return;
      if (arg.type === "ObjectExpression") {
        const fields = new Map();
        for (const prop of arg.properties) {
          if (prop.type !== "ObjectProperty" || prop.computed || !dataKey(nameOf(prop.key))) continue;
          const part = read(prop.value, locals);
          if (part?.method?.async) fields.set(nameOf(prop.key), part);
        }
        if (fields.size) setter.scope.set(setter.name, { fields });
      } else {
        const value = read(arg, locals);
        if (value?.method?.async) setter.scope.set(setter.name, value);
      }
    }

    function remember(param, list) {
      if (!param?.name || !list.method?.async) return;
      const key = param.name;
      if (!records.has(key)) records.set(key, list.item);
      else if (records.get(key) !== list.item) records.set(key, null);
    }

    function childProps(node, locals) {
      const fields = new Map();
      function pass(name, expression) {
        const shape = read(expression, locals);
        if (shape && dataKey(name)) fields.set(name, shape);
      }
      for (const attr of node.attributes) {
        if (attr.type === "JSXAttribute") pass(attr.name.name, attr.value?.expression);
        else if (attr.argument?.type === "ObjectExpression") {
          for (const prop of attr.argument.properties) if (!prop.computed) pass(nameOf(prop.key), prop.value);
        } else {
          for (const [key, shape] of read(attr.argument, locals)?.fields || []) fields.set(key, shape);
        }
      }
      return { fields };
    }

    function guard(test, locals) {
      if (test.type === "LogicalExpression" && test.operator === "||") {
        guard(test.left, locals);
        guard(test.right, locals);
      }
      if (test.type === "BinaryExpression" && ["!==", "!="].includes(test.operator)) {
        const value = read(test.left, locals);
        if (value) value.required = literal(test.right);
      }
    }

    function visit(node, locals) {
      if (!node || --remaining < 0 || node.type.startsWith("TS") && !node.expression) return;
      if (node.type === "FunctionDeclaration" && node.id) functions.set(node.id.name, node);
      if (node.type === "VariableDeclarator") declare(node, locals);
      // A missing optional warning is a valid normal state. Don't invent
      // error codes or missing-data flags merely because JSX checks them.
      if (node.type === "LogicalExpression" && node.operator === "&&" && isMember(node.left) &&
          (/(?:^error$|^failure$|Error$|Failure$)/.test(node.left.property.name) ||
           node.left.optional && /^(?:missing|no)[A-Z]/.test(node.left.property.name))) {
        const value = read(node.left, locals);
        if (value) value.optional = true;
      }
      if (node.type === "ConditionalExpression" && isMember(node.test) &&
          /^(error|failure)$/.test(node.test.property.name) &&
          node.consequent.openingElement?.attributes.some(attr => attr.name?.name === "role" && attr.value?.value === "alert")) {
        const warning = read(node.test, locals);
        if (warning) warning.optional = true;
      }
      if (node.type === "LogicalExpression" && ["||", "??"].includes(node.operator)) {
        const value = read(node.left, locals);
        if (value) value.fallback = true;
      }
      if (node.type === "NewExpression") {
        const target = node.callee;
        if (target.name === "Date" && node.arguments.length === 1) {
          const date = read(node.arguments[0], locals);
          if (date) date.date = true;
        }
        const imported = module.imports[target.name ?? target.object?.name];
        if (imported?.source === "rrweb" && (target.name ? imported.name === "Replayer" :
          imported.name === "*" && target.property?.name === "Replayer")) {
          const events = read(node.arguments[0], locals);
          if (events) events.replay = true;
        }
      }
      if (node.type === "ForOfStatement") {
        const list = read(node.right, locals);
        if (list) {
          const inner = new Map(locals);
          const param = node.left.declarations?.[0]?.id ?? node.left;
          bind(param, list.item ??= {}, inner);
          remember(param, list);
          visit(node.body, inner);
          return;
        }
      }
      if (node.type === "IfStatement") {
        const { consequent, test } = node;
        if (consequent.type === "ReturnStatement" && consequent.argument?.type === "NullLiteral") guard(test, locals);
        const first = consequent.type === "BlockStatement" ? consequent.body[0] : consequent;
        const returnsView = first?.type === "ReturnStatement" && /^JSX(Element|Fragment)$/.test(first.argument?.type);
        if (returnsView && isMember(test) && /^(error|failure)$/.test(test.property.name)) {
          const error = read(test, locals);
          if (error) error.errorGuard = true;
        }
        if (returnsView && test.type === "BinaryExpression" && test.operator === "===") {
          const shape = read(test.left, locals);
          // Sample a discriminated set of alternatives. A lone conditional
          // (such as a special loading state) should keep its normal fallback.
          const option = literal(test.right);
          if (shape && option !== undefined) {
            shape.options ??= new Set();
            shape.options.add(option);
            if (!/^(hr|br)$/.test(first.argument.openingElement?.name.name)) shape.preferred ??= option;
            if (shape.options.size > 1) shape.choice = shape.preferred;
          }
        }
      }
      if (node.type === "JSXOpeningElement" && /^[A-Z]/.test(node.name.name)) {
        const part = read(node.name, locals);
        if (part) part.component = true;
        else {
          const child = link.local(module, node.name.name);
          if (child?.value?.fn) {
            const props = childProps(node, locals);
            follow.push({ target: child, passed: [props], priority: props.fields.size });
          }
        }
      }
      if (node.type === "JSXAttribute" && /^on[A-Z]/.test(node.name.name)) {
        const event = read(node.value?.expression, locals);
        if (event) event.callback = true;
      }
      if (node.type === "JSXAttribute" && /^aria-(pressed|expanded|checked|selected|disabled|required|busy|hidden)$/.test(node.name.name)) {
        const state = read(node.value?.expression, locals);
        if (state) state.boolean = true;
      }
      if (node.type === "JSXAttribute" && node.name.name === "className") {
        const names = literal(node.value?.expression ?? node.value);
        if (typeof names === "string") for (const name of names.split(/\s+/)) classes.add(name);
      }
      if (node.type === "BinaryExpression" && ["===", "!=="].includes(node.operator) && node.left.property?.name === "type") {
        const mime = literal(node.right);
        const asset = read(node.left.object, locals);
        if (asset && /^image\/(png|jpeg|webp)$/.test(mime)) asset.mime = mime;
      }
      if (isCall(node)) {
        const callee = node.callee;
        if (callee.object?.name === "Math" && ["max", "min"].includes(callee.property?.name)) {
          for (const arg of node.arguments) if (arg.type === "SpreadElement") {
            const list = read(arg.argument, locals);
            if (list) (list.item ??= {}).numeric = true;
          }
        }
        if (callee.object?.name === "Object" && ["keys", "entries", "values"].includes(callee.property?.name)) {
          const dictionary = read(node.arguments[0], locals);
          if (dictionary) dictionary.dictionary = true;
        }
        if (setters.has(callee.name)) saveResult(setters.get(callee.name), node.arguments[0], locals);
        const method = callee.property?.name;
        if (callee.object?.name === "Date" && method === "parse" && !locals.has("Date")) {
          const input = read(node.arguments[0], locals);
          if (input) input.date = true;
        }
        const owner = isMember(callee) && read(callee.object, locals);
        // Calling a built-in formatter needs a real primitive, not a generated
        // method that returns undefined when interpolated into text.
        if (owner && method === "toLocaleString") {
          owner.numeric = true;
          node.arguments.forEach((arg) => visit(arg, locals));
          return;
        }
        // Grouping through an intermediate collection can hide the source of
        // a list. Reuse a record name only if one async list supplied it.
        const alias = !owner && method === "map" && records.get(node.arguments[0]?.params?.[0]?.name);
        if (alias || owner && (listMethods.has(method) || method === "then")) {
          const arg = node.arguments[0];
          const callback = functions.get(arg?.name) ?? arg;
          if (method === "map" && arg?.type === "Identifier") {
            const mapper = read(arg, locals);
            if (mapper) { mapper.callback = true; mapper.result ??= { label: "item" }; }
          }
          const promise = method === "then";
          if (promise && owner.method) owner.method.async = true;
          const shape = alias || (promise ? owner : owner.item ??= {});
          if (callback?.params) {
            if (promise) shape.label = callback.params[0]?.name;
            else if (owner) remember(callback.params[0], owner);
            const inner = new Map(locals);
            bind(callback.params[method === "reduce" ? 1 : 0], shape, inner);
            visit(callback.body, inner);
          }
          // A chain can contain more callbacks before this one.
          if (isCall(callee.object)) visit(callee.object, locals);
          return;
        }
        if (owner && ["join", "sort", "reverse"].includes(method)) {
          owner.item ??= {};
          return;
        }
        if (owner && /^(?:trim|toLowerCase|toUpperCase|split|startsWith|endsWith|replace|slice|includes)$/.test(method)) {
          if (!owner.item) owner.text = true;
          node.arguments.forEach((arg) => visit(arg, locals));
          return;
        }
        if (owner && isElementMethod.test(method)) owner.element = true;
        if (method === "createObjectURL" && callee.object.name === "URL") {
          const blob = read(node.arguments[0], locals);
          if (blob) blob.blob = true;
        }
        const called = read(callee, locals);
        if (called) called.callback = true;
        else if (callee.type === "Identifier" && node.arguments.length && depth < 3) {
          const helper = link.local(module, callee.name);
          if (helper?.value?.fn) {
            const passed = node.arguments.map((arg) => read(arg, locals));
            if (passed.some(Boolean)) follow.push({ target: helper, passed, priority: 0 });
          }
        }
      }
      if (node.type === "AwaitExpression" || /MemberExpression$/.test(node.type)) read(node, locals);
      if (/Function/.test(node.type)) {
        locals = new Map(locals);
        for (const param of node.params || []) bind(param, undefined, locals);
      }
      for (const child of children(node)) visit(child, locals);
    }
    visit(fn.body, scope);
    // Prioritize children receiving a known prop over unrelated subtrees.
    follow.sort((a, b) => b.priority - a.priority);
    if (depth < 3) for (const { target, passed } of follow) queue.push({ target, passed, ancestors: [...ancestors, fn] });
  }
  analyze(fn, source, [root], []);
  // Breadth first so a large descendant cannot starve a later direct child.
  for (const { target, passed, ancestors } of queue) analyze(target.value.fn, target.module, passed, ancestors);
  return { fields: root.fields || new Map(), contexts, classes };
}

export const colorName = (name) => /(?:colou?r|tint|fill|stroke|background)$/i.test(name);
export const iconName = (name) => /icon$/i.test(name);
export const iconSample = (component) => ({ $icon: true, shape: "Check", path: "M5 12.5L10 17.5L19 7", asComponent: component });

function sample(key, shape, i, budget) {
  if (--budget.left < 0 || budget.path.has(shape)) return;
  if (shape.element) return { $element: true };
  if (shape.blob) return { $image: shape.mime ?? "image/png" };
  if (shape.component) return iconSample(true);
  if (shape.callback || /^on[A-Z]/.test(key)) {
    const fn = { $fn: true };
    if (shape.async) fn.async = true;
    if (shape.result) {
      budget.path.add(shape);
      fn.returns = sample(shape.result.label ?? "result", shape.result, i, budget);
      budget.path.delete(shape);
    }
    return fn;
  }
  if (shape.required !== undefined) return shape.required;
  if (shape.default !== undefined) return shape.default;
  if (shape.choice !== undefined) return shape.choice;
  if (shape.boolean && !shape.item && !shape.fields?.size) return true;
  if (shape.optional && !shape.item && !shape.fields?.size) return false;
  budget.path.add(shape);
  let value;
  if (shape.item) {
    value = [0, 1, 2].map((index) => sample("item", shape.item, index, budget)).filter((item) => item !== undefined);
  } else if (shape.record?.fields?.size && shape.indices?.size && !shape.fields?.size) {
    value = {};
    for (const [index, keyName] of shape.indices) {
      const keyValue = sample(keyName, index, i, budget);
      if (dataKey(keyValue)) value[keyValue] = sample("item", shape.record, i, budget);
    }
  } else if (shape.dictionary && !shape.fields?.size) {
    value = { example: "Example value" };
  } else if (shape.fields?.has("get") && shape.fields.has("set")) {
    value = { $map: true };
  } else if (!shape.text && /^(?:list|items|rows|ids|options|entries|results|records)$/.test(key) && !shape.fields?.size) {
    value = [];
  } else if (shape.fields?.size && !shape.text) {
    value = {};
    for (const [name, member] of shape.fields) {
      if (budget.left <= 0) break;
      // A result with data should take its normal branch even when the
      // error view reads nested fields such as error.message.
      const part = member.errorGuard && shape.fields.has("data") ? null : sample(name, member, i, budget);
      if (part !== undefined) value[name] = part;
    }
  } else if (/^(?:id|key|value)$/.test(key)) value = "item-" + (i + 1);
  else if (/^(?:href|to|url)$/.test(key)) value = "#";
  else if (/^(?:avatarUrl|imageUrl|photoUrl|src)$/.test(key)) value = "";
  else if (/^(?:enabled|open|visible|active|selected|owner|checked|is[A-Z].*)$/.test(key)) value = true;
  else if (/^(?:disabled|hidden|loading|busy|pending|readOnly)$/.test(key)) value = false;
  else if (shape.numeric) value = (i + 1) * 10;
  else if (/^(?:count|total|index|number|length|size|score|percent)$/.test(key)) value = i + 1;
  else if (/^(?:x|y|left|top)$/.test(key)) value = 24 + 80 * i;
  else if (/^(?:right|bottom)$/.test(key)) value = (key === "right" ? 264 : 184) + 80 * i;
  else if (/^(?:w|h)$/.test(key)) value = 72;
  else if (shape.date || /(?:At|Date|_at|^date|^deadline|^timestamp)$/.test(key)) value = new Date(Date.UTC(2025, 0, i + 1, 12)).toISOString();
  else if (/^(?:width|height|viewportWidth|viewportHeight)$/.test(key)) value = /width$/i.test(key) ? 480 : 300;
  else if (colorName(key)) value = "#035d47";
  else if (iconName(key)) value = iconSample(false);
  else value = key === "message" ? "Something went wrong. Please try again." : key.charAt(0).toUpperCase() + key.slice(1) + (i ? " " + (i + 1) : "");
  budget.path.delete(shape);
  return value;
}

// Only infer simple primitives when the name or use makes the intent clear.
// Unknown top-level objects are left for the project's own preview setup.
export function inferredProps(fn, declared, sites, module, link) {
  const output = {};
  const { fields, contexts, classes } = shapeOf(fn, module, link);
  const recordings = [];
  for (const [name, shape] of fields) {
    if (shape.replay && !sites.some((site) => Object.hasOwn(site.args, name))) {
      recordings.push(name);
      continue;
    }
    if (Object.hasOwn(declared, name) || /^(?:ref|key|style|className|dangerouslySetInnerHTML)$/.test(name) || (name === "children" && !shape.callback)) continue;
    const explicit = sites.some((site) => Object.hasOwn(site.args, name));
    const dynamic = sites.some((site) => Object.hasOwn(site.standIns, name));
    // Polymorphic host props have real implementation defaults. Replacing
    // them with an icon would hide the component being measured.
    if (!explicit && shape.component && /^(?:as|.*As)$/.test(name)) continue;
    if (shape.record?.fields?.size && shape.indices?.size) shape.dictionary = true;
    const known = shape.item || shape.dictionary || shape.component || shape.callback || shape.fields?.size || shape.text || shape.boolean || shape.date || shape.numeric || shape.default !== undefined || shape.required !== undefined || shape.choice !== undefined ||
      /^(?:on[A-Z].*|href|to|title|heading|label|description|message|text|name|placeholder|open|busy|disabled|checked|selected|value)$/.test(name) ||
      colorName(name) || iconName(name);
    if (!known && !explicit) continue;
    const value = sample(name, shape, 0, { path: new Set(), left: 256 });
    if (value === undefined) continue;
    const fill = !explicit && (dynamic || shape.item || shape.dictionary || shape.fields?.size || shape.component || shape.callback || shape.text || shape.boolean || shape.date || shape.numeric ||
      shape.required !== undefined || shape.choice !== undefined || /^on[A-Z]/.test(name) || name === "open" || colorName(name) || iconName(name));
    output[name] = { value, fill, component: shape.component, hasDefault: shape.default !== undefined };
  }
  const providers = [];
  for (const { shape, ...entry } of contexts.values()) {
    const bindings = [];
    for (const [field, member] of shape.fields || []) {
      if (!member.indices) continue;
      for (const [prop, value] of fields) {
        if (member.indices.has(value)) {
          // The prop name carries the input type even when a destructuring
          // alias sounds boolean, e.g. { id: selected } and rows[selected].
          member.indices.set(value, prop);
          bindings.push({ field, prop });
        }
        if (!output[prop]?.fill) continue;
        for (const [key, child] of value.fields || []) {
          if (member.indices.has(child)) bindings.push({ field, prop, key, initial: output[prop].value?.[key] });
        }
      }
    }
    providers.push({ ...entry, bindings, value: sample("context", shape, 0, { path: new Set(), left: 128 }) });
  }
  return { inferred: output, providers, classes, recordings, propNames: [...fields.keys()],
    childFallback: Boolean(fields.get("children")?.fallback) };
}
