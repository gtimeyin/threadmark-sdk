// Runs inside the preview frame: renders one real component and reports back to the page around it.
export function start({ React, createRoot, Component, related, icons, problem, wrap: ownWrap }) {
  const tell = (message) => parent.postMessage({ from: "threadmark-preview", ...message }, location.origin);
  const box = document.getElementById("threadmark-preview");
  Object.assign(document.body.style, { margin: 0, minHeight: "100vh", background: "transparent" });
  Object.assign(box.style, { minHeight: "100vh", boxSizing: "border-box", padding: "32px", display: "grid", placeItems: "center", alignContent: "center" });

  let args = {};
  let inside = null;
  let turn = 0;
  let revision = 0;
  let failed = false;
  const caught = new WeakSet();
  let held = false;
  const report = (error) => { failed = true; tell({ type: "error", message: String(error?.message || error).split("\n")[0].slice(0, 240) }); };
  // React also announces errors the Boundary has caught; those are handled there.
  addEventListener("error", (event) => { if (!caught.has(event.error)) setTimeout(() => { if (!caught.has(event.error)) report(event.error || event.message); }); });
  addEventListener("unhandledrejection", (event) => report(event.reason));
  // A preview stays put: links and forms are reported, not followed.
  addEventListener("click", (event) => { const link = event.target.closest?.("a[href]"); if (link) { event.preventDefault(); tell({ type: "event", text: `Link to ${link.getAttribute("href")}` }); } }, true);
  addEventListener("submit", (event) => event.preventDefault(), true);

  class Boundary extends React.Component {
    state = { error: null };
    static getDerivedStateFromError(error) { if (error && typeof error === "object") caught.add(error); return { error }; }
    componentDidCatch(error) {
      // Parts of a menu or dialog only run inside it, so try once more in the one the code puts around it.
      if (held || !around()) return report(error);
      held = true;
      failed = true;
      revision += 1;
      setTimeout(render);
    }
    render() { return this.state.error ? null : this.props.children; }
  }

  // Handlers do what an app would usually do: accept the new value, so tabs and switches respond.
  const handler = (name) => (...given) => {
    const [value] = given;
    const simple = ["string", "number", "boolean"].includes(typeof value);
    tell({ type: "event", text: `${name}(${simple ? JSON.stringify(value) : ""})` });
    if (name !== "onChange" || !simple) return;
    const target = ["value", "checked", "selected", "open"].find((key) => key in args && typeof args[key] === typeof value);
    if (target) { args = { ...args, [target]: value }; tell({ type: "args", args: { [target]: value } }); render(); }
  };
  const revive = (value, name, depth = 0) => {
    if (value?.$list) return value.$list.map((item, index) => React.createElement(React.Fragment, { key: index }, revive(item, name, depth)));
    if (value?.$target) return hole;
    if (value?.$package) { const Part = icons[JSON.stringify(value.$package)]; return Part ? build(Part, value.args, depth) : revive(value.args.children, name, depth); }
    if (value?.$html) return build(value.$html, value.args, depth);
    if (value?.$component) {
      const item = related[value.$component];
      if (value.part) {
        const Part = value.part.reduce((found, key) => found?.[key], item?.Component);
        return Part && depth < 20 ? build(Part, value.args, depth + 1) : null;
      }
      return item?.Component && depth < 20 ? build(item.Component, { ...item.filler, ...value.args }, depth + 1) : null;
    }
    if (value?.$icon?.from && icons[JSON.stringify(value.$icon)]) return React.createElement(icons[JSON.stringify(value.$icon)]);
    if (value?.$fn) return handler(name);
    if (value?.$icon) return React.createElement("svg", { width: "1em", height: "1em", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, "aria-hidden": true }, React.createElement("circle", { cx: 8, cy: 8, r: 6 }));
    if (Array.isArray(value)) return value.map((item) => revive(item, name, depth));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, revive(item, key, depth)]));
    return value;
  };

  const build = (type, given, depth = 0) => {
    const { children, ...props } = revive(given, "", depth);
    return React.createElement(type, props, ...(children === undefined || children === "" ? [] : [children]));
  };
  // Real parents, nearest first, each holding the one before in the place the code puts it.
  let hole = null;
  let sized = false;
  const wrap = (element) => {
    const own = stack(element);
    if (!held || !around()) return own;
    hole = own;
    return revive(around(), "", 1);
  };
  const around = () => (inside ? related[inside.at(-1).name].wrap : ownWrap);
  const stack = (element) => (inside || []).reduce((held, { name, slot, takesFunction, args: stated }) => {
    const { Component: Parent, args: given } = related[name];
    const { children, ...props } = revive({ ...given, ...stated }, "", 1);
    const value = takesFunction ? () => held : held;
    return slot === "children" ? React.createElement(Parent, props, value) : React.createElement(Parent, { ...props, [slot]: value }, children);
  }, React.createElement("span", { "data-threadmark-target": "", style: { display: "contents" } }, sized ? React.createElement("div", { "data-threadmark-sized": "", style: { display: "flex", position: "relative", width: "240px", height: "160px" } }, element) : element));
  const visible = (node) => { const { width, height } = node.getBoundingClientRect(); return width > 2 && height > 2 && node.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  const targetShown = () => [...document.querySelectorAll("[data-threadmark-target] *")].some(visible);
  const wait = (time) => new Promise((done) => setTimeout(done, time));

  const root = createRoot(box, { onRecoverableError() {} });
  function render() {
    failed = false;
    const now = (turn += 1);
    root.render(React.createElement(Boundary, { key: revision }, wrap(build(Component, args))));
    setTimeout(async () => {
      if (failed || now !== turn) return;
      if (inside) {
        // It may sit in something closed, such as a menu: open what surrounds it, one thing at a time.
        const tried = new Set();
        for (let step = 0; step < 6 && !targetShown(); step += 1) {
          const opener = [...document.querySelectorAll('[aria-expanded="false"]')].find((node) => visible(node) && !tried.has(node));
          if (!opener) break;
          tried.add(opener);
          opener.click();
          await wait(350);
          if (failed || now !== turn) return;
        }
        if (!targetShown()) return tell({ type: "hidden" });
        return tell({ type: "ok" });
      }
      if (document.documentElement.scrollWidth > innerWidth + 1 || document.body.scrollWidth > innerWidth + 1) tell({ type: "wide" });
      // Something counts as showing when any element has real size, wherever the component puts it. Images may need a moment.
      const something = () => [...document.body.querySelectorAll("*")].some((node) => node !== box && !node.hasAttribute("data-threadmark-sized") && !/^(?:SCRIPT|STYLE)$/.test(node.tagName) && node.getBoundingClientRect().width > 2 && node.getBoundingClientRect().height > 2);
      for (let tries = 0; tries < 6 && !something(); tries += 1) await wait(300);
      if (failed || now !== turn) return;
      if (something()) return tell({ type: "ok", sized });
      if (sized) return tell({ type: "empty" });
      // Some pieces only fill whatever holds them, so try once more inside a box with a size.
      sized = true;
      render();
    }, 250);
  }
  addEventListener("message", ({ data, origin }) => {
    if (origin !== location.origin || data?.to !== "threadmark-preview") return;
    if (data.reset) { revision += 1; held = false; sized = false; }
    args = data.args;
    inside = data.inside;
    // Whole bars and page parts run edge to edge; single pieces sit in the middle.
    Object.assign(box.style, data.page ? { display: "block", padding: "0", height: "100vh", placeItems: "normal", alignContent: "normal" } : { display: "grid", padding: "32px", height: "auto", placeItems: "center", alignContent: "center" });
    document.body.style.background = data.background || "transparent";
    render();
  });
  // React keeps a component that crashed blank, even once its code is fixed, so start it again.
  import.meta.hot?.on("vite:afterUpdate", () => {
    if (!failed) return;
    // React swaps the new code in a few milliseconds after Vite says it's there.
    setTimeout(() => { revision += 1; held = false; render(); }, 100);
  });
  if (problem) report(problem);
  else if (!Component) report("This component isn't exported, so it can't be shown on its own.");
  tell({ type: "ready" });
}
