import { node, button } from "./workspace.js";

export function docs(panel, component, code, exampleCode, open) {
  const { summary, props } = component.docs;
  const body = node("div", "documentation");
  const usage = component.uses + (component.uses === 1 ? " use in " : " uses in ") + component.files + (component.files === 1 ? " file" : " files");
  body.append(node("h2", "", "Documentation"), node("p", "muted", [summary, usage].filter(Boolean).join(" · ")));
  const example = (label, snippet, source) => {
    const block = node("section", "snippet");
    const actions = node("div", "group");
    const copy = button(component.framework ? "Copy markup" : "Copy JSX", async () => {
      try { await navigator.clipboard.writeText(snippet); copy.textContent = "Copied"; }
      catch { copy.textContent = "Select the code to copy"; }
    });
    actions.append(node("strong", "", label), button("Open in canvas", () => open(source)), copy);
    block.append(actions, node("pre", "mono", snippet));
    body.append(block);
  };
  example("Current example", code);
  body.append(node("h3", "", "Props · " + props.length));
  if (props.length) {
    const table = node("table", "props");
    const header = table.createTHead().insertRow();
    for (const label of ["Prop", "Type", "Presence", "Default"]) header.append(node("th", "", label));
    const rows = table.createTBody();
    for (const prop of props) {
      const row = rows.insertRow();
      const name = node("th", "", prop.name);
      name.scope = "row";
      if (prop.description) name.append(node("span", "muted", prop.description));
      row.append(name, node("td", "mono", prop.type), node("td", "", prop.status), node("td", "mono", JSON.stringify(prop.default) ?? "—"));
    }
    body.append(table);
    if (props.some(prop => prop.status === "Inferred")) body.append(node("p", "muted", "Inferred props come from the implementation or its uses. Their required status is unknown."));
  } else body.append(node("p", "muted", "No props found in the source or its uses."));
  if (component.docs.usages.length) {
    body.append(node("h3", "", "Usage examples"), node("p", "muted", "From this project. The canvas substitutes samples for dynamic values."));
    for (const { file, line, source, index } of component.docs.usages) {
      const preset = component.examples[index];
      example(file + " · L" + line + (source ? "" : " · Simplified"), source || (preset ? exampleCode(preset) : code), preset);
    }
  }
  panel.replaceChildren(body);
}

// Keep screenshots out of localStorage. Blocked storage in embedded previews
// still allows a comparison or a library download during the current visit.
const volatile = new Map();
let db;
export async function storage(key, value) {
  const writing = arguments.length > 1;
  if (!writing && volatile.has(key)) return { value: volatile.get(key), temporary: true };
  try {
    db ??= await new Promise((resolve, reject) => {
      const request = indexedDB.open("threadmark:preview", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("snapshots");
      request.onerror = request.onblocked = reject;
      request.onsuccess = () => resolve(request.result);
    });
    const result = await new Promise((resolve, reject) => {
      const tx = db.transaction("snapshots", writing ? "readwrite" : "readonly");
      const store = tx.objectStore("snapshots");
      const request = !writing ? store.get(key) : value === null ? store.delete(key) : store.put(value, key);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = reject;
    });
    volatile.delete(key);
    return { value: writing ? value : result };
  } catch {
    if (writing) volatile.set(key, value);
    return { value: volatile.get(key), temporary: true };
  }
}

// The app and its portals live in the child document. Run both engines there
// to use that window's DOM prototypes, styles, fonts and viewport.
const engines = new WeakMap();
function load(doc, file) {
  if (!engines.has(doc)) engines.set(doc, new Map());
  const loaded = engines.get(doc);
  if (!loaded.has(file)) loaded.set(file, new Promise((resolve, reject) => {
    const script = doc.createElement("script");
    script.src = new URL(file, location.href).href;
    script.onload = resolve;
    script.onerror = () => { loaded.delete(file); reject(new Error("Couldn’t load the local check. Restart the preview and retry.")); };
    doc.head.append(script);
  }));
  return loaded.get(file);
}

function ready(frame) {
  if (document.body.dataset.state !== "ok" || !frame.contentDocument?.body) throw new Error("Wait for the canvas to render and try again.");
  return frame.contentDocument;
}

const scans = new WeakMap();
// The interactive inspector and the CLI use the same rules and DOM scope.
export async function scanAccessibility(frame, active = () => true) {
  const doc = ready(frame);
  await load(doc, "axe.js");
  // Queue the whole measurement, including cleanup, when controls change
  // while a previous scan is running. Never override a project background.
  const pending = Promise.resolve(scans.get(doc)).catch(() => {}).then(async () => {
    if (!active() || ready(frame) !== doc) return;
    const paper = doc.documentElement.style;
    const grid = "--threadmark-canvas-grid";
    const dotted = paper.backgroundImage.startsWith("var(" + grid + ",") && !paper.getPropertyValue(grid);
    if (dotted) paper.setProperty(grid, "none");
    try {
      return await doc.defaultView.axe.run(doc.body, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        iframes: false,
      });
    } finally {
      if (dotted) paper.removeProperty(grid);
    }
  });
  scans.set(doc, pending);
  return pending;
}

