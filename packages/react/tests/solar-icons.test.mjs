import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("the SDK icon module matches the pinned Solar artwork", async () => {
  const generator = fileURLToPath(new URL("../../../scripts/build-icons.mjs", import.meta.url));
  await promisify(execFile)(process.execPath, [generator, "--check"]);
});

test("each Solar icon supports Linear, Bold and Duotone with the original component name", async t => {
  const server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => server.close());
  const icons = await server.ssrLoadModule("/src/icons.jsx");
  const families = Object.entries(icons).filter(([key]) => key.endsWith("Icon"));
  assert.ok(families.length >= 166);
  for (const [name, Icon] of families) {
    const render = variant => renderToStaticMarkup(createElement(Icon, { variant, size: 18, "aria-label": name }));
    assert.equal(render(), render("linear"), name);
    assert.match(render("linear"), /stroke="currentColor"/, name);
    assert.match(render("bold"), /fill="currentColor"/, name);
    assert.doesNotMatch(render("bold"), /opacity="0.5"/, name);
    assert.match(render("duotone"), /opacity="0.5"/, name);
    assert.ok(render("duotone").includes(`aria-label="${name}"`));
  }
});
