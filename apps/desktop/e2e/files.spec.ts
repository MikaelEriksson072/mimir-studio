/* The file manager (spec 13.5u): the title bar's button Files. This computer's folders (the test's own temporary
 * one), a disk image made and gone into, files copied into it, its directory drawn in (directory art) and saved, a
 * file opened in Mimir; and the C64 Ultimate's side over FTP, against a made FTP server that answers as the
 * firmware's own (packages/core/test/helpers/fake-ftp.ts) beside the made device of the REST calls. Pack and Unpack:
 * a program packed with Brokkr beside it, unpacked with Sindri on the other side, and packed into a disk image; and
 * several programs packed into one file. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { toast, waitForListing } from './helpers';
import { containerList, containerNew } from '../../../packages/core/src/c64/container';
import { DIR_ART_LINES, dirArtBytes, dirArtLine } from '../../../packages/core/src/c64/dirart';
import { DiskEdit } from '../../../packages/core/src/c64/diskedit';
import { makePsid } from '../../../packages/core/src/c64/psid';
import { fakeFtp, type FakeFtp } from '../../../packages/core/test/helpers/fake-ftp';
import { fakeUltimate } from '../../../packages/core/test/helpers/fake-ultimate';

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

/** 10 SYS2061, then inc $d020 / jmp $080d */
const SPIN = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xee, 0x20, 0xd0, 0x4c, 0x0d, 0x08];

const titleButton = (page: Page) => page.locator('.titlebar').getByRole('button', { name: 'Files', exact: true });
const win = (page: Page) => page.getByRole('dialog', { name: 'Files', exact: true });
const side = (page: Page, which: 'Left' | 'Right') => win(page).getByRole('region', { name: `${which} side` });
const files = (page: Page, which: 'Left' | 'Right') => win(page).getByRole('listbox', { name: `${which} side files` });
const names = (page: Page, which: 'Left' | 'Right') => files(page, which).getByRole('option').locator('.fm-name');
const foot = (page: Page, which: 'Left' | 'Right') => win(page).getByRole('status', { name: `${which} side status` });
const command = (page: Page, name: string | RegExp) => win(page).getByRole('toolbar', { name: 'File commands' }).getByRole('button', { name });
const prompt = (page: Page, name: string | RegExp) => win(page).getByRole('dialog', { name });

/** a side sent to a folder by its path */
async function goTo(page: Page, which: 'Left' | 'Right', path: string): Promise<void> {
  await side(page, which).getByRole('button', { name: 'Go to a path' }).click();
  const ask = prompt(page, 'Go to a folder');
  await ask.getByRole('textbox').fill(path);
  await ask.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(ask).toBeHidden();
}
const row = (list: Locator, name: string) => list.getByRole('option', { name, exact: true });

let ftp: FakeFtp;
test.beforeAll(async () => { ftp = await fakeFtp(); process.env.MIMIR_ULTIMATE_FTP_PORT = String(ftp.port); });
test.afterAll(async () => { delete process.env.MIMIR_ULTIMATE_FTP_PORT; await ftp.close(); });

