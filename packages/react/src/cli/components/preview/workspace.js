// Local-only review tools. The project iframe is same-origin. Never copy
// component props, text, form values or markup into a comparison baseline.
export const node = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
};
export const button = (title, action, primary = false) => {
  const item = node("button", primary ? "btn primary" : "btn", title);
  item.type = "button";
  item.onclick = action;
  return item;
};

export function componentMap(container, current, navigate) {
  const { consumers, children } = current.relations;
  const column = (label, entries, side) => {
    const group = node("section", "branch " + side);
    group.append(node("h3", "", label + " · " + entries.length));
    for (const entry of entries) {
      const card = node(entry.name ? "button" : "div", "map-node");
      if (entry.name) {
        card.type = "button";
        card.onclick = () => navigate(entry);
      }
      const file = entry.file.split("/").pop();
      const count = entry.count + (entry.count === 1 ? " use" : " uses");
      const title = node("strong", "", entry.name || file);
      title.append(node("span", "", entry.name ? " ↗" : ""));
      card.append(title, node("small", "", count + (entry.lines?.length ? " · L" + entry.lines.join(", ") : "")));
      card.title = entry.file;
      card.append(node("code", "", entry.file));
      group.append(card);
    }
    if (!entries.length) group.append(node("p", "muted", side === "in" ? "No recorded uses." : "No shared children found."));
    return group;
  };
  const graph = node("div", "component-graph");
  const center = node("div", "map-node origin");
  center.append(node("strong", "", current.name), node("small", "", current.uses + (current.uses === 1 ? " use" : " uses")));
  const lines = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  lines.setAttribute("aria-hidden", "true");
  graph.append(lines, column("Used in", consumers, "in"), center, column("Renders", children, "out"));
  container.replaceChildren(node("h2", "", "Component map"), node("p", "muted", "See where this component is used and which shared components it renders."), graph);
  // Connect actual card centers, including wrapped paths and late font loads.
  const observer = new ResizeObserver(() => {
    lines.replaceChildren();
    if (!lines.clientWidth) return;
    const box = graph.getBoundingClientRect(), anchor = center.getBoundingClientRect();
    for (const card of graph.querySelectorAll(".branch .map-node")) {
      const rect = card.getBoundingClientRect();
      const left = rect.x < anchor.x;
      const x = (left ? rect.right : rect.left) - box.x, y = rect.y + rect.height / 2 - box.y;
      const end = (left ? anchor.left : anchor.right) - box.x, middle = (end + x) / 2;
      const to = anchor.y + anchor.height / 2 - box.y;
      const path = document.createElementNS(lines.namespaceURI, "path");
      path.setAttribute("d", `M${x} ${y} C${middle} ${y},${middle} ${to},${end} ${to}`);
      lines.append(path);
    }
  });
  observer.observe(graph);
  for (const card of graph.querySelectorAll(".map-node")) observer.observe(card);
  return () => observer.disconnect();
}

const properties = ["color", "background-color", "font-family", "font-size", "font-weight", "line-height", "letter-spacing",
  "border-radius", "border-width", "border-color", "padding", "gap", "box-shadow", "opacity", "display", "align-items", "justify-content"];
const round = value => Math.round(value * 2) / 2;

export function inspect(frame, { share = false } = {}) {
  if (document.body.dataset.state !== "ok") return null;
  const doc = frame.contentDocument;
  const view = doc?.defaultView;
  if (!view) return null;
  const elements = doc.querySelectorAll("[data-threadmark-target] *, body > :not(#threadmark-preview), body > :not(#threadmark-preview) *");
  const rows = [];
  for (const el of elements) {
    if (el.matches("script, style, vite-error-overlay, [data-threadmark-sized]")) continue;
    // Keep the geometry and style metadata of masked subtrees private too.
    if (share && el.closest("[data-threadmark-sensitive], [data-threadmark-ignore], input, select, textarea, [contenteditable], video, object, embed, iframe")) continue;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height || el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) continue;
    if (rows.length === 300) return { overflow: true };
    const css = view.getComputedStyle(el);
    const row = { element: el.localName, width: round(rect.width), height: round(rect.height), x: round(rect.x), y: round(rect.y) };
    for (const key of properties) row[key] = css.getPropertyValue(key);
    rows.push(row);
  }
  return rows.length || share ? { rows, width: view.innerWidth, height: view.innerHeight, date: Date.now() } : null;
}

