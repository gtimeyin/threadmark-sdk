import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { createServer, request } from "node:http";
import test from "node:test";

import { main } from "../src/cli/main.js";
import { makeProject, NEXT_APP, preview, VITE_APP } from "./fixtures/preview-projects.mjs";

const files = async (root) => (await readdir(root, { recursive: true })).filter((path) => !path.startsWith("node_modules/")).sort();
const status = (url, options = {}) => new Promise((resolve, reject) => {
  request(url, options, (response) => { response.resume(); resolve(response.statusCode); }).on("error", reject).end();
});

test("serves the project's components with values from its own code, and leaves nothing behind", async (t) => {
  const { root, remove } = await makeProject(VITE_APP);
  const before = await files(root);
  const running = await preview(root);
  t.after(async () => { await running.stop(); await remove(); });
  assert.match(running.out(), /5 components from src\/ui\nhttp:\/\/127\.0\.0\.1:\d+\/__threadmark\/\n/, running.err());

  const { project, components } = await (await fetch(new URL("data.json", running.url))).json();
  assert.equal(project, "vite-app");
  const button = components.find(({ name }) => name === "Button");
  assert.equal(button.start.children, "Save it");
  assert.equal(button.start.tone, "loud");
  assert.deepEqual(components.find(({ name }) => name === "Table.Row").inside[0].map(({ name }) => name), ["Table"]);
  assert.match(await (await fetch(running.url)).text(), /<nav class="tabs" id="tabs" aria-label="Design system">/);
  const tokens = await (await fetch(new URL("tokens.json", running.url))).json();
  assert.deepEqual(tokens.kinds.map(({ kind, count }) => [kind, count]), [["colors", 2], ["type", 2], ["radius", 1], ["motion", 1]]);
  const tokensPage = await fetch(new URL("tokens", running.url));
  assert.match(tokensPage.headers.get("content-security-policy"), /^connect-src 'self'/);
  assert.match(await tokensPage.text(), /id="threadmark-tokens"/);
  const frame = await fetch(new URL("frame?c=0", running.url));
  assert.match(await frame.text(), /id="threadmark-preview"/);
  assert.match(frame.headers.get("content-security-policy"), /^connect-src 'self'/);

  assert.equal(await running.stop(), 0);
  assert.deepEqual(await files(root), before, "nothing is written in the project");
});

test("automatic previews prefer loaded data, native number formatting and shared selector lists", async t => {
  const { root, remove } = await makeProject({
    ...VITE_APP,
    "src/ui/history.jsx": `export function History({ result, mode }) {
      if (result.error) return <p>{result.error.message}</p>;
      const total = result.data.total.toLocaleString("en-US");
      if (mode === "list") { return <section className="listing">{total}{result.syncError && <p>Sync failed</p>}</section>; }
      if (mode === "chart") { return <><div>{total}</div></>; }
      return null;
    }`,
    "src/ui/other.jsx": 'import "./layout.css"; import "./unrelated.css"; import { Button } from "./button"; export function Other(){return <Button>Other</Button>}',
    "src/ui/layout.css": ".sidebar, .column nav, .listing { display:grid; gap:12px }",
    "src/ui/unrelated.css": ".extra, .unrelated .listing { display:none }",
    "src/App.tsx": 'import { History } from "./ui/history"; import { Other } from "./ui/other"; export function App(){ return <><History/><Other/></>; }',
  });
  const running = await preview(root, ["--no-setup"]);
  t.after(async () => { await running.stop(); await remove(); });
  const { components } = await (await fetch(new URL("data.json", running.url))).json();
  const { start, styles } = components.find(item => item.name === "History");
  assert.equal(start.result.error, null);
  assert.equal(start.result.syncError, false);
  assert.equal(typeof start.result.data.total, "number");
  assert.equal(start.mode, "list");
  assert.ok(styles.includes("/src/ui/layout.css"));
  assert.ok(!styles.includes("/src/ui/unrelated.css"));
});

test("a self-contained usage wins over unresolved nested props, and result rows prefer their success branch", async t => {
  const { root, remove } = await makeProject({
    ...VITE_APP,
    "src/ui/panel.jsx": `export function Panel({ title, children }) { return <div>{title}{children}</div>; }
      export function Spinner() { return <span role="status">Loading</span>; }
      export function Warning({ error }) { return <aside>{error.message}</aside>; }
      export function Results({ rows }) { return <div>{rows.map(row =>
        row.error ? <span role="alert">{row.error}</span> : <p>{row.label}</p>)}</div>; }`,
    "src/App.tsx": `import { Panel, Warning, Results, Spinner } from "./ui/panel";
      export function App({ error, rows, pending }) { return <>
        <Panel title="Preparing" wide>{pending ? <Spinner/> : <button>Continue</button>}</Panel>
        <Panel title="Request"><Warning error={error}/><button>Cancel</button></Panel>
        <Panel title="Change"><button>Save</button></Panel>
        <Results rows={rows}/>
      </>; }`,
  });
  const running = await preview(root, ["--no-setup"]);
  t.after(async () => { await running.stop(); await remove(); });
  const { components } = await (await fetch(new URL("data.json", running.url))).json();
  const panel = components.find(item => item.name === "Panel");
  assert.equal(panel.start.title, "Change");
  assert.equal(panel.examples.find(example => example.args.title === "Preparing")?.args.children.$component, "Spinner");
  assert.ok(panel.examples.some(example => example.args.title === "Request"));
  const { rows } = components.find(item => item.name === "Results").start;
  assert.ok(rows.length && rows.every(row => row.label && !row.error));
});

