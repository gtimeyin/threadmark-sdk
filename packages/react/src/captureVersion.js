import { CAPTURE_PRIVATE_SELECTOR } from "./privacy.js";
import { snapshotDocumentBudget, snapshotScale } from "./snapshot.js";
import { EVENT_TYPE, scrubReplayText } from "./sessionReplay.js";
import { isValidThreadmarkTargetId } from "./targetId.js";

// Keep the prototype self-contained. Computed layout replaces stylesheets, classes, data
// attributes and asset URLs. Neither the original serialized tree nor its mirror leaves here.
const exclude = "head,script,style,link,meta,template,noscript,[data-threadmark-root]";
const localFonts = new Set(["Arial", "Helvetica", "Georgia", "Verdana", "sans-serif", "serif", "monospace", "system-ui"]);
const layout = [
  "display", "box-sizing", "width", "height", "padding", "margin", "gap",
  "align-items", "justify-content", "flex-direction", "grid-template-columns",
  "border-radius", "border-width", "border-style", "border-color",
  "background-color", "color", "font-size", "font-weight", "line-height", "text-align",
  "white-space", "overflow", "visibility",
];

// Capture only explicit design labels or resolved project mappings. Never copy
// the DOM class list, element id, arbitrary data attributes or the library.
function componentIndex(library, doc) {
  const classes = new Map();
  for (const item of library.components || []) if (item.className) classes.set(item.className, item);
  const rootSize = parseFloat(doc.defaultView.getComputedStyle(doc.documentElement).fontSize);
  const meta = { version: 1, revision: library.revision ?? null,
    rootSize: rootSize > 0 && rootSize <= 1000 ? rootSize : null, skipped: 0 };
  const safe = value => typeof value === "string" && value.length <= 160 &&
    !/[\x00-\x1f\x7f<>"@]|:\/\//.test(value) && scrubReplayText(value) === value;
  function identify(element) {
    const marker = element.getAttribute("data-threadmark-component");
    const target = element.getAttribute("data-threadmark-id");
    const matches = [];
    if (classes.size) for (const cls of element.classList) if (classes.has(cls)) matches.push(classes.get(cls));
    if (marker === null && !matches.length && !target) return null;
    if (element.closest("[hidden],[aria-hidden=true],[data-threadmark-tours]") ||
        element.checkVisibility?.({ opacityProperty: true }) === false) return null;
    const name = marker ?? matches[0]?.name ?? "";
    const variant = marker === null ? matches[0]?.variant || "" : element.getAttribute("data-threadmark-variant") || "";
    const id = target && isValidThreadmarkTargetId(target) && safe(target) ? target : "";
    if (!safe(name) || !safe(variant) || (marker !== null && !name.trim())) { meta.skipped++; return null; }
    if (target && !id) meta.skipped++;
    if (!name.trim() && !id) return null;
    const conflict = matches.length > 1 || matches.some(item => item.name !== name || item.variant !== variant);
    return { name, variant, id, conflict };
  }
  return { meta, identify };
}

// Measurements follow the masked projection. They are never part of the image
// or page tree and can be omitted independently at consent time.
function measureTarget(element, style, measurements, component, selected, region) {
  // A hand-selected root can be tracked by its version history. Never
  // substitute a sequence number for an arbitrary unlabelled descendant.
  const name=element.getAttribute("data-threadmark-id") || (selected && component?.name ? "@selection" : "");
  if (!name || (!(selected && component?.name && name === "@selection") && !isValidThreadmarkTargetId(name)) || scrubReplayText(name)!==name ||
      element.closest("[hidden],[aria-hidden=true],[data-quality-mask],[data-quality-block],[data-threadmark-tours]") ||
      element.checkVisibility?.({opacityProperty:true})===false) return;
  const box=element.getBoundingClientRect();
  if (box.width<=0 || box.height<=0 || style.visibility!=="visible") return;
  if (measurements.targets.length>=50 || measurements.targets.some(t=>t.id===name)) {
    measurements.ambiguous=true;
    return;
  }
  const values={width:Math.round(box.width),height:Math.round(box.height)};
  for (const key of ["color","backgroundColor","padding","gap","borderRadius","fontSize","fontWeight","lineHeight"]) {
    const value=style[key];
    if (value && /^(?:rgba?\([0-9,. ]+\)|normal|[0-9.px ]+)$/.test(value) && value.length<=100) values[key]=value;
  }
  const target={id:name,values};
  // Clipped edges in ten-thousandths of this copy. No document or screen
  // coordinates leave the browser, including for nested selections.
  const edge = ratio => Math.round(Math.max(0,Math.min(1,ratio)) * 10000);
  const left=edge((box.left-region.left)/region.width), right=edge((box.right-region.left)/region.width);
  const top=edge((box.top-region.top)/region.height), bottom=edge((box.bottom-region.top)/region.height);
  if (right>left && bottom>top) target.rect=[left,top,right,bottom];
  if (component?.name) target.component={name:component.name,variant:component.variant,conflict:component.conflict};
  measurements.targets.push(target);
}

async function freeze(doc, privateSelector, target, hiddenElements, index, measurements, region) {
  const { createMirror, snapshot } = await import("rrweb-snapshot");
  const mirror = createMirror();
  const raw = snapshot(doc, {
    mirror, blockSelector: privateSelector + "," + exclude, maskAllInputs: true,
    slimDOM: "all", inlineStylesheet: false, inlineImages: false, recordCanvas: false,
  });
  // rrweb allocates ids across snapshots. Local numbering keeps repeat saves stable.
  let nextId = 1;
  const project = (node) => {
    const { type } = node;
    const id = nextId++;
    if (type === 3) return { id, type, textContent: scrubReplayText(node.textContent) };
    if (type === 0) return { id, type, childNodes: children(node) };
    if (type !== 2) return null;
    const element = mirror.getNode(node.id);
    if (!element || element.matches(exclude)) return null;
    const style = doc.defaultView.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") return null;
    const hidden = hiddenElements.includes(element) || element.matches(privateSelector + ",img,svg,picture,audio");
    if (hidden && element === target) throw new Error("This element cannot be captured.");
    const bounds = hidden && element.getBoundingClientRect();
    // Keep only known local fonts. Custom names can contain identifiers and require
    // network requests. Preserving the native button face avoids spurious wrapping.
    const font = style.fontFamily.split(",").map(s => s.trim()).find(name => localFonts.has(name)) || "system-ui";
    const css = hidden
      ? `display:${style.display === "inline" ? "inline-block" : style.display};box-sizing:border-box;width:${bounds.width}px;height:${bounds.height}px;background-color:rgb(32,39,34)`
      : `font-family:${font};` + layout.flatMap(key => {
        const value = style.getPropertyValue(key);
        // In particular, don't carry named grid lines or unparsed URL functions.
        return /^[a-z0-9.,% ()-]+$/i.test(value) && !/url\s*\(/i.test(value)
          ? [`${key}:${value}`] : [];
      }).join(";");
    const tagName = ["html", "body", "br", "span"].includes(node.tagName) ? node.tagName : "div";
    const component = !hidden && index?.identify(element);
    if (!hidden && measurements) measureTarget(element,style,measurements,component,element===target,region);
    return { id, type, tagName, attributes: { style: css }, ...(component ? { component } : {}),
      childNodes: hidden ? [] : children(node) };
  };
  const children = node => node.childNodes.map(project).filter(Boolean);
  if (hiddenElements.some(el => el.getRootNode() !== doc || el.contains(target || doc.body))) {
    throw new Error("A hidden area changed or includes the entire selection. Select again.");
  }
  const source = target ? mirror.getMeta(target) : raw;
  if (!source || !doc.body || doc.body.closest(privateSelector)) throw new Error("Page unavailable for capture.");
  const node = project(source);
  if (!node) throw new Error("Select a visible element.");
  return node;
}

function pageFile(node, viewport, design) {
  // This is a still. The platform records the real save time separately.
  const timestamp = 0;
  const events = [
    { type: EVENT_TYPE.Meta, timestamp, data: { href: "about:blank", ...viewport, ...(design ? { design } : {}) } },
    { type: EVENT_TYPE.FullSnapshot, timestamp, data: { node, initialOffset: { top: 0, left: 0 } } },
  ];
  const file = new Blob([JSON.stringify(events)], { type: "application/json" });
  if (file.size > 10_000_000) throw new Error("Saved document is too large.");
  return file;
}

// Render only the projected subtree. Removing fields from the original DOM would
// reflow siblings into the redaction rectangles and potentially crop unrelated pixels.
async function rasterize(node, doc, { width, height }, page, crop) {
  const svg = doc.implementation.createDocument("http://www.w3.org/2000/svg", "svg");
  const root = svg.documentElement;
  root.setAttribute("width", width);
  root.setAttribute("height", height);
  const surface = svg.createElementNS(root.namespaceURI, "foreignObject");
  if (crop) {
    surface.setAttribute("x", -crop.left - doc.defaultView.scrollX);
    surface.setAttribute("y", -crop.top - doc.defaultView.scrollY);
  }
  surface.setAttribute("width", crop ? doc.documentElement.scrollWidth : "100%");
  surface.setAttribute("height", crop ? doc.documentElement.scrollHeight : "100%");
  surface.setAttribute("style", "font-family:system-ui");
  root.append(surface);
  function append(parent, child) {
    if (child.type === 3) return parent.append(svg.createTextNode(child.textContent));
    const tag = ["span", "br"].includes(child.tagName) ? child.tagName : "div";
    const el = svg.createElementNS("http://www.w3.org/1999/xhtml", tag);
    el.setAttribute("style", child.attributes.style + (child === node ? ";margin:0" : ""));
    for (const nested of child.childNodes) append(el, nested);
    parent.append(el);
  }
  if (page || crop) node.childNodes.forEach(child => append(surface, child));
  else append(surface, node);
  const image = doc.createElement("img");
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  await image.decode();
  const draw = async scale => {
    const canvas = doc.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.9));
    if (blob?.type !== "image/webp" || blob.size > 2_000_000) throw new Error("Cannot encode this selection.");
    return blob;
  };
  const scale = snapshotScale({ width, height }, doc.defaultView.devicePixelRatio);
  return Promise.all([page ? null : draw(scale), draw(Math.min(scale, 360 / Math.max(width, height)))]);
}

