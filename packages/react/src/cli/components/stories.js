// Index Threadmark stories and optional CSF without evaluating project code.
// Values, functions and decorators are resolved in the selected story's frame.
import path from "node:path";
import { bare, literal, property, typeName } from "./parse.js";

// Read common main.ts/main.js story globs without loading the project's Node
// configuration or traversing outside the scanned root.
export function storyPatterns(parser, text) {
  const program = parser.parse(text, { sourceType: "unambiguous", plugins: ["typescript", "jsx"] }).program;
  const values = new Map();
  let config;
  for (const node of program.body) {
    for (const decl of node.declarations || []) values.set(decl.id.name, bare(decl.init));
    if (node.type === "ExportDefaultDeclaration") config = bare(node.declaration);
    if (node.expression?.type === "AssignmentExpression" && typeName(node.expression.left) === "module.exports") config = bare(node.expression.right);
  }
  const resolve = node => node?.type === "Identifier" ? values.get(node.name) : bare(node);
  config = resolve(config);
  if (config?.callee?.name === "defineMain") config = resolve(config.arguments[0]);
  if (config?.type !== "ObjectExpression") throw Error("Cannot statically resolve Storybook main config.");
  const stories = resolve(property(config, "stories"));
  if (!stories) return;
  if (stories.type !== "ArrayExpression" || !path.matchesGlob) throw Error("Use a literal stories array and Node 22.5+ to resolve Storybook globs.");
  const patterns = stories.elements.map(item => {
    const node = resolve(item);
    const folder = node?.type === "ObjectExpression" ? literal(property(node, "directory")) : literal(node);
    const files = literal(property(node, "files"));
    if (typeof folder !== "string" || files != null && typeof files !== "string") throw Error("Unsupported dynamic Storybook pattern.");
    const value = path.posix.join(".storybook", folder.replace(/^!/, ""), files || "");
    if (value.startsWith("../") || path.isAbsolute(folder)) throw Error("Storybook pattern outside the project. Scan a common root.");
    return { exclude: folder.startsWith("!"), value };
  });
  return file => {
    let included = false;
    for (const { value, exclude } of patterns) {
      if (path.matchesGlob(file, value) || STORY_FILE.test(file) && file.startsWith(value + "/")) included = !exclude;
    }
    return included;
  };
}

// A Threadmark module uses the same plain exports but always runs locally,
// independent of Storybook's globs, preview annotations and renderer.
export const THREADMARK_STORY = /\.threadmark\.[cm]?[jt]sx?$/i;
export const STORY_FILE = /(?:^|[./])stor(?:y|ies)\.[cm]?[jt]sx?$/i;

const label = name => name.replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^./, char => char.toUpperCase());

function filter(node) {
  if (!node) return null;
  if (node.type === "ArrayExpression" && node.elements.every(el => typeof literal(el) === "string")) {
    const values = node.elements.map(literal);
    return name => values.includes(name);
  }
  if (node.type === "RegExpLiteral") {
    const pattern = new RegExp(node.pattern, node.flags.replace(/[gy]/g, ""));
    return name => pattern.test(name);
  }
  throw Error("Use a literal array or regular expression for includeStories and excludeStories.");
}

export function indexStories(module, link, resolveStory) {
  const { file, values, exports, storyStatements } = module;
  const meta = values[exports.default?.local]?.object;
  if (!meta) throw Error("Expected a default export with a local component.");
  const format = THREADMARK_STORY.test(file) ? "threadmark" : "csf";
  const node = bare(property(meta, "component"));
  const component = typeName(node);
  const native = resolveStory(module, component, literal(node));
  const target = !native && component && link.tag(module, component.split("."));
  if (!native && (!target?.value || target.part)) throw Error("Could not resolve the story's component to a local export or registered element.");
  const include = filter(property(meta, "includeStories"));
  const exclude = filter(property(meta, "excludeStories"));
  const title = literal(property(meta, "title"));
  const stories = [];
  for (const [key, entry] of Object.entries(exports)) {
    if (key === "default" || key === "__namedExportsOrder" || include && !include(key) || exclude?.(key)) continue;
    const value = values[entry.local];
    if (!value || !value.fn && !value.object && !value.boundTemplate && !value.alias && value.factory !== "story") continue;
    const assignment = storyStatements.find(node => node.type === "AssignmentExpression" && node.left.object?.name === entry.local && node.left.property?.name === "storyName");
    const name = literal(property(value.object, "name")) ?? literal(assignment?.right);
    stories.push({ file, format, export: key, name: typeof name === "string" ? name : label(key),
      title: typeof title === "string" ? title : native?.name ?? target.value.name, line: value.line });
  }
  if (!stories.length) throw Error("No named story exports found.");
  return { target, native, stories };
}
