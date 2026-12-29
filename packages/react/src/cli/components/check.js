// Headless counterpart of components preview. Playwright belongs to the
// consuming project and is never loaded by the SDK's browser entry points.
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { startPreview } from "./preview/server.js";
import { EXAMPLE_FILE } from "./scan.js";

const FORMAT = "threadmark.checks/1";
const BASELINE = "threadmark.pixels/1";
const viewport = { width: 960, height: 640 };
const identity = entry => JSON.stringify([entry.file, entry.name, entry.story?.file, entry.story?.export, entry.variant, entry.browser, entry.theme, entry.viewport]);
const label = entry => [entry.name, entry.story?.name, entry.variant, entry.browser, entry.theme, entry.viewport].filter(Boolean).join(" / ") + " (" + entry.file + ")";

function dimensions(options) {
  const list = (key, fallback, valid) => {
    const values = [...new Set((options[key] ?? fallback).split(","))];
    if (values.some(value => !valid(value))) throw Error("Invalid --" + key + " value.");
    return values;
  };
  const browsers = list("browser", "chromium", s => ["chromium", "firefox", "webkit"].includes(s));
  const themes = list("theme", "light", s => ["light", "dark"].includes(s));
  const sizes = list("viewport", "960x640", s => /^\d{2,4}x\d{2,4}$/.test(s) && s.split("x").every(n => Number(n) >= 64 && Number(n) <= 4096));
  return { browsers, themes, sizes, matrix: !!(options.browser || options.theme || options.viewport) };
}

async function savedCases(options, list) {
  const text = await readFile(resolve(options.cwd, options.variants), "utf8");
  if (text.length > 2_000_000) throw Error("Variant file too large.");
  const data = JSON.parse(text);
  if (data?.format !== "threadmark.variants/1" || !Array.isArray(data.items) || !data.items.length) throw Error("Choose an exported Threadmark variants file.");
  const seen = new Set();
  return data.items.map(item => {
    const entry = list.find(e => e.file === item.file && e.name === item.name && (e.story ? e.story.file + "#" + e.story.export : "") === (item.story || ""));
    if (!entry) throw Error("Unknown component or story in variants file. Use --stories for story variants.");
    if (typeof item.variant !== "string" || !item.variant.trim() || !item.state?.args || Array.isArray(item.state.args) || typeof item.state.args !== "object") throw Error("Invalid saved variant.");
    const result = { ...entry, variant: item.variant, state: item.state };
    const key = identity(result);
    if (seen.has(key)) throw Error("Duplicate saved variant.");
    seen.add(key);
    return result;
  });
}
const setupFile = /(?:^|\/)threadmark\.preview\.[cm]?[jt]sx?$/i;

function playwrightFor(root) {
  const fromApp = createRequire(join(root, "package.json"));
  for (const name of ["playwright", "@playwright/test"]) {
    let path;
    try { path = fromApp.resolve(name); } catch { continue; }
    return fromApp(path);
  }
  throw Error("Install Playwright in the project with npm install -D playwright, then run npx playwright install chromium.");
}

// Limit replacement to our own format. Never write a partial baseline on a
// failed check, replace a symlink, or follow a file path from the report.
async function previous(path, format) {
  let stat;
  try { stat = await lstat(path); } catch (error) { if (error.code === "ENOENT") return null; throw error; }
  if (stat.isFile()) {
    const value = JSON.parse(await readFile(path, "utf8"));
    if (value?.format === format) return value;
  }
  throw Error("Choose a different file. This path is not a " + format + " file: " + path);
}

