// Only imported by a selected story, never by the automatic renderer.

const array = item => item ? [item].flat() : [];
const message = error => String(error?.message || error).split("\n")[0].slice(0, 240);

// Threadmark runs native stories on every framework. Plain CSF can also
// use this runner when the project has no portable Storybook renderer.
function localStory({React, createRoot, flushSync, mount}, project, meta, story, info) {
  const layers = [project, meta, story];
  const merge = key => Object.assign({}, ...layers.map(layer => layer[key]));
  const args = merge("args"), argTypes = merge("argTypes"), parameters = merge("parameters");
  const render = typeof story === "function" ? story : story.render ?? meta.render ?? project.render;
  const decorators = [...layers].reverse().flatMap(layer => array(layer.decorators));
  const play = story.play ?? meta.play;
  const cleanup = [];
  let root, dispose;
  async function clear() {
    const previous = dispose;
    dispose = undefined;
    await previous?.();
    for (const fn of cleanup.splice(0).reverse()) await fn();
  }
  addEventListener("pagehide", clear, { once: true });
  async function run({ canvasElement, args: values, abortSignal, step }) {
    await clear();
    const mapped = Object.fromEntries(Object.entries(values).map(([key, value]) => {
      const mapping = argTypes[key]?.mapping;
      return [key, mapping && Object.hasOwn(mapping, value) ? mapping[value] : value];
    }));
    const context = { args: mapped, initialArgs: args, argTypes, parameters, component: meta.component,
      globals: { ...project.initialGlobals, ...merge("globals") }, title: info.title, name: info.name,
      viewMode: "story", canvasElement, abortSignal, loaded: {} };
    context.step = (label, fn) => step(label, () => fn(context));
    for (const layer of layers) Object.assign(context.loaded, ...await Promise.all(array(layer.loaders).map(fn => fn(context))));
    for (const fn of layers.flatMap(layer => array(layer.beforeEach))) {
      const dispose = await fn(context);
      if (typeof dispose === "function") cleanup.push(dispose);
    }
    const draw = (index, state) => {
      if (index < 0) return render ? render(state.args, state) : mount ? { props: state.args } : React.createElement(meta.component, state.args);
      const next = (updates = {}) => draw(index - 1, { ...state, ...updates, args: { ...state.args, ...updates.args } });
      return decorators[index](next, state);
    };
    function Story() { return draw(decorators.length - 1, context); }
    context.mount = async ui => {
      if (mount) {
        const output = await (ui ?? Story());
        if (abortSignal.aborted) return;
        await dispose?.();
        canvasElement.replaceChildren();
        dispose = await mount(canvasElement, output, context);
        return;
      }
      root ??= createRoot(canvasElement);
      flushSync(() => root.render(ui ?? React.createElement(Story)));
    };
    if (!abortSignal.aborted) await context.mount();
    if (!abortSignal.aborted) await play?.(context);
    for (const fn of layers.flatMap(layer => array(layer.afterEach)).reverse()) await fn(context);
  }
  return { args, argTypes, parameters, play, run };
}

export async function prepare({ renderer, project, stories, info, mocks, ...adapter }) {
  const source = stories[info.export];
  const meta = stories.default?._tag === "Meta" ? stories.default.input : stories.default;
  const story = source?._tag === "Story" ? source.input : source;
  if (!meta?.component || !story) throw Error("Restart the preview to refresh the story index.");
  const preview = project.default ?? project;
  const annotations = preview._tag === "Preview" ? preview.composed : preview;
  let step;
  const config = renderer && preview._tag !== "Preview" ? renderer.setProjectAnnotations(annotations) : annotations;
  const composed = renderer
    ? renderer.composeStory(story, { ...meta, title: meta.title ?? info.title }, { runStep: (name, play) => step(name, play) }, info.export)
    : localStory(adapter, annotations, meta, story, info);
  if (typeof composed.run !== "function") throw Error("Update @storybook/react to a version with portable story run support.");
  const handlers = composed.parameters?.msw;
  if (handlers && !mocks) throw Error("Install msw in your project to use network mocks.");
  const network = handlers ? await mocks() : null;
  network?.applyRequestHandlers(handlers);
  const cleanup = await config.beforeAll?.();
  if (typeof cleanup === "function") addEventListener("pagehide", cleanup, { once: true });

  const storyControls = Object.entries(composed.argTypes || {}).flatMap(([name, type]) => {
    if (type?.control === false) return [{ name, hidden: true }];
    const choices = type?.options;
    return Array.isArray(choices) && choices.length && choices.every(value => ["string", "number", "boolean"].includes(typeof value))
      ? [{ name, choices }] : [];
  });
  const play = !!(story.play || meta.play || composed.play);
  let controller, resume, debug = false, pending = Promise.resolve();
  function action(command) {
    debug = command !== "continue";
    resume?.();
  }
  addEventListener("pagehide", () => { controller?.abort(); resume?.(); }, { once: true });
  function run(canvasElement, args, tell, debugging) {
    controller?.abort();
    resume?.();
    controller = new AbortController();
    const { signal } = controller;
    const execute = async () => {
      if (signal.aborted) return;
      debug = debugging;
      const steps = [];
      const publish = status => {
        if (!signal.aborted) tell({ type: "interaction", interaction: { status, play, steps } });
      };
      step = async (label, fn) => {
        if (signal.aborted) return;
        const item = { label: String(label).slice(0, 140), status: "running" };
        steps.push(item);
        if (debug) {
          item.status = "paused";
          publish("paused");
          await new Promise(resolve => { resume = resolve; });
          resume = null;
          if (signal.aborted) return;
          item.status = "running";
        }
        publish("running");
        try {
          const result = await fn();
          item.status = "passed";
          publish("running");
          return result;
        } catch (error) {
          item.status = "failed";
          throw error;
        }
      };
      publish("running");
      try {
        network?.applyRequestHandlers(handlers);
        const context = { canvasElement, args, abortSignal: signal };
        if (!renderer) context.step = step;
        await composed.run(context);
        publish("passed");
      } catch (error) {
        if (!signal.aborted) {
          publish("failed");
          throw Error(message(error));
        }
      }
    };
    pending = pending.catch(() => {}).then(execute);
    return pending;
  }
  return { info, storyControls, setup: { getPreviewProps: () => composed.args }, storyRunner: { run, action, play } };
}
