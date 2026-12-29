import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, test } from "@playwright/test";
import { main } from "../../src/cli/main.js";

import { makeProject, NEXT_APP, preview, VITE_APP } from "../fixtures/preview-projects.mjs";

test.use({ viewport: { width: 1280, height: 800 } });

async function openPreview(page, files, packages, args) {
  const project = await makeProject(files, packages);
  const running = await preview(project.root, args);
  expect(running.url, running.err()).toBeTruthy();
  const show = async (name) => { await page.goto("about:blank"); await page.goto(`${running.url}#${name}`); };
  return { root: project.root, show, frame: page.frameLocator("#frame"), close: async () => { await page.goto("about:blank"); await running.stop(); await project.remove(); } };
}

test("saved variants default to Threadmark, export optional CSF and never overwrite", async ({ page }, testInfo) => {
  // Runs independent browser checks in addition to the interactive preview.
  testInfo.setTimeout(150_000);
  const { root, show, frame, close } = await openPreview(page, { ...VITE_APP,
    "src/App.tsx": 'import { Button } from "./ui/button"; export const App = () => <Button>Save</Button>',
    "src/ui/Button.mdx": 'import { Button } from "./button"\n\n# Button guidance\n\n<Button>Press here</Button>',
  }, ["react","react-dom","scheduler","vite","@vitejs","@mdx-js","playwright"], ["--write-stories"]);
  try {
    await show("Button");
    await frame.getByText("Save").waitFor();
    await page.getByRole("button", {name:"Docs",exact:true}).click();
    const guide = page.frameLocator("#guide");
    await expect(guide.getByText("Button guidance")).toBeVisible();
    await expect(guide.getByRole("button", {name:"Press here"})).toBeVisible();
    await page.getByRole("button", {name:"Canvas",exact:true}).click();
    await page.getByLabel("Content").fill("Save changes");
    await page.getByLabel("Variant name").fill("Quick save");
    await page.getByRole("button", {name:"Save", exact:true}).click();
    await page.reload();
    await page.getByLabel("Saved variants").selectOption("Quick save");
    await expect(frame.getByRole("button", { name: "Save changes" })).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button",{name:"Export JSON"}).click();
    const variants = testInfo.outputPath("variants.json");
    await (await download).saveAs(variants);
    await page.getByRole("button",{name:"Save as story"}).click();
    const file = join(root,"src/ui/button.Button.QuickSave.threadmark.jsx");
    await expect(page.locator(".story-review strong")).toContainText(".threadmark.jsx");
    await expect(page.locator(".story-review pre")).toContainText("Save changes");
    await expect(readFile(file)).rejects.toThrow(/ENOENT/);
    await page.getByRole("button",{name:"Create story"}).click();
    await expect(page.locator("#variants")).toContainText("Created src/ui/");
    const source = await readFile(file, "utf8");
    expect(source).toContain('export const QuickSave');
    expect(source).not.toMatch(/storybook/i);
    await page.getByRole("button",{name:"Save as story"}).click();
    await page.getByRole("button",{name:"Use Storybook CSF"}).click();
    await expect(page.locator(".story-review strong")).toContainText(".stories.jsx");
    await page.getByRole("button",{name:"Create story"}).click();
    await expect(page.locator("#variants")).toContainText("with --storybook");
    expect(await readFile(file.replace(".threadmark.jsx", ".stories.jsx"), "utf8")).toBe(source);
    await page.getByRole("button",{name:"Save as story"}).click();
    await page.getByRole("button",{name:"Create story"}).click();
    await expect(page.locator("#variants")).toContainText("already exists");
    expect(await readFile(file, "utf8")).toBe(source);
    for (const args of [["--variants", variants], ["--stories"], ["--stories","--storybook"], []]) {
      let json = "";
      const code = await main(["components","check","--json",...args], {cwd:root, stdout:{write:s=>json+=s},stderr:process.stderr});
      expect(code,json).toBe(0);
      const report = JSON.parse(json);
      expect(report.passed).toBe(args.includes("--storybook") ? 2 : 1);
      if (args[0] === "--variants") expect(report.results[0].variant).toBe("Quick save");
      if (args[0] === "--stories") {
        expect(report.results[0].story.export).toBe("QuickSave");
        expect(report.results.map(item => item.story.format)).toEqual(args.includes("--storybook") ? ["threadmark", "csf"] : ["threadmark"]);
      }
      expect(json).not.toContain("Save changes");
    }
  } finally { await close(); }
});

test("automatic previews keep literal children from other libraries and sibling descendant rules", async ({ page }) => {
  const files = { ...VITE_APP,
    "src/ui/status.jsx": 'export function Status({label}) { return <strong>{label}</strong> }',
    "src/parts/section.jsx": 'export function Section({children}) { return <section className="group"><div className="item">{children}</div></section> }',
    "src/parts/actions.css": '.group .item { padding: 12px }',
    "src/parts/other.jsx": 'import "./actions.css"; import {Section} from "./section"; export function Other({state}) { return <Section key={state} /> }',
    "src/pages/home.jsx": 'import { Section } from "../parts/section"; import {Status} from "../ui/status"; export const Home = () => <Section><div><Status label="In progress" /></div></Section>;',
  };
  const {show, frame, close} = await openPreview(page, files, undefined, ["--no-setup"]);
  try {
    await show("Button");
    await page.getByLabel("Library").selectOption("Shared across the app");
    await expect(frame.getByText("In progress", {exact:true})).toBeVisible();
    await expect(frame.locator(".item")).toHaveCSS("padding-top","12px");
  } finally { await close(); }
});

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

