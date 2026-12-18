/**
 * The rules of the dock, with no DOM: which windows exist, which one is expanded,
 * and how closing is guarded. `<modal-dock>` draws whatever this holds.
 */

export type WindowState = 'expanded' | 'minimized';

export interface OpenOptions {
  /** Shown in the window header and in the bar. */
  title: string;
  /** Who opened the window, e.g. an app id. Shown in the bar's tooltip. */
  owner?: string;
  /** This window's width, e.g. `'480px'`. Default: `--modal-dock-width`. Never wider than the screen. */
  width?: string;
  /** This window's height, e.g. `'70vh'`. Default: fits the content. Never taller than the screen. */
  height?: string;
  /** Space around this window's content, e.g. `'0'`. Default: `--modal-dock-padding`. */
  padding?: string;
}

export interface WindowInfo {
  readonly id: string;
  readonly title: string;
  readonly owner?: string;
  readonly state: WindowState;
  /** The window's size when expanded; kept while it is minimized. */
  readonly maximized: boolean;
}

/** Return `false` (or resolve to it) to keep the window open. */
export type BeforeCloseHandler = () => boolean | Promise<boolean>;

interface WindowRecord {
  id: string;
  title: string;
  owner?: string;
  state: WindowState;
  maximized: boolean;
  guards: Set<BeforeCloseHandler>;
  closeHandlers: Set<() => void>;
  closing?: Promise<boolean>;
}

const snapshot = ({ id, title, owner, state, maximized }: WindowRecord): WindowInfo =>
  Object.freeze(owner === undefined ? { id, title, state, maximized } : { id, title, owner, state, maximized });

export class WindowManager {
  private readonly records: WindowRecord[] = [];
  private nextId = 0;

  constructor(private readonly onChange: () => void) {}

  /** Every open window, in the order they were opened. */
  get windows(): readonly WindowInfo[] {
    return Object.freeze(this.records.map(snapshot));
  }

  get(id: string): WindowInfo | undefined {
    const record = this.find(id);
    return record && snapshot(record);
  }

  /** Opens a window, expanded; any expanded window is minimized. */
  add(options: OpenOptions): WindowInfo {
    const record: WindowRecord = {
      id: `w${++this.nextId}`,
      title: options.title,
      owner: options.owner,
      state: 'expanded',
      maximized: false,
      guards: new Set(),
      closeHandlers: new Set(),
    };
    this.minimizeAll();
    this.records.push(record);
    this.onChange();
    return snapshot(record);
  }

  minimize(id: string): void {
    const record = this.find(id);
    if (!record || record.state === 'minimized') return;
    record.state = 'minimized';
    this.onChange();
  }

  /** Expands the window; any other expanded window is minimized. */
  restore(id: string): void {
    const record = this.find(id);
    if (!record || record.state === 'expanded') return;
    this.minimizeAll();
    record.state = 'expanded';
    this.onChange();
  }

  setMaximized(id: string, on: boolean): void {
    const record = this.find(id);
    if (!record || record.maximized === on) return;
    record.maximized = on;
    this.onChange();
  }

  setTitle(id: string, title: string): void {
    const record = this.find(id);
    if (!record || record.title === title) return;
    record.title = title;
    this.onChange();
  }

  onBeforeClose(id: string, fn: BeforeCloseHandler): () => void {
    const guards = this.find(id)?.guards;
    guards?.add(fn);
    return () => void guards?.delete(fn);
  }

  /** Runs before the window is removed, so the caller can unmount its content. */
  onClose(id: string, fn: () => void): () => void {
    const handlers = this.find(id)?.closeHandlers;
    handlers?.add(fn);
    return () => void handlers?.delete(fn);
  }

  /**
   * Resolves `true` once the window is closed (or if it was already gone), and `false`
   * if a guard kept it open. A close already in progress is shared, not repeated.
   */
  close(id: string): Promise<boolean> {
    const record = this.find(id);
    if (!record) return Promise.resolve(true);
    record.closing ??= this.runClose(record).finally(() => (record.closing = undefined));
    return record.closing;
  }

  private async runClose(record: WindowRecord): Promise<boolean> {
    // Show the user what a guard is about to ask about.
    if (record.guards.size > 0) this.restore(record.id);
    for (const guard of [...record.guards]) {
      let allowed: boolean;
      try {
        allowed = await guard();
      } catch (error) {
        // A broken guard keeps the window open: losing unsaved work is worse.
        console.error('modal-dock: a before-close handler failed; the window stays open.', error);
        allowed = false;
      }
      if (allowed === false) return false;
    }
    for (const handler of [...record.closeHandlers]) {
      try {
        handler();
      } catch (error) {
        // The content is already being torn down: close anyway, or the user is stuck with it.
        console.error('modal-dock: a close handler failed; the window closes anyway.', error);
      }
    }
    this.records.splice(this.records.indexOf(record), 1);
    this.onChange();
    return true;
  }

  private find(id: string): WindowRecord | undefined {
    return this.records.find((record) => record.id === id);
  }

  private minimizeAll(): void {
    for (const record of this.records) record.state = 'minimized';
  }
}
