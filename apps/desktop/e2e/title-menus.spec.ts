/* The title bar's menu row (spec 14.1, Menyraden): the project's button, then File, View, Tools and Help, each as the
 * mode has it (a re-assembled program's, an Assembler project's). Each thing is in one menu only (Save was in both the
 * project's menu and File); the pointer on another button of the row while a menu is open opens that one, and ← and →
 * go along the row. */
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stubDialogs } from './helpers';

const ROW = ['File', 'View', 'Tools', 'Help'] as const;
const menuButton = (page: Page, name: typeof ROW[number]) => page.getByRole('navigation', { name: 'Menus' }).getByRole('button', { name, exact: true });
/** the items of the menu open now (not its submenus), as their names read: the item's own words, without its key */
const items = async (page: Page): Promise<string[]> => {
  const menu = page.getByRole('menu').first();
  await expect(menu).toBeVisible();
  return menu.locator('.ctx-item .ctx-label').allTextContents();
};
/** what the open menu is: its button's name, or "project" */
const openNow = (page: Page) => page.evaluate(() => document.querySelector('.tb-menu.open')?.textContent ?? (document.querySelector('.proj-chip[aria-expanded="true"]') ? 'project' : 'none'));
/** the items of each menu of the row, the project's first */
async function everyMenu(page: Page, chip: string): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  await page.getByRole('button', { name: chip }).click();
  out.project = await items(page);
  for (const m of ROW) { await menuButton(page, m).click(); out[m] = await items(page); }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  return out;
}
/** no item is in two menus of the row */
const once = (menus: Record<string, string[]>) => {
  const seen = new Map<string, string>();
  for (const [m, list] of Object.entries(menus)) for (const l of list) {
    expect(seen.get(l), `"${l}" is in ${seen.get(l)} and in ${m}`).toBeUndefined();
    seen.set(l, m);
  }
};

