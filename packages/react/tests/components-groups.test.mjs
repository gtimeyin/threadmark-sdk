import assert from "node:assert/strict";
import test from "node:test";

import { groupComponents } from "../src/cli/components/preview/groups.js";

const make = (list) => list.map(([name, file, usedIn = ["src/App.tsx"], element]) => ({ name, file, element, usedIn: Object.fromEntries(usedIn.map((path) => [path, 1])) }));
/** { group: names } for one way of grouping. */
const named = (components, root, way) => {
  const { ways } = groupComponents(components, root);
  return ways[way] && Object.fromEntries(ways[way].map(({ name, items }) => [name, items.map((index) => components[index].name)]));
};

test("folders are groups, and a folder holding one component is not", () => {
  const list = make([
    ["Save", "src/ui/actions/save.tsx"], ["Undo", "src/ui/actions/Undo/index.tsx"],
    ["Price", "src/ui/money/price.tsx"], ["Total", "src/ui/money/total.tsx"],
    ["Alone", "src/ui/Alone/index.tsx"],
  ]);
  assert.deepEqual(named(list, "src/ui", "folder"), { actions: ["Save", "Undo"], money: ["Price", "Total"], Other: ["Alone"] });
  assert.equal(groupComponents(list, "src/ui").auto, "folder");
});

test("a system kept in a few files is grouped by file, telling same-named files apart", () => {
  const list = make([["A", "ds/header.tsx"], ["B", "ds/header.tsx"], ["C", "ds/cards.tsx"], ["D", "ds/cards.tsx"], ["E", "ds/one.tsx"]]);
  assert.deepEqual(named(list, "ds", "file"), { "cards.tsx": ["C", "D"], "header.tsx": ["A", "B"], Other: ["E"] });
  assert.equal(groupComponents(list, "ds").auto, "file");
  const twins = make([["A", "ds/a/parts.tsx"], ["B", "ds/a/parts.tsx"], ["C", "ds/b/parts.tsx"], ["D", "ds/b/parts.tsx"]]);
  assert.deepEqual(Object.keys(named(twins, "ds", "file")), ["a/parts.tsx", "b/parts.tsx"]);
});

test("one folder per component falls back to names, ignoring a prefix they all carry", () => {
  const list = make(["VsHeader", "VsHeaderRow", "VsSiteHeader", "VsCard", "VsReviewCard", "VsGauge"].map((name) => [name, `ui/${name}/index.tsx`]));
  assert.deepEqual(named(list, "ui", "name"), { Header: ["VsHeader", "VsHeaderRow", "VsSiteHeader"], Card: ["VsCard", "VsReviewCard"], Other: ["VsGauge"] });
  assert.equal(groupComponents(list, "ui").auto, "name");
});

test("types come from the name first, then the element", () => {
  const list = make([["IconButton", "a.tsx"], ["MenuButton", "a.tsx"], ["TextField", "a.tsx", undefined, "div"], ["Tabs", "a.tsx"], ["VizAxis", "a.tsx"], ["Go", "a.tsx", undefined, "a"], ["Surface", "a.tsx", undefined, "div"]]);
  assert.deepEqual(named(list, "", "type"), { Buttons: ["IconButton", "MenuButton"], Navigation: ["Tabs", "Go"], Charts: ["VizAxis"], Inputs: ["TextField"], Other: ["Surface"] });
});

test("pages list everything they use, so a component can be under several", () => {
  const settings = "src/app/(main)/settings/page.tsx";
  const list = make([..."ABCDE"].map((name) => [name, `ui/${name}.tsx`, name === "A" ? [settings, "src/app/page.tsx", "ui/B.tsx"] : [settings]]).concat([["Inner", "ui/Inner.tsx", ["ui/A.tsx"]], ["F", "ui/F.tsx", ["src/app/page.tsx"]]]));
  assert.deepEqual(named(list, "ui", "page"), { settings: ["A", "B", "C", "D", "E"], "Only inside other components": ["Inner"], Other: ["F"] });
});

test("an area with a big page of its own says what is left in it", () => {
  const at = (names, file) => [...names].map((name) => [name, `ui/${name}.tsx`, [file]]);
  const list = make([...at("ABCDE", "src/shop/cart/a.tsx"), ...at("FGH", "src/shop/help/a.tsx"), ...at("IJK", "src/shop/faq.tsx")]);
  assert.deepEqual(named(list, "ui", "page"), { "shop, smaller pages": [..."FGHIJK"], "shop/cart": [..."ABCDE"] });
});

test("use counts files outside the library", () => {
  const pages = (count) => Array.from({ length: count }, (_, index) => `src/pages/${index}.tsx`);
  const list = make([["A", "ui/a.tsx", pages(6)], ["B", "ui/b.tsx", [...pages(3), "ui/a.tsx"]], ["C", "ui/c.tsx", pages(1)], ["D", "ui/d.tsx", ["ui/a.tsx"]]]);
  assert.deepEqual(named(list, "ui", "use"), { "In 5 files or more": ["A"], "In 2 to 4 files": ["B"], "In 1 file": ["C"], "Only inside other components": ["D"] });
});

test("parts stay with their owner, and count towards where it's used", () => {
  const list = make([["Table", "ui/table.tsx", ["src/pages/a.tsx"]], ["Tabs", "ui/tabs.tsx", ["ui/table.tsx"]], ["Table.Row", "ui/table.tsx", ["src/pages/b.tsx"]]]);
  assert.deepEqual(named(list, "ui", "use"), { "In 2 to 4 files": ["Table", "Table.Row"], "Only inside other components": ["Tabs"] });
});

test("ways that wouldn't separate anything are left out", () => {
  assert.deepEqual(groupComponents(make([["Alpha", "ui/x.tsx"], ["Beta", "ui/x.tsx"]]), "ui"), { ways: {} });
  assert.deepEqual(groupComponents([], null), { ways: {} });
});
