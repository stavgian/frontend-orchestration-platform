<svelte:options customElement={{ tag: 'svelte-mfe-call', props: { contextId: { type: 'String' } } }} />

<script>
  // The "Log client call" window: its own element, so it lives on in the portal's dock.
  import { logCall } from './shared.js';
  import { requestClose } from '@stavgian/modal-dock';

  let { contextId } = $props();
  let summary = $state('');
  const host = $host();

  const edit = (event) => {
    summary = event.target.value;
    // Reject a summary that is only spaces, with a message in words (a pattern would show a generic one).
    event.target.setCustomValidity(summary.trim() ? '' : 'Write what was discussed first.');
    host.dirty = true;
  };

  const save = (event) => {
    event.preventDefault();
    host.dirty = false;
    logCall(contextId, summary.trim());
    requestClose(event.target);
  };
</script>

<form onsubmit={save}>
  <label>
    Summary
    <input required value={summary} oninput={edit} />
  </label>
  <button>Save</button>
</form>

<style>
  form { display: grid; gap: 14px; font: 15px/1.5 var(--font-sans, Inter, system-ui, sans-serif); color: var(--text, #171a20); }
  label { display: grid; gap: 6px; font-size: 13px; font-weight: 600; color: var(--text-secondary, #5a6578); }
  input { font: inherit; font-size: 15px; font-weight: 400; color: var(--text, #171a20); padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border, #e5e7eb); background: #fff; }
  input:focus-visible { outline: 2px solid #0495d4; outline-offset: 1px; }
  button { justify-self: end; font: inherit; font-size: 13px; font-weight: 600; padding: 7px 18px; border-radius: 9999px; cursor: pointer; border: 0; color: #fff; background: #0e7490; }
  button:focus-visible { outline: 2px solid #0495d4; outline-offset: 3px; }
</style>
