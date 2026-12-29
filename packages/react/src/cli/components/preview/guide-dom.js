// A small MDX JSX runtime for projects with no React dependency. Reuse
// the preview's native mounts, including Angular's injector and Svelte teardown.
const registry = new Map();
export const bindGuide = (type, load) => registry.set(type, load);
export const Fragment = Symbol("fragment");
export const jsx = (type, props) => ({ type, props });
export const jsxs = jsx;

export async function renderGuide(article, Guide, report) {
  const cleanup = [];
  addEventListener(
    "pagehide",
    () =>
      cleanup
        .splice(0)
        .reverse()
        .forEach((fn) => fn()),
    { once: true },
  );
  async function append(parent, node) {
    if (node == null || typeof node === "boolean") return;
    if (Array.isArray(node)) {
      for (const item of node) await append(parent, item);
      return;
    }
    if (typeof node !== "object" || node instanceof Node) {
      parent.append(node);
      return;
    }
    const { type, props = {} } = node;
    const { children, ...attrs } = props;
    if (type === Fragment) return append(parent, children);
    if (registry.has(type)) {
      const host = document.createElement("span");
      parent.append(host);
      const mount = await registry.get(type)(report);
      cleanup.push(await mount(host, props));
      return;
    }
    if (typeof type === "function") return append(parent, await type(props));
    if (typeof type !== "string") throw Error("Import a supported component in the guide.");
    const element = document.createElement(type);
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null) continue;
      if (key === "style" && typeof value === "object") Object.assign(element.style, value);
      else if (/^on[A-Z]/.test(key) && typeof value === "function")
        element.addEventListener(key.slice(2).toLowerCase(), value);
      else if (type.includes("-") && key in element && typeof value !== "string") element[key] = value;
      else if (key.startsWith("aria-") || key.startsWith("data-") || value !== false)
        element.setAttribute(
          { className: "class", htmlFor: "for" }[key] || key,
          value === true && !key.includes("-") ? "" : String(value),
        );
    }
    parent.append(element);
    await append(element, children);
  }
  await append(article, Guide({}));
}
