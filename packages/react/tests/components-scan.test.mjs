import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import * as parser from "@babel/parser";

import { scanComponents } from "../src/cli/components/scan.js";
import { formatScan } from "../src/cli/components/report.js";
import { readTokens } from "../src/cli/components/tokens.js";
import { groupComponents } from "../src/cli/components/preview/groups.js";
import { main } from "../src/cli/main.js";

function scan(files, storybook = false) {
  const entries = Object.entries(files).map(([file, text]) => ({ file, text: typeof text === "string" ? text : JSON.stringify(text) }));
  return scanComponents({
    parser,
    storybook,
    sources: entries.filter(({ file }) => /\.[jt]sx?$/.test(file)),
    stylesheets: entries.filter(({ file }) => file.endsWith(".css")),
    json: entries.filter(({ file }) => file.endsWith(".json")),
  });
}
const find = (result, name) => result.components.find((component) => component.name === name);

test("CSF indexing follows local re-exports and type wrappers without running stories or counting them as app uses", () => {
  const result = scan({
    "src/button.tsx": "export function Button({children}) {return <button>{children}</button>}",
    "src/index.ts": "export { Button as Action } from './button'",
    "src/Button.stories.tsx": `
      import { Action as CTA } from './index';
      throw new Error("Do not execute this module");
      const meta = { title: 'UI/Button', component: CTA, includeStories: /^Show/, excludeStories: ['ShowHelper'] } satisfies Meta<typeof CTA>;
      export default meta;
      export const ShowPrimary = { name: "Primary action", args: { children: 'Go' } };
      const Template = args => <CTA {...args}/>;
      export const ShowSecondary = Template.bind({});
      ShowSecondary.storyName = 'Second';
      export const ShowHelper = {};
      export const Ignored = {};`,
    "src/Other.stories.ts": "export default {title:'No component'}; export const A = {}",
    "src/Invalid.stories.jsx": "export default {",
  }, true);
  const component = find(result, "Button");
  assert.equal(component.uses, 0);
  assert.equal(component.exampleUses, 1);
  assert.deepEqual(component.stories.map(({ title, name, export: key }) => [title, name, key]), [
    ["UI/Button", "Primary action", "ShowPrimary"], ["UI/Button", "Second", "ShowSecondary"],
  ]);
  assert.equal(result.checked.storyIssues[0].file, "src/Other.stories.ts");
  assert.deepEqual(result.checked.unreadable, ["src/Invalid.stories.jsx"]);
  assert.doesNotMatch(JSON.stringify(result), /Do not execute/);
});

const TYPED_LIBRARY = {
  "src/design-system/button.tsx": `
    import { forwardRef, type ButtonHTMLAttributes } from "react";
    import type { Size } from "./types";
    export type Tone = "primary" | "ghost" | "danger";
    export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; size?: Size; loading?: boolean; label?: string }>(
      function Button({ tone = "primary", size = "medium", loading = false, ...props }, ref) {
        if (loading) return <button disabled />;
        return <button ref={ref} {...props} />;
      });
    export function IconButton(props: Omit<Parameters<typeof Button>[0], "loading"> & { icon: string }) { return <Button {...props} />; }`,
  "src/design-system/types.ts": `export type Size = "small" | "medium";`,
  "src/design-system/index.ts": `export * from "./button"; export { Card as Panel } from "./card";`,
  "src/design-system/card.tsx": `
    function CardRoot({ children }) { return <section>{children}</section>; }
    function Header() { return <Helper />; }
    function Helper() { return <i />; }
    export const Card = Object.assign(CardRoot, { Header });`,
  "src/pages/home.tsx": `
    import { Button, Panel } from "../design-system";
    export function Home({ tone, rest }) {
      return <Panel><Panel.Header /><Button>Go</Button><Button tone="ghost" size="small" loading /><Button tone={tone} loading={tone === "x"} /><Button {...rest} /><button>Plain</button></Panel>;
    }`,
  "src/pages/about.tsx": `
    import * as DS from "../design-system";
    export default () => <DS.Button tone={"ghost"} />;`,
  "src/design-system/playground.tsx": `import { Button } from "./button"; export const Playground = () => <><Button tone="danger" /><button /></>;`,
  "src/design-system/button.test.tsx": `import { Button } from "./button"; test("x", () => render(<Button />));`,
};

