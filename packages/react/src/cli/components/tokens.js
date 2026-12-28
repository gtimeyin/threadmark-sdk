// Reads design tokens (CSS custom properties) from stylesheets, keeping values exactly as written:
// oklch() stays oklch(), and `var(--brand)` stays a link to that token.

const DARK = /\.dark\b|\[data-(?:theme|mode|color-scheme)\s*=\s*["']?dark|prefers-color-scheme:\s*dark/i;
// Rules that cover the whole page. Not ":root .card", and not a screen-size query, which only changes some screens.
const PAGE_SELECTOR = /^(?::root|:host|html|body|\.light|\.dark|&?\[data-[\w-]+\s*=\s*["']?(?:light|dark|default)["']?\])(?:[.:[][^\s>+~]*)*$/i;
const PAGE_RULE = /^@(?:theme|layer)\b|^@(?:custom-)?media\s*\(\s*prefers-color-scheme:/i;
const coversPage = (part) => PAGE_RULE.test(part) || part.split(",").some((selector) => PAGE_SELECTOR.test(selector.trim()));

/** Splits a stylesheet into declarations, each with the selectors and at-rules around it. */
function* declarations(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  const around = [];
  let start = 0;
  let quote = "";
  let depth = 0;
  for (let index = 0; index <= text.length; index += 1) {
    const char = text[index];
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && (char === "{" || char === "}" || char === ";" || char === undefined)) {
      const part = text.slice(start, index).trim();
      start = index + 1;
      if (char === "{") around.push(part);
      else {
        const match = /^(--[\w-]+)\s*:\s*([\s\S]+)$/.exec(part);
        if (match) yield { name: match[1], value: match[2].replace(/\s+/g, " ").trim(), around: [...around] };
        if (char === "}") around.pop();
      }
    }
  }
}

/** @returns [{ name, value?, dark?, file }] for tokens set for the whole page, not inside one component. */
export function readTokens(stylesheets) {
  const tokens = new Map();
  for (const { file, text } of stylesheets) {
    for (const { name, value, around } of declarations(text)) {
      const dark = around.some((part) => DARK.test(part));
      const wholePage = around.length > 0 && around.every(coversPage);
      if (!wholePage) continue;
      const token = tokens.get(name) || { name };
      token[dark ? "dark" : "value"] = value;
      token.file ??= file;
      tokens.set(name, token);
    }
  }
  return [...tokens.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}
