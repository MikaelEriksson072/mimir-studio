/* The pictures of docs/manual/12-file-manager.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import { copyFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { fixture, maskPaths, type Ctx, type Shot } from '../manual-shots';

const win = (page: Page): Locator => page.getByRole('dialog', { name: 'Files', exact: true });
const side = (page: Page, which: 'Left' | 'Right'): Locator => win(page).getByRole('region', { name: `${which} side` });
const files = (page: Page, which: 'Left' | 'Right'): Locator => win(page).getByRole('listbox', { name: `${which} side files` });
const row = (page: Page, which: 'Left' | 'Right', name: string): Locator => files(page, which).getByRole('option', { name, exact: true });
const art = (page: Page): Locator => win(page).getByLabel('The directory of mimir-demo.d64', { exact: true });
const pack = (page: Page): Locator => win(page).getByRole('dialog', { name: 'Pack with Brokkr' });
const command = (page: Page, name: string | RegExp): Locator => win(page).getByRole('toolbar', { name: 'File commands' }).getByRole('button', { name });

/** the work folder holds a few of the fixtures' programs and the demo disk (put there before the app starts) */
const PROGRAMS = ['loader-demo.prg', 'moved-demo.prg', 'packed-demo.prg', 'raster-demo.prg', 'sample-demo.prg'];
const prepare = ({ work }: { work: string }): void => {
  for (const f of PROGRAMS) copyFileSync(fixture('prg', f), join(work, f));
  copyFileSync(fixture('d64', 'mimir-demo.d64'), join(work, 'mimir-demo.d64'));
};

/** Files in the title bar */
async function openFiles(page: Page): Promise<void> {
  await page.locator('.titlebar').getByRole('button', { name: 'Files', exact: true }).click();
  await win(page).waitFor();
  await page.waitForTimeout(500);
}

/** a side sent to a folder by its path (Go to a path) */
async function goTo(page: Page, which: 'Left' | 'Right', path: string): Promise<void> {
  await side(page, which).getByRole('button', { name: 'Go to a path' }).click();
  const ask = win(page).getByRole('dialog', { name: 'Go to a folder' });
  await ask.getByRole('textbox').fill(path);
  await ask.getByRole('button', { name: 'Go', exact: true }).click();
  await ask.waitFor({ state: 'hidden' });
  await page.waitForTimeout(400);
}

/** a side gone into the demo disk of the work folder */
async function intoDisk(page: Page, which: 'Left' | 'Right', work: string): Promise<void> {
  await goTo(page, which, work);
  await row(page, which, 'mimir-demo.d64').dblclick();
  await side(page, which).getByRole('navigation').getByText('mimir-demo.d64').waitFor();
  await page.waitForTimeout(400);
}

/** the breadcrumbs of the temp work folder shown as a user's own folder (C: › Users › you › Documents › Mimir), and the
 *  rest of its path in the page as maskPaths has it */
async function maskFolder(ctx: Ctx): Promise<void> {
  await ctx.page.evaluate(work => {
    for (const nav of document.querySelectorAll('.fm-crumbs')) {
      const spans = [...nav.children] as HTMLElement[];
      const at = spans.findIndex(s => s.querySelector('button')?.title === work);
      if (at < 0) continue;
      const parts = ['C:', 'Users', 'you', 'Documents', 'Mimir'];
      for (let k = 0; k <= at; k++) {
        const b = spans[k].querySelector('button');
        if (k < parts.length - 1 && b) b.textContent = parts[k];
        else if (k === at && b) b.textContent = parts[parts.length - 1];
        else spans[k].remove();
      }
    }
    // (the folder's own name, as the Pack dialog says where it writes)
    const base = work.split(/[\\/]/).pop() ?? work;
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeValue?.includes(base) && !n.nodeValue.includes(work)) n.nodeValue = n.nodeValue.split(base).join('Mimir');
  }, ctx.work);
  await maskPaths(ctx);
}

