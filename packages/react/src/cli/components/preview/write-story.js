import { createHash } from "node:crypto";
import { realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";

// Accept data only. Import names, component paths and destinations come from
// the server's scan. Never accept a path or executable source from the client.
function expression(value, react, depth = 0) {
  if (depth > 20) throw Error("Variant is too deeply nested.");
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const child = item => expression(item, react, depth + 1);
  if (Array.isArray(value)) return "[" + value.map(child).join(", ") + "]";
  if (value.$fn === true) {
    if (value.mode === "off") return "undefined";
    const result = ["true","false"].includes(value.mode) ? value.mode : child(value.returns);
    return (value.async ? "async " : "") + "() => " + (result ? "(" + result + ")" : "{}");
  }
  if (value.$list) return child(value.$list);
  if (react && typeof value.$html === "string" && /^(span|div|strong|em|p|small|b|i|ul|li|label|h[1-6])$/.test(value.$html)) {
    return "React.createElement(" + JSON.stringify(value.$html) + ", " + child(value.args) + ")";
  }
  const pairs = Object.entries(value).map(([key, val]) => {
    if (key.startsWith("$") || ["__proto__", "constructor", "prototype", "dangerouslySetInnerHTML", "srcDoc"].includes(key)) {
      throw Error("This variant needs runtime props. Export its JSON for checks or simplify the props first.");
    }
    return JSON.stringify(key) + ": " + child(val);
  });
  return "{ " + pairs.join(", ") + " }";
}

export async function writeStory(root, load, request) {
  let body = "";
  request.setEncoding("utf8");
  for await (const part of request) {
    body += part;
    if (body.length > 128000) throw Error("Story data is too large.");
  }
  const { library, index, variant, args, confirm, format = "threadmark" } = JSON.parse(body);
  if (!["threadmark", "csf"].includes(format)) throw Error("Unknown story format.");
  if (!Number.isSafeInteger(library) || !Number.isSafeInteger(index) || typeof variant !== "string" ||
      !variant.trim() || variant.length > 80 || !args || typeof args !== "object" || Array.isArray(args)) throw Error("Invalid variant.");
  const component = (await load(library)).components[index];
  const element = component?.framework === "web-components";
  const [key, part] = element ? ["element"] : component?.framework ? [component.exportName] : component?.path || [];
  if (!key || part || !/^[a-zA-Z_$][\w$]*$/.test(key)) throw Error("Save a variant of a directly exported component.");
  const source = join(root, component.file);
  const dir = dirname(source);
  if (await realpath(dir) !== dir || await realpath(source) !== source || relative(root, source).startsWith("..")) throw Error("Choose an unlinked component in this project.");
  const id = (variant.match(/[a-zA-Z0-9]+/g) || []).map(s => s[0].toUpperCase() + s.slice(1)).join("").slice(0, 64);
  const name = /^[A-Z]/.test(id) && !["React","Component"].includes(id) ? id : "Variant" + (id || createHash("sha256").update(variant).digest("hex").slice(0,8));
  const file = basename(source);
  const extension = (format === "threadmark" ? ".threadmark" : ".stories") + (component.framework ? ".js" : ".jsx");
  const path = join(dir, file.replace(/\.[^.]+$/, "") + "." + (element ? component.selector : key) + "." + name + extension);
  const imported = key === "default" ? "Component" : "{ " + key + " as Component }";
  const props = expression(args, !component.framework);
  const code = (!component.framework && props.includes("React.createElement(") ? 'import * as React from "react";\n' : "") +
    "import " + (element ? "" : imported + " from ") + JSON.stringify("./" + file) + ";\n\n" +
    "export default { component: " + (element ? JSON.stringify(component.selector) : "Component") + " };\n\nexport const " + name + " = {\n  name: " +
    JSON.stringify(variant) + ",\n  args: " + props + ",\n};\n";
  const digest = createHash("sha256").update(path + "\n" + code).digest("hex");
  if (confirm !== undefined) {
    if (confirm !== digest) throw Error("The variant changed. Review it again.");
    try { await writeFile(path, code, { flag: "wx" }); }
    catch (error) {
      throw Error(error.code === "EEXIST" ? "This file already exists. Use a new variant name." : "Could not create this story here.");
    }
  }
  return { file: relative(root, path), code, digest };
}
