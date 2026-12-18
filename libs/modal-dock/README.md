# @stavgian/modal-dock

Floating windows with a minimize dock, for any app or micro-frontend on one page.

- Any code on the page opens a window and renders into it with its own framework.
- One window is expanded at a time. The others wait, minimized, in a bar along the bottom.
- Minimized windows keep their content: typed input, scroll position, component state.
- Windows outlive the code that opened them. A micro-frontend can unload its page and its windows stay.
- A window can refuse to close, for example while it has unsaved changes.

It is one custom element, `<modal-dock>`, with no runtime dependencies. Every app may bundle its own copy of the library: all state lives in the element on the page.

```bash
npm install @stavgian/modal-dock
```

## Host setup (once per page)

```ts
import { defineModalDock } from '@stavgian/modal-dock';
defineModalDock(); // registers <modal-dock>; calling it again does nothing
```

```html
<modal-dock></modal-dock>
```

Only the host calls `defineModalDock()`. Apps that open windows just import `open`.

### Floating or blocking

By default windows float: the page behind an expanded window stays usable. Add `blocking` to make the expanded window modal:

```html
<modal-dock blocking></modal-dock>
```

While a window is expanded, a backdrop dims the page and swallows clicks on it. Clicking the backdrop does nothing, so a stray click never hides half-filled work. Tab and Shift+Tab cycle through the window and the bar only, and the window is announced as modal (`aria-modal="true"`). The bar stays usable, so the user can still switch windows. Esc minimizes the window, and once every window is minimized the page works normally again. The page behind stops scrolling too: the dock sets `overflow: hidden` on `<html>` and pads it by the scrollbar's width so nothing shifts, then restores both. The attribute can be toggled at any time.

## Opening a window

```ts
import { open } from '@stavgian/modal-dock';

const win = open({ title: 'Invoice #42', owner: 'billing-app' });
win.element.textContent = 'Anything you render here shows in the window.';

win.onBeforeClose(() => !form.dirty || confirm('Discard your changes?'));
win.onClose(() => {/* unmount your content */});
```

`open()` throws `modal-dock: no <modal-dock> element on the page` when the host hasn't added one.

| `DockWindow` member | What it does |
|---|---|
| `id`, `title`, `owner` | Who and what. Always current. |
| `state` | `'expanded'` or `'minimized'`. |
| `maximized` | The window's size when expanded. Kept while it is minimized. |
| `element` | The empty container you render into. |
| `setTitle(title)` | Renames the window and its bar entry. |
| `minimize()`, `restore()` | Restoring a window minimizes the expanded one. |
| `setMaximized(on)` | Fills the viewport above the bar, or returns to the normal size. |
| `close()` | Runs the before-close handlers. Resolves `false` if one kept the window open. |
| `onBeforeClose(fn)` | Return or resolve `false` to keep the window open. A handler that throws also keeps it open. Returns an unsubscribe function. |
| `onClose(fn)` | Runs before `element` is removed. Unmount your content here. Returns an unsubscribe function. |

The user has the same controls: minimize, maximize and close in the window header, Esc to minimize, and restore or close from the bar. Opening and minimizing animate briefly, except for users who ask for reduced motion.

## Showing where a window comes from

Pass the opening app's id as `owner`. The host decides how an owner looks, so apps never hardcode their own branding:

```ts
dock.describeOwner = (owner) => {
  const app = registry.find((a) => a.id === owner);
  return app && { name: app.name, initials: app.initials, color: app.color };
};
```

The window header shows the owner's initials badge, filled with its color, a 3px top edge in the same color, and the name under the title. The bar entry shows the colored initials, with the name in its tooltip. Screen readers hear the title followed by the owner's name. Without `describeOwner`, or for an owner it doesn't know, the raw `owner` text is shown in a neutral color. Colors CSS doesn't accept are ignored. Setting `describeOwner` re-renders windows that are already open.

## Closing from inside the content

If your content holds `win`, call `win.close()`. If it doesn't, for example a button deep in a component tree, use `requestClose`:

```ts
import { requestClose } from '@stavgian/modal-dock';

saveButton.addEventListener('click', async () => {
  await save();
  form.dirty = false;      // clear it first, or your own guard asks "discard changes?"
  requestClose(saveButton); // closes the window that contains the button
});
```

`requestClose(node)` dispatches a bubbling, composed `modal-dock:close-request` event (exported as `CLOSE_REQUEST_EVENT`). It works through shadow roots and across copies of the library. Before-close handlers still run. Outside a window, it does nothing.

## Keep window content alive: render it as its own root

The dock owns `win.element`, so removing your page does not remove your windows. Your framework is a different matter: content rendered as part of your page's component tree is destroyed along with your page. Mount window content as a separate root instead, and unmount it in `onClose`.

```js
// Plain JS / Web Components: build it with DOM APIs.
win.element.append(myForm);
```

```jsx
// React
const root = createRoot(win.element);
root.render(<Invoice id={42} />);
win.onClose(() => root.unmount());
```

```js
// Vue
const app = createApp(Invoice, { id: 42 });
app.mount(win.element);
win.onClose(() => app.unmount());
```

```ts
// Angular
const appRef = await createApplication({ providers: [] });
const ref = createComponent(InvoiceComponent, { environmentInjector: appRef.injector, hostElement: win.element });
appRef.attachView(ref.hostView);
win.onClose(() => { ref.destroy(); appRef.destroy(); });
```

```js
// Svelte 5
const component = mount(Invoice, { target: win.element, props: { id: 42 } });
win.onClose(() => unmount(component));
```

```js
// Lit
render(html`<invoice-view .id=${42}></invoice-view>`, win.element);
win.onClose(() => render(nothing, win.element));
```

## Watching the windows (host)

```ts
const dock = document.querySelector('modal-dock');
dock.addEventListener('change', () => console.log(dock.windows.map((w) => `${w.title}: ${w.state}`)));
```

`change` fires after every open, close, minimize, restore, maximize and rename. While any window is minimized the element has the `bar-visible` attribute, so the host can keep the end of its page clear of the bar:

```css
body:has(modal-dock[bar-visible]) { padding-bottom: 44px; }
```

## Styling

Window content lives in the light DOM, as a child of `<modal-dock>`, so your page's styles reach it. Content inside your own shadow root keeps its own styles. The dock inherits the page's font and `color-scheme`. The frame and the bar can be themed:

| Custom property | Default |
|---|---|
| `--modal-dock-z-index` | `1000` |
| `--modal-dock-width` | `720px` |
| `--modal-dock-bar-height` | `44px` |
| `--modal-dock-bg`, `--modal-dock-fg` | `Canvas`, `CanvasText` |
| `--modal-dock-border`, `--modal-dock-accent` | a faint `CanvasText`, `#0495d4` |
| `--modal-dock-radius`, `--modal-dock-font` | `12px`, `inherit` |
| `--modal-dock-owner-fallback` | `#5a6578`, for owners with no color |
| `--modal-dock-backdrop` | `rgb(16 24 40 / 0.4)`, the backdrop in blocking mode |

Parts: `backdrop`, `frame`, `header`, `badge`, `title`, `owner`, `button`, `bar`, `bar-item`, e.g. `modal-dock::part(header) { background: #f4f6f8; }`.

## Limits

- One document: no iframes.
- No dragging, resizing or windows on top of windows.
- Windows don't survive a page reload. The content belongs to the code that rendered it.
- Window titles and owners are shown as text. Window content is yours: escape what you render.

## License

MIT
