import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

let bundle;
test.beforeAll(async () => {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("../../src/captureVersion.js", import.meta.url))],
    bundle: true, write: false, format: "iife", globalName: "captureKit",
  });
  bundle = result.outputFiles[0].text;
});

test("one-shot capture keeps private ancestors, custom masks and raw attributes out of the saved data", async ({ page }) => {
  await page.setContent(`<h1 title="SENTINEL_TITLE">Public heading</h1>
    <div class="mask-me"><span>SENTINEL_CUSTOM</span></div>
    <div data-threadmark-sensitive><b>SENTINEL_MARKER</b></div>
    <div style="display:none">SENTINEL_HIDDEN</div>
    <input value="SENTINEL_INPUT"><textarea>SENTINEL_AREA</textarea>
    <section data-threadmark-root>SENTINEL_OVERLAY</section>
    <section id="public">Visible label</section>`);
  await page.addScriptTag({ content: bundle });
  const result = await page.evaluate(async () => {
    const { captureVersion } = window.captureKit;
    const page = await captureVersion({ kind: "page", ignoredSelectors: [".mask-me"] });
    const second = await captureVersion({ kind: "page", ignoredSelectors: [".mask-me"] });
    const clip = await captureVersion({ kind: "section", target: document.querySelector("#public") });
    const serialized = await page.file.text();
    return { events: JSON.parse(serialized), stable: serialized === await second.file.text(),
      clip: clip.file.type, thumbnail: clip.thumbnail.type };
  });
  expect(result.events.map(e => e.type)).toEqual([4, 2]);
  expect(JSON.stringify(result.events)).toContain("Public heading");
  expect(JSON.stringify(result.events)).not.toContain("SENTINEL");
  expect(result.stable).toBe(true);
  expect(result.clip).toBe("image/webp");
  expect(result.thumbnail).toBe("image/webp");
});

test("review metrics are optional and exclude masked, drawn and ambiguous targets", async ({page}) => {
  await page.setContent(`<main data-threadmark-id="picker" style="border-radius:12px;padding:10px">
    <div data-private data-threadmark-id="sensitive">Secret</div>
    <span data-threadmark-id="manual">Hidden</span>
    <div data-threadmark-id="bad label">Private value</div>
    <button>Apply</button></main>`);
  await page.addScriptTag({content:bundle});
  const result=await page.evaluate(async()=>{
    const {captureVersion}=window.captureKit;
    const options={kind:"component",target:document.querySelector("main"),hiddenElements:[document.querySelector("span")]};
    const plain=await captureVersion(options);
    const measured=await captureVersion({...options,measure:true});
    const crop=await captureVersion({kind:"section",region:{left:0,top:0,width:20,height:20},measure:true});
    document.querySelector("button").setAttribute("data-threadmark-id","picker");
    const ambiguous=await captureVersion({...options,measure:true});
    return {plain:plain.measurements,measured:measured.measurements,crop:crop.measurements,ambiguous:ambiguous.measurements};
  });
  expect(result.plain).toBeUndefined();
  expect(result.crop).toBeUndefined();
  expect(result.ambiguous).toBeUndefined();
  expect(result.measured.targets.map(t=>t.id)).toEqual(["picker"]);
  expect(result.measured.targets[0].values.borderRadius).toBe("12px");
  expect(result.measured.targets[0].rect).toEqual([0,0,10000,10000]);
  expect(JSON.stringify(result.measured)).not.toContain("Private value");
});

test("opt-in highlight boxes use copy-relative edges and never include a masked descendant", async ({page})=>{
  await page.setContent(`<main style="margin:35px;width:200px;height:100px" data-threadmark-id="card">
    <div style="margin-left:50px;width:50px;height:20px" data-threadmark-id="submit"></div>
    <div style="width:200px;height:20px;margin-left:150px" data-threadmark-id="clipped"></div>
    <span data-private data-threadmark-id="hidden">Secret</span></main>`);
  await page.addScriptTag({content:bundle});
  const targets=await page.evaluate(async()=> (await captureKit.captureVersion({
    kind:"section", target:document.querySelector("main"), measure:true,
  })).measurements.targets);
  expect(targets.map(({id,rect})=>[id,rect])).toEqual([
    ["card",[0,0,10000,10000]],["submit",[2500,0,5000,2000]],["clipped",[7500,2000,10000,4000]]
  ]);
});

