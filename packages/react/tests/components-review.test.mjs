import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { pixelDiff } from "../src/cli/components/preview/checks.js";
import { decision, mergeFeedback, renderLibrary } from "../src/cli/components/preview/library.js";

const feedback = items => ({ format: "threadmark-feedback/1", items });
const response = (revision, fields) => ({ id: randomUUID(), revision, author: "Lin", time: 1, action: "Approved", note: "", ...fields });

test("a review follows a specific snapshot and each reviewer's latest decision", () => {
  const first = { id: randomUUID(), name: "Button", feedback: [] };
  const next = { ...first, id: randomUUID(), feedback: [] };
  const entries = [first, next];
  const note = response(first.id, { action: "Comment", note: "Thanks", time: 4 });
  const changes = response(first.id, { action: "Changes requested", author: "Kim", time: 2 });
  assert.equal(mergeFeedback(entries, feedback([changes, note, note, response(first.id)])), 3);
  assert.equal(decision(first.feedback), "Changes requested");
  assert.equal(decision(next.feedback), "Awaiting review");
  const approval = response(first.id, { author: "Kim", time: 3 });
  assert.equal(mergeFeedback(entries, feedback([approval])), 1);
  assert.equal(mergeFeedback(entries, feedback([approval])), 0);
  assert.equal(decision(first.feedback), "Approved");
  assert.equal(first.feedback.at(-1).action, "Comment");
});

test("invalid or unrelated responses cannot partially import, add HTML fields or carry approvals forward", () => {
  const entry = { id: randomUUID(), feedback: [] };
  const good = response(entry.id);
  for (const bad of [{ action: "Delete" }, { action: "Comment", note: " " }, { author: [] }, { note: "x".repeat(4001) },
    { time: -1 }, { revision: randomUUID() }, { id: undefined }]) {
    assert.throws(() => mergeFeedback([entry], feedback([good, response(entry.id, bad)])));
    assert.deepEqual(entry.feedback, []);
  }
  assert.throws(() => mergeFeedback([entry], { items: [good] }));
  mergeFeedback([entry], feedback([{ ...good, png: "unsafe", html: "<script>" }]));
  assert.deepEqual(entry.feedback, [good]);
});

test("standalone review serializes text safely and omits local component code and args", () => {
  const variant = "</script><script>alert(1)</script>$&";
  const html = renderLibrary("/*LIBRARY_DATA*/", [{ name: "Item", variant, args: { key: "private" }, file: "src/secret.jsx", feedback: [] }]);
  assert.doesNotMatch(html, /<|private|secret/);
  assert.equal(JSON.parse(html)[0].variant, variant);
});

test("visual comparison counts changed pixels once and includes alpha", () => {
  const before = new Uint8ClampedArray(12);
  const after = new Uint8ClampedArray([1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 1]);
  const { count, mask } = pixelDiff(before, after);
  assert.equal(count, 2);
  assert.deepEqual([mask[3], mask[7], mask[11]], [255, 0, 255]);
  assert.equal(pixelDiff(before, before).count, 0);
  assert.throws(() => pixelDiff(before, after.slice(4)));
});