test("finds a project's own library, counts real use, and keeps stories and tests apart", () => {
  const result = scan(TYPED_LIBRARY);
  assert.deepEqual(result.libraries, [{ folder: "src/design-system", kind: "internal", components: 4, inUse: 3, uses: 8 }]);
  const button = find(result, "Button");
  assert.equal(button.uses, 6);
  assert.equal(button.exampleUses, 2);
  assert.equal(button.element, "button");
  assert.equal(button.file, "src/design-system/button.tsx");
  assert.equal(button.line, 5);
  assert.deepEqual(button.usedIn, { "src/pages/home.tsx": 4, "src/design-system/button.tsx": 1, "src/pages/about.tsx": 1 });
  assert.equal(find(result, "Playground"), undefined);
  assert.equal(find(result, "Helper"), undefined, "a helper that never leaves its file isn't listed");
  assert.equal(find(result, "Home"), undefined, "a page used once isn't a shared component");
  assert.equal(find(result, "IconButton").uses, 0);
});

test("a public component is shared across two files even when defined beside its first consumer", () => {
  const result = scan({
    "src/Account.jsx": "export function Choice(){return <select/>} export function Account(){return <Choice/>}",
    "src/Settings.jsx": 'import {Choice} from "./Account"; export const Settings = () => <Choice/>;',
  });
  assert.deepEqual(find(result, "Choice").usedIn, { "src/Account.jsx": 1, "src/Settings.jsx": 1 });
});

test("reads options from TypeScript types, with defaults, and never guesses values set while the page runs", () => {
  const button = find(scan(TYPED_LIBRARY), "Button");
  assert.deepEqual(button.options, {
    // <Button tone={tone}> and the two <Button {...props}> can't be known from the code.
    size: { values: { small: 1, medium: 3 }, varies: 2, default: "medium" },
    tone: { values: { primary: 1, ghost: 2, danger: 0 }, varies: 3, default: "primary" },
  });
  assert.deepEqual(button.flags, { loading: { uses: 1, varies: 1 } });
  const icon = find(scan(TYPED_LIBRARY), "IconButton");
  assert.deepEqual(Object.keys(icon.options), ["size", "tone"]);
  assert.deepEqual(icon.flags, {}, "Omit<> removes loading");
});

test("follows barrels, renamed exports, namespace imports, and members", () => {
  const result = scan({
    ...TYPED_LIBRARY,
    "src/design-system/tag.tsx": "const TagBase = () => <em />; export { TagBase as Tag };",
    "src/pages/tags.tsx": 'import { Tag } from "../design-system/tag"; export const Tags = () => <Tag />;',
  });
  assert.deepEqual([find(result, "Card").uses, find(result, "Card").usedIn], [1, { "src/pages/home.tsx": 1 }]);
  assert.equal(find(result, "Header").uses, 1, "<Panel.Header> is the Header inside card.tsx");
  assert.equal(find(result, "Tag").uses, 1, "listed by the name people import");
});

test("counts plain HTML beside a component, leaving out the library's own files and examples", () => {
  assert.deepEqual(scan(TYPED_LIBRARY).plainHtml, { button: { uses: 1, component: "Button", files: { "src/pages/home.tsx": 1 } } });
});

test("a shared UI file doesn't hide sibling routes, nested pages or their native controls", () => {
  const names = ["BackToResults", "Field", "Notice", "Card", "Toast"];
  const ui = names.map((name) => `export function ${name}(){return <button/>}`).join("\n");
  const view = (path, names) => `import { ${names} } from "${path}ui"; export default () => <><button/>${names.map((name) => `<${name}/>`).join("")}</>;`;
  const result = scan({
    "src/ui.jsx": ui,
    "src/App.jsx": view("./", [names[0]]),
    "src/views/Checkout.jsx": view("../", names),
    "src/views/Account.jsx": view("../", names),
    ...Object.fromEntries([1, 2, 3].map((id) => [`src/views/view${id}.jsx`, view("../", [names[0]])])),
  });
  const [library] = result.libraries;
  assert.deepEqual(library.definitionFiles, ["src/ui.jsx"]);
  assert.equal(result.plainHtml.button.uses, 6);
  assert.equal(result.plainHtml.button.files["src/views/Checkout.jsx"], 1);
  assert.equal(result.plainHtml.button.component, undefined, "BackToResults is a specialized action");
  assert.match(formatScan(result), /^  6 <button> in 6 files$/m);
  const { ways } = groupComponents(result.components, library.folder, library.definitionFiles);
  assert.deepEqual(ways.use.map((group) => group.name), ["In 5 files or more", "In 2 to 4 files"]);
  assert.deepEqual(ways.page.map((group) => group.name).sort(), ["Account", "Checkout"]);
});

