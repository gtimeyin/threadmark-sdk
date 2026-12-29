import { splitArgs } from "virtual:threadmark-preview/args";

// Runs inside the preview frame: renders one real component and reports back to the page around it.
export async function start({ React, createRoot, Component, related, icons, providers = [], recordings = [], problem, info, setup, host, storyControls, storyRunner, wrap: ownWrap }) {
  const tell = (message) => parent.postMessage({ from: "threadmark-preview", ...message }, location.origin);
  const box = document.getElementById("threadmark-preview");
  Object.assign(document.body.style, { margin: 0, minHeight: "100vh", background: "transparent" });
  Object.assign(box.style, { minHeight: "100vh", boxSizing: "border-box", padding: "32px", display: "grid", placeItems: "center", alignContent: "center" });

  let args = {};
  let inside = null;
  let turn = 0;
  let revision = 0;
  let failed = false;
  // Only send plain data to the editor. Services, refs, React elements and callbacks
  // supplied by the project must keep their identity and stay inside this frame.
  const runtime = {};
  const generated = [];
  const defaults = {};
  try {
    splitArgs(setup?.getPreviewProps?.(info), defaults, runtime);
    // Generate a real stream only for an inferred rrweb constructor argument.
    // It stays in the frame, out of controls, storage and copied code.
    const missing = recordings.filter((key) => !Object.hasOwn(runtime, key) && !Object.hasOwn(defaults, key));
    if (!problem && missing.length) {
      const events = await sampleRecording();
      for (const key of missing) {
        runtime[key] = events;
        generated.push(key);
      }
    }
  } catch (error) { problem = error; }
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
  const handler = (name, { mode, returns, async }) => (...given) => {
    const [value] = given;
    const simple = ["string", "number", "boolean"].includes(typeof value);
    tell({ type: "event", text: `${name}(${simple ? JSON.stringify(value) : ""})` });
    if (mode === "log") return;
    if (mode === "true" || mode === "false") return mode === "true";
    if (async) return Promise.resolve(revive(returns, name));
    if (returns !== undefined) return revive(returns, name);
    if (name !== "onChange" || !simple) return;
    const target = ["value", "checked", "selected", "open"].find((key) => key in args && typeof args[key] === typeof value);
    if (target) { args = { ...args, [target]: value }; tell({ type: "args", args: { [target]: value } }); render(); }
  };
  let anchor;
  const revive = (value, name, depth = 0) => {
    if (value?.$list) return value.$list.map((item, index) => {
      const child = revive(item, name, depth);
      // Parents that inspect or clone children must see the original type.
      return React.isValidElement(child) && child.key == null ? React.cloneElement(child, { key: index }) : child;
    });
    // Resolve local dimension placeholders without running Holder.js or
    // contacting an image service. Real image URLs are never replaced.
    if (name === "src" && typeof value === "string") {
      const size = /^holder\.js\/(\d{1,4})x(\d{1,4})(?:\?|$)/.exec(value);
      if (size) return "data:image/svg+xml," + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' + size[1] + '" height="' + size[2] + '"><rect width="100%" height="100%" fill="#ccded8"/></svg>');
    }
    if (value?.$target) return hole;
    if (value?.$package) { const Part = icons[JSON.stringify(value.$package)]; return Part ? build(Part, value.args, depth) : revive(value.args.children, name, depth); }
    if (value?.$html) return build(value.$html, value.args, depth);
    if (value?.$component) {
      const item = related[value.$component];
      if (value.part) {
        const Part = value.part.reduce((found, key) => found?.[key], item?.Component);
        return Part && depth < 20 ? build(Part, value.args, depth + 1) : null;
      }
      if (!item?.Component || depth >= 20) return null;
      const props = { ...item.filler, ...value.args };
      if (item.Component === Component && !("children" in value.args)) delete props.children;
      return build(item.Component, props, depth + 1);
    }
    if (value?.$icon?.from && icons[JSON.stringify(value.$icon)]) return React.createElement(icons[JSON.stringify(value.$icon)]);
    if (value?.$fn) return handler(name, value);
    if (value?.$element && name === "target") {
      // The full-height preview root would place a bottom popover offscreen.
      // Keep the anchor itself zero-sized so it cannot pass the visibility test.
      if (!anchor) {
        anchor = document.createElement("span");
        anchor.setAttribute("aria-hidden", "true");
        Object.assign(anchor.style, { position: "fixed", top: "50%", left: "50%", width: "0", height: "0" });
        document.body.append(anchor);
      }
      return anchor;
    }
    if (value?.$element) return box;
    if (value?.$map) return new Map();
    if (value?.$image) return imageSample(value.$image);
    if (value?.$icon && value.shape) {
      const Icon = ({ size = 18, ...props }) => React.createElement("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, ...props },
        React.createElement("path", { d: value.path }));
      return value.asComponent ? Icon : React.createElement(Icon);
    }
    if (value?.$icon) return React.createElement("svg", { width: "1em", height: "1em", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, "aria-hidden": true }, React.createElement("circle", { cx: 8, cy: 8, r: 6 }));
    if (Array.isArray(value)) return value.map((item) => revive(item, name, depth));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, revive(item, key, depth)]));
    return value;
  };

  // Reuse one local Blob per format for both sync and async calls to createObjectURL.
  const samples = new Map();
  function imageSample(mime) {
    if (samples.has(mime)) return samples.get(mime);
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 300;
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#e3eee9";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = "#376356";
    pen.textAlign = "center";
    pen.font = "500 20px system-ui";
    pen.fillText("Sample image", 240, 156);
    const [header, encoded] = canvas.toDataURL(mime).split(",");
    const bytes = Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0));
    const image = new Blob([bytes], { type: header.slice(5, -7) });
    samples.set(mime, image);
    return image;
  }

  const build = (type, given, depth = 0) => {
    const { children, ...props } = { ...revive(given, "", depth), ...(type === Component && depth === 0 ? runtime : {}) };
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
  const stack = (element) => (inside || []).reduce((held, { name, slot, takesFunction, args: stated, surroundings }) => {
    const { Component: Parent, args: given } = related[name];
    const { children, ...props } = revive({ ...given, ...stated }, "", 1);
    if (slot === "children" && given.target?.$element && held.props?.["data-threadmark-target"] !== undefined) {
      // An overlay clones and positions its direct child, including in a portal.
      return React.createElement(Parent, props, React.cloneElement(element, { "data-threadmark-target": "" }));
    }
    if (surroundings && slot === "children" && !takesFunction) {
      return React.createElement(Parent, props, ...surroundings.map(part => part?.$target ? held : part));
    }
    // Collection parents inspect the props of their direct children. Keep
    // the actual child there and measure its rendered content instead.
    if (slot === "children" && held.props?.["data-threadmark-target"] !== undefined && element.props.eventKey != null && typeof element.props.children === "string") {
      const content = React.createElement("span", { "data-threadmark-target": "" }, React.createElement("span", null, element.props.children));
      if ("defaultActiveKey" in props) props.defaultActiveKey = element.props.eventKey;
      return React.createElement(Parent, props, React.cloneElement(element, {}, content));
    }
    const value = takesFunction ? () => held : held;
    return slot === "children" ? React.createElement(Parent, props, value) : React.createElement(Parent, { ...props, [slot]: value }, children);
  }, React.createElement("span", { "data-threadmark-target": "", style: { display: "contents" } }, sized ? React.createElement("div", { "data-threadmark-sized": "", style: { display: "flex", position: "relative", width: "240px", height: "160px" } }, element) : element));
  const visible = (node) => {
    const { top, right, bottom, left } = node.getBoundingClientRect();
    return Math.min(right, innerWidth) - Math.max(left, 0) > 2 && Math.min(bottom, innerHeight) - Math.max(top, 0) > 2 &&
      node.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const targetShown = () => [...document.querySelectorAll("[data-threadmark-target] *")].some(visible);
  const wait = (time) => new Promise((done) => setTimeout(done, time));

  // Keep actual context defaults and any explicit project provider. Fill only
  // absent values. For indexed reads, choose a key from the real context.
  function provide(index, values) {
    if (index === providers.length) {
      if (!inside && host && values[host.prop]?.current?.$element && !runtime[host.prop]) {
        const ref = React.createRef();
        hole = wrap(React.createElement(Component, { ...revive(values, ""), ...runtime, [host.prop]: ref }));
        return React.cloneElement(revive(host.tree, "", 1), { ref });
      }
      return wrap(build(Component, values));
    }
    const { target, provider, bindings, value } = providers[index];
    if (!target) return provide(index + 1, values);
    if (provider) return React.createElement(target, null, provide(index + 1, values));
    return React.createElement(target.Consumer, null, (current) => {
      let context = current ?? revive(value, "");
      // Some hooks ship a partial default. Preserve existing fields and
      // supply missing collections used by children (e.g. grouped options).
      if (!setup && current && Object.getPrototypeOf(current) === Object.prototype) {
        for (const [name, item] of Object.entries(value)) {
          if (Object.hasOwn(current, name) || !item || typeof item !== "object") continue;
          if (Array.isArray(item) || Object.values(item).some(Array.isArray)) {
            context = { ...context, [name]: revive(item, name) };
          }
        }
      }
      const next = { ...values };
      for (const { field, prop, key, initial } of bindings) {
        const options = context?.[field];
        if (!options || typeof options !== "object") continue;
        const keys = Object.keys(options);
        if (!key && next[prop] === undefined) next[prop] = keys[0];
        else if (key && keys.length && next[prop]?.[key] === initial && !Object.hasOwn(options, initial)) {
          const index = bindings.filter(b => b.prop === prop && b.field === field).findIndex(b => b.key === key);
          next[prop] = { ...next[prop], [key]: keys[index % keys.length] };
        }
      }
      const child = provide(index + 1, next);
      return context !== current ? React.createElement(target.Provider, { value: context }, child) : child;
    });
  }
  const root = storyRunner ? null : createRoot(box, { onRecoverableError() {} });
  const canvas = storyRunner && document.createElement("div");
  if (canvas) {
    canvas.setAttribute("data-threadmark-target", "");
    canvas.style.display = "contents";
    box.append(canvas);
  }
  async function render(debug = false) {
    failed = false;
    const now = (turn += 1);
    try {
      if (storyRunner) {
        await storyRunner.run(canvas, { ...revive(args, ""), ...runtime }, tell, debug === true);
        if (failed || now !== turn) return;
      } else {
        const child = provide(0, args);
        const tree = setup?.PreviewProvider ? React.createElement(setup.PreviewProvider, info, child) : child;
        root.render(React.createElement(Boundary, { key: revision }, tree));
      }
    } catch (error) {
      if (now === turn) report(error);
      return;
    }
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
      if (!storyRunner && (document.documentElement.scrollWidth > innerWidth + 1 || document.body.scrollWidth > innerWidth + 1)) tell({ type: "wide" });
      // Full-height panels often rely on a flex parent. Absolute children
      // alone can have large boxes even when the entire panel is clipped.
      const target = box.querySelector(":scope > [data-threadmark-target]");
      // A flex row shrinks width-dependent blocks to zero. Let those blocks
      // stretch horizontally while retaining their own intrinsic height.
      const holder = target?.querySelector(":scope > [data-threadmark-sized]");
      if (holder?.firstElementChild?.getBoundingClientRect().width < 2) holder.style.flexDirection = "column";
      // Inline-size containment removes intrinsic width. Let a container
      // query root stretch instead of centering it at its minimum width.
      if (target && [...target.children].some((child) => /^(inline-size|size)$/.test(getComputedStyle(child).containerType))) {
        Object.assign(box.style, { display: "block", padding: "16px", placeItems: "normal", alignContent: "normal" });
      }
      if (!sized && target && [...target.children].some((child) => {
        const rect = child.getBoundingClientRect();
        if (!(Number(getComputedStyle(child).flexGrow) > 0)) return false;
        // A flex chart can shrink down to just its gaps, leaving every
        // bar zero pixels wide while the container itself passes visibility.
        const collapsed = child.children.length > 1 && [...child.children].every(item =>
          item.getBoundingClientRect().width < 1 && Number(getComputedStyle(item).flexGrow) > 0);
        return rect.width < 2 || rect.height < 2 || collapsed;
      })) {
        Object.assign(target.style, { display: "flex", flexDirection: "column", width: "100%", height: "100vh" });
        Object.assign(box.style, { display: "block", padding: "0" });
        await wait(150);
        if (failed || now !== turn) return;
      }
      // A provider's own layout is not the target. Include portals outside the React root.
      const something = () => [...document.querySelectorAll("[data-threadmark-target] *, body > :not(#threadmark-preview), body > :not(#threadmark-preview) *")]
        .some((node) => !node.hasAttribute("data-threadmark-sized") && !/^(?:SCRIPT|STYLE|VITE-ERROR-OVERLAY)$/.test(node.tagName) && visible(node));
      for (let tries = 0; tries < 6 && !something(); tries += 1) await wait(300);
      if (failed || now !== turn) return;
      if (something()) return tell({ type: "ok", sized });
      if (sized || storyRunner) {
        const hidden = !storyRunner && target && [...target.querySelectorAll("*")].some(node =>
          !node.matches("script,style,template,link") && getComputedStyle(node).display === "none");
        return tell({ type: "empty", hidden });
      }
      // Some pieces only fill whatever holds them, so try once more inside a box with a size.
      sized = true;
      render();
    }, 250);
  }
  addEventListener("message", ({ data, origin }) => {
    if (origin !== location.origin || data?.to !== "threadmark-preview") return;
    if (data.action) return storyRunner?.action(data.action);
    // A valid edit after a throwing prop must leave the previous error boundary behind.
    if (data.reset || failed) { revision += 1; held = false; sized = false; }
    args = data.args;
    inside = data.inside;
    // Whole bars and page parts run edge to edge; single pieces sit in the middle.
    Object.assign(box.style, data.page ? { display: "block", padding: "0", height: "100vh", placeItems: "normal", alignContent: "normal" } : { display: "grid", padding: "32px", height: "auto", placeItems: "center", alignContent: "center" });
    document.body.style.background = data.background || "transparent";
    render(data.debug);
  });
  // React keeps a component that crashed blank, even once its code is fixed, so start it again.
  import.meta.hot?.on("vite:afterUpdate", () => {
    if (!failed) return;
    // React swaps the new code in a few milliseconds after Vite says it's there.
    setTimeout(() => { revision += 1; held = false; render(); }, 100);
  });
  if (problem) report(problem);
  else if (!Component && !storyRunner) report("This component isn't exported, so it can't be shown on its own.");
  else tell({ type: "ready", defaults, locked: Object.keys(runtime), generated, storyControls, play: storyRunner?.play });
}

