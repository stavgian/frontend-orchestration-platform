// What the page (<svelte-mfe>) and its windows (<svelte-mfe-call>) share.
import { connect } from '@stavgian/mfe-communication';
import { open } from '@stavgian/modal-dock';

/* global __SVELTE_VERSION__ */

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
  holdBus();
  const win = open({ title: `Log client call ${contextId}`, owner: 'svelte-mfe' });
  const form = document.createElement('svelte-mfe-call');
  form.contextId = contextId;
  win.element.append(form);
  win.onBeforeClose(() => !form.dirty || confirm('Discard your changes?'));
  win.onClose(releaseBus);
}