test("source files follow the selected light and dark declarations and retain duplicates", () => {
  const tokens = readTokens([
    { file: "embed.css", text: ":root{--ink:#111}.dark{--ink:#aaa;--only-dark:red}" },
    { file: "app.css", text: ":root{--ink:#123;--ink:#222}" },
    { file: "night.css", text: ".dark{--ink:#bbb}" },
  ]);
  assert.deepEqual(tokens, [
    { name: "--ink", value: "#222", file: "app.css", dark: "#bbb", darkFile: "night.css", duplicates: [
      { file: "embed.css", theme: "light", value: "#111" }, { file: "embed.css", theme: "dark", value: "#aaa" },
    ] },
    { name: "--only-dark", dark: "red", file: "embed.css" },
  ]);
});

const SHADCN = {
  "components.json": { aliases: { components: "@/components", ui: "@/components/ui" } },
  "tsconfig.json": `{ // comments and trailing commas are normal here
    "compilerOptions": { "paths": { "@/*": ["./*"], }, },
  }`,
  "components/ui/button.tsx": `
    import { Slot } from "@radix-ui/react-slot";
    import { cva, type VariantProps } from "class-variance-authority";
    const buttonVariants = cva("inline-flex", {
      variants: { variant: { default: "a", destructive: "b", "outline-soft": "c" }, size: { default: "h-9", sm: "h-8" }, block: { true: "w-full" } },
      defaultVariants: { variant: "default", size: "default" },
    });
    function Button({ className, variant, size, asChild = false, ...props }: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
      const Comp = asChild ? Slot : "button";
      return <Comp data-slot="button" className={buttonVariants({ variant, size, className })} {...props} />;
    }
    export { Button, buttonVariants };`,
  "components/ui/dialog.tsx": `
    import * as DialogPrimitive from "@radix-ui/react-dialog";
    const Dialog = DialogPrimitive.Root;
    const DialogContent = React.forwardRef<HTMLDivElement, Props>(({ children }, ref) => <DialogPrimitive.Portal><DialogPrimitive.Content ref={ref}>{children}</DialogPrimitive.Content></DialogPrimitive.Portal>);
    export { Dialog, DialogContent };`,
  "app/page.tsx": `
    import { Button } from "@/components/ui/button";
    import { Dialog, DialogContent } from "@/components/ui/dialog";
    export default function Page() { return <Dialog><DialogContent><Button variant="destructive" asChild /><Button /></DialogContent></Dialog>; }`,
  "app/globals.css": `
    @import "tailwindcss";
    :root { --background: oklch(1 0 0); --primary: oklch(0.205 0 0); --ring: var(--primary); }
    .dark { --background: oklch(0.145 0 0); }
    @theme inline { --color-background: var(--background); }`,
};

test("recognises shadcn, cva variants, and Radix parts", () => {
  const result = scan(SHADCN);
  assert.deepEqual(result.libraries, [{ folder: "components/ui", kind: "shadcn", components: 3, inUse: 3, uses: 4 }]);
  const button = find(result, "Button");
  assert.equal(button.element, "button");
  assert.deepEqual(button.options, {
    size: { values: { default: 2, sm: 0 }, varies: 0, default: "default" },
    variant: { values: { default: 1, destructive: 1, "outline-soft": 0 }, varies: 0, default: "default" },
  });
  assert.deepEqual(button.flags, { asChild: { uses: 1, varies: 0 }, block: { uses: 0, varies: 0 } });
  assert.deepEqual(result.packages, [{ name: "@radix-ui/react-dialog", uses: 2, components: { Content: 1, Portal: 1 } }]);
});

