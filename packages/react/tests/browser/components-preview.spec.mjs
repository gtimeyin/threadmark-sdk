import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { makeProject, NEXT_APP, preview, VITE_APP } from "../fixtures/preview-projects.mjs";

test.use({ viewport: { width: 1280, height: 800 } });

async function openPreview(page, files, packages) {
  const project = await makeProject(files, packages);
  const running = await preview(project.root);
  expect(running.url, running.err()).toBeTruthy();
  const show = async (name) => { await page.goto("about:blank"); await page.goto(`${running.url}#${name}`); };
  return { root: project.root, show, frame: page.frameLocator("#frame"), close: async () => { await page.goto("about:blank"); await running.stop(); await project.remove(); } };
}

test("shows real components with the app's styles, and changes them from the controls", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, VITE_APP);
  try {
    await show("Button");
    const button = frame.getByRole("button", { name: "Save it" });
    await expect(button).toHaveCSS("background-color", "rgb(3, 93, 71)");
    await expect(button).toHaveAttribute("data-tone", "loud");
    await page.getByRole("group", { name: "tone" }).getByRole("button", { name: /calm/ }).click();
    await expect(button).toHaveAttribute("data-tone", "calm");
    await page.getByLabel("Content").fill("Send");
    await expect(frame.getByRole("button", { name: "Send" })).toBeVisible();
    await expect(page.locator("#code")).toHaveText("<Button>Send</Button>");

    await show("Table.Row");
    await expect(frame.locator("table tr td")).toHaveText("Ada");
    await expect(page.getByRole("button", { name: "In Table" })).toHaveAttribute("aria-pressed", "true");

    await show("Broken");
    await expect(page.locator("#problem")).toContainText("No theme found");

    await show("Caller");
    await expect(frame.getByText("Status: 503 rejected")).toBeVisible();
  } finally { await close(); }
});

test("groups components and switches library, and a reload keeps both", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, {
    ...VITE_APP,
    "src/parts/note.tsx": "export function Note({ children }: { children: React.ReactNode }) { return <p>{children}</p>; }",
    "src/pages/a.tsx": `import { Note } from "../parts/note"; export const A = () => <Note>One</Note>;`,
    "src/pages/b.tsx": `import { Note } from "../parts/note"; export const B = () => <Note>Two</Note>;`,
  });
  try {
    await show("Button");
    await page.getByLabel("Group by").selectOption("Type");
    const buttons = page.getByRole("group", { name: "Buttons" });
    await expect(buttons.getByRole("button", { name: /^Button/ })).toHaveAttribute("aria-current", "true");
    const heading = page.getByRole("button", { name: /^Buttons/ });
    await heading.click();
    await expect(heading).toHaveAttribute("aria-expanded", "false");
    await expect(buttons).toBeHidden();
    // Searching looks inside closed groups too.
    await page.getByLabel("Find a component").fill("butt");
    await expect(buttons).toBeVisible();
    await expect(page.locator("#names .head")).toHaveCount(1);
    await page.getByLabel("Find a component").fill("");

    await page.getByLabel("Library").selectOption("Shared across the app");
    await expect(frame.getByText("One")).toBeVisible();
    await page.reload();
    await expect(page.locator("#title")).toHaveText("Note");
    await expect(page.getByLabel("Library").locator("option:checked")).toHaveText("Shared across the app");
    await expect(frame.getByText("One")).toBeVisible();
    await page.getByLabel("Library").selectOption("src/ui");
    await expect(page.getByLabel("Group by").locator("option:checked")).toHaveText("Type");
  } finally { await close(); }
});

test("shows Next.js components with links that stay put", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, NEXT_APP, ["react", "react-dom", "scheduler", "vite"]);
  try {
    await show("NavLink");
    const link = frame.getByRole("link", { name: "Pricing" });
    await expect(link).toHaveCSS("color", "rgb(241, 87, 34)");
    await expect(link).toHaveAttribute("data-path", "/");
    await expect(link).toHaveAttribute("data-key", "none");
    await link.click();
    await expect(page.locator("#event")).toHaveText("Link to /a");
    await expect(link).toBeVisible();
  } finally { await close(); }
});

for (const [kind, files, packages, name, path] of [
  ["Vite", VITE_APP, undefined, "Broken", "src/ui/broken.tsx"],
  ["Next.js", NEXT_APP, ["react", "react-dom", "scheduler", "vite"], "Tag", "src/ui/tag.tsx"],
]) {
  test(`shows an edit to a component without restarting (${kind})`, async ({ page }) => {
    const { root, show, frame, close } = await openPreview(page, files, packages);
    try {
      await show(name);
      if (kind === "Vite") await expect(page.locator("#problem")).toContainText("No theme found");
      else await expect(frame.getByText("New", { exact: true })).toBeVisible();
      const source = await readFile(join(root, path), "utf8");
      await writeFile(join(root, path), kind === "Vite" ? "export function Broken({ label }: { label: string }) { return <p>Mended {label}</p>; }" : source.replace("<span>", "<span>Brand "));
      await expect(frame.getByText(kind === "Vite" ? "Mended Oh" : "Brand New")).toBeVisible({ timeout: 10_000 });
      await expect(page.locator("#problem")).toBeHidden();
    } finally { await close(); }
  });
}

test("shows the project's tokens in both themes, and follows edits", async ({ page }) => {
  const { root, show, close } = await openPreview(page, VITE_APP);
  try {
    await show("Button");
    await page.getByRole("link", { name: "Colors" }).click();
    await expect(page.getByRole("heading", { name: "Colors" })).toBeVisible();
    const accent = page.getByRole("button", { name: /^accent/ });
    await expect(accent).toContainText("rgb(3, 93, 71)");
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    await expect(accent).toContainText("rgb(224, 243, 84)");
    await accent.click();
    await expect(page.getByLabel("Details")).toContainText("var(--brand) → rgb(3, 93, 71)");
    await expect(page.getByLabel("Details")).toContainText("src/app.css");

    await page.getByRole("link", { name: "Typography" }).click();
    await expect(page.getByRole("link", { name: "Typography" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByLabel("Details")).toBeHidden();
    await expect(page.getByText("The quick brown fox")).toHaveCSS("font-size", "32px");
    await expect(page.getByText("The quick brown fox")).toHaveCSS("font-weight", "600");
    await page.getByLabel("Find a token").fill("radius");
    await expect(page.getByRole("heading", { name: "Radius" })).toBeVisible();
    await expect(page.getByRole("button", { name: /radius-md/ })).toContainText("6px");

    const css = join(root, "src/app.css");
    await writeFile(css, (await readFile(css, "utf8")).replace("--radius-md: 6px", "--radius-md: 10px"));
    await expect(page.getByRole("button", { name: /radius-md/ })).toContainText("10px", { timeout: 10_000 });
    await page.getByRole("link", { name: "Components" }).click();
    await expect(page.locator("#title")).toHaveText("Button");
    // Typography is one click from any component, and a light page stays light on the way.
    await page.goto(`${page.url().split("#")[0]}?theme=light`);
    await page.getByRole("link", { name: "Typography" }).click();
    await expect(page.getByRole("heading", { name: "Typography" })).toBeVisible();
    await expect(page.locator("#threadmark-tokens")).toHaveAttribute("data-theme", "light");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Typography" })).toBeVisible();
  } finally { await close(); }
});
