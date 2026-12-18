import {
  ApplicationRef,
  Component,
  OnDestroy,
  OnInit,
  VERSION,
  ViewEncapsulation,
  computed,
  createComponent,
  input,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { createCustomElement } from '@angular/elements';
// The only thing this app shares with the others: the published message library.
import { Connection, connect } from '@stavgian/mfe-communication';
import { open, requestClose } from '@stavgian/modal-dock';

type Context = { contextType: string; contextId: string; routeId: string; correlationId?: string };
type Risk = { score: number; level: string };
type Check = { check: string; result: 'pass' | 'review' };

// The messages this app understands. Other apps declare their own; nothing is shared but the names.
declare module '@stavgian/mfe-communication' {
  interface MessageMap {
    'context:changed': Context;
    'compliance:check:completed': { contextId: string; check: string; result: 'pass' | 'review' };
    'risk:assessment:updated': { contextId: string } & Risk;
    'legal:advice:saved': { contextId: string; advice: string; text: string };
    'client:contact:logged': { contextId: string; summary: string; text: string };
  }
  interface RequestMap {
    'context:get': { request: void; response: Context | null };
    'risk:get-score': { request: { contextId: string }; response: Risk };
  }
}

// Fictional overview data, keyed by the context id the shell announces.
const OVERVIEW: Record<string, { stage: string; next: string; due: string; tasks: number }> = {
  'CASE-2026-1082': { stage: 'Pleadings exchanged', next: 'Mediation session', due: '2026-12-04', tasks: 3 },
  'CASE-2026-1083': { stage: 'Response brief drafted', next: 'Partner review', due: '2026-11-27', tasks: 5 },
  'CASE-2026-1084': { stage: 'Due diligence', next: 'IP review sign-off', due: '2027-01-15', tasks: 8 },
  'CASE-2026-1085': { stage: 'Claim filed', next: 'Preliminary injunction hearing', due: '2026-12-15', tasks: 4 },
  'CASE-2026-1086': { stage: 'Information request received', next: 'Response to authority', due: '2026-12-01', tasks: 6 },
};

// One connection for this app, held by its page and by each open window: windows outlive
// the page, and publishing needs a live connection.
let bus: Connection | undefined;
let holders = 0;
// Saved advice per context id, kept outside the page: a window can save while the page is away.
const advices = signal<Record<string, string>>({});
function holdBus(): Connection {
  if (holders++ === 0) {
    bus = connect({
      id: 'angular-mfe',
      name: 'Legal',
      version: '1.0.0',
      // Read at runtime, so the shell shows the version this bundle really ships.
      meta: { framework: `Angular ${VERSION.full}`, element: 'Angular Elements' },
    });
    // Advice from a window lands here, whether or not the page is open.
    bus.subscribe('legal:advice:saved', ({ payload: p }) => advices.update((m) => ({ ...m, [p.contextId]: p.advice })));
  }
  return bus as Connection;
}
function releaseBus(): void {
  if (--holders === 0) {
    bus?.disconnect();
    bus = undefined;
  }
}

/** The Angular application this element runs in; windows are created in it too. */
let appRef: ApplicationRef | undefined;

@Component({
  selector: 'angular-mfe-view',
  // Own shadow root, like the other apps: the portal's CSS can't reach in and this app's CSS can't leak out.
  encapsulation: ViewEncapsulation.ShadowDom,
  template: `
    @if (ctx(); as c) {
      @if (overview(); as o) {
        <p class="ctx">Context <code>{{ c.contextId }}</code></p>
        <dl>
          <div><dt>Stage</dt><dd>{{ o.stage }}</dd></div>
          <div><dt>Next step</dt><dd>{{ o.next }}</dd></div>
          <div><dt>Due</dt><dd>{{ o.due }}</dd></div>
          <div><dt>Open tasks</dt><dd>{{ o.tasks }}</dd></div>
        </dl>
        <ul class="signals">
          <li>
            <span>Compliance</span>
            @if (compliance(); as k) {
              <strong [class.warn]="k.result === 'review'">{{ k.check }}: {{ k.result }}</strong>
            } @else { <em>no check yet</em> }
          </li>
          <li>
            <span>Risk</span>
            @if (risk(); as r) { <strong>{{ r.level }} ({{ r.score }})</strong> } @else { <em>unknown</em> }
            <button type="button" (click)="askRisk()">Ask Risk</button>
          </li>
          @if (advice(); as a) {
            <li><span>Advice</span><strong>{{ a }}</strong></li>
          }
          @if (contact(); as k) {
            <li><span>Client</span><strong>{{ k }}</strong></li>
          }
        </ul>
        <button type="button" class="draft" (click)="draftAdvice()">Draft advice</button>
      } @else {
        <p class="empty">No overview for {{ c.contextId }}.</p>
      }
    } @else {
      <p class="empty">Waiting for a context from the portal…</p>
    }
  `,
  styles: [
    `:host { display:block; font: 15px/1.5 var(--font-sans, Inter, system-ui, sans-serif); color:var(--text, #171a20); }
     .ctx { margin:0 0 10px; color:var(--text-secondary, #5a6578); font-size:13px; }
     code { font-family: var(--font-mono, monospace); }
     dl { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin:0 0 12px; }
     dl div { padding:8px 12px; border-radius:8px; background:var(--surface, #f7f8fa); }
     dt { font-size:11px; font-weight:600; letter-spacing:.08em; text-transform:uppercase; color:var(--text-secondary, #5a6578); }
     dd { margin:2px 0 0; font-weight:600; }
     .signals { list-style:none; margin:0; padding:0; display:grid; gap:6px; }
     .signals li { display:flex; align-items:center; gap:8px; font-size:14px; }
     .signals span { width:84px; color:var(--text-secondary, #5a6578); }
     .signals em { color:var(--text-secondary, #5a6578); }
     .warn { color:#a16207; }
     button { margin-left:auto; font:inherit; font-size:12px; font-weight:600; padding:4px 12px; border-radius:9999px; cursor:pointer; border:0; color:#fff; background:#c2255c; }
     button:focus-visible { outline:2px solid #0495d4; outline-offset:3px; }
     .draft { margin:12px 0 0; padding:6px 14px; font-size:13px; }
     .empty { margin:0; padding:18px 12px; text-align:center; color:var(--text-secondary, #5a6578); font-size:14px; border-radius:8px; border:2px dashed var(--border, #e5e7eb); }
    `,
  ],
})
class AngularMfeComponent implements OnInit, OnDestroy {
  private offs: Array<() => void> = [];
  private alive = true;
  readonly ctx = signal<Context | null>(null);
  // Local state, kept per context id so switching back shows what this app already learned.
  private readonly checks = signal<Record<string, Check>>({});
  private readonly risks = signal<Record<string, Risk>>({});
  readonly overview = computed(() => OVERVIEW[this.ctx()?.contextId ?? '']);
  readonly compliance = computed(() => this.checks()[this.ctx()?.contextId ?? '']);
  readonly risk = computed(() => this.risks()[this.ctx()?.contextId ?? '']);
  readonly advice = computed(() => advices()[this.ctx()?.contextId ?? '']);
  private readonly contacts = signal<Record<string, string>>({});
  readonly contact = computed(() => this.contacts()[this.ctx()?.contextId ?? '']);

  ngOnInit(): void {
    const bus = holdBus();
    this.offs = [
      // Follow the portal's active context; ask once in case it was announced before this app loaded.
      bus.subscribe('context:changed', ({ payload }) => this.setContext(payload)),
      // Risk may come online after this app: ask again when it appears.
      bus.onPeersChange((peers) => {
        if (peers.some((p) => p.id === 'lit-mfe') && !this.risk()) this.askRisk();
      }),
      // React to other departments' events, without knowing who sent them.
      bus.subscribe('compliance:check:completed', ({ payload: p }) =>
        this.checks.update((m) => ({ ...m, [p.contextId]: { check: p.check, result: p.result } }))
      ),
      bus.subscribe('risk:assessment:updated', ({ payload: p }) =>
        this.risks.update((m) => ({ ...m, [p.contextId]: { score: p.score, level: p.level } }))
      ),
      // Client Relations logs a call: Legal shows the latest one.
      bus.subscribe('client:contact:logged', ({ payload: p }) => this.contacts.update((m) => ({ ...m, [p.contextId]: p.summary }))),
    ];
    bus.request('context:get', undefined, { to: 'portal' }).then((c) => this.alive && c && this.setContext(c), () => undefined);
  }

  ngOnDestroy(): void {
    // The connection may live on in an open window: drop only this page's listeners.
    this.alive = false;
    this.offs.forEach((off) => off());
    this.offs = [];
    releaseBus();
  }

  draftAdvice(): void {
    const id = this.ctx()?.contextId;
    if (id) openAdvice(id);
  }

  private setContext(c: Context): void {
    this.ctx.set(c);
    if (!this.risks()[c.contextId]) this.askRisk();
  }

  /** Request/response: Risk owns the score, Legal asks for it. */
  askRisk(): void {
    const id = this.ctx()?.contextId;
    if (!id) return;
    bus
      ?.request('risk:get-score', { contextId: id }, { to: 'lit-mfe', timeout: 2000 })
      .then((r) => this.risks.update((m) => ({ ...m, [id]: r })))
      .catch(() => undefined); // Risk may not be online yet; its next update arrives as an event.
  }
}

@Component({
  selector: 'angular-mfe-advice',
  encapsulation: ViewEncapsulation.ShadowDom,
  template: `
    <form (submit)="save($event)" (input)="dirty = true">
      <label>
        Advice
        <textarea #advice name="advice" required (input)="check(advice)"></textarea>
      </label>
      <button>Save</button>
    </form>
  `,
  styles: [
    `form { display:grid; gap:14px; font: 15px/1.5 var(--font-sans, Inter, system-ui, sans-serif); color:var(--text, #171a20); }
     label { display:grid; gap:6px; font-size:13px; font-weight:600; color:var(--text-secondary, #5a6578); }
     textarea { font:inherit; font-size:15px; font-weight:400; color:var(--text, #171a20); min-height:140px; resize:vertical; padding:8px 10px; border-radius:8px; border:1px solid var(--border, #e5e7eb); background:#fff; }
     textarea:focus-visible { outline:2px solid #0495d4; outline-offset:1px; }
     button { justify-self:end; font:inherit; font-size:13px; font-weight:600; padding:7px 18px; border-radius:9999px; cursor:pointer; border:0; color:#fff; background:#c2255c; }
     button:focus-visible { outline:2px solid #0495d4; outline-offset:3px; }
    `,
  ],
})
class AdviceWindowComponent {
  readonly contextId = input.required<string>();
  dirty = false;

  /** A textarea has no `pattern`: reject advice that is only spaces. */
  check(field: HTMLTextAreaElement): void {
    field.setCustomValidity(field.value.trim() ? '' : 'Write the advice first.');
  }

  save(event: SubmitEvent): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const advice = (form.elements.namedItem('advice') as HTMLTextAreaElement).value.trim();
    this.dirty = false;
    bus?.publish('legal:advice:saved', { contextId: this.contextId(), advice, text: 'Advice saved for the client' });
    requestClose(form);
  }
}

