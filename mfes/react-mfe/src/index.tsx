import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot, Root } from 'react-dom/client';

// The only thing this app shares with the others: the published message library.
import { Connection, connect } from '@stavgian/mfe-communication';
import { open, requestClose } from '@stavgian/modal-dock';

type Context = { contextType: string; contextId: string; routeId: string; correlationId?: string };
type Doc = { name: string; kind: 'contract' | 'evidence' | 'correspondence' };

// The messages this app understands. Other apps declare their own; nothing is shared but the names.
declare module '@stavgian/mfe-communication' {
  interface MessageMap {
    'context:changed': Context;
    'document:uploaded': { contextId: string; text?: string } & Doc;
  }
  interface RequestMap {
    'context:get': { request: void; response: Context | null };
  }
}

// Fictional documents, keyed by the context id the shell announces.
const INITIAL: Record<string, Doc[]> = {
  'CASE-2026-1082': [
    { name: 'Supply agreement 2024.pdf', kind: 'contract' },
    { name: 'Delivery log Q3.xlsx', kind: 'evidence' },
  ],
  'CASE-2026-1083': [
    { name: 'Employment contract.pdf', kind: 'contract' },
    { name: 'Termination letter.pdf', kind: 'correspondence' },
  ],
  'CASE-2026-1084': [{ name: 'Share purchase draft v3.docx', kind: 'contract' }],
  'CASE-2026-1085': [{ name: 'Trademark registration.pdf', kind: 'evidence' }, { name: 'Cease-and-desist letter.pdf', kind: 'correspondence' }],
  'CASE-2026-1086': [{ name: 'Authority information request.pdf', kind: 'correspondence' }],
};
// What the "Upload" button adds, in turn.
const SAMPLE_UPLOADS: Doc[] = [
  { name: 'Witness statement.pdf', kind: 'evidence' },
  { name: 'Email thread export.eml', kind: 'correspondence' },
  { name: 'Amendment no. 2.pdf', kind: 'contract' },
];

// One connection for this app, held by its page and by each open window: windows outlive
// the page, and publishing needs a live connection.
let bus: Connection | null = null;
let holders = 0;
// Documents added during this session, per context id, kept outside the page: a window can
// save while the page is away. Replaced (never mutated) so React sees each change.
let added: Record<string, Doc[]> = {};
const watchers = new Set<() => void>();
const watchAdded = (onChange: () => void) => {
  watchers.add(onChange);
  return () => void watchers.delete(onChange);
};
function holdBus(): Connection {
  if (holders++ === 0) {
    bus = connect({
      id: 'react-mfe',
      name: 'Documents',
      version: '1.0.0',
      meta: { framework: `React ${React.version}`, element: 'React root in a custom element' },
    });
    // Every new document, from a page or a window, lands in the list the same way.
    bus.subscribe('document:uploaded', ({ payload: { contextId, name, kind } }) => {
      added = { ...added, [contextId]: [...(added[contextId] ?? []), { name, kind }] };
      watchers.forEach((notify) => notify());
    });
  }
  return bus as Connection;
}
function releaseBus(): void {
  if (--holders === 0) {
    bus?.disconnect();
    bus = null;
  }
}

const publishDocument = (contextId: string, doc: Doc) =>
  bus?.publish('document:uploaded', { contextId, ...doc, text: `Added "${doc.name}"` });

const App: React.FC = () => {
  const [ctx, setCtx] = useState<Context | null>(null);
  const addedNow = useSyncExternalStore(watchAdded, () => added);

  useEffect(() => {
    const connection = holdBus();
    let mounted = true;
    const offs = [
      // Follow the portal's active context; ask once in case it was announced before this app loaded.
      connection.subscribe('context:changed', ({ payload }) => setCtx(payload)),
    ];
    connection.request('context:get', undefined, { to: 'portal' }).then((c) => mounted && c && setCtx(c), () => undefined);
    // The connection may live on in an open window: drop only this page's listeners.
    return () => {
      mounted = false;
      offs.forEach((off) => off());
      releaseBus();
    };
  }, []);

  if (!ctx) return <p style={styles.empty}>Waiting for a context from the portal…</p>;

  const mine = addedNow[ctx.contextId] ?? [];
  const docs = [...(INITIAL[ctx.contextId] ?? []), ...mine];

  // An event: whoever cares (this page, compliance, risk, client relations) reacts.
  const upload = () => publishDocument(ctx.contextId, SAMPLE_UPLOADS[mine.length % SAMPLE_UPLOADS.length]);

  return (
    <div style={styles.root}>
      <p style={styles.ctx}>Context <code>{ctx.contextId}</code> · {docs.length} documents</p>
      <ul style={styles.list}>
        {docs.map((d, i) => (
          <li key={`${d.name}-${i}`} style={styles.line}>
            <span style={{ flex: 1 }}>{d.name}</span>
            <span style={styles.kind}>{d.kind}</span>
          </li>
        ))}
      </ul>
      <div style={styles.actions}>
        <button style={styles.primary} onClick={upload}>Upload document</button>
        <button style={styles.primary} onClick={() => openNewDocument(ctx.contextId)}>New document</button>
      </div>
    </div>
  );
};

