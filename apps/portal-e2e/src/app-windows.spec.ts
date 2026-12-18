import { test, expect, Locator, Page } from '@playwright/test';

// Every department app opens a window from its page; Save publishes an event that
// other apps react to. Needs the MFE dev servers: `npm run serve:all`.

type AppRow = {
  tag: string;
  app: string;
  button: string;
  title: string;
  fill: (c: Locator) => Promise<void>;
  invalid: (c: Locator) => Promise<void>;
  toast: string;
  reaction: { tag: string; text: string };
  /** What the app's own page shows for the saved change. */
  own: string;
};

const CASE = 'CASE-2026-1082';

const APPS: AppRow[] = [
  {
    tag: 'js-mfe',
    app: 'Compliance',
    button: 'Open review',
    title: `Review ${CASE}`,
    fill: async (c) => {
      await c.getByLabel('Result').selectOption({ label: 'Needs review' });
      await c.getByLabel('Notes').fill('Signature missing');
    },
    invalid: async (c) => {
      await c.getByLabel('Result').selectOption({ label: 'Needs review' });
    },
    toast: 'Manual review: needs review',
    reaction: { tag: 'angular-mfe', text: 'Manual review: review' },
    own: 'Manual review',
  },
  {
    tag: 'react-mfe',
    app: 'Documents',
    button: 'New document',
    title: `New document ${CASE}`,
    fill: async (c) => {
      await c.getByLabel('Name').fill('Site photos.zip');
      await c.getByLabel('Type').selectOption('evidence');
    },
    invalid: async (c) => {
      await c.getByLabel('Type').selectOption('evidence');
    },
    toast: 'Added "Site photos.zip"',
    reaction: { tag: 'js-mfe', text: 'Document screening: Site photos.zip' },
    own: 'Site photos.zip',
  },
  {
    tag: 'vue-mfe',
    app: 'Finance',
    button: 'Log time',
    title: `Log time ${CASE}`,
    fill: async (c) => {
      await c.getByLabel('Hours').fill('2');
      await c.getByLabel('Description').fill('Draft settlement letter');
    },
    invalid: async (c) => {
      await c.getByLabel('Hours').fill('25');
      await c.getByLabel('Description').fill('Too many hours');
    },
    toast: 'Logged 2 h, 11.5 h billed in total',
    reaction: { tag: 'svelte-mfe', text: 'Invoice draft updated: 11.5 h' },
    own: '11.5 h billed',
  },
  {
    tag: 'lit-mfe',
    app: 'Risk',
    button: 'Reassess',
    title: `Reassess ${CASE}`,
    fill: async (c) => {
      await c.getByLabel('Score').fill('75');
      await c.getByLabel('Reason').fill('Counterparty insolvency filing');
    },
    invalid: async (c) => {
      await c.getByLabel('Score').fill('101');
      await c.getByLabel('Reason').fill('Off the scale');
    },
    toast: 'Risk score is now 75 (high)',
    reaction: { tag: 'angular-mfe', text: 'High (75)' },
    own: 'Counterparty insolvency filing',
  },
  {
    tag: 'angular-mfe',
    app: 'Legal',
    button: 'Draft advice',
    title: `Draft advice ${CASE}`,
    fill: async (c) => {
      await c.getByLabel('Advice').fill('Accept mediation; cap exposure at €40k');
    },
    invalid: async (c) => {
      await c.getByLabel('Advice').fill('   ');
    },
    toast: 'Advice saved for the client',
    reaction: { tag: 'svelte-mfe', text: 'Legal advice ready to share' },
    own: 'Accept mediation; cap exposure at €40k',
  },
  {
    tag: 'svelte-mfe',
    app: 'Client Relations',
    button: 'Log client call',
    title: `Log client call ${CASE}`,
    fill: async (c) => {
      await c.getByLabel('Summary').fill('Client agrees to mediation date');
    },
    invalid: async (c) => {
      await c.getByLabel('Summary').fill('   ');
    },
    toast: 'Client call logged: Client agrees to mediation date',
    reaction: { tag: 'angular-mfe', text: 'Client agrees to mediation date' },
    own: 'Call: Client agrees to mediation date',
  },
];

// Content is slotted: a light-DOM child of <modal-dock>, not a DOM descendant of the dialog.
const content = (page: Page) => page.locator('modal-dock > [slot="active"]');
const dialog = (page: Page, row: AppRow) => page.getByRole('dialog', { name: `${row.title} ${row.app}` });

const barEntry = (page: Page, row: AppRow) =>
  page.getByRole('navigation', { name: 'Minimized windows' }).getByRole('button', { name: `${row.title}, ${row.app}` });

