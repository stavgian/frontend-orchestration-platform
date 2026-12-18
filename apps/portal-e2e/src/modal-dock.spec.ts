import { test, expect, Page } from '@playwright/test';

// These drive <modal-dock> directly from the page and need only the portal.

type Opened = { id: string };

/** Opens a window from the page and fills it with `html`. Returns the window id. */
const openWindow = (page: Page, title: string, html = '', owner?: string) =>
  page.evaluate(
    ([title, html, owner]) => {
      const dock = document.querySelector('modal-dock') as any;
      const win = dock.open({ title, owner });
      win.element.innerHTML = html;
      (window as any).wins ??= {};
      (window as any).wins[title] = win;
      return { id: win.id } as Opened;
    },
    [title, html, owner] as const
  );

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
// Content is slotted: a light-DOM child of <modal-dock>, not a DOM descendant of the dialog.
const content = (page: Page) => page.locator('modal-dock > [slot="active"]');
const bar = (page: Page) => page.getByRole('navigation', { name: 'Minimized windows' });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => customElements.get('modal-dock'));
  // The portal turns blocking on; these tests cover the default floating mode.
  await page.evaluate(() => document.querySelector('modal-dock')!.removeAttribute('blocking'));
});

test('open shows a labeled floating dialog with three header buttons', async ({ page }) => {
  await openWindow(page, 'A', '<p>hello</p>');
  const a = dialog(page, 'A');
  await expect(a).toBeVisible();
  await expect(content(page)).toContainText('hello');
  const labels = await a.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  expect(labels).toEqual(['Minimize', 'Maximize', 'Close']);
  // No backdrop: the page corner is still the page, not the dock.
  const hit = await page.evaluate(() => document.elementFromPoint(4, 4)?.closest('modal-dock') ?? null);
  expect(hit).toBeNull();
});

test('content keeps typed input across minimize and restore', async ({ page }) => {
  await openWindow(page, 'A', '<label>Name <input></label>');
  await content(page).getByLabel('Name').fill('kept');
  await dialog(page, 'A').getByRole('button', { name: 'Minimize' }).click();
  await expect(dialog(page, 'A')).toBeHidden();
  await bar(page).getByRole('button', { name: 'A', exact: true }).click();
  await expect(content(page).getByLabel('Name')).toHaveValue('kept');
});

test('opening a second window minimizes the first; the bar switches between them', async ({ page }) => {
  await openWindow(page, 'A', '<p>a</p>');
  await openWindow(page, 'B', '<p>b</p>');
  await expect(dialog(page, 'B')).toBeVisible();
  await expect(dialog(page, 'A')).toBeHidden();
  await bar(page).getByRole('button', { name: 'A', exact: true }).click();
  await expect(dialog(page, 'A')).toBeVisible();
  await expect(dialog(page, 'B')).toBeHidden();
  await expect(bar(page).getByRole('button', { name: 'B', exact: true })).toBeVisible();
});

test('maximize fills the viewport above the bar and comes back maximized after minimize', async ({ page }) => {
  await openWindow(page, 'A');
  const viewport = { width: await page.evaluate(() => document.documentElement.clientWidth) };
  await dialog(page, 'A').getByRole('button', { name: 'Maximize' }).click();
  await expect(dialog(page, 'A').getByRole('button', { name: 'Restore size' })).toBeVisible();
  let box = (await dialog(page, 'A').boundingBox())!;
  expect(box.width).toBeGreaterThan(viewport.width - 2);
  expect(box.y).toBeLessThan(1);
  await dialog(page, 'A').getByRole('button', { name: 'Minimize' }).click();
  await bar(page).getByRole('button', { name: 'A', exact: true }).click();
  await expect(dialog(page, 'A').getByRole('button', { name: 'Restore size' })).toBeVisible();
  await dialog(page, 'A').getByRole('button', { name: 'Restore size' }).click();
  box = (await dialog(page, 'A').boundingBox())!;
  expect(box.width).toBeLessThan(viewport.width - 2);
});

