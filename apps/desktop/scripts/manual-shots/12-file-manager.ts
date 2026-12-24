/* The pictures of docs/manual/12-file-manager.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import { copyFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Locator, Page } from '@playwright/test';
import { fixture, maskPaths, type Ctx, type Shot } from '../manual-shots';

const win = (page: Page): Locator => page.getByRole('dialog', { name: 'Files', exact: true });
const side = (page: Page, which: 'Left' | 'Right'): Locator => win(page).getByRole('region', { name: `${which} side` });
const files = (page: Page, which: 'Left' | 'Right'): Locator => win(page).getByRole('listbox', { name: `${which} side files` });
const row = (page: Page, which: 'Left' | 'Right', name: string): Locator => files(page, which).getByRole('option', { name, exact: true });
const art = (page: Page): Locator => win(page).getByLabel('The directory of mimir-demo.d64', { exact: true });
const pack = (page: Page): Locator => win(page).getByRole('dialog', { name: 'Pack with Brokkr' });
const conv = (page: Page): Locator => win(page).getByRole('group', { name: 'Convert picture', exact: true });
const command = (page: Page, name: string | RegExp): Locator => win(page).getByRole('toolbar', { name: 'File commands' }).getByRole('button', { name });

/** the work folder holds a few of the fixtures' programs and the demo disk (put there before the app starts) */
const PROGRAMS = ['loader-demo.prg', 'moved-demo.prg', 'packed-demo.prg', 'raster-demo.prg', 'sample-demo.prg'];
const prepare = ({ work }: { work: string }): void => {
  for (const f of PROGRAMS) copyFileSync(fixture('prg', f), join(work, f));
  copyFileSync(fixture('d64', 'mimir-demo.d64'), join(work, 'mimir-demo.d64'));
};

/** a PNG of w × h pixels, 8 bits of red, green and blue each */
function png(w: number, h: number, px: (x: number, y: number) => readonly [number, number, number]): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = px(x, y), o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; }
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8), tail = Buffer.alloc(4);
    head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1');
    tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** a sunset over the sea, 640 × 400: the sky from deep blue down to orange, the sun half down, its light on the water
 *  and two dark headlands */
function sunset(): Buffer {
  const mix = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [0, 1, 2].map(k => Math.round(a[k] + (b[k] - a[k]) * Math.min(1, Math.max(0, t)))) as [number, number, number];
  return png(640, 400, (x, y) => {
    const horizon = 250, land = y > 262 - 46 * Math.exp(-(((x - 70) / 120) ** 2)) - 64 * Math.exp(-(((x - 600) / 100) ** 2)) && y < 300 + (x < 320 ? x / 9 : (640 - x) / 7);
    if (land && (x < 230 || x > 470)) return [18, 12, 26];
    const d = Math.hypot(x - 330, y - 232);
    if (y < horizon) {
      if (d < 46) return mix([255, 250, 200], [255, 205, 90], d / 46);
      const sky = y < 120 ? mix([24, 30, 96], [120, 50, 130], y / 120) : mix([120, 50, 130], [250, 140, 50], (y - 120) / 130);
      return mix([255, 190, 90], sky, (d - 46) / 150);
    }
    const sea = mix([150, 80, 70], [14, 20, 60], (y - horizon) / 110), glint = Math.abs(x - 330) < 26 + (y - horizon) * 0.5 && ((y >> 2) + (x >> 4)) % 3 === 0;
    return glint ? mix([255, 210, 120], sea, (y - horizon) / 190) : sea;
  });
}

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
      const at = spans.findIndex(s => { const t = s.querySelector('button')?.title; return t === work || t === `${work} (right-click copies the path)`; });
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
  {
    name: 'files-convert',
    start: 'empty',
    prepare: dirs => {
      prepare(dirs);
      writeFileSync(join(dirs.work, 'sunset.png'), sunset());
    },
    setup: async ctx => {
      const { page } = ctx;
      await openFiles(page);
      await goTo(page, 'Left', ctx.work);
      await intoDisk(page, 'Right', ctx.work);
      await row(page, 'Left', 'sunset.png').click();
      await page.keyboard.press('Enter');
      await conv(page).locator('canvas[data-fresh="true"]').waitFor();
      await page.waitForTimeout(400);
      // (the temporary work folder's name, in the list of where it is written, shown as a user's own folder)
      await conv(page).getByLabel('Where it is written').locator('option[value="here"]').evaluate((o) => { o.textContent = 'Beside the picture: Mimir'; });
    },
    area: page => win(page),
    callouts: [
      page => conv(page).getByRole('img', { name: 'The picture as a C64 shows it' }),
      page => conv(page).getByRole('img', { name: 'The picture it aims at' }),
      page => conv(page).getByLabel('The C64 picture', { exact: true }),
      page => conv(page).getByLabel('Graphics mode'),
      page => conv(page).getByLabel('File format'),
      page => conv(page).getByRole('group', { name: 'The picture', exact: true }),
      page => conv(page).getByRole('group', { name: 'Dither', exact: true }),
      page => conv(page).getByRole('group', { name: 'Colours', exact: true }),
      page => conv(page).getByLabel('The file\'s name'),
      page => conv(page).getByRole('button', { name: 'Convert', exact: true }),
    ],
  },
];
