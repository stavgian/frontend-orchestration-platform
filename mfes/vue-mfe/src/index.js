// Finance: a small Vue app. It owns time entries and billing for the active context and
// announces every change with an event; it knows nothing about who listens.
import { computed, createApp, defineCustomElement, h, onMounted, onUnmounted, reactive, ref, version } from "vue";
// The only thing this app shares with the others: the published message library.
import { connect } from "@stavgian/mfe-communication";
import { open, requestClose } from "@stavgian/modal-dock";

const RATE = 250;
// Fictional time entries, keyed by the context id the shell announces.
const INITIAL = {
  "CASE-2026-1082": [{ who: "A. Marlowe", hours: 6.5 }, { who: "T. Brandt", hours: 3 }],
  "CASE-2026-1083": [{ who: "J. Okafor", hours: 4 }],
  "CASE-2026-1084": [{ who: "S. Lindqvist", hours: 12 }, { who: "R. Hale", hours: 8.5 }],
  "CASE-2026-1085": [{ who: "M. Duarte", hours: 5 }],
  "CASE-2026-1086": [{ who: "K. Brennan", hours: 7.5 }, { who: "T. Brandt", hours: 2 }],
};

// Time entries per context id, shared by the page and its windows.
const entries = reactive({});
const list = (id) => (entries[id] ??= [...(INITIAL[id] ?? [])]);
const totalOf = (id) => list(id).reduce((sum, e) => sum + e.hours, 0);

// One connection for this app, held by its page and by each open window: windows outlive
// the page, and publishing needs a live connection.
let bus = null;
let holders = 0;
function holdBus() {
  if (holders++ === 0) {
    bus = connect({
      id: "vue-mfe",
      name: "Finance",
      version: "1.0.0",
      // Read at runtime, so the shell shows the version this bundle really ships.
      meta: { framework: `Vue ${version}`, element: "Vue defineCustomElement" },
    });
    // Every entry, from the page or a window, lands in the shared list the same way.
    bus.subscribe("billing:updated", ({ payload: p }) => list(p.contextId).push({ who: "You", hours: p.hours }));
  }
  return bus;
}
function releaseBus() {
  if (--holders === 0) {
    bus.disconnect();
    bus = null;
  }
}

function logTime(contextId, hours, description) {
  const total = totalOf(contextId) + hours;
  bus.publish("billing:updated", {
    contextId,
    hours,
    totalHours: total,
    amount: total * RATE,
    ...(description ? { description } : {}),
    text: `Logged ${hours} h, ${total} h billed in total`,
  });
}

const STYLES = `
  :host { display: block; font: 15px/1.5 var(--font-sans, Inter, system-ui, sans-serif); color: var(--text, #171a20); }
  .ctx { margin: 0 0 10px; font-size: 13px; color: var(--text-secondary, #5a6578); }
  ul { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 6px; }
  li { display: flex; gap: 10px; padding: 8px 12px; border-radius: 8px; background: var(--surface, #f7f8fa); font-size: 14px; }
  li span:first-child { flex: 1; }
  .total { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .total strong { font-size: 20px; }
  .actions { display: flex; gap: 8px; }
  button { font: inherit; font-size: 13px; font-weight: 600; padding: 6px 14px; border-radius: 9999px; cursor: pointer; border: 0; color: #fff; background: #1e7a3c; }
  button:focus-visible { outline: 2px solid #0495d4; outline-offset: 3px; }
  .empty { margin: 0; padding: 18px 12px; text-align: center; color: var(--text-secondary, #5a6578); font-size: 14px; border-radius: 8px; border: 2px dashed var(--border, #e5e7eb); }
`;

