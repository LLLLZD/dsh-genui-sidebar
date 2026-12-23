import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const dock = "conversation.input.dock";
const side = "sidebar.right.pane.tab";
const name = "@local/dsh-genui-sidebar";
const original = {
  module: "@changfenhuang/dsh-genui", options: { id: "genui-panel", order: 50 },
  component: function Panel() {}, inject: sessionId => ({ sessionId, sendGenuiAction() {} }),
};
const tick = () => new Promise(resolve => setImmediate(resolve));

function start(initial = [], rejectTab = false) {
  let bundle;
  const warnings = [];
  runInNewContext(readFileSync(new URL("../client.js", import.meta.url), "utf8"), {
    window: { __ModuleLoader__: { load(value) { bundle = value; } } }, queueMicrotask,
    console: { warn: message => warnings.push(message) },
  });
  assert.equal(bundle.id, name);
  const plugin = bundle.factory(id => {
    assert.ok(["react", "react-dom"].includes(id));
    return {}; // Registration must not render components or touch the document.
  });
  const entries = [...initial];
  const listeners = new Set();
  const tabs = new Set();
  const cleanups = [];
  const notify = () => { for (const fn of listeners) fn(); };
  const ctx = {
    effect(fn) { const stop = fn(); cleanups.push(stop); return stop; },
    locale: { register: () => () => {}, bind: () => key => key },
    slots: {
      inject(key, fn) { return ctx.effect(fn); },
      entries(key) { return entries.filter(e => (e.name ?? dock) === key); },
      subscribe(key, fn) { assert.equal(key, dock); listeners.add(fn); return () => listeners.delete(fn); },
      register(options, component) {
        const entry = { module: name, name: options.name, options, component, inject: options.inject };
        entries.push(entry); notify();
        return () => { const i = entries.indexOf(entry); if (i >= 0) entries.splice(i, 1); notify(); };
      },
    },
    sidebarRightTabs: { register(tab) {
      if (rejectTab) throw new Error("occupied kind");
      tabs.add(tab); return () => tabs.delete(tab);
    } },
  };
  plugin.apply(ctx);
  return { plugin, entries, tabs, listeners, notify, warnings, stop: () => cleanups.reverse().forEach(fn => fn()),
    ours: key => ctx.slots.entries(key).filter(e => e.module === name) };
}

test("late GenUI, unrelated updates, disable and unload", async () => {
  const f = start(); await tick();
  assert.equal(f.tabs.size, 0);
  f.entries.push(original); f.notify(); await tick();
  const [entry] = f.ours(dock);
  assert.equal(entry.options.id, "genui-panel");
  assert.equal(entry.options.priority, -1);
  assert.equal(entry.inject("B").sessionId, "B");
  assert.equal(entry.inject("A").sessionId, "A");
  assert.equal(f.tabs.size, 1);
  const [tab] = f.tabs;
  assert.equal(tab.keepMounted, true);
  assert.equal(tab.guide.length, 1);
  assert.equal(f.ours(side)[0].options.key, tab.id);
  f.notify(); await tick();
  assert.equal(f.ours(dock)[0], entry);
  f.entries.splice(f.entries.indexOf(original), 1); f.notify(); await tick();
  assert.equal(f.tabs.size, 0); assert.equal(f.entries.length, 0);
  f.entries.push(original); f.notify(); await tick();
  assert.equal(f.tabs.size, 1);
  f.notify(); f.stop(); await tick();
  assert.equal(f.listeners.size, 0); assert.equal(f.tabs.size, 0);
  assert.deepEqual(f.entries, [original]);
});

test("ignore unknown or incompatible entries, yield to competitors", async () => {
  for (const change of [{ module: "foreign" }, { inject: undefined }, { store: {} }, { component: null }]) {
    const f = start([{ ...original, ...change }]); await tick();
    assert.equal(f.tabs.size, 0); assert.equal(f.ours(dock).length, 0); f.stop();
  }
  const f = start([original]); await tick();
  f.entries.push({ ...original, module: "other", options: { id: "genui-panel", priority: -2 } });
  f.notify(); await tick();
  assert.equal(f.ours(dock).length, 0); assert.equal(f.tabs.size, 0); f.stop();
});

test("failed sidebar registration leaves the original alone", async () => {
  const f = start([original], true); await tick();
  assert.match(f.warnings[0], /keeping the original dock/);
  assert.deepEqual(f.entries, [original]); f.stop();
});

test("a transient second bridge must not strand a live tab", () => {
  const f = start();
  const sessions = f.plugin.createSessions();
  const original = {}, transient = {};
  let shown;
  const detach = sessions.attach("same", value => { shown = value; });
  const release = sessions.provide("same", original);
  const retire = sessions.provide("same", transient);
  assert.equal(shown, transient);
  retire(); assert.equal(shown, original);
  release(); assert.equal(shown, null);
  detach(); f.stop();
});

test("session ownership survives tab closure, transfers between panes, and releases", () => {
  const f = start();
  const sessions = f.plugin.createSessions();
  const a = {}, b = {};
  const release = sessions.provide("a", a);
  const other = sessions.provide("b", b);
  let first, second, separate, occupied;
  const close = sessions.attach("a", (value, busy) => { first = value; occupied = busy; });
  const closeB = sessions.attach("b", value => { separate = value; });
  assert.equal(first, a); assert.equal(separate, b);
  const detach = sessions.attach("a", value => { second = value; });
  assert.equal(first, null); assert.equal(second, a); assert.equal(occupied, true);
  detach(); assert.equal(occupied, false); assert.equal(first, a); assert.equal(second, null);
  close(); assert.equal(first, null);
  const reopened = sessions.attach("a", value => { first = value; });
  assert.equal(first, a);
  release(); assert.equal(first, null); assert.equal(separate, b);
  reopened(); closeB(); other(); f.stop();
});
