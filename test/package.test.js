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