test('Esc inside the window minimizes it and moves focus to its bar entry', async ({ page }) => {
  await openWindow(page, 'A', '<input aria-label="Field">');
  await content(page).getByLabel('Field').focus();
  await page.keyboard.press('Escape');
  await expect(dialog(page, 'A')).toBeHidden();
  await expect(bar(page).getByRole('button', { name: 'A', exact: true })).toBeFocused();
});

test('opening moves focus into the window', async ({ page }) => {
  await openWindow(page, 'A', '<input aria-label="Field">');
  await expect(content(page).getByLabel('Field')).toBeFocused();
});

test('a guard blocks ✕ and a close request from the content', async ({ page }) => {
  await openWindow(page, 'A', '<button id="done">Done</button>');
  await page.evaluate(() => {
    const win = (window as any).wins.A;
    (window as any).unguard = win.onBeforeClose(() => false);
    const done = win.element.querySelector('#done');
    done.addEventListener('click', () =>
      done.dispatchEvent(new CustomEvent('modal-dock:close-request', { bubbles: true, composed: true }))
    );
  });
  await dialog(page, 'A').getByRole('button', { name: 'Close' }).click();
  await expect(dialog(page, 'A')).toBeVisible();
  await content(page).getByRole('button', { name: 'Done' }).click();
  await expect(dialog(page, 'A')).toBeVisible();
  await page.evaluate(() => (window as any).unguard());
  await content(page).getByRole('button', { name: 'Done' }).click();
  await expect(dialog(page, 'A')).toHaveCount(0);
  // Light-DOM children only (Playwright's CSS locators would also count the shadow root).
  expect(await page.evaluate(() => document.querySelector('modal-dock')!.children.length)).toBe(0);
});

test('closing from the bar closes a minimized window', async ({ page }) => {
  await openWindow(page, 'A');
  await openWindow(page, 'B');
  await bar(page).getByRole('button', { name: 'Close A' }).click();
  await expect(bar(page).getByRole('button', { name: 'A', exact: true })).toHaveCount(0);
  await expect(dialog(page, 'B')).toBeVisible();
});

test('closing returns focus to what was focused before opening', async ({ page }) => {
  const help = page.getByRole('button', { name: 'How it works' });
  await help.focus();
  await openWindow(page, 'A', '<input aria-label="Field">');
  await dialog(page, 'A').getByRole('button', { name: 'Close' }).click();
  await expect(help).toBeFocused();
});

test('titles render as text, not HTML', async ({ page }) => {
  await openWindow(page, '<b>x</b>');
  await expect(dialog(page, '<b>x</b>')).toBeVisible();
  expect(await page.locator('modal-dock b').count()).toBe(0);
});

test('a long title is cut off in the bar and its tooltip has title and owner', async ({ page }) => {
  const long = 'A very long window title that keeps going and going well past any bar width';
  await openWindow(page, long, '', 'someone');
  await dialog(page, long).getByRole('button', { name: 'Minimize' }).click();
  const item = bar(page).getByRole('button', { name: `${long}, someone`, exact: true });
  await expect(item).toHaveAttribute('title', `${long} (someone)`);
  const clipped = await item.evaluate((el) => {
    const label = el.querySelector('span') ?? el;
    return label.scrollWidth > label.clientWidth;
  });
  expect(clipped).toBe(true);
});

test('content scroll position survives minimize and restore', async ({ page }) => {
  await openWindow(page, 'A', '<div style="height:3000px">tall</div>');
  const body = page.locator('modal-dock > [data-modal-dock-window]');
  await body.evaluate((el) => (el.scrollTop = 500));
  const before = await body.evaluate((el) => el.scrollTop);
  expect(before).toBeGreaterThan(0);
  await dialog(page, 'A').getByRole('button', { name: 'Minimize' }).click();
  await bar(page).getByRole('button', { name: 'A', exact: true }).click();
  const after = await body.evaluate((el) => el.scrollTop);
  expect(after).toBe(before);
});