test("keeps token values as written, with their dark value and links between them", () => {
  assert.deepEqual(scan(SHADCN).tokens, [
    { name: "--background", value: "oklch(1 0 0)", file: "app/globals.css", dark: "oklch(0.145 0 0)" },
    { name: "--color-background", value: "var(--background)", file: "app/globals.css" },
    { name: "--primary", value: "oklch(0.205 0 0)", file: "app/globals.css" },
    { name: "--ring", value: "var(--primary)", file: "app/globals.css" },
  ]);
});

test("tokens set for one component or one screen size are left out", () => {
  const tokens = readTokens([{ file: "a.css", text: `
    :root, [data-theme="light"] { --gap: 8px; --icon: url("data:image/svg+xml;utf8,<svg>{;}</svg>"); /* --old: 1px; */ }
    @media (max-width: 600px) { :root { --gap: 4px; } }
    @media (prefers-color-scheme: dark) { :root { --gap: 9px } }
    .card { --card-pad: 4px; }
    :root .card { --card-gap: 4px; }
    .dark .card { --card-line: 1px; }
  ` }]);
  assert.deepEqual(tokens, [
    { name: "--gap", value: "8px", file: "a.css", dark: "9px" },
    { name: "--icon", value: 'url("data:image/svg+xml;utf8,<svg>{;}</svg>")', file: "a.css" },
  ]);
});

test("follows workspace packages, and names packages from outside", () => {
  const result = scan({
    "packages/ui/package.json": { name: "@acme/ui", exports: { ".": "./dist/index.js", "./forms/*": "./src/forms/*.tsx" } },
    "packages/ui/src/index.ts": `export { default as Badge } from "./badge";`,
    "packages/ui/src/badge.tsx": `const Badge = () => <span />; export default React.memo(Badge);`,
    "packages/ui/src/forms/field.tsx": `export class Field extends React.Component<{ kind: "text" | "area" }> { render() { return <label />; } }`,
    "apps/web/a.tsx": `import { Badge } from "@acme/ui"; import { Field } from "@acme/ui/forms/field"; import { Star, Sun } from "lucide-react"; export const A = () => <><Badge /><Field kind="area" /><Star /><Sun /><Sun /></>;`,
  });
  assert.equal(result.libraries[0].folder, "packages/ui");
  assert.equal(find(result, "Badge").uses, 1);
  assert.deepEqual(find(result, "Field").options, { kind: { values: { text: 0, area: 1 }, varies: 0 } });
  assert.deepEqual(result.packages, [{ name: "lucide-react", uses: 3, icons: 2 }]);
});

test("plain JavaScript: options are guessed from repeated use and marked as guesses", () => {
  const pages = (name) => `import Pill from "../components/Pill"; export const ${name} = () => <><Pill look="soft" title="One" /><Pill look="loud" title="Two" /><Pill /></>;`;
  const pill = find(scan({ "src/components/Pill.jsx": "export default ({ look }) => <span className={look} />;", "src/pages/a.jsx": pages("A"), "src/pages/b.jsx": pages("B") }), "Pill");
  assert.equal(pill.uses, 6);
  assert.deepEqual(pill.options, { look: { values: { loud: 2, soft: 2 }, varies: 0, guessed: true, unset: 2 } });
});

test("two components with the same name stay separate, and lazy() is followed", () => {
  const use = (name) => `import { Menu } from "./nav"; const Later = lazy(() => import("./menus/late").then((m) => ({ default: m.Menu }))); export const ${name} = () => <><Menu /><Later /></>;`;
  const result = scan({
    "src/nav.jsx": "export const Menu = () => <nav />;",
    "src/menus/late.jsx": "export const Menu = () => <ul />;",
    "src/a.jsx": use("A"),
    "src/b.jsx": use("B"),
  });
  assert.deepEqual(result.components.map(({ name, file, uses }) => [name, file, uses]), [["Menu", "src/menus/late.jsx", 2], ["Menu", "src/nav.jsx", 2]]);
});