test("page design identifiers are explicit, bounded, stable and never copied from masks or unrelated classes", async ({ page }) => {
  await page.setContent(`<html style="font-size:20px"><body>
    <button data-threadmark-component="Button" data-threadmark-variant="Style=Primary" data-threadmark-id="pay-submit">Pay</button>
    <div class="card-mapped PRIVATE_CSS" id="PRIVATE_DOM" data-threadmark-id="listing">Welcome</div>
    <div data-threadmark-id="intro">Hello</div>
    <div class="card-mapped" data-threadmark-component="Alert">Conflict</div>
    <div data-threadmark-sensitive><b data-threadmark-component="PRIVATE_BLOCK">secret</b></div>
    <section><span class="card-mapped" data-threadmark-id="PRIVATE_MANUAL">secret</span></section>
    <input data-threadmark-id="PRIVATE_FIELD" value="secret">
    <div aria-hidden="true"><span data-threadmark-id="PRIVATE_ARIA">Hidden identifier</span></div>
    <span data-threadmark-component="PRIVATE_EMAIL@example.test"></span>
    <div style="display:none" data-threadmark-id="PRIVATE_HIDDEN"></div>
    <div class="private" data-threadmark-component="PRIVATE_CUSTOM"></div>
  </body></html>`);
  await page.addScriptTag({ content: bundle });
  const result = await page.evaluate(async () => {
    const options = { kind: "page", ignoredSelectors:[".private"], hiddenElements:[document.querySelector("section")] };
    const capture = async library => (await captureKit.captureVersion({ ...options, componentLibrary: library })).file.text();
    const library = { revision: 7, components: [{ name:"Card", variant:"Small", className:"card-mapped" }] };
    const value = await capture(library);
    const events = JSON.parse(value);
    const markers = [];
    function walk(node) { if (node.component) markers.push(node.component); node.childNodes?.forEach(walk); }
    walk(events[1].data.node);
    return { markers, meta:events[0].data.design, value, stable:value === await capture(library), old:await capture() };
  });
  expect(result.stable).toBe(true);
  expect(result.value).not.toMatch(/PRIVATE_|card-mapped|secret/);
  expect(result.old).not.toContain("pay-submit");
  expect(result.meta).toEqual({ version:1, revision:7, rootSize:20, skipped:1 });
  expect(result.markers).toEqual([
    { name:"Button", variant:"Style=Primary", id:"pay-submit", conflict:false },
    { name:"Card", variant:"Small", id:"listing", conflict:false },
    { name:"", variant:"", id:"intro", conflict:false },
    { name:"Alert", variant:"", id:"", conflict:true },
  ]);
});

test("a mapped image selection keeps the root variant with opt-in measurements only", async ({ page }) => {
  await page.setContent('<button class="btn-primary" style="border-radius:6px">Continue</button>');
  await page.addScriptTag({ content: bundle });
  const targets = await page.evaluate(async () => {
    const options = { kind:"component", target:document.querySelector("button"),
      componentLibrary:{ revision:2,components:[{name:"Button",variant:"Primary",className:"btn-primary"}] } };
    const plain = await captureKit.captureVersion(options);
    const measured = await captureKit.captureVersion({...options,measure:true});
    return [plain.measurements || null, measured.measurements.targets];
  });
  expect(targets[0]).toBeNull();
  expect(targets[1]).toMatchObject([{id:"@selection",component:{name:"Button",variant:"Primary",conflict:false},values:{borderRadius:"6px"}}]);
});

test("a failed selection never becomes a page capture", async ({ page }) => {
  await page.setContent('<div data-private><b>hidden</b></div><button>Choose</button>');
  await page.addScriptTag({ content: bundle });
  const results = await page.evaluate(async () => {
    const button = document.querySelector("button");
    const capture = options => window.captureKit.captureVersion({ kind: "component", ...options })
      .then(() => "saved", error => error.name);
    const missing = await capture({});
    const privateChild = await capture({ target: document.querySelector("b") });
    const aborted = await capture({ target: button, signal: AbortSignal.abort() });
    const moving = capture({ target: button });
    button.style.marginLeft = "50px";
    const moved = await moving;
    button.remove();
    return [missing, privateChild, aborted, moved, await capture({ target: button })];
  });
  expect(results).toEqual(["Error", "Error", "AbortError", "Error", "Error"]);
});

test("drawn sections contain only the chosen area and apply manual masks before rendering", async ({ page }) => {
  await page.setContent(`<style>body{margin:0}main{width:150px;height:100px;background:red}
    aside{width:100px;height:80px;background:lime}</style>
    <main>Top of page</main><aside>SENTINEL_MANUAL</aside>`);
  await page.addScriptTag({ content: bundle });
  const result = await page.evaluate(async () => {
    const { captureVersion } = window.captureKit;
    const sensitive = document.querySelector("aside");
    const region = {left:10,top:130,width:50,height:40};
    const clip = hiddenElements => captureVersion({kind:"section",region,hiddenElements});
    async function sample({ file }) {
      const image = await createImageBitmap(file);
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(image,0,0,50,40);
      return [...ctx.getImageData(25,20,1,1).data];
    }
    const visible = await clip([]);
    const masked = await clip([sensitive]);
    const doc = await captureVersion({kind:"page",hiddenElements:[sensitive]});
    sensitive.remove();
    return {
      dimensions:[masked.width,masked.height], visible:await sample(visible), masked:await sample(masked),
      content:await doc.file.text(), stale:await clip([sensitive]).then(() => false, () => true),
    };
  });
  expect(result.dimensions).toEqual([50,40]);
  expect(result.visible[1]).toBeGreaterThan(240);
  expect(result.masked[1]).toBeLessThan(60);
  expect(result.masked[3]).toBe(255);
  expect(result.content).toContain("Top of page");
  expect(result.content).not.toContain("SENTINEL_MANUAL");
  expect(result.stale).toBe(true);
});
