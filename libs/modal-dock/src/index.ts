/**
 * Floating windows with a minimize dock, for any app or micro-frontend on one page.
 *
 * The host registers `<modal-dock>` once with `defineModalDock()` and puts the element on
 * the page. Any code on the page then calls `open()` and renders into `win.element`.
 * Every app may bundle its own copy of this library: all state lives in the one element.
 */
import { ModalDockElement, CLOSE_REQUEST_EVENT, type DockWindow, type OwnerDisplay, type DockIcons } from './modal-dock-element.js';
import type { OpenOptions } from './window-manager.js';

export type { WindowState, OpenOptions, BeforeCloseHandler } from './window-manager.js';
export { ModalDockElement, CLOSE_REQUEST_EVENT, type DockWindow, type OwnerDisplay, type DockIcons };

/** Registers `<modal-dock>`. Call it once in the host app; calling it again does nothing. */
export function defineModalDock(): void {
  if (!customElements.get('modal-dock')) customElements.define('modal-dock', ModalDockElement);
}

/** Opens a window in the page's `<modal-dock>` and returns it. */
export function open(options: OpenOptions): DockWindow {
  // No instanceof check: the element may come from another copy of this library.
  const dock = document.querySelector('modal-dock') as { open?: (options: OpenOptions) => DockWindow } | null;
  if (!dock || typeof dock.open !== 'function') throw new Error('modal-dock: no <modal-dock> element on the page');
  return dock.open(options);
}

/** Closes the window that contains `node`, running its before-close handlers. Does nothing outside a window. */
export function requestClose(node: Node): void {
  node.dispatchEvent(new CustomEvent(CLOSE_REQUEST_EVENT, { bubbles: true, composed: true }));
}