const FinanceApp = {
  setup() {
    const ctx = ref(null);
    const current = computed(() => (ctx.value ? list(ctx.value.contextId) : []));
    const hours = computed(() => current.value.reduce((sum, e) => sum + e.hours, 0));
    let offs = [];
    let mounted = false;

    onMounted(() => {
      mounted = true;
      const connection = holdBus();
      // Follow the portal's active context; ask once in case it was announced before this app loaded.
      offs = [connection.subscribe("context:changed", (msg) => (ctx.value = msg.payload))];
      connection.request("context:get", undefined, { to: "portal" }).then((c) => mounted && c && (ctx.value = c), () => {});
    });

    // The connection may live on in an open window: drop only this page's listeners.
    onUnmounted(() => {
      mounted = false;
      offs.forEach((off) => off());
      releaseBus();
    });

    return () =>
      ctx.value
        ? [
            h("p", { class: "ctx" }, `Context ${ctx.value.contextId}`),
            h("ul", current.value.map((e, i) => h("li", { key: i }, [h("span", e.who), h("span", `${e.hours} h`)]))),
            h("div", { class: "total" }, [
              h("span", [h("strong", `€${(hours.value * RATE).toLocaleString("en")}`), ` · ${hours.value} h billed`]),
              h("span", { class: "actions" }, [
                h("button", { onClick: () => logTime(ctx.value.contextId, 1.5) }, "Log 1.5 h"),
                h("button", { onClick: () => openLogTime(ctx.value.contextId) }, "Log time"),
              ]),
            ]),
          ]
        : h("p", { class: "empty" }, "Waiting for a context from the portal…");
  },
  styles: [STYLES],
};

const FORM_STYLES = `
  form { display: grid; gap: 14px; font: 15px/1.5 var(--font-sans, Inter, system-ui, sans-serif); color: var(--text, #171a20); }
  label { display: grid; gap: 6px; font-size: 13px; font-weight: 600; color: var(--text-secondary, #5a6578); }
  input { font: inherit; font-size: 15px; font-weight: 400; color: var(--text, #171a20); padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border, #e5e7eb); background: #fff; }
  input:focus-visible { outline: 2px solid #0495d4; outline-offset: 1px; }
  button { justify-self: end; font: inherit; font-size: 13px; font-weight: 600; padding: 7px 18px; border-radius: 9999px; cursor: pointer; border: 0; color: #fff; background: #1e7a3c; }
  button:focus-visible { outline: 2px solid #0495d4; outline-offset: 3px; }
`;

const LogTimeForm = {
  props: { contextId: String, onDirty: Function },
  setup(props) {
    const hours = ref("");
    const description = ref("");
    const input = (model) => (e) => {
      model.value = e.target.value;
      props.onDirty(true);
    };
    const save = (e) => {
      e.preventDefault();
      props.onDirty(false);
      logTime(props.contextId, Number(hours.value), description.value.trim());
      requestClose(e.target);
    };
    return () =>
      h("form", { onSubmit: save }, [
        h("label", ["Hours", h("input", { type: "number", min: 0.25, max: 24, step: 0.25, required: true, value: hours.value, onInput: input(hours) })]),
        h("label", ["Description", h("input", { required: true, pattern: ".*\\S.*", value: description.value, onInput: input(description) })]),
        h("button", "Save"),
      ]);
  },
};

/** The window lives in the portal's <modal-dock>, as its own Vue app, so it outlives this app's page. */
function openLogTime(contextId) {
  const win = open({ title: `Log time ${contextId}`, owner: "vue-mfe" });
  holdBus(); // after open(): if there is no dock, open() throws and nothing is held
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = FORM_STYLES;
  const mountPoint = document.createElement("div");
  root.append(style, mountPoint);
  win.element.append(host);
  let dirty = false;
  const app = createApp(LogTimeForm, { contextId, onDirty: (d) => (dirty = d) });
  app.mount(mountPoint);
  win.onBeforeClose(() => !dirty || confirm("Discard your changes?"));
  win.onClose(() => {
    try {
      app.unmount();
    } finally {
      releaseBus(); // even if unmounting throws
    }
  });
}

if (!customElements.get("vue-mfe")) {
  customElements.define("vue-mfe", defineCustomElement(FinanceApp));
}