export async function accessibility(panel, frame) {
  const body = node("div", "accessibility");
  const status = node("p", "review-status", "Checking the canvas…");
  status.setAttribute("role", "status");
  const run = button("Run again", () => accessibility(panel, frame));
  run.disabled = true;
  body.append(node("h2", "", "Accessibility"), node("p", "muted", "Automated WCAG A and AA checks use the selected background without the dot grid. Test keyboard navigation and screen readers separately."), run, status);
  panel.replaceChildren(body);
  try {
    const result = await scanAccessibility(frame, () => body.isConnected);
    if (!result || !body.isConnected) return;
    status.textContent = result.violations.length + " failed · " + result.incomplete.length + " need review · " + result.passes.length + " passed";
    for (const [label, findings] of [["Violations", result.violations], ["Needs manual review", result.incomplete]]) {
      if (!findings.length) continue;
      body.append(node("h3", "", label));
      for (const finding of findings) {
        const rule = node("details", "finding");
        rule.open = findings === result.violations;
        rule.append(node("summary", "", finding.help + " · " + finding.nodes.length),
          node("p", "muted", [finding.id, finding.impact, ...finding.tags.filter(t => /^wcag\d{3,}$/.test(t))].filter(Boolean).join(" · ")));
        for (const item of finding.nodes) rule.append(node("code", "mono", item.target.join(" → ")), node("p", "", item.failureSummary || finding.description));
        body.append(rule);
      }
    }
    body.append(node("small", "muted", "axe-core " + result.testEngine.version + " · Nested frames excluded"));
  } catch (error) { status.textContent = "Check unavailable. " + error.message; }
  finally { run.disabled = false; }
}

const warmed = new WeakSet();
export async function capture(frame, { share = false, design = false } = {}) {
  const doc = ready(frame);
  const view = doc.defaultView;
  const width = view.innerWidth, height = view.innerHeight;
  if (!width || !height || width * height > 12_000_000) throw new Error("Choose a smaller canvas for capture.");
  await Promise.all([load(doc, "capture.js"), doc.fonts.ready]);
  const privateFields = "input[type=password], [data-threadmark-sensitive], [data-threadmark-ignore]";
  const redacted = share ? privateFields + ", input, select, textarea, [contenteditable], video, object, embed, iframe" : privateFields;
  const render = () => view.modernScreenshot.domToCanvas(doc.body, {
    width, height, scale: 1, timeout: 5000,
    backgroundColor: view.getComputedStyle(doc.documentElement).backgroundColor,
    style: { overflow: "hidden" },
    // Embedded documents and videos can become ordinary DOM or canvas
    // nodes during cloning. Exclude them before they lose their identity.
    filter: el => !el.matches?.("script, style, vite-error-overlay") &&
      !(share && el.matches?.("iframe, video, object, embed")) &&
      !el.matches?.("[data-threadmark-sensitive], [data-threadmark-ignore]"),
    fetch: { requestInit: { mode: "same-origin", redirect: "error", credentials: "omit" } },
    onCloneNode: clone => {
      // The serializer strips root margins, reinstating the browser's default
      // 8px body inset. Align the design crop with the measured preview.
      if (design) clone.style.setProperty("margin", "0", "important");
      // A select's current option is a DOM property, not an HTML attribute.
      const live = doc.body.querySelectorAll("select");
      clone.querySelectorAll("select").forEach((select, i) => {
        for (const option of select.options) option.toggleAttribute("selected", Boolean(live[i]?.options[option.index]?.selected));
      });
      for (const el of clone.querySelectorAll(redacted)) el.style.setProperty("opacity", "0", "important");
    },
  });
  // Sample looping indicators at a fixed point. Restore playback even if
  // capture fails. Never change the component's stylesheet or animation rules.
  const loops = doc.getAnimations().filter(a => a.playState === "running" && a.effect?.getTiming().iterations === Infinity);
  const times = loops.map(a => a.currentTime);
  let canvas;
  try {
    for (const animation of loops) { animation.pause(); animation.currentTime = 0; }
    // Chromium resolves native select text metrics on the first SVG paint.
    if (doc.querySelector("select") && !warmed.has(doc)) { await render(); warmed.add(doc); }
    canvas = await render();
  } finally {
    loops.forEach((animation, i) => {
      if (animation.playState !== "idle") { animation.currentTime = times[i]; animation.play(); }
    });
  }
  if (ready(frame) !== doc || width !== view.innerWidth || height !== view.innerHeight) throw new Error("The canvas changed during capture. Try again.");
  const png = canvas.toDataURL("image/png");
  if (!png.startsWith("data:image/png;base64,")) throw new Error("This canvas could not be captured.");
  return { width, height, png, date: Date.now() };
}