export const SHOTS: Shot[] = [
  {
    name: 'files-window',
    start: 'empty',
    prepare,
    setup: async ctx => {
      const { page } = ctx;
      await openFiles(page);
      await goTo(page, 'Left', ctx.work);
      await intoDisk(page, 'Right', ctx.work);
      await row(page, 'Left', 'moved-demo.prg').click();
      await page.keyboard.press('Insert');
      await page.keyboard.press('Insert');
      await page.waitForTimeout(300);
      await maskFolder(ctx);
    },
    area: page => win(page),
    callouts: [
      page => win(page).getByRole('toolbar', { name: 'File commands' }),
      page => side(page, 'Left').getByRole('combobox', { name: 'Left side: go to' }),
      page => side(page, 'Left').getByRole('button', { name: 'Add this place to the favourites' }),
      page => side(page, 'Left').getByRole('textbox', { name: 'Filter the names' }),
      page => side(page, 'Right').getByRole('navigation', { name: 'Where this side is' }),
      page => side(page, 'Left').locator('.fm-cols'),
      page => win(page).getByRole('status', { name: 'Right side status' }),
      page => win(page).locator('.fm-keys'),
    ],
  },
  {
    name: 'files-dirart',
    start: 'empty',
    prepare,
    setup: async ctx => {
      const { page } = ctx;
      await openFiles(page);
      await goTo(page, 'Left', ctx.work);
      await intoDisk(page, 'Right', ctx.work);
      await files(page, 'Right').focus();
      await command(page, 'Edit directory…').click();
      await art(page).waitFor();
      await page.waitForTimeout(500);
      const entries = art(page).getByRole('listbox', { name: 'The directory\'s entries' });
      await art(page).getByRole('combobox', { name: 'Add a line' }).selectOption('round-top');
      await entries.getByRole('option').last().click();
      await art(page).getByRole('combobox', { name: 'Add a line' }).selectOption('round-bottom');
      await entries.getByRole('option', { name: 'Entry 1', exact: true }).click();
      await page.waitForTimeout(400);
      await maskFolder(ctx);
    },
    area: page => win(page),
    callouts: [
      page => art(page).locator('.da-screen'),
      page => art(page).getByRole('button', { name: '▲ Up' }),
      page => art(page).getByRole('combobox', { name: 'Add a line' }),
      page => art(page).getByRole('listbox', { name: 'The directory\'s entries' }),
      page => art(page).getByRole('textbox', { name: 'Text to add as lines' }),
      page => art(page).getByRole('group', { name: /: its \d+ bytes$/ }),
      page => art(page).getByRole('group', { name: 'PETSCII characters' }),
      page => art(page).getByRole('button', { name: 'Save to the disk' }),
    ],
  },
  {
    name: 'files-pack',
    start: 'empty',
    prepare: dirs => {
      prepare(dirs);
      // (a charset and a tune of their own, where raster-demo.prg leaves room: three programs that do not overlap)
      const table = (at: number, n: number) => Buffer.from([at & 0xff, at >> 8, ...Array.from({ length: n }, (_, i) => (i * 7 + 3) & 0xff)]);
      writeFileSync(join(dirs.work, 'charset.prg'), table(0x3800, 0x800));
      writeFileSync(join(dirs.work, 'music.prg'), table(0xc000, 0x900));
    },
    setup: async ctx => {
      const { page } = ctx;
      await openFiles(page);
      await goTo(page, 'Left', ctx.work);
      await intoDisk(page, 'Right', ctx.work);
      for (const name of ['raster-demo.prg', 'charset.prg', 'music.prg']) await row(page, 'Left', name).click({ modifiers: ['Control'] });
      await command(page, /^Pack…$/).click();
      await pack(page).getByLabel('What is made').selectOption('one');
      await page.waitForTimeout(600);
      await maskFolder(ctx);
    },
    area: page => pack(page),
    callouts: [
      page => pack(page).getByLabel('What is made'),
      page => pack(page).getByRole('list', { name: 'Order of the programs' }),
      page => pack(page).getByRole('button', { name: 'Order by load address' }),
      page => pack(page).getByLabel('Format'),
      page => pack(page).getByLabel('Effort'),
      page => pack(page).getByLabel('What it starts with'),
      page => pack(page).getByLabel('Where it is written'),
      page => pack(page).getByLabel('Name of the file written'),
    ],
  },
];
