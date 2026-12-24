import { sanitizeRoute } from "./core.js";
import { createPageInspector } from "./pageReview.js";
import { isValidThreadmarkTargetId, THREADMARK_TARGET_ATTRIBUTE } from "./targetId.js";

// Only computed presentation and geometry. In particular never read text, attributes
// containing content, image URLs, generated content or arbitrary stylesheets.
const properties = [
  "color", "backgroundColor", "fontFamily", "fontSize", "fontWeight", "lineHeight",
  "letterSpacing", "padding", "margin", "gap", "borderRadius", "borderWidth",
];
const geometry = ["left", "top", "width", "height"];
const scopeKeys = ["projectKey", "origin", "route", "state", "width", "height", "scheme", "pixelRatio"];

function expectedValue(property, token, style, probe, rootSize) {
  if (typeof token !== "string" || !token.trim()) throw new TypeError("Provide a CSS value or token name.");
  const name = token.trim().replace(/^var\(\s*(--[\w-]+)\s*\)$/, "$1");
  let raw = name.startsWith("--") ? style.getPropertyValue(name).trim() : name;
  if (property !== "fontFamily") {
    raw = raw.replace(/(-?(?:\d*\.)?\d+)rem\b/g, (_, n) => Number(n) * rootSize + "px");
  }
  if (property === "fontWeight" && raw === "normal") raw = "400";
  if (property === "fontWeight" && raw === "bold") raw = "700";
  // Use the browser's CSS serialization for hex colours, shorthands and font names.
  // The probe stays detached and has no effect on the reviewed page.
  probe.style[property] = "";
  probe.style[property] = raw;
  let value = probe.style[property];
  if ((property === "color" || property === "backgroundColor") && /^[a-z]+$/i.test(value)) {
    // A detached, empty canvas resolves named colours without inserting a test element.
    const context = probe.getContext("2d");
    if (context && value !== "currentcolor") {
      context.fillStyle = value;
      probe.style[property] = context.fillStyle;
      value = probe.style[property];
    }
  }
  if (!value) throw new TypeError(`Check the ${property} rule. “${token}” could not be resolved.`);
  return value;
}

function measure(rect, style, win) {
  const fixed = style.position === "fixed";
  return {
    ...Object.fromEntries(properties.map(name => [name, style[name]])),
    left: Math.round(rect.left + (fixed ? 0 : win.scrollX)),
    top: Math.round(rect.top + (fixed ? 0 : win.scrollY)),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

function compare(snapshot, baseline) {
  const changes = [];
  if (baseline == null) return { comparison: "none", changes };
  if (baseline.version !== snapshot.version || !Array.isArray(baseline.targets)
    || scopeKeys.some(key => baseline.scope?.[key] !== snapshot.scope[key])
    || baseline.targets.length !== snapshot.targets.length) {
    return { comparison: "incompatible", changes };
  }
  const previous = new Map(baseline.targets.map(item => [item?.id, item?.values]));
  for (const { id, values } of snapshot.targets) {
    const before = previous.get(id);
    if (!before || properties.some(key => typeof before[key] !== "string")
      || geometry.some(key => !Number.isFinite(before[key]))) {
      return { comparison: "incompatible", changes: [] };
    }
    if (!values) {
      changes.push({ id, property: "visibility", expected: "Visible", actual: "Unavailable" });
      continue;
    }
    for (const property of [...properties, ...geometry]) {
      if (values[property] === before[property]) continue;
      const format = value => typeof value === "number" ? `${value}px` : value;
      changes.push({ id, property, expected: format(before[property]), actual: format(values[property]) });
    }
  }
  return { comparison: "compared", changes };
}

/** Inspect explicitly named targets. A host can store the snapshot independently of the findings. */
export async function runDesignChecks({
  documentRef = document, projectKey, route, state = "default", buildId = "",
  ignoredSelectors = [], targets, loadBaseline,
}) {
  if (!projectKey?.trim() || !Array.isArray(targets) || !targets.length || targets.length > 100) {
    throw new TypeError("Design checks need a project and 1 to 100 targets.");
  }
  const matches = new Map();
  for (const { id, rules } of targets) {
    if (typeof id !== "string" || !isValidThreadmarkTargetId(id) || matches.has(id)) {
      throw new TypeError("Each design check needs a unique Threadmark target ID.");
    }
    if (!rules || !Object.keys(rules).length || Object.keys(rules).some(key => !properties.includes(key))) {
      throw new TypeError(`Check the design rules for ${id}. Use supported CSS properties.`);
    }
    matches.set(id, []);
  }
  const win = documentRef.defaultView;
  await documentRef.fonts?.ready;
  const scope = {
    projectKey, origin: win.location.origin, route: sanitizeRoute(route || win.location.pathname), state,
    width: win.innerWidth, height: win.innerHeight, pixelRatio: win.devicePixelRatio,
    scheme: win.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
  };
  const { excluded } = createPageInspector({ documentRef, ignoredSelectors });
  for (const element of documentRef.querySelectorAll(`[${THREADMARK_TARGET_ATTRIBUTE}]`)) {
    const candidates = matches.get(element.getAttribute(THREADMARK_TARGET_ATTRIBUTE));
    if (candidates && !excluded(element)) candidates.push(element);
  }
  const violations = [];
  const probe = documentRef.createElement("canvas");
  const rootSize = parseFloat(win.getComputedStyle(documentRef.documentElement).fontSize);
  let checked = 0;
  const measured = targets.map(({ id, rules }) => {
    const candidates = matches.get(id);
    const element = candidates.length === 1 ? candidates[0] : null;
    const style = element && win.getComputedStyle(element);
    const rect = element?.getBoundingClientRect();
    if (!rect?.width || !rect.height || style.visibility !== "visible"
      || element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) {
      violations.push({ id, property: "target", expected: "One visible element",
        actual: candidates.length > 1 ? "Multiple matches" : "Unavailable" });
      return { id, values: null };
    }
    const values = measure(rect, style, win);
    for (const [property, rule] of Object.entries(rules)) {
      const tokens = Array.isArray(rule) ? rule : [rule];
      if (!tokens.length) throw new TypeError(`Provide an allowed value for ${property}.`);
      const allowed = tokens.map(token => expectedValue(property, token, style, probe, rootSize));
      checked++;
      if (!allowed.includes(values[property])) {
        violations.push({ id, property, expected: tokens.join(" or "), actual: values[property] });
      }
    }
    return { id, values };
  });
  const snapshot = { version: 1, scope, buildId, targets: measured };
  const baseline = await loadBaseline?.({ ...scope });
  const result = compare(snapshot, baseline);
  return {
    snapshot, checked, violations, ...result,
    baselineBuildId: result.comparison === "compared" && typeof baseline.buildId === "string" ? baseline.buildId : "",
  };
}
