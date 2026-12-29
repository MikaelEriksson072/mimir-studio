/* The pictures of docs/manual/05-graphics-memory-library.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import type { Page } from '@playwright/test';
import { graphicsTab } from './common';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { button, goTo, tab, type Shot } from '../manual-shots';
import { balloons, conv, convert, prepare, sunset } from './12-file-manager';

/** the editor with room: the inspector folded in at the right edge, the bottom panel closed */
const roomy = { 'kr.inspector': '"auto"', 'kr.bottomPanel': 'false' };
const main = (page: Page) => page.getByRole('main');

/** a .sid that plays nothing (init and play are an rts each), with its three texts */
function silentSid(name: string, author: string, released: string): Buffer {
  const b = Buffer.alloc(0x7c + 2 + 3);
  b.write('PSID', 0, 'latin1');
  b.writeUInt16BE(2, 4); b.writeUInt16BE(0x7c, 6); b.writeUInt16BE(0x1000, 0x0a); b.writeUInt16BE(0x1001, 0x0c); b.writeUInt16BE(1, 0x0e); b.writeUInt16BE(1, 0x10);
  b.write(name.slice(0, 31), 0x16, 'latin1'); b.write(author.slice(0, 31), 0x36, 'latin1'); b.write(released.slice(0, 31), 0x56, 'latin1');
  b.writeUInt16BE(0x14, 0x76);
  b[0x7c] = 0x00; b[0x7d] = 0x10; b.fill(0x60, 0x7e);
  return b;
}

/** the block at `at` added to the library as the Add to library box offers it */
async function addToLibrary(page: Page, at: string): Promise<void> {
  await goTo(page, at);
  await page.keyboard.press('Control+Shift+p');
  await page.keyboard.type('Add the block at the cursor to the library');
  await page.keyboard.press('Enter');
  const box = page.getByRole('dialog', { name: 'Add to library' });
  await box.getByRole('button', { name: 'Add to library' }).click();
  await box.waitFor({ state: 'hidden' });
  await page.waitForTimeout(300);
}