test("portable stories load global configuration and MSW, type and click, then pause and resume at named steps", async ({ page }) => {
  const files = { ...VITE_APP,
    ".storybook/preview.tsx": `
      import { initialize, mswLoader } from "msw-storybook-addon";
      import { http, HttpResponse } from "msw";
      initialize();
      export default {
        initialGlobals: { locale: "en" },
        beforeAll: () => { window.previewStarted = true; },
        parameters: { msw: { handlers: { profile: [http.get("/api/name", () => HttpResponse.json({ name: "Ada" }))] } } },
        decorators: [(Story, context) => <section aria-label={context.globals.locale}><Story /></section>],
        loaders: [mswLoader, async () => ({ user: await (await fetch("/api/name")).json() })]
      };`,
    "src/ui/Interaction.stories.tsx": `
      import { expect } from "storybook/test";
      import { Button } from "./button";
      export default { component: Button, loaders:[async () => ({suffix:"!"})] };
      export const Edit = {
        loaders: [async () => ({ prefix:"Hello" })],
        render: (args, {loaded}) => <form><input aria-label="Name" /><Button onClick={e=>e.currentTarget.textContent=e.currentTarget.form.elements[0].value}>Save</Button>
          <output>{loaded.prefix} {loaded.user.name}{loaded.suffix}</output></form>,
        async play({ canvas, userEvent, step }) {
          await expect(window.previewStarted).toBe(true);
          const profile = await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open("GET", "/api/name");
            xhr.onload = () => resolve(xhr.responseText);
            xhr.onerror = reject;
            xhr.send();
          });
          await expect(JSON.parse(profile).name).toBe("Ada");
          await expect((await fetch("/api/missing")).status).toBe(503);
          await step("Enter name", async () => userEvent.type(canvas.getByLabelText("Name"), "Grace"));
          await step("Submit", async () => {
            await userEvent.click(canvas.getByRole("button"));
            await expect(canvas.getByRole("button")).toHaveTextContent("Grace");
          });
        }
      };`,
  };
  const requests = [];
  page.on("request", req => { if (req.url().includes("/api/") || req.url().includes("mockServiceWorker")) requests.push(req.url()); });
  const { show, frame, close } = await openPreview(page, files, ["react","react-dom","scheduler","vite","@vitejs","@storybook","storybook","msw","@mswjs","msw-storybook-addon"], ["--storybook"]);
  try {
    await show("Button");
    await page.getByLabel("Stories", {exact:true}).selectOption({index:1});
    const status = page.locator("#interactionStatus");
    await expect(status).toHaveText("Passed", { timeout: 16000 });
    await expect(frame.getByLabel("en", {exact:true})).toContainText("Hello Ada!");
    await expect(frame.getByRole("button")).toHaveText("Grace");
    await page.getByRole("button",{name:"Debug",exact:true}).click();
    await expect(page.locator("#steps")).toContainText("Enter name · paused");
    await expect(frame.getByLabel("Name",{exact:true})).toHaveValue("");
    await page.getByRole("button",{name:"Next step"}).click();
    await expect(page.locator("#steps")).toContainText("Submit · paused");
    await expect(frame.getByLabel("Name",{exact:true})).toHaveValue("Grace");
    await page.getByRole("button",{name:"Continue",exact:true}).click();
    await expect(status).toHaveText("Passed");
    expect(requests).toEqual([]);
  } finally { await close(); }
});