test('the menu row of a re-assembled program: File, View, Tools, Help, each thing in one of them', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'No project' })).toBeVisible();
  for (const m of ROW) await expect(menuButton(page, m)).toBeVisible();

  await test.step('the project\'s menu switches the project, File has what goes in and out and saving, nothing twice', async () => {
    const menus = await everyMenu(page, 'No project');
    expect(menus.project).toEqual(['Open project…', 'Start screen']);
    expect(menus.File).toEqual(expect.arrayContaining(['Smart attach…', 'Open PRG files…', 'Mount disk images (D64, G64)…', 'Insert tape images (TAP, T64)…', 'Continue in the Assembler…', 'Save: create a project from this work…', 'Save a copy of the project file…']));
    expect(Object.values(menus).flat().filter(l => /^Save( project|:)/.test(l))).toEqual(['Save: create a project from this work…']);
    expect(menus.Tools).toEqual(expect.arrayContaining(['Settings…', 'Settings page', 'Command palette', 'Files: the file manager', 'Convert…', 'C64 Ultimate…', 'Terminal in the project folder', 'Build templates…']));
    expect(menus.Help).toEqual(expect.arrayContaining(['User manual', 'User manual: a part', 'Keyboard shortcuts', 'Scripting guide', 'The listing\'s keys', 'Technical specification (SPEC.md)']));
    once(menus);
  });

  await test.step('a menu open, the pointer on another button opens that one; ← and → go along the row and round it', async () => {
    await menuButton(page, 'File').click();
    await menuButton(page, 'Tools').hover();
    await expect.poll(() => openNow(page)).toBe('Tools');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => openNow(page)).toBe('Help');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => openNow(page)).toBe('project');
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => openNow(page)).toBe('Help');
    // a click on its own button closes it, and the pointer on another opens nothing then
    await menuButton(page, 'Help').click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await menuButton(page, 'View').hover();
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  await test.step('View shows a tab, a view of the side panel and a tab of the bottom panel, the one shown ticked', async () => {
    await menuButton(page, 'View').click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitemcheckbox', { name: 'Listing', exact: true })).toBeChecked();
    await menu.getByRole('menuitemcheckbox', { name: 'Memory', exact: true }).click();
    await expect(page.locator('.main-tabs').getByRole('tab', { name: 'Memory' })).toHaveAttribute('aria-selected', 'true');
    await menuButton(page, 'View').click();
    await expect(menu.getByRole('menuitemcheckbox', { name: 'Memory', exact: true })).toBeChecked();
    await menu.getByRole('menuitemcheckbox', { name: 'Cross-references' }).click();
    await expect(page.getByRole('tab', { name: /^Cross-references/ })).toHaveAttribute('aria-selected', 'true');
    await menuButton(page, 'View').click();
    await menu.getByRole('menuitemcheckbox', { name: 'Symbols', exact: true }).click();
    await expect(page.locator('.activity').getByRole('button', { name: 'Symbols', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  await test.step('Tools opens Settings at a page; its pages are the ones Settings has', async () => {
    await menuButton(page, 'Tools').click();
    await page.getByRole('menuitem', { name: 'Settings page' }).click();
    const pages = page.getByRole('menu', { name: 'Settings page' });
    const listed = await pages.locator('.ctx-label').allTextContents();
    await pages.getByRole('menuitem', { name: 'Toolchain: MCP' }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect(settings.getByRole('tab', { name: 'MCP' })).toHaveAttribute('aria-selected', 'true');
    // the same pages, in the same order, under the same groups
    const tabs = await settings.locator('.set-tab > span:first-child').allTextContents();
    const groups = await settings.locator('.set-group, .set-tab > span:first-child').evaluateAll(els => {
      let g = ''; return els.flatMap(e => e.classList.contains('set-group') ? (g = e.textContent ?? '', []) : [`${g}: ${e.textContent}`]);
    });
    expect(listed).toEqual(groups);
    expect(tabs).not.toContain('Assembler project');
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
  });

  await test.step('Help opens a part of the user manual, and the scripting guide in its tab', async () => {
    await menuButton(page, 'Help').click();
    await page.getByRole('menuitem', { name: 'User manual: a part' }).click();
    await page.getByRole('menu', { name: 'User manual: a part' }).getByRole('menuitem', { name: '8. Debugging in Mimir\'s C64' }).click();
    const manual = page.getByRole('complementary', { name: 'User manual' });
    await expect(manual.locator('#m08')).toBeInViewport();
    await menuButton(page, 'Help').click();
    await page.getByRole('menuitem', { name: 'Scripting guide in a tab of its own' }).click();
    await expect(page.getByRole('tab', { name: 'Scripting guide' })).toHaveAttribute('aria-selected', 'true');
  });

  await test.step('the menu beside Build & Run has no editor or terminal: they are icons beside it, and in Tools', async () => {
    await page.getByRole('button', { name: 'Build, verify and export' }).click();
    const list = await items(page);
    expect(list.filter(l => /^Open the export in|terminal/i.test(l))).toEqual([]);
    await page.keyboard.press('Escape');
  });
});

test.describe('in an Assembler project', () => {
  test.use({ start: 'none' });

  test('the menu row of an Assembler project: its File, View, Tools and Help, and the projects opened last', async ({ workDir: work, app, page }) => {
    /** a new Assembler project in the test's folder */
    const make = async (name: string) => {
      await page.getByRole('button', { name: 'Assembler…' }).click();
      await page.getByRole('button', { name: 'New…' }).click();
      const form = page.getByRole('form', { name: 'New Assembler project' });
      await form.getByRole('textbox').fill(name);
      await stubDialogs(app, { open: [work] });
      await form.getByRole('button', { name: 'Change…' }).click();
      await expect(form).toContainText(join(work, name));
      await form.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByRole('button', { name: `Project ${name}` })).toBeVisible();
      await page.locator('.scr-editor .view-lines').waitFor();
    };
    await make('one');
    await page.getByRole('button', { name: 'Project one' }).click();
    await page.getByRole('menuitem', { name: 'Close the project (start screen)' }).click();
    await expect(page.getByRole('button', { name: 'New project…' })).toBeVisible();
    await make('two');

    await test.step('each menu as an Assembler project has it, nothing twice', async () => {
      const menus = await everyMenu(page, 'Project two');
      expect(menus.project).toEqual(['Show the project folder', 'one', 'Open project…', 'Close the project (start screen)']);
      expect(menus.File).toEqual(['Mount disk images (D64, G64)…', 'Insert tape images (TAP, T64)…',
        'Export to a disk image: the program and the project\'s files on a D64 or D81…', 'Release: a disk image, a tape, a cartridge or a PRG, packed or not…', 'Write build.bat and build.sh beside the main file',
        'Save project', 'Save a copy of the project file…']);
      expect(menus.View).toEqual(expect.arrayContaining(['Assembler', 'Graphics', 'Memory', 'KERNAL', 'Zero page', 'Show the Assembler\'s output']));
      expect(menus.View).not.toContain('Listing');
      expect(menus.Tools).toEqual(expect.arrayContaining(['Convert…', 'Templates: ready-made code to add to the project…', 'Macro and code libraries']));
      expect(menus.Tools.filter(l => /^Open the export|Analysis overview|Build templates/.test(l))).toEqual([]);
      expect(menus.Help).not.toContain('The listing\'s keys');
      once(menus);
    });

    await test.step('View opens a tab of the Assembler\'s output', async () => {
      await menuButton(page, 'View').click();
      await page.getByRole('menuitemcheckbox', { name: 'KERNAL', exact: true }).click();
      await expect(page.getByRole('tablist', { name: 'Output of the Assembler' }).getByRole('tab', { name: /^KERNAL/ })).toHaveAttribute('aria-selected', 'true');
      await menuButton(page, 'View').click();
      await expect(page.getByRole('menuitemcheckbox', { name: 'KERNAL', exact: true })).toBeChecked();
      await page.keyboard.press('Escape');
    });

    await test.step('Settings\' pages are an Assembler project\'s', async () => {
      await menuButton(page, 'Tools').click();
      await page.getByRole('menuitem', { name: 'Settings page' }).click();
      const pages = await page.getByRole('menu', { name: 'Settings page' }).locator('.ctx-label').allTextContents();
      expect(pages).toContain('Project: Assembler project');
      expect(pages).not.toContain('Project: Analysis');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    });

    await test.step('a project opened last opens from the project\'s menu', async () => {
      await page.getByRole('button', { name: 'Project two' }).click();
      await page.getByRole('menuitem', { name: 'one', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Project one' })).toBeVisible();
      await expect(page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' })).toHaveAttribute('aria-selected', 'true');
    });
  });
});
