// The editor lives in the outer preview. No callbacks, services or project modules run here.
const paths = { Check: "M5 12.5L10 17.5L19 7", Add: "M12 5V19M5 12H19", ArrowRight: "M5 12H19M13 18L19 12L13 6" };
const callbacks = { auto: "Log and sync changes", log: "Log only", true: "Return true", false: "Return false", off: "Unset" };
function element(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function dropdown(id, names, current, change) {
  const select = element("select", { id, className: "field" }, ...Object.entries(names).map(([value, label]) => element("option", { value }, label)));
  select.value = current;
  select.onchange = () => change(select.value);
  return select;
}

function structuredInput({ name, kind }, value, change) {
  const array = kind === "array";
  const field = element("textarea", {
    id: "c-" + name, className: "field mono", spellcheck: false, placeholder: array ? "[]" : "{}",
    value: value == null ? "" : JSON.stringify(value, null, 2),
  });
  const error = element("small", { id: field.id + "-error", className: "field-error" });
  error.setAttribute("role", "status");
  field.setAttribute("aria-describedby", error.id);
  // Keep an unfinished edit in the field. Only valid JSON of the right type reaches React.
  field.oninput = () => {
    let next;
    try {
      if (field.value.trim()) {
        next = JSON.parse(field.value, (key, item) => {
          if (/^\$(?:fn|icon|component|html|target|list|package|element|map|image)$/.test(key) || ["__proto__", "constructor", "prototype"].includes(key)) throw Error();
          return item;
        });
        if (!next || typeof next !== "object" || Array.isArray(next) !== array) throw Error();
      }
    } catch {
      field.setAttribute("aria-invalid", "true");
      error.textContent = "Enter a valid JSON " + kind + ". The preview keeps the last valid value.";
      return;
    }
    field.removeAttribute("aria-invalid");
    error.textContent = "";
    change(next);
  };
  return element("div", {}, field, error);
}

export function extraControl(control, value, change) {
  const { kind, name, asComponent, required } = control;
  const id = "c-" + name;
  let input;
  if (kind === "array" || kind === "object") input = structuredInput(control, value, change);
  else if (kind === "color") {
    const text = element("input", { id, className: "field", type: "text", value: value ?? "", placeholder: "#035d47" });
    const picker = element("input", { type: "color", className: "field", value: /^#[\da-f]{6}$/i.test(value) ? value : "#035d47" });
    picker.setAttribute("aria-label", "Pick " + name);
    text.oninput = () => { if (/^#[\da-f]{6}$/i.test(text.value)) picker.value = text.value; change(text.value); };
    picker.oninput = () => { text.value = picker.value; change(picker.value); };
    input = element("div", { className: "paint" }, picker, text);
  } else if (kind === "icon") {
    const choices = { ...(!required && { none: "None" }), Check: "Check", Add: "Add", ArrowRight: "Arrow right" };
    if (value && !value.shape) choices.original = "From code";
    input = dropdown(id, choices, value?.shape || (value ? "original" : "none"), (shape) => {
      change(shape === "none" ? undefined : shape === "original" ? value : { $icon: true, shape, path: paths[shape], asComponent: Boolean(asComponent) });
    });
  } else if (kind === "function") {
    input = dropdown(id, callbacks, value?.$fn ? value.mode || "auto" : "off",
      (mode) => change(mode === "off" ? undefined : { $fn: true, mode }));
  } else return null;
  return element("div", { className: "row" }, element("label", { htmlFor: id }, name), input);
}

// Named snapshots are local to a checkout, source file and export. A browser
// denying storage still allows switching between variants during this visit.
const memory = new Map();
function read(key) {
  if (memory.has(key)) return memory.get(key);
  try {
    const entries = JSON.parse(localStorage.getItem(key) || "[]");
    return new Map(entries.filter(([name, state]) => typeof name === "string" && state?.args && typeof state.args === "object" && !Array.isArray(state.args)));
  } catch { return new Map(); }
}
function write(key, entries) {
  try {
    if (entries.size) localStorage.setItem(key, JSON.stringify([...entries]));
    else localStorage.removeItem(key);
    memory.delete(key);
    return true;
  } catch { memory.set(key, entries); return false; }
}

export function variants(container, projectId, component, capture, restore, onSave = () => {}, source = {}) {
  const key = "threadmark:variants:v1:" + JSON.stringify([projectId, component.file, component.name]);
  const entries = read(key);
  const select = element("select", { className: "field", id: "variant" });
  select.setAttribute("aria-label", "Saved variants");
  const input = element("input", { className: "field", placeholder: "Variant name", maxLength: 80 });
  input.setAttribute("aria-label", "Variant name");
  const action = (text, onclick) => element("button", { type: "button", className: "btn", onclick }, text);
  const note = element("div", { className: "muted" });
  note.setAttribute("role", "status");
  const store = (message) => {
    const saved = write(key, entries);
    note.textContent = saved ? message : message + " Storage unavailable. Changes last for this visit.";
  };
  function choose(name) {
    refresh(name);
    note.textContent = "";
    restore(entries.get(name));
  }
  function refresh(name) {
    select.replaceChildren(element("option", { value: "" }, "Default"), ...[...entries.keys()].map((value) => element("option", { value }, value)));
    select.value = name;
    input.value = name;
    remove.hidden = !name;
    exports.hidden = !name;
    review.replaceChildren();
    remove.textContent = "Delete";
    save.textContent = name ? "Update" : "Save";
  }
  const save = action("Save", () => {
    const name = input.value.trim();
    if (!name) { note.textContent = "Name this variant first."; input.focus(); return; }
    if (name !== select.value && entries.has(name)) { note.textContent = "Select that variant to update it, or use another name."; return; }
    const state = capture();
    if (!state) { note.textContent = "Correct invalid fields before saving."; return; }
    onSave();
    entries.set(name, structuredClone(state));
    store("Saved “" + name + "”.");
    refresh(name);
  });
  const remove = action("Delete", () => {
    if (remove.textContent === "Delete") { remove.textContent = "Confirm delete"; return; }
    entries.delete(select.value);
    choose("");
    store("Variant deleted.");
    select.focus();
  });
  const reset = action("Reset", () => choose(select.value));
  select.onchange = () => choose(select.value);
  input.oninput = () => {
    save.textContent = select.value && input.value.trim() === select.value ? "Update" : "Save";
    remove.textContent = "Delete";
  };
  input.onkeydown = (event) => { if (event.key === "Enter" && !event.isComposing) save.click(); };
  const review = element("div", { className: "story-review" });
  const download = action("Export JSON", () => {
    const items = [...entries].map(([variant, state]) => ({ name: component.name, file: component.file, story: source.story || "", variant, state }));
    const blob = new Blob([JSON.stringify({ format: "threadmark.variants/1", items }, null, 2)], { type: "application/json" });
    const link = element("a", { href: URL.createObjectURL(blob), download: component.name + ".variants.json" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  });
  async function requestStory(payload, confirm) {
    const response = await fetch("write-story", { method: "POST", headers: { "Content-Type": "application/json", "X-Threadmark": source.token },
      body: JSON.stringify({ ...payload, confirm }) });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "Could not create the story.");
    return result;
  }
  const story = action("Save as story", () => reviewStory("threadmark"));
  async function reviewStory(format) {
    const variant = select.value;
    const payload = { library: source.library, index: source.index, variant, args: entries.get(variant).args, format };
    review.replaceChildren();
    try {
      const result = await requestStory(payload);
      if (variant !== select.value || payload.args !== entries.get(variant)?.args) return;
      const create = action("Create story", async () => {
        create.disabled = true;
        try {
          await requestStory(payload, result.digest);
          review.replaceChildren();
          note.textContent = "Created " + result.file + ". Restart the preview" +
            (format === "csf" ? " with --storybook" : "") + " to see it under Stories.";
        } catch (error) { note.textContent = error.message; create.disabled = false; }
      });
      review.replaceChildren(element("strong", {}, result.file), element("p", { className:"muted" }, "Only saved props are included. Check the code for private data and runtime dependencies."),
        element("pre", { className: "mono" }, result.code), create, action("Cancel", () => review.replaceChildren()),
        format === "csf" ? action("Use Threadmark", () => reviewStory("threadmark")) : action("Use Storybook CSF", () => reviewStory("csf")));
    } catch (error) { note.textContent = error.message; }
  }
  const exports = element("div", { className: "variant-row" }, download);
  if (source.token) exports.append(story);
  container.replaceChildren(element("div", { className: "variant-row" }, select, reset),
    element("div", { className: "variant-row" }, input, save), exports, review, remove, note);
  refresh("");
  return () => { refresh(""); note.textContent = ""; };
}

// Only share changed, editable scalar controls. App models, providers, callbacks,
// render descriptors and runtime values remain in the checkout.
const safeField = key => /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(key)
  && !/(^on|^ref$|^key$|html|prototype|constructor|secret|password|credential|token|authorization|cookie|^src|href|^action|url)/i.test(key);
const scalar = value => typeof value === "boolean" || Number.isFinite(value) ||
  (typeof value === "string" && value.length <= 512 && !/(?:https?:|javascript:|data:|bearer\s|\bsb_secret_|\beyJ[\w-]+\.)/i.test(value));

export function sharedState(component, defaults, locked, initial, state, story, applied) {
  const keys = new Set([...component.controls.map(item => item.name), ...Object.keys(component.options),
    ...Object.keys(component.flags), ...Object.keys(defaults)]);
  const editable = key => keys.has(key) && safeField(key) && !locked.includes(key);
  const parent = chain => chain ? JSON.stringify(chain.map(({ name, slot }) => [name, slot])) : "";
  if (applied) {
    if (applied.story !== story) throw Error("Select the same story on the canvas first.");
    const place = component.inside.find(chain => parent(chain) === applied.parent);
    if (applied.parent && !place) throw Error("This parent is unavailable in the current checkout.");
    const args = { ...initial };
    for (const [key,value] of Object.entries(applied.args)) {
      if (!editable(key) || (value !== null && !scalar(value))) throw Error("These controls no longer match the component.");
      if (value === null) delete args[key]; else args[key] = value;
    }
    return { ...applied, args, parent: place?.map(({name,slot}) => [name,slot]) ?? null };
  }
  const args = {};
  let skipped = 0;
  for (const key of new Set([...Object.keys(initial), ...Object.keys(state.args)])) {
    const value = state.args[key];
    if (Object.is(value, initial[key])) continue;
    if (!editable(key) || (value !== undefined && !scalar(value))) { skipped++; continue; }
    args[key] = value ?? null;
  }
  return { settings: { args, width: state.width, dotted: state.dotted, background: state.background,
    parent: state.parent ? JSON.stringify(state.parent) : "", story }, skipped };
}