async function save(path, data) {
  await mkdir(dirname(path), { recursive: true });
  const temp = path + "." + randomUUID() + ".tmp";
  await writeFile(temp, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  try { await rename(temp, path); } finally { await unlink(temp).catch(() => {}); }
}

async function cases(preview, options, issues) {
  const list = [];
  if (options.stories) {
    for (const issue of preview.checked.storyIssues || []) issues.push(issue.file + " · " + issue.message);
  }
  for (const file of preview.checked.unreadable) {
    if (options.stories ? preview.checked.storyFiles?.includes(file) : !EXAMPLE_FILE.test(file)) issues.push("Unreadable source file: " + file);
  }
  for (const [index, folder] of preview.folders.entries()) {
    if (options.library !== undefined && index !== preview.first) continue;
    const library = folder === null ? "Shared across the app" : folder || ".";
    const { components } = await preview.load(index);
    for (const { file, name, uses, stories } of components) {
      if (options.stories) {
        for (const story of stories || []) list.push({ library, file, name, story });
      } else if (uses > 0) list.push({ library, file, name });
    }
  }
  if (!list.length) issues.push(!options.stories ? "No automatic previews were found." : options.storybook
    ? "No supported stories were found." : "No Threadmark stories found. Use --stories --storybook to include CSF.");
  return list;
}

async function inspect(page, entry, url, options) {
  const target = new URL(url);
  target.searchParams.set("library", entry.library);
  target.searchParams.set("file", entry.file);
  target.searchParams.set("tile", "1");
  if (entry.story) target.searchParams.set("story", entry.story.file + "#" + entry.story.export);
  target.hash = encodeURIComponent(entry.name);
  if (entry.state || entry.theme) {
    await page.addInitScript(({ state, theme, fixed }) => {
      if (window === top) window.__threadmarkCase = { state, theme, fixed };
      else if (theme) {
        const apply = () => {
          document.documentElement.dataset.theme = theme;
          document.documentElement.style.colorScheme = theme;
          document.documentElement.classList.toggle("dark", theme === "dark");
        };
        if (document.documentElement) apply();
        else document.addEventListener("DOMContentLoaded", apply, { once: true });
      }
    }, { state: entry.state, theme: entry.theme, fixed: !!options.viewport });
  }
  await page.goto(target.href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.dataset.state === "ok" || document.querySelector("#problem")?.hidden === false);
  await page.waitForTimeout(250);
  const result = await page.evaluate(async ({ name, story, a11y, baseline, moduleUrl }) => {
    const frame = document.querySelector("#frame");
    const problem = document.querySelector("#problem");
    const interaction = story && JSON.parse(document.querySelector("#interactions").dataset.result || "null");
    if (!problem.hidden || document.body.dataset.state !== "ok" || story && interaction?.status !== "passed") {
      const reason = problem.querySelector("strong").textContent || "Story did not complete";
      return { rendered: false, ...(interaction && { interaction }), failure: interaction?.status === "failed" ? "Story lifecycle or play failed" : reason };
    }
    if (document.querySelector("#title").textContent !== name || document.querySelector("#story").value !== story) throw Error("Incorrect preview selection");
    const doc = frame.contentDocument;
    await doc.fonts.ready;
    const items = [...doc.querySelectorAll("[data-threadmark-target] *, body > :not(#threadmark-preview), body > :not(#threadmark-preview) *")]
      .filter(el => !el.matches("script, style, vite-error-overlay, [data-threadmark-sized]") && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    const visible = items.length && await new Promise(resolve => {
      const observer = new IntersectionObserver(entries => {
        observer.disconnect();
        resolve(entries.some(({ intersectionRect: rect }) => rect.width > 1 && rect.height > 1));
      });
      items.forEach(el => observer.observe(el));
    });
    if (!visible || doc.querySelector("vite-error-overlay")) throw Error("Nothing visible in the canvas");
    const result = { rendered: true, ...(interaction && { interaction }) };
    if (!a11y && !baseline) return result;
    const tools = await import(/* @vite-ignore */ moduleUrl);
    if (a11y) {
      const report = await tools.scanAccessibility(frame);
      const rule = item => ({ id: item.id, impact: item.impact, nodes: item.nodes.length });
      result.accessibility = { engine: report.testEngine.version, passed: report.passes.length, violations: report.violations.map(rule), incomplete: report.incomplete.map(rule) };
    }
    if (baseline) {
      // Hash decoded RGBA so PNG encoder metadata never affects comparisons.
      // No DOM, image bytes or prop values leave the browser.
      const { png, width, height } = await tools.capture(frame);
      const image = new Image();
      image.src = png;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, width, height).data;
      const digest = await crypto.subtle.digest("SHA-256", pixels);
      result.pixels = width + "x" + height + ":" + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
    }
    if (document.body.dataset.state !== "ok" || frame.contentDocument !== doc) throw Error("Canvas changed while checking");
    return result;
  }, { name: entry.name, story: target.searchParams.get("story") || "", a11y: options.a11y, baseline: !!options.baseline && !entry.browser, moduleUrl: new URL("checks.js", url).href });
  if (options.baseline && entry.browser && result.rendered) {
    // Capture real browser output, including native controls and cross-engine font rasterization.
    const png = await page.locator("#frame").screenshot({ animations: "disabled", caret: "hide" });
    result.pixels = await page.evaluate(async base64 => {
      const image = new Image();
      image.src = "data:image/png;base64," + base64;
      await image.decode();
      const { width, height } = image;
      const canvas = Object.assign(document.createElement("canvas"), { width, height });
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const hash = await crypto.subtle.digest("SHA-256", ctx.getImageData(0, 0, width, height).data);
      return width + "x" + height + ":" + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
    }, png.toString("base64"));
  }
  return result;
}

async function runCase(browser, url, entry, options) {
  const result = { ...entry, rendered: false, failures: [] };
  delete result.state;
  const [width, height] = entry.viewport?.split("x").map(Number) || [viewport.width, viewport.height];
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: entry.theme || "light", serviceWorkers: "block", locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce" });
  const origin = new URL(url).origin;
  let timeout;
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    await context.route("**/*", route => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.origin !== origin || request.method() !== "GET") return route.abort();
      let path;
      try { path = decodeURIComponent(target.pathname); } catch { return route.abort(); }
      if (setupFile.test(path) || !options.stories && (EXAMPLE_FILE.test(path) || options.storyFiles.has(path.slice(1)))) {
        result.failures.push("Requested an excluded module: " + path);
        return route.abort();
      }
      return route.continue();
    });
    page.on("pageerror", () => result.failures.push("Uncaught browser error"));
    const inspected = await Promise.race([inspect(page, entry, url, options), new Promise((_, reject) => {
      timeout = setTimeout(() => reject(Error("Canvas check timed out")), 30000);
    })]);
    const { failure, ...checks } = inspected;
    if (failure) result.failures.push(failure);
    Object.assign(result, checks);
    for (const item of result.accessibility?.violations || []) result.failures.push("Accessibility: " + item.id);
  } catch (error) {
    result.failures.push(error.message.split("\n")[0].slice(0, 240));
  } finally {
    clearTimeout(timeout);
    await context.close();
  }
  result.failures = [...new Set(result.failures)];
  return result;
}