export function pixelDiff(before, after) {
  if (before.length !== after.length || before.length % 4) throw new Error("Pixel buffers must have matching RGBA dimensions.");
  let count = 0;
  const mask = new Uint8ClampedArray(before.length);
  for (let i = 0; i < before.length; i += 4) {
    if (before[i] === after[i] && before[i + 1] === after[i + 1] && before[i + 2] === after[i + 2] && before[i + 3] === after[i + 3]) continue;
    count++;
    mask[i] = 244;
    mask[i + 1] = 58;
    mask[i + 2] = 101;
    mask[i + 3] = 255;
  }
  return { count, mask };
}

export function figure(label, png) {
  const container = node("figure");
  const image = node("img");
  image.src = png;
  image.alt = label;
  container.append(image, node("figcaption", "muted", label));
  return container;
}

async function pixels({ width, height, png }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const image = new Image();
  image.src = png;
  await image.decode();
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, width, height).data;
}

export async function visual(panel, frame, identity) {
  const key = JSON.stringify(["pixels:1", ...identity]);
  const section = node("section", "visual");
  const status = node("p", "pixel-status");
  status.setAttribute("role", "status");
  const actions = node("div", "group");
  const images = node("div", "captures");
  section.append(node("h2", "", "Visual comparison"), node("p", "muted", "Compare text, images and color in this viewport. Screenshots stay in this browser. The canvas grid is excluded."), actions, status, images);
  panel.prepend(section);
  const draw = async () => {
    const { value: baseline, temporary } = await storage(key);
    if (!section.isConnected) return;
    actions.replaceChildren();
    images.replaceChildren();
    const take = async () => {
      status.textContent = "Capturing canvas…";
      for (const item of actions.children) item.disabled = true;
      try { return await capture(frame); }
      finally { for (const item of actions.children) item.disabled = false; }
    };
    const error = err => { status.textContent = "Comparison unavailable. " + err.message; };
    const save = button(baseline ? "Replace screenshot" : "Save screenshot", async () => {
      if (baseline && save.textContent !== "Confirm overwrite") { save.textContent = "Confirm overwrite"; return; }
      try {
        const current = await take();
        if (!section.isConnected) return;
        await storage(key, current);
        await draw();
      } catch (err) { error(err); }
    }, true);
    actions.append(save);
    if (!baseline) { status.textContent = "No screenshot saved for this variant and width."; return; }
    actions.append(button("Compare pixels", draw), button("Delete screenshot", async event => {
      const item = event.currentTarget;
      if (item.textContent !== "Confirm removal") { item.textContent = "Confirm removal"; return; }
      const removed = await storage(key, null);
      if (removed.temporary && !temporary) { status.textContent = "Couldn’t delete the stored screenshot."; return; }
      await draw();
    }));
    try {
      const current = await take();
      const { width, height } = current;
      const stamp = new Date(baseline.date).toLocaleString() + (temporary ? " · This visit only" : "");
      images.append(figure("Baseline · " + baseline.width + " × " + baseline.height, baseline.png), figure("Current · " + width + " × " + height, current.png));
      if (baseline.width !== width || baseline.height !== height) {
        status.textContent = "Canvas size changed. Restore the baseline dimensions to compare. " + stamp;
        return;
      }
      const { count, mask } = pixelDiff(await pixels(baseline), await pixels(current));
      const percent = count / (width * height) * 100;
      status.textContent = (count ? count.toLocaleString() + " changed pixels (" + (percent < 0.01 ? "<0.01" : percent.toFixed(2)) + "%)" : "Pixel match") + " · " + stamp;
      if (count) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").putImageData(new ImageData(mask, width, height), 0, 0);
        images.append(figure("Changed pixels", canvas.toDataURL()));
      }
    } catch (err) { error(err); }
  };
  await draw();
}
