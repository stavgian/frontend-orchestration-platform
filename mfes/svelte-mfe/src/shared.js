// What the page (<svelte-mfe>) and its windows (<svelte-mfe-call>) share.
import { connect } from '@stavgian/mfe-communication';
import { open } from '@stavgian/modal-dock';
import { writable } from 'svelte/store';

/* global __SVELTE_VERSION__ */

// Fictional history, keyed by the context id the shell announces.
const INITIAL = {
  'CASE-2026-1082': [{ when: '2026-11-02', text: 'Call with client: delivery dispute update' }],
  'CASE-2026-1083': [{ when: '2026-11-09', text: 'Email to client: brief timeline' }, { when: '2026-11-12', text: 'Client approved settlement range' }],
  'CASE-2026-1084': [{ when: '2026-11-05', text: 'Kick-off meeting with buyer' }],
  'CASE-2026-1085': [{ when: '2026-11-03', text: 'Client sent screenshots of the infringing listings' }],
  'CASE-2026-1086': [{ when: '2026-11-10', text: 'Call with client: authority deadline explained' }],
};

// History per context id, kept outside the page: a window can log a call while the page is away.
export const history = writable(structuredClone(INITIAL));
export const log = (contextId, text) =>
  history.update((all) => ({
    ...all,
    [contextId]: [...(all[contextId] ?? []), { when: new Date().toISOString().slice(0, 10), text }],
  }));

// One connection for this app, held by its page and by each open window: windows outlive
// the page, and publishing needs a live connection.
let bus = null;
let holders = 0;

export function holdBus() {
  if (holders++ === 0) {
    bus = connect({
      id: 'svelte-mfe',
      name: 'Client Relations',
      version: '1.0.0',
      meta: { framework: `Svelte ${__SVELTE_VERSION__}`, element: 'Svelte custom element' },
    });
    // Calls logged in a window land in the history, whether or not the page is open.
    bus.subscribe('client:contact:logged', ({ payload: p }) => log(p.contextId, `Call: ${p.summary}`));
  }
  return bus;
}

export function releaseBus() {
  if (--holders === 0) {
    bus.disconnect();
    bus = null;
  }
}

export const logCall = (contextId, summary) =>
  bus.publish('client:contact:logged', { contextId, summary, text: `Client call logged: ${summary}` });

/** The window lives in the portal's <modal-dock>, as its own element, so it outlives this app's page. */
export function openLogCall(contextId) {
  const win = open({ title: `Log client call ${contextId}`, owner: 'svelte-mfe' });
  holdBus(); // after open(): if there is no dock, open() throws and nothing is held
  const form = document.createElement('svelte-mfe-call');
  form.contextId = contextId;
  win.element.append(form);
  win.onBeforeClose(() => !form.dirty || confirm('Discard your changes?'));
  win.onClose(releaseBus);
}
