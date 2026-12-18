// Compliance: a plain-JavaScript native Web Component.
// The only thing this app shares with the others: the published message library.
import { connect } from "@stavgian/mfe-communication";
import { open, requestClose } from "@stavgian/modal-dock";

// Fictional checks, keyed by the context id the shell announces.
const INITIAL = {
  "CASE-2026-1082": [{ check: "Conflict check", result: "pass" }, { check: "Sanctions screening", result: "pass" }],
  "CASE-2026-1083": [{ check: "Conflict check", result: "pass" }, { check: "Privacy review", result: "review" }],
  "CASE-2026-1084": [{ check: "Conflict check", result: "pass" }, { check: "Anti-money-laundering", result: "review" }],
  "CASE-2026-1085": [{ check: "Conflict check", result: "pass" }],
  "CASE-2026-1086": [{ check: "Conflict check", result: "pass" }, { check: "Data-protection review", result: "review" }],
};

// Messages come from other apps, so never insert them into HTML unescaped.
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const STYLES = `
  :host { display: block; font: 15px/1.5 var(--font-sans, Inter, system-ui, sans-serif); color: var(--text, #171a20); }
  .ctx { margin: 0 0 10px; font-size: 13px; color: var(--text-secondary, #5a6578); }
  ul { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 6px; }
  li { display: flex; gap: 10px; padding: 8px 12px; border-radius: 8px; background: var(--surface, #f7f8fa); font-size: 14px; }
  li span:first-child { flex: 1; }
  .pass { color: var(--ok, #15803d); font-weight: 600; }
  .review { color: #a16207; font-weight: 600; }
  button { font: inherit; font-size: 13px; font-weight: 600; padding: 6px 14px; border-radius: 9999px; cursor: pointer; border: 0; color: #fff; background: #c2410c; }
  button:focus-visible { outline: 2px solid #0495d4; outline-offset: 3px; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .empty { margin: 0; padding: 18px 12px; text-align: center; color: var(--text-secondary, #5a6578); font-size: 14px; border-radius: 8px; border: 2px dashed var(--border, #e5e7eb); }
`;

// One connection for this app, held by its page and by each open window: windows outlive
// the page, and publishing needs a live connection.
let bus = null;
let holders = 0;
// Checks per context id, kept outside the page: a window can save while the page is away.
const checks = {};
const listOf = (contextId) => (checks[contextId] ??= [...(INITIAL[contextId] ?? [])]);
// Mounted pages, re-rendered when a check lands.
const pages = new Set();
function holdBus() {
  if (holders++ === 0) {
    bus = connect({
      id: "js-mfe",
      name: "Compliance",
      version: "1.0.0",
      meta: { framework: "Plain JavaScript", element: "Native Web Component" },
    });
    // Every check, from a page or a review window, lands in the list the same way.
    bus.subscribe("compliance:check:completed", ({ payload: c }) => {
      listOf(c.contextId).push({ check: c.check, result: c.result });
      pages.forEach((page) => page.render());
    });
  }
  return bus;
}
function releaseBus() {
  if (--holders === 0) {
    bus.disconnect();
    bus = null;
  }
}

const resultText = (result) => (result === "pass" ? "passed" : "needs review");
const publishCheck = (contextId, check, result, extra = {}) =>
  bus.publish("compliance:check:completed", { contextId, check, result, ...extra, text: `${check}: ${resultText(result)}` });