const styles: Record<string, React.CSSProperties> = {
  root: { font: '15px/1.5 var(--font-sans, Inter, system-ui, sans-serif)', color: 'var(--text, #171a20)' },
  ctx: { margin: '0 0 10px', fontSize: 13, color: 'var(--text-secondary, #5a6578)' },
  empty: { margin: 0, padding: '18px 12px', textAlign: 'center', color: 'var(--text-secondary, #5a6578)', fontSize: 14, borderRadius: 8, border: '2px dashed var(--border, #e5e7eb)' },
  list: { listStyle: 'none', margin: '0 0 12px', padding: 0, display: 'grid', gap: 6 },
  line: { display: 'flex', gap: 10, padding: '8px 12px', borderRadius: 8, background: 'var(--surface, #f7f8fa)', fontSize: 14 },
  kind: { color: '#6741d9', fontSize: 12, fontWeight: 600 },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  form: { display: 'grid', gap: 14, font: '15px/1.5 var(--font-sans, Inter, system-ui, sans-serif)', color: 'var(--text, #171a20)' },
  label: { display: 'grid', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--text-secondary, #5a6578)' },
  input: { font: 'inherit', fontSize: 15, fontWeight: 400, color: 'var(--text, #171a20)', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border, #e5e7eb)', background: '#fff' },
  save: { justifySelf: 'end', font: 'inherit', fontSize: 13, fontWeight: 600, padding: '7px 18px', borderRadius: 9999, cursor: 'pointer', color: '#fff', background: '#6741d9', border: 0 },
  primary: { font: 'inherit', fontSize: 13, fontWeight: 600, padding: '6px 14px', borderRadius: 9999, cursor: 'pointer', color: '#fff', background: '#6741d9', border: 0 },
};

const NewDocumentForm: React.FC<{ contextId: string; onDirty: (dirty: boolean) => void }> = ({ contextId, onDirty }) => {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Doc['kind']>('contract');
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    onDirty(true);
  };
  return (
    <form
      style={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        onDirty(false);
        publishDocument(contextId, { name: name.trim(), kind });
        requestClose(event.currentTarget);
      }}
    >
      <label style={styles.label}>
        Name
        <input style={styles.input} required pattern=".*\S.*" value={name} onChange={(e) => change(setName)(e.target.value)} />
      </label>
      <label style={styles.label}>
        Type
        <select style={styles.input} value={kind} onChange={(e) => change(setKind)(e.target.value as Doc['kind'])}>
          <option value="contract">contract</option>
          <option value="evidence">evidence</option>
          <option value="correspondence">correspondence</option>
        </select>
      </label>
      <button style={styles.save}>Save</button>
    </form>
  );
};

/** The window lives in the portal's <modal-dock>, as its own React root, so it outlives this app's page. */
function openNewDocument(contextId: string): void {
  const win = open({ title: `New document ${contextId}`, owner: 'react-mfe' });
  holdBus(); // after open(): if there is no dock, open() throws and nothing is held
  const host = document.createElement('div');
  const mountPoint = document.createElement('div');
  host.attachShadow({ mode: 'open' }).appendChild(mountPoint);
  win.element.append(host);
  let dirty = false;
  const root = createRoot(mountPoint);
  root.render(<NewDocumentForm contextId={contextId} onDirty={(d) => (dirty = d)} />);
  win.onBeforeClose(() => !dirty || confirm('Discard your changes?'));
  win.onClose(() => {
    try {
      root.unmount();
    } finally {
      releaseBus(); // even if unmounting throws
    }
  });
}

class ReactMfeElement extends HTMLElement {
  root?: Root;
  container?: HTMLElement;

  connectedCallback() {
    if (!this.container) {
      this.container = document.createElement('div');
      this.attachShadow({ mode: 'open' }).appendChild(this.container);
    }
    this.root = createRoot(this.container);
    this.root.render(<App />);
  }

  disconnectedCallback() {
    this.root?.unmount();
  }
}

if (!customElements.get('react-mfe')) {
  customElements.define('react-mfe', ReactMfeElement);
}
