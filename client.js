window.__ModuleLoader__.load({
  id: "@local/dsh-genui-sidebar",
  factory(require) {
    const React = require("react");
    const { createPortal } = require("react-dom");
    const h = React.createElement;
    const DOCK = "conversation.input.dock";
    const FENCE = "conversation.chat.markdown.fence";
    const TAB = "sidebar.right.pane.tab";
    const ID = "@local/dsh-genui-sidebar";
    const NS = "genuiSidebar";
    const messages = {
      zh: { title: "GenUI", description: "打开当前会话的交互面板", empty: "还没有面板内容",
        help: "在对话框输入 /panel，或让助手把内容放到面板。", elsewhere: "面板正在另一个分栏中显示。" },
      en: { title: "GenUI", description: "Open the interactive panel for this session", empty: "No panel yet",
        help: "Type /panel in the chat or ask the assistant to put content in the panel.", elsewhere: "The panel is visible in another pane." },
    };

    // A tab borrows a target; closing it must never unmount GenUI. When two
    // panes show the same session, the most recently shown one gets the view.
    function createSessions() {
      const rooms = new Map();
      function roomFor(id) {
        if (!rooms.has(id)) rooms.set(id, { targets: new Set(), panes: new Set() });
        return rooms.get(id);
      }
      function sync(id, room) {
        const current = [...room.panes].at(-1);
        const target = [...room.targets].at(-1) ?? null;
        for (const show of room.panes) show(show === current ? target : null, show !== current);
        if (!room.targets.size && !room.panes.size) rooms.delete(id);
      }
      return {
        provide(id, target) {
          const room = roomFor(id);
          room.targets.add(target);
          sync(id, room);
          return () => {
            room.targets.delete(target);
            sync(id, room);
          };
        },
        attach(id, show) {
          const room = roomFor(id);
          room.panes.add(show);
          sync(id, room);
          return () => {
            room.panes.delete(show);
            show(null, false);
            sync(id, room);
          };
        },
      };
    }

    function Icon({ size = 20 } = {}) {
      return h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none",
        stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", "aria-hidden": true },
        h("rect", { x: 2, y: 4, width: 20, height: 16, rx: 3 }),
        h("path", { d: "M12 4v16M5.5 9h3M5.5 12h2M15 15v-2m2 2V9m2 6v-4" }));
    }

    const styles = `
      .genui-side, .genui-side > .genui-mount, .genui-side > .genui-mount > div {
        box-sizing:border-box; width:100%; height:100%; min-width:0; min-height:0;
      }
      .genui-side { overflow:auto; }
      .genui-side > .genui-mount:not(:has(> :not(:empty))) { display:none; }
      .genui-side > .genui-mount:has(> :not(:empty)) + .genui-hint { display:none; }
      /* Override composer sizing only inside the sidebar portal. */
      .genui-side .genui-mount > div > [data-genui-panel] {
        box-sizing:border-box; width:100%; max-width:none; margin:0; border:0; border-radius:0;
        display:flex; flex-direction:column;
      }
      /* On collapse 0.21 removes the body, while 0.22 keeps it hidden. */
      .genui-side [data-genui-panel]:has(> [data-genui-panel-body]:not([hidden])) { height:100%; }
      .genui-side [data-genui-panel] > [role="separator"][aria-orientation="horizontal"] { display:none; }
      .genui-side [data-genui-panel] > :not([data-genui-panel-body]) { flex:none; }
      .genui-side [data-genui-panel] > [data-genui-panel-body] {
        flex:1 1 0; min-height:0; min-width:0; height:auto; max-height:none; overflow:auto;
      }
      .genui-hint { display:grid; justify-items:center; text-align:center; gap:8px; padding:32px 12px;
        color:var(--dsw-alias-label-secondary); font-size:13px; line-height:1.55; }
      .genui-hint strong { color:var(--dsw-alias-label-primary); font-weight:500; }
    `;

    // GenUI used turn * 1000 + step for fences, but now compares both tools
    // and fences with SessionSeq. Only rebase a demonstrably future cursor
    // on a complete tail window, never on a page of older history.
    function panelCursor(storage, id, entries) {
      const key = "dsh.genui.panel";
      let cursor = -1;
      try {
        const store = JSON.parse((storage ?? window.localStorage).getItem(key));
        const saved = store?.sessions?.[id];
        if (!Number.isSafeInteger(saved?.maxSeenSeq)) return { cursor };
        cursor = saved.maxSeenSeq;
        const tail = entries.findLast(e => e.type === "event")?.event.seq;
        if (!Number.isSafeInteger(tail) || cursor <= tail || cursor < 1000 || saved.pending
          || !Number.isSafeInteger(saved.localBarrier) || saved.localBarrier < -1 || saved.localBarrier > cursor
          || !Array.isArray(store.order) || !store.order.includes(id)
          || !(saved.snapshot === null || Array.isArray(saved.snapshot?.items))) return { cursor };
        const turn = Math.floor(cursor / 1000), step = cursor % 1000;
        const boundary = entries.find(({ type, event }) => type === "event" && (
          (event.type === "assistant/message" && event.data.turn === turn && event.data.step === step)
          || (event.type === "turn/start" && event.data.turn > turn)))?.event;
        if (!boundary) return { cursor };
        // For a truncated window, only replay from the first known later turn.
        // Recover the stock /panel guide, but do not replay over a user’s
        // clear, saved tool or unrecognized local override.
        const items = saved.local?.items;
        const guide = Array.isArray(items) && items.length === 4 && items[0]?.type === "text"
          && items[0].content?.startsWith("GenUI · ") && items[2]?.type === "list";
        const custom = saved.localBarrier === cursor && saved.local && !guide;
        const seq = saved.snapshot === null || saved.activeToolId || custom ? tail
          : boundary.type === "turn/start" ? boundary.seq - 1 : boundary.seq;
        saved.maxSeenSeq = seq;
        saved.localBarrier = Math.min(saved.localBarrier, seq);
        (storage ?? window.localStorage).setItem(key, JSON.stringify(store));
        return { cursor: seq, reset: true };
      } catch {
        // Missing, inaccessible, corrupt or full storage must not break the dock.
        return { cursor };
      }
    }

    // Tool views are lazy (collapsed PTC branches, virtualized history). Follow
    // durable results, not tool arguments, reasoning or the visibility of rows.
    function watchPanels(feed, id, publish, storage) {
      const calls = new Set();
      let last = -1;
      function consume(entries, replace) {
        if (!entries.length) return;
        let reset = false, update = null;
        if (replace) {
          calls.clear();
          const state = panelCursor(storage, id, entries);
          reset = !!state.reset;
          last = reset ? state.cursor : Math.max(last, state.cursor);
        }
        for (const { type, event } of entries) {
          if (type !== "event") continue;
          const { seq, data } = event;
          if (event.type === "session/end-seed" && data.inherited) {
            calls.clear(); update = null; continue;
          }
          if (event.type === "tool/call" && data.name === "render_ui") calls.add(data.callId);
          if (event.type === "tool/result") {
            if (!calls.delete(data.message.toolCallId) || data.message.isError
              || (event.surfaceOp && event.surfaceOp !== "append")) continue;
          } else if (event.type !== "tool/ptc-dispatch" || data.name !== "render_ui" || data.isError) continue;
          const spec = data.meta;
          if (!Number.isSafeInteger(seq) || seq <= last || spec?.panel !== true
            || !Array.isArray(spec.items) || !spec.items.length) continue;
          last = seq;
          update = { seq, spec };
        }
        if (reset || update) publish({ reset, update });
      }
      consume(feed.getSnapshot().entries, true);
      return feed.subscribe(() => {
        const { change } = feed.getSnapshot();
        if (change.kind === "append" || change.kind === "replace") consume(change.entries, change.kind === "replace");
      });
    }

    // Use GenUI’s own non-visual panel publisher. Do not mount another live
    // tool card (charts, scripts, editors) or put a fake row into the chat.
    function ToolPanel({ fence, injected, update }) {
      const [anchor] = React.useState(() => document.createElement("div"));
      const { seq, spec } = update;
      // GenUI treats render_ui as replace even when the input has fence flags.
      const code = JSON.stringify({ ...spec, append: undefined, patch: undefined });
      return createPortal(h("div", { "data-chat-anchor-key": `genui-sidebar:${seq}` },
        h(fence.component, { ...injected, lang: "dsh-ui", streaming: false, code, messageSeq: () => seq })), anchor);
    }

    function install(ctx, source, t) {
      const sessions = createSessions();
      const subscribeFence = fn => ctx.slots.subscribe(FENCE, fn);
      const getFence = () => ctx.slots.entries(FENCE).find(entry =>
        entry.module === source.module && entry.options.id === `${source.module}/fence/dsh-ui`
        && typeof entry.component === "function" && typeof entry.inject === "function");

      function SessionPanel(props) {
        const { sessionId } = props;
        const feed = ctx.get?.("sessions", false)?.binding?.(sessionId)?.eventSource;
        const fence = React.useSyncExternalStore(subscribeFence, getFence);
        const [state, setState] = React.useState({ generation: 0 });
        React.useEffect(() => {
          if (!feed) return;
          const injected = fence?.inject(sessionId);
          if (injected?.isSidechat !== false || typeof injected.messageSeq !== "function") return;
          return watchPanels(feed, sessionId, ({ reset, update }) => {
            // Remount just once after migration: GenUI releases its in-memory
            // barrier on unmount and rehydrates it from the corrected record.
            const publisher = update && h(ToolPanel, { fence, injected, update, key: update.seq });
            setState(prev => ({ generation: prev.generation + Number(reset), fence, publisher }));
          });
        }, [sessionId, feed, fence]);
        return h(React.Fragment, null,
          h(source.component, { ...props, key: state.generation }),
          state.fence === fence && state.publisher);
      }

      function Bridge(props) {
        const [target] = React.useState(() => document.createElement("div"));
        React.useLayoutEffect(() => sessions.provide(props.sessionId, target), [props.sessionId, target]);
        return createPortal(h(SessionPanel, { ...props, key: props.sessionId }), target);
      }

      function Sidebar({ sessionId, useTabInfo, t }) {
        const { tab } = useTabInfo();
        const mount = React.useRef(null);
        const [elsewhere, setElsewhere] = React.useState(false);
        React.useLayoutEffect(() => {
          if (!tab.visible) return;
          const host = mount.current;
          return sessions.attach(sessionId, (target, busy) => {
            setElsewhere(busy);
            if (!target) host.replaceChildren();
            else if (host.firstChild !== target) host.replaceChildren(target);
          });
        }, [sessionId, tab.visible]);
        return h("section", { className: "genui-side", "aria-label": t("title") },
          h("style", null, styles),
          h("div", { className: "genui-mount", ref: mount }),
          h("div", { className: "genui-hint", role: "status" },
            h(Icon, { size: 28 }), h("strong", null, t(elsewhere ? "elsewhere" : "empty")),
            !elsewhere && h("span", null, t("help"))));
      }

      const title = () => t("title");
      const off = [];
      const dispose = () => { while (off.length) off.pop()(); };
      try {
        off.push(ctx.slots.register({ name: TAB, key: ID, locale: NS,
          inject: sessionId => ({ sessionId }) }, Sidebar));
        off.push(ctx.sidebarRightTabs.register({
          id: ID, kind: "genui-sidebar", title, keepMounted: true,
          guide: [{ id: "genui", order: 55, title, description: () => t("description"), icon: Icon }],
        }));
        // Shadow last. DSH still retains the source in the raw entries ledger.
        off.push(ctx.slots.register({ name: DOCK, id: source.options.id,
          order: source.options.order, priority: -1, inject: source.inject }, Bridge));
        return dispose;
      } catch (error) {
        dispose();
        throw error;
      }
    }

    function findSource(slots) {
      const candidates = slots.entries(DOCK).filter(entry =>
        entry.options.id === "genui-panel" && entry.module !== ID);
      if (candidates.length !== 1) return null;
      const [entry] = candidates;
      return entry.module === "@changfenhuang/dsh-genui" && (entry.options.priority ?? 0) === 0
        && typeof entry.component === "function" && typeof entry.inject === "function"
        && !entry.store && !entry.children && !entry.locale ? entry : null;
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, messages));
      const t = ctx.locale.bind(NS);
      ctx.slots.inject(TAB, () => ctx.slots.inject(DOCK, () => {
        let current = null, dispose, pending = false, stopped = false;
        // Coalesce changes, including our own synchronous registration events.
        function refresh() {
          if (pending || stopped) return;
          pending = true;
          queueMicrotask(() => {
            pending = false;
            if (stopped) return;
            const source = findSource(ctx.slots);
            if (source === current) return;
            current = source;
            dispose?.();
            dispose = undefined;
            if (!source) return;
            try { dispose = install(ctx, source, t); }
            catch (error) { console.warn("GenUI sidebar: keeping the original dock", error); }
          });
        }
        const unsubscribe = ctx.slots.subscribe(DOCK, refresh);
        refresh();
        return () => {
          stopped = true;
          unsubscribe();
          dispose?.();
        };
      }));
    }

    return { inject: ["slots", "sidebarRightTabs", "locale"], apply, createSessions, watchPanels };
  },
});