test("Storybook imports stay optional, preserve CSF args and decorators, and isolate failing stories", async ({ page }) => {
  const files = { ...VITE_APP,
    "src/ui/index.ts": 'export { Button as Action } from "./button"',
    "src/ui/Button.stories.tsx": `import type {Meta} from "@storybook/react";
      import { Action } from "./index";
      const meta = { title:"Controls/Action", component:Action, args:{children:"Story label",tone:"calm"},
        argTypes:{tone:{options:["quiet","loud"],mapping:{quiet:"calm"}}},
        decorators:[(Story) => <section aria-label="Frame"><Story/></section>], excludeStories:["helper"] } satisfies Meta<typeof Action>;
      export default meta;
      export const helper = {};
      export const Primary = {name:"Buy now", args:{tone:"loud",onClick:()=>{}},
        render:(args, context)=><article title={context.title}><Action {...args}/></article>};
      const Template = args => <Action {...args}/>;
      export const FromTemplate = Template.bind({});
      FromTemplate.args = {...Primary.args, children:"Template"};
      FromTemplate.storyName = "My template";
      export const Broken = {render(){throw Error("Story error")}};`,
  };
  const requests = [];
  page.on("request", request => { if (request.url().includes("Button.stories")) requests.push(request.url()); });
  const { show, frame, close } = await openPreview(page, files, undefined, ["--storybook"]);
  try {
    await show("Button");
    const select = page.getByLabel("Stories", { exact: true });
    const button = frame.getByRole("button");
    await expect(button).toHaveText("Save it");
    await expect(select.locator("option")).toHaveText(["Automatic preview","Controls/Action / Buy now · Storybook","Controls/Action / My template · Storybook","Controls/Action / Broken · Storybook"]);
    expect(requests).toEqual([]);
    await select.selectOption({ index: 1 });
    await expect(frame.getByLabel("Frame").locator("article")).toHaveAttribute("title", "Controls/Action");
    await expect(button).toHaveText("Story label");
    await expect(button).toHaveAttribute("data-tone", "loud");
    await page.getByRole("group", { name: "tone" }).getByRole("button", { name: /^quiet/ }).click();
    await expect(button).toHaveAttribute("data-tone", "calm");
    await page.getByLabel("Content").fill("Pay now");
    await expect(button).toHaveText("Pay now");
    await select.selectOption({ index: 2 });
    await expect(button).toHaveText("Template");
    await page.reload();
    await expect(button).toHaveText("Template");
    await page.getByRole("button", { name: "Docs", exact: true }).click();
    await page.getByRole("button", { name: "Open in canvas" }).last().click();
    await expect(button).toHaveText("Cancel");
    await expect(select).toHaveValue("");
    await select.selectOption({ index: 3 });
    await expect(page.locator("#problem")).toContainText("Story error");
    await select.selectOption({ index: 0 });
    await expect(button).toHaveText("Save it");
    expect(requests.length).toBeGreaterThan(0);
  } finally { await close(); }
  const automatic = await openPreview(page, files, undefined, ["--no-setup"]);
  try {
    requests.length = 0;
    await automatic.show("Button");
    await expect(automatic.frame.getByRole("button")).toHaveText("Save it");
    await expect(page.locator("#story")).toBeHidden();
    expect(requests).toEqual([]);
  } finally { await automatic.close(); }
});

test("Docs shows declared types, real defaults, source notes and runnable usage examples", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, {
    ...VITE_APP,
    "src/ui/button.tsx": `/** Saves a draft. */
      export function Button({ tone = "calm", children }: {
        /** Visual emphasis. */
        tone?: "calm" | "loud"; children: React.ReactNode
      }) { return <button data-tone={tone}>{children}</button> }`,
  });
  try {
    await show("Button");
    await expect(page.locator("body")).toHaveAttribute("data-state", "ok");
    await page.getByRole("button", { name: "Docs", exact: true }).click();
    const docs = page.locator("#review");
    await expect(docs).toContainText("Saves a draft.");
    const tone = docs.locator("tbody tr").filter({ hasText: "tone" });
    await expect(tone).toContainText("Visual emphasis.");
    await expect(tone.locator("td")).toHaveText(['"calm" | "loud"', "Optional", '"calm"']);
    await expect(docs.locator("tr").filter({ hasText: "children" })).toContainText("Required");
    const cancel = docs.locator(".snippet").filter({ hasText: "Cancel" });
    await expect(cancel).toContainText("App.tsx");
    await cancel.getByText("Open in canvas").click();
    await expect(frame.getByRole("button")).toHaveText("Cancel");
  } finally { await close(); }
});

test("Accessibility runs local axe on the preview, identifies a missing button name and rechecks a fix", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, VITE_APP);
  try {
    await show("Button");
    await expect(frame.getByRole("button")).toHaveText("Save it");
    await page.getByLabel("Content").fill("");
    await expect(frame.getByRole("button")).toHaveText("");
    await page.getByRole("button", { name: "Accessibility" }).click();
    const panel = page.locator("#review");
    await expect(panel).toContainText("button-name");
    await expect(panel.locator(".finding code").first()).toContainText("button");
    await page.getByLabel("Content").fill("Save");
    await expect(panel.locator(".review-status")).toContainText("0 failed");
    await panel.getByText("Run again").click();
    await expect(panel).toContainText("axe-core");
    await expect(panel).not.toContainText("button-name");
  } finally { await close(); }
});

test("contrast uses the selected paper without the dot grid and keeps project backgrounds", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, { ...VITE_APP, "src/app.css": "p { color: #222; }" });
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const status = page.locator("#review .review-status");
  try {
    await show("Caller");
    await expect(frame.locator("p")).toContainText("Status");
    await expect(frame.locator("html")).toHaveCSS("background-image", /radial-gradient/);
    await click("Accessibility");
    await expect(status).toContainText("0 failed · 0 need review");
    await expect(frame.locator("html")).toHaveCSS("background-image", /radial-gradient/);
    await click("Dark");
    await expect(status).toContainText("1 failed");
    await expect(page.locator("#review .finding")).toContainText("color-contrast");
    await frame.locator("p").evaluate(el => { el.style.backgroundImage = "linear-gradient(white, gray)"; });
    await click("Run again");
    await expect(status).toContainText("0 failed · 1 need review");
    await expect(frame.locator("p")).toHaveCSS("background-image", /linear-gradient/);
  } finally { await close(); }
});