test("offers every library, and the components shared outside one", async (t) => {
  const { root, remove } = await makeProject({
    ...VITE_APP,
    "src/parts/note.tsx": "export function Note({ children }: { children: React.ReactNode }) { return <p>{children}</p>; }",
    "src/pages/a.tsx": `import { Note } from "../parts/note"; export const A = () => <Note>One</Note>;`,
    "src/pages/b.tsx": `import { Note } from "../parts/note"; export const B = () => <Note>Two</Note>;`,
  });
  const running = await preview(root);
  t.after(async () => { await running.stop(); await remove(); });
  const read = async (path) => (await fetch(new URL(path, running.url))).json();
  const first = await read("data.json");
  assert.deepEqual([first.libraries, first.library], [["src/ui", "Shared across the app"], 0]);
  assert.equal(first.components[0].usedIn, undefined);
  assert.ok(first.groups.ways.type.some(({ name, items }) => name === "Buttons" && first.components[items[0]].name === "Button"));
  const shared = await read("data.json?l=1");
  assert.deepEqual(shared.components.map(({ name, start }) => [name, start.children]), [["Note", "One"]]);
  assert.equal(await status(new URL("frame?l=1&c=0", running.url)), 200);
  for (const path of ["frame?l=1&c=1", "frame?l=9&c=0", "frame?l=x&c=0", "data.json?l=9", "data.json?l=-1"]) assert.equal(await status(new URL(path, running.url)), 404, path);
});

test("never reaches a backend, and only answers at its own address", async (t) => {
  const { root, remove } = await makeProject(VITE_APP);
  const running = await preview(root);
  t.after(async () => { await running.stop(); await remove(); });
  assert.equal(await status(new URL("/api/users", running.url)), 503, "ahead of the app's own API plugin");
  assert.equal(await status(new URL("/api", running.url)), 503);
  assert.equal(await status(new URL("/save", running.url), { method: "POST" }), 405);
  assert.notEqual(await status(new URL("/backend/x", running.url)), 500, "the app's proxy is off");
  assert.equal(await status(new URL("data.json", running.url), { headers: { host: "elsewhere.test" } }), 403);
  assert.equal((await fetch(new URL("data.json", running.url))).headers.get("access-control-allow-origin"), null);
  for (const [name, type] of [["look.css", "text/css"], ["look.js", "text/javascript"]]) {
    const response = await fetch(new URL(name, running.url));
    assert.equal(response.status, 200, name);
    assert.match(response.headers.get("content-type"), new RegExp(`^${type}`));
  }
  // Threadmark's dashboard may show it on a Components tab; other sites can't.
  for (const path of ["", "hello", "tokens", "frame?c=0"]) {
    const response = await fetch(new URL(path, running.url));
    assert.equal(response.headers.get("content-security-policy").split("; ").at(-1),
      "frame-ancestors 'self' https://app.usethreadmark.com https://app-production-3a5f.up.railway.app http://localhost:* http://127.0.0.1:*", path);
    const body = await response.text();
    if (path === "hello") assert.match(body, /parent\.postMessage\(\{"from":"threadmark-components","project":"vite-app","id":"[a-f0-9]{32}"\}, "\*"\)/);
  }
  assert.equal(await status(new URL("frame?c=99", running.url)), 404);
  assert.equal(await status(new URL("frame", running.url)), 404);
});

test("the handshake distinguishes same-named checkouts and survives a restart without exposing a path", async (t) => {
  const first = await makeProject(VITE_APP);
  const copy = await makeProject(VITE_APP);
  t.after(first.remove);
  t.after(copy.remove);
  async function getId(root) {
    const running = await preview(root);
    try {
      const html = await (await fetch(new URL("hello", running.url))).text();
      assert.equal(html.includes(root), false);
      return /"id":"([a-f0-9]{32})"/.exec(html)[1];
    } finally { await running.stop(); }
  }
  const id = await getId(first.root);
  assert.equal(await getId(first.root), id);
  assert.notEqual(await getId(copy.root), id);
});

