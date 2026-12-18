// Risk: a Lit web component. It owns the risk score, recalculates it when other departments
// report activity, and answers anyone who asks (request/response) or listens (events).
import { LitElement, css, html, render } from 'lit';
// The only thing this app shares with the others: the published message library.
import { connect } from '@stavgian/mfe-communication';
import { open, requestClose } from '@stavgian/modal-dock';

// Fictional starting scores, keyed by the context id the shell announces.
const BASE = { 'CASE-2026-1082': 42, 'CASE-2026-1083': 61, 'CASE-2026-1084': 35, 'CASE-2026-1085': 48, 'CASE-2026-1086': 66 };
const levelOf = (score) => (score < 40 ? 'Low' : score < 60 ? 'Medium' : 'High');

// One connection for this app, held by its page and by each open window: windows outlive
// the page, and publishing needs a live connection.
let bus = null;
let holders = 0;
// Score and the reasons it moved, per context id, kept outside the page: a window can
// reassess while the page is away, and the next recalculation must start from that score.
const scores = {};
const reasons = {};
const scoreOf = (id) => scores[id] ?? BASE[id] ?? 50;
// Mounted pages, re-rendered when a score lands.
const pages = new Set();
function holdBus() {
  if (holders++ === 0) {
    bus = connect({
      id: 'lit-mfe',
      name: 'Risk',
      version: '1.0.0',
      meta: { framework: `Lit ${globalThis.litHtmlVersions?.at(-1) ?? ''}`.trim(), element: 'LitElement' },
    });
    // Every new score, from a recalculation or a reassessment window, lands here the same way.
    bus.subscribe('risk:assessment:updated', ({ payload: p }) => {
      scores[p.contextId] = p.score;
      if (p.reason) reasons[p.contextId] = [p.reason, ...(reasons[p.contextId] ?? [])].slice(0, 4);
      pages.forEach((page) => page.requestUpdate());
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

const publishScore = (contextId, score, reason) =>
  bus.publish('risk:assessment:updated', { contextId, score, level: levelOf(score), reason, text: `Risk score is now ${score} (${levelOf(score).toLowerCase()})` });

class LitMfe extends LitElement {
  static properties = { ctx: { state: true } };
  static styles = css`
    :host { display: block; font: 15px/1.5 var(--font-sans, Inter, system-ui, sans-serif); color: var(--text, #171a20); }
    .ctx { margin: 0 0 10px; font-size: 13px; color: var(--text-secondary, #5a6578); }
    .score { display: flex; align-items: baseline; gap: 10px; padding: 12px 14px; border-radius: 8px; background: var(--surface, #f7f8fa); }
    .score strong { font-size: 28px; }
    .bar { height: 8px; margin: 10px 0; border-radius: 9999px; background: var(--border, #e5e7eb); overflow: hidden; }
    .fill { height: 100%; background: #a16207; transition: width 300ms ease; }
    ul { margin: 0 0 12px; padding-left: 18px; font-size: 13px; color: var(--text-secondary, #5a6578); }
    button { font: inherit; font-size: 13px; font-weight: 600; padding: 6px 14px; border-radius: 9999px; cursor: pointer; border: 0; color: #fff; background: #a16207; }
    button:focus-visible { outline: 2px solid #0495d4; outline-offset: 3px; }
    .empty { margin: 0; padding: 18px 12px; text-align: center; color: var(--text-secondary, #5a6578); font-size: 14px; border-radius: 8px; border: 2px dashed var(--border, #e5e7eb); }
  `;

  constructor() {
    super();
    this.ctx = null;
    // Local state per context id: current score and why it moved.
    this.offs = [];
  }

  connectedCallback() {
    super.connectedCallback();
    const bus = holdBus();
    this.offs = [
      // Follow the portal's active context; ask once in case it was announced before this app loaded.
      bus.subscribe('context:changed', ({ payload }) => (this.ctx = payload)),
      // Other departments report activity; Risk recalculates and tells everyone.
      bus.subscribe('document:uploaded', ({ payload: p }) =>
        this.adjust(p.contextId, p.kind === 'evidence' ? 4 : 1, `Document added: ${p.name}`)),
      bus.subscribe('billing:updated', ({ payload: p }) =>
        this.adjust(p.contextId, 1, `Time billed: ${p.hours} h`)),
      // Anyone may ask for the current score (Legal does).
      bus.respond('risk:get-score', ({ contextId }) => ({ score: scoreOf(contextId), level: levelOf(scoreOf(contextId)) })),
    ];
    pages.add(this);
    bus.request('context:get', undefined, { to: 'portal' }).then((c) => this.isConnected && c && (this.ctx = c), () => {});
  }

  disconnectedCallback() {
    // The connection may live on in an open window: drop only this page's listeners.
    pages.delete(this);
    this.offs.forEach((off) => off());
    this.offs = [];
    releaseBus();
    super.disconnectedCallback();
  }

  adjust(contextId, delta, reason) {
    publishScore(contextId, Math.min(100, scoreOf(contextId) + delta), reason);
  }

  render() {
    if (!this.ctx) return html`<p class="empty">Waiting for a context from the portal…</p>`;
    const id = this.ctx.contextId;
    const score = scoreOf(id);
    return html`
      <p class="ctx">Context <code>${id}</code></p>
      <div class="score"><strong>${score}</strong><span>${levelOf(score)} risk</span></div>
      <div class="bar"><div class="fill" style="width:${score}%"></div></div>
      <ul>${(reasons[id] ?? ['Baseline assessment']).map((r) => html`<li>${r}</li>`)}</ul>
      <button @click=${() => openReassess(id)}>Reassess</button>
    `;
  }
}

class LitMfeReassess extends LitElement {
  static properties = { contextId: {} };
  static styles = css`
    form { display: grid; gap: 14px; font: 15px/1.5 var(--font-sans, Inter, system-ui, sans-serif); color: var(--text, #171a20); }
    label { display: grid; gap: 6px; font-size: 13px; font-weight: 600; color: var(--text-secondary, #5a6578); }
    input { font: inherit; font-size: 15px; font-weight: 400; color: var(--text, #171a20); padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border, #e5e7eb); background: #fff; }
    input:focus-visible { outline: 2px solid #0495d4; outline-offset: 1px; }
    button { justify-self: end; font: inherit; font-size: 13px; font-weight: 600; padding: 7px 18px; border-radius: 9999px; cursor: pointer; border: 0; color: #fff; background: #a16207; }
    button:focus-visible { outline: 2px solid #0495d4; outline-offset: 3px; }
  `;

  constructor() {
    super();
    this.dirty = false;
  }

  save(event) {
    event.preventDefault();
    const form = event.target;
    this.dirty = false;
    publishScore(this.contextId, Number(form.elements.score.value), form.elements.reason.value.trim());
    requestClose(form);
  }

  render() {
    return html`
      <form @submit=${this.save} @input=${() => (this.dirty = true)}>
        <label>Score <input name="score" type="number" min="0" max="100" step="1" required /></label>
        <label>Reason <input name="reason" required pattern=".*\\S.*" /></label>
        <button>Save</button>
      </form>
    `;
  }
}

/** The window lives in the portal's <modal-dock>, as its own element, so it outlives this app's page. */
function openReassess(contextId) {
  const win = open({ title: `Reassess ${contextId}`, owner: 'lit-mfe' });
  holdBus(); // after open(): if there is no dock, open() throws and nothing is held
  render(html`<lit-mfe-reassess .contextId=${contextId}></lit-mfe-reassess>`, win.element);
  const form = win.element.querySelector('lit-mfe-reassess');
  win.onBeforeClose(() => !form.dirty || confirm('Discard your changes?'));
  win.onClose(releaseBus);
}

if (!customElements.get('lit-mfe-reassess')) customElements.define('lit-mfe-reassess', LitMfeReassess);

if (!customElements.get('lit-mfe')) customElements.define('lit-mfe', LitMfe);