test("Changes detects pixel differences with identical geometry and survives reload", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, {
    ...VITE_APP, "src/app.css": ".btn{font:20px monospace;width:200px;height:60px}",
  });
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const pixels = page.locator(".pixel-status");
  try {
    await show("Button");
    await expect(frame.getByRole("button")).toHaveText("Save it");
    await click("Changes");
    await click("Save baseline");
    await click("Save screenshot");
    await expect(pixels).toContainText("Pixel match");
    await page.getByLabel("Content").fill("Read it");
    await expect(page.locator(".review-status")).toContainText("No layout or style differences");
    await expect(pixels).toContainText("changed pixels");
    await expect(page.getByRole("img", { name: "Changed pixels" })).toBeVisible();
    await click("Phone");
    await expect(pixels).toContainText("No screenshot");
    await page.reload();
    await expect(page.locator("body")).toHaveAttribute("data-state", "ok");
    await click("Changes");
    await expect(pixels).toContainText("Pixel match");
    await click("Delete screenshot");
    await click("Confirm removal");
    await expect(pixels).toContainText("No screenshot");
  } finally { await close(); }
});

test("Share exports a standalone library and imports feedback only for its original snapshots", async ({ page, browser }, info) => {
  const { show, close } = await openPreview(page, VITE_APP);
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const reviewer = await browser.newPage({ offline: true });
  const download = async (from, name, filename) => {
    const pending = from.waitForEvent("download");
    await from.getByRole("button", { name, exact: true }).click();
    const path = info.outputPath(filename);
    await (await pending).saveAs(path);
    return path;
  };
  try {
    for (const name of ["Button", "Table"]) {
      await show(name);
      await expect(page.locator("body")).toHaveAttribute("data-state", "ok");
      await click("Share");
      await click("Add snapshot");
      await expect(page.locator(".library")).toContainText("Snapshot added");
    }
    const file = await download(page, "Download library", "library.html");
    const source = await readFile(file, "utf8");
    expect(source).not.toContain("src/ui/button.tsx");
    expect(source).not.toContain("Save it");
    await reviewer.goto(pathToFileURL(file).href);
    await expect(reviewer.locator("#pick option")).toHaveCount(2);
    await reviewer.getByLabel("Your name").fill("Alex");
    const message = "</script><img src=x onerror=alert(1)>";
    await reviewer.getByLabel("Comment", { exact: true }).fill(message);
    await reviewer.getByRole("button", { name: "Comment", exact: true }).click();
    await reviewer.getByRole("button", { name: "Approve" }).click();
    await reviewer.locator("#pick").selectOption({ index: 1 });
    await reviewer.getByText("Request changes").click();
    const feedback = await download(reviewer, "Download feedback", "feedback.json");
    const input = page.getByLabel("Feedback file");
    await input.setInputFiles(feedback);
    await expect(page.locator(".library")).toContainText("Imported 3 responses");
    const rows = page.locator(".review-entry");
    await expect(rows.first()).toContainText("Alex · Approved");
    await expect(rows.last()).toContainText("Changes requested");
    await expect(rows.first()).toContainText(message);
    await input.setInputFiles(feedback);
    await expect(page.locator(".library")).toContainText("No new feedback");
    const reviewed = await download(page, "Download library", "reviewed.html");
    await reviewer.goto(pathToFileURL(reviewed).href);
    await expect(reviewer.locator("#history")).toContainText(message);
    await expect(reviewer.locator("img")).toHaveCount(1);
    await rows.first().getByText("Remove").click();
    await rows.first().getByText("Confirm removal").click();
    await expect(rows).toHaveCount(1);
    await input.setInputFiles(feedback);
    await expect(page.locator(".library")).toContainText("removed snapshot");
  } finally { await reviewer.close(); await close(); }
});

test("renamed exports keep their usage and typed controls, keyboard focus and copied JSX", async ({ page }) => {
  const { root, show, frame, close } = await openPreview(page, {
    ...VITE_APP,
    "src/ui/badge.tsx": `
      function BadgeBase({ shown = true, size = 1, columns, children }: {
        shown?: boolean; size?: 1 | 2 | 3; columns?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9; children: string
      }) {
        return <span data-shown={shown} data-size={typeof size + size} data-columns={typeof columns + columns}>{children}</span>;
      }
      export { BadgeBase as Badge };`,
    "src/Extra.tsx": 'import { Badge } from "./ui/badge"; export const Extra = () => <Badge shown={false} size={2} columns={3}>Review</Badge>;',
  });
  try {
    await show("Badge");
    const badge = frame.getByText("Review", { exact: true });
    await expect(badge).toHaveAttribute("data-shown", "false");
    await expect(badge).toHaveAttribute("data-size", "number2");
    const buttons = page.getByRole("group", { name: "size" }).getByRole("button");
    await buttons.first().focus();
    await page.keyboard.press("Space");
    await expect(buttons.first()).toBeFocused();
    await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
    await expect(badge).toHaveAttribute("data-size", "number1");
    await page.keyboard.press("Tab");
    await expect(buttons.nth(1)).toBeFocused();
    await page.keyboard.press("Enter");
    await page.getByLabel("columns").selectOption("8");
    await expect(badge).toHaveAttribute("data-columns", "number8");
    const snippet = await page.locator("#code").textContent();
    expect(snippet).toContain("shown={false}");
    expect(snippet).toContain("size={2}");
    expect(snippet).toContain("columns={8}");
    // Have the project's Vite compile the exact snippet, then compare its DOM to the preview.
    await writeFile(join(root, "src/copy.tsx"), `import { Badge } from "./ui/badge"; import { createRoot } from "react-dom/client";
      const node = document.createElement("div"); node.id = "pasted"; document.body.append(node); createRoot(node).render(${snippet});`);
    const expected = await badge.evaluate((element) => element.outerHTML);
    await page.frames().find((item) => item.url().includes("/__threadmark/frame?")).evaluate(async () => { await import("/src/copy.tsx"); });
    await expect(frame.locator("#pasted span")).toBeVisible();
    expect(await frame.locator("#pasted").innerHTML()).toBe(expected);
  } finally { await close(); }
});

