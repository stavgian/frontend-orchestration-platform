# Changelog

## 0.1.1 (2026-12-19)

README only, no code changes.

- Blocking mode: focus that a click or script moves to the page goes back to the window, and content that handles Tab itself keeps the key.
- The bar-height example uses `var(--modal-dock-bar-height, 44px)`.

## 0.1.0 (2026-12-18)

First release: `<modal-dock>`, floating windows with a minimize bar for any app or micro-frontend on one page.

- `open()` gives any code a window to render into, with its own framework. One window is expanded at a time; the rest wait in the bar with their content alive.
- Minimize, maximize and close in the header, Esc to minimize, before-close guards for unsaved changes, `requestClose()` from inside the content.
- `describeOwner` shows which app opened a window: name, initials and color.
- `blocking` attribute: a backdrop stops clicks on the page, Tab stays in the window and the bar, and the page stops scrolling.
- Styling: `--modal-dock-*` custom properties and `dock.icons` for the host; `width`, `height` and `padding` per window.
