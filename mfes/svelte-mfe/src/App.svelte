<svelte:options customElement="svelte-mfe" />

<script>
  // Client Relations: communication history for the active context.
  // The only thing this app shares with the others: the published message library.
  import { onDestroy } from 'svelte';
  import { holdBus, releaseBus, openLogCall, history, log } from './shared.js';

  let ctx = $state(null);
  const rows = $derived(ctx ? ($history[ctx.contextId] ?? []) : []);

  const bus = holdBus();
  let alive = true;
  const offs = [
    // Follow the portal's active context; ask once in case it was announced before this app loaded.
    bus.subscribe('context:changed', ({ payload }) => (ctx = payload)),
    // Other departments' events become entries in the client's history.
    bus.subscribe('document:uploaded', ({ payload: p }) => log(p.contextId, `Client to be informed: "${p.name}" was added`)),
    bus.subscribe('billing:updated', ({ payload: p }) => log(p.contextId, `Invoice draft updated: ${p.totalHours} h, €${p.amount}`)),
    bus.subscribe('legal:advice:saved', ({ payload: p }) => log(p.contextId, 'Legal advice ready to share')),
  ];
  bus.request('context:get', undefined, { to: 'portal' }).then((c) => alive && c && (ctx = c), () => {});
  // The connection may live on in an open window: drop only this page's listeners.
  onDestroy(() => {
    alive = false;
    offs.forEach((off) => off());
    releaseBus();
  });
</script>

{#if ctx}
  <p class="ctx">Context <code>{ctx.contextId}</code> · {rows.length} entries</p>
  <ul>
    {#each rows.toReversed() as r}
      <li><span class="when">{r.when}</span> {r.text}</li>
    {/each}
  </ul>
  <div class="actions">
    <button onclick={() => log(ctx.contextId, 'Note added by account manager')}>Add note</button>
    <button onclick={() => openLogCall(ctx.contextId)}>Log client call</button>
  </div>
{:else}
  <p class="empty">Waiting for a context from the portal…</p>
{/if}

<style>
  :host { display: block; font: 15px/1.5 var(--font-sans, Inter, system-ui, sans-serif); color: var(--text, #171a20); }
  .ctx { margin: 0 0 10px; font-size: 13px; color: var(--text-secondary, #5a6578); }
  ul { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 6px; }
  li { padding: 8px 12px; border-radius: 8px; background: var(--surface, #f7f8fa); font-size: 14px; }
  .when { margin-right: 8px; font-size: 12px; font-weight: 600; color: #0e7490; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; }
  button { font: inherit; font-size: 13px; font-weight: 600; padding: 6px 14px; border-radius: 9999px; cursor: pointer; border: 0; color: #fff; background: #0e7490; }
  button:focus-visible { outline: 2px solid #0495d4; outline-offset: 3px; }
  .empty { margin: 0; padding: 18px 12px; text-align: center; color: var(--text-secondary, #5a6578); font-size: 14px; border-radius: 8px; border: 2px dashed var(--border, #e5e7eb); }
</style>