/** The window lives in the portal's <modal-dock>, as its own component in this app, so it outlives the page. */
function openAdvice(contextId: string): void {
  if (!appRef) return;
  const app = appRef;
  const win = open({ title: `Draft advice ${contextId}`, owner: 'angular-mfe' });
  holdBus(); // after open(): if there is no dock, open() throws and nothing is held
  const host = document.createElement('div');
  win.element.append(host);
  const ref = createComponent(AdviceWindowComponent, { environmentInjector: app.injector, hostElement: host });
  ref.setInput('contextId', contextId);
  app.attachView(ref.hostView);
  ref.changeDetectorRef.detectChanges();
  win.onBeforeClose(() => !ref.instance.dirty || confirm('Discard your changes?'));
  win.onClose(() => {
    try {
      ref.destroy();
    } finally {
      releaseBus(); // even if unmounting throws
    }
  });
}

async function defineAngularElement() {
  if (customElements.get('angular-mfe')) return;
  const app = (appRef = await createApplication({ providers: [provideZonelessChangeDetection()] }));
  const element = createCustomElement(AngularMfeComponent, {
    injector: app.injector,
  });
  customElements.define('angular-mfe', element);
}

// Runs once: the script bootstraps itself and the portal calls it again. Without the shared promise,
// two calls in flight would both pass the customElements check and the second define() would throw.
let defined: Promise<void> | undefined;
function bootstrap(): Promise<void> {
  return (defined ??= defineAngularElement().catch((err) => {
    defined = undefined; // let the portal's "Try again" start over
    throw err;
  }));
}

// Expose Module Federation-like container expected by the portal loader
const moduleMap: Record<string, any> = {
  './bootstrap': { default: bootstrap },
};

const container = {
  __initialized: false,
  async init(_shareScope?: unknown) {
    if (this.__initialized) return;
    this.__initialized = true;
  },
  async get(request: string) {
    if (!moduleMap[request]) {
      throw new Error(`Module ${request} not found in angular-mfe remote`);
    }
    return () => moduleMap[request];
  },
};

// Attach to window under the conventional remote name
if (!(globalThis as any).angularMfe) {
  (globalThis as any).angularMfe = container;
}

// Auto-bootstrap when loaded directly (useful for local testing outside portal)
void bootstrap();
