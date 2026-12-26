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

const storageKey = "dsh.genui.panel";
const entry = (seq, type, data) => ({ type: "event", event: { seq, type, data } });
const turn = (seq, turn) => entry(seq, "turn/start", { turn });
const spec = { title: "最新流程", panel: true, items: [{ type: "mermaid", code: "graph TD;A-->B" }] };
const result = (seq, data = {}) => entry(seq, "tool/ptc-dispatch", {
  name: "render_ui", subCallId: `call-${seq}`, isError: false, meta: spec, ...data,
});
const fallback = { title: "GenUI 面板", items: [
  { type: "text", content: "GenUI · 66 个组件" }, { type: "text" }, { type: "list" }, { type: "text" },
] };
const legacy = { maxSeenSeq: 230002, localBarrier: 230002, snapshot: fallback, local: fallback };
const tail = [turn(15114, 289), result(15134), turn(15142, 290), result(15159), entry(15165, "turn/end", { turn: 290 })];

function follow(initial, stored, unavailable = false) {
  const f = start();
  let value = JSON.stringify({ order: ["A", "B"], sessions: { A: stored, B: legacy } });
  const storage = {
    getItem(key) { assert.equal(key, storageKey); return value; },
    setItem(key, next) { assert.equal(key, storageKey); if (unavailable) throw Error("quota"); value = next; },
  };
  const listeners = new Set();
  let snapshot = { entries: initial };
  const feed = {
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  const changes = [];
  const stop = f.plugin.watchPanels(feed, "A", change => changes.push(change), storage);
  return { changes, listeners, stop() { stop(); f.stop(); }, read: () => JSON.parse(value).sessions,
    send(kind, entries) {
      snapshot = { change: { kind, entries }, get entries() {
        assert.equal(kind, "replace", "do not materialize history on streamed events"); return entries;
      } };
      for (const listener of listeners) listener();
    },
  };
}

test("legacy turn/step barrier no longer blocks the latest collapsed PTC panel", () => {
  const f = follow(tail, legacy);
  assert.equal(f.changes.length, 1);
  assert.equal(f.changes[0].reset, true);
  assert.equal(f.changes[0].update.seq, 15159);
  assert.equal(f.changes[0].update.spec, spec);
  const { A, B } = f.read();
  assert.deepEqual(B, legacy);
  assert.deepEqual(A, { ...legacy, localBarrier: 15113, maxSeenSeq: 15113 });
  f.stop();
});

test("a previously cleared panel or saved tool stays put until a fresh update", () => {
  for (const stored of [{ ...legacy, snapshot: null, local: null }, { ...legacy, activeToolId: "saved" }]) {
    const f = follow([], stored);
    f.send("replace", tail);
    assert.equal(f.read().A.maxSeenSeq, 15165);
    assert.equal(f.changes[0].update, null);
    f.send("append", [result(15170)]);
    assert.equal(f.changes.at(-1).update.seq, 15170);
    f.stop();
  }
});

test("keep valid barriers, pending edits and unknown cache formats intact", () => {
  for (const stored of [{ ...legacy, localBarrier: 15159, maxSeenSeq: 15159 },
    { ...legacy, pending: { ops: [] } }, { ...legacy, maxSeenSeq: 350001 }, { ...legacy, localBarrier: "invalid" }]) {
    const f = follow(tail, stored);
    assert.deepEqual(f.read().A, stored);
    assert.equal(f.changes.length, 0);
    f.stop();
  }
  const f = follow(tail, legacy, true);
  assert.deepEqual(f.read().A, legacy);
  assert.equal(f.changes.length, 0);
  f.stop();
});

test("only settled panel results publish, not arguments, inline tools, failures or older pages", () => {
  const f = follow([result(100), entry(101, "session/end-seed", { inherited: true })]);
  f.send("prepend", [result(50)]);
  f.send("append", [entry(102, "tool/ptc-dispatch-start", { name: "render_ui", arguments: { spec } }),
    result(103, { name: "validate_dsh_ui" }), result(104, { isError: true }),
    result(105, { meta: null }), result(106, { meta: { ...spec, panel: false } }),
    result(107, { meta: { panel: true, items: [] } }), { type: "transient", event: result(108).event }]);
  assert.equal(f.changes.length, 0);
  f.send("append", [result(109)]);
  f.send("replace", [result(109)]);
  f.send("append", [entry(110, "tool/call", { callId: "direct", name: "render_ui" })]);
  f.send("append", [entry(111, "tool/result", { message: { toolCallId: "direct", isError: false }, meta: spec })]);
  assert.deepEqual(f.changes.map(x => x.update.seq), [109, 111]);
  f.stop();
  assert.equal(f.listeners.size, 0);
  f.send("append", [result(112)]);
  assert.equal(f.changes.length, 2);
});

test("a later complete window can lower an unresolved legacy cursor", () => {
  const f = follow([turn(11780, 229)], legacy);
  assert.equal(f.changes.length, 0);
  f.send("replace", tail);
  assert.equal(f.changes[0].update?.seq, 15159);
  f.send("append", [result(15170)]);
  assert.equal(f.changes.at(-1).update.seq, 15170);
  f.stop();
});

test("preserve an unrecognized local override and migrate an exact old step", () => {
  const custom = { title: "用户设置", items: [{ type: "text", content: "保留" }] };
  const local = follow(tail, { ...legacy, local: custom, snapshot: custom });
  assert.equal(local.changes[0].update, null);
  assert.equal(local.read().A.localBarrier, 15165);
  local.stop();
  const exact = follow([entry(11844, "assistant/message", { turn: 230, step: 2 }), ...tail],
    { ...legacy, local: null, localBarrier: -1, snapshot: spec });
  assert.equal(exact.read().A.localBarrier, -1);
  assert.equal(exact.read().A.maxSeenSeq, 11844);
  assert.equal(exact.changes[0].update.seq, 15159);
  exact.stop();
});