/** One explicit save. Never starts a recorder, inspects a project, or uploads anything. */
export async function captureVersion({ kind, target, region: crop, hiddenElements = [], documentRef: doc = document, ignoredSelectors = [], signal, componentLibrary, measure=false }) {
  signal?.throwIfAborted();
  const win = doc.defaultView;
  const viewport = { width: win.innerWidth, height: win.innerHeight };
  const budget = snapshotDocumentBudget(doc, win);
  if (!budget.allowed) throw new Error("Page exceeds capture limits.");
  const masks = [CAPTURE_PRIVATE_SELECTOR, "[data-threadmark-root]", ...ignoredSelectors].join(",");
  const page = kind === "page";
  if (crop && (kind !== "section" || target != null)) throw new Error("Draw an area or choose one element.");
  if ((page && target != null) || (!page && (!["component", "section"].includes(kind) || !(target || crop)))) {
    throw new Error("Select a page or a single element.");
  }
  const bounds = () => {
    if (page) return { left: -win.scrollX, top: -win.scrollY,
      width: Math.max(doc.documentElement.scrollWidth, doc.body?.scrollWidth || 0, win.innerWidth),
      height: Math.max(doc.documentElement.scrollHeight, doc.body?.scrollHeight || 0, win.innerHeight) };
    if (!crop && (target.getRootNode() !== doc || target.closest(masks) || target === doc.body || target === doc.documentElement)) {
      throw new Error("Select a visible, non-private element.");
    }
    const { left, top, width, height } = crop || target.getBoundingClientRect();
    if (![left,top,width,height].every(Number.isFinite) || width < 1 || height < 1 || left < 0 || top < 0 || left + width > viewport.width || top + height > viewport.height) {
      throw new Error("Bring the entire selection into view and try again.");
    }
    return { left, top, width, height };
  };
  const scroll = [win.scrollX, win.scrollY];
  const region = bounds();
  const index = componentLibrary && (page || (measure && !crop)) ? componentIndex(componentLibrary, doc) : null;
  const measurements = measure && !crop ? {targets:[],pixelRatio:win.devicePixelRatio,
    scheme:win.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"} : null;
  const tree = await freeze(doc, masks, target, hiddenElements, index, measurements, region);
  const file = page ? pageFile(tree, viewport, index?.meta) : null;
  const [image, thumb] = await rasterize(tree, doc, region, page, crop);
  signal?.throwIfAborted();
  const current = bounds();
  if (Object.keys(region).some(key => region[key] !== current[key])
    || win.innerWidth !== viewport.width || win.innerHeight !== viewport.height
    || win.scrollX !== scroll[0] || win.scrollY !== scroll[1]) {
    throw new Error("The page moved. Select again.");
  }
  return { kind, width: Math.ceil(region.width), height: Math.ceil(region.height), viewport,
    ...(measurements?.targets.length && !measurements.ambiguous ? {measurements} : {}),
    file: file || image, thumbnail: thumb };
}