test("both hosted dashboards can discover the real preview and render its nested frame", async ({ page }) => {
  const project = await makeProject(VITE_APP);
  const running = await preview(project.root);
  try {
    expect(running.url, running.err()).toBeTruthy();
    for (const origin of ["https://app.usethreadmark.com", "https://app-production-3a5f.up.railway.app"]) {
      await page.route(origin + "/**", (route) => route.fulfill({
        contentType: "text/html",
        headers: { "content-security-policy": "frame-src http://127.0.0.1:*" },
        body: `<script>
          addEventListener("message", ({ data }) => {
            if (data?.from === "threadmark-components" && data.project === "vite-app") {
              document.querySelector("iframe").src = "${running.url}#Button";
            }
          });
        </script><iframe allow="local-network-access" src="${running.url}hello"></iframe>`,
      }));
      await page.goto(origin + "/components");
      const frame = page.frameLocator("iframe").frameLocator("#frame");
      await expect(frame.getByRole("button", { name: "Save it" })).toBeVisible();
    }
  } finally { await page.goto("about:blank"); await running.stop(); await project.remove(); }
});

test("JavaScript lists, nested props, icon components and handlers work without setup", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, {
    ...VITE_APP,
    "src/ui/picker.jsx": `export function Picker({ options, value, onChange, icon: Icon, profile }) {
      return <section><h2>{profile.member.displayName}</h2><Icon size={15}/>
        {options.map(item => <button key={item.id} aria-pressed={value === item.value} onClick={()=>onChange(item.value)}>{item.label}</button>)}</section>
    }`,
    "src/Example.jsx": 'import {Picker} from "./ui/picker"; export const Example=({data})=><Picker options={data.choices} profile={data.user} value={data.current} />;',
  });
  try {
    await show("Picker");
    const buttons = frame.getByRole("button");
    await expect(buttons).toHaveCount(3);
    await expect(frame.getByRole("heading")).toHaveText("DisplayName");
    await expect(frame.locator("svg")).toHaveAttribute("width", "15");
    await buttons.nth(1).click();
    await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#event")).toHaveText('onChange("item-2")');
    await page.getByLabel("onChange").selectOption("log");
    await buttons.first().click();
    await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
    await page.getByLabel("icon", { exact: true }).selectOption("Add");
    await expect(frame.locator("svg path")).toHaveAttribute("d", "M12 5V19M5 12H19");
  } finally { await close(); }
});

test("automatic previews follow forwarded data, filtered lists, return values and null contexts without importing setup", async ({ page }) => {
  const setupRequests = [];
  page.on("request", (request) => { if (request.url().includes("threadmark.preview")) setupRequests.push(request.url()); });
  const { show, frame, close } = await openPreview(page, {
    ...VITE_APP,
    "threadmark.preview.jsx": 'throw Error("Setup must never run");',
    "src/session.jsx": `import { createContext, useContext } from "react";
      export const Session = createContext(null);
      export const useSession = () => useContext(Session);`,
    "src/ui/catalog.jsx": `import {useSession} from "../session";
      export function Catalog({ products, lookup }) { return <Results {...{products,lookup}}/>; }
      function Results({ products, lookup }) {
        const { user } = useSession();
        if (products[0].kind !== "sale") return null;
        const matches = products.filter(item => item.kind === "sale");
        const header = lookup(user.id);
        return <section><h1>{header.title} for {user.name}</h1>
          {matches.map(({ id, props: p }) => <p key={id}>{p.tags.join(", ")}</p>)}</section>;
      }`,
    "src/Example.jsx": 'import {Catalog} from "./ui/catalog"; export const Example=({items,lookup})=><Catalog products={items} lookup={lookup}/>;',
  }, undefined, ["--no-setup"]);
  try {
    await show("Catalog");
    await expect(frame.getByRole("heading")).toHaveText("Title for Name");
    await expect(frame.locator("p")).toHaveText(Array(3).fill("Item, Item 2, Item 3"));
    expect(setupRequests).toEqual([]);
  } finally { await close(); }
});

