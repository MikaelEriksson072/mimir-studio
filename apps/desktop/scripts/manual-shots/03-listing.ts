/* The pictures of docs/manual/03-listing.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import type { Locator, Page } from '@playwright/test';
import { goTo, listing, type Shot } from '../manual-shots';

/** the listing's line of code at `adr` (4 hex digits) */
const insAt = (page: Page, adr: string): Locator => listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) });
/** the listing's line of the label `name` */
const labelRow = (page: Page, name: string): Locator => listing(page).locator('.row.k-lbl', { has: page.locator('.syn-label', { hasText: new RegExp(`^${name}:$`) }) });
const tip = (page: Page): Locator => page.getByRole('tooltip');
const refs = (page: Page): Locator => page.getByRole('dialog', { name: /^References to / });
const refCell = (page: Page, n: number): Locator => refs(page).locator('tbody tr').last().locator('td').nth(n);
const patch = (page: Page): Locator => page.getByRole('dialog', { name: /^Patch / });
const menuItem = (page: Page, name: string | RegExp): Locator => page.getByRole('menuitem', { name, exact: typeof name === 'string' }).first();

export const SHOTS: Shot[] = [
  {
    name: 'listing-anatomy',
    setup: async ({ page }) => { await goTo(page, '0810'); },
    area: page => [page.locator('.main-tabs'), insAt(page, '0830')],
    callouts: [
      page => page.locator('.tab-tools'),
      page => page.locator('.welcome-line'),
      { at: page => listing(page).locator('.row.hdr', { hasText: '$0810' }).locator('.hdr-chip'), place: 'top' },
      { at: page => insAt(page, '0815').locator('.gut'), place: 'right' },
      { at: page => insAt(page, '081e').locator('.off'), place: 'top' },
      { at: page => insAt(page, '0825').locator('.adr'), place: 'top' },
      { at: page => insAt(page, '082d').locator('.hex'), place: 'top' },
      { at: page => insAt(page, '0810').locator('.syn-hw'), place: 'top' },
      page => page.getByRole('button', { name: 'Listing view' }),
    ],
  },
  {
    name: 'listing-register-hover',
    keepPointer: true,
    setup: async ({ page }) => {
      await goTo(page, '0851');
      await insAt(page, '0851').locator('.syn-hw', { hasText: 'VIC_SCREEN_CTRL1' }).hover();
      await tip(page).waitFor();
      await page.waitForTimeout(300);
    },
    area: page => [tip(page), insAt(page, '084a')],
    callouts: [
      { at: page => tip(page).locator('.hw-card-head'), place: 'left' },
      { at: page => tip(page).locator('.hw-card-value'), place: 'left' },
      { at: page => tip(page).locator('thead th').nth(0), place: 'left' },
      { at: page => tip(page).locator('thead th').nth(2), place: 'top' },
      { at: page => tip(page).locator('thead th').nth(3), place: 'top' },
    ],
  },
  {
    name: 'listing-references',
    setup: async ({ page }) => {
      await goTo(page, 'irq_top');
      await labelRow(page, 'irq_top').locator('.syn-label').click();
      await refs(page).waitFor();
      await page.waitForTimeout(300);
    },
    area: page => [listing(page).locator('.row.hdr', { hasText: 'irq_top' }), refs(page), insAt(page, '0951')],
    callouts: [
      { at: page => refs(page).locator('.xref-pop-head'), place: 'top' },
      { at: page => refs(page).getByRole('button', { name: 'Show in the Cross-references tab' }), place: 'top' },
      { at: page => refs(page).getByRole('button', { name: 'Close the references' }), place: 'top' },
      { at: page => refCell(page, 0), place: 'bottom' },
      { at: page => refCell(page, 1), place: 'bottom' },
      { at: page => refCell(page, 2), place: 'bottom' },
      { at: page => refCell(page, 3), place: 'bottom' },
    ],
  },
  {
    name: 'listing-patch',
    setup: async ({ page }) => {
      await goTo(page, '0851');
      await page.keyboard.press('Shift+ArrowUp');
      await page.keyboard.press('p');
      await patch(page).waitFor();
      await page.waitForTimeout(300);
      await page.keyboard.type('lda #$0b');
      await page.waitForTimeout(500);
    },
    area: page => patch(page),
    callouts: [
      page => patch(page).locator('#patch-name'),
      page => patch(page).locator('#patch-fill'),
      page => patch(page).locator('.pe-gutter'),
      page => patch(page).locator('.pe-was'),
      { at: page => patch(page).locator('label.check').nth(0), place: 'left' },
      { at: page => patch(page).locator('label.check').nth(1), place: 'left' },
      { at: page => patch(page).locator('.patch-sum'), place: 'left' },
      page => patch(page).getByRole('button', { name: 'Apply patch' }),
    ],
  },
  {
    name: 'listing-context-menu',
    keepPointer: true,
    size: [1480, 1100],
    setup: async ({ page }) => {
      await goTo(page, 'loop_0951');
      await insAt(page, '0951').click({ button: 'right', position: { x: 330, y: 10 } });
      await menuItem(page, 'Block').hover();
      await page.waitForTimeout(400);
    },
    area: page => [labelRow(page, 'loop_0951').locator('.src'), page.getByRole('menu').first(), page.getByRole('menu', { name: 'Block' })],
    callouts: [
      { at: page => menuItem(page, /^Rename loop_0951/), place: 'left' },
      { at: page => menuItem(page, /^Comment at the end of the line/), place: 'left' },
      { at: page => menuItem(page, 'Insert above'), place: 'left' },
      { at: page => menuItem(page, /^Add bookmark/), place: 'left' },
      { at: page => menuItem(page, 'Mark from here as'), place: 'left' },
      { at: page => menuItem(page, 'Block'), place: 'left' },
      { at: page => menuItem(page, 'Program'), place: 'left' },
      { at: page => menuItem(page, /^Show cross-references/), place: 'left' },
    ],
  },
];
