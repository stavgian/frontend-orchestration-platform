import { WindowManager, type BeforeCloseHandler, type OpenOptions, type WindowInfo, type WindowState } from './window-manager.js';

/** Dispatch this (bubbling, composed) from inside a window's content to close that window. */
export const CLOSE_REQUEST_EVENT = 'modal-dock:close-request';

/** A window opened in the dock. Its getters always read the current state. */
export interface DockWindow {
  readonly id: string;
  readonly title: string;
  readonly owner?: string;
  readonly state: WindowState;
  readonly maximized: boolean;
  /** An empty container: render your content into it, with any framework. */
  readonly element: HTMLElement;
  setTitle(title: string): void;
  minimize(): void;
  restore(): void;
  setMaximized(on: boolean): void;
  /** Resolves `false` if a before-close handler kept the window open. */
  close(): Promise<boolean>;
  /** Return `false` (or resolve to it) to keep the window open, e.g. for unsaved changes. */
  onBeforeClose(fn: BeforeCloseHandler): () => void;
  /** Runs before the window's element is removed: unmount your content here. */
  onClose(fn: () => void): () => void;
}

const STYLES = `
  :host {
    --_bar: 0px;
    --_bg: var(--modal-dock-bg, Canvas);
    --_fg: var(--modal-dock-fg, CanvasText);
    --_border: var(--modal-dock-border, color-mix(in srgb, CanvasText 18%, transparent));
    --_accent: var(--modal-dock-accent, #0495d4);
    color-scheme: light dark;
    font: var(--modal-dock-font, 14px/1.4 system-ui, sans-serif);
  }
  :host([bar-visible]) { --_bar: var(--modal-dock-bar-height, 44px); }
  .frame, .bar { position: fixed; z-index: var(--modal-dock-z-index, 1000); background: var(--_bg); color: var(--_fg); }
  .frame {
    inset: 24px 24px calc(var(--_bar) + 24px);
    margin: auto;
    width: min(var(--modal-dock-width, 720px), calc(100% - 48px));
    height: fit-content;
    max-height: calc(100dvh - 48px - var(--_bar));
    display: flex;
    flex-direction: column;
    border: 1px solid var(--_border);
    border-radius: var(--modal-dock-radius, 12px);
    box-shadow: 0 18px 48px rgb(0 0 0 / 0.22);
    overflow: hidden;
  }
  .frame.maximized { inset: 0 0 var(--_bar); width: auto; height: auto; max-height: none; border-radius: 0; }
  .frame[hidden], .bar[hidden] { display: none; }
  .frame:focus { outline: none; }
  header { display: flex; align-items: center; gap: 4px; padding: 6px 6px 6px 16px; border-bottom: 1px solid var(--_border); }
  h2 { flex: 1; margin: 0; font-size: 1em; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button { font: inherit; color: inherit; background: none; border: 0; border-radius: 6px; padding: 4px 10px; cursor: pointer; }
  button:hover { background: color-mix(in srgb, CanvasText 10%, transparent); }
  button:focus-visible { outline: 2px solid var(--_accent); outline-offset: 1px; }
  ::slotted(*) { display: block; flex: 1 1 auto; min-height: 0; overflow: auto; padding: 16px; }
  .bar {
    left: 0; right: 0; bottom: 0; height: var(--_bar); box-sizing: border-box;
    display: flex; align-items: center; gap: 6px; padding: 0 8px;
    overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; border-top: 1px solid var(--_border);
  }
  .item { flex: 0 0 auto; display: flex; max-width: 220px; border: 1px solid var(--_border); border-radius: 8px; }
  .restore { flex: 1; min-width: 0; text-align: start; }
  .restore span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const button = (label: string, text: string, onClick: () => void) => {
  const el = document.createElement('button');
  el.type = 'button';
  el.part.add('button');
  el.setAttribute('aria-label', label);
  el.textContent = text;
  el.addEventListener('click', onClick);
  return el;
};

/**
 * `<modal-dock>`: draws the expanded window and the bar of minimized ones. Put one on
 * the page and register it with `defineModalDock()`. Window content stays in the light
 * DOM (one child per window) so the page's own styles reach it.
 */
export class ModalDockElement extends HTMLElement {
  private readonly manager = new WindowManager(() => this.update());
  private readonly containers = new Map<string, HTMLElement>();
  private readonly handles = new Map<string, DockWindow>();
  private readonly returnFocus = new Map<string, Element | null>();
  private readonly scrollTops = new Map<string, number>();
  private readonly root: ShadowRoot;
  private readonly frame: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly maximizeButton: HTMLButtonElement;
  private readonly bar: HTMLElement;
  private expandedId?: string;
  private opening = false;

  constructor() {
    super();
    const root = (this.root = this.attachShadow({ mode: 'open' }));
    const style = document.createElement('style');
    style.textContent = STYLES;

    this.frame = document.createElement('section');
    this.frame.className = 'frame';
    this.frame.part.add('frame');
    this.frame.hidden = true;
    this.frame.tabIndex = -1;
    this.frame.setAttribute('role', 'dialog');
    this.frame.setAttribute('aria-modal', 'false');
    this.frame.setAttribute('aria-labelledby', 'title');

    const header = document.createElement('header');
    header.part.add('header');
    this.heading = document.createElement('h2');
    this.heading.id = 'title';
    this.heading.part.add('title');
    const current = () => this.expandedId ?? '';
    this.maximizeButton = button('Maximize', '□', () => {
      const win = this.manager.get(current());
      if (win) this.manager.setMaximized(win.id, !win.maximized);
    });
    header.append(
      this.heading,
      button('Minimize', '−', () => this.manager.minimize(current())),
      this.maximizeButton,
      button('Close', '✕', () => void this.manager.close(current()))
    );
    const slot = document.createElement('slot');
    slot.name = 'active';
    this.frame.append(header, slot);
    // Esc anywhere in the window, content included (its events reach us through the slot).
    this.frame.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented && this.expandedId) {
        event.preventDefault();
        this.manager.minimize(this.expandedId);
      }
    });

    this.bar = document.createElement('nav');
    this.bar.className = 'bar';
    this.bar.part.add('bar');
    this.bar.hidden = true;
    this.bar.setAttribute('aria-label', 'Minimized windows');

    root.append(style, this.frame, this.bar);
  }

  /** Every open window, in the order they were opened. */
  get windows(): readonly DockWindow[] {
    return Object.freeze(this.manager.windows.map((w) => this.handles.get(w.id)!));
  }

  /** Opens a window, expanded, and returns it. Any expanded window is minimized. */
  open(options: OpenOptions): DockWindow {
    if (typeof options?.title !== 'string') throw new TypeError('modal-dock: open() needs a title string');
    const focused = deepActiveElement();
    this.opening = true;
    let info: WindowInfo;
    try {
      info = this.manager.add({ title: options.title, owner: options.owner === undefined ? undefined : String(options.owner) });
    } finally {
      this.opening = false;
    }
    const { id } = info;
    const container = document.createElement('div');
    container.dataset['modalDockWindow'] = id;
    container.addEventListener(CLOSE_REQUEST_EVENT, (event) => {
      event.stopPropagation();
      void this.manager.close(id);
    });
    this.containers.set(id, container);
    this.returnFocus.set(id, focused);
    this.append(container);

    let last = info;
    const read = () => (last = this.manager.get(id) ?? last);
    const handle: DockWindow = {
      id,
      get title() { return read().title; },
      get owner() { return read().owner; },
      get state() { return read().state; },
      get maximized() { return read().maximized; },
      element: container,
      setTitle: (title) => this.manager.setTitle(id, String(title)),
      minimize: () => this.manager.minimize(id),
      restore: () => this.manager.restore(id),
      setMaximized: (on) => this.manager.setMaximized(id, Boolean(on)),
      close: () => this.manager.close(id),
      onBeforeClose: (fn) => this.manager.onBeforeClose(id, fn),
      onClose: (fn) => this.manager.onClose(id, fn),
    };
    this.handles.set(id, handle);
    this.update();
    return handle;
  }

  private update(): void {
    if (this.opening) return;
    const windows = this.manager.windows;
    const expanded = windows.find((w) => w.state === 'expanded');
    const previous = this.expandedId;
    const focusWasInPrevious = previous !== undefined && this.focusIsIn(previous);
    const focusWasInBar = this.root.activeElement !== null && this.bar.contains(this.root.activeElement);
    const focusedBarButton = focusWasInBar ? this.root.activeElement : null;
    const focusedBarId = (focusedBarButton?.closest('.item') as HTMLElement | null)?.dataset['id'];
    const focusWasNowhere = document.activeElement === null || document.activeElement === document.body;

    // Remember where the outgoing window was scrolled; hidden content can lose it.
    if (previous && previous !== expanded?.id) {
      const outgoing = this.containers.get(previous);
      if (outgoing) this.scrollTops.set(previous, outgoing.scrollTop);
    }

    // Drop the containers of closed windows.
    let closedFocus: Element | null | undefined;
    for (const [id, container] of this.containers) {
      if (windows.some((w) => w.id === id)) continue;
      // Only take focus back if the user's focus was in the dock (or nowhere), never from the page.
      if ((id === previous && focusWasInPrevious) || focusedBarId === id || focusWasNowhere) closedFocus = this.returnFocus.get(id);
      container.remove();
      for (const map of [this.containers, this.handles, this.returnFocus, this.scrollTops]) map.delete(id);
    }

    for (const [id, container] of this.containers) {
      if (id === expanded?.id) container.slot = 'active';
      else container.removeAttribute('slot');
    }

    this.frame.hidden = !expanded;
    this.frame.classList.toggle('maximized', Boolean(expanded?.maximized));
    this.heading.textContent = expanded?.title ?? '';
    this.maximizeButton.setAttribute('aria-label', expanded?.maximized ? 'Restore size' : 'Maximize');
    this.maximizeButton.textContent = expanded?.maximized ? '❐' : '□';

    const minimized = windows.filter((w) => w.state === 'minimized');
    this.bar.replaceChildren(...minimized.map((w) => this.barItem(w)));
    // Rebuilding the bar drops the focused entry: put focus back on the same button.
    if (focusedBarId) {
      const isClose = focusedBarButton?.classList.contains('restore') === false;
      this.bar.querySelector<HTMLElement>(`[data-id="${CSS.escape(focusedBarId)}"] ${isClose ? '.close' : '.restore'}`)?.focus();
    }
    this.bar.hidden = minimized.length === 0;
    this.toggleAttribute('bar-visible', minimized.length > 0);
    this.expandedId = expanded?.id;

    if (expanded && expanded.id !== previous) {
      const container = this.containers.get(expanded.id)!;
      container.scrollTop = this.scrollTops.get(expanded.id) ?? 0;
      this.frame.focus();
      // Callers render after open() returns, so look for something to focus a frame later.
      requestAnimationFrame(() => {
        if (this.expandedId === expanded.id && this.focusIsIn(expanded.id)) {
          container.querySelector<HTMLElement>(FOCUSABLE)?.focus();
        }
      });
    } else if (previous && focusWasInPrevious && windows.some((w) => w.id === previous)) {
      this.barButton(previous)?.focus();
    } else if (closedFocus !== undefined || (focusWasInBar && !this.bar.contains(this.root.activeElement))) {
      if (closedFocus instanceof HTMLElement && closedFocus.isConnected && closedFocus !== document.body && (closedFocus.checkVisibility?.() ?? true)) closedFocus.focus();
      else this.bar.querySelector<HTMLElement>('.restore')?.focus();
    }

    this.dispatchEvent(new Event('change'));
  }

  private barItem(win: WindowInfo): HTMLElement {
    const item = document.createElement('div');
    item.className = 'item';
    item.part.add('bar-item');
    item.dataset['id'] = win.id;
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'restore';
    restore.part.add('button');
    restore.title = win.owner ? `${win.title} (${win.owner})` : win.title;
    const label = document.createElement('span');
    label.textContent = win.title;
    restore.append(label);
    restore.addEventListener('click', () => this.manager.restore(win.id));
    const close = button(`Close ${win.title}`, '✕', () => void this.manager.close(win.id));
    close.className = 'close';
    item.append(restore, close);
    return item;
  }

  private barButton(id: string): HTMLElement | null {
    return this.bar.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"] .restore`);
  }

  private focusIsIn(id: string): boolean {
    const inner = this.root.activeElement;
    if (inner && this.frame.contains(inner)) return true;
    const active = document.activeElement;
    return Boolean(active && this.containers.get(id)?.contains(active));
  }
}

/** The focused element, looking inside open shadow roots. */
function deepActiveElement(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}