test("runs Next.js components without their server code, keys or Vite config", async (t) => {
  // No @vitejs/plugin-react here: Vite alone is enough.
  const { root, remove } = await makeProject(NEXT_APP, ["react", "react-dom", "scheduler", "vite"]);
  const running = await preview(root);
  t.after(async () => { await running.stop(); await remove(); });
  assert.ok(running.url, running.err());
  const code = async (path) => { const response = await fetch(new URL(path, running.url), { headers: { "sec-fetch-dest": path.startsWith("/src/") ? "script" : "iframe" } }); assert.equal(response.status, 200, path); return response.text(); };
  const link = await code("/src/ui/nav-link.tsx");
  assert.match(link, /threadmark-next:next\/link/);
  assert.doesNotMatch(link, /do-not-read-me/);
  // Wait for Vite to finish preparing React, so stopping has nothing to cancel.
  await code(/"(\/@fs\/[^"]+\/deps\/[^"]+)"/.exec(link)[1]);
  const actions = await code("/src/app/actions.ts");
  assert.match(actions, /export const save = async/);
  assert.doesNotMatch(actions, /secret/);
  assert.match(await code("/__threadmark/frame?c=0"), /<html lang="en" class="theme">/);
});

test("says what is missing in plain words", async (t) => {
  const empty = await makeProject({}, []);
  const noVite = await makeProject(VITE_APP, ["react", "react-dom"]);
  const noReact = await makeProject(VITE_APP, ["vite"]);
  const nothing = await makeProject({ "package.json": {}, "src/a.js": "export const a = 1;" });
  const full = await makeProject(VITE_APP);
  t.after(() => Promise.all([empty, noVite, noReact, nothing, full].map(({ remove }) => remove())));
  for (const [root, args, message] of [
    [empty.root, [], /There's no package\.json in/],
    [noVite.root, [], /npm install --save-dev vite/],
    [noReact.root, [], /needs React 18 or newer/],
    [nothing.root, [], /No shared components in use were found/],
    [full.root, ["--library", "src/nope"], /No components in use were found in src\/nope\. Choose one of these:\n\n {2}src\/ui/],
  ]) {
    const result = await preview(root, args);
    assert.equal(result.code, 1, String(message));
    assert.match(result.err(), message);
  }
});

test("a port that is taken is refused when asked for, and stepped past when not", async (t) => {
  const { root, remove } = await makeProject(VITE_APP);
  const busy = createServer().listen(0, "127.0.0.1");
  t.after(() => busy.close());
  await new Promise((resolve) => busy.once("listening", resolve));
  const result = await preview(root, ["--port", String(busy.address().port)]);
  assert.equal(result.code, 1);
  assert.match(result.err(), /is already in use\. Choose another with --port/);

  const first = await preview(root);
  t.after(first.stop);
  const second = await preview(root, ["--library", "./src/ui/"]);
  t.after(second.stop);
  assert.ok(second.url, second.err());
  assert.notEqual(first.url, second.url);
  t.after(remove);
});

test("options are checked before anything runs", async () => {
  for (const args of [["--port", "abc"], ["--port", "70000"], ["--json"], ["--out", "x"], ["--port"]]) {
    let err = "";
    assert.equal(await main(["components", "preview", ...args], { stdout: { write() {} }, stderr: { write(text) { err += text; } } }), 2, args.join(" "));
    assert.match(err, /Not a port number|Unknown option/);
  }
  let err = "";
  assert.equal(await main(["components", "scan", "--open"], { stdout: { write() {} }, stderr: { write(text) { err += text; } } }), 2);
  assert.match(err, /Unknown option: --open/);
});

test("team variants only transfer compatible, changed scalar controls", async () => {
  const {sharedState}=await import("../src/cli/components/preview/editor.js");
  const component={controls:["label","secret","onClick","image","owner","href","data","color"].map(name=>({name})),flags:{disabled:{}},options:{},inside:[]};
  const draft={args:{label:"Submit",secret:"abc",onClick:"fn",owner:"test",href:"link",image:"https://example.com",data:{$html:"b"},disabled:true,color:"blue"},background:"White",dotted:true,width:"Fit",parent:null};
  const state=(applied)=>sharedState(component,{},["owner"],{label:"Submit",color:"red"},draft,"",applied);
  const {settings,skipped}=state();
  assert.deepEqual(settings.args,{disabled:true,color:"blue"});
  assert.equal(skipped,6);
  assert.deepEqual(state(settings).args,{label:"Submit",disabled:true,color:"blue"});
  assert.throws(()=>state({...settings,args:{onClick:"bad"}}));
  assert.throws(()=>state({...settings,story:"unknown"}));
  assert.throws(()=>state({...settings,parent:"unknown"}));
});