export function differences(before, after) {
  const result = [];
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const prior = before[i], next = after[i];
    const label = (next || prior).element + " · " + (i + 1);
    for (const key of Object.keys(next || prior)) {
      if (prior?.[key] !== next?.[key]) result.push([label, key, prior?.[key] ?? "Absent", next?.[key] ?? "Removed"]);
      if (!next || !prior || prior.element !== next.element) break;
    }
  }
  return result;
}

const memory = new Map();
// Use the live component and a deterministic CSS-pixel viewport regardless of
// the dashboard window or device density. The dashboard alone decides to save.
// Only a single, visible element directly under the target can represent its
// design. Never substitute a provider, portal sibling, or first metric row.
export function designRoot(doc) {
  const targets = doc.querySelectorAll("[data-threadmark-target]");
  if (targets.length !== 1) return null;
  const holder = targets[0].querySelector(":scope > [data-threadmark-sized]") || targets[0];
  const roots = [...holder.children].filter(el => el.getClientRects().length &&
    el.checkVisibility?.({opacityProperty:true, visibilityProperty:true}) !== false);
  if (roots.length !== 1 || [...holder.childNodes].some(n=>n.nodeType === 3 && n.textContent.trim())) return null;
  const el = roots[0];
  if (el.closest("[data-threadmark-sensitive],[data-threadmark-ignore],input,select,textarea,[contenteditable],video,object,embed,iframe")) return null;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const css = doc.defaultView.getComputedStyle(el);
  const styles = {};
  for (const key of ["backgroundColor","borderRadius","paddingTop","paddingRight","paddingBottom","paddingLeft","gap"])
    styles[key] = css[key];
  if (css.backgroundImage !== "none") delete styles.backgroundColor;
  if (!/flex|grid/.test(css.display)) delete styles.gap;
  return { x:rect.x, y:rect.y, width:rect.width, height:rect.height, styles };
}

export async function capturePixels(frame, width, height, design = false) {
  if (document.body.dataset.state !== "ok") throw Error("Preview not ready");
  const doc = frame.contentDocument;
  const view = doc.defaultView;
  const { capture } = await import("./checks.js");
  Object.assign(frame.style, { width: width + "px", height: height + "px", transform: "none", left: "0" });
  const settle = () => new Promise(resolve => {
    // A mobile preview may be scrolled behind the comparison dialog. Chrome
    // suspends animation frames there, even when layout and fonts are ready.
    let tick, timeout;
    const done = () => { clearTimeout(timeout); view.cancelAnimationFrame(tick); resolve(); };
    tick = view.requestAnimationFrame(() => { tick = view.requestAnimationFrame(done); });
    if (design) timeout = setTimeout(done, 250);
  });
  await settle();
  await doc.fonts.ready;
  await Promise.all([...doc.images].filter(image => image.currentSrc && image.checkVisibility() &&
    !image.closest("[data-threadmark-sensitive],[data-threadmark-ignore]")).map(image => image.decode()));
  await settle();
  const info = inspect(frame, { share: true });
  if (!info || (!design && info.overflow) || view.innerWidth !== width || view.innerHeight !== height) throw Error("Canvas changed");
  const root = design ? designRoot(doc) : null;
  const image = await capture(frame, { share: true, design });
  if (frame.contentDocument !== doc || image.width !== width || image.height !== height) throw Error("Canvas changed");
  const bytes = atob(image.png.split(",")[1]);
  const png = new Blob([Uint8Array.from(bytes, c => c.charCodeAt(0))], { type: "image/png" });
  if (png.size > 3145728) throw Error("Snapshot unavailable");
  if (design && JSON.stringify(root) !== JSON.stringify(designRoot(doc))) throw Error("Component moved during capture");
  return { png, metrics: design ? [] : info.rows || [], ...(design ? {root} : {}) };
}

