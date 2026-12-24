import { test, expect } from "@playwright/test";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const html = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    :root { --brand: #035d47 }
    body { min-height: 2000px }
    h1 { font: 600 20px/24px sans-serif }
    button { background: var(--brand); color: #fff; border: none; padding: 8px 16px; border-radius: 6px }
  </style>
  <div id="root"></div>
  <h1 data-threadmark-id="title">Title sentinel</h1>
  <button data-threadmark-id="cta">Subscribe</button>
  <input data-threadmark-id="input" value="field sentinel">
  <div data-private><button data-threadmark-id="private">Private sentinel</button></div>
  <div class="ignored"><span data-threadmark-id="ignored">Ignored sentinel</span></div>
  <div class="rr-mask" data-threadmark-id="masked">Masked sentinel</div>`;

let bundle;
test.beforeAll(async () => {
  const result = await build({
    configFile: false, logLevel: "silent", plugins: [react()], define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false, rollupOptions: { output: { inlineDynamicImports: true } },
      lib: { entry: fileURLToPath(new URL("../fixtures/design-checks.jsx", import.meta.url)), formats: ["iife"], name: "DesignTest" },
    },
  });
  bundle = [result].flat().flatMap(item => item.output).find(item => item.type === "chunk").code;
});
test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });

async function open(page, setup) {
  await page.route("http://localhost/**", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://localhost/pricing?token=sentinel#sentinel");
  if (setup) await page.evaluate(setup);
  await page.addScriptTag({ content: bundle });
  await expect(page.locator(".tm-bar--idle")).toBeVisible();
}

async function check(page) {
  await page.getByRole("button", { name: /^Feedback tools/ }).click();
  await page.getByRole("menuitemradio", { name: /Design checks/ }).click();
  const sheet = page.getByRole("dialog", { name: "Design checks" });
  await expect(sheet.getByRole("region", { name: "Regression test" })).toBeVisible();
  return sheet;
}

test("checks rendered tokens and detects layout changes after reload without approving them", async ({ page }) => {
  await open(page);
  const sheet = await check(page);
  await expect(sheet).toContainText("6 rules passed");
  await expect(sheet).toContainText("No baseline");
  await sheet.getByRole("button", { name: "Save baseline" }).click();
  await expect(sheet).toContainText("Baseline saved");
  const saved = await page.evaluate(() => localStorage.getItem("baseline"));
  expect(saved).not.toContain("sentinel");
  expect(JSON.parse(saved).scope.route).toBe("/pricing");
  await page.reload();
  await page.addScriptTag({ content: bundle });
  await page.locator("body > button").evaluate(el => {
    el.style.backgroundColor = "red";
    el.style.borderRadius = "10px";
    el.style.height = "66px";
  });
  await check(page);
  const rules = sheet.getByRole("region", { name: "Design system" });
  await expect(rules).toContainText("2 issues");
  await expect(rules).toContainText("--brand → rgb(255, 0, 0)");
  await expect(rules).toContainText("6px → 10px");
  const regression = sheet.getByRole("region", { name: "Regression test" });
  await expect(regression).toContainText("3 changes since build first");
  await expect(regression).toContainText("66px");
  await expect(sheet.getByRole("button", { name: /Replace baseline/ })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("baseline"))).toBe(saved);
  await page.locator("body > button").evaluate(el => el.removeAttribute("style"));
  await sheet.getByRole("button", { name: "Run again" }).click();
  await expect(regression).toContainText("Layout and styles match");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Feedback tools/ })).toBeFocused();
});

test("a valid layout change still needs confirmation to replace the baseline", async ({ page }) => {
  await open(page, () => { window.temporary = true; });
  const sheet = await check(page);
  await sheet.getByRole("button", { name: "Save baseline" }).click();
  await expect(sheet).toContainText("Baseline saved");
  await page.keyboard.press("Escape");
  await page.evaluate(() => { document.querySelector("h1").style.fontSize = "18px"; });
  await check(page);
  await expect(sheet).toContainText("6 rules passed");
  await expect(sheet).toContainText("20px → 18px");
  await sheet.getByRole("button", { name: "Replace baseline" }).click();
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toContainText("20px → 18px");
  await sheet.getByRole("button", { name: "Replace baseline" }).click();
  await sheet.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(sheet).toContainText("Baseline saved");
  await sheet.getByRole("button", { name: "Run again" }).click();
  await expect(sheet).toContainText("Layout and styles match");
  expect(await page.evaluate(() => localStorage.getItem("baseline"))).toBeNull();
});

test("rejects stale approvals, reports storage failure and retries", async ({ page }) => {
  await open(page);
  const sheet = await check(page);
  await page.evaluate(() => { document.querySelector("h1").style.fontSize = "18px"; });
  const save = sheet.getByRole("button", { name: "Save baseline" });
  await save.click();
  await expect(sheet.getByRole("alert")).toContainText("page or baseline changed");
  await page.evaluate(() => { window.storageFailed = true; });
  await save.click();
  await expect(sheet.getByRole("alert")).toContainText("Couldn’t save");
  expect(await page.evaluate(() => localStorage.getItem("baseline"))).toBeNull();
  await page.evaluate(() => { window.storageFailed = false; });
  await save.click();
  await expect(sheet).toContainText("Baseline saved");
});

test("protects private and ignored targets and refuses hidden, missing and ambiguous matches", async ({ page }) => {
  await open(page);
  const result = await page.evaluate(async () => {
    const { snapshot } = await window.inspectDesign();
    document.querySelector("h1").hidden = true;
    document.body.append(document.querySelector("body > button").cloneNode(true));
    const inaccessible = await window.inspectDesign({ loadBaseline: () => snapshot });
    const skipped = await window.inspectDesign({
      targets: ["input", "private", "ignored", "masked", "missing"].map(id => ({ id, rules: { color: "#fff" } })),
    });
    return { inaccessible, skipped };
  });
  expect(result.inaccessible.violations.map(v => v.actual)).toEqual(["Unavailable", "Multiple matches"]);
  expect(result.inaccessible.changes.map(change => change.id)).toEqual(["title", "cta"]);
  expect(result.skipped.checked).toBe(0);
  expect(result.skipped.violations).toHaveLength(5);
  expect(result.skipped.snapshot.targets.every(target => target.values === null)).toBe(true);
  expect(JSON.stringify(result)).not.toContain("sentinel");
});

test("compares across builds and scroll positions but rejects incompatible or corrupt baselines", async ({ page }) => {
  await open(page);
  const result = await page.evaluate(async () => {
    const { snapshot } = await window.inspectDesign();
    window.scrollTo(0, 500);
    const compare = baseline => window.inspectDesign({ buildId: "next", loadBaseline: () => baseline });
    const matching = await compare(snapshot);
    const others = Object.keys(snapshot.scope).map(key => ({ ...snapshot, scope: { ...snapshot.scope, [key]: "other" } }));
    others.push({ ...snapshot, targets: [] }, { ...snapshot, targets: [null, null] }, { version: 2 });
    return { matching, others: await Promise.all(others.map(compare)) };
  });
  expect(result.matching).toMatchObject({ comparison: "compared", changes: [], violations: [], baselineBuildId: "first" });
  for (const item of result.others) expect(item).toMatchObject({ comparison: "incompatible", changes: [], baselineBuildId: "" });
});

test("resolves color names, CSS tokens and rem-based scales in the target's context", async ({ page }) => {
  await open(page);
  const result = await page.evaluate(() => {
    document.documentElement.style.fontSize = "20px";
    document.querySelector("body > button").style.setProperty("--space", ".4rem .8rem");
    return window.inspectDesign({ targets: [{ id: "cta", rules: {
      padding: "--space", color: "white", backgroundColor: "var(--brand)", borderRadius: "0.3rem",
    } }] });
  });
  expect(result).toMatchObject({ checked: 4, violations: [], comparison: "none" });
});

test("the tool is opt-in and invalid rules cannot silently pass", async ({ page }) => {
  await open(page, () => { window.disabledChecks = true; });
  await page.getByRole("button", { name: "Feedback tools" }).click();
  await expect(page.getByRole("menuitemradio", { name: /Build a tour/ })).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: /Design checks/ })).toHaveCount(0);
  for (const rules of [{}, { backgroundImage: "none" }, { color: "--missing" }, { gap: [] }]) {
    await expect(page.evaluate(rules => window.inspectDesign({ targets: [{ id: "cta", rules }] }), rules)).rejects.toThrow();
  }
});

// Pin the icon-only bar to real pixels. Text rendering varies by OS, so check
// typography, colour, spacing and shape on the rendered controls separately.
for (const [device, viewport] of [
  ["desktop", { width: 1280, height: 800 }],
  ["phone", { width: 390, height: 844 }],
]) {
  test.describe(device, () => {
    test.use({ viewport, hasTouch: device === "phone", isMobile: device === "phone" });
    test("review bar and check sheet match the Threadmark design system", async ({ page }, testInfo) => {
      await open(page);
      const bar = page.locator(".tm-bar--idle");
      testInfo.snapshotSuffix = "";
      await expect(bar).toHaveScreenshot(`review-bar-${device}.png`, { maxDiffPixels: 8 });
      await expect(bar).toHaveCSS("background-color", "rgb(14, 23, 20)");
      await expect(bar).toHaveCSS("border-radius", "8px");
      const sheet = await check(page);
      await expect(sheet).toHaveCSS("color", "rgb(251, 250, 246)");
      await expect(sheet).toHaveCSS("font-family", /^"Threadmark Geist",/);
      const save = sheet.getByRole("button", { name: "Save baseline" });
      await expect(save).toHaveCSS("background-color", "rgb(224, 243, 84)");
      await expect(save).toHaveCSS("color", "rgb(14, 23, 20)");
      await expect(save).toHaveCSS("border-radius", "6px");
      await expect(save).toHaveCSS("font-size", "13px");
      await expect(save).toHaveCSS("font-weight", "600");
      await expect(save).toHaveCSS("padding", "7px 12px");
      await sheet.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
      await expect(sheet).toBeInViewport({ ratio: 1 });
      expect(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      const bounds = await sheet.boundingBox();
      if (device === "phone") {
        expect(bounds.width).toBe(viewport.width);
        expect(Math.round(bounds.y + bounds.height)).toBe(viewport.height);
        expect((await save.boundingBox()).height).toBeGreaterThanOrEqual(44);
      } else {
        expect(bounds.width).toBe(440);
        expect(bounds.x * 2 + bounds.width).toBe(viewport.width);
      }
      await page.keyboard.press("Shift+Tab");
      await expect(save).toBeFocused();
      await expect(save).toHaveCSS("outline-color", "rgb(241, 87, 34)");
      await expect(save).toHaveCSS("outline-width", "2px");
      await page.keyboard.press("s");
      await expect(sheet).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(sheet.getByRole("button", { name: "Close design checks" })).toBeFocused();
    });
  });
}

test("the tools menu fits short windows and all entries are reachable", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 300 });
  await open(page);
  await page.getByRole("button", { name: "Feedback tools" }).click();
  const menu = page.getByRole("menu", { name: "Feedback tools" });
  await expect(menu).toBeInViewport({ ratio: 1 });
  await expect(menu.getByRole("menuitemradio", { name: /^Comment/ })).toBeFocused();
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitemradio", { name: /Build a tour/ })).toBeInViewport();
  await page.keyboard.press("ArrowUp");
  await expect(menu.getByRole("menuitemradio", { name: /Design checks/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Design checks" })).toBeInViewport();
});
