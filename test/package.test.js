import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
test("bundle id, version range, patch and runtime assets", () => {
  const pkg = JSON.parse(read("package.json"));
  let client;
  runInNewContext(read(pkg.exports["./client"]), { window: { __ModuleLoader__: { load(m) { client = m; } } } });
  assert.equal(pkg.name, client.id);
  assert.equal(pkg.engines.dsh, "^0.3.0-rc.1");
  assert.ok(read(pkg.dsh.bundle.patch).includes(pkg.name));
  assert.match(read(pkg.exports["."]), /export function apply/);
  assert.match(read(pkg.exports["./icon"]), /viewBox="0 0 36 36"/);
  assert.equal(pkg.dsh.client.platform, "web");
  const locales = ["en", "zh"].map(lang => JSON.parse(read(`locale/${lang}.json`)).meta);
  assert.deepEqual(Object.keys(locales[0]).sort(), Object.keys(locales[1]).sort());
  for (const meta of locales) assert.ok(meta.title && meta.description);
});

// Inspect the shipped sidebar rules; verify computed sizes separately in DSH Web.
function sidebarRule(selector) {
  const styles = read("client.js").split("const styles = `")[1].split("`")[0];
  const start = styles.split(`.genui-side ${selector} {`)[1];
  assert.ok(start, `Missing scoped rule for ${selector}`);
  return start.split("}")[0].replaceAll(" ", "");
}

test("sidebar overrides the GenUI 0.22 height cap and keeps scrolling", () => {
  const body = sidebarRule("[data-genui-panel] > [data-genui-panel-body]");
  assert.ok(body.includes("max-height:none;"));
  assert.ok(body.includes("overflow:auto;"));
});

test("only a present, visible body expands the panel (0.21 removes it, 0.22 hides it)", () => {
  const panel = sidebarRule("[data-genui-panel]:has(> [data-genui-panel-body]:not([hidden]))");
  assert.ok(panel.includes("height:100%;"));
});
