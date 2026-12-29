import assert from "node:assert/strict";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { compareBaseline } from "../src/cli/components/check.js";
import { main } from "../src/cli/main.js";
import { writeStory } from "../src/cli/components/preview/write-story.js";
import { makeProject, VITE_APP } from "./fixtures/preview-projects.mjs";

const modules = ["react", "react-dom", "scheduler", "vite", "@vitejs", "playwright"];
const files = {
  ...VITE_APP,
  "src/App.tsx": 'import {Button} from "./ui/button"; export function App(){return <Button>Save</Button>}',
  "threadmark.preview.jsx": 'throw Error("Project setup must not run")',
};
async function check(root, ...args) {
  let out = "", err = "";
  const code = await main(["components", "check", "--json", ...args], {
    cwd: root, stdout: { write: text => out += text }, stderr: { write: text => err += text },
  });
  return { code, err, report: out && JSON.parse(out) };
}

test("the local writer defaults to Threadmark and binds approval to the format", async t => {
  const { root, remove } = await makeProject(files);
  t.after(remove);
  const load = async () => ({ components: [{ file:"src/ui/button.tsx", path:["Button"] }] });
  const project = await realpath(root);
  const review = options => writeStory(project, load, Readable.from([JSON.stringify({
    library:0, index:0, variant:"Ready", args:{ children:"Save" }, ...options,
  })]));
  const native = await review({});
  assert.match(native.file, /\.threadmark\.jsx$/);
  const csf = await review({format:"csf"});
  assert.match(csf.file, /\.stories\.jsx$/);
  await assert.rejects(review({ format:"unknown" }), /Unknown story format/);
  await assert.rejects(review({ format:"csf", confirm:native.digest }), /Review it again/);
  await assert.rejects(readFile(join(root,csf.file)), {code:"ENOENT"});
  await review({ confirm:native.digest });
  assert.equal(await readFile(join(root,native.file),"utf8"), native.code);
});

test("the scanner only includes CSF with --storybook and keeps both story formats out of app usage", async t => {
  const source = 'import {Button} from "./button"; export default {component:Button}; export const Ready = () => <Button>Story</Button>';
  const { root, remove } = await makeProject({
    ...files,
    ".storybook/main.js": 'export default {stories:["../src/**/*.cases.tsx"]}',
    "src/ui/A.cases.tsx": source,
    "src/ui/B.stories.tsx": "export default {",
    "src/ui/C.threadmark.tsx": source,
  });
  t.after(remove);
  for (const args of [[], ["--storybook"]]) {
    let result = "";
    const code = await main(["components","scan","--json",...args], { cwd:root, stdout:{write:text => result += text} });
    assert.equal(code, 0);
    const scan = JSON.parse(result);
    const button = scan.components.find(component => component.name === "Button");
    assert.equal(button.uses, 1);
    assert.deepEqual(scan.checked.unreadable, []);
    assert.deepEqual(button.stories.map(item => item.format), args.length ? ["threadmark","csf"] : ["threadmark"]);
    assert.deepEqual(scan.checked.storyFiles.sort(), button.stories.map(item => item.file).sort());
  }
});

test("visual comparisons distinguish different browsers, schemes, widths and named variants", async t => {
  const entry = { name:"Button", file:"ui/button.jsx", pixels:"one", browser:"webkit", theme:"dark", viewport:"390x844", variant:"New" };
  for (const change of [{browser:"firefox"}, {theme:"light"}, {viewport:"900x700"}, {variant:"Busy"}]) {
    const result = { ...entry, ...change, failures:[] };
    assert.equal(compareBaseline([result], {entries:[entry]}).length, 1);
    assert.deepEqual(result.failures, ["New preview without a baseline"]);
  }
  const {root,remove} = await makeProject(files);
  t.after(remove);
  for (const args of [["--browser","ie"],["--theme","green"],["--viewport","100000x0"]]) {
    assert.equal((await check(root,...args)).code,2);
  }
});