export function comparison(container, key, frame, variant) {
  const storageKey = "threadmark:baseline:1:" + JSON.stringify(key);
  let baseline = memory.get(storageKey);
  if (!baseline) try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved?.rows) && saved.rows.length <= 300 && saved.rows.every(row => typeof row?.element === "string")) baseline = saved;
  } catch { /* Keep this visit usable with storage blocked. */ }
  const draw = () => {
    const current = inspect(frame);
    const actions = node("div", "group");
    const status = node("p", "review-status");
    status.setAttribute("role", "status");
    container.replaceChildren(node("h2", "", "Regression check"), node("p", "muted",
      "Compare visible elements, layout and computed styles with a baseline saved in this browser. Text and images aren’t compared."), actions, status);
    actions.append(button("Check again", draw));
    if (!current || current.overflow) {
      status.textContent = current ? "Over 300 visible elements. Choose a smaller example." : "The preview isn’t ready. Check again once it renders.";
      return;
    }
    const save = button(baseline ? "Replace baseline" : "Save baseline", () => {
      if (baseline && save.textContent !== "Confirm replacement") { save.textContent = "Confirm replacement"; return; }
      const snapshot = inspect(frame);
      if (!snapshot || snapshot.overflow) return draw();
      baseline = { ...snapshot, variant };
      memory.set(storageKey, baseline);
      try { localStorage.setItem(storageKey, JSON.stringify(baseline)); memory.delete(storageKey); } catch { /* session only */ }
      draw();
    }, true);
    actions.prepend(save);
    if (!baseline) {
      status.textContent = "No baseline for this component at this width. Save this preview, then change a control or edit your code.";
      return;
    }
    const remove = button("Delete baseline", () => {
      if (remove.textContent !== "Confirm deletion") { remove.textContent = "Confirm deletion"; return; }
      try { localStorage.removeItem(storageKey); } catch {
        if (!memory.has(storageKey)) { status.textContent = "Couldn’t remove the saved baseline."; return; }
      }
      memory.delete(storageKey);
      baseline = null;
      draw();
    });
    actions.append(remove);
    const stamp = [baseline.variant || "Default", baseline.width + " × " + baseline.height, new Date(baseline.date).toLocaleString()];
    if (memory.has(storageKey)) stamp.push("This visit only");
    container.insertBefore(node("p", "muted", stamp.join(" · ")), status);
    if (baseline.width !== current.width || baseline.height !== current.height) {
      status.textContent = "Canvas size changed to " + current.width + " × " + current.height + ". Restore the baseline dimensions to compare.";
      return;
    }
    const changes = differences(baseline.rows, current.rows);
    status.textContent = changes.length ? changes.length + (changes.length === 1 ? " difference" : " differences") + " to review" : "No layout or style differences detected.";
    if (!changes.length) return;
    const table = node("table", "diff");
    const heading = table.createTHead().insertRow();
    for (const label of ["Element", "Property", "Baseline", "Current"]) heading.append(node("th", "", label));
    const body = table.createTBody();
    for (const change of changes.slice(0, 100)) {
      const row = body.insertRow();
      change.forEach((value, index) => {
        const cell = node("td", "", value);
        if (index >= 2 && change[1].endsWith("color") && CSS.supports("color", value)) {
          const swatch = node("span", "swatch");
          swatch.style.backgroundColor = value;
          cell.prepend(swatch);
        }
        row.append(cell);
      });
    }
    container.append(table);
    if (changes.length > 100) container.append(node("small", "muted", "Showing the first 100 differences."));
  };
  draw();
}