test('the change event and windows list follow every change', async ({ page }) => {
  const result = await page.evaluate(() => {
    const dock = document.querySelector('modal-dock') as any;
    let changes = 0;
    dock.addEventListener('change', () => changes++);
    const win = dock.open({ title: 'A', owner: 'o' });
    win.setTitle('A2');
    win.setMaximized(true);
    win.minimize();
    return { changes, windows: dock.windows.map((w: any) => [w.title, w.owner, w.state, w.maximized]), attr: dock.hasAttribute('bar-visible') };
  });
  expect(result.changes).toBe(4);
  expect(result.windows).toEqual([['A2', 'o', 'minimized', true]]);
  expect(result.attr).toBe(true);
});

const frameStyle = (page: Page, prop: string) =>
  page.evaluate((prop) => {
    const frame = document.querySelector('modal-dock')!.shadowRoot!.querySelector('[role="dialog"]')!;
    return getComputedStyle(frame).getPropertyValue(prop);
  }, prop);

const setDescriber = (page: Page) =>
  page.evaluate(() => {
    (document.querySelector('modal-dock') as any).describeOwner = (o: string) =>
      o === 'fin' ? { name: 'Finance', initials: 'FI', color: '#1e7a3c' } : o === 'bad' ? { name: 'Bad', color: 'red; background:url(x)' } : undefined;
  });

test('describeOwner shows the app name, initials and color in the header and the bar', async ({ page }) => {
  await setDescriber(page);
  await openWindow(page, 'Log time', '<p>x</p>', 'fin');
  const d = dialog(page, 'Log time Finance');
  await expect(d).toBeVisible();
  await expect(d).toContainText('Finance');
  await expect(d).toContainText('FI');
  expect(await frameStyle(page, 'border-top-color')).toBe('rgb(30, 122, 60)');
  await d.getByRole('button', { name: 'Minimize' }).click();
  const item = bar(page).getByRole('button', { name: 'Log time, Finance', exact: true });
  await expect(item).toBeVisible();
  await expect(item).toHaveAttribute('title', 'Log time (Finance)');
  await expect(item).toContainText('FI');
});

test('an unknown owner shows its raw id with the neutral color', async ({ page }) => {
  await setDescriber(page);
  await openWindow(page, 'A', '', 'someone');
  await expect(dialog(page, 'A someone')).toBeVisible();
  expect(await frameStyle(page, 'border-top-color')).toBe('rgb(90, 101, 120)');
});

test('a color CSS does not accept is ignored', async ({ page }) => {
  await setDescriber(page);
  await openWindow(page, 'A', '', 'bad');
  await expect(dialog(page, 'A Bad')).toBeVisible();
  expect(await frameStyle(page, 'border-top-color')).toBe('rgb(90, 101, 120)');
});

test('setting describeOwner re-renders open windows and the bar', async ({ page }) => {
  await openWindow(page, 'B', '', 'fin');
  await openWindow(page, 'A', '', 'fin');
  await expect(dialog(page, 'A fin')).toBeVisible();
  await setDescriber(page);
  await expect(dialog(page, 'A Finance')).toBeVisible();
  await expect(bar(page).getByRole('button', { name: 'B, Finance', exact: true })).toBeVisible();
});

test('the portal shows manifest names for app owners', async ({ page }) => {
  await openWindow(page, 'Log time', '', 'vue-mfe');
  await expect(dialog(page, 'Log time Finance')).toBeVisible();
  expect(await frameStyle(page, 'border-top-color')).toBe('rgb(30, 122, 60)');
});

test('reduced motion: opening adds no animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openWindow(page, 'A');
  const count = await page.evaluate(() =>
    document.querySelector('modal-dock')!.shadowRoot!.querySelector('[role="dialog"]')!.getAnimations().length
  );
  expect(count).toBe(0);
});

test('opening animates the window in', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // Open and count in one go: the animation is short.
  const count = await page.evaluate(() => {
    const dock = document.querySelector('modal-dock') as any;
    dock.open({ title: 'A' });
    return dock.shadowRoot.querySelector('[role="dialog"]').getAnimations().length;
  });
  expect(count).toBeGreaterThan(0);
});