test("build creates immutable interactive releases without copying the host application", async t => {
  const {root,remove} = await makeProject({ ...files, "public/unrelated.txt":"private", "src/ui/Button.mdx":"# Button",
    "src/ui/Button.threadmark.ts": 'import {Button} from "./button"; export default {component:Button}; export const Ready = {};',
    "src/ui/A.stories.ts": 'import {Button} from "./button"; export default {component:Button}; export const Ready = {};',
  }, [...modules,"@mdx-js"]);
  t.after(remove);
  const out = join(root,"storybook-static");
  const build = (version, ...args) => main(["components","build","--out",out,"--version",version,...args], {
    cwd:root,stdout:{write(){}},stderr:{write(){}},
  });
  assert.equal(await build("../escape"),2);
  assert.equal(await build("v1"),0);
  const page = await readFile(join(out,"v1/index.html"),"utf8");
  assert.match(page,/threadmark-version/);
  assert.doesNotMatch(page,/@vite\/client|\/__threadmark\//);
  assert.match(await readFile(join(out,"v1/frame-0-0.html"),"utf8"),/frame-0-0.js/);
  assert.match(await readFile(join(out,"v1/guide-0.html"),"utf8"),/guide-0.js/);
  await assert.rejects(readFile(join(out,"v1/unrelated.txt")), {code:"ENOENT"});
  assert.equal(await build("v1"),1);
  assert.equal(await build("v2","--storybook"),0);
  const formats = async version => JSON.parse(await readFile(join(out,version,"data.json"),"utf8"))
    .components.flatMap(component => component.stories || []).map(story => story.format);
  assert.deepEqual(await formats("v1"), ["threadmark"]);
  assert.deepEqual(await formats("v2"), ["threadmark","csf"]);
  assert.equal(await readFile(join(out,"v1/index.html"),"utf8"),page);
  assert.deepEqual(JSON.parse(await readFile(join(out,"versions.json"),"utf8")).versions,["v2","v1"]);
  assert.equal(JSON.parse(await readFile(join(out,"v1/data.json"),"utf8")).writeToken,undefined);
});

test("CI detects inventory changes by file, component and named story, independent of order", () => {
  const a = { file: "a.jsx", name: "Badge", pixels: "purple" };
  const b = { ...a, file: "b.jsx" };
  const results = [{ ...b, pixels: "green", failures: [] }, { ...a, story: { file: "a.stories.js", export: "New" }, failures: [] }];
  const issues = compareBaseline(results, { entries: [a, b] });
  assert.match(issues[0], /Missing preview: Badge .*a.jsx/);
  assert.deepEqual(results.map(r => r.failures), [["Changed pixels"], ["New preview without a baseline"]]);
});

test("CI validates options, requires Playwright and protects existing files", async t => {
  const { root, remove } = await makeProject(files);
  t.after(remove);
  const pkg = await readFile(join(root, "package.json"), "utf8");
  assert.equal((await check(root, "--update-baseline")).code, 2);
  assert.equal((await check(root, "--baseline", "--stories")).code, 2);
  assert.equal((await check(root, "--storybook")).code, 2);
  for (const command of ["build", "preview"]) {
    assert.equal(await main(["components",command,"--no-setup","--storybook"], { cwd: root, stderr: {write(){}} }), 2);
  }
  assert.equal((await check(root, "--out", "package.json")).code, 1);
  assert.equal((await check(root, "--baseline", "package.json", "--update-baseline")).code, 1);
  assert.equal(await readFile(join(root, "package.json"), "utf8"), pkg);
  assert.match((await check(root)).report.issues[0], /Playwright/);
});

test("transparent components are checked on the selected light and dark canvas", async t => {
  const { root, remove } = await makeProject({
    ...files,
    "src/ui/button.tsx": 'export function Button(){return <span>Readable text</span>}',
    "src/app.css": ':root { color: #14201c } [data-theme="dark"] { color: #fbfaf6 }',
  }, modules);
  t.after(remove);
  const { code, report } = await check(root, "--theme", "light,dark", "--a11y");
  assert.equal(code, 0, JSON.stringify(report));
  assert.deepEqual(report.results.map(item => item.theme), ["light", "dark"]);
  for (const result of report.results) {
    assert.deepEqual(result.accessibility.violations, []);
    assert.deepEqual(result.accessibility.incomplete, []);
  }
});

test("automatic CI excludes setup and stories, runs axe, writes JSON, and compares real canvas pixels", async t => {
  const { root, remove } = await makeProject({
    ...files,
    "src/ui/button.threadmark.tsx": 'import {Button} from "./button"; export default { component:Button }; export const Bad = { render(){ throw new Error("Broken story") } }',
  }, modules);
  t.after(remove);
  const flags = ["--baseline", "pixels.json"];
  const first = await check(root, ...flags, "--update-baseline", "--out", "reports/ci.json", "--a11y");
  assert.equal(first.code, 0, JSON.stringify(first.report));
  assert.equal(first.report.total, 1);
  assert.equal(first.report.mode, "automatic");
  assert.equal(first.report.results[0].accessibility.violations.length, 0);
  assert.match(first.report.results[0].pixels, /^\d+x\d+:[a-f0-9]{64}$/);
  assert.deepEqual(JSON.parse(await readFile(join(root, "reports/ci.json"))), first.report);
  const baseline = await readFile(join(root, "pixels.json"), "utf8");
  assert.equal((await check(root, ...flags)).code, 0);
  await writeFile(join(root, "src/app.css"), ".btn { background: black; color: white; }");
  const changed = await check(root, ...flags);
  assert.equal(changed.code, 1);
  assert.deepEqual(changed.report.results[0].failures, ["Changed pixels"]);
  assert.equal((await check(root, "--stories", ...flags)).code, 1);
  const story = await check(root, "--stories");
  assert.equal(story.code, 1);
  assert.equal(story.report.results[0].story.export, "Bad");
  assert.equal(story.report.rendered, 0);
  await writeFile(join(root, "src/ui/button.tsx"), "export function Button(){ return <button/> }");
  const invalid = await check(root, ...flags, "--update-baseline", "--a11y");
  assert.equal(invalid.code, 1);
  assert.ok(invalid.report.results[0].accessibility.violations.some(v => v.id === "button-name"));
  assert.equal(await readFile(join(root, "pixels.json"), "utf8"), baseline);
});

test("a failing play alone fails CI and the automatic check never evaluates project annotations", async t => {
  const { root, remove } = await makeProject({
    ...files,
    ".storybook/main.ts": `throw Error("must never run"); const config = { stories: [{ directory: "../src", files: "**/*.cases.@(ts|tsx)" }] }; export default config;`,
    ".storybook/preview.ts": `export default { loaders: [async () => ({ checked: true })] }`,
    "src/ui/button.cases.tsx": `import { Button } from "./button";
      import { expect } from "storybook/test";
      export default { component: Button, args: {children:"Save"} };
      export const FailingPlay = { async play({step, loaded, canvas}) {
        await step("Check setup", async () => expect(loaded.checked).toBe(true));
        await step("Check action", async () => expect(canvas.getByRole("button")).toHaveTextContent("Wrong"));
      } };`,
    "src/ui/ignored.stories.ts": 'throw Error("excluded by main")',
  }, [...modules,"@storybook","storybook"]);
  t.after(remove);
  const { report, code } = await check(root, "--stories", "--storybook", "--a11y");
  assert.equal(report.mode, "storybook");
  assert.equal(code, 1);
  assert.equal(report.total, 1, JSON.stringify(report));
  assert.deepEqual(report.results[0].interaction, { play: true, status: "failed", steps: [
    {label:"Check setup", status:"passed"}, {label:"Check action", status:"failed"},
  ] });
  await writeFile(join(root, ".storybook/preview.ts"), 'throw Error("broken configuration");');
  assert.equal((await check(root)).code, 0);
  assert.equal((await check(root,"--stories","--storybook")).code, 1);
});

test("Threadmark stories bypass installed Storybook configuration and run with the local engine", async t => {
  const { root, remove } = await makeProject({
    ...files,
    ".storybook/main.ts": 'export default {stories:getDynamicGlobs()}',
    ".storybook/preview.ts": 'throw Error("unrelated preview")',
    "src/ui/broken.stories.ts": 'export default {',
    "src/ui/legacy.stories.js": 'import {Button} from "./button"; export default {component:Button}; export const Legacy = {}',
    "src/ui/button.threadmark.js": `import { Button } from "./button";
      export default { component: Button, args: { children: "Threadmark" } };
      export const Local = { play: ({canvasElement, step}) => step("Read", () => {
        if (canvasElement.querySelector("button").textContent !== "Threadmark") throw Error("Missing label");
      }) };`,
  }, [...modules, "@storybook", "storybook"]);
  t.after(remove);
  const { report, code } = await check(root, "--stories");
  assert.equal(code, 0, JSON.stringify(report));
  assert.equal(report.mode, "stories");
  assert.equal(report.results[0].story.format, "threadmark");
  assert.equal(report.passed, 1);
  assert.deepEqual(report.results[0].interaction.steps, [{ label: "Read", status: "passed" }]);
  const mixed = await check(root, "--stories", "--storybook");
  assert.equal(mixed.code, 1);
  assert.match(mixed.report.issues.join(" "), /\.storybook\/main/);
  assert.match(mixed.report.issues.join(" "), /broken\.stories/);
  assert.deepEqual(mixed.report.results.map(item => [item.story.export,item.rendered]), [["Local",true],["Legacy",false]]);
});

test("CSF factories preserve the preview globals and run assertions with the project renderer", async t => {
  const { root, remove } = await makeProject({
    ...files,
    ".storybook/preview.ts": `import { __definePreview as definePreview } from "@storybook/react";
      export default definePreview({ initialGlobals: { language: "en" } });`,
    "src/ui/button.stories.tsx": `import preview from "../../.storybook/preview";
      import { Button } from "./button";
      import { expect } from "storybook/test";
      const meta = preview.meta({ component: Button });
      export default meta;
      export const Primary = meta.story({args: {children: "Save"}, async play({canvas, globals, step}) {
        await step("Check label", async () => {
          await expect(globals.language).toBe("en");
          await expect(canvas.getByRole("button")).toHaveTextContent("Save");
        });
      } });`,
  }, [...modules, "@storybook", "storybook"]);
  t.after(remove);
  const { report, code } = await check(root, "--stories", "--storybook");
  assert.equal(code, 0, JSON.stringify(report));
  assert.deepEqual(report.results[0].interaction.steps, [{ label: "Check label", status: "passed" }]);
});

test("native stories fail on asynchronous loader and play errors even without Storybook installed", async t => {
  const { root, remove } = await makeProject({
    ...files,
    "src/ui/button.threadmark.tsx": `import {Button} from "./button";
      export default {component: Button, args: {children:"Save"}};
      export const Failed = {async play(){ await new Promise(done=>setTimeout(done,500)); throw Error("play failed"); }};
      export const Unavailable = {loaders:[async () => {throw Error("loader failed")}]};`,
  }, modules);
  t.after(remove);
  const { report, code } = await check(root, "--stories");
  assert.equal(code, 1);
  assert.equal(report.passed, 0);
  assert.deepEqual(report.results.map(r => r.interaction.status), ["failed", "failed"]);
});

test("automatic previews use the consuming docs site's CSS without executing its configuration", async t => {
  const { root, remove } = await makeProject({
    "package.json": files["package.json"],
    "docs/docusaurus.config.ts": `throw Error("Do not run"); export default {
      presets: [["classic", { theme: {customCss: ["./theme.css","./missing.css"]} }]]
    };`,
    "docs/theme.css": ".meter { display: block; width: 96px; height: 12px; background: green; }",
    "src/Meter.jsx": 'export function Meter(){return <div className="meter"/>}',
    "docs/Guide.jsx": 'import {Meter} from "../src/Meter"; export function Guide(){return <Meter/>}',
    "docs/Status.jsx": 'import {Meter} from "../src/Meter"; export function Status(){return <Meter/>}',
  }, modules);
  t.after(remove);
  const { report, code } = await check(root);
  assert.equal(code, 0, JSON.stringify(report));
  assert.equal(report.rendered, 1);
});

test("automatic inference supports JSX in plain JS, class props and dictionary iteration", async t => {
  const { root, remove } = await makeProject({
    "package.json": files["package.json"],
    "src/ui/fields.js": `import React from "react";
      export class Messages extends React.Component {
        render() { const data = this.props.messages; return Object.keys(data).map(key=><p key={key}>{data[key]}</p>); }
      }
      export class Rows extends React.Component {
        render() { const {items, renderItem} = this.props; return <div>{items.map(renderItem)}</div>; }
      }`,
    "src/main.js": 'import {Rows, Messages} from "./ui/fields"; export const App = props => <><Messages messages={props.messages}/><Rows items={props.rows} renderItem={props.render}/></>',
  }, modules);
  t.after(remove);
  const { report, code } = await check(root);
  assert.equal(code, 0, JSON.stringify(report));
  assert.equal(report.rendered, 2);
});

test("automatic inference fills geometry, keyed data and partial context collections", async t => {
  const { root, remove } = await makeProject({
    "package.json": files["package.json"],
    "src/ui/data.jsx": `import {createContext, useContext} from "react";
      export const Data = createContext({records: {a:{text:"Alpha"}, b:{text:"Beta"}}});
      export function Rectangle({bounds, crop, summary}) {
        const stamp = new Date(summary.time);
        const previous = new Date(Date.parse(summary.range.end) - 86400000);
        if (!previous.toISOString()) throw Error("Unusable parsed date");
        if (summary?.error && summary.error !== "none") throw Error("Unexpected error sample");
        if (Number.isNaN(stamp.getTime())) throw Error("Unusable date");
        return <div style={{width: bounds.right - bounds.left, height: bounds.bottom - bounds.top, aspectRatio: crop.w / crop.h}} />;
      }
      const InnerContext = createContext(null);
      export const Outer = createContext(null);
      export function InnerProvider({children}) {
        const {name} = useContext(Outer);
        return <InnerContext.Provider value={name}>{children}</InnerContext.Provider>;
      }
      export function Pair({records, pair}) {
        const label = useContext(InnerContext);
        if (!label) throw Error("Missing nested provider");
        return <span>{label} {records[pair.first].text} {records[pair.last].text}</span>;
      }
      export const Lookup = createContext(null);
      export function Options({pair, id: selected}) {
        const {rows} = useContext(Lookup);
        if (!rows[selected].title) throw Error("Unresolved selection");
        const {records, groups} = useContext(Data);
        return <div>{records[pair.start].text}{records[pair.end].text}{groups.options.map(o => <span key={o.id}>{o.text}</span>)}</div>;
      }`,
    "src/main.jsx": `import {Rectangle, Pair, Options} from "./ui/data";
      export const App = data => <><Rectangle bounds={data.bounds} crop={data.crop} summary={data.summary} />
        <Pair records={data.records} pair={data.pair} /><Options pair={data.pair} /></>;`,
  }, modules);
  t.after(remove);
  const { report, code } = await check(root);
  assert.equal(code, 0, JSON.stringify(report));
  assert.equal(report.rendered, 3);
});

test("the automatic check fails if application code imports a custom fixture", async t => {
  const { root, remove } = await makeProject({
    ...files,
    "src/__fixtures__/label.ts": 'export const label = "Faked success"',
    "src/ui/button.tsx": 'import {label} from "../__fixtures__/label"; export function Button() { return <button>{label}</button> }',
  }, modules);
  t.after(remove);
  const { code, report } = await check(root);
  assert.equal(code, 1);
  assert.equal(report.total, 1);
  assert.equal(report.rendered, 0);
  assert.match(report.results[0].failures.join(" "), /Requested an excluded module: .*__fixtures__/);
});

test("story CI fails empty, unsupported or invisible sets and checks story-only components", async t => {
  const { root, remove } = await makeProject(files, modules);
  t.after(remove);
  const empty = await check(root, "--stories");
  assert.equal(empty.code, 1);
  assert.equal(empty.report.total, 0);
  await writeFile(join(root, "src/ui/other.threadmark.tsx"), "export default {}; export const A = {};");
  await writeFile(join(root, "src/ui/table.threadmark.tsx"), `
    import { Table } from "./table";
    export default { component: Table };
    export const Filled = { render: () => <Table><Table.Row><td>Table</td></Table.Row></Table> };
    export const Blank = { render: () => null };`);
  const { report, code } = await check(root, "--stories");
  assert.equal(code, 1);
  assert.match(report.issues.join(" "), /other\.threadmark/);
  assert.equal(report.total, 2);
  assert.equal(report.rendered, 1, JSON.stringify(report));
  assert.equal(report.results.find(r => r.story.export === "Blank").rendered, false);
});
