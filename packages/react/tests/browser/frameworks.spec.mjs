import { build } from "esbuild";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { makeProject, preview } from "../fixtures/preview-projects.mjs";

const example = new URL("../../../../examples/frameworks/", import.meta.url);
const frameworks = [
  {
    name: "ReviewAction",
    ready: "Reviewed · 2",
    files: ["src/ui/ReviewAction.vue", "src/Reviews.vue"],
    deps: ["vue", "@vitejs", "@vue"],
    before: "Review changes · 3",
    after: "Reviewed · 3",
    snippet: '<ReviewAction label="Update" :count="3"',
    color: "rgb(3, 93, 71)",
  },
  {
    name: "TaskCounter",
    ready: "Add task · 3",
    files: ["src/ui/TaskCounter.svelte", "src/Tasks.svelte"],
    deps: ["svelte", "@sveltejs"],
    before: "Add task · 4",
    after: "Add task · 5",
    snippet: '<TaskCounter label="Update" count={4}',
    color: "rgb(240, 250, 245)",
  },
  {
    name: "ApprovalAction",
    ready: "Approved · 2",
    files: ["src/ui/approve.component.ts", "src/ui/approve.html", "src/ui/approve.css", "src/approvals.ts"],
    deps: ["@angular", "rxjs", "tslib"],
    before: "Approve release · 2",
    after: "Approved · 2",
    snippet: '<review-approval label="Update" [count]="2"',
    color: "rgb(20, 32, 28)",
  },
  {
    name: "PublishAction",
    ready: "Published",
    files: ["src/ui/PublishAction.js", "index.html"],
    deps: [],
    before: "Publish library",
    after: "Published",
    snippet: '<publish-action label="Update">',
    color: "rgb(224, 243, 84)",
  },
];

// Each checkout has only its own framework and Vite. A project entrypoint,
// custom provider or React shim must never be necessary for this workflow.
for (const { name, files, deps, before, after, snippet, color } of frameworks) {
  test(name + " uses its native runtime for automatic previews, controls, variants and docs", async ({ page }) => {
    const sources = {
      "package.json": { name: "preview-app", type: "module" },
      "threadmark.preview.js": 'throw Error("excluded setup")',
    };
    for (const file of files) sources[file] = await readFile(new URL(file, example), "utf8");
    const project = await makeProject(sources, ["vite", ...deps]);
    const running = await preview(project.root, ["--no-setup"]);
    const forbidden = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (/threadmark\.preview|\breact(?:-dom)?(?:[._/]|$)/.test(new URL(request.url()).pathname))
        forbidden.push(request.url());
    });
    try {
      expect(running.url, running.err()).toBeTruthy();
      await page.goto(running.url + "#" + name);
      const button = page.frameLocator("#frame").getByRole("button");
      await expect(button).toHaveText(before, { timeout: 12000 });
      await expect(button).toHaveCSS("background-color", color);
      const disabled = page.getByLabel("disabled", { exact: true });
      await expect(disabled).toHaveCount(1);
      await disabled.check();
      await expect(button).toBeDisabled();
      await disabled.uncheck();
      await expect(button).toBeEnabled();
      await button.click();
      await expect(button).toHaveText(after);
      await page.getByLabel("label", { exact: true }).fill("Update");
      await expect(button).toContainText("Update");
      await expect(page.locator("#code")).toContainText(snippet);
      await page.getByLabel("Variant name").fill("Updated");
      await page.getByLabel("Variant name").press("Enter");
      await page.reload();
      await page.getByLabel("Saved variants").selectOption("Updated");
      await expect(button).toContainText("Update");
      await page.getByRole("button", { name: "Docs", exact: true }).click();
      await expect(page.locator(".documentation table")).toContainText("label");
      await expect(page.locator(".documentation")).toContainText(snippet);
      expect(forbidden).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await running.stop();
      await project.remove();
    }
  });
}

