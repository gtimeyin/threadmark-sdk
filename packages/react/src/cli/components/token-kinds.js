// Sorts a project's design tokens by what they're for, from their values first and their names second,
// so it works whatever naming a project uses: Tailwind, shadcn or its own.

const COLOR = /^(?:#[\da-f]{3,8}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(.*\)|transparent|currentcolor|black|white|gr[ae]y|silver|red|maroon|orange|yellow|olive|lime|green|teal|aqua|cyan|blue|navy|purple|fuchsia|magenta|pink|brown|gold|beige|ivory|rebeccapurple)$/i;
// shadcn writes colours as bare channels: `--primary: 222 47% 11%`, used as hsl(var(--primary)).
const HSL_PARTS = /^[\d.]+(?:deg)?[\s,]+[\d.]+%[\s,]+[\d.]+%(?:\s*\/\s*[\d.]+%?)?$/;
const RGB_PARTS = /^\d{1,3}(?:\s+|\s*,\s*)\d{1,3}(?:\s+|\s*,\s*)\d{1,3}$/;
const LENGTH = /^-?(?:[\d.]+(?:px|r?em|ch|ex|r?lh|[sld]?v[hwib]|vmin|vmax|cq\w+|%|pt)|0)$|^(?:calc|clamp|min|max)\(/i;
const EASING = /^(?:cubic-bezier|steps|linear)\(|^(?:linear|ease(?:-in)?(?:-out)?|step-(?:start|end))$/i;
const named = (words) => new RegExp(`(?:^|-)(?:${words})(?:-|$)`, "i");
const NAMES = {
  shadow: named("shadows?|elevation"),
  motion: named("motion|animate|animation|transition|duration|dur|delay|stagger|eas(?:e|ing)"),
  radius: named("radius|radii|rounded|corners?"),
  weight: named("weight"),
  lineHeight: named("line-height|leading|lh"),
  tracking: named("tracking|letter-spacing"),
  size: named("text|font-size|fs|type"),
  family: named("font|family|typeface"),
  spacing: named("space|spacing|gap|gutter|padding|margin|inset"),
};

/** @returns "colors" | "gradients" | "type" | "radius" | "spacing" | "sizes" | "shadows" | "motion" | "other" */
export function kindOf(name, value) {
  const bare = name.replace(/^--/, "");
  if (/gradient\(/i.test(value)) return "gradients";
  if (COLOR.test(value) || HSL_PARTS.test(value) || (RGB_PARTS.test(value) && !NAMES.motion.test(bare))) return "colors";
  if (NAMES.shadow.test(bare) || /^(?:inset\s+)?(?:-?[\d.]+(?:px|r?em)?\s+){2,4}(?:#|rgb|hsl|okl|color)/i.test(value)) return "shadows";
  if (/^-?[\d.]+m?s$/i.test(value) || EASING.test(value) || NAMES.motion.test(bare)) return "motion";
  if (NAMES.radius.test(bare)) return "radius";
  if (NAMES.weight.test(bare) || NAMES.lineHeight.test(bare) || NAMES.tracking.test(bare)) return "type";
  if (LENGTH.test(value)) return NAMES.spacing.test(bare) ? "spacing" : NAMES.size.test(bare) && !/(?:^|-)blur(?:-|$)/.test(bare) ? "type" : "sizes";
  return NAMES.family.test(bare) && !/^-?[\d.]/.test(value) ? "type" : "other";
}

/** Follows `var(--other, fallback)` to a final value. Anything that isn't set here is left as written. */
export function resolveValue(value, lookup, seen = []) {
  let text = "";
  let index = 0;
  for (let start = value.indexOf("var("); start !== -1; start = value.indexOf("var(", index)) {
    let end = start + 4;
    for (let depth = 1; end < value.length && depth; end += 1) depth += value[end] === "(" ? 1 : value[end] === ")" ? -1 : 0;
    const [, name, fallback] = /^\s*(--[\w-]+)\s*(?:,([\s\S]*))?$/.exec(value.slice(start + 4, end - 1)) || [];
    const next = name && !seen.includes(name) ? lookup(name) : undefined;
    const found = next !== undefined ? resolveValue(next, lookup, [...seen, name]) : fallback?.trim() ? resolveValue(fallback.trim(), lookup, seen) : value.slice(start, end);
    text += value.slice(index, start) + found;
    index = end;
  }
  return text + value.slice(index);
}

const paint = (value) => (HSL_PARTS.test(value) ? `hsl(${value})` : RGB_PARTS.test(value) ? `rgb(${value})` : value);
const byNumber = (a, b) => a.name.localeCompare(b.name, "en", { numeric: true });
const measure = ({ light }) => { const [, size, unit] = /^(-?[\d.]+)(\w*|%)/.exec(light) || []; return size === undefined || /^(?:v|[sld]v|cq|%)/.test(unit) ? Infinity : size * ({ rem: 16, em: 16, s: 1000 }[unit] || 1); };

/** A word that starts names of every sort, such as `vs` in --vs-space-4 and --vs-teal-500, says nothing about any of them. */
function sharedPrefix(kinds) {
  const seen = new Map();
  for (const [kind, items] of kinds) for (const { name } of items) {
    const word = /^--([a-z\d]+)-/i.exec(name)?.[1];
    if (word) seen.set(word, (seen.get(word) || new Set()).add(kind));
  }
  return [...seen].find(([, found]) => found.size >= 4)?.[0];
}

/** `slate-100` … `slate-900` become one row called `slate`; the rest go by their first word. */
function colorGroups(items, prefix) {
  const bare = ({ name }) => name.replace(/^--(?:colou?r-|clr-)?/, "");
  const count = (list) => list.reduce((counts, key) => counts.set(key, (counts.get(key) || 0) + 1), new Map());
  const ramp = (item) => /^(.+)-\d+$/.exec(bare(item))?.[1];
  const ramps = count(items.map(ramp).filter(Boolean));
  const first = (item) => { const words = bare(item).split("-"); return words[0] === prefix && words.length > 2 ? words.slice(0, 2).join("-") : words[0]; };
  const firsts = count(items.filter((item) => !(ramps.get(ramp(item)) >= 3)).map(first));
  const groups = new Map();
  for (const item of [...items].sort(byNumber)) {
    const row = ramps.get(ramp(item)) >= 3;
    const name = row ? ramp(item) : firsts.get(first(item)) >= 3 ? first(item) : "";
    const key = `${row} ${name}`;
    const group = groups.get(key) || { name, ramp: row, items: [] };
    group.items.push({ ...item, label: name ? bare(item).slice(name.length + 1) || name : bare(item) });
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => (!a.name) - (!b.name) || a.ramp - b.ramp || byNumber(a, b));
}

const PARTS = { family: "font-family|family|font", size: "font-size|size", lineHeight: "line-height|leading", tracking: "letter-spacing|tracking", weight: "font-weight|weight" };

/** Puts the size, line height, weight and so on of one text style back together. */
function textStyles(items) {
  const styles = new Map();
  const add = (name, part, item) => styles.set(name, { ...styles.get(name), [part]: item });
  const rest = [];
  for (const item of items) {
    const bare = item.name.slice(2);
    // Tailwind: --text-h1, --text-h1--line-height and, in some projects, --font-h1.
    const tailwind = /^text-(.+?)(?:--([\w-]+))?$/.exec(bare);
    const part = Object.keys(PARTS).find((key) => new RegExp(`^(?:${PARTS[key]})$`).test(tailwind ? tailwind[2] || "size" : ""));
    if (part) { add(`text-${tailwind[1]}`, part, item); styles.get(`text-${tailwind[1]}`).set = "text"; continue; }
    // One token per part: --type-h1-size, --type-h1-weight.
    const own = Object.entries(PARTS).map(([key, words]) => [key, new RegExp(`^(.+)-(?:${words})$`).exec(bare)?.[1]]).find(([, name]) => name);
    if (own) { add(own[1], own[0], item); styles.get(own[1]).set = own[1].split("-").slice(0, -1).join("-"); }
    else rest.push(item);
  }
  const loose = [];
  for (const item of rest) {
    const style = styles.get(`text-${/^--font-(.+)$/.exec(item.name)?.[1]}`);
    if (style && !style.family) style.family = item;
    else loose.push(item);
  }
  const whole = [];
  for (const [name, { set, ...parts }] of styles) {
    if (parts.size) whole.push({ name, set, parts });
    else loose.push(...Object.values(parts));
  }
  // `type-body` and `type-body-large` are one set: `type`.
  const sets = whole.map(({ set }) => set);
  for (const style of whole) style.set = sets.reduce((short, set) => (short.startsWith(`${set}-`) ? set : short), style.set);
  const size = ({ parts }) => measure(parts.size);
  return { styles: whole.sort((a, b) => size(b) - size(a) || byNumber(a, b)), loose: loose.sort(byNumber) };
}

const ORDER = ["colors", "gradients", "type", "radius", "spacing", "sizes", "shadows", "motion", "other"];

/**
 * @param tokens [{ name, value?, dark?, file }] from readTokens
 * @returns [{ kind, count, groups? , styles?, items? }] in the order people look for them. Every token is in exactly one
 *   place, with `light` and `dark` as final values.
 */
export function sortTokens(tokens) {
  const known = new Map(tokens.map((token) => [token.name, token]));
  const light = (name) => known.get(name)?.value ?? known.get(name)?.dark;
  const dark = (name) => known.get(name)?.dark ?? known.get(name)?.value;
  const kinds = new Map(ORDER.map((kind) => [kind, []]));
  for (const token of tokens) {
    const [inLight, inDark] = [light, dark].map((lookup) => resolveValue(lookup(token.name), lookup, [token.name]));
    // Tailwind clears a default with `initial`; there's nothing to show.
    if (/^(?:initial|unset|inherit)$/.test(inLight)) continue;
    const kind = kindOf(token.name, inLight);
    const show = kind === "colors" ? paint : (value) => value;
    kinds.get(kind).push({ ...token, light: show(inLight), dark: show(inDark), ...(token.dark === undefined ? {} : { darkValue: token.dark }) });
  }
  const prefix = sharedPrefix(kinds);
  return [...kinds].filter(([, items]) => items.length).map(([kind, items]) => ({
    kind,
    count: items.length,
    ...(kind === "colors" ? { groups: colorGroups(items, prefix) } : kind === "type" ? textStyles(items)
      : { items: items.sort((a, b) => (["radius", "spacing", "sizes", "motion"].includes(kind) && measure(a) !== measure(b) ? measure(a) - measure(b) : 0) || byNumber(a, b)) }),
  }));
}