test("automatic previews use context keys, generated image promises and the original ref host", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, {
    ...VITE_APP,
    "src/ui/media.jsx": `import {createContext, useContext, useEffect, useState} from "react";
      export const Albums = createContext({ titles: { fall: "Autumn" } });
      export function Artwork({ id, service }) {
        const { titles } = useContext(Albums);
        const [src, setSrc] = useState();
        useEffect(() => {
          let url;
          service.download(id).then(file => { url = URL.createObjectURL(file); setSrc(url); });
          return () => URL.revokeObjectURL(url);
        }, [id, service]);
        return <img alt={titles[id]} src={src}/>;
      }
      export function Ruler({ container }) {
        const [label, setLabel] = useState("");
        useEffect(() => setLabel(container.current.querySelector("strong").textContent), [container]);
        return <output>{label}</output>;
      }`,
    "src/panel.css": "output { background-color: rgb(30, 51, 99); }",
    "src/Example.jsx": `import {Artwork,Ruler} from "./ui/media"; import "./panel.css";
      export function Example({container,id,service}) {
        return <section><Artwork id={id} service={service}/>
          <div ref={container}><Ruler container={container}/><strong>Measure</strong></div></section>;
      }`,
  });
  try {
    await show("Artwork");
    const image = frame.getByRole("img", { name: "Autumn" });
    await expect(image).toHaveAttribute("src", /^blob:/);
    await image.evaluate((node) => node.decode());
    await show("Ruler");
    await expect(frame.locator("output")).toHaveText("Measure");
    await expect(frame.locator("output")).toHaveCSS("background-color", "rgb(30, 51, 99)");
  } finally { await close(); }
});

test("automatic previews preserve empty defaults and infer parallel query results through state", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, {
    ...VITE_APP,
    "src/ui/orders.jsx": `import { useEffect, useState } from "react";
      export function Orders({ client, query = "" }) {
        const [data, setData] = useState(null);
        useEffect(() => {
          client.account().then(async account => {
            const [orders, extras] = await Promise.all([client.fetchOrders(account.id),
              account.includeExtras ? client.extras() : []]);
            setData({ orders: orders.map(order => ({...order, seen: false})), extras });
          });
        }, [client]);
        if (!data || query || data.extras.length) return null;
        return <section style={{containerType:"inline-size"}}>
          {data.orders.filter(order => order.id).map(order => <p key={order.id}>{order.description}</p>)}
        </section>;
      }`,
    "src/Example.jsx": 'import {Orders} from "./ui/orders"; export const Example=({client,query})=><Orders client={client} query={query}/>;',
  });
  try {
    await show("Orders");
    await expect(frame.locator("p")).toHaveText(["Description", "Description 2", "Description 3"]);
    await expect(page.locator('body[data-state="ok"]')).toBeVisible();
    expect((await frame.locator("section").boundingBox()).width).toBeGreaterThan(300);
    await expect(page.getByLabel("query", { exact: true })).toHaveValue("");
    await expect(page.locator("#code")).toContainText("client={client}");
    await expect(page.locator("#code")).not.toContainText("fetchOrders");
    await expect(page.getByText(/sample methods for client/)).toBeVisible();
  } finally { await close(); }
});

test("an aliased rrweb player receives a playable isolated recording and keeps it out of saved variants", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, {
    ...VITE_APP,
    "src/ui/playback.jsx": `import { Replayer as Player } from "rrweb";
      import { useEffect, useRef, useState } from "react";
      export function Playback({ stream }) {
        const host = useRef(null), player = useRef(null);
        const [done, setDone] = useState(false);
        useEffect(() => {
          const instance = new Player(stream, { root: host.current, mouseTail: false });
          player.current = instance;
          instance.on("finish", () => setDone(true));
          instance.pause(0);
          return () => instance.destroy();
        }, [stream]);
        return <section><button onClick={() => player.current.play(0)}>{done ? "Finished" : "Play"}</button>
          <div ref={host}/></section>;
      }`,
    "src/Example.jsx": 'import {Playback} from "./ui/playback"; export const Example=({data})=><Playback stream={data.events}/>;',
  }, ["react", "react-dom", "scheduler", "vite", "@vitejs", "rrweb"], ["--no-setup"]);
  try {
    await show("Playback");
    const body = frame.frameLocator(".replayer-wrapper iframe").locator("body");
    await expect(body).toContainText("Step 1 of 4", { timeout: 10000 });
    await expect(frame.locator("iframe[srcdoc]")).toHaveCount(0);
    await frame.getByRole("button", { name: "Play" }).click();
    await expect(frame.getByRole("button", { name: "Finished" })).toBeVisible();
    await expect(body).toContainText("Step 4 of 4");
    await expect(page.locator("#code")).not.toContainText("stream=");
    await page.getByLabel("Variant name").fill("Playback");
    await page.getByLabel("Variant name").press("Enter");
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("Sample replay");
  } finally { await close(); }
});