test("names chosen while the page runs, contexts, and unreadable files are handled without guessing", () => {
  const result = scan({
    "src/ui/a.jsx": "export const Theme = createContext(); export const Row = ({ Icon }) => <Icon />; export const Cell = () => <Theme.Provider><Row /></Theme.Provider>;",
    "src/broken.jsx": "export const = <",
    "src/loop.js": 'export * from "./loop2"; export * from "./missing";',
    "src/loop2.js": 'export * from "./loop";',
    "src/x.jsx": 'import { Nope } from "./loop"; export const X = () => <Nope />;',
  });
  assert.deepEqual(result.components.map(({ name }) => name).sort(), ["Cell", "Row"]);
  assert.deepEqual(result.checked.unreadable, ["src/broken.jsx"]);
  assert.equal(result.checked.untraced, 2);
});

test("icon folders are counted, not listed", () => {
  const result = scan({
    "src/ui/icons/Star.tsx": "export const Star = () => <svg />;",
    "src/ui/icons/Sun.tsx": "export const Sun = () => <svg />;",
    "src/ui/Card.tsx": 'import { Star } from "./icons/Star"; export const Card = () => <Star />; export const Tag = () => <b />;',
  });
  assert.deepEqual(result.icons, [{ folder: "src/ui/icons", icons: 2, inUse: 1, uses: 1 }]);
  assert.deepEqual(result.components.map(({ name }) => name).sort(), ["Card", "Tag"]);
});

async function project(t, files) {
  const root = await mkdtemp(join(tmpdir(), "threadmark-components-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  return root;
}

async function run(args, options) {
  let text = "";
  const stream = { write: (chunk) => { text += chunk; } };
  return { code: await main(args, { stdout: stream, stderr: stream, ...options }), text };
}

test("the command saves a readable file, gives the same file twice, and skips dependencies", async (t) => {
  const root = await project(t, { ...TYPED_LIBRARY, "node_modules/x/index.jsx": 'import { Button } from "../../src/design-system"; <Button />;', "src/Old.astro": "<p />" });
  const first = await run(["components", "scan"], { cwd: root });
  assert.equal(first.code, 0);
  assert.match(first.text, /^src\/design-system: 3 components in use, 1 not used$/m);
  assert.match(first.text, /^ {2}Button\s+6 uses\s+size: small, medium {2}tone: primary, ghost, danger$/m);
  assert.match(first.text, /1 <button> in 1 file, beside Button/);
  assert.match(first.text, /Skipped 1 Astro file/);
  assert.match(first.text, /Saved to threadmark\.components\.json\. Nothing was uploaded\./);
  const saved = await readFile(join(root, "threadmark.components.json"), "utf8");
  assert.equal(JSON.parse(saved).format, "threadmark.components/1");
  assert.ok(!saved.includes(root), "no absolute paths in a file people will commit");
  assert.equal((await run(["components", "scan", "--root", root])).code, 0);
  assert.equal(await readFile(join(root, "threadmark.components.json"), "utf8"), saved);
});

test("the command never replaces a file it didn't write, and --json writes nothing", async (t) => {
  const root = await project(t, { ...TYPED_LIBRARY, "mine.json": { hello: true }, "threadmark.components.json": "not a scan" });
  const refused = await run(["components", "scan", "--out", "mine.json"], { cwd: root });
  assert.equal(refused.code, 2);
  assert.match(refused.text, /mine\.json already exists and isn't a component scan/);
  assert.equal(await readFile(join(root, "mine.json"), "utf8"), '{"hello":true}');
  assert.equal((await run(["components", "scan"], { cwd: root })).code, 2);
  const printed = await run(["components", "scan", "--json"], { cwd: root });
  assert.equal(printed.code, 0);
  assert.equal(JSON.parse(printed.text).components[0].name, "Button");
  assert.equal(await readFile(join(root, "threadmark.components.json"), "utf8"), "not a scan");
  assert.equal((await run(["components", "scan", "--out", "nope/deeper.json"], { cwd: root })).code, 2);
});

test("a project with no shared components says so and saves nothing", async (t) => {
  const root = await project(t, { "index.js": "console.log(1);" });
  const result = await run(["components", "scan"], { cwd: root });
  assert.equal(result.code, 1);
  assert.match(result.text, /No shared components found in 1 file/);
  await assert.rejects(readFile(join(root, "threadmark.components.json")));
  assert.equal((await run(["tours", "check", "--out", "x"], { cwd: root })).code, 2, "--out belongs to the scan");
});
