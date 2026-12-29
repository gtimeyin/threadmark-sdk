import { splitArgs } from "virtual:threadmark-preview/args";

// One frame owns one renderer. Never send component instances or application
// code across the frame boundary. Serialize rapid edits and dispose old mounts.
export async function startNative(fields, load, loadStory) {
  const tell = (message) => parent.postMessage({ from: "threadmark-preview", ...message }, location.origin);
  const box = document.getElementById("threadmark-preview");
  const target = document.createElement("div");
  target.dataset.threadmarkTarget = "";
  box.append(target);
  Object.assign(document.body.style, { margin: 0, background: "transparent" });
  Object.assign(box.style, {
    minHeight: "100vh",
    boxSizing: "border-box",
    display: "grid",
    placeItems: "center",
    padding: "32px",
  });
  let dispose,
    revision = 0,
    pending = Promise.resolve(),
    failed = false;
  const error = (problem) => {
    failed = true;
    tell({
      type: "error",
      message: String(problem?.message || problem)
        .split("\n")[0]
        .slice(0, 240),
    });
  };
  addEventListener("error", (event) => error(event.error || event.message));
  addEventListener("unhandledrejection", (event) => error(event.reason));
  addEventListener("submit", (event) => event.preventDefault(), true);
  addEventListener(
    "click",
    (event) => {
      const link = event.composedPath().find((item) => item.matches?.("a[href]"));
      if (link) {
        event.preventDefault();
        tell({ type: "event", text: "Link to " + link.getAttribute("href") });
      }
    },
    true,
  );
  const visible = (root) =>
    [...root.children].some((node) => {
      if (node.matches("script,style,template,link")) return false;
      if (node.shadowRoot) return visible(node.shadowRoot);
      const rect = node.getBoundingClientRect();
      return (
        (rect.width > 1 &&
          rect.height > 1 &&
          node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) ||
        visible(node)
      );
    });
  try {
    const mount = await load(error);
    const { setup, storyControls, storyRunner } = (await loadStory?.(mount)) ?? {};
    const defaults = {},
      runtime = {};
    splitArgs(setup?.getPreviewProps(), defaults, runtime);
    addEventListener("message", ({ source, origin, data }) => {
      if (source !== parent || origin !== location.origin || data?.to !== "threadmark-preview") return;
      if (data.action) return storyRunner?.action(data.action);
      if (!data.args) return;
      const id = ++revision;
      const render = async () => {
        if (id !== revision) return;
        failed = false;
        if (storyRunner) {
          await storyRunner.run(target, { ...data.args, ...runtime }, tell, data.debug === true);
        } else {
          const previous = dispose;
          dispose = null;
          await previous?.();
          target.replaceChildren();
          const props = Object.fromEntries(
            fields.filter((name) => Object.hasOwn(data.args, name)).map((name) => [name, data.args[name]]),
          );
          dispose = await mount(target, props);
        }
      };
      // The story runner handles cancellation, including a paused play.
      pending = (storyRunner ? render() : pending.then(render))
        .then(async () => {
          for (let attempt = 0; attempt < 12; attempt++) {
            await new Promise((done) => setTimeout(done, 100));
            if (id !== revision || failed) return;
            if (visible(target)) return tell({ type: "ok" });
          }
          tell({ type: "empty" });
        })
        .catch((problem) => {
          if (id === revision) error(problem);
        });
    });
    addEventListener(
      "pagehide",
      () => {
        revision++;
        dispose?.();
      },
      { once: true },
    );
    tell({ type: "ready", defaults, locked: Object.keys(runtime), storyControls, play: storyRunner?.play });
  } catch (problem) {
    error(problem);
  }
}

// Accept a DOM result, a Lit template or the framework's component/props form.
// A broken custom render must never fall back to an automatic success.
export function storyMount(mount, renderLit) {
  return (target, output, context) => {
    if (output instanceof Node || typeof output === "string") {
      target.append(output);
      return () => target.replaceChildren();
    }
    if (output?._$litType$ && renderLit) {
      renderLit(output, target);
      return () => renderLit(null, target);
    }
    if (!output || typeof output !== "object") throw Error("Expected a component, props or DOM node from the story.");
    const custom = output.template || output.render || output.setup || output.__v_isVNode;
    if (!custom && !output.props && !output.Component && !output.component)
      throw Error("Unsupported story render result.");
    return mount(target, output.props ?? context.args, output);
  };
}

export function vueRenderer({ createApp, h }, Component, report) {
  return (target, { children, ...props }, story) => {
    const custom = story?.template || story?.render || story?.setup;
    const app = createApp(
      custom
        ? story
        : {
            render: () =>
              story?.__v_isVNode
                ? story
                : h(
                    story?.component ?? Component,
                    props,
                    children == null ? undefined : { default: () => String(children) },
                  ),
          },
    );
    app.config.errorHandler = report;
    app.mount(target);
    return () => app.unmount();
  };
}

export function svelteRenderer({ mount, unmount, createRawSnippet }, Component) {
  return (target, { children, ...props }, story) => {
    if (story?.template || story?.render || story?.setup)
      throw Error("Return { Component, props } from a Svelte story.");
    if (children != null) {
      // Svelte snippets produce markup. Escape controls as text first.
      const span = document.createElement("span");
      span.textContent = String(children);
      props.children = createRawSnippet(() => ({ render: () => span.outerHTML }));
      props.$$slots = { default: true };
    }
    const instance = mount(story?.Component ?? story?.component ?? Component, { target, props });
    return () => unmount(instance);
  };
}

export async function angularRenderer(core, platform, Component, selector) {
  const application = await platform.createApplication({ providers: [core.provideZonelessChangeDetection()] });
  addEventListener("pagehide", () => application.destroy(), { once: true });
  return (target, { children, ...args }, story) => {
    let type = story?.component ?? Component;
    if (story?.template) {
      const Wrapper = class {};
      core.Component({
        standalone: true,
        imports: [type, ...(story.moduleMetadata?.imports ?? [])],
        template: story.template,
      })(Wrapper);
      type = Wrapper;
    }
    const hostElement = document.createElement(selector);
    target.append(hostElement);
    const ref = core.createComponent(type, {
      hostElement,
      environmentInjector: application.injector,
      projectableNodes: children == null ? [] : [[document.createTextNode(String(children))]],
    });
    try {
      if (story?.template) Object.assign(ref.instance, args);
      else for (const [name, value] of Object.entries(args)) ref.setInput(name, value);
      application.attachView(ref.hostView);
      ref.changeDetectorRef.detectChanges();
    } catch (error) {
      ref.destroy();
      throw error;
    }
    return () => {
      if (!ref.hostView.destroyed) ref.destroy();
    };
  };
}

export function elementRenderer(tag, fields) {
  if (!customElements.get(tag)) throw Error("The module did not register <" + tag + ">.");
  return async (target, args, story) => {
    if (story?.template || story?.render || story?.setup)
      throw Error("Return a DOM node or a Lit template from a Web Component story.");
    const el = document.createElement(tag);
    for (const { name, attribute } of fields) {
      if (!Object.hasOwn(args, name)) continue;
      const value = args[name];
      if (name === "children") el.textContent = String(value);
      else if (!attribute && name in el) el[name] = value;
      else if (value !== false && value != null) el.setAttribute(name, value === true ? "" : String(value));
    }
    target.append(el);
    await el.updateComplete;
    return () => el.remove();
  };
}