test("named variants restore structured controls, icons, callbacks and the viewport across reloads", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, {
    ...VITE_APP,
    "src/ui/sample.tsx": `import { useState } from "react";
      export function Sample({rows, user, color, icon, onChoose}: {
        rows: Array<{id:number; label:string}>; user: {name:string}; color: string; icon: React.ReactNode; onChoose: () => boolean;
      }) {
        const [chosen, setChosen] = useState(false);
        if (!rows.length) throw Error("At least one row required");
        return <button style={{color}} onClick={()=>setChosen(onChoose())} aria-pressed={chosen}>{icon}{user.name} {rows.map(r=>r.label).join(", ")}</button>;
      }`,
    "src/Example.tsx": 'import { Sample } from "./ui/sample"; export const Example=()=> <Sample/>;',
  });
  try {
    await show("Sample");
    const name = page.getByLabel("Variant name");
    const saved = page.getByLabel("Saved variants");
    const button = frame.getByRole("button");
    const rows = page.getByLabel("rows", { exact: true });
    await expect(button).toBeVisible();
    await rows.fill('[{"id":3,"label":"Inbox"}]');
    await page.getByLabel("user", { exact: true }).fill('{"name":"Ada"}');
    await expect(button).toHaveText("Ada Inbox");
    await rows.fill("{}");
    await expect(rows).toHaveAttribute("aria-invalid", "true");
    await expect(button).toHaveText("Ada Inbox");
    await name.fill("Review");
    await name.press("Enter");
    await expect(saved.locator("option")).toHaveCount(1);
    await rows.fill("[]");
    await expect(page.locator("#problem")).toContainText("At least one row required");
    await rows.fill('[{"id":4,"label":"Projects"}]');
    await expect(button).toHaveText("Ada Projects");
    await page.getByLabel("Pick color").fill("#650042");
    await page.getByLabel("icon", { exact: true }).selectOption("ArrowRight");
    await page.getByLabel("onChoose").selectOption("true");
    await page.getByRole("button", { name: "Phone", exact: true }).click();
    await page.getByRole("button", { name: "Gray", exact: true }).click();
    await name.press("Enter");
    await expect(saved).toHaveValue("Review");
    await show("Button");
    await expect(saved.locator("option")).toHaveCount(1);
    await show("Sample");
    await page.reload();
    await saved.selectOption("Review");
    await expect(button).toHaveText("Ada Projects");
    await expect(button).toHaveCSS("color", "rgb(101, 0, 66)");
    await expect(button.locator("svg path")).toHaveAttribute("d", "M5 12H19M13 18L19 12L13 6");
    await expect(page.locator("#frame")).toHaveCSS("width", "390px");
    await expect(page.getByRole("button", { name: "Gray", exact: true })).toHaveAttribute("aria-pressed", "true");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#code")).toContainText("onChoose={() => true}");
    await page.getByLabel("user", { exact: true }).fill('{"name":"Sam"}');
    await page.getByRole("button", { name: "Update", exact: true }).click();
    await saved.selectOption("");
    await saved.selectOption("Review");
    await expect(button).toHaveText("Sam Projects");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("button", { name: "Confirm delete" }).click();
    await page.reload();
    await expect(saved.locator("option")).toHaveCount(1);
    await page.setViewportSize({ width: 390, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await close(); }
});

test("project providers and runtime props stay in the component frame", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, {
    ...VITE_APP,
    "src/ui/hello.jsx": `import {createContext, useContext} from "react";
      export const Workspace = createContext(null);
      export function Hello({profile, service}) {
        const {team} = useContext(Workspace);
        return <h1>{service.greet(profile.name)} at {team}</h1>
      }`,
    "src/Example.jsx": 'import { Hello } from "./ui/hello"; export const Example=()=> <Hello/>;',
    "threadmark.preview.jsx": `import { Workspace } from "./src/ui/hello";
      export function PreviewProvider({ children }) {return <Workspace.Provider value={{team:"Studio"}}>{children}</Workspace.Provider>}
      export function getPreviewProps({name,file}) {
        if(name==="Hello" && file==="src/ui/hello.jsx") return {profile:{name:"Ada"},service:{greet:name=>"Welcome "+name, marker:"runtime-only"}};
      }`,
  });
  try {
    await show("Hello");
    await expect(frame.getByRole("heading")).toHaveText("Welcome Ada at Studio");
    await page.getByLabel("profile", { exact: true }).fill('{"name":"Sam"}');
    await expect(frame.getByRole("heading")).toHaveText("Welcome Sam at Studio");
    await expect(page.locator("#code")).not.toContainText("service=");
    await page.getByLabel("Variant name").fill("Team");
    await page.getByLabel("Variant name").press("Enter");
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("runtime-only");
    await page.reload();
    await page.getByLabel("Saved variants").selectOption("Team");
    await expect(frame.getByRole("heading")).toHaveText("Welcome Sam at Studio");
  } finally { await close(); }
});

