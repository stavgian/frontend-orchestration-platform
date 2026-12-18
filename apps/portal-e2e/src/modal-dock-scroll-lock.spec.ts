import { test, expect, Page } from '@playwright/test';

// The portal's dock blocks the page. Headless Chromium hides scrollbars by default; showing
// them lets this test check the padding that keeps the page still while it is locked.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

const openWindow = (page: Page, title: string, html: string) =>
  page.evaluate(
    ([title, html]) => {
      const win = (document.querySelector('modal-dock') as any).open({ title });
      win.element.innerHTML = html;
    },
    [title, html] as const
  );
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => customElements.get('modal-dock'));
  await expect(page.locator('modal-dock')).toHaveAttribute('blocking', '');
});

test('the scroll lock pads for the scrollbar and puts the page back exactly', async ({ page, browserName }) => {
  await page.evaluate(() => (document.documentElement.style.paddingRight = '3px'));
  const gap = await page.evaluate(() => innerWidth - document.documentElement.clientWidth);
  // Headless Chromium can show a classic scrollbar (see test.use above); other engines here use overlay ones.
  if (browserName === 'chromium') expect(gap).toBeGreaterThan(0);
  const html = () => page.evaluate(() => [document.documentElement.style.overflow, getComputedStyle(document.documentElement).paddingRight]);
  await openWindow(page, 'A', '<p>a</p>');
  expect(await html()).toEqual(['hidden', `${3 + gap}px`]);
  await dialog(page, 'A').getByRole('button', { name: 'Maximize' }).click();
  const [frameWidth, viewport] = await dialog(page, 'A').evaluate((el: HTMLElement) => [el.offsetWidth, innerWidth]);
  expect(frameWidth).toBe(viewport);
  // Turning blocking off while a window is open unlocks; on again locks.
  await page.evaluate(() => document.querySelector('modal-dock')!.removeAttribute('blocking'));
  expect(await html()).toEqual(['', '3px']);
  await page.evaluate(() => document.querySelector('modal-dock')!.setAttribute('blocking', ''));
  expect(await html()).toEqual(['hidden', `${3 + gap}px`]);
  // Taking the dock off the page unlocks; putting it back locks again.
  await page.evaluate(() => {
    const dock = document.querySelector('modal-dock')!;
    (window as any).dockHome = [dock.parentNode, dock];
    dock.remove();
  });
  expect(await html()).toEqual(['', '3px']);
  await page.evaluate(() => {
    const [parent, dock] = (window as any).dockHome;
    parent.append(dock);
  });
  expect(await html()).toEqual(['hidden', `${3 + gap}px`]);
});
