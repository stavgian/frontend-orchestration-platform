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
    --_muted: color-mix(in srgb, var(--_fg) 62%, transparent);
    --_border: var(--modal-dock-border, color-mix(in srgb, CanvasText 14%, transparent));
    --_accent: var(--modal-dock-accent, #0495d4);
    --_neutral: var(--modal-dock-owner-fallback, #5a6578);
    --_lift: 0 0 0 1px var(--_border), 0 1px 2px rgb(16 24 40 / 0.06), 0 24px 64px -12px rgb(16 24 40 / 0.32);
    font: var(--modal-dock-font, inherit);
  }
  :host([bar-visible]) { --_bar: var(--modal-dock-bar-height, 44px); }
  .backdrop {
    position: fixed; inset: 0; z-index: var(--modal-dock-z-index, 1000);
    background: var(--modal-dock-backdrop, rgb(16 24 40 / 0.4));
    animation: fade 160ms ease-out;
  }
  @keyframes fade { from { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .backdrop { animation: none; } }
  .frame, .bar, .ghost { position: fixed; z-index: var(--modal-dock-z-index, 1000); color: var(--_fg); }
  .frame {
    --_owner: var(--_neutral);
    inset: 24px 24px calc(var(--_bar) + 24px);
    margin: auto;
    width: min(var(--_width, var(--modal-dock-width, 720px)), calc(100% - 48px));
    height: var(--_height, fit-content);
    box-sizing: border-box;
    max-height: calc(100dvh - 48px - var(--_bar));
    display: flex;
    flex-direction: column;
    background: var(--_bg);
    border-top: 3px solid var(--_owner);
    border-radius: var(--modal-dock-radius, 12px);
    box-shadow: var(--_lift);
    overflow: hidden;
  }
  .frame.maximized { inset: 0 0 var(--_bar); width: auto; height: auto; max-height: none; border-radius: 0; }
  .frame[hidden], .bar[hidden], .backdrop[hidden], [hidden] { display: none; }
  .frame:focus { outline: none; }
  header { display: flex; align-items: center; gap: 12px; padding: 12px 10px 12px 16px; border-bottom: 1px solid var(--_border); }
  .badge {
    flex: none; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 8px;
    background: var(--_owner); color: #fff; font-size: 12px; font-weight: 700; letter-spacing: 0.02em;
  }
  .titles { flex: 1; min-width: 0; }
  h2, .owner { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h2 { font-size: 15px; font-weight: 600; line-height: 1.3; }
  .owner { margin-top: 1px; font-size: 12.5px; color: var(--_muted); }
  .tools { display: flex; gap: 2px; }
  button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
  button:focus-visible { outline: 2px solid var(--_accent); outline-offset: 2px; }
  svg { width: 16px; height: 16px; display: block; }
  .icon { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 999px; color: var(--_muted); }
  .icon:hover { color: var(--_fg); background: color-mix(in srgb, var(--_fg) 8%, transparent); }
  .icon.danger:hover { color: #c92a2a; background: color-mix(in srgb, #c92a2a 14%, transparent); }
  ::slotted(*) { display: block; flex: 1 1 auto; min-height: 0; overflow: auto; padding: var(--_padding, var(--modal-dock-padding, 20px)); }
  .bar {
    left: 0; right: 0; bottom: 0; height: var(--_bar); box-sizing: border-box;
    display: flex; align-items: center; gap: 8px; padding: 0 12px;
    background: color-mix(in srgb, var(--_bg) 78%, transparent);
    -webkit-backdrop-filter: blur(12px) saturate(1.4);
    backdrop-filter: blur(12px) saturate(1.4);
    border-top: 1px solid var(--_border);
    overflow-x: auto; overflow-y: hidden; scrollbar-width: thin;
  }
  .item {
    --_owner: var(--_neutral);
    flex: 0 0 auto; display: flex; align-items: center; max-width: 240px; height: 32px;
    border-radius: 999px; background: var(--_bg); box-shadow: 0 0 0 1px var(--_border), 0 1px 2px rgb(16 24 40 / 0.06);
  }
  .restore { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: 100%; padding: 0 6px 0 4px; border-radius: 999px; }
  .restore:hover, .item .icon:hover { background: color-mix(in srgb, var(--_fg) 8%, transparent); }
  .restore span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 500; }
  .dot {
    flex: none; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 999px;
    background: var(--_owner); color: #fff; font-size: 10px; font-weight: 700;
  }
  .item .icon { width: 28px; height: 28px; margin-right: 2px; }
  .item .icon:hover { color: #c92a2a; background: color-mix(in srgb, #c92a2a 12%, transparent); }
  .ghost { pointer-events: none; margin: 0; border-radius: var(--modal-dock-radius, 12px); background: var(--_bg); box-shadow: var(--_lift); transform-origin: 0 0; }
`;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Static markup. The only other markup that goes through innerHTML is the host's own `icons`.
const stroke = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
const DEFAULT_ICONS = {
  minimize: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9" ${stroke}/></svg>`,
  maximize: `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.5" ${stroke}/></svg>`,
  restoreSize: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5h5a1.5 1.5 0 0 1 1.5 1.5v5" ${stroke}/><rect x="3.5" y="6" width="6.5" height="6.5" rx="1.5" ${stroke}/></svg>`,
  close: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7m0-7-7 7" ${stroke}/></svg>`,
};

/** The header and bar icons. The host may replace any of them with its own SVG markup. */
export type DockIcons = Record<keyof typeof DEFAULT_ICONS, string>;

const button = (label: string, icon: string, onClick: () => void) => {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'icon';
  el.part.add('button');
  el.setAttribute('aria-label', label);
  el.innerHTML = icon;
  el.addEventListener('click', onClick);
  return el;
};

/** How the host wants an owner shown. Anything missing falls back to the raw owner. */
export interface OwnerDisplay {
  name: string;
  initials?: string;
  /** Any CSS color. Values CSS doesn't accept are ignored. */
  color?: string;
}

interface ResolvedOwner {
  name: string;
  initials: string;
  color?: string;
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  private readonly ownerLine: HTMLElement;
  private readonly badge: HTMLElement;
  private describer?: (owner: string) => OwnerDisplay | undefined;
  private readonly maximizeButton: HTMLButtonElement;
  private readonly bar: HTMLElement;
  private readonly backdrop: HTMLElement;
  private iconSet: DockIcons = { ...DEFAULT_ICONS };
  private readonly minimizeButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  /** Per-window sizes, as given to open(). */
  private readonly sizes = new Map<string, { width?: string; height?: string }>();
  private expandedId?: string;
  private opening = false;
  /** The direction of a Tab key that is down right now, if any. */
  private tabbing?: 'forward' | 'back';
  /** Where focus last was inside the dock, to send it back after a click on the page takes it. */
  private lastInside?: HTMLElement;
  /** The page's own overflow and padding while blocking has locked its scroll. */
  private pageLock?: { overflow: string; paddingRight: string };

  static readonly observedAttributes = ['blocking'];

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
    this.frame.setAttribute('aria-labelledby', 'title owner');

    const header = document.createElement('header');
    header.part.add('header');
    this.badge = document.createElement('span');
    this.badge.className = 'badge';
    this.badge.part.add('badge');
    this.badge.setAttribute('aria-hidden', 'true');
    const titles = document.createElement('div');
    titles.className = 'titles';
    this.heading = document.createElement('h2');
    this.heading.id = 'title';
    this.heading.part.add('title');
    this.ownerLine = document.createElement('p');
    this.ownerLine.id = 'owner';
    this.ownerLine.className = 'owner';
    this.ownerLine.part.add('owner');
    titles.append(this.heading, this.ownerLine);
    const current = () => this.expandedId ?? '';
    this.maximizeButton = button('Maximize', DEFAULT_ICONS.maximize, () => {
      const win = this.manager.get(current());
      if (win) this.manager.setMaximized(win.id, !win.maximized);
    });
    const closeButton = (this.closeButton = button('Close', DEFAULT_ICONS.close, () => void this.manager.close(current())));
    closeButton.classList.add('danger');
    this.minimizeButton = button('Minimize', DEFAULT_ICONS.minimize, () => this.manager.minimize(current()));
    const tools = document.createElement('div');
    tools.className = 'tools';
    tools.append(this.minimizeButton, this.maximizeButton, closeButton);
    header.append(this.badge, titles, tools);
    const slot = document.createElement('slot');
    slot.name = 'active';
    this.frame.append(header, slot);
    // Esc anywhere in the window, content included (its events reach us through the slot).
    this.frame.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented && this.expandedId) {
        event.preventDefault();
        this.manager.minimize(this.expandedId);
      }
    });

    this.bar = document.createElement('nav');
    this.bar.className = 'bar';
    this.bar.part.add('bar');
    this.bar.hidden = true;
    this.bar.setAttribute('aria-label', 'Minimized windows');

    // Blocking mode: covers the page behind an expanded window. Clicks on it do nothing.
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'backdrop';
    this.backdrop.part.add('backdrop');
    this.backdrop.hidden = true;
    // Swallow the click entirely: no focus change, and page "click outside" handlers never hear of it.
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      this.backdrop.addEventListener(type, (event) => {
        event.stopPropagation();
        if (type === 'mousedown') event.preventDefault();
      });
    }

    root.append(style, this.backdrop, this.frame, this.bar);
  }

  connectedCallback(): void {
    // Bubble phase, so content that handles Tab itself (an editor, an autocomplete) gets it first.
    document.addEventListener('keydown', this.trackTab);
    document.addEventListener('keyup', this.endTab, true);
    document.addEventListener('focusin', this.keepFocus, true);
    this.update(false); // re-lock the page if the dock is put back while blocking
  }

  disconnectedCallback(): void {
    document.removeEventListener('keydown', this.trackTab);
    document.removeEventListener('keyup', this.endTab, true);
    document.removeEventListener('focusin', this.keepFocus, true);
    this.lockPage(false);
  }

  /**
   * Blocking also stops the page behind from scrolling. Its scrollbar goes away, so the
   * dock spans the whole browser; padding the width of the scrollbar keeps the page still.
   */
  private lockPage(lock: boolean): void {
    const html = document.documentElement;
    if (lock && !this.pageLock) {
      const scrollbar = innerWidth - html.clientWidth;
      this.pageLock = { overflow: html.style.overflow, paddingRight: html.style.paddingRight };
      html.style.overflow = 'hidden';
      if (scrollbar > 0) html.style.paddingRight = `calc(${getComputedStyle(html).paddingRight} + ${scrollbar}px)`;
    } else if (!lock && this.pageLock) {
      html.style.overflow = this.pageLock.overflow;
      html.style.paddingRight = this.pageLock.paddingRight;
      this.pageLock = undefined;
    }
  }

  attributeChangedCallback(): void {
    this.update(false);
  }

  /** `<modal-dock blocking>`: the page behind an expanded window can't be clicked or tabbed to. */
  private get blocking(): boolean {
    return this.hasAttribute('blocking') && this.expandedId !== undefined;
  }

  /** The first and last places Tab can reach in the expanded window and the bar. */
  private tabEdges(): [HTMLElement | null, HTMLElement | null] {
    const content = this.containers.get(this.expandedId!);
    const first = this.frame.querySelector<HTMLElement>('button');
    return [first, lastFocusable(this.bar) ?? (content && lastFocusable(content)) ?? first];
  }

  /** While blocking, Tab past either end wraps around instead of leaving for the page or the browser. */
  private readonly trackTab = (event: KeyboardEvent) => {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    this.tabbing = event.shiftKey ? 'back' : 'forward';
    if (!this.blocking) return;
    const [first, last] = this.tabEdges();
    const focused = deepActiveElement();
    const to = event.shiftKey ? (focused === first ? last : null) : focused === last ? first : null;
    if (to) {
      event.preventDefault();
      to.focus();
    }
  };

  private readonly endTab = () => {
    this.tabbing = undefined;
  };

  /**
   * While blocking, focus that lands on the page goes back: to the far end when Tab moved it,
   * otherwise (a click on something above the backdrop, a script) to where it was in the dock.
   */
  private readonly keepFocus = (event: FocusEvent) => {
    const target = event.target as Node;
    if (target === this || this.contains(target)) {
      this.lastInside = event.composedPath()[0] as HTMLElement;
      return;
    }
    if (!this.blocking) return;
    const [first, last] = this.tabEdges();
    const previous = this.lastInside?.isConnected && this.isInExpandedOrBar(this.lastInside) ? this.lastInside : undefined;
    const to = this.tabbing === 'back' ? last : this.tabbing === 'forward' ? first : (previous ?? first);
    to?.focus();
  };

  /** Whether `el` is in the expanded window or the bar, looking out through shadow roots. */
  private isInExpandedOrBar(el: HTMLElement): boolean {
    if (this.frame.contains(el) || this.bar.contains(el)) return true;
    const content = this.containers.get(this.expandedId!);
    for (let node: Node | null = el; node; ) {
      if (content?.contains(node)) return true;
      const root = node.getRootNode();
      node = root instanceof ShadowRoot ? root.host : null;
    }
    return false;
  }

  /**
   * How to show a window's `owner`: the host maps an owner id to a name, initials and
   * color (for example from its app registry). Without it, the raw owner is shown.
   */
  get describeOwner(): ((owner: string) => OwnerDisplay | undefined) | undefined {
    return this.describer;
  }

  set describeOwner(fn: ((owner: string) => OwnerDisplay | undefined) | undefined) {
    this.describer = typeof fn === 'function' ? fn : undefined;
    this.update(false);
  }

  /**
   * The icons in the window header and the bar. Set any of them to your own SVG markup (trusted:
   * it is inserted as HTML); the ones you leave out keep the defaults.
   */
  get icons(): DockIcons {
    return { ...this.iconSet };
  }

  set icons(icons: Partial<DockIcons> | undefined) {
    this.iconSet = { ...DEFAULT_ICONS };
    for (const key of Object.keys(DEFAULT_ICONS) as (keyof DockIcons)[]) {
      if (typeof icons?.[key] === 'string') this.iconSet[key] = icons[key]!;
    }
    this.minimizeButton.innerHTML = this.iconSet.minimize;
    this.closeButton.innerHTML = this.iconSet.close;
    this.update(false);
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
    setVar(container, '--_padding', cssValue('padding', options.padding));
    this.sizes.set(id, { width: cssLength('width', options.width), height: cssLength('height', options.height) });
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

  private update(notify = true): void {
    if (this.opening) return;
    const fromRect = this.frame.hidden ? undefined : this.frame.getBoundingClientRect();
    const windows = this.manager.windows;
    const expanded = windows.find((w) => w.state === 'expanded');
    const previous = this.expandedId;
    const focusWasInPrevious = previous !== undefined && this.focusIsIn(previous);
    const focusWasInBar = this.root.activeElement !== null && this.bar.contains(this.root.activeElement);
    const focusedBarButton = focusWasInBar ? this.root.activeElement : null;
    const focusedItem = focusedBarButton?.closest('.item') as HTMLElement | null | undefined;
    const focusedBarId = focusedItem?.dataset['id'];
    const focusedBarIndex = focusedItem ? Array.from(this.bar.children).indexOf(focusedItem) : -1;
    let closedFromBar = false;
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
      if (focusedBarId === id) closedFromBar = true;
      else if ((id === previous && focusWasInPrevious) || focusWasNowhere) closedFocus = this.returnFocus.get(id);
      container.remove();
      for (const map of [this.containers, this.handles, this.returnFocus, this.scrollTops, this.sizes]) map.delete(id);
    }

    for (const [id, container] of this.containers) {
      if (id === expanded?.id) container.slot = 'active';
      else container.removeAttribute('slot');
    }

    this.frame.hidden = !expanded;
    this.backdrop.hidden = !(expanded && this.hasAttribute('blocking'));
    this.frame.setAttribute('aria-modal', String(!this.backdrop.hidden));
    this.lockPage(!this.backdrop.hidden && this.isConnected);
    this.frame.classList.toggle('maximized', Boolean(expanded?.maximized));
    this.heading.textContent = expanded?.title ?? '';
    const owner = expanded && this.resolveOwner(expanded.owner);
    this.ownerLine.textContent = owner?.name ?? '';
    this.ownerLine.hidden = !owner;
    this.badge.textContent = owner?.initials ?? '';
    this.badge.hidden = !owner;
    setOwnerColor(this.frame, owner?.color);
    this.maximizeButton.setAttribute('aria-label', expanded?.maximized ? 'Restore size' : 'Maximize');
    this.maximizeButton.innerHTML = expanded?.maximized ? this.iconSet.restoreSize : this.iconSet.maximize;
    const size = expanded && this.sizes.get(expanded.id);
    setVar(this.frame, '--_width', size?.width);
    setVar(this.frame, '--_height', size?.height);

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

    if (!reducedMotion()) {
      if (expanded && expanded.id !== previous) {
        this.frame.animate(
          [{ opacity: 0, transform: 'scale(0.98)' }, { opacity: 1, transform: 'none' }],
          { duration: 160, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
        );
      } else if (fromRect && previous && !expanded && windows.some((w) => w.id === previous)) {
        this.shrinkToBar(fromRect, previous);
      }
    }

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
    } else if (closedFromBar) {
      // Closed from its bar entry: stay in the bar, on the entry that took its place.
      const entries = this.bar.querySelectorAll<HTMLElement>('.restore');
      if (entries.length) entries[Math.min(focusedBarIndex, entries.length - 1)].focus();
      else (this.returnFocus.get(focusedBarId!) as HTMLElement | undefined)?.focus?.();
    } else if (closedFocus !== undefined || (focusWasInBar && !this.bar.contains(this.root.activeElement))) {
      if (closedFocus instanceof HTMLElement && closedFocus.isConnected && closedFocus !== document.body && (closedFocus.checkVisibility?.() ?? true)) closedFocus.focus();
      else this.bar.querySelector<HTMLElement>('.restore')?.focus();
    }

    if (notify) this.dispatchEvent(new Event('change'));
  }

  /** A short ghost of the frame flying into its bar entry, so the user sees where it went. */
  private shrinkToBar(from: DOMRect, id: string): void {
    const target = this.barButton(id)?.closest('.item')?.getBoundingClientRect();
    if (!target) return;
    const ghost = document.createElement('div');
    ghost.className = 'ghost';
    Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    this.root.append(ghost);
    const scaleX = target.width / from.width;
    const scaleY = target.height / from.height;
    ghost
      .animate(
        [
          { transform: 'none', opacity: 0.9 },
          { transform: `translate(${target.left - from.left}px, ${target.top - from.top}px) scale(${scaleX}, ${scaleY})`, opacity: 0 },
        ],
        { duration: 200, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }
      )
      .finished.then(() => ghost.remove(), () => ghost.remove()); // cancelled is fine too
  }

  private resolveOwner(owner: string | undefined): ResolvedOwner | undefined {
    if (owner === undefined) return undefined;
    let display: OwnerDisplay | undefined;
    try {
      display = this.describer?.(owner);
    } catch (error) {
      console.error('modal-dock: describeOwner failed; showing the raw owner.', error);
    }
    const name = typeof display?.name === 'string' && display.name ? display.name : owner;
    const initials = typeof display?.initials === 'string' && display.initials ? display.initials : name.slice(0, 2).toUpperCase();
    const color = typeof display?.color === 'string' && CSS.supports('color', display.color) ? display.color : undefined;
    return { name, initials, color };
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
    const owner = this.resolveOwner(win.owner);
    restore.title = owner ? `${win.title} (${owner.name})` : win.title;
    restore.setAttribute('aria-label', owner ? `${win.title}, ${owner.name}` : win.title);
    const label = document.createElement('span');
    label.textContent = win.title;
    if (owner) {
      const dot = document.createElement('b');
      dot.className = 'dot';
      dot.setAttribute('aria-hidden', 'true');
      dot.textContent = owner.initials;
      setOwnerColor(item, owner.color);
      restore.append(dot);
    }
    restore.append(label);
    restore.addEventListener('click', () => this.manager.restore(win.id));
    const close = button(`Close ${win.title}`, this.iconSet.close, () => void this.manager.close(win.id));
    close.classList.add('close');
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

function setOwnerColor(el: HTMLElement, color: string | undefined): void {
  setVar(el, '--_owner', color);
}

function setVar(el: HTMLElement, name: string, value: string | undefined): void {
  if (value) el.style.setProperty(name, value);
  else el.style.removeProperty(name);
}

/** A width or height that also works inside `min()`: keywords like `auto` would break the frame's size. */
function cssLength(property: 'width' | 'height', value: unknown): string | undefined {
  return cssValue(property, value) && CSS.supports(property, `min(${value}, 1px)`) ? (value as string) : undefined;
}

/** `value` if CSS accepts it for `property`, else undefined. */
function cssValue(property: string, value: unknown): string | undefined {
  return typeof value === 'string' && value && CSS.supports(property, value) ? value : undefined;
}

/** The last focusable element under `root`, looking inside open shadow roots. */
function lastFocusable(root: ParentNode): HTMLElement | null {
  const all = root.querySelectorAll<HTMLElement>('*');
  for (let i = all.length - 1; i >= 0; i--) {
    const el = all[i];
    const inner = el.shadowRoot && lastFocusable(el.shadowRoot);
    if (inner) return inner;
    if (el.matches(FOCUSABLE) && (el.checkVisibility?.() ?? true)) return el;
  }
  return null;
}

/** The focused element, looking inside open shadow roots. */
function deepActiveElement(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}