class JsMfe extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.ctx = null;
    this.unsubscribe = [];
  }

  connectedCallback() {
    const bus = holdBus();
    this.unsubscribe = [
      // Follow the portal's active context; ask once in case it was announced before this app loaded.
      bus.subscribe("context:changed", (msg) => this.setContext(msg.payload)),
      // Someone uploaded a document: screen it, then tell everyone the outcome.
      bus.subscribe("document:uploaded", ({ payload: doc }) =>
        publishCheck(doc.contextId, `Document screening: ${doc.name}`, doc.kind === "evidence" ? "review" : "pass")),
    ];
    bus.request("context:get", undefined, { to: "portal" }).then((c) => c && this.isConnected && this.setContext(c), () => undefined);
    pages.add(this);
    this.render();
  }

  disconnectedCallback() {
    pages.delete(this);
    // The connection may live on in an open window: drop only this page's listeners.
    this.unsubscribe.forEach((off) => off());
    this.unsubscribe = [];
    releaseBus();
  }

  setContext(ctx) {
    this.ctx = ctx;
    this.render();
  }

  render() {
    const id = this.ctx?.contextId;
    const rows = id ? listOf(id) : [];
    this.shadowRoot.innerHTML = `<style>${STYLES}</style>` + (id
      ? `<p class="ctx">Context <code>${escapeHtml(id)}</code> · ${rows.length} checks</p>
         <ul>${rows.map((r) => `<li><span>${escapeHtml(r.check)}</span><span class="${r.result === "pass" ? "pass" : "review"}">${r.result === "pass" ? "pass" : "needs review"}</span></li>`).join("")}</ul>
         <div class="actions"><button id="run">Run periodic check</button><button id="review">Open review</button></div>`
      : `<p class="empty">Waiting for a context from the portal…</p>`);
    this.shadowRoot.querySelector("#run")?.addEventListener("click", () =>
      publishCheck(id, "Periodic review", "pass"));
    this.shadowRoot.querySelector("#review")?.addEventListener("click", () => openReview(id));
  }
}

const REVIEW_STYLES = `
  form { display: grid; gap: 14px; font: 15px/1.5 var(--font-sans, Inter, system-ui, sans-serif); color: var(--text, #171a20); }
  label { display: grid; gap: 6px; font-size: 13px; font-weight: 600; color: var(--text-secondary, #5a6578); }
  select, textarea { font: inherit; font-size: 15px; font-weight: 400; color: var(--text, #171a20); padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border, #e5e7eb); background: #fff; }
  textarea { min-height: 120px; resize: vertical; }
  select:focus-visible, textarea:focus-visible { outline: 2px solid #0495d4; outline-offset: 1px; }
  button { justify-self: end; font: inherit; font-size: 13px; font-weight: 600; padding: 7px 18px; border-radius: 9999px; cursor: pointer; border: 0; color: #fff; background: #c2410c; }
  button:focus-visible { outline: 2px solid #0495d4; outline-offset: 3px; }
`;

// A review window lives in the portal's <modal-dock>, not in this element's shadow root,
// so it stays open after the portal unloads this app's page.
function openReview(contextId) {
  const win = open({ title: `Review ${contextId}`, owner: "js-mfe" });
  holdBus(); // after open(): if there is no dock, open() throws and nothing is held
  win.onClose(releaseBus);
  let dirty = false;

  // Its own shadow root, so this app's styles stay its own, as on its page.
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = REVIEW_STYLES;
  const form = document.createElement("form");
  const field = (text, control) => {
    const label = document.createElement("label");
    label.append(text, control);
    return label;
  };
  const result = document.createElement("select");
  for (const [value, text] of [["pass", "Passed"], ["review", "Needs review"]]) result.append(new Option(text, value));
  const notes = document.createElement("textarea");
  notes.required = true;
  // A textarea has no `pattern`: reject notes that are only spaces.
  notes.addEventListener("input", () => notes.setCustomValidity(notes.value.trim() ? "" : "Write the notes first."));
  const save = document.createElement("button");
  save.textContent = "Save";
  form.append(field("Result", result), field("Notes", notes), save);
  form.addEventListener("input", () => (dirty = true));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    dirty = false;
    publishCheck(contextId, "Manual review", result.value, { notes: notes.value.trim() });
    requestClose(form);
  });
  root.append(style, form);
  win.element.append(host);

  win.onBeforeClose(() => !dirty || confirm("Discard your changes?"));
}

if (!customElements.get("js-mfe")) {
  customElements.define("js-mfe", JsMfe);
}