test('a bar entry keeps focus when another window changes', async ({ page }) => {
  for (const t of ['A', 'B', 'C', 'D']) await openWindow(page, t);
  await dialog(page, 'D').getByRole('button', { name: 'Minimize' }).click();
  const c = bar(page).getByRole('button', { name: 'C', exact: true });
  await c.focus();
  await page.evaluate(() => (window as any).wins.A.setTitle('A renamed'));
  await expect(c).toBeFocused();
});

test('a background close does not move focus the user put elsewhere', async ({ page }) => {
  await page.getByRole('button', { name: 'How it works' }).focus();
  await openWindow(page, 'A', '<p>a</p>');
  const link = page.getByRole('link', { name: /^Open case CASE-/ }).first();
  await link.focus();
  await page.evaluate(() => (window as any).wins.A.close());
  await expect(dialog(page, 'A')).toHaveCount(0);
  await expect(link).toBeFocused();
});

test('a full bar scrolls sideways without clipping its entries', async ({ page }) => {
  for (let i = 0; i < 30; i++) await openWindow(page, `Window ${i}`);
  await dialog(page, 'Window 29').getByRole('button', { name: 'Minimize' }).click();
  const fits = await page.evaluate(() => {
    const nav = document.querySelector('modal-dock')!.shadowRoot!.querySelector('nav')!;
    const item = nav.querySelector('.item')!.getBoundingClientRect();
    return { scrollsX: nav.scrollWidth > nav.clientWidth, overflowY: nav.scrollHeight > nav.clientHeight, itemBottom: item.bottom, navInner: nav.getBoundingClientRect().top + nav.clientTop + nav.clientHeight };
  });
  expect(fits.scrollsX).toBe(true);
  expect(fits.overflowY).toBe(false);
  expect(fits.itemBottom).toBeLessThanOrEqual(fits.navInner);
});


test('a window sets its own width, height and padding; others keep the defaults', async ({ page }) => {
  await page.evaluate(() => {
    const dock = document.querySelector('modal-dock') as any;
    dock.open({ title: 'Plain' }).element.innerHTML = '<p>plain</p>';
    dock.open({ title: 'Sized', width: '480px', height: '300px', padding: '0' }).element.innerHTML = '<p>sized</p>';
  });
  const box = () => dialog(page, 'Sized').evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetHeight]);
  expect(await box()).toEqual([480, 300]);
  await expect(content(page)).toHaveCSS('padding-top', '0px');
  await bar(page).getByRole('button', { name: 'Plain', exact: true }).click();
  expect(await dialog(page, 'Plain').evaluate((el: HTMLElement) => el.offsetWidth)).toBe(720);
  await expect(content(page)).toHaveCSS('padding-top', '20px');
});

test('sizes CSS does not accept are ignored', async ({ page }) => {
  await page.evaluate(() => {
    const dock = document.querySelector('modal-dock') as any;
    dock.open({ title: 'A', width: 'red', padding: 'nope' }).element.innerHTML = '<p>a</p>';
    dock.open({ title: 'B', width: 'auto', height: 'max-content' }).element.innerHTML = '<p>b</p>';
  });
  expect(await dialog(page, 'B').evaluate((el: HTMLElement) => el.offsetWidth)).toBe(720);
  await bar(page).getByRole('button', { name: 'A', exact: true }).click();
  expect(await dialog(page, 'A').evaluate((el: HTMLElement) => el.offsetWidth)).toBe(720);
  await expect(content(page)).toHaveCSS('padding-top', '20px');
});

test('the host sets the padding for every window', async ({ page }) => {
  await page.evaluate(() => (document.querySelector('modal-dock') as HTMLElement).style.setProperty('--modal-dock-padding', '8px'));
  await openWindow(page, 'A', '<p>a</p>');
  await expect(content(page)).toHaveCSS('padding-top', '8px');
});

