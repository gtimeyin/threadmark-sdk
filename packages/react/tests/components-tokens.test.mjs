import assert from "node:assert/strict";
import test from "node:test";

import { kindOf, resolveValue, sortTokens } from "../src/cli/components/token-kinds.js";

const tokens = (values) => Object.entries(values).map(([name, value]) => ({ name: `--${name}`, ...(Array.isArray(value) ? { value: value[0], dark: value[1] } : { value }), file: "a.css" }));
const kinds = (values) => Object.fromEntries(sortTokens(tokens(values)).map((entry) => [entry.kind, entry]));

test("tells what a token is for, whatever the project calls it", () => {
  for (const [name, value, kind] of [
    ["brand", "#035d47", "colors"], ["primary", "222.2 47.4% 11.2%", "colors"], ["ink", "20 32 28", "colors"], ["chart-1", "oklch(0.6 0.2 41)", "colors"], ["shadow-color", "rgb(0 0 0 / 0.1)", "colors"],
    ["hero", "linear-gradient(red, blue)", "gradients"],
    ["font-sans", '"Inter", sans-serif', "type"], ["text-sm", "14px", "type"], ["leading-tight", "1.2", "type"], ["font-weight-bold", "700", "type"], ["tracking-wide", "0.02em", "type"],
    ["radius", "0.5rem", "radius"], ["card-corner", "4px", "radius"],
    ["space-4", "16px", "spacing"], ["layout-gutter", "clamp(16px, 4vw, 96px)", "spacing"], ["nav-height", "72px", "sizes"],
    ["shadow-md", "0 4px 16px rgb(0 0 0 / 0.1)", "shadows"], ["raised", "0 1px 2px #0002", "shadows"],
    ["fast", "150ms", "motion"], ["ease-out", "cubic-bezier(0, 0, 0.2, 1)", "motion"], ["press", "ease-in-out", "motion"],
    ["z-modal", "50", "other"], ["opacity-muted", "0.6", "other"],
  ]) assert.equal(kindOf(`--${name}`, value), kind, `--${name}: ${value}`);
});

test("follows links between tokens, in light and in dark", () => {
  const [{ groups }] = sortTokens(tokens({ base: ["#fff", "#000"], card: "var(--base)", soft: "rgb(from var(--card) r g b / 0.5)", hsl: "222 47% 11%", wrapped: "hsl(var(--hsl))" }));
  const found = Object.fromEntries(groups.flatMap(({ items }) => items).map((item) => [item.name, item]));
  assert.deepEqual([found["--card"].light, found["--card"].dark, found["--card"].value, found["--card"].darkValue], ["#fff", "#000", "var(--base)", undefined]);
  assert.equal(found["--soft"].dark, "rgb(from #000 r g b / 0.5)");
  assert.equal(found["--hsl"].light, "hsl(222 47% 11%)");
  assert.equal(found["--wrapped"].light, "hsl(222 47% 11%)");

  const lookup = (name) => ({ "--a": "var(--b)", "--b": "var(--a)" })[name];
  assert.equal(resolveValue("var(--a)", lookup), "var(--a)", "a loop ends");
  assert.equal(resolveValue("var(--none, var(--also, 4px))", lookup), "4px");
  assert.equal(resolveValue("var(--none)", lookup), "var(--none)");
});

test("puts ramps and text styles back together, and loses nothing", () => {
  const values = {
    "color-slate-100": "#f1f5f5", "color-slate-50": "#f8fafa", "color-slate-900": "#0f1c1d", "color-white": "#fff",
    "text-h1": "56px", "text-h1--line-height": "64px", "text-h1--font-weight": "700", "font-h1": "Geist", "font-sans": "Geist",
    "type-body-size": "16px", "type-body-weight": "400", "type-body-large-size": "18px",
    "space-10": "10px", "space-2": "0.125rem", "space-4": "4px", cleared: "initial",
  };
  const found = kinds(values);
  assert.deepEqual(found.colors.groups.map(({ name, ramp, items }) => [name, ramp, items.map(({ label }) => label)]), [["slate", true, ["50", "100", "900"]], ["", false, ["white"]]]);
  assert.deepEqual(found.type.styles.map(({ name, set, parts }) => [name, set, Object.keys(parts).sort()]), [
    ["text-h1", "text", ["family", "lineHeight", "size", "weight"]], ["type-body-large", "type", ["size"]], ["type-body", "type", ["size", "weight"]],
  ]);
  assert.deepEqual(found.type.loose.map(({ name }) => name), ["--font-sans"]);
  assert.deepEqual(found.spacing.items.map(({ name }) => name), ["--space-2", "--space-4", "--space-10"]);
  assert.equal(Object.values(found).reduce((sum, { count }) => sum + count, 0), Object.keys(values).length - 1);
});