// rrweb binds to the window it was imported in. Import it in a disposable,
// non-interactive document, never in the app or the editor for recording.
async function sampleRecording() {
  const frame = document.createElement("iframe");
  frame.inert = true;
  frame.referrerPolicy = "no-referrer";
  frame.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;width:640px;height:360px;border:0";
  const controller = new AbortController();
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error("Could not generate a local replay.")), 6000);
      addEventListener("message", ({ source, origin, data }) => {
        if (source !== frame.contentWindow || origin !== location.origin || data?.from !== "threadmark-recording") return;
        if (data.events?.length) resolve(data.events);
        else reject(Error("The project recorder did not produce a replay."));
      }, { signal: controller.signal });
      frame.srcdoc = '<!doctype html><html><head><script type="module" src="/__threadmark/record.js"></script></head><body></body></html>';
      document.body.append(frame);
    });
  } finally {
    controller.abort();
    clearTimeout(timer);
    frame.remove();
  }
}

export async function recordSample(record) {
  if (location.href !== "about:srcdoc" || parent === window || document.body.childNodes.length) return;
  const events = [];
  let stop;
  try {
    const label = document.createElement("strong");
    const progress = document.createElement("progress");
    document.body.style.cssText = "margin:0;display:grid;place-content:center;justify-items:center;gap:16px;height:100vh;background:#f4f8f6;color:#214c3f;font:22px system-ui";
    progress.style.cssText = "width:280px;accent-color:#035d47";
    document.body.append(label, progress);
    for (let step = 1; step <= 4; step++) {
      progress.value = step / 4;
      label.textContent = "Sample replay · Step " + step + " of 4";
      if (step === 1) stop = record({ emit: (event) => events.push(event), maskAllInputs: true, recordCanvas: false });
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  } finally {
    stop?.();
    parent.postMessage({ from: "threadmark-recording", events }, window.origin);
  }
}