test('the host replaces icons; the rest keep the defaults', async ({ page }) => {
  await page.evaluate(() => {
    (document.querySelector('modal-dock') as any).icons = { close: '<svg data-icon="custom-close" viewBox="0 0 16 16"></svg>' };
  });
  await openWindow(page, 'A', '<p>a</p>');
  await openWindow(page, 'B', '<p>b</p>');
  const icons = await page.evaluate(() =>
    [...document.querySelector('modal-dock')!.shadowRoot!.querySelectorAll('button[aria-label^="Close"], button[aria-label="Minimize"]')].map(
      (b) => `${b.getAttribute('aria-label')}:${b.querySelector('svg')?.getAttribute('data-icon') ?? 'default'}`
    )
  );
  expect(icons).toEqual(['Minimize:default', 'Close:custom-close', 'Close A:custom-close']);
});

test('Esc while composing text (IME) does not minimize', async ({ page }) => {
  await openWindow(page, 'A', '<label>Name <input></label>');
  await content(page).getByLabel('Name').evaluate((input) =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, composed: true }))
  );
  await expect(dialog(page, 'A')).toBeVisible();
});

test('a cancelled minimize animation raises no unhandled error', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await openWindow(page, 'A', '<p>a</p>');
  await page.evaluate(() => {
    const dock = document.querySelector('modal-dock')!;
    (window as any).wins.A.minimize();
    dock.shadowRoot!.querySelector('.ghost')?.getAnimations().forEach((a) => a.cancel());
  });
  await page.waitForTimeout(300);
  expect(errors).toEqual([]);
});

test('closing an entry from the bar moves focus to the next entry', async ({ page }) => {
  await page.getByRole('button', { name: 'How it works' }).focus(); // A's opener
  await openWindow(page, 'A', '<p>a</p>');
  await openWindow(page, 'B', '<p>b</p>');
  await dialog(page, 'B').getByRole('button', { name: 'Minimize' }).click();
  await bar(page).getByRole('button', { name: 'Close A' }).focus();
  await page.keyboard.press('Enter');
  await expect(bar(page).getByRole('button', { name: 'B', exact: true })).toBeFocused();
});