test.use({ viewport: { width: 1440, height: 960 } });
let overlay;
for (const { name, files, deps, before, ready } of frameworks) {
  test(name + " runs stories, MDX and source round-trips without Storybook or React peers", async ({ page }) => {
    test.setTimeout(60_000);
    const stem = files[0].replace(/\.[^.]+$/, "");
    const sources = { "package.json": { name: "authoring-app", type: "module" } };
    for (const file of [...files, stem + ".threadmark.js", stem + ".mdx"]) {
      sources[file] = await readFile(new URL(file, example), "utf8");
    }
    const project = await makeProject(sources, ["vite", "@mdx-js", ...deps]);
    let running = await preview(project.root, ["--write-stories"]);
    const errors = [],
      forbidden = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (/storybook|\breact(?:-dom)?(?:[._/]|$)/.test(new URL(request.url()).pathname)) forbidden.push(request.url());
    });
    try {
      expect(running.url, running.err()).toBeTruthy();
      await page.goto(running.url + "#" + name);
      const button = page.frameLocator("#frame").getByRole("button");
      await expect(button).toHaveText(before, { timeout: 12_000 });
      await page.getByLabel("Stories", { exact: true }).selectOption({ index: 1 });
      const status = page.locator("#interactionStatus");
      await expect(status).toHaveText("Passed", { timeout: 12_000 });
      await expect(button).toHaveText(ready);
      await page.getByRole("button", { name: "Debug", exact: true }).click();
      await expect(page.locator("#steps")).toContainText("paused");
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(status).toHaveText("Passed");
      await page.getByRole("button", { name: "Docs", exact: true }).click();
      const guide = page.frameLocator("#guide");
      await expect(guide.getByRole("heading")).toContainText("guidance");
      await guide.getByRole("button").click();
      await expect(guide.getByRole("button")).toHaveText(ready);
      await page.getByRole("button", { name: "Canvas", exact: true }).click();
      await page.getByLabel("Stories", { exact: true }).selectOption({ index: 0 });
      await expect(button).toHaveText(before);
      await page.getByLabel("label", { exact: true }).fill("New release");
      await page.getByLabel("Variant name").fill("Updated");
      await page.getByLabel("Variant name").press("Enter");
      const save = page.getByRole("button", { name: "Save as story" });
      const create = page.getByRole("button", { name: "Create story" });
      await save.click();
      await expect(page.locator(".story-review strong")).toContainText(".threadmark.js");
      const file = join(project.root, await page.locator(".story-review strong").innerText());
      await expect(readFile(file)).rejects.toThrow(/ENOENT/);
      const code = await page.locator(".story-review pre").textContent();
      expect(code).not.toMatch(/react|storybook/i);
      await create.click();
      await expect(page.locator("#variants")).toContainText("Created src/ui/");
      expect(await readFile(file, "utf8")).toBe(code);
      await save.click();
      await create.click();
      await expect(page.locator("#variants")).toContainText("already exists");
      await page.getByRole("button", { name: "Use Storybook CSF" }).click();
      await expect(page.locator(".story-review strong")).toContainText(".stories.js");
      await create.click();
      await expect(page.locator("#variants")).toContainText("with --storybook");
      expect(await readFile(file.replace(".threadmark.js", ".stories.js"), "utf8")).toBe(code);
      await page.goto("about:blank");
      await running.stop();
      running = await preview(project.root);
      await page.goto(running.url + "#" + name);
      const stories = page.getByLabel("Stories", { exact: true });
      await expect(stories.locator("option")).toHaveCount(3);
      await stories.selectOption({ label: name + " / Updated" });
      await expect(button).toContainText("New release", { timeout: 12_000 });
      await expect(page.getByRole("button", { name: "Save as story" })).toHaveCount(0);
      await page.goto("about:blank");
      await running.stop();
      running = await preview(project.root, ["--storybook"]);
      await page.goto(running.url + "#" + name);
      await expect(stories.locator("option")).toHaveCount(4);
      await expect(stories.locator("option").last()).toHaveText(name + " / Updated · Storybook");
      await stories.selectOption({ index: 3 });
      await expect(button).toContainText("New release", { timeout: 12_000 });
      await expect(page.locator("#storySource")).toContainText(".stories.js");
      expect(forbidden).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await running.stop();
      await project.remove();
    }
  });

  test(name + " accepts actual feedback through the standalone overlay", async ({ page }) => {
    const sources = { "package.json": { name: "overlay-app", type: "module" } };
    for (const file of files) sources[file] = await readFile(new URL(file, example), "utf8");
    const project = await makeProject(sources, ["vite", ...deps]);
    const running = await preview(project.root, ["--no-setup"]);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await page.goto(running.url + "#" + name);
      const target = page.frameLocator("#frame").getByRole("button", { name: before });
      await expect(target).toBeVisible({ timeout: 12_000 });
      const frame = await (await page.locator("#frame").elementHandle()).contentFrame();
      overlay ??= (
        await build({
          entryPoints: ["threadmark-react/overlay"],
          bundle: true,
          format: "iife",
          globalName: "ThreadmarkSDK",
          write: false,
          minify: true,
          logLevel: "error",
        })
      ).outputFiles[0].text;
      await frame.addScriptTag({ content: overlay });
      await frame.evaluate(() => {
        window.review = window.ThreadmarkSDK.mountThreadmark({
          projectKey: "demo",
          environment: "production",
          enabled: true,
          onStatusChange: (status) => {
            window.statuses = status;
          },
        });
      });
      await expect.poll(() => frame.evaluate(() => window.statuses)).toBe("disabled");
      await expect(frame.locator("[data-threadmark-root]")).toHaveCount(0);
      await frame.evaluate(() =>
        window.review.update({
          environment: "local",
          onFeedbackCreate: (feedback) => {
            window.saved = feedback.comment;
          },
        }),
      );
      await frame.locator(".tm-launcher").click();
      await target.click();
      const field = frame.locator("#tm-comment");
      await field.fill("Check this action");
      await field.press("Enter");
      await expect.poll(() => frame.evaluate(() => window.saved)).toBe("Check this action");
      await frame.evaluate(() => {
        window.review.unmount();
        window.review.unmount();
      });
      await expect(frame.locator("[data-threadmark-root]")).toHaveCount(0);
      await expect(target).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await running.stop();
      await project.remove();
    }
  });
}
