import assert from "node:assert/strict";
import { test } from "node:test";
import * as parser from "@babel/parser";
import { scanComponents } from "../src/cli/components/scan.js";
import { describeFramework } from "../src/cli/components/frameworks.js";

function inspect(files, storybook = false) {
  const sources = Object.entries(files).map(([file, text]) => ({ file, text }));
  const scan = scanComponents({ parser, sources, storybook });
  const components = scan.components
    .filter((item) => item.framework)
    .map((item) => describeFramework(item, scan.components));
  return { scan, components };
}

test("Vue and Svelte resolve imported aliases, literal bindings and TypeScript choices without evaluating the project", () => {
  const { scan, components } = inspect({
    "src/ui/Badge.vue": `<script setup lang="ts">
      interface Props { level: "info" | "review"; active?: boolean; count: number }
      withDefaults(defineProps<Props>(),{active:true})
    </script><template><strong>{{ level }}</strong></template>`,
    "src/ui/Badge.svelte": '<script lang="ts">export let count:number = 1;</script><b>{count}</b>',
    "src/ui/index.ts": 'export {default as Label} from "./Badge.vue";',
    "src/Inbox.vue": `<script setup>import {Label as StatusBadge} from "./ui"; throw Error("must never run")</script>
      <template><status-badge level="review" :active="false" :count="6"/></template>`,
    "src/Folder.svelte": '<script>import Count from "./ui/Badge.svelte";</script><Count count={9}/>',
    "tests/Mock.svelte": '<script>import Count from "../src/ui/Badge.svelte";</script><Count count={99}/>',
  });
  assert.deepEqual(scan.checked.unreadable, []);
  assert.equal(components.length, 2);
  const badge = components.find((item) => item.framework === "vue");
  assert.deepEqual(badge.start, { level: "review", active: false, count: 6 });
  assert.deepEqual(badge.options.level.values, { info: 0, review: 1 });
  assert.equal(badge.relations.consumers[0].lines[0], 2);
  assert.deepEqual(components.find((item) => item.framework === "svelte").start, { count: 9 });
  assert.deepEqual(
    scan.libraries.map((item) => [item.folder, item.inUse, item.uses]),
    [["src/ui", 2, 2]],
  );
});

test("Angular external templates and custom element registrations supply controls without importing stories or private markup", () => {
  const { scan, components } = inspect({
    "ui/badge.ts": `import {Input,Component,input} from "@angular/core";
      @Component({selector:"ui-badge",template:"<slot></slot>"})
      export class Badge { @Input("message") label = "Ready"; disabled = input(false) }`,
    "src/page.html":
      '<ui-badge message="Private draft" [disabled]="true"></ui-badge><web-card label="Private draft" open></web-card>',
    "ui/card.js":
      'class Card extends HTMLElement { static get observedAttributes() { return ["label","open"] } } customElements.define("web-card",Card);',
    "fixtures/demo.html": '<web-card label="Fixture"></web-card>',
    "fixtures/test.ts": 'customElements.define("no-test", class extends HTMLElement {});',
  });
  assert.equal(components.length, 2);
  assert.deepEqual(components.find((c) => c.name === "Badge").start, { message: "Private draft", disabled: true });
  assert.deepEqual(components.find((c) => c.name === "Card").start, { label: "Private draft", open: true });
  assert.ok(!JSON.stringify(scan).includes("Private draft"));
  assert.ok(components.every((c) => c.uses === 1 && c.docs.usages[0].file === "src/page.html"));
});

test("stories resolve aliased SFCs, Angular classes and unique custom elements without creating application uses", () => {
  const { scan, components } = inspect({
    "src/Label.vue": "<template><span>Label</span></template>",
    "src/Chip.svelte": "<b>Chip</b>",
    "src/index.ts": 'export { default as Label } from "./Label.vue"',
    "src/time.ts": '@Component({ selector:"clock-face", template:"Clock" }) export class Clock {}',
    "src/live.js": 'customElements.define("live-status", class extends HTMLElement {});',
    "src/vue.stories.ts":
      'import {Label as Badge} from "./index"; export default {component:Badge}; export const Blue = {};',
    "src/clock.threadmark.js":
      'import * as ui from "./time"; export default { component: ui.Clock }; export const Day = {};',
    "src/chip.stories.js":
      'import Item from "./Chip.svelte"; export default {component: Item}; export const Large = {};',
    "src/live.stories.js":
      'throw Error("never evaluate"); export default { component:"live-status" }; export const Online = {};',
    "src/missing.stories.js": 'export default {component:"missing-tag"}; export const Broken = {};',
  }, true);
  assert.deepEqual(
    scan.checked.storyIssues.map((i) => i.file),
    ["src/missing.stories.js"],
  );
  assert.deepEqual(components.map((c) => c.stories[0].export).sort(), ["Blue", "Day", "Large", "Online"]);
  assert.ok(components.every((c) => c.uses === 0 && !c.examples.length));
  assert.equal(scan.components.length, 4);
});

test("mixed React and native libraries keep both inventories and report unreadable scripts", () => {
  const { scan } = inspect({
    "ui/Chip.jsx": "export const Chip = () => <button/>; export const Hint = () => <div/>;",
    "View.jsx": 'import {Chip} from "./ui/Chip"; export const View = () => <Chip/>;',
    "ui/Notice.vue": "<template><p>Notice</p></template>",
    "Page.vue": '<script setup>import Notice from "./ui/Notice.vue"</script><template><Notice /></template>',
    "Bad.svelte": "<script>const = </script>",
  });
  assert.deepEqual(
    scan.components.map((item) => [item.name, item.uses]),
    [
      ["Chip", 1],
      ["Notice", 1],
      ["Hint", 0],
    ],
  );
  assert.equal(scan.libraries[0].inUse, 2);
  assert.deepEqual(scan.checked.unreadable, ["Bad.svelte"]);
});