test.describe('blocking', () => {
  const insideDock = (page: Page) =>
    page.evaluate(() => {
      const dock = document.querySelector('modal-dock')!;
      const active = document.activeElement;
      return active === dock || dock.contains(active);
    });

  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => document.querySelector('modal-dock')!.setAttribute('blocking', ''));
  });

  test('the backdrop stops clicks on the page and the window is modal', async ({ page }) => {
    const target = page.getByRole('button', { name: 'How it works' });
    await target.evaluate((el) => el.addEventListener('click', () => ((window as any).pageClicked = true)));
    await openWindow(page, 'A', '<p>a</p>');
    await expect(dialog(page, 'A')).toHaveAttribute('aria-modal', 'true');
    const box = (await target.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    // The point is outside the window: only the backdrop is in the way.
    const frame = (await dialog(page, 'A').boundingBox())!;
    expect(x < frame.x || x > frame.x + frame.width || y < frame.y || y > frame.y + frame.height).toBe(true);
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [x, y])).toBe('MODAL-DOCK');
    await page.mouse.click(x, y);
    expect(await page.evaluate(() => (window as any).pageClicked ?? false)).toBe(false);
  });

  test('clicking the backdrop does nothing', async ({ page }) => {
    await openWindow(page, 'A', '<label>Name <input></label>');
    await content(page).getByLabel('Name').focus();
    await page.evaluate(() => document.addEventListener('click', () => ((window as any).documentClicks = ((window as any).documentClicks ?? 0) + 1)));
    await page.mouse.click(4, 4);
    expect(await page.evaluate(() => (window as any).documentClicks ?? 0)).toBe(0);
    await expect(dialog(page, 'A')).toBeVisible();
    await expect(content(page).getByLabel('Name')).toBeFocused();
  });

  test('the bar stays usable, and the page is free once every window is minimized', async ({ page }) => {
    await openWindow(page, 'A', '<p>a</p>');
    await openWindow(page, 'B', '<p>b</p>');
    await bar(page).getByRole('button', { name: 'A', exact: true }).click();
    await expect(dialog(page, 'A')).toBeVisible();
    const hit = () => page.evaluate(() => document.elementFromPoint(4, 4)?.tagName ?? null);
    expect(await hit()).toBe('MODAL-DOCK');
    await dialog(page, 'A').getByRole('button', { name: 'Minimize' }).click();
    expect(await hit()).not.toBe('MODAL-DOCK');
  });

  test('the page behind does not scroll and a maximized window fills the whole browser', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 500 });
    await openWindow(page, 'A', '<p>a</p>');
    await page.mouse.move(500, 250);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await dialog(page, 'A').getByRole('button', { name: 'Maximize' }).click();
    const width = await dialog(page, 'A').evaluate((el) => el.getBoundingClientRect().width);
    expect(width).toBe(1000);
  });

  test('the page scrolls again once every window is minimized, from where it was', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 500 });
    await page.evaluate(() => scrollTo(0, 120));
    await openWindow(page, 'A', '<p>a</p>');
    expect(await page.evaluate(() => scrollY)).toBe(120);
    await dialog(page, 'A').getByRole('button', { name: 'Minimize' }).click();
    await page.mouse.move(500, 200);
    await page.mouse.wheel(0, 100);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(120);
  });

  /** The focused element's label, looking into the dock's shadow root and the content's. */
  const focused = (page: Page) =>
    page.evaluate(() => {
      let el: Element | null = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return el?.getAttribute('aria-label') ?? el?.id ?? el?.tagName ?? null;
    });
  const countPageFocus = (page: Page) =>
    page.evaluate(() => {
      const dock = document.querySelector('modal-dock')!;
      (window as any).pageFocus = 0;
      document.addEventListener('focusin', (e) => {
        if (e.target !== dock && !dock.contains(e.target as Node)) (window as any).pageFocus++;
      }, true);
    });

  test('Tab wraps from the last bar entry to Minimize and back, never touching the page', async ({ page }) => {
    await openWindow(page, 'A', '<p>a</p>');
    await openWindow(page, 'B', '<label>Name <input></label><button>Save</button>');
    await countPageFocus(page);
    await bar(page).getByRole('button', { name: 'Close A' }).focus();
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe('Minimize');
    await page.keyboard.press('Shift+Tab');
    expect(await focused(page)).toBe('Close A');
    for (let i = 0; i < 8; i++) await page.keyboard.press('Tab');
    for (let i = 0; i < 8; i++) await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => (window as any).pageFocus)).toBe(0);
  });

  test('with an empty bar, Tab wraps from the last element inside a shadow root', async ({ page }) => {
    await openWindow(page, 'A');
    await page.evaluate(() => {
      const host = document.createElement('div');
      host.attachShadow({ mode: 'open' }).innerHTML = '<input id="deep" aria-label="Deep">';
      (window as any).wins.A.element.append(host);
    });
    await countPageFocus(page);
    await page.evaluate(() => (document.querySelector('modal-dock > [slot="active"] div')!.shadowRoot!.getElementById('deep') as HTMLElement).focus());
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe('Minimize');
    await page.keyboard.press('Shift+Tab');
    expect(await focused(page)).toBe('Deep');
    expect(await page.evaluate(() => (window as any).pageFocus)).toBe(0);
  });

  test('content that handles Tab itself keeps the key', async ({ page }) => {
    await openWindow(page, 'A', '<textarea aria-label="Code"></textarea>');
    await content(page).getByLabel('Code').evaluate((area) =>
      area.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key === 'Tab') e.preventDefault();
      })
    );
    await content(page).getByLabel('Code').focus();
    await page.keyboard.press('Tab');
    await expect(content(page).getByLabel('Code')).toBeFocused();
  });

  test('focus moved to the page by a click goes back where it was in the window', async ({ page }) => {
    await openWindow(page, 'A', '<label>Name <input></label><button>Save</button>');
    await content(page).getByLabel('Name').focus();
    await page.keyboard.press('Shift+Tab'); // an old Shift+Tab must not decide where a later click lands
    await content(page).getByLabel('Name').click();
    // A toast above the backdrop, or any script, takes focus without a Tab key.
    await page.getByRole('button', { name: 'How it works' }).evaluate((el: HTMLElement) => el.focus());
    await expect(content(page).getByLabel('Name')).toBeFocused();
  });


});