test("when third-party storage is blocked the preview and grouping still work", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } }));
  const { show, frame, close } = await openPreview(page, VITE_APP);
  try {
    await show("Button");
    await expect(frame.getByRole("button", { name: "Save it" })).toBeVisible();
    await page.getByLabel("Group by").selectOption("Type");
    await expect(page.getByRole("group", { name: "Buttons" })).toBeVisible();
    await page.getByLabel("Content").fill("Try again");
    await page.getByLabel("Variant name").fill("Retry");
    await page.getByLabel("Variant name").press("Enter");
    await expect(page.getByText(/Storage unavailable/)).toBeVisible();
    await page.getByLabel("Saved variants").selectOption("");
    await expect(frame.getByRole("button", { name: "Save it" })).toBeVisible();
    await page.getByLabel("Saved variants").selectOption("Retry");
    await expect(frame.getByRole("button", { name: "Try again" })).toBeVisible();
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
  const { root, show, close } = await openPreview(page, {
    ...VITE_APP,
    "embed/frame.css": ":root { --brand: #123; }",
    "src/night.css": ".dark { --brand: rgb(224, 243, 84); }",
  });
  try {
    await show("Button");
    await page.getByRole("link", { name: "Colors" }).click();
    await expect(page.getByRole("heading", { name: "Colors" })).toBeVisible();
    const accent = page.getByRole("button", { name: /^accent/ });
    await expect(accent).toContainText("rgb(3, 93, 71)");
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    await expect(accent).toContainText("rgb(224, 243, 84)");
    await accent.click();
    const details = page.getByLabel("Details", { exact: true });
    await expect(details).toContainText("var(--brand) → rgb(224, 243, 84)");
    await expect(details).not.toContainText("rgb(3, 93, 71)");
    await page.getByRole("button", { name: "Light", exact: true }).click();
    await expect(details).toContainText("var(--brand) → rgb(3, 93, 71)");
    await expect(details).toContainText("src/app.css");
    await page.getByRole("button", { name: /^brand/ }).click();
    await expect(details.getByText("Set in").locator("..")).toContainText("src/app.css");
    await expect(details.getByText("Also defined in embed/frame.css (light)").locator("..")).toContainText("#123");
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    await expect(details.getByText("Set in").locator("..")).toContainText("src/night.css");
    await page.getByRole("button", { name: "Close details" }).click();
    await expect(details).toBeHidden();
    await page.getByRole("button", { name: "Table", exact: true }).click();
    const row = page.locator(".token-item[data-name='--accent']");
    await expect(row).toContainText("rgb(3, 93, 71)");
    await expect(row).toContainText("rgb(224, 243, 84)");
    await row.click();
    await expect(details).toContainText("var(--brand)");
    await page.getByRole("button", { name: "Grid", exact: true }).click();
    await expect(accent).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("link", { name: "Typography" }).click();
    await expect(page.getByRole("link", { name: "Typography" })).toHaveAttribute("aria-current", "page");
    await expect(details).toBeHidden();
    await expect(page.getByText("The quick brown fox")).toHaveCSS("font-size", "32px");
    await expect(page.getByText("The quick brown fox")).toHaveCSS("font-weight", "600");
    await page.getByLabel("Typography sample").fill("Threadmark Cloud");
    await expect(page.getByText("Threadmark Cloud")).toHaveCSS("font-size", "32px");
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

test("the component map resolves real usage sites and follows an imported child", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, {
    ...VITE_APP,
    "src/ui/toolbar.jsx": 'import {Button as Action} from "./button"; export function Toolbar(){return <div><Action>Post</Action></div>}',
    "src/Example.jsx": 'import {Toolbar} from "./ui/toolbar"; export const Example = () => <Toolbar/>;',
  });
  try {
    await show("Toolbar");
    await expect(frame.getByRole("button", { name: "Post" })).toBeVisible();
    await page.getByRole("button", { name: "Map", exact: true }).click();
    const panel = page.locator("#review");
    await expect(panel).toContainText("src/Example.jsx");
    await expect(panel.locator(".in")).toContainText("1 use · L1");
    await expect(panel.locator("svg path")).toHaveCount(2);
    await panel.getByRole("button", { name: /Button/ }).click();
    await expect(page.locator("#title")).toHaveText("Button");
    await expect(panel.locator(".in")).toContainText("src/ui/toolbar.jsx");
    await page.getByRole("button", { name: "Canvas", exact: true }).click();
    await expect(panel).toBeHidden();
    await expect(frame.getByRole("button")).toBeVisible();
    await show("Toolbar");
    await page.getByRole("link", { name: "Colors" }).click();
    await page.getByRole("link", { name: "Components" }).click();
    await expect(page.locator("#title")).toHaveText("Toolbar");
  } finally { await close(); }
});

test("local canvas settings and regression checks work across interactions and reloads", async ({ page }) => {
  const { show, frame, close } = await openPreview(page, VITE_APP);
  const control = name => page.getByRole("button", { name, exact: true });
  const status = page.locator(".review-status");
  try {
    await show("Button");
    await expect(frame.getByRole("button")).toBeVisible();
    await page.getByLabel("Custom background").fill("#934f35");
    await expect(page.locator(".stage")).toHaveCSS("background-color", "rgb(147, 79, 53)");
    await expect(frame.locator("html")).toHaveCSS("background-color", "rgb(147, 79, 53)");
    await expect(frame.locator("html")).toHaveCSS("background-image", /radial-gradient/);
    await control("Dot grid").click();
    await expect(page.locator(".stage")).toHaveCSS("background-image", "none");
    await expect(frame.locator("html")).toHaveCSS("background-image", "none");
    await control("Expand canvas").click();
    await expect(page.locator("aside")).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(page.locator("aside")).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute("data-state", "ok");
    await control("Changes").click();
    await control("Save baseline").click();
    await expect(status).toContainText("No layout or style differences");
    await control("Canvas").click();
    await frame.getByRole("button").click();
    await expect(page.locator("#event")).toContainText("onClick");
    await control("Changes").click();
    await expect(status).toContainText("No layout or style differences");
    await page.getByLabel("Content").fill("A much longer label on this button");
    await expect(page.locator(".diff")).toContainText("width");
    await expect(status).toContainText("to review");
    await control("Phone").click();
    await expect(status).toContainText("No baseline");
    await page.reload();
    await expect(page.locator("body")).toHaveAttribute("data-state", "ok");
    await control("Changes").click();
    await expect(status).toContainText("No layout or style differences");
    await control("Delete baseline").click();
    await control("Confirm deletion").click();
    await expect(status).toContainText("No baseline");
  } finally { await close(); }
});