export const SHOTS: Shot[] = [
  {
    name: 'gfx-tab',
    storage: roomy,
    setup: async ({ page }) => { await graphicsTab(page, 'Sprites', '$2000-$20ff'); },
    area: page => main(page),
    pad: 0,
    callouts: [
      page => main(page).getByRole('group', { name: 'Show memory as' }),
      page => button(page, 'Graphics view'),
      page => page.getByRole('textbox', { name: 'Go to address, label or range' }),
      { at: page => page.locator('.gfxv-selrect').first(), place: 'tl' },
      page => button(page, 'Mark as Sprite data'),
      page => button(page, 'Save…'),
      { at: page => page.locator('.gfxv-info').first(), place: 'tr' },
    ],
  },
  {
    name: 'gfx-colours-in-memory',
    storage: roomy,
    setup: async ({ page }) => {
      await graphicsTab(page, 'Bitmaps', '$4000');
      await button(page, 'Graphics view').click();
      await page.getByRole('button', { name: 'Find the colours in memory' }).click();
      await page.waitForTimeout(1500);
      await page.getByRole('button', { name: 'Next Screen found' }).click();
      await page.waitForTimeout(800);
    },
    area: page => main(page),
    pad: 0,
    callouts: [
      page => page.getByRole('dialog', { name: 'Graphics view' }).getByRole('group', { name: 'Layout' }),
      page => page.getByRole('dialog', { name: 'Graphics view' }).getByRole('checkbox', { name: 'Multicolor' }),
      page => page.getByRole('button', { name: 'Find the colours in memory' }),
      page => page.getByRole('textbox', { name: 'Screen matrix in memory' }),
      { at: page => page.locator('.gfxv-cmem-note'), place: 'left' },
    ],
  },
  {
    name: 'mem-tab',
    storage: roomy,
    setup: async ({ page }) => {
      await tab(page, 'Memory').click();
      const cmd = page.getByRole('textbox', { name: 'Monitor command' });
      await cmd.fill('m 0801 08ff');
      await cmd.press('Enter');
      const find = page.getByRole('group', { name: 'Find' });
      await find.getByRole('button', { name: 'Bytes' }).click();
      const what = page.getByRole('textbox', { name: 'Find in memory' });
      await what.fill('a9 00');
      await what.press('Enter');
      await page.waitForTimeout(600);
    },
    area: page => main(page),
    pad: 0,
    callouts: [
      page => main(page).getByRole('group', { name: 'Show memory as' }),
      page => button(page, 'Memory view'),
      page => page.getByRole('textbox', { name: 'Monitor command' }),
      page => button(page, /^Copy (all|selection)$/),
      page => page.getByRole('group', { name: 'Find' }),
      { at: page => page.locator('.mon-row').nth(3), place: 'tr' },
      { at: page => page.locator('.gfxv-info').first(), place: 'tr' },
    ],
  },
  {
    name: 'sid-player',
    storage: roomy,
    zoom: 1.5,
    setup: async ({ page }) => {
      await goTo(page, '1800');
      await main(page).locator('.row.hdr', { has: page.locator('.adr', { hasText: /^1800$/ }) }).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Play music in Mimir ($1800)' }).click();
      const win = page.getByRole('dialog', { name: 'SID player' });
      await win.getByRole('status').filter({ hasText: 'Playing' }).waitFor({ timeout: 20_000 });
      await page.waitForTimeout(4200);
    },
    area: page => page.getByRole('dialog', { name: 'SID player' }),
    pad: 34,
    callouts: [
      { at: page => page.locator('.sidp-name'), place: 'left' },
      { at: page => page.getByRole('timer', { name: 'The tune\'s time' }), place: 'right' },
      page => page.locator('.sidp-play'),
      page => page.locator('.sidp-song'),
      { at: page => page.locator('.sidp-scope'), place: 'left' },
      { at: page => page.locator('.sidp-voices'), place: 'left' },
      page => page.getByRole('button', { name: 'Voice 1 heard: mute it' }),
      { at: page => page.locator('.sidp-facts'), place: 'left' },
      page => page.getByRole('combobox', { name: 'The SID model' }),
      page => page.getByRole('slider', { name: 'The player\'s volume' }),
      { at: page => page.locator('.sidp-roms'), place: 'right' },
      { at: page => page.getByRole('button', { name: 'Minimise the SID player' }), place: 'top' },
      { at: page => page.getByRole('button', { name: 'Mute the C64\'s runs' }), place: 'top' },
    ],
  },
  {
    name: 'lib-tab',
    storage: roomy,
    setup: async ({ page }) => {
      for (const at of ['1800', '2000', '2800', '4000']) await addToLibrary(page, at);
      await tab(page, 'Library').click();
      await page.waitForTimeout(800);
      await page.locator('.lib-card').nth(1).click();
      await page.waitForTimeout(800);
    },
    area: page => main(page),
    pad: 0,
    callouts: [
      page => page.getByRole('tablist', { name: 'Kinds' }),
      page => page.getByRole('textbox', { name: 'Filter the library' }),
      page => button(page, 'Import…'),
      page => button(page, 'Folder'),
      page => page.locator('.lib-card').first(),
      page => page.locator('.lib-card.on'),
      page => page.locator('.lib-show'),
      page => page.locator('.lib-kv'),
    ],
  },
  {
    name: 'lib-chars-picture',
    storage: roomy,
    prepare: dirs => {
      prepare(dirs);
      writeFileSync(join(dirs.work, 'balloons.png'), balloons());
      writeFileSync(join(dirs.work, 'sunset.png'), sunset());
    },
    setup: async ctx => {
      const { page } = ctx;
      for (const name of ['balloons', 'sunset']) {
        await convert(ctx, `${name}.png`, 'Chars');
        await conv(page).getByRole('button', { name: 'Add to library', exact: true }).click();
        await page.locator('.toast', { hasText: `${name}.mchr` }).waitFor({ timeout: 20_000 });
        await conv(page).getByRole('button', { name: 'Close', exact: true }).click();
        await page.keyboard.press('Escape');
        await conv(page).waitFor({ state: 'hidden' });
      }
      await tab(page, 'Library').click();
      await page.getByRole('tablist', { name: 'Kinds' }).getByRole('tab', { name: /^Chars/ }).click();
      await page.locator('.lib-card').filter({ hasText: 'sunset' }).click();
      const big = page.locator('canvas.lib-big-pic'), box = (await big.boundingBox())!;
      await page.getByLabel('What it is exported as').selectOption('set');
      await big.click({ position: { x: box.width * (17.5 / 40), y: box.height * (11.5 / 25) } });
      await page.mouse.move(4, 400);
      await page.locator('.toast').first().waitFor({ state: 'detached', timeout: 20_000 }).catch(() => undefined);
    },
    area: page => main(page),
    pad: 0,
    callouts: [
      page => button(page, 'Export…'),
      page => page.getByRole('radiogroup', { name: 'What is shown' }),
      page => page.locator('.lib-show .lib-pick'),
      page => page.locator('.lib-show .lib-swatch').first(),
    ],
  },
  {
    name: 'lib-sidtracker',
    storage: roomy,
    setup: async ({ page }) => {
      await tab(page, 'SidTracker').click();
      const bar = page.getByRole('toolbar', { name: 'The song' });
      await bar.waitFor({ timeout: 20_000 });
      for (const item of ['Open the demo song', 'Add to library']) {
        await bar.getByRole('button', { name: 'File', exact: true }).click();
        await page.getByRole('menuitem', { name: item, exact: true }).click();
        await page.waitForTimeout(900);
      }
      const list = page.getByRole('listbox', { name: 'Instruments' });
      await list.press('Control+a');
      await page.getByRole('group', { name: 'The marked instruments' }).getByRole('button', { name: 'Add to library' }).click();
      await page.waitForTimeout(900);
      await tab(page, 'Library').click();
      const lib = page.locator('.lib-tab');
      await lib.getByRole('tab', { name: /^SidTracker/ }).click();
      await lib.getByRole('tab', { name: /^Instruments/ }).click();
      await lib.locator('.lib-card').filter({ hasText: 'Acid bass' }).click();
      await page.mouse.move(4, 400);
      // (the messages of what was added are gone)
      await page.locator('.toast').first().waitFor({ state: 'detached', timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(800);
    },
    area: page => main(page),
    pad: 0,
    callouts: [
      { at: page => page.getByRole('tablist', { name: 'SidTracker\'s songs and instruments' }), place: 'bottom' },
      { at: page => page.getByRole('group', { name: 'The instruments\' folders' }), place: 'bottom' },
      { at: page => page.locator('.lib-card.on .lib-ins-pic'), place: 'left' },
      { at: page => page.locator('.lib-card.on .lib-card-folder'), place: 'right' },
      { at: page => page.locator('.lib-ins-big'), place: 'left' },
      { at: page => page.getByRole('group', { name: 'Hear it at a note' }), place: 'left' },
      { at: page => page.getByRole('radiogroup', { name: 'Its folder' }), place: 'left' },
      { at: page => page.getByRole('button', { name: 'Put it in SidTracker\'s song' }), place: 'right' },
    ],
  },
  {
    name: 'lib-playlists',
    storage: roomy,
    prepare: ({ profile }) => {
      // tunes "added before" (each an rts for init and play) and two playlists of them
      const dir = join(profile, 'library');
      mkdirSync(join(dir, 'SIDs'), { recursive: true });
      const tunes = ['Title tune', 'Level one', 'Boss fight', 'High scores'];
      for (const name of tunes) writeFileSync(join(dir, 'SIDs', `${name}.sid`), silentSid(name, 'Mimir Studio', '2026 Mimir Studio'));
      const tune = (name: string) => ({ file: `${name}.sid`, hash: '00000000' });
      writeFileSync(join(dir, 'playlists.json'), JSON.stringify({ version: 1, playlists: [{ name: 'Game music', tunes: tunes.map(tune) }, { name: 'Favourites', tunes: [tune('Boss fight'), tune('Title tune')] }] }));
    },
    setup: async ({ page }) => {
      await addToLibrary(page, '1800');
      await tab(page, 'Library').click();
      await page.locator('.lib-tab').getByRole('tab', { name: /^Playlists/ }).click();
      const show = page.getByRole('region', { name: 'The playlist Game music' });
      // the showcase's tune first in the playlist, and played: the player's window below the tunes
      const add = show.getByLabel('Add a tune of the library');
      await add.selectOption((await add.locator('option').evaluateAll(all => all.map(o => (o as HTMLOptionElement).value))).find(v => v.includes('music_1800'))!);
      for (let i = 0; i < 4; i++) { await show.getByRole('button', { name: 'Move music_1800 up' }).click(); await page.waitForTimeout(250); }
      await show.getByRole('button', { name: 'Play', exact: true }).click();
      const win = page.getByRole('dialog', { name: 'SID player' });
      await win.getByRole('status').filter({ hasText: 'Playing' }).waitFor({ timeout: 20_000 });
      const head = (await win.locator('.sg-title').boundingBox())!, at = (await win.boundingBox())!, room = (await main(page).boundingBox())!;
      await page.mouse.move(head.x + 20, head.y + head.height / 2);
      await page.mouse.down();
      await page.mouse.move(head.x + 20 + (room.x + room.width - at.width - 28 - at.x), head.y + head.height / 2 + (room.y + room.height - at.height - 22 - at.y), { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(3200);
    },
    area: page => main(page),
    pad: 0,
    callouts: [
      page => page.locator('.lib-tab').getByRole('tab', { name: /^Playlists/ }),
      { at: page => page.locator('.lib-pl-new'), place: 'right' },
      { at: page => page.getByRole('listbox', { name: 'Playlists' }).getByRole('option').nth(1), place: 'right' },
      page => page.getByRole('region', { name: 'The playlist Game music' }).getByRole('button', { name: 'Play', exact: true }),
      { at: page => page.getByRole('combobox', { name: 'Add a tune of the library' }), place: 'right' },
      { at: page => page.locator('.lib-pl-tune').first().locator('.lib-pl-what'), place: 'right' },
      { at: page => page.locator('.lib-pl-tune').nth(1).getByRole('button', { name: /^Move .* down$/ }), place: 'top' },
      { at: page => page.getByRole('group', { name: 'The tunes it is one of' }), place: 'left' },
    ],
  },
];