/** The portal blocks the page behind an expanded window: minimize it, go to the case list, bring it back. */
async function leaveCase(page: Page, row: AppRow) {
  await dialog(page, row).getByRole('button', { name: 'Minimize' }).click();
  await page.getByRole('link', { name: /^All / }).click();
  await expect(page.locator(row.tag)).toHaveCount(0);
  await barEntry(page, row).last().click();
}

async function openFrom(page: Page, row: AppRow) {
  await page.goto(`/${CASE}`);
  await page.locator(row.tag).getByRole('button', { name: row.button, exact: true }).click();
  await expect(dialog(page, row)).toBeVisible();
}

for (const row of APPS) {
  test.describe(row.app, () => {
    test('shows its app and saves after its page is gone', async ({ page }) => {
      await openFrom(page, row);
      await expect(dialog(page, row)).toContainText(row.app);
      await row.fill(content(page));
      await leaveCase(page, row);
      await content(page).getByRole('button', { name: 'Save' }).click();
      await expect(dialog(page, row)).toHaveCount(0);
      await expect(page.getByText(row.toast).first()).toBeVisible();
    });

    test('a save made while its page is away shows when the user returns', async ({ page }) => {
      await openFrom(page, row);
      await row.fill(content(page));
      await leaveCase(page, row);
      await content(page).getByRole('button', { name: 'Save' }).click();
      await expect(dialog(page, row)).toHaveCount(0);
      await page.getByRole('link', { name: `Open case ${CASE}` }).click();
      await expect(page.locator(row.tag)).toContainText(row.own);
    });

    test('saving updates the apps that listen', async ({ page }) => {
      await openFrom(page, row);
      await row.fill(content(page));
      await content(page).getByRole('button', { name: 'Save' }).click();
      await expect(dialog(page, row)).toHaveCount(0);
      await expect(page.locator(row.reaction.tag)).toContainText(row.reaction.text);
    });

    test('✕ with unsaved changes asks first', async ({ page }) => {
      await openFrom(page, row);
      await row.fill(content(page));
      page.once('dialog', (d) => d.dismiss());
      await dialog(page, row).getByRole('button', { name: 'Close' }).click();
      await expect(dialog(page, row)).toBeVisible();
    });

    test('invalid input does not save', async ({ page }) => {
      await openFrom(page, row);
      await row.invalid(content(page));
      await content(page).getByRole('button', { name: 'Save' }).click();
      await expect(dialog(page, row)).toBeVisible();
      await expect(page.getByText(row.toast)).toHaveCount(0);
    });
  });
}

test('the portal blocks clicks on the page behind an expanded window', async ({ page }) => {
  const row = APPS[0];
  await openFrom(page, row);
  const box = (await page.getByRole('link', { name: /^All / }).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator(row.tag)).toHaveCount(1);
  await expect(dialog(page, row)).toBeVisible();
});

test('two windows from one app keep its connection until both close', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const row = APPS[0];
  await openFrom(page, row);
  await dialog(page, row).getByRole('button', { name: 'Minimize' }).click();
  await page.locator(row.tag).getByRole('button', { name: row.button, exact: true }).click();
  await leaveCase(page, row);
  // Two review windows: the second is expanded, the first is in the bar.
  await row.fill(content(page));
  await content(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(row.toast).first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Minimized windows' }).getByRole('button', { name: /^Close / }).click();
  await page.getByRole('link', { name: `Open case ${CASE}` }).click();
  await expect(page.locator(row.tag)).toContainText('Conflict check');
  expect(errors.filter((e) => /disconnected|modal-dock/.test(e))).toEqual([]);
});

test('the remaining window still saves after its sibling closes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const row = APPS[0];
  await openFrom(page, row);
  await dialog(page, row).getByRole('button', { name: 'Minimize' }).click();
  await page.locator(row.tag).getByRole('button', { name: row.button, exact: true }).click();
  await dialog(page, row).getByRole('button', { name: 'Close' }).click();
  await barEntry(page, row).click();
  await row.fill(content(page));
  await content(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(row.toast).first()).toBeVisible();
  expect(errors.filter((e) => /disconnected|modal-dock/.test(e))).toEqual([]);
});

test('an app that listens reacts once, after its page was left and opened again', async ({ page }) => {
  const row = APPS[1]; // Documents; Compliance reacts
  await page.goto(`/${CASE}`);
  for (let i = 0; i < 2; i++) {
    await page.getByRole('link', { name: /^All / }).click();
    await page.getByRole('link', { name: `Open case ${CASE}` }).click();
  }
  await page.locator(row.tag).getByRole('button', { name: row.button, exact: true }).click();
  await row.fill(content(page));
  await content(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.locator(row.reaction.tag).getByText(row.reaction.text)).toHaveCount(1);
});

test('Compliance does not save notes that are only spaces', async ({ page }) => {
  const row = APPS[0];
  await openFrom(page, row);
  await content(page).getByLabel('Notes').fill('   ');
  await content(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page, row)).toBeVisible();
});