test('the file manager on this computer: a disk image made and gone into, files copied into it, its directory drawn in and saved, a file opened in Mimir', async ({ page, workDir }) => {
  writeFileSync(join(workDir, 'spin.prg'), Uint8Array.from(SPIN));
  writeFileSync(join(workDir, 'notes.seq'), new Uint8Array(300).fill(0x41));
  mkdirSync(join(workDir, 'sub'));
  await waitForListing(page);

  await test.step('the title bar\'s button opens it; with no C64 Ultimate set both sides are this computer\'s', async () => {
    await expect(titleButton(page)).toHaveText('Files');
    await titleButton(page).click();
    await expect(win(page)).toBeVisible();
    await expect(side(page, 'Left').getByRole('navigation')).toHaveText('This PC');
    await expect(names(page, 'Left').first()).toHaveText(/^[A-Z]:$/);
    await goTo(page, 'Left', workDir);
    await goTo(page, 'Right', workDir);
    await expect(names(page, 'Left')).toHaveText(['..', 'sub', 'notes.seq', 'spin.prg']);
    await expect(foot(page, 'Left')).toContainText('3 entries');
    await expect(foot(page, 'Left')).toContainText(/free of/);
    await shot(page, 'files-1-folders');
  });

  await test.step('New disk… makes an empty D64 in the folder; Enter goes into it', async () => {
    await files(page, 'Right').focus();
    await command(page, 'New disk…').click();
    const ask = prompt(page, 'New disk');
    await ask.getByLabel(/The file's name/).fill('game');
    await ask.getByLabel(/The disk's name/).fill('MY DISK');
    await ask.getByLabel(/Its ID/).fill('MS');
    await ask.getByRole('button', { name: 'Make it' }).click();
    await expect(toast(page, 'game.d64 is made, empty: Enter goes into it')).toBeVisible();
    // the cursor is on the new file
    await expect(row(files(page, 'Right'), 'game.d64')).toHaveClass(/cur/);
    await expect(row(files(page, 'Right'), 'game.d64').locator('.fm-kind')).toHaveText('D64: a 1541 disk');
    await page.keyboard.press('Enter');
    await expect(foot(page, 'Right')).toContainText('"MY DISK" MS 2A · 664 blocks free');
    await expect(side(page, 'Right').getByRole('navigation')).toContainText('game.d64');
    expect(readFileSync(join(workDir, 'game.d64')).length).toBe(174848);
  });

  await test.step('F5 copies what is marked into the image as C64 files; a second time the copy gets _COPY in its name, and F6 asks first', async () => {
    await page.keyboard.press('Tab');
    await expect(files(page, 'Left')).toBeFocused();
    // Home is the row "..": down to sub, notes.seq and spin.prg, the last two marked with Insert
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Insert');
    await page.keyboard.press('Insert');
    await expect(foot(page, 'Left')).toContainText('2 marked, 320 B');
    await page.keyboard.press('F5');
    await expect(toast(page, '2 copied')).toBeVisible();
    await expect(names(page, 'Right')).toHaveText(['..', 'NOTES', 'SPIN']);
    await expect(row(files(page, 'Right'), 'SPIN').locator('.fm-kind')).toHaveText('PRG');
    await expect(row(files(page, 'Right'), 'SPIN').locator('.fm-size')).toHaveText('1 bl.');
    await expect(foot(page, 'Right')).toContainText('661 blocks free');
    expect(containerList(new Uint8Array(readFileSync(join(workDir, 'game.d64'))), 'd64').items.map(i => `${i.name} ${i.type} ${i.size}`)).toEqual(['NOTES SEQ 300', 'SPIN PRG 20']);
    // the marks are gone; the cursor is on spin.prg's row still, and F5 takes that one
    await row(files(page, 'Left'), 'spin.prg').click();
    await page.keyboard.press('F5');
    await expect(toast(page, 'spin added as SPIN_COPY, 1 block')).toBeVisible();
    await expect(files(page, 'Right').getByRole('option')).toHaveCount(4);
    expect(containerList(new Uint8Array(readFileSync(join(workDir, 'game.d64'))), 'd64').items.map(i => i.name)).toEqual(['NOTES', 'SPIN', 'SPIN·COPY']);
    await shot(page, 'files-2-copy');
    // (taken out again: the disk goes on with its two files)
    await files(page, 'Right').focus();
    await page.keyboard.press('End');
    await page.keyboard.press('F8');
    await page.getByRole('dialog').last().getByRole('button', { name: /^(Remove|Delete)/ }).click();
    await expect(names(page, 'Right')).toHaveText(['..', 'NOTES', 'SPIN']);
    await row(files(page, 'Left'), 'spin.prg').click();
    await page.keyboard.press('F6');
    const ask = prompt(page, 'SPIN is there already');
    await expect(ask).toContainText('Write over what is there, or leave those out?');
    await ask.getByRole('button', { name: 'Leave it' }).click();
    await expect(ask).toBeHidden();
    await shot(page, 'files-2-disk');
  });

  await test.step('Edit directory…: a line added over the files, a name typed, saved to the disk', async () => {
    await files(page, 'Right').focus();
    await command(page, 'Edit directory…').click();
    const art = win(page).getByLabel('The directory of game.d64', { exact: true });
    await expect(art).toBeVisible();
    await expect(art.getByRole('img', { name: /as LOAD"\$",8 and LIST show it/ })).toBeVisible();
    const entries = art.getByRole('listbox', { name: 'The directory\'s entries' });
    await expect(entries.getByRole('option')).toHaveCount(4);
    await expect(art.getByRole('button', { name: 'Save to the disk' })).toBeDisabled();
    // a line of the ready-made ones under the first entry, then moved to the top
    await entries.getByRole('option', { name: 'Entry 1' }).click();
    await art.getByRole('combobox', { name: 'Add a line' }).selectOption('stars');
    await expect(entries.getByRole('option')).toHaveCount(5);
    await expect(entries.getByRole('option', { name: 'Entry 2' })).toHaveAttribute('aria-selected', 'true');
    await art.getByRole('button', { name: '▲ Up' }).click();
    await expect(entries.getByRole('option', { name: 'Entry 1' })).toHaveAttribute('aria-selected', 'true');
    await expect(entries.getByRole('option', { name: 'Entry 1' }).locator('.da-type')).toHaveText('DEL');
    // its name typed in the cells: MIMIR over the first stars
    const cells = art.getByRole('group', { name: /^Entry 1: a line, no file behind it/ });
    await cells.locator('.da-cell').first().click();
    await page.keyboard.type('mimir');
    await expect(cells.locator('.da-cell span').first()).toHaveText('4d');
    await expect(cells.locator('.da-cell span').nth(5)).toHaveText('2a');
    // after a name's end a 1541 lists a character with bit 7 cleared (a bar, $c2, as B): said under the cells, with
    // two ways to keep the picture, and a graphics character typed there is written as its twin from $60-$7f
    const cell = (n: number) => cells.locator('.da-cell').nth(n - 1), lostNote = art.getByRole('note', { name: 'Listed as other characters' });
    await cell(16).click();
    await page.keyboard.type('B');
    await expect(cell(16).locator('span')).toHaveText('c2');
    await expect(lostNote).toBeHidden();
    await cell(8).click();
    await page.keyboard.press('Shift+Space');
    await expect(cell(8).locator('span')).toHaveText('a0');
    await expect(lostNote).toContainText('The name ends at cell 8 (its first shifted space, $a0), and a 1541 lists what stands after it with bit 7 cleared: cell 16 ($c2) as B.');
    await expect(cell(16)).toHaveClass(/lost/);
    await expect(cell(16)).toHaveAttribute('title', 'Byte 16: $c2, listed as B');
    await expect(entries.getByRole('option', { name: 'Entry 1' })).toHaveClass(/lost/);
    await shot(page, 'files-3b-lost');
    await lostNote.getByRole('button', { name: 'Keep the shapes' }).click();
    await expect(cell(16).locator('span')).toHaveText('62');
    await expect(lostNote).toBeHidden();
    await art.getByRole('button', { name: 'Undo' }).click();
    await lostNote.getByRole('button', { name: 'Spaces in place of $a0' }).click();
    await expect(cell(8).locator('span')).toHaveText('20');
    await expect(cell(16).locator('span')).toHaveText('c2');
    await expect(lostNote).toBeHidden();
    await cell(8).click();
    await page.keyboard.press('Shift+Space');
    await cell(12).click();
    await page.keyboard.type('A');
    await expect(cell(12).locator('span')).toHaveText('61');
    await expect(lostNote).toContainText('cell 16 ($c2) as B');
    // (the stars back, for the name the rest of the test expects)
    for (const n of [8, 12, 16]) { await cell(n).click(); await page.keyboard.type('*'); }
    await expect(lostNote).toBeHidden();
    await expect(entries.getByRole('option', { name: 'Entry 1' })).not.toHaveClass(/lost/);
    // a text as lines, and Undo takes them back
    await art.getByRole('textbox', { name: 'Text to add as lines' }).fill('hello\nworld');
    await art.getByRole('button', { name: 'Add as lines' }).click();
    await expect(entries.getByRole('option')).toHaveCount(7);
    await art.getByRole('button', { name: 'Undo' }).click();
    await expect(entries.getByRole('option')).toHaveCount(5);
    await shot(page, 'files-3-dirart');
    await art.getByRole('button', { name: 'Save to the disk' }).click();
    await expect(toast(page, 'The directory of game.d64 is written: 3 entries')).toBeVisible();
    await expect(art.getByRole('button', { name: 'Save to the disk' })).toBeDisabled();
    const items = containerList(new Uint8Array(readFileSync(join(workDir, 'game.d64'))), 'd64').items;
    expect(items.map(i => `${i.name} ${i.type} ${i.blocks}`)).toEqual(['MIMIR*********** DEL 0', 'NOTES SEQ 2', 'SPIN PRG 1']);
    await art.getByRole('button', { name: 'Files', exact: true }).click();
    await expect(art).toBeHidden();
    await expect(names(page, 'Right')).toHaveText(['..', 'MIMIR***********', 'NOTES', 'SPIN']);
  });

  await test.step('a file is removed from the image after a question; Backspace goes up', async () => {
    await row(files(page, 'Right'), 'NOTES').click();
    await page.keyboard.press('F8');
    const ask = prompt(page, 'Remove NOTES?');
    await expect(ask).toContainText('It is taken out of game.d64, for good.');
    await ask.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(toast(page, 'NOTES removed')).toBeVisible();
    await expect(names(page, 'Right')).toHaveText(['..', 'MIMIR***********', 'SPIN']);
    await files(page, 'Right').focus();
    await page.keyboard.press('Backspace');
    // the cursor is on the image that was left
    await expect(row(files(page, 'Right'), 'game.d64')).toHaveClass(/cur/);
  });

  await test.step('F7 makes a folder, F2 renames it, Info says what a row is; Escape closes the question, not the window', async () => {
    await files(page, 'Right').focus();
    await page.keyboard.press('F7');
    await prompt(page, 'New folder').getByRole('textbox').fill('new');
    await page.keyboard.press('Enter');
    await expect(row(files(page, 'Right'), 'new')).toHaveClass(/cur/);
    expect(existsSync(join(workDir, 'new'))).toBe(true);
    await page.keyboard.press('F2');
    await prompt(page, 'Rename new').getByRole('textbox').fill('other');
    await page.keyboard.press('Enter');
    await expect(row(files(page, 'Right'), 'other')).toHaveClass(/cur/);
    expect(existsSync(join(workDir, 'other'))).toBe(true);
    expect(existsSync(join(workDir, 'new'))).toBe(false);
    await row(files(page, 'Right'), 'game.d64').click();
    await command(page, 'Info').click();
    const info = prompt(page, 'game.d64');
    await expect(info).toContainText('171 KB (174848 bytes)');
    await expect(info).toContainText('C64 files: Enter goes into it');
    await page.keyboard.press('Escape');
    await expect(info).toBeHidden();
    await expect(win(page)).toBeVisible();
  });

  await test.step('Open in Mimir opens a program in the re-assembler', async () => {
    await row(files(page, 'Left'), 'spin.prg').click();
    await command(page, 'Open in Mimir').click();
    await expect(win(page)).toBeHidden();
    await expect(toast(page, /spin\.prg/)).toBeVisible();
    await waitForListing(page);
  });
});

test('Open in Mimir opens each file as what it is: a program or a .sid analysed with the overview, a source in the Assembler with its folder\'s project, a project file as the project, a picture of this computer\'s in Paint; what Mimir does not open is said', async ({ page, workDir }) => {
  writeFileSync(join(workDir, 'spin.prg'), Uint8Array.from(SPIN));
  // (init rts at $1000, play inc $d020 / rts at $1003)
  writeFileSync(join(workDir, 'tune.sid'), makePsid(Uint8Array.from([0x60, 0xea, 0xea, 0xee, 0x20, 0xd0, 0x60]), 0x1000, 0x1000, 0x1003, 'Tune'));
  writeFileSync(join(workDir, 'shot.png'), new Uint8Array(40));
  mkdirSync(join(workDir, 'asmdemo', 'lib'), { recursive: true });
  writeFileSync(join(workDir, 'asmdemo', 'main.asm'), '* = $0801 "main"\n        BasicUpstart2(start)\nstart:  inc $d020\n        jmp start\n#import "lib/irq.asm"\n');
  writeFileSync(join(workDir, 'asmdemo', 'lib', 'irq.asm'), '// the interrupt\nirq:    rti\n');
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  const shownTab = page.getByRole('tablist', { name: 'Open files' }).getByRole('tab', { selected: true });
  /** the file opened in Mimir from the left side of Files, in the folder `dir` */
  const open = async (dir: string, ...marked: string[]) => {
    await titleButton(page).click();
    await goTo(page, 'Left', dir);
    if (marked.length === 1) await row(files(page, 'Left'), marked[0]).click();
    else for (const name of marked) await row(files(page, 'Left'), name).click({ modifiers: ['Control'] });
  };
  await waitForListing(page);

  await test.step('a .sid (Enter, as Open in Mimir): its music analysed where it loads, init and play traced, and the overview opens though Settings have it off', async () => {
    await open(workDir, 'tune.sid');
    await expect(command(page, 'Open in Mimir')).toHaveAttribute('title', /tune\.sid: its music, at the address the \.sid loads it to, with init and play as entry points analysed in the re-assembler/);
    await expect(win(page).locator('.fm-keys')).toContainText('Enter into a folder or an image, a program, a source or a .sid opened in Mimir · Backspace up');
    await expect(files(page, 'Left')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(win(page)).toBeHidden();
    await expect(toast(page, 'Loaded the music of tune.sid ("Tune") at $1000-$1006 as tune.prg: init $1000, play $1003, traced from there')).toBeVisible();
    await expect(overview).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(overview).toBeHidden();
  });

  await test.step('a source: its folder becomes an Assembler project, the file shown in it', async () => {
    await open(join(workDir, 'asmdemo'), 'main.asm');
    await expect(command(page, 'Open in Mimir')).toHaveAttribute('title', /main\.asm opens in the Assembler/);
    await command(page, 'Open in Mimir').click();
    await expect(win(page)).toBeHidden();
    await expect(toast(page, `asmdemo is an Assembler project now: asmdemo.mimir is written in its folder (${join(workDir, 'asmdemo')}), and main.asm is open in it`)).toBeVisible();
    await expect(shownTab).toContainText('main.asm');
    expect(JSON.parse(readFileSync(join(workDir, 'asmdemo', 'asmdemo.mimir'), 'utf8')).asm).toBeTruthy();
  });

  await test.step('a source in a folder below (Enter): the Assembler project open shows it', async () => {
    await open(join(workDir, 'asmdemo', 'lib'), 'irq.asm');
    await expect(files(page, 'Left')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(win(page)).toBeHidden();
    await expect(shownTab).toContainText('irq.asm');
    await expect(page.getByRole('tablist', { name: 'Open files' }).getByRole('tab', { name: /main\.asm/ })).toBeVisible();
  });

  await test.step('a program while the Assembler project is open: the project is closed, saved, and the program analysed with the overview', async () => {
    await open(workDir, 'spin.prg');
    await command(page, 'Open in Mimir').click();
    await expect(toast(page, 'The Assembler project asmdemo is closed, saved as it was: the program opens in the re-assembler without a project (Save makes a project of it)')).toBeVisible();
    await expect(toast(page, /Loaded spin\.prg at \$0801/)).toBeVisible();
    await expect(overview).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await waitForListing(page);
  });

  await test.step('the project file opens the project again; a picture of this computer\'s opens Convert in Paint; two kinds marked together are said', async () => {
    await open(join(workDir, 'asmdemo'), 'asmdemo.mimir');
    await command(page, 'Open in Mimir').click();
    await expect(toast(page, `Opened the project asmdemo (${join(workDir, 'asmdemo')})`)).toBeVisible();
    await expect(shownTab).toContainText('irq.asm');
    await open(workDir, 'shot.png');
    await command(page, 'Open in Mimir').click();
    // (spec 10.12: this file has a picture's name and is none, which is said there)
    await expect(win(page)).toBeHidden();
    const inPaint = page.getByRole('dialog', { name: 'Convert a picture', exact: true });
    await expect(inPaint.getByRole('alert')).toContainText('shot.png: it is not a picture Mimir reads');
    await page.keyboard.press('Escape');
    await expect(inPaint).toHaveCount(0);
    // (Enter on it is Files' own Convert picture, spec 13.5w)
    await open(workDir, 'shot.png');
    await files(page, 'Left').focus();
    await page.keyboard.press('Enter');
    const conv = win(page).getByRole('group', { name: 'Convert picture', exact: true });
    await expect(conv.getByRole('alert')).toContainText('shot.png: it is not a picture Mimir reads');
    await expect(conv.getByRole('button', { name: 'Convert', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(conv).toBeHidden();
    await expect(win(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(win(page)).toBeHidden();
    await open(join(workDir, 'asmdemo'), 'main.asm', 'asmdemo.mimir');
    await command(page, 'Open in Mimir').click();
    await expect(toast(page, /^Open one kind at a time: sources \(main\.asm\) open in the Assembler, a project file \(asmdemo\.mimir\) as its project\. Mark only one kind$/)).toBeVisible();
  });
});

test('a program opened from a .d64 in Files has its disk mounted: the file is the disk\'s, as the Explorer\'s Open has it', async ({ page, workDir }) => {
  copyFileSync(join(repoDir, 'fixtures/d64/mimir-demo.d64'), join(workDir, 'mimir-demo.d64'));
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  const fromDisk = page.getByRole('list', { name: 'Files on mimir-demo.d64' }).locator('[role="listitem"][aria-current="true"]');
  await waitForListing(page);

  await test.step('Enter on a program in the disk image: the disk is mounted in drive 8, and the program opened from it', async () => {
    await titleButton(page).click();
    await goTo(page, 'Left', workDir);
    await row(files(page, 'Left'), 'mimir-demo.d64').click();
    await page.keyboard.press('Enter');
    await row(files(page, 'Left'), 'RASTER DEMO').click();
    await page.keyboard.press('Enter');
    await expect(win(page)).toBeHidden();
    await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files')).toBeVisible();
    await expect(toast(page, 'Loaded RASTER DEMO.prg at $0801')).toBeVisible();
    await expect(overview).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('.disk-head')).toContainText('"MIMIR DEMO"');
    await expect(fromDisk).toHaveText(/RASTER DEMO/);
  });

  await test.step('again with the disk in drive 8 (Open in Mimir): it stays mounted as it is, and the program is the disk\'s again', async () => {
    await titleButton(page).click();
    await row(files(page, 'Left'), 'RASTER DEMO').click();
    await command(page, 'Open in Mimir').click();
    await expect(win(page)).toBeHidden();
    await expect(overview).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('.disk-head')).toContainText('"MIMIR DEMO"');
    await expect(fromDisk).toHaveText(/RASTER DEMO/);
  });
});

test('the file manager on the C64 Ultimate over FTP: its folders listed, files sent and fetched, a disk image on it gone into, a program run and a disk put in its drive', async ({ page, workDir }) => {
  const fake = await fakeUltimate();
  fake.fileAt = p => ftp.fileAt(p);
  ftp.files.clear(); ftp.dirs.clear();
  for (const d of ['/Flash', '/Temp', '/Usb0', '/Usb0/games']) ftp.dirs.add(d);
  ftp.files.set('/Usb0/games/hello.prg', Uint8Array.from(SPIN));
  try {
    writeFileSync(join(workDir, 'spin.prg'), Uint8Array.from(SPIN));
    await waitForListing(page);

    await test.step('with no address set the device\'s side says so, and its window is a click away', async () => {
      await page.evaluate(() => localStorage.setItem('kr.files', JSON.stringify({ places: [{ dev: 'ult', path: '/' }, { dev: 'pc', path: '' }], as: 'plain' })));
      await titleButton(page).click();
      await expect(side(page, 'Left').getByRole('alert')).toContainText('No C64 Ultimate is set');
      await expect(side(page, 'Left').getByRole('button', { name: 'Find on the network' })).toBeVisible();
      await side(page, 'Left').getByRole('button', { name: 'C64 Ultimate window…' }).click();
      const ult = page.getByRole('dialog', { name: 'C64 Ultimate', exact: true });
      await ult.getByRole('textbox', { name: 'Address of the C64 Ultimate' }).fill(`http://${fake.address}/`);
      await ult.getByRole('button', { name: 'Connect' }).click();
      await expect(ult.getByRole('status', { name: 'C64 Ultimate status' })).toContainText('Connected');
      await page.keyboard.press('Escape');
      await expect(ult).toBeHidden();
    });

    await test.step('the device\'s root over FTP, and into a folder', async () => {
      await titleButton(page).click();
      await expect(names(page, 'Left')).toHaveText(['Flash', 'Temp', 'Usb0']);
      await expect(side(page, 'Left').getByRole('navigation')).toHaveText('C64 Ultimate');
      await expect(foot(page, 'Left')).toContainText('over FTP at 127.0.0.1');
      await row(files(page, 'Left'), 'Usb0').dblclick();
      await expect(names(page, 'Left')).toHaveText(['..', 'games']);
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await expect(names(page, 'Left')).toHaveText(['..', 'hello.prg']);
      await expect(side(page, 'Left').getByRole('navigation')).toHaveText(/C64 Ultimate›Usb0›games/);
      await shot(page, 'files-4-ultimate');
    });

    await test.step('a file sent to the device with F5 and one fetched from it', async () => {
      await goTo(page, 'Right', workDir);
      await row(files(page, 'Right'), 'spin.prg').click();
      await page.keyboard.press('F5');
      await expect(toast(page, 'spin.prg copied')).toBeVisible();
      await expect(names(page, 'Left')).toHaveText(['..', 'hello.prg', 'spin.prg']);
      expect([...ftp.fileAt('/Usb0/games/spin.prg')!]).toEqual(SPIN);
      await row(files(page, 'Left'), 'hello.prg').click();
      await page.keyboard.press('F5');
      await expect(toast(page, 'hello.prg copied')).toBeVisible();
      expect([...readFileSync(join(workDir, 'hello.prg'))]).toEqual(SPIN);
    });

    await test.step('a disk image made on the device, a program copied into it there', async () => {
      await files(page, 'Left').focus();
      await command(page, 'New disk…').click();
      const ask = prompt(page, 'New disk');
      await ask.getByLabel('Kind').selectOption('d81');
      await ask.getByLabel(/The file's name/).fill('big');
      await ask.getByLabel(/The disk's name/).fill('ON THE DEVICE');
      await ask.getByRole('button', { name: 'Make it' }).click();
      await expect(row(files(page, 'Left'), 'big.d81')).toHaveClass(/cur/);
      expect(ftp.fileAt('/Usb0/games/big.d81')!.length).toBe(819200);
      await page.keyboard.press('Enter');
      await expect(foot(page, 'Left')).toContainText('"ON THE DEVICE" 01 3D · 3160 blocks free');
      await row(files(page, 'Right'), 'spin.prg').click();
      await page.keyboard.press('F5');
      await expect(toast(page, 'SPIN added, 1 block')).toBeVisible();
      await expect(names(page, 'Left')).toHaveText(['..', 'SPIN']);
      expect(containerList(ftp.fileAt('/Usb0/games/big.d81')!, 'd81').items.map(i => i.name)).toEqual(['SPIN']);
    });

    await test.step('a program in the image run on the device, and the image put in its drive A as the file it is', async () => {
      await row(files(page, 'Left'), 'SPIN').click();
      await command(page, 'Run on the Ultimate').click();
      await expect(toast(page, /^SPIN runs on the Ultimate 64 Elite "fake-u64"/)).toBeVisible();
      expect(fake.ran?.how).toBe('run_prg');
      expect([...fake.ran!.file]).toEqual(SPIN);
      // with the cursor on "..", the command is the image itself
      await files(page, 'Left').focus();
      await page.keyboard.press('Home');
      // (the button says it is the device's drive A, with its device number, asked of the device when not known yet)
      const into = command(page, /^Into the Ultimate's drive A/);
      await expect(into).toHaveText('Into the Ultimate\'s drive A (8)');
      await expect(into).toHaveAttribute('title', /^Put the disk image in drive A of the C64 Ultimate on the network, device 8 on its serial bus, not in a drive of this computer/);
      fake.drives.a.enabled = false;
      await into.click();
      await expect(toast(page, /^big\.d81 is in drive A \(device 8\) of .*: the file itself, so what the C64 saves on the disk is written to it\. But drive A is switched off on the device: the C64 does not see the disk in it until it is switched on \(the C64 Ultimate window\)$/)).toBeVisible();
      // (what the device said after the disk went in: drive A switched off there)
      await expect(into).toHaveText('Into the Ultimate\'s drive A (8, off)');
      await expect(into).toHaveAttribute('title', /switched off on the device: switch it on in the C64 Ultimate window/);
      fake.drives.a.enabled = true;
      expect(fake.drives.a.name).toBe('/Usb0/games/big.d81');
      expect(fake.drives.a.image!.length).toBe(819200);
    });

    await test.step('the places are kept: the window opens where it was', async () => {
      await page.keyboard.press('Escape');
      await expect(win(page)).toBeHidden();
      await titleButton(page).click();
      await expect(names(page, 'Left')).toHaveText(['..', 'SPIN']);
      await expect(side(page, 'Right').getByRole('navigation')).toContainText('mimir-e2e-files');
    });
  } finally { await fake.close(); }
});

test('a 1581 disk\'s sub-directories in the file manager: made with F7, gone into, files copied into one, removed with all in it; a file dropped on a side takes the side to its folder', async ({ page, workDir }) => {
  writeFileSync(join(workDir, 'spin.prg'), Uint8Array.from(SPIN));
  writeFileSync(join(workDir, 'big.d81'), containerNew('d81', 'BIG', 'B1'));
  mkdirSync(join(workDir, 'deep', 'inner'), { recursive: true });
  writeFileSync(join(workDir, 'deep', 'inner', 'found.prg'), Uint8Array.from(SPIN));
  writeFileSync(join(workDir, 'deep', 'inner', 'other.prg'), Uint8Array.from(SPIN));
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', workDir);
  await goTo(page, 'Right', workDir);

  await test.step('F7 in a D81 asks for a name and a size in tracks, and makes a sub-directory', async () => {
    await row(files(page, 'Right'), 'big.d81').click();
    await page.keyboard.press('Enter');
    await expect(foot(page, 'Right')).toContainText('"BIG" B1 3D · 3160 blocks free');
    await page.keyboard.press('F7');
    const ask = prompt(page, 'New sub-directory');
    await ask.getByLabel('Its name, 16 characters at most').fill('games');
    const size = ask.getByLabel(/Its size in tracks: 3 to 40/);
    await expect(size).toHaveValue('10');
    await size.fill('2');
    await expect(ask.getByRole('button', { name: 'Make it' })).toBeDisabled();
    await size.fill('5');
    await expect(ask).toContainText('200 blocks of the disk: 160 for files, its first track for its own directory.');
    await ask.getByRole('button', { name: 'Make it' }).click();
    await expect(toast(page, 'GAMES made: a sub-directory on tracks 76-80')).toBeVisible();
    const games = row(files(page, 'Right'), 'GAMES');
    await expect(games).toHaveClass(/cur/);
    await expect(games.locator('.fm-kind')).toHaveText('Sub-directory');
    await expect(foot(page, 'Right')).toContainText('2960 blocks free');
  });

  await test.step('Enter goes into it: its own name and blocks, the way down to it; a file copied there is in the sub-directory alone', async () => {
    await page.keyboard.press('Enter');
    await expect(side(page, 'Right').getByRole('navigation')).toContainText(/big\.d81.*GAMES/);
    await expect(foot(page, 'Right')).toContainText('"GAMES" B1 3D · 160 blocks free');
    await expect(names(page, 'Right')).toHaveText(['..']);
    await row(files(page, 'Left'), 'spin.prg').click();
    await page.keyboard.press('F5');
    await expect(names(page, 'Right')).toHaveText(['..', 'SPIN']);
    await expect(foot(page, 'Right')).toContainText('159 blocks free');
    const image = new Uint8Array(readFileSync(join(workDir, 'big.d81')));
    expect([containerList(image, 'd81').items.map(i => i.name), containerList(image, 'd81', 76).items.map(i => i.name)]).toEqual([['GAMES'], ['SPIN']]);
    await shot(page, 'files-5-subdir');
    // Edit directory… there is the sub-directory's own: its name in the head, its one entry, its blocks
    await files(page, 'Right').focus();
    await command(page, 'Edit directory…').click();
    const art = win(page).getByLabel('The directory of big.d81 / GAMES', { exact: true });
    await expect(art.locator('.da-sub')).toContainText('1 of 296 entries · 159 blocks free');
    // (the name's row is the chosen one: its cells are G A M E S and the padding)
    await expect(art.getByRole('option', { name: 'The disk\'s name' })).toHaveAttribute('aria-selected', 'true');
    await expect(art.locator('.da-cell span')).toHaveText(['47', '41', '4d', '45', '53', ...Array(11).fill('a0')]);
    await art.getByRole('button', { name: 'Files', exact: true }).click();
    await expect(art).toBeHidden();
    await expect(names(page, 'Right')).toHaveText(['..', 'SPIN']);
  });

  await test.step('Backspace goes up with the cursor on the sub-directory; F8 removes it with all that is in it, after a question', async () => {
    await files(page, 'Right').focus();
    await page.keyboard.press('Backspace');
    await expect(row(files(page, 'Right'), 'GAMES')).toHaveClass(/cur/);
    await expect(foot(page, 'Right')).toContainText('"BIG" B1 3D · 2960 blocks free');
    await page.keyboard.press('F8');
    const ask = prompt(page, 'Remove GAMES?');
    await expect(ask).toContainText('It is taken out of big.d81, for good: the sub-directory with all that is in it.');
    await ask.getByRole('button', { name: 'Remove' }).click();
    await expect(names(page, 'Right')).toHaveText(['..']);
    await expect(foot(page, 'Right')).toContainText('3160 blocks free');
  });

  await test.step('a file dropped on a side (as from Windows\' Explorer): the side goes to the folder the file is in, the cursor on it', async () => {
    // a file with a path of this computer, as a drop has it: picked into an input of the test's own, then dropped
    await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.id = 'e2e-drop'; i.style.position = 'fixed'; i.style.top = '0'; document.body.append(i); });
    await page.locator('#e2e-drop').setInputFiles([join(workDir, 'deep', 'inner', 'found.prg'), join(workDir, 'deep', 'inner', 'other.prg')]);
    await page.evaluate(() => {
      const input = document.getElementById('e2e-drop') as HTMLInputElement, data = new DataTransfer();
      for (const f of Array.from(input.files ?? [])) data.items.add(f);
      const to = document.querySelector('[aria-label="Left side"]')!;
      to.dispatchEvent(new DragEvent('dragover', { dataTransfer: data, bubbles: true, cancelable: true }));
      to.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
      input.remove();
    });
    await expect(side(page, 'Left').getByRole('navigation')).toContainText(/deep.*inner/);
    await expect(names(page, 'Left')).toHaveText(['..', 'found.prg', 'other.prg']);
    await expect(row(files(page, 'Left'), 'found.prg')).toHaveClass(/cur/);
    await expect(foot(page, 'Left')).toContainText('2 marked');
    await expect(files(page, 'Left')).toBeFocused();
    // (nothing was opened in Mimir behind the window, and its own "Drop … to open them" was never shown)
    await expect(win(page)).toBeVisible();
    await expect(page.locator('.drop')).toHaveCount(0);
    await expect(page.locator('.statusbar')).not.toContainText('found');
    // dropped beside the two sides (on the window's head): the side in use takes it; a folder dropped is gone into
    await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'e2e-drop'; i.style.position = 'fixed'; i.style.top = '0'; document.body.append(i); });
    await page.locator('#e2e-drop').setInputFiles(join(workDir, 'spin.prg'));
    await page.evaluate(() => {
      const input = document.getElementById('e2e-drop') as HTMLInputElement, data = new DataTransfer();
      data.items.add(input.files![0]);
      document.querySelector('.fm-modal')!.firstElementChild!.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
      input.remove();
    });
    await expect(row(files(page, 'Left'), 'spin.prg')).toHaveClass(/cur/);
    await expect(names(page, 'Right')).toHaveText(['..']);
  });
});

test('a 1581 disk in the file manager: a folder copied in as a sub-directory and out again, a partition made and formatted as one', async ({ page, workDir }) => {
  writeFileSync(join(workDir, 'big.d81'), containerNew('d81', 'BIG', 'B1'));
  mkdirSync(join(workDir, 'games', 'more'), { recursive: true });
  writeFileSync(join(workDir, 'games', 'spin.prg'), Uint8Array.from(SPIN));
  writeFileSync(join(workDir, 'games', 'more', 'spin2.prg'), Uint8Array.from(SPIN));
  mkdirSync(join(workDir, 'out'));
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', workDir);
  await goTo(page, 'Right', workDir);
  await row(files(page, 'Right'), 'big.d81').click();
  await page.keyboard.press('Enter');
  await expect(foot(page, 'Right')).toContainText('3160 blocks free');

  await test.step('F5 on a folder: a sub-directory with the folder in it as one of its own', async () => {
    await row(files(page, 'Left'), 'games').click();
    await page.keyboard.press('F5');
    await expect(toast(page, 'GAMES added, a sub-directory of 5 tracks with 2 files')).toBeVisible();
    await expect(row(files(page, 'Right'), 'GAMES').locator('.fm-kind')).toHaveText('Sub-directory');
    await row(files(page, 'Right'), 'GAMES').dblclick();
    await expect(names(page, 'Right')).toHaveText(['..', 'MORE', 'SPIN']);
    await files(page, 'Right').focus();
    await page.keyboard.press('Backspace');
    await expect(row(files(page, 'Right'), 'GAMES')).toHaveClass(/cur/);
  });

  await test.step('and back: F5 on the sub-directory makes a folder with its files and the folder in it', async () => {
    await goTo(page, 'Left', join(workDir, 'out'));
    await row(files(page, 'Right'), 'GAMES').click();
    await page.keyboard.press('F5');
    await expect(toast(page, 'GAMES copied as the folder GAMES')).toBeVisible();
    await expect(names(page, 'Left')).toHaveText(['..', 'GAMES']);
    expect([...readFileSync(join(workDir, 'out', 'GAMES', 'MORE', 'SPIN2.prg'))]).toEqual([...SPIN]);
  });

  await test.step('F7 makes a partition too; the right button formats one of a sub-directory\'s size as one', async () => {
    await files(page, 'Right').focus();
    await page.keyboard.press('F7');
    let ask = prompt(page, 'New sub-directory');
    await ask.getByLabel('Kind').selectOption('part');
    ask = prompt(page, 'New partition');
    await ask.getByLabel('Its name, 16 characters at most').fill('area');
    await ask.getByLabel(/Its size in blocks: 1 to/).fill('120');
    await ask.getByLabel(/Where it starts/).fill('99/0');
    await expect(ask.getByRole('button', { name: 'Make it' })).toBeDisabled();
    await ask.getByLabel(/Where it starts/).fill('1/0');
    await expect(ask).toContainText('120 blocks of the disk no file is put in.');
    await shot(page, 'files-5-partition');
    await ask.getByRole('button', { name: 'Make it' }).click();
    await expect(toast(page, 'AREA made: a partition of 120 blocks from track 1 sector 0')).toBeVisible();
    const area = row(files(page, 'Right'), 'AREA');
    await expect(area.locator('.fm-kind')).toHaveText('Partition');
    await area.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Format as a sub-directory…' }).click();
    ask = prompt(page, 'Format AREA?');
    await expect(ask).toContainText('what the 120 blocks of the partition hold now is gone, for good.');
    await ask.getByRole('button', { name: 'Format' }).click();
    await expect(area.locator('.fm-kind')).toHaveText('Sub-directory');
    const image = new Uint8Array(readFileSync(join(workDir, 'big.d81')));
    expect(containerList(image, 'd81').items.map(i => [i.name, i.dir?.tracks])).toEqual([['GAMES', 5], ['AREA', 3]]);
  });
});

test('a file dropped on Mimir\'s own window is opened as before, and Files begins in the folder the file is in', async ({ page, workDir }) => {
  mkdirSync(join(workDir, 'games', 'one'), { recursive: true });
  writeFileSync(join(workDir, 'games', 'one', 'spin.prg'), Uint8Array.from(SPIN));
  writeFileSync(join(workDir, 'games', 'one', 'other.prg'), Uint8Array.from(SPIN));
  writeFileSync(join(workDir, 'games', 'one', 'zz.seq'), new Uint8Array(10));
  await waitForListing(page);
  /** files with their paths on this computer dropped on the window, as from Windows' Explorer */
  const drop = async (paths: string[]) => {
    await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.id = 'e2e-drop'; i.style.position = 'fixed'; i.style.top = '0'; document.body.append(i); });
    await page.locator('#e2e-drop').setInputFiles(paths);
    await page.evaluate(() => {
      const input = document.getElementById('e2e-drop') as HTMLInputElement, data = new DataTransfer();
      for (const f of Array.from(input.files ?? [])) data.items.add(f);
      input.remove();
      document.querySelector('.app')!.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    });
  };

  await test.step('the file is opened in Mimir, as a dropped file always was; Files is not opened by it', async () => {
    await drop([join(workDir, 'games', 'one', 'spin.prg'), join(workDir, 'games', 'one', 'other.prg')]);
    await expect(page.locator('.statusbar')).toContainText('2 files');
    await expect(win(page)).toBeHidden();
  });

  await test.step('Files, opened after it, is in the files\' folder: the cursor on the first, both marked; the other side where it was', async () => {
    await titleButton(page).click();
    await expect(side(page, 'Left').getByRole('navigation')).toContainText(/games.*one/);
    await expect(names(page, 'Left')).toHaveText(['..', 'other.prg', 'spin.prg', 'zz.seq']);
    await expect(row(files(page, 'Left'), 'spin.prg')).toHaveClass(/cur/);
    await expect(foot(page, 'Left')).toContainText('2 marked');
    await expect(files(page, 'Left')).toBeFocused();
    await expect(side(page, 'Right').getByRole('navigation')).toHaveText('This PC');
  });

  await test.step('it is where the drop put it once: moved elsewhere and opened again, Files is where it was left', async () => {
    await goTo(page, 'Left', workDir);
    await expect(names(page, 'Left')).toHaveText(['..', 'games']);
    await page.keyboard.press('Escape');
    await expect(win(page)).toBeHidden();
    await titleButton(page).click();
    await expect(names(page, 'Left')).toHaveText(['..', 'games']);
  });

  await test.step('with the left side on the C64 Ultimate, the right side takes a dropped file\'s folder', async () => {
    await page.keyboard.press('Escape');
    await page.evaluate(() => localStorage.setItem('kr.files', JSON.stringify({ places: [{ dev: 'ult', path: '/' }, { dev: 'pc', path: '' }], as: 'plain' })));
    await drop([join(workDir, 'games', 'one', 'zz.seq')]);
    await titleButton(page).click();
    await expect(side(page, 'Right').getByRole('navigation')).toContainText(/games.*one/);
    await expect(row(files(page, 'Right'), 'zz.seq')).toHaveClass(/cur/);
  });
});

test('favourite places in the Go to… list: made with the star and Ctrl+D, the same on both sides, a disk image too, named, moved and taken out, kept', async ({ page, workDir }) => {
  mkdirSync(join(workDir, 'games', 'demos'), { recursive: true });
  mkdirSync(join(workDir, 'tools', 'demos'), { recursive: true });
  writeFileSync(join(workDir, 'games', 'demos', 'spin.prg'), Uint8Array.from(SPIN));
  writeFileSync(join(workDir, 'tools', 'disk.d64'), containerNew('d64', 'TOOLS', 'TL'));
  await waitForListing(page);
  const goList = (which: 'Left' | 'Right') => side(page, which).getByRole('combobox', { name: `${which} side: go to` });
  const favOptions = (which: 'Left' | 'Right') => goList(which).locator('optgroup[label="Favourites"] option');
  const add = (which: 'Left' | 'Right') => side(page, which).getByRole('button', { name: 'Add this place to the favourites' });
  const takeOut = (which: 'Left' | 'Right') => side(page, which).getByRole('button', { name: 'Take this place out of the favourites' });

  await test.step('the star makes the place a side is in a favourite: it is in the Go to… list of both sides', async () => {
    await titleButton(page).click();
    await expect(favOptions('Left')).toHaveText(['★ Add this place to the favourites']);
    await goTo(page, 'Left', join(workDir, 'games', 'demos'));
    await expect(add('Left')).toHaveAttribute('aria-pressed', 'false');
    await add('Left').click();
    await expect(toast(page, 'demos is a favourite: it is in the Go to… list of both sides')).toBeVisible();
    await expect(takeOut('Left')).toHaveAttribute('aria-pressed', 'true');
    await expect(goList('Left').locator('option:checked')).toHaveText('demos');
    await expect(favOptions('Right')).toHaveText(['demos', '★ Add this place to the favourites', 'Edit favourites…']);
    // the right side goes there by the list
    await goList('Right').selectOption({ label: 'demos' });
    await expect(names(page, 'Right')).toHaveText(['..', 'spin.prg']);
    await expect(takeOut('Right')).toBeVisible();
  });

  await test.step('Ctrl+D on a side does the same; a second folder of the name is called by the folder it is in; a disk image is one too', async () => {
    await goTo(page, 'Right', join(workDir, 'tools', 'demos'));
    // (listed first: Ctrl+D takes the place the side shows)
    await expect(names(page, 'Right')).toHaveText(['..']);
    await expect(add('Right')).toBeVisible();
    await files(page, 'Right').focus();
    await page.keyboard.press('Control+d');
    await expect(toast(page, 'tools › demos is a favourite')).toBeVisible();
    // into the disk image, a favourite with the option in the list
    await goTo(page, 'Right', join(workDir, 'tools'));
    await row(files(page, 'Right'), 'disk.d64').dblclick();
    await expect(foot(page, 'Right')).toContainText('"TOOLS" TL 2A · 664 blocks free');
    await goList('Right').selectOption({ label: '★ Add this place to the favourites' });
    await expect(toast(page, 'disk.d64 is a favourite')).toBeVisible();
    // (the side is in a favourite: the list has no option to add it, and none to take it out: that is Edit favourites…)
    await expect(favOptions('Left')).toHaveText(['demos', 'tools › demos', 'disk.d64', 'Edit favourites…']);
    // the left side goes into the image by it
    await goList('Left').selectOption({ label: 'disk.d64' });
    await expect(foot(page, 'Left')).toContainText('"TOOLS" TL 2A · 664 blocks free');
    await shot(page, 'files-favourites');
  });

  await test.step('Ctrl+D again takes it out; a favourite that is no longer there leaves the side where it was', async () => {
    await files(page, 'Left').focus();
    await page.keyboard.press('Control+d');
    await expect(toast(page, 'disk.d64 is no longer a favourite')).toBeVisible();
    await expect(add('Left')).toBeVisible();
    await expect(favOptions('Right')).toHaveText(['demos', 'tools › demos', '★ Add this place to the favourites', 'Edit favourites…']);
    rmSync(join(workDir, 'tools', 'demos'), { recursive: true });
    await goList('Left').selectOption({ label: 'tools › demos' });
    await expect(toast(page, /demos cannot be listed: it is not there/)).toBeVisible();
    await expect(foot(page, 'Left')).toContainText('"TOOLS" TL 2A');
  });

  await test.step('Edit favourites…: named, moved and taken out; nothing is kept until Save', async () => {
    await goList('Left').selectOption({ label: 'Edit favourites…' });
    const ask = prompt(page, 'Favourites');
    await expect(ask.getByRole('textbox')).toHaveCount(2);
    await expect(ask.getByLabel('Name of favourite 1')).toBeFocused();
    await expect(ask.getByRole('listitem').nth(1)).toContainText(join(workDir, 'tools', 'demos'));
    await expect(ask.getByRole('button', { name: 'Save' })).toBeDisabled();
    await ask.getByLabel('Name of favourite 1').fill('My demos');
    await ask.getByRole('button', { name: 'Move tools › demos up' }).click();
    await expect(ask.getByLabel('Name of favourite 1')).toHaveValue('tools › demos');
    // Cancel keeps nothing of it
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(favOptions('Left')).toHaveText(['demos', 'tools › demos', '★ Add this place to the favourites', 'Edit favourites…']);
    await goList('Left').selectOption({ label: 'Edit favourites…' });
    await ask.getByLabel('Name of favourite 1').fill('My demos');
    await shot(page, 'files-favourites-edit');
    await ask.getByRole('button', { name: 'Remove tools › demos from the favourites' }).click();
    await ask.getByRole('button', { name: 'Save' }).click();
    await expect(ask).toBeHidden();
    await expect(toast(page, 'The favourites are kept as they are now')).toBeVisible();
    // (both sides are in disk.d64, which is no favourite now)
    await expect(favOptions('Right')).toHaveText(['My demos', '★ Add this place to the favourites', 'Edit favourites…']);
    await expect(files(page, 'Left')).toBeFocused();
  });

  await test.step('they are kept: closed and opened again, the list has them', async () => {
    await page.keyboard.press('Escape');
    await expect(win(page)).toBeHidden();
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('kr.files') ?? 'null') as { favs: unknown });
    expect(kept.favs).toEqual([{ label: 'My demos', place: { dev: 'pc', path: join(workDir, 'games', 'demos') } }]);
    await titleButton(page).click();
    await expect(favOptions('Left')).toHaveText(['My demos', '★ Add this place to the favourites', 'Edit favourites…']);
    await goList('Left').selectOption({ label: 'My demos' });
    await expect(names(page, 'Left')).toHaveText(['..', 'spin.prg']);
    await expect(takeOut('Left')).toBeVisible();
  });
});

test('Pack and Unpack in the file manager: a program packed with Brokkr beside it, unpacked with Sindri on the other side, packed into a disk image', async ({ page, workDir }) => {
  const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
  writeFileSync(join(workDir, 'raster-demo.prg'), demo);
  writeFileSync(join(workDir, 'notes.seq'), new Uint8Array(300).fill(0x41));
  mkdirSync(join(workDir, 'out'));
  writeFileSync(join(workDir, 'out', 'made.d64'), containerNew('d64', 'MADE', '01'));
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', workDir);
  await goTo(page, 'Right', join(workDir, 'out'));
  const pack = () => prompt(page, 'Pack with Brokkr'), unpack = () => prompt(page, 'Unpack with Sindri');

  await test.step('Pack… takes a program: on a file that is none the buttons are off, and Alt+F5 says what it takes', async () => {
    await row(files(page, 'Left'), 'notes.seq').click();
    await expect(command(page, /^Pack…$/)).toBeDisabled();
    await expect(command(page, 'Unpack…')).toBeDisabled();
    await page.keyboard.press('Alt+F5');
    await expect(toast(page, /Pack takes C64 programs/)).toBeVisible();
    await row(files(page, 'Left'), 'raster-demo.prg').click();
    await expect(command(page, /^Pack…$/)).toBeEnabled();
  });

  await test.step('the dialog: Brokkr\'s format and effort, the start address, where it is written and as what', async () => {
    await command(page, /^Pack…$/).click();
    await expect(pack()).toContainText('raster-demo.prg is packed into a self-extracting file');
    await expect(pack().getByLabel('Format')).toHaveValue('exomizer');
    await expect(pack().getByLabel('Format').locator('option')).toHaveCount(4);
    await expect(pack().getByLabel('Effort')).toHaveValue('normal');
    await expect(pack().getByLabel('Where it is written')).toHaveValue('here');
    await expect(pack().getByLabel('Name of the file written')).toHaveValue('raster-demo-brokkr.prg');
    // an address that is none
    await pack().getByLabel('Start address').fill('zz');
    await expect(pack()).toContainText('An address is $0000 to $ffff');
    await expect(pack().getByRole('button', { name: 'Pack', exact: true })).toBeDisabled();
    await pack().getByLabel('Start address').fill('');
    await expect(pack()).toContainText('With none given it starts with the SYS of its BASIC line');
    await shot(page, 'files-pack-1-dialog');
    await pack().getByRole('button', { name: 'Pack', exact: true }).click();
  });

  await test.step('the packed file is written beside it, the cursor on it, and a report says what it came to', async () => {
    const report = prompt(page, 'Packed with Brokkr: raster-demo-brokkr.prg');
    await expect(report).toBeVisible({ timeout: 120_000 });
    const done = report.getByRole('list', { name: 'What was done' });
    await expect(done.getByRole('listitem')).toHaveCount(1);
    await expect(done).toContainText('raster-demo.prg→raster-demo-brokkr.prg');
    await expect(done).toContainText(/\d+ bytes packed to \d+ \(\d+\.\d %\), Exomizer's format; it starts with the SYS of its BASIC line/);
    await shot(page, 'files-pack-2-report');
    await report.getByRole('button', { name: 'Close' }).click();
    await expect(names(page, 'Left')).toHaveText(['..', 'out', 'notes.seq', 'raster-demo-brokkr.prg', 'raster-demo.prg']);
    await expect(row(files(page, 'Left'), 'raster-demo-brokkr.prg')).toHaveClass(/cur/);
    const packed = readFileSync(join(workDir, 'raster-demo-brokkr.prg'));
    expect([packed[0], packed[1]]).toEqual([0x01, 0x08]);
    expect(packed.length).toBeLessThan(demo.length);
  });

  await test.step('Alt+F9 unpacks it with Sindri, on the other side: the demo is back', async () => {
    await expect(files(page, 'Left')).toBeFocused();
    await page.keyboard.press('Alt+F9');
    await expect(unpack()).toContainText('raster-demo-brokkr.prg is run in Sindri\'s emulated C64');
    await expect(unpack().getByLabel('Name of the file written')).toHaveValue('raster-demo-brokkr-unpacked.prg');
    await unpack().getByLabel('Where it is written').selectOption('other');
    await unpack().getByRole('button', { name: 'Unpack', exact: true }).click();
    const report = prompt(page, 'Unpacked with Sindri: raster-demo-brokkr-unpacked.prg');
    await expect(report).toBeVisible({ timeout: 120_000 });
    await expect(report).toContainText(/Brokkr \/ Exomizer format \(stage 1\) → Brokkr \/ Exomizer format \(depacker\) peeled off: .* start it with SYS 2064 \(\$0810\)/);
    await report.getByRole('button', { name: 'Close' }).click();
    await expect(names(page, 'Right')).toHaveText(['..', 'made.d64', 'raster-demo-brokkr-unpacked.prg']);
    await expect(row(files(page, 'Right'), 'raster-demo-brokkr-unpacked.prg')).toHaveClass(/cur|was/);
    // the demo's bytes are in what Sindri saved, where they load
    const out = readFileSync(join(workDir, 'out', 'raster-demo-brokkr-unpacked.prg'));
    const at = (demo[0] | (demo[1] << 8)) - (out[0] | (out[1] << 8));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(out.subarray(2 + at, 2 + at + demo.length - 2).equals(demo.subarray(2))).toBe(true);
  });

  await test.step('a program that is not packed is said to be, and nothing is written of it', async () => {
    await row(files(page, 'Left'), 'raster-demo.prg').click();
    await command(page, 'Unpack…').click();
    // (where it is written is kept from the last time)
    await expect(unpack().getByLabel('Where it is written')).toHaveValue('other');
    await unpack().getByRole('button', { name: 'Unpack', exact: true }).click();
    const report = prompt(page, 'Not unpacked: raster-demo.prg');
    await expect(report).toBeVisible({ timeout: 120_000 });
    await expect(report).toContainText('raster-demo.prg→nothing written');
    await expect(report).toContainText('not packed: Sindri ran it as it is');
    await report.getByRole('button', { name: 'Close' }).click();
    expect(existsSync(join(workDir, 'out', 'raster-demo-unpacked.prg'))).toBe(false);
  });

  await test.step('packed into a disk image on the other side as a C64 file; a second time it asks first', async () => {
    await row(files(page, 'Right'), 'made.d64').dblclick();
    await expect(foot(page, 'Right')).toContainText('"MADE" 01 2A · 664 blocks free');
    await row(files(page, 'Left'), 'raster-demo.prg').click();
    await page.keyboard.press('Alt+F5');
    await expect(pack().getByLabel('Where it is written')).toHaveValue('other');
    await expect(pack().getByLabel('Name of the file written')).toHaveValue('RASTER-DEMO.BRK');
    await pack().getByLabel('Format').selectOption('fast');
    await pack().getByRole('button', { name: 'Pack', exact: true }).click();
    const report = prompt(page, 'Packed with Brokkr: RASTER-DEMO.BRK');
    await expect(report).toBeVisible({ timeout: 120_000 });
    await expect(report).toContainText("Brokkr's fast format");
    await report.getByRole('button', { name: 'Close' }).click();
    await expect(names(page, 'Right')).toHaveText(['..', 'RASTER-DEMO.BRK']);
    const items = containerList(new Uint8Array(readFileSync(join(workDir, 'out', 'made.d64'))), 'd64').items;
    expect(items.map(i => `${i.name} ${i.type}`)).toEqual(['RASTER-DEMO.BRK PRG']);
    expect(items[0].size!).toBeLessThan(demo.length);
    expect(items[0].load).toBe(0x0801);

    await page.keyboard.press('Alt+F5');
    await expect(pack().getByLabel('Format')).toHaveValue('fast');
    await pack().getByRole('button', { name: 'Pack', exact: true }).click();
    const ask = prompt(page, 'RASTER-DEMO.BRK is there already');
    await expect(ask).toContainText('What Pack would write is in made.d64 already: RASTER-DEMO.BRK.');
    await ask.getByRole('button', { name: 'Leave it' }).click();
    await expect(ask).toBeHidden();
  });

  await test.step('inside the image: the packed C64 file unpacked beside it, under its name with .UNP', async () => {
    await row(files(page, 'Right'), 'RASTER-DEMO.BRK').click();
    await command(page, 'Unpack…').click();
    await unpack().getByLabel('Where it is written').selectOption('here');
    await expect(unpack().getByLabel('Name of the file written')).toHaveValue('RASTER-DEMO.UNP');
    await unpack().getByRole('button', { name: 'Unpack', exact: true }).click();
    const report = prompt(page, 'Unpacked with Sindri: RASTER-DEMO.UNP');
    await expect(report).toBeVisible({ timeout: 120_000 });
    await expect(report).toContainText('Brokkr / fast format');
    await report.getByRole('button', { name: 'Close' }).click();
    await expect(names(page, 'Right')).toHaveText(['..', 'RASTER-DEMO.BRK', 'RASTER-DEMO.UNP']);
    await expect(row(files(page, 'Right'), 'RASTER-DEMO.UNP')).toHaveClass(/cur/);
    await shot(page, 'files-pack-3-disk');
  });

  await test.step('a name of one\'s own in the dialog: what is unpacked is written under it; a name the image cannot have is said', async () => {
    await row(files(page, 'Right'), 'RASTER-DEMO.BRK').click();
    await page.keyboard.press('Alt+F9');
    const name = unpack().getByLabel('Name of the file written');
    await expect(name).toHaveValue('RASTER-DEMO.UNP');
    await expect(unpack()).toContainText('A C64 file\'s name is 16 characters at most.');
    await name.fill('A NAME THAT IS TOO LONG');
    await expect(unpack()).toContainText('A C64 file\'s name is 16 characters at most: this is 23');
    await expect(unpack().getByRole('button', { name: 'Unpack', exact: true })).toBeDisabled();
    await name.fill('demo');
    await unpack().getByRole('button', { name: 'Unpack', exact: true }).click();
    const report = prompt(page, 'Unpacked with Sindri: DEMO');
    await expect(report).toBeVisible({ timeout: 120_000 });
    await expect(report).toContainText('RASTER-DEMO.BRK→DEMO');
    await report.getByRole('button', { name: 'Close' }).click();
    await expect(names(page, 'Right')).toHaveText(['..', 'RASTER-DEMO.BRK', 'RASTER-DEMO.UNP', 'DEMO']);
    // in a folder the name gets .prg, and a name a folder cannot have is said
    await row(files(page, 'Left'), 'raster-demo.prg').click();
    await page.keyboard.press('Alt+F5');
    await pack().getByLabel('Where it is written').selectOption('here');
    await pack().getByLabel('Name of the file written').fill('what?');
    await expect(pack()).toContainText('A file\'s name cannot be empty or have any of \\ / : * ? " < > | in it');
    await expect(pack().getByRole('button', { name: 'Pack', exact: true })).toBeDisabled();
    await pack().getByLabel('Name of the file written').fill('small');
    await expect(pack()).toContainText('A name of your own gets .prg after it when it does not end so.');
    await pack().getByRole('button', { name: 'Pack', exact: true }).click();
    const packed = prompt(page, 'Packed with Brokkr: small.prg');
    await expect(packed).toBeVisible({ timeout: 120_000 });
    await expect(packed).toContainText('raster-demo.prg→small.prg');
    await packed.getByRole('button', { name: 'Close' }).click();
    await expect(row(files(page, 'Left'), 'small.prg')).toHaveClass(/cur/);
    expect(existsSync(join(workDir, 'small.prg'))).toBe(true);
  });
});

test('Pack in the file manager: several programs packed into one file, which leaves them all in memory', async ({ page, workDir }) => {
  /** a table that is not all one byte, as a program at `at` */
  const table = (at: number, n: number) => Buffer.from([at & 0xff, at >> 8, ...Array.from({ length: n }, (_, i) => (i * 7 + 3) & 0xff)]);
  const parts: Record<string, Buffer> = { 'chars.prg': table(0x4000, 0x200), 'music.prg': table(0xc000, 0x100), 'raster-demo.prg': readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')) };
  for (const [name, prg] of Object.entries(parts)) writeFileSync(join(workDir, name), prg);
  // (a patch over the end of chars.prg, for the overlap; it is not among what mark() marks)
  writeFileSync(join(workDir, 'patch.prg'), Buffer.from([0xf0, 0x41, ...new Array<number>(0x20).fill(0xea)]));
  mkdirSync(join(workDir, 'out'));
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', workDir);
  await goTo(page, 'Right', join(workDir, 'out'));
  const pack = () => prompt(page, 'Pack with Brokkr');
  const mark = async () => { for (const name of Object.keys(parts)) await row(files(page, 'Left'), name).click({ modifiers: ['Control'] }); await expect(foot(page, 'Left')).toContainText('3 marked'); };

  await test.step('with several programs marked the dialog asks what is made: a file for each, or one of them all', async () => {
    await mark();
    await page.keyboard.press('Alt+F5');
    await expect(pack()).toContainText('3 programs (chars.prg, music.prg, raster-demo.prg) are each packed into a self-extracting file');
    await expect(pack().getByLabel('What is made')).toHaveValue('each');
    await expect(pack().getByLabel('Start address')).toHaveCount(0);
    await expect(pack()).toContainText('Each as name-brokkr.prg.');
    await pack().getByLabel('What is made').selectOption('one');
    await expect(pack()).toContainText('3 programs (chars.prg, music.prg, raster-demo.prg) are together packed into one self-extracting file');
    await expect(pack().getByLabel('Name of the file written')).toHaveValue('chars-brokkr.prg');
    // the programs are read for the dialog: what the file starts with is chosen from a list, and what they fill is said
    const starts = pack().getByLabel('What it starts with');
    await expect(starts.locator('option')).toHaveText([
      'What Brokkr finds: the SYS of the BASIC line at $0801 ($0810)', 'chars.prg: where it loads, $4000', 'music.prg: where it loads, $c000',
      'raster-demo.prg: the SYS of its BASIC line, $0810', 'An address typed',
    ]);
    await expect(starts).toHaveValue('auto');
    await expect(pack()).toContainText('Together they fill $0801-$c0ff, with 34304 bytes between them that are zeros. No two of them overlap.');
    await expect(pack().getByRole('alert')).toHaveCount(0);
    // an address of one's own is typed only when that is chosen
    await expect(pack().getByLabel('Start address')).toHaveCount(0);
    await starts.selectOption('typed');
    await pack().getByLabel('Start address').fill('zz');
    await expect(pack().getByRole('button', { name: 'Pack', exact: true })).toBeDisabled();
    await starts.selectOption('auto');
    await expect(pack().getByRole('button', { name: 'Pack', exact: true })).toBeEnabled();
    await shot(page, 'files-pack-one-1-dialog');
    await pack().getByRole('button', { name: 'Pack', exact: true }).click();
  });

  await test.step('one file is written, with the first one\'s name, and the report says what it holds', async () => {
    const report = prompt(page, 'Packed with Brokkr: chars-brokkr.prg');
    await expect(report).toBeVisible({ timeout: 120_000 });
    const done = report.getByRole('list', { name: 'What was done' });
    await expect(done.getByRole('listitem')).toHaveCount(1);
    await expect(done).toContainText('chars.prg + music.prg + raster-demo.prg→chars-brokkr.prg');
    await expect(done).toContainText(/3 programs, \d+ bytes, packed into one file of \d+ \(\d+\.\d %\): they fill \$0801-\$c0ff, with \d+ bytes between them that are zeros; Exomizer's format; it starts with the SYS of the BASIC line at \$0801/);
    await shot(page, 'files-pack-one-2-report');
    await report.getByRole('button', { name: 'Close' }).click();
    await expect(names(page, 'Left')).toHaveText(['..', 'out', 'chars-brokkr.prg', 'chars.prg', 'music.prg', 'patch.prg', 'raster-demo.prg']);
    await expect(row(files(page, 'Left'), 'chars-brokkr.prg')).toHaveClass(/cur/);
    const packed = readFileSync(join(workDir, 'chars-brokkr.prg'));
    expect([packed[0], packed[1]]).toEqual([0x01, 0x08]);
    expect(packed.length).toBeLessThan(Object.values(parts).reduce((n, p) => n + p.length, 0));
  });

  await test.step('run by Sindri it leaves all three in memory, each where it loads', async () => {
    await expect(files(page, 'Left')).toBeFocused();
    await page.keyboard.press('Alt+F9');
    const unpack = prompt(page, 'Unpack with Sindri');
    await unpack.getByLabel('Where it is written').selectOption('other');
    await unpack.getByRole('button', { name: 'Unpack', exact: true }).click();
    const report = prompt(page, 'Unpacked with Sindri: chars-brokkr-unpacked.prg');
    await expect(report).toBeVisible({ timeout: 120_000 });
    await expect(report).toContainText(/peeled off: \$[0-9a-f]{4}-\$c0ff, \d+ bytes; start it with SYS 2064 \(\$0810\)/);
    await report.getByRole('button', { name: 'Close' }).click();
    const out = readFileSync(join(workDir, 'out', 'chars-brokkr-unpacked.prg')), load = out[0] | (out[1] << 8);
    for (const [name, prg] of Object.entries(parts)) {
      const at = (prg[0] | (prg[1] << 8)) - load;
      expect(at, name).toBeGreaterThanOrEqual(0);
      expect(out.subarray(2 + at, 2 + at + prg.length - 2).equals(prg.subarray(2)), name).toBe(true);
    }
  });

  await test.step('a second time the choice is kept, and the file that is there is asked about: written over or left', async () => {
    await mark();
    await command(page, /^Pack…$/).click();
    await expect(pack().getByLabel('What is made')).toHaveValue('one');
    await pack().getByLabel('Where it is written').selectOption('here');
    await pack().getByRole('button', { name: 'Pack', exact: true }).click();
    const ask = prompt(page, 'chars-brokkr.prg is there already');
    await expect(ask).toBeVisible({ timeout: 120_000 });
    await expect(ask.getByRole('button', { name: 'Skip those' })).toHaveCount(0);
    await ask.getByRole('button', { name: 'Leave it' }).click();
    await expect(ask).toBeHidden();
    // one program alone has no such choice
    await row(files(page, 'Left'), 'music.prg').click();
    await page.keyboard.press('Alt+F5');
    await expect(pack()).toContainText('music.prg is packed into a self-extracting file');
    await expect(pack().getByLabel('What is made')).toHaveCount(0);
    await expect(pack().getByLabel('Name of the file written')).toHaveValue('music-brokkr.prg');
    await expect(pack().getByRole('list', { name: 'Order of the programs' })).toHaveCount(0);
    await pack().getByRole('button', { name: 'Cancel' }).click();
  });

  await test.step('two programs that overlap: the dialog warns before the pack, and the one to start is picked from the list', async () => {
    for (const name of ['chars.prg', 'patch.prg']) await row(files(page, 'Left'), name).click({ modifiers: ['Control'] });
    await expect(foot(page, 'Left')).toContainText('2 marked');
    await page.keyboard.press('Alt+F5');
    await expect(pack().getByLabel('What is made')).toHaveValue('one');
    const alert = 'Overlap: chars.prg and patch.prg both fill $41f0-$41ff. The bytes there will be patch.prg\'s, which comes later in the order: what chars.prg has there is lost.';
    await expect(pack().getByRole('alert')).toHaveText(alert);
    // the order is the user's: patch.prg moved before chars.prg, and the bytes are chars.prg's; the name and the start follow
    const order = pack().getByRole('list', { name: 'Order of the programs' }).getByRole('listitem');
    await expect(order).toHaveText(['1chars.prg$4000-$41ff', '2patch.prg$41f0-$420f']);
    await expect(pack().getByRole('button', { name: 'Move chars.prg up' })).toBeDisabled();
    await pack().getByRole('button', { name: 'Move patch.prg up' }).click();
    await expect(order).toHaveText(['1patch.prg$41f0-$420f', '2chars.prg$4000-$41ff']);
    await expect(pack().getByRole('alert')).toHaveText('Overlap: patch.prg and chars.prg both fill $41f0-$41ff. The bytes there will be chars.prg\'s, which comes later in the order: what patch.prg has there is lost.');
    await expect(pack().getByLabel('What it starts with').locator('option')).toHaveText(['What Brokkr finds: a jump to where the first of them loads ($41f0)', 'patch.prg: where it loads, $41f0', 'chars.prg: where it loads, $4000', 'An address typed']);
    await expect(pack().getByLabel('Name of the file written')).toHaveValue('patch-brokkr.prg');
    await pack().getByRole('button', { name: 'Move patch.prg down' }).click();
    await expect(order).toHaveText(['1chars.prg$4000-$41ff', '2patch.prg$41f0-$420f']);
    await expect(pack().getByRole('alert')).toHaveText(alert);
    await expect(pack().getByLabel('Name of the file written')).toHaveValue('chars-brokkr.prg');
    await expect(pack()).toContainText('Together they fill $4000-$420f.');
    await expect(pack()).not.toContainText('No two of them overlap');
    const starts = pack().getByLabel('What it starts with');
    await expect(starts.locator('option')).toHaveText(['What Brokkr finds: a jump to where the first of them loads ($4000)', 'chars.prg: where it loads, $4000', 'patch.prg: where it loads, $41f0', 'An address typed']);
    await starts.selectOption({ label: 'patch.prg: where it loads, $41f0' });
    await pack().getByLabel('Where it is written').selectOption('other');
    await shot(page, 'files-pack-one-3-overlap');
    await pack().getByRole('button', { name: 'Pack', exact: true }).click();
    const report = prompt(page, 'Packed with Brokkr: chars-brokkr.prg');
    await expect(report).toBeVisible({ timeout: 120_000 });
    await expect(report).toContainText('chars.prg + patch.prg→chars-brokkr.prg');
    await expect(report).toContainText("they fill $4000-$420f; chars.prg and patch.prg both fill $41f0-$41ff, where the bytes are patch.prg's");
    await expect(report).toContainText('it starts with a jump to $41f0');
    await report.getByRole('button', { name: 'Close' }).click();
    expect(existsSync(join(workDir, 'out', 'chars-brokkr.prg'))).toBe(true);
    // with a file for each program nothing overlaps, and nothing is warned of
    for (const name of ['chars.prg', 'patch.prg']) await row(files(page, 'Left'), name).click({ modifiers: ['Control'] });
    await page.keyboard.press('Alt+F5');
    await expect(pack().getByRole('alert')).toHaveCount(1);
    await pack().getByLabel('What is made').selectOption('each');
    await expect(pack().getByRole('alert')).toHaveCount(0);
    await expect(pack().getByLabel('What it starts with')).toHaveCount(0);
    await expect(pack().getByRole('list', { name: 'Order of the programs' })).toHaveCount(0);
    await expect(pack().getByLabel('Name of the file written')).toHaveCount(0);
    await expect(pack()).toContainText('Each as name-brokkr.prg.');
    await pack().getByRole('button', { name: 'Cancel' }).click();
  });

  await test.step('an order and a name of one\'s own: the demo first, the file named in the dialog; the program picked to start stays picked', async () => {
    // (the two marked for the dialog that was closed are let go: a click without Ctrl marks nothing)
    await row(files(page, 'Left'), 'music.prg').click();
    await mark();
    await page.keyboard.press('Alt+F5');
    await pack().getByLabel('What is made').selectOption('one');
    const order = pack().getByRole('list', { name: 'Order of the programs' }).getByRole('listitem');
    await expect(order).toHaveText(['1chars.prg$4000-$41ff', '2music.prg$c000-$c0ff', /^3raster-demo\.prg\$0801-\$[0-9a-f]{4}$/]);
    await pack().getByLabel('What it starts with').selectOption({ label: 'music.prg: where it loads, $c000' });
    await pack().getByRole('button', { name: 'Move raster-demo.prg up' }).click();
    await pack().getByRole('button', { name: 'Move raster-demo.prg up' }).click();
    await expect(order).toHaveText([/^1raster-demo\.prg/, '2chars.prg$4000-$41ff', '3music.prg$c000-$c0ff']);
    await expect(pack().getByRole('button', { name: 'Move raster-demo.prg up' })).toBeDisabled();
    await expect(pack().getByRole('button', { name: 'Move music.prg down' })).toBeDisabled();
    await expect(pack().getByLabel('What it starts with').locator('option:checked')).toHaveText('music.prg: where it loads, $c000');
    // the name is the first one's until one is typed
    const name = pack().getByLabel('Name of the file written');
    await expect(name).toHaveValue('raster-demo-brokkr.prg');
    await name.fill('demo all');
    await pack().getByLabel('Where it is written').selectOption('other');
    await expect(name).toHaveValue('demo all');
    await shot(page, 'files-pack-one-4-order');
    await pack().getByRole('button', { name: 'Pack', exact: true }).click();
    const report = prompt(page, 'Packed with Brokkr: demo all.prg');
    await expect(report).toBeVisible({ timeout: 120_000 });
    await expect(report).toContainText('raster-demo.prg + chars.prg + music.prg→demo all.prg');
    await expect(report).toContainText('it starts with a jump to $c000');
    await report.getByRole('button', { name: 'Close' }).click();
    await expect(row(files(page, 'Right'), 'demo all.prg')).toHaveClass(/cur|was/);
    expect(existsSync(join(workDir, 'out', 'demo all.prg'))).toBe(true);
  });

  await test.step('the rows dragged with the mouse, and ordered by where they load', async () => {
    await row(files(page, 'Left'), 'music.prg').click();
    await mark();
    await page.keyboard.press('Alt+F5');
    await expect(pack().getByLabel('What is made')).toHaveValue('one');
    const order = pack().getByRole('list', { name: 'Order of the programs' }).getByRole('listitem');
    const byLoad = pack().getByRole('button', { name: 'Order by load address' });
    await expect(order).toHaveText(['1chars.prg$4000-$41ff', '2music.prg$c000-$c0ff', /^3raster-demo\.prg/]);
    await expect(pack()).toContainText('drag a row, or use its arrows');
    // by load address: the demo at $0801 first, and the file gets its name
    await byLoad.click();
    await expect(order).toHaveText([/^1raster-demo\.prg/, '2chars.prg$4000-$41ff', '3music.prg$c000-$c0ff']);
    await expect(byLoad).toBeDisabled();
    await expect(pack()).toContainText('They are in the order of where they load.');
    await expect(pack().getByLabel('Name of the file written')).toHaveValue('raster-demo-brokkr.prg');
    // the last row dragged to the top of the first: it is first, and the others move down
    await order.nth(2).dragTo(order.nth(0), { sourcePosition: { x: 60, y: 10 }, targetPosition: { x: 60, y: 3 } });
    await expect(order).toHaveText(['1music.prg$c000-$c0ff', /^2raster-demo\.prg/, '3chars.prg$4000-$41ff']);
    await expect(byLoad).toBeEnabled();
    await expect(pack().getByLabel('Name of the file written')).toHaveValue('music-brokkr.prg');
    await expect(pack().getByLabel('What it starts with').locator('option').first()).toHaveText('What Brokkr finds: the SYS of the BASIC line at $0801 ($0810)');
    // the first row dropped on the lower half of the last: it is last
    const last = await order.nth(2).boundingBox();
    await order.nth(0).dragTo(order.nth(2), { sourcePosition: { x: 60, y: 10 }, targetPosition: { x: 60, y: last!.height - 3 } });
    await expect(order).toHaveText([/^1raster-demo\.prg/, '2chars.prg$4000-$41ff', '3music.prg$c000-$c0ff']);
    await expect(byLoad).toBeDisabled();
    // a row dropped on itself, or just before the next one, moves nothing
    await order.nth(1).dragTo(order.nth(2), { sourcePosition: { x: 60, y: 10 }, targetPosition: { x: 60, y: 3 } });
    await expect(order).toHaveText([/^1raster-demo\.prg/, '2chars.prg$4000-$41ff', '3music.prg$c000-$c0ff']);
    await expect(pack().locator('.fm-order-drag, .fm-order-before, .fm-order-after')).toHaveCount(0);
    // while a row is dragged it is dimmed, and a line shows where it would land
    const from = (await order.nth(2).boundingBox())!, to = (await order.nth(0).boundingBox())!;
    await page.mouse.move(from.x + 60, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(to.x + 60, to.y + 8, { steps: 5 });
    await page.mouse.move(to.x + 60, to.y + 3, { steps: 2 });
    await expect(order.nth(0)).toHaveClass(/fm-order-before/);
    await expect(order.nth(2)).toHaveClass(/fm-order-drag/);
    await shot(page, 'files-pack-one-5-drag');
    await page.mouse.up();
    await expect(order).toHaveText(['1music.prg$c000-$c0ff', /^2raster-demo\.prg/, '3chars.prg$4000-$41ff']);
    await expect(pack().locator('.fm-order-drag, .fm-order-before, .fm-order-after')).toHaveCount(0);
    await pack().getByRole('button', { name: 'Cancel' }).click();
  });
});

test('the path of a side\'s place copied to the clipboard: Ctrl+Shift+C, the copy button, a crumb right-clicked, a disk image\'s own file', async ({ page, app, workDir }) => {
  mkdirSync(join(workDir, 'paths', 'deep'), { recursive: true });
  writeFileSync(join(workDir, 'paths', 'disk.d64'), containerNew('d64', 'PATHS', 'PT'));
  await waitForListing(page);
  const clip = () => app.evaluate(({ clipboard }) => clipboard.readText());
  await titleButton(page).click();
  await goTo(page, 'Left', join(workDir, 'paths', 'deep'));
  await goTo(page, 'Right', join(workDir, 'paths'));

  await test.step('Ctrl+Shift+C on a side copies the path of the place it is in, with a toast', async () => {
    await files(page, 'Left').focus();
    await files(page, 'Left').press('Control+Shift+C');
    await expect.poll(clip).toBe(join(workDir, 'paths', 'deep'));
    await expect(toast(page, `Copied ${join(workDir, 'paths', 'deep')}`)).toBeVisible();
  });

  await test.step('the copy button of the other side copies its path; a crumb right-clicked its own, going nowhere', async () => {
    await side(page, 'Right').getByRole('button', { name: 'Copy the path' }).click();
    await expect.poll(clip).toBe(join(workDir, 'paths'));
    await side(page, 'Left').locator('.fm-crumb').nth(-2).click({ button: 'right' });
    await expect.poll(clip).toBe(join(workDir, 'paths'));
    await expect(side(page, 'Left').locator('.fm-crumb.last')).toHaveText('deep');
  });

  await test.step('inside a disk image the path is the image\'s own file', async () => {
    await files(page, 'Right').focus();
    await row(files(page, 'Right'), 'disk.d64').click();
    await files(page, 'Right').press('Enter');
    await expect(side(page, 'Right').locator('.fm-crumb.last')).toHaveText('disk.d64');
    await files(page, 'Right').press('Control+Shift+C');
    await expect.poll(clip).toBe(join(workDir, 'paths', 'disk.d64'));
  });
});

test('a side taken to the place the other side is in: its button, the = key, a disk image too', async ({ page, workDir }) => {
  mkdirSync(join(workDir, 'same', 'deep'), { recursive: true });
  mkdirSync(join(workDir, 'elsewhere'));
  writeFileSync(join(workDir, 'same', 'disk.d64'), containerNew('d64', 'SAME', 'SM'));
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', join(workDir, 'same'));
  await goTo(page, 'Right', join(workDir, 'elsewhere'));
  const last = (which: 'Left' | 'Right') => side(page, which).locator('.fm-crumb.last');
  const same = (which: 'Left' | 'Right') => side(page, which).getByRole('button', { name: 'Same place as the other side' });
  await expect(last('Left')).toHaveText('same');
  await expect(last('Right')).toHaveText('elsewhere');

  await test.step('the button takes its own side there, the other stays; both buttons are off then, and the keys are the list\'s', async () => {
    await shot(page, 'files-same');
    await same('Right').click();
    await expect(last('Right')).toHaveText('same');
    await expect(last('Left')).toHaveText('same');
    await expect(row(files(page, 'Right'), 'disk.d64')).toBeVisible();
    await expect(same('Right')).toBeDisabled();
    await expect(same('Left')).toBeDisabled();
    await expect(files(page, 'Right')).toBeFocused();
  });

  await test.step('= does the same for the side the keys are in, into a disk image', async () => {
    await row(files(page, 'Right'), 'disk.d64').dblclick();
    await expect(last('Right')).toHaveText('disk.d64');
    await files(page, 'Left').focus();
    await files(page, 'Left').press('=');
    await expect(last('Left')).toHaveText('disk.d64');
    await expect(foot(page, 'Left')).toContainText('"SAME"');
    await expect(last('Right')).toHaveText('disk.d64');
  });
});

test('a disk with directory art has its names drawn with the C64\'s characters, in rows that join; another disk has its names as text', async ({ page, workDir }) => {
  const disk = (name: string, lines: readonly string[]) => {
    const d = new DiskEdit(containerNew('d64', name, '64'));
    d.add('GAME', Uint8Array.from(SPIN), 'PRG');
    const file = d.dirRows, art = lines.map(id => dirArtBytes(dirArtLine(DIR_ART_LINES.find(l => l.id === id)!.raw)));
    d.setDirRows([...art.slice(0, 2), ...file, ...art.slice(2)]);
    writeFileSync(join(workDir, `${name}.d64`), d.bytes);
  };
  disk('art', ['round-top', 'sides', 'round-bottom']);
  disk('plain', ['stars']);
  await waitForListing(page);
  await titleButton(page).click();
  for (const which of ['Left', 'Right'] as const) await goTo(page, which, workDir);
  await row(files(page, 'Left'), 'art.d64').dblclick();
  await row(files(page, 'Right'), 'plain.d64').dblclick();
  await expect(names(page, 'Right')).toHaveText(['..', '****************', 'GAME']);
  await expect(files(page, 'Right').locator('.fm-petscii')).toHaveCount(0);
  await expect(files(page, 'Left').getByRole('option')).toHaveCount(5);
  const rom = await page.evaluate(async () => (await (window as unknown as { kr: { charRom(): Promise<{ found: boolean }> } }).kr.charRom()).found);
  test.skip(!rom, 'VICE\'s character ROM is not on this computer: the names are text then');

  const drawn = files(page, 'Left').locator('.fm-petscii');
  await expect(drawn).toHaveCount(4);
  // each row begins where the one above ends, and its characters fill it from edge to edge
  const at = await drawn.evaluateAll(l => l.map((e) => { const s = e.getBoundingClientRect(), r = e.closest('.fm-row')!.getBoundingClientRect(); return [s.top - r.top, s.height - r.height, r.bottom]; }));
  for (const [k, [top, more, bottom]] of at.entries()) {
    expect(Math.abs(top) + Math.abs(more)).toBeLessThan(0.1);
    if (k) expect(bottom - at[k - 1][2]).toBeCloseTo(16, 1);
  }
  const paths = await drawn.locator('path').evaluateAll(l => l.map(e => e.getAttribute('d')!));
  expect(new Set(paths).size).toBe(4);
  // a row is still found, marked and opened by its name
  await row(files(page, 'Left'), 'GAME').click();
  await expect(row(files(page, 'Left'), 'GAME')).toHaveClass(/cur/);
  await page.keyboard.press('Insert');
  await expect(foot(page, 'Left')).toContainText('1 marked');
  await shot(page, 'files-art');
});