export function compareBaseline(results, baseline) {
  const remaining = new Map(baseline.entries.map(entry => [identity(entry), entry]));
  for (const item of results) {
    const id = identity(item);
    const prior = remaining.get(id);
    remaining.delete(id);
    if (!prior) item.failures.push("New preview without a baseline");
    else if (item.pixels && prior.pixels !== item.pixels) item.failures.push("Changed pixels");
  }
  return [...remaining.values()].map(entry => "Missing preview: " + label(entry));
}

function textReport(report) {
  const lines = [(report.mode === "storybook" ? "stories" : report.mode) + " · " + report.rendered + "/" + report.total + " rendered · " + report.passed + " passed"];
  for (const issue of report.issues) lines.push("  " + issue);
  for (const item of report.results) {
    if (item.failures.length) lines.push("  " + label(item) + " · " + item.failures.join(", "));
    for (const step of item.interaction?.steps || []) {
      if (step.status === "failed") lines.push("    Failed step · " + step.label);
    }
    if (item.accessibility?.incomplete.length) lines.push("  " + label(item) + " · Manual review · " + item.accessibility.incomplete.map(rule => rule.id).join(", "));
  }
  if (report.baselineUpdated) lines.push("Saved visual baseline.");
  return lines.join("\n") + "\n";
}

export async function runChecks(options) {
  const { root, cwd, json, stdout, stderr, stories, updateBaseline } = options;
  const out = options.out && resolve(cwd, options.out);
  const path = options.baseline && resolve(cwd, options.baseline);
  const mode = !stories ? "automatic" : options.storybook ? "storybook" : "stories";
  const report = { format: FORMAT, mode, total: 0, rendered: 0, passed: 0, ok: false, issues: [], results: [] };
  if (options.variants) report.mode = stories ? "story-variants" : "variants";
  let axes;
  try { axes = dimensions(options); } catch (error) { stderr.write(error.message + "\n"); return 2; }
  let preview, browser, writeReport = false;
  try {
    if (out) {
      if (path === out) throw Error("Use separate report and baseline files.");
      await previous(out, FORMAT);
      writeReport = true;
    }
    const baseline = path && await previous(path, BASELINE);
    if (path && !baseline && !updateBaseline) throw Error("Baseline missing. Review the previews before using --update-baseline.");
    if (baseline && (baseline.mode !== report.mode || !Array.isArray(baseline.entries))) throw Error("Choose a valid baseline for " + report.mode + " mode.");
    const playwright = playwrightFor(root);
    preview = await startPreview({ root, library: options.library, noSetup: true, stories, storybook: options.storybook, quiet: true });
    const discovered = await cases(preview, options, report.issues);
    const list = options.variants ? await savedCases(options, discovered) : discovered;
    const storyFiles = new Set(preview.checked.storyFiles);
    report.total = list.length * axes.browsers.length * axes.themes.length * axes.sizes.length;
    if (list.length) for (const engine of axes.browsers) {
      try { browser = await playwright[engine].launch({ headless: true }); }
      catch (error) { report.issues.push(engine + " could not start. Run npx playwright install " + engine + ". " + error.message.split("\n")[0]); continue; }
      for (const theme of axes.themes) for (const size of axes.sizes) for (const item of list) {
        const entry = axes.matrix ? { ...item, browser: engine, theme, viewport: size } : item;
        report.results.push(await runCase(browser, preview.url, entry, { ...options, storyFiles }));
      }
      await browser.close();
      browser = null;
    }
    if (baseline && !updateBaseline) report.issues.push(...compareBaseline(report.results, baseline));
    report.rendered = report.results.filter(item => item.rendered).length;
    report.passed = report.results.filter(item => !item.failures.length).length;
    report.ok = report.total > 0 && report.total === report.passed && !report.issues.length;
    if (updateBaseline && report.ok) {
      const entries = report.results.map(({ file, name, story, variant, browser, theme, viewport, pixels }) => ({ file, name, story, variant, browser, theme, viewport, pixels }));
      await save(path, { format: BASELINE, mode: report.mode, entries });
      report.baselineUpdated = true;
    }
  } catch (error) {
    report.issues.push(error.message.split("\n")[0]);
    report.ok = false;
  } finally {
    try { await browser?.close(); } finally { await preview?.close(); }
  }
  if (writeReport) {
    try { await save(out, report); }
    catch (error) { stderr.write("Could not save report: " + error.message + "\n"); report.ok = false; }
  }
  stdout.write(json ? JSON.stringify(report, null, 2) + "\n" : textReport(report));
  return report.ok ? 0 : 1;
}
