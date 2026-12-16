/* The pictures of docs/manual/04-side-panel-inspector.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import type { Locator, Page } from '@playwright/test';
import { button, goTo, openSection, type Shot } from '../manual-shots';

const side = (page: Page): Locator => page.locator('.sidebar').first();
const section = (page: Page, name: string): Locator => page.getByRole('region', { name, exact: true });
/** the Blocks view's folder of `label` */
const folder = (page: Page, label: string): Locator => side(page).getByRole('button', { name: new RegExp(`^${label.replace(/[()]/g, '\\$&')} \\d+$`) });
const insp = (page: Page): Locator => page.locator('.inspector');
const panels = (page: Page): Locator => page.getByRole('region', { name: 'Panels' });

export const SHOTS: Shot[] = [
  {
    name: 'side-explorer',
    setup: async ({ page }) => {
      await button(page, 'Explorer').click();
      await page.waitForTimeout(300);
      for (const s of ['Files', 'Program start', 'Memory map']) await openSection(page, s);
      await page.waitForTimeout(300);
    },
    area: page => [page.getByRole('navigation', { name: 'Views' }), side(page)],
    pad: 4,
    callouts: [
      page => page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Explorer' }),
      page => section(page, 'Files').locator('.sec-toggle'),
      { at: page => section(page, 'Files').getByRole('button', { name: 'Demo', exact: true }), place: 'top' },
      { at: page => section(page, 'Files').getByRole('button', { name: 'Add PRG to this project' }), place: 'bottom' },
      page => section(page, 'Files').locator('.file-row').first(),
      page => section(page, 'Program start'),
      page => section(page, 'Memory map'),
      page => page.getByRole('group', { name: 'Sections with nothing in them' }),
      page => button(page, 'Collapse side panel'),
    ],
  },
  {
    name: 'side-blocks',
    size: [1480, 1100],
    storage: { 'kr.autoMerge': 'false' },
    setup: async ({ page }) => {
      await goTo(page, 'txt_0f51');
      await page.keyboard.press('t');
      await page.waitForTimeout(800);
      await button(page, 'Blocks').click();
      await page.waitForTimeout(300);
      for (const f of ['Sprites', 'Music (SID)', 'Text']) await folder(page, f).click();
      await page.waitForTimeout(300);
    },
    area: page => [side(page).locator('.side-title'), folder(page, 'Fill')],
    callouts: [
      page => side(page).getByRole('button', { name: 'Open every block folder' }),
      { at: page => side(page).getByRole('textbox', { name: 'Filter blocks' }), place: 'left' },
      page => folder(page, 'Text'),
      page => side(page).getByRole('button', { name: /^spr_2000 / }),
      { at: page => side(page).locator('.blk-type').first(), place: 'left' },
      { at: page => side(page).getByRole('button', { name: /^Play .* in VICE$/ }), place: 'left' },
    ],
  },
  {
    name: 'insp-block',
    size: [1480, 1500],
    setup: async ({ page }) => { await goTo(page, 'spr_2000'); },
    area: page => [page.getByRole('button', { name: 'Fold in the inspector' }), insp(page)],
    pad: 14,
    callouts: [
      page => insp(page).getByRole('group', { name: 'Heatmap mode' }),
      { at: page => insp(page).locator('.insp-sec .sec-head .pill').first(), place: 'left' },
      { at: page => insp(page).locator('dt:text-is("Why") + dd'), place: 'left' },
      { at: page => insp(page).locator('label.field', { hasText: /^Type/ }).first(), place: 'left' },
      { at: page => insp(page).locator('.sprite-count'), place: 'left' },
      { at: page => insp(page).locator('label.check', { hasText: 'Include in the build' }), place: 'left' },
      { at: page => insp(page).locator('.merge-row').first(), place: 'left' },
      { at: page => insp(page).locator('label.field', { hasText: /^Label/ }), place: 'left' },
      page => insp(page).getByRole('group', { name: 'Preview as' }),
    ],
  },
  {
    name: 'side-bottom-panel',
    setup: async ({ page }) => {
      await goTo(page, 'irq_top');
      await page.keyboard.press('x');
      await page.waitForTimeout(400);
    },
    area: page => [panels(page).getByRole('tablist'), panels(page).locator('.xref-out')],
    pad: 14,
    callouts: [
      { at: page => panels(page).getByRole('tablist'), place: 'bl' },
      { at: page => panels(page).getByRole('tab', { name: /^Problems/ }), place: 'bottom' },
      { at: page => panels(page).getByRole('tab', { name: /^Cross-references/ }), place: 'bottom' },
      { at: page => panels(page).locator('.xref-head'), place: 'left' },
      { at: page => panels(page).locator('.xref thead th').nth(0), place: 'left' },
      { at: page => panels(page).locator('.xref thead th').nth(1), place: 'left' },
      { at: page => panels(page).locator('.xref-out'), place: 'left' },
      { at: page => panels(page).getByRole('button', { name: 'Collapse panel' }), place: 'bottom' },
    ],
  },
];
