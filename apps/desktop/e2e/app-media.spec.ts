/* End-to-end tests of disks, tapes, cartridges and snapshots: mounting, the Explorer's lists, the loaders' tabs,
 * drive code and what Sindri reads from them. Moved out of app.spec.ts, each test as it was. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, repoDir, test } from './fixtures';
import { dialogOptions, emptySections, fromBuildMenu, fromFileMenu, goTo, expectFiles, inProject, listing, listingRows, listingView, openSection, statusBar, stubDialogs, toast, waitForListing } from './helpers';

test('Smart attach opens each file as its extension says, and Brokkr packs a Kick Assembler source', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
  const smart = async (...paths: string[]) => { await stubDialogs(app, { open: paths }); await fromFileMenu(page, 'Smart attach…'); };

  await test.step('a PRG and a D64 from one dialog: the PRG opens and the disk is mounted', async () => {
    await smart(join(repoDir, 'fixtures/prg/raster-demo.prg'), join(repoDir, 'fixtures/d64/mimir-demo.d64'));
    await expect(toast(page, 'Mounted mimir-demo.d64')).toBeVisible();
    await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
    await expectFiles(page, ['raster-demo.prg']);
    await expect(page.getByRole('list', { name: 'Files on mimir-demo.d64' }).getByRole('listitem')).toHaveCount(3);
    const o = await app.evaluate(() => {
      const all = (globalThis as unknown as { dialogOptions?: { title?: string; filters?: { name: string; extensions: string[] }[]; properties?: string[] }[] }).dialogOptions ?? [];
      const d = all[all.length - 1];
      return { title: d?.title, filters: d?.filters?.map(f => `${f.name}: ${f.extensions.join(' ')}`), properties: d?.properties };
    });
    expect(o).toEqual({ title: 'Smart attach', filters: ['PRGs, snapshots, cartridges, D64 and G64 disks, TAP and T64 tapes, Mimir projects and Kick Assembler or 64tass sources: prg PRG vsf VSF crt CRT d64 D64 g64 G64 tap TAP t64 T64 json JSON asm ASM', 'All files: *'], properties: ['openFile', 'multiSelections'] });
  });

  await test.step('a VICE snapshot and a cartridge, each by its extension', async () => {
    await expect(statusBar(page)).not.toContainText('analysing');
    await smart(join(repoDir, 'fixtures/vsf/raster-demo.vsf'));
    await expect(toast(page, /Loaded raster-demo\.prg at \$0200 from a VICE/)).toBeVisible();
    await expect(statusBar(page)).not.toContainText('analysing');
    await smart(join(repoDir, 'fixtures/crt/mimir-demo.crt'));
    await expect(toast(page, 'Opened the cartridge mimir-demo.crt')).toBeVisible();
    await expectFiles(page, ['bank00_8000.prg', 'bank01_8000.prg']);
  });

  await test.step('a Kick Assembler source goes to Brokkr: Pack a file over the work, which stays as it was', async () => {
    const source = join(work, 'my border.asm');
    writeFileSync(source, 'BasicUpstart2(start)\nstart:\n  inc $d020\n  jmp start\n');
    // a second source is left, and said so
    await smart(source, join(work, 'other.asm'));
    await expect(toast(page, 'Not opened: other.asm (Brokkr packs one source at a time)')).toBeVisible();
    const over = page.getByRole('dialog', { name: 'Pack a file' });
    await expect(over.getByRole('heading', { name: 'Pack a file' })).toBeVisible();
    await expect(over.getByRole('tablist', { name: 'Packer' }).getByRole('tab', { name: 'Brokkr' })).toHaveAttribute('aria-selected', 'true');
    await expect(over.locator('.qp-source')).toContainText('my border.asm');
    if (kickJar && existsSync(kickJar)) {
      await expect(over.getByRole('list', { name: 'Files to pack' })).toContainText('my border.prg $0801', { timeout: 60_000 });
      const settings = over.getByLabel('Pack settings');
      await settings.getByRole('button', { name: 'Pack', exact: true }).click();
      await expect(settings.getByRole('status', { name: 'Packed file' })).toContainText('my border-brokkr.prg', { timeout: 120_000 });
      expect(existsSync(join(work, 'my border-brokkr.prg'))).toBe(true);
    }
    // the work's keys wait while it is open
    await page.keyboard.press('g');
    await expect(page.getByRole('dialog', { name: 'Go to address, label or range' })).toHaveCount(0);
    await over.getByRole('button', { name: 'Back to the work' }).click();
    await expect(over).toBeHidden();
    await expectFiles(page, ['bank00_8000.prg', 'bank01_8000.prg']);
  });

  await test.step('a project file opens the project, by itself', async () => {
    const copy = join(work, 'copy.mimir.json');
    await stubDialogs(app, { save: copy });
    await page.getByRole('button', { name: /^No project/ }).click();
    await page.getByRole('menuitem', { name: 'Save a copy of the project file…' }).click();
    await expect(toast(page, `A copy of the project saved to ${copy}`)).toBeVisible();
    await smart(copy, join(repoDir, 'fixtures/prg/raster-demo.prg'));
    await expect(toast(page, 'Not opened: raster-demo.prg (a project opens by itself)')).toBeVisible();
    await expect(toast(page, `Opened the project copy (${work})`)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Project copy' })).toBeVisible();
    await expectFiles(page, ['bank00_8000.prg', 'bank01_8000.prg']);
  });
});

test('mount a .d64 and open its PRG files', async ({ app, page }) => {
  // fixtures/d64/mimir-demo.d64 (written with makeD64): "RASTER DEMO" (the demo), "SPRITE" at $c000, "NOTES" (SEQ)
  await waitForListing(page);
  const files = page.getByRole('list', { name: 'Files on mimir-demo.d64' });

  await test.step('File → Mount disk images (D64, G64)… lists the directory', async () => {
    await openSection(page, 'Files');
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64')] });
    await fromFileMenu(page, 'Mount disk images (D64, G64)…');
    await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files')).toBeVisible();
    await openSection(page, 'Disk');
    await expect(page.locator('.disk-head')).toContainText('"MIMIR DEMO"');
    await expect(files.getByRole('listitem')).toHaveText([/49\s*"RASTER DEMO"\s*PRG/, /1\s*"SPRITE"\s*PRG/, /1\s*"NOTES"\s*SEQ/]);
    await expect(files.getByRole('listitem').nth(2)).toHaveClass(/off/);
    await expect(page.locator('.side-inner')).toContainText('613 blocks free');
    // the disk comes right under Files (the VICE quicksave and Loaders, empty, are names in the line under the cards)
    await expect.poll(() => page.locator('.side-sec').evaluateAll(s => s.map(e => e.getAttribute('aria-label'))))
      .toEqual(['Files', 'Disk', 'Program start', 'Memory map']);
    await expect(emptySections(page).getByRole('button')).toHaveText(['VICE quicksave', 'Loaders']);
  });

  await test.step('a click opens a PRG, + adds one to the project', async () => {
    await files.getByRole('listitem').filter({ hasText: 'RASTER DEMO' }).click();
    await expect(toast(page, 'Loaded RASTER DEMO.prg at $0801')).toBeVisible();
    await page.getByRole('button', { name: 'Add SPRITE to this project' }).click();
    await expect(toast(page, 'Loaded SPRITE.prg at $c000')).toBeVisible();
    await expectFiles(page, ['RASTER DEMO.prg', 'SPRITE.prg']);
    // a SEQ file is listed but not opened
    await files.getByRole('listitem').filter({ hasText: 'NOTES' }).click();
    await expect(page.locator('.file-name')).toHaveCount(2);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('the files in the project are marked; ↑ ↓ go from file to file, Enter opens one, Alt+↓ / Alt+↑ the next and the one before', async () => {
    const row = (name: string) => files.getByRole('listitem').filter({ hasText: name });
    await expect(row('RASTER DEMO')).toHaveAttribute('aria-current', 'true');
    await expect(row('SPRITE')).toHaveAttribute('aria-current', 'true');
    await row('RASTER DEMO').focus();
    await page.keyboard.press('ArrowDown');
    await expect(row('SPRITE')).toBeFocused();
    // NOTES (SEQ) does not open: the focus stays on SPRITE, and the listing's cursor does not move
    const at = await statusBar(page).textContent();
    await page.keyboard.press('ArrowDown');
    await expect(row('SPRITE')).toBeFocused();
    expect(await statusBar(page).textContent()).toBe(at);
    await page.keyboard.press('ArrowUp');
    await expect(row('RASTER DEMO')).toBeFocused();
    await page.keyboard.press('Enter');
    // SPRITE was added to the work, a change in no project: opening a file in its place asks first
    await page.getByRole('dialog', { name: 'The work is not saved' }).getByRole('button', { name: 'Do not save' }).click();
    await expectFiles(page, ['RASTER DEMO.prg']);
    await expect(row('SPRITE')).not.toHaveAttribute('aria-current', 'true');
    // the next program on the disk, past its end, and back
    await page.keyboard.press('Alt+ArrowDown');
    await expectFiles(page, ['SPRITE.prg']);
    await expect(row('SPRITE')).toHaveAttribute('aria-current', 'true');
    await expect(row('RASTER DEMO')).not.toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('Alt+ArrowDown');
    await expect(toast(page, 'That was the last program on mimir-demo.d64')).toBeVisible();
    await page.keyboard.press('Alt+ArrowUp');
    await expectFiles(page, ['RASTER DEMO.prg']);
  });

  await test.step('eject', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(files).toHaveCount(0);
    await expectFiles(page, ['RASTER DEMO.prg']);
  });
});

test('a disk cut short (a 40-track disk kept as 35 tracks): the files that go on past its end are marked and say why', async ({ workDir: work, app, page }) => {
  // as The Last Ninja +6 (TCS) in a 35-track D64: one file leaves the image at track 36, the next starts there.
  // fixtures/d64/mimir-demo.d64 made so: "RASTER DEMO" (49 blocks) goes on at 36/0 after its first block, "SPRITE"
  // starts at 36/8, "NOTES" stays whole
  const img = new Uint8Array(readFileSync(join(repoDir, 'fixtures/d64/mimir-demo.d64')));
  const off = (t: number, s: number) => { let n = 0; for (let i = 1; i < t; i++) n += i <= 17 ? 21 : i <= 24 ? 19 : i <= 30 ? 18 : 17; return (n + s) * 256; };
  const dir = off(18, 1), first = off(img[dir + 3], img[dir + 4]);
  img[first] = 36; img[first + 1] = 0;
  img[dir + 32 + 3] = 36; img[dir + 32 + 4] = 8;
  const cutDisk = join(work, 'cut.d64');
  writeFileSync(cutDisk, img);

  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [cutDisk] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted cut.d64: "MIMIR DEMO", 3 files')).toBeVisible();
  await openSection(page, 'Disk');
  const rows = page.getByRole('list', { name: 'Files on cut.d64' }).getByRole('listitem');
  await expect(rows).toHaveText([/49\s*"RASTER DEMO"\s*PRG/, /1\s*"SPRITE"\s*PRG/, /1\s*"NOTES"\s*SEQ/]);
  await expect(rows.nth(0)).toHaveClass(/\bcut\b/);
  await expect(rows.nth(1)).toHaveClass(/\bcut\b/);
  await expect(rows.nth(2)).not.toHaveClass(/\bcut\b/);
  await expect(rows.nth(1)).toHaveAttribute('title', /^"SPRITE" starts at track 36 sector 8, past the end of this 35-track image: .* none of its 1 block is here/);
  await expect(page.locator('.disk-cut')).toHaveText('Cut short: this image holds 35 tracks, and "RASTER DEMO", "SPRITE" go on past them');

  // a click says why it does not open, and opens nothing
  await rows.nth(0).click();
  await expect(toast(page, '"RASTER DEMO" goes on at track 36 sector 0, past the end of this 35-track image: the disk had more tracks than were copied into the image, so 1 of its 49 blocks is here and the rest is not. Another copy of the release may have it whole')).toBeVisible();
  await expect(page.locator('.file-name').filter({ hasText: 'RASTER DEMO' })).toHaveCount(0);
});

test('the disk as a C64 lists it (Settings → General), and Mimir\'s list again', async ({ app, page }) => {
  // fixtures/d64/mimir-demo.d64: "RASTER DEMO" (49 blocks), "SPRITE", "NOTES" (SEQ); LIST of it on a C64 is checked
  // cell by cell against VICE in packages/core/test/dirlist.test.ts
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files')).toBeVisible();
  await openSection(page, 'Disk');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const look = async (value: 'c64' | 'mimir') => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settings.getByRole('tab', { name: 'General', exact: true }).click();
    await settings.getByLabel('The disk and the tape in the Explorer').selectOption(value);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  };
  const screen = page.getByRole('list', { name: 'Files on mimir-demo.d64, as a C64 lists them' });
  const item = (name: string) => screen.locator(`[role=listitem][aria-label*='"${name}"']`);

  await test.step('LOAD"$",8 and LIST: the C64\'s screen, a part of the listing per item', async () => {
    await look('c64');
    await expect(page.locator('.disk-row')).toHaveCount(0);
    await expect(page.locator('.disk-head')).toHaveCount(0);
    await expect.poll(() => screen.getByRole('listitem').evaluateAll(l => l.map(e => e.getAttribute('aria-label'))))
      .toEqual(['0 "MIMIR DEMO      " KR 2A', '49 "RASTER DEMO" PRG', '1 "SPRITE" PRG', '1    "NOTES"            SEQ', '613 BLOCKS FREE.', 'READY.']);
    // 27 columns of 8 pixels, a row of 8 for each line and the cursor's
    expect(await page.locator('.c64-screen canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([216, 56]);
    // blocks free is on the screen, not under it
    await expect(page.locator('.side-inner')).not.toContainText('613 blocks free');
  });

  await test.step('a file\'s rows open it, + adds it, ↑ ↓ go from file to file; Aa switches the character set', async () => {
    await item('RASTER DEMO').click();
    await expect(toast(page, 'Loaded RASTER DEMO.prg at $0801')).toBeVisible();
    await page.getByRole('button', { name: 'Add SPRITE to this project' }).click();
    await expect(toast(page, 'Loaded SPRITE.prg at $c000')).toBeVisible();
    await expectFiles(page, ['RASTER DEMO.prg', 'SPRITE.prg']);
    await expect(item('RASTER DEMO')).toHaveAttribute('aria-current', 'true');
    await expect(item('SPRITE')).toHaveAttribute('aria-current', 'true');
    // NOTES (SEQ) is on the screen but does not open
    await expect(item('NOTES')).not.toHaveAttribute('tabindex', '0');
    await item('RASTER DEMO').focus();
    await page.keyboard.press('ArrowDown');
    await expect(item('SPRITE')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item('SPRITE')).toBeFocused();
    const aa = page.getByRole('button', { name: 'Lower case character set' });
    await aa.click();
    await expect(aa).toHaveAttribute('aria-pressed', 'true');
    await aa.click();
    await expect(aa).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('Mimir\'s list again', async () => {
    await look('mimir');
    await expect(screen).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Lower case character set' })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Files on mimir-demo.d64', exact: true }).getByRole('listitem'))
      .toHaveText([/49\s*"RASTER DEMO"\s*PRG/, /1\s*"SPRITE"\s*PRG/, /1\s*"NOTES"\s*SEQ/]);
    await expect(page.locator('.side-inner')).toContainText('613 blocks free');
  });
});

test('open a cartridge: every bank is in the listing, one after the other, and the .crt is rebuilt', async ({ workDir: work, app, page }) => {
  // fixtures/crt/mimir-demo.crt (packages/core/test/crt.test.ts): a Magic Desk of 2 banks; bank 0 starts it (CBM80)
  // and shows bank 1's text. Each bank is a space of its own (spec 13.9b): bank 1's $8000 is $18000
  const crtPath = join(repoDir, 'fixtures/crt/mimir-demo.crt'), crt = readFileSync(crtPath);
  await waitForListing(page);
  const banks = page.getByRole('list', { name: 'Banks of mimir-demo.crt' });

  await test.step('File → Open a cartridge (.crt)…: every chip opens, and the Explorer lists the banks', async () => {
    await openSection(page, 'Files');
    await stubDialogs(app, { open: [crtPath] });
    await fromFileMenu(page, 'Open a cartridge (.crt)…');
    await expect(toast(page, 'Opened the cartridge mimir-demo.crt: Magic Desk (Domark, HES Australia), 2 banks of 8 KB (16 KB), 8K mode; bank00_8000.prg at $8000, bank01_8000.prg at $8000')).toBeVisible();
    await openSection(page, 'Cartridge');
    await expectFiles(page, ['bank00_8000.prg', 'bank01_8000.prg']);
    await expect(banks.getByRole('listitem')).toHaveText([/0\s*\$8000 · start\s*8 KB/, /1\s*\$8000\s*8 KB/]);
    for (const row of await banks.getByRole('listitem').all()) await expect(row).toHaveClass(/on/);
    await expect(page.locator('.disk-head').first()).toContainText('"MIMIR DEMO"');
    await expect.poll(() => page.locator('.side-sec').evaluateAll(s => s.map(e => e.getAttribute('aria-label'))))
      .toEqual(['Files', 'Cartridge', 'Program start', 'Memory map']);
    await expect(emptySections(page).getByRole('button')).toHaveText(['VICE quicksave', 'Loaders']);
    // both banks in the listing, each under its own file bar; bank 0's vectors and signature, and the code they start
    // (read once the analysis is done: on a slow machine, a laptop on battery say, it is still running here)
    await expect(statusBar(page)).not.toContainText('analysing');
    const rows = await listingRows(page);
    expect(rows.filter(r => /\.asm · bank \d+$/.test(r.text.trim())).map(r => r.text.trim())).toEqual(['bank00_8000.asm · bank 0', 'bank01_8000.asm · bank 1']);
    expect(rows.some(r => /^cart_vectors:/.test(r.text.trim()))).toBe(true);
    expect(rows.some(r => r.text.includes('.text "CBM80"'))).toBe(true);
    expect(rows.some(r => /^warm_start:/.test(r.text.trim()))).toBe(true);
    await expect(statusBar(page)).toContainText('bank 0 · $8009 · start');
    // the offset in the .crt, left of the address (as in SourceGen): the 64-byte header and bank 0's CHIP header first
    await expect(listing(page).locator('.row.cur .off')).toHaveText('+000059');
  });

  await test.step('a click on a bank goes to it; G takes a bank before the address', async () => {
    await banks.getByRole('listitem').nth(1).click();
    await expect(statusBar(page)).toContainText('bank 1 · $8000');
    // bank 1's data comes after bank 0's packet and its own CHIP header
    await expect(listing(page).locator('.row.cur .off')).toHaveText('+002060');
    await expect(listing(page).locator('.row.cur .off')).toHaveAttribute('title', 'Offset $2060 (8288) in mimir-demo.crt');
    // Offset in the listing's view hides the column, and shows it again
    expect(await listingView(page, 'Offset')).toBe(true);
    await listingView(page, 'Offset', false);
    await expect(listing(page).locator('.off')).toHaveCount(0);
    await listingView(page, 'Offset', true);
    await expect(listing(page).locator('.row.cur .off')).toHaveText('+002060');
    // the Inspector's memory map shows the cursor's bank
    await expect(page.locator('.insp-sec .sec-head').first()).toContainText('Memory map · bank 1');
    await page.keyboard.press('g');
    await page.locator('#goto-input').fill('0:8009');
    await page.locator('#goto-input').press('Enter');
    await expect(statusBar(page)).toContainText('bank 0 · $8009 · start');
  });

  await test.step('a name and a type set in bank 1 stay in bank 1', async () => {
    await page.keyboard.press('g');
    await page.locator('#goto-input').fill('1:8000');
    await page.locator('#goto-input').press('Enter');
    await page.keyboard.press('n');
    await page.getByLabel('Label at $8000').fill('bank1_text');
    await page.getByLabel('Label at $8000').press('Enter');
    await expect(statusBar(page)).toContainText('bank 1 · $8000 · bank1_text');
    const rows = await listingRows(page);
    expect(rows.filter(r => /^bank1_text:/.test(r.text.trim()))).toHaveLength(1);
    expect(rows.some(r => /^cart_vectors:/.test(r.text.trim()))).toBe(true);
  });

  await test.step('× leaves a bank out of the project, + adds it again', async () => {
    await banks.getByRole('listitem').nth(1).hover();
    await page.getByRole('button', { name: 'Leave bank 1 out of the project' }).click();
    await expectFiles(page, ['bank00_8000.prg']);
    await expect(banks.getByRole('listitem').nth(1)).toHaveClass(/out/);
    await page.getByRole('button', { name: 'Add bank 1 to this project' }).click();
    await expect(toast(page, 'Added bank 1 of mimir-demo.crt: bank01_8000.prg at $8000')).toBeVisible();
    await expectFiles(page, ['bank00_8000.prg', 'bank01_8000.prg']);
    // the name given in bank 1 is still there
    expect((await listingRows(page)).some(r => /^bank1_text:/.test(r.text.trim()))).toBe(true);
  });

  await test.step('Memory and Graphics show the bank picked over them; the cursor goes along, to the same address', async () => {
    await page.keyboard.press('g');
    await page.locator('#goto-input').fill('0:8009');
    await page.locator('#goto-input').press('Enter');
    await page.getByRole('tab', { name: 'Memory' }).click();
    const pick = page.getByLabel('Cartridge bank');
    const row = page.getByLabel('Memory dump').locator('.mon-row', { has: page.locator('.mon-adr', { hasText: /C:8000/ }) });
    await expect(pick).toHaveValue('0');
    await expect(pick.locator('option')).toHaveText(['All banks', '0 · $8000 · start', '1 · $8000']);
    // bank 0's cartridge vectors and CBM80, then bank 1's text at the same address
    await expect(row).toContainText('09 80 34 80  c3 c2 cd 38');
    // the bank before the row's >C:
    await expect(row.locator('.mon-adr')).toHaveText(/^0 >C:8000/);
    await pick.selectOption('1');
    await expect(statusBar(page)).toContainText('bank 1 · $8009');
    await expect(row).toContainText('0d 09 0d 09  12 20 13 14');
    await expect(row.locator('.mon-adr')).toHaveText(/^1 >C:8000/);
    await expect(page.locator('.monv .gfxv-info')).toContainText('$8009 = $04');
    await expect(page.getByRole('button', { name: 'Next bank' })).toBeDisabled();
    // Graphics shows the cursor's bank too, and the arrow steps back to bank 0
    await page.getByRole('tab', { name: 'Graphics' }).click();
    await expect(pick).toHaveValue('1');
    await page.getByRole('button', { name: 'Previous bank' }).click();
    await expect(pick).toHaveValue('0');
    await expect(statusBar(page)).toContainText('bank 0 · $8009');
    await expect(page.getByRole('button', { name: 'Previous bank' })).toBeDisabled();
    // a bank out of the project is in the list, but cannot be picked until + adds it
    await banks.getByRole('listitem').nth(1).hover();
    await page.getByRole('button', { name: 'Leave bank 1 out of the project' }).click();
    await expect(pick.locator('option')).toHaveText(['0 · $8000 · start', '1 · $8000 (not in the project)']);
    await expect(pick.locator('option').nth(1)).toBeDisabled();
    await expect(pick).toHaveValue('0');
    await page.getByRole('button', { name: 'Add bank 1 to this project' }).click();
    await expect(pick.locator('option[value="1"]')).toBeEnabled();
    // the listing has bank 1 again once its analysis is in (the option is enabled as + adds it, before that): bank 0
    // alone is analysed without banks, and the status bar then shows the cursor without its bank. Scrolled before
    // that, the listing ends in bank 0, and Memory rightly opens there
    await expect(statusBar(page)).toContainText('bank 0 · $8009');
    await page.getByRole('tab', { name: 'Listing' }).click();
    // the listing scrolled into bank 1 (the cursor stays in bank 0, off screen): Memory opens in bank 1, there
    // (asked again until the listing has drawn its rows there: two frames are not always enough, and with none of them
    // drawn yet there is no address to read, NaN). Bank 1's lines are 460 px, less than the listing's height in the
    // window the tests have (516 px since the banner over it is one line), so the window is made lower: the listing
    // scrolled to its end then starts in bank 1. It stays so for the next step, which opens Memory where the listing is
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1480, 760));
    await expect.poll(() => listing(page).evaluate(el => el.clientHeight)).toBeLessThan(400);
    let top = NaN;
    await expect.poll(async () => (top = await listing(page).evaluate(async el => {
      el.scrollTop = el.scrollHeight;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const rows = [...el.querySelectorAll<HTMLElement>('.row')].filter(r => r.querySelector('.adr')?.textContent?.trim()).sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top));
      return parseInt(rows.find(r => parseFloat(r.style.top) >= el.scrollTop - 1)?.querySelector('.adr')?.textContent ?? '', 16);
    })), { timeout: 10_000 }).not.toBeNaN();
    await page.getByRole('tab', { name: 'Memory' }).click();
    await expect(pick).toHaveValue('1');
    await expect(statusBar(page)).toContainText('bank 0 · $8009');
    // the dump's top row holds the listing's top address, and bank 1's bytes are shown
    await expect.poll(() => page.getByLabel('Memory dump').evaluate(el => {
      const row = [...el.querySelectorAll<HTMLElement>('.mon-row')].find(r => parseFloat(r.style.top) <= el.scrollTop + 1 && parseFloat(r.style.top) + 20 > el.scrollTop + 1);
      return parseInt(/C:([0-9a-f]{4})/.exec(row?.textContent ?? '')?.[1] ?? '', 16);
    })).toBe(top - (top % 16));
    await expect(row).toContainText('0d 09 0d 09');
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('All banks shows every bank in Memory and Graphics, and is All banks in one .asm', async () => {
    const pick = page.getByLabel('Cartridge bank'), one = page.getByRole('checkbox', { name: 'All banks in one .asm' });
    const dump = page.getByLabel('Memory dump');
    await page.getByRole('tab', { name: 'Memory' }).click();
    await pick.selectOption('all');
    await expect(one).toBeChecked();
    // the dump starts where the listing was, in bank 1: its line over its rows, at bank addresses
    await expect(dump.locator('.mon-bank', { hasText: 'bank 1' })).toHaveText('bank 1 · $8000–$9fff');
    // a command takes the bank before the address: bank 0 is before bank 1
    const command = async (c: string) => { await page.getByLabel('Monitor command').fill(c); await page.getByLabel('Monitor command').press('Enter'); };
    await command('m 0:8000');
    await expect(dump.locator('.mon-bank', { hasText: 'bank 0' })).toHaveText('bank 0 · $8000–$9fff');
    await expect(statusBar(page)).toContainText('bank 0 · $8000');
    await expect(page.locator('.monv .gfxv-info')).toContainText('0:$8000 = $09');
    await command('m 1:8000');
    await expect(statusBar(page)).toContainText('bank 1 · $8000');
    await expect(page.locator('.monv .gfxv-info')).toContainText('1:$8000 = $0d');
    // each row has its own bank before its >C:
    await expect(dump.locator('.mon-row', { has: page.locator('.mon-adr', { hasText: /^1 >C:8000/ }) })).toContainText('0d 09 0d 09');
    await command('ii 0:8000');
    await expect(dump.locator('.mon-adr', { hasText: /^0 \*C:8000/ })).toBeVisible();
    await command('m 1:8000');
    // Graphics lays both banks out, one after the other
    await page.getByRole('tab', { name: 'Graphics' }).click();
    await expect(pick).toHaveValue('all');
    await expect(page.locator('.gfxv-row.bank-top')).toHaveCount(2);
    await expect(page.locator('.gfxv-row.bank-top').nth(1)).toContainText('1:$8000');
    await expect(page.locator('.gfxv-info')).toContainText('cursor 1:$8000');
    // the checkbox off: one bank again, the cursor's
    await one.uncheck();
    await expect(pick).toHaveValue('1');
    await expect(page.locator('.gfxv-row.bank-top')).toHaveCount(0);
    // on with the checkbox, off by picking one bank
    await one.check();
    await expect(pick).toHaveValue('all');
    await pick.selectOption('0');
    await expect(one).not.toBeChecked();
    await expect(statusBar(page)).toContainText('bank 0 · $8000');
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('F7 verifies both banks and the cartridge rebuilt from them', async () => {
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    await expect(page.locator('.build-log')).toContainText('bank01_8000.asm');
    await expect(page.locator('.build-log')).toContainText('Built-in cartridge OK: mimir-demo.crt 16480 / 16480 bytes identical to mimir-demo.crt');
  });

  await test.step('Ctrl+E exports every bank\'s source, the cartridge\'s, and the image they build', async () => {
    const out = join(work, 'export');
    await stubDialogs(app, { open: [out] });
    await page.keyboard.press('Control+e');
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    expect(readdirSync(out)).toEqual(expect.arrayContaining(['bank00_8000.asm', 'bank01_8000.asm', 'mimir-demo.crt.asm', 'build.bat', 'out', 'original']));
    expect(readdirSync(out)).not.toContain('banks');
    expect(readFileSync(join(out, 'bank01_8000.asm'), 'utf8')).toContain('bank1_text:');
    expect(readFileSync(join(out, 'out', 'mimir-demo.crt'))).toEqual(crt);
    expect(readFileSync(join(out, 'original', 'mimir-demo.crt'))).toEqual(crt);
    expect(readFileSync(join(out, 'build.bat'), 'utf8')).toMatch(/mimir-demo\.crt\.asm -odir out[^\n]*\r\nstart "" "%VICE%" .*-cartcrt out\\mimir-demo\.crt/);
  });

  await test.step('Build & Run attaches the rebuilt cartridge in VICE', async () => {
    // VICE itself is not started: a Windows program that ends at once stands in for it (the real VICE starting the
    // cartridge is tested in packages/core/test/vice.integration.test.ts)
    const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
    test.skip(!existsSync(standIn), 'needs where.exe');
    await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
    // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
    await fromBuildMenu(page, /^VICE/);
    await expect(toast(page, /^VICE started the cartridge mimir-demo\.crt/)).toBeVisible({ timeout: 120_000 });
    const log = await page.locator('.build-log').innerText();
    const started = /> VICE started \(pid -?\d+\): the cartridge (.+?\.crt) attached \(-cartcrt\)/.exec(log);
    expect(started, log.slice(-600)).toBeTruthy();
    expect(readFileSync(started![1])).toEqual(crt);
  });
});

test('a cartridge with every bank in one .asm: the listing, the source, verify and export', async ({ workDir: work, app, page }) => {
  // spec 13.9c: All banks in one .asm (Explorer → Cartridge) makes mimir-demo.crt.asm, which writes the whole image
  const crtPath = join(repoDir, 'fixtures/crt/mimir-demo.crt'), crt = readFileSync(crtPath);
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [crtPath] });
  await fromFileMenu(page, 'Open a cartridge (.crt)…');
  await expect(toast(page, /^Opened the cartridge mimir-demo\.crt/)).toBeVisible();
  await openSection(page, 'Cartridge');
  const one = page.getByRole('checkbox', { name: 'All banks in one .asm' });

  await test.step('the box makes one source of every bank, under one file bar', async () => {
    await expect(one).not.toBeChecked();
    await one.check();
    await expect(one).toBeChecked();
    // the listing comes when the worker has rendered it as one source
    await expect.poll(async () => (await listingRows(page)).filter(r => /\.asm( · |$)/.test(r.text.trim())).map(r => r.text.trim()))
      .toEqual(['mimir-demo.crt.asm · every bank']);
    const rows = await listingRows(page);
    expect(rows.some(r => r.text.trim() === '.namespace bank00 {')).toBe(true);
    expect(rows.some(r => r.text.trim() === '.namespace bank01 {')).toBe(true);
    expect(rows.some(r => r.text.includes('.segmentout [segments="Bank01_8000"]'))).toBe(true);
    // editing goes on as before: a name in bank 1 (the box has the focus: the listing gets it back)
    await listing(page).locator('.row.cur').click();
    await page.keyboard.press('g');
    await page.locator('#goto-input').fill('1:8000');
    await page.locator('#goto-input').press('Enter');
    await page.keyboard.press('n');
    await page.getByLabel('Label at $8000').fill('bank1_text');
    await page.getByLabel('Label at $8000').press('Enter');
    await expect(statusBar(page)).toContainText('bank 1 · $8000 · bank1_text');
  });

  await test.step('the source tab shows the one .asm', async () => {
    await page.getByRole('tab', { name: 'mimir-demo.crt.asm' }).click();
    await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 30_000 });
    // the source opens at the listing's cursor: its head is at the top
    await page.locator('.monaco-editor .view-lines').first().click();
    await page.keyboard.press('Control+Home');
    await expect(page.locator('.monaco-editor .view-lines').first()).toContainText('every bank of the cartridge in one source');
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('F7 verifies, and the export has the one source and a build that assembles it alone', async () => {
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    await expect(page.locator('.build-log')).toContainText('Built-in cartridge OK: mimir-demo.crt 16480 / 16480 bytes identical to mimir-demo.crt');
    const out = join(work, 'export-one');
    await stubDialogs(app, { open: [out] });
    await page.keyboard.press('Control+e');
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    const asm = readdirSync(out).filter(f => f.endsWith('.asm'));
    expect(asm).toEqual(['mimir-demo.crt.asm']);
    expect(readFileSync(join(out, 'mimir-demo.crt.asm'), 'utf8')).toMatch(/\.namespace bank01 \{\n\.segment Bank01_8000\n[\s\S]*bank1_text:/);
    expect(readFileSync(join(out, 'out', 'mimir-demo.crt'))).toEqual(crt);
    expect(readFileSync(join(out, 'build.bat'), 'utf8')).toMatch(/KICKASS%" mimir-demo\.crt\.asm -odir out[^\n]*\r\nstart "" "%VICE%" .*-moncommands out\\mimir-demo\.crt\.vs -cartcrt out\\mimir-demo\.crt/);
  });

  await test.step('off again: a source per chip', async () => {
    await one.uncheck();
    // the listing comes when the worker has rendered it again
    await expect.poll(async () => (await listingRows(page)).filter(r => /\.asm · bank \d+$/.test(r.text.trim())).map(r => r.text.trim()))
      .toEqual(['bank00_8000.asm · bank 0', 'bank01_8000.asm · bank 1']);
  });
});

test('a VICE snapshot that still holds packed data: Sindri goes on from it, and Unpack gives the program', async ({ app, page }) => {
  // fixtures/vsf/packed-menu.vsf (make-packed-menu.mon): fixtures/prg/packed-menu.prg in x64sc 3.10, stopped where it
  // waits for a key at $07f8, in front of the demo packed by fakePack. Going on from there needs VICE's ROMs
  test.skip(!process.env.C64_ROMS && !existsSync('C:\\C64\\VICE'), 'needs VICE\'s ROMs');
  await waitForListing(page);
  await openSection(page, 'Files');
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/packed-menu.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, 'Loaded packed-menu.prg at $0200')).toBeVisible();
  await expect(bar).toContainText('packed-menu.prg is packed.', { timeout: 30_000 });
  await expect(bar).toContainText(/Going on from the snapshot \(the CPU at \$07f8\), Sindri peels off 2 layers: an unknown mover at \$07f8 .*, then an unknown decoder at \$0340 .*; the packed data was at \$090e-\$390c; the program starts at \$0810/);
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(toast(page, 'Unpacked packed-menu.prg: 65024 bytes at $0200-$ffff')).toBeVisible({ timeout: 30_000 });
  // (with the I/O the demo started in, as the snapshot's VIC-II had it: Saved.io)
  await expect(done).toContainText(/packed-menu-unpacked\.prg, \$0200-\$ffff, starting at \$0810 and the I\/O it started in \(\d+ steps?: [^)]*\) \(set as the program start\)\./);
  await done.getByText('Layer report').click();
  await expect(done.locator('.unpack-log')).toContainText('Snapshot: going on from where it was taken, the CPU at $07f8');
  await expect(bar).toHaveCount(0);
});

test('a file opened from a mounted disk is unpacked with the disk in a 1541', async ({ app, page }) => {
  // fixtures/d64/kernal-load.d64: BOOT loads PART2 ($c000) with LOAD "PART2",8,1 through the KERNAL and jumps to it.
  // The 1541 needs VICE's DOS ROM, which a machine without VICE does not have.
  const vice = 'C:\\C64\\VICE';
  const drives = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'DRIVES'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !drives(), 'needs VICE\'s ROMs');
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/kernal-load.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await openSection(page, 'Disk');
  await page.getByRole('list', { name: 'Files on kernal-load.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
  const bar = page.locator('.pack-bar');
  await expect(bar).toContainText('BOOT.prg is packed.', { timeout: 30_000 });
  await expect(bar).toContainText(/Sindri peels off 1 layer: an unknown decruncher at \$080d \(fingerprint [0-9a-f]{8}\); the program starts at \$c000/);
  // BOOT holds the KERNAL LOAD (jsr $ffd5 at $0821): opening it opened Loaders, and Program start for its SYS
  const expanded = (name: string) => page.getByRole('region', { name, exact: true }).locator('.sec-toggle');
  await expect(expanded('Loaders')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('region', { name: 'Loaders', exact: true }).getByLabel('KERNAL LOAD')).toBeVisible();
  await expect(expanded('Program start')).toHaveAttribute('aria-expanded', 'true');
  // folded up, to see what the unpacked program opens
  await expanded('Loaders').click();
  await expanded('Program start').click();
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(toast(page, 'Unpacked BOOT.prg: 609 bytes at $c000-$c260')).toBeVisible({ timeout: 30_000 });
  const done = page.locator('.unpack-bar');
  // (with the I/O the KERNAL's LOAD from the disk left: CIA 2's serial lines, CIA 1's timer B)
  await expect(done).toContainText("BOOT-unpacked.prg, $c000-$c260, starting at $c000 and the I/O it started in (4 steps: CIA 2's port A, CIA 1's timer B) (set as the program start).");
  await done.getByText('Layer report').click();
  await expect(done.locator('.unpack-log')).toContainText(/Drive: 1541 with "LOADER DISK" LD, \d+ bytes read/);
  // the unpacked program (PART2's loop at $c000) is a load: the start Sindri set opens Program start, and Loaders, with
  // no loader, is a name in the line of empty sections (spec 14.1, Tomma sektioner)
  await expect(expanded('Files')).toHaveAttribute('aria-expanded', 'false');
  await expect(expanded('Program start')).toHaveAttribute('aria-expanded', 'true');
  await expect(statusBar(page)).not.toContainText('analysing');
  await expect(emptySections(page).getByRole('button', { name: 'Loaders' })).toBeVisible();
  await expectFiles(page, ['BOOT-unpacked.prg']);
});

test('a disk mounted with its next side in the folder: Sindri turns to it when the program asks', async ({ app, page }) => {
  // fixtures/d64/turn-disk-a.d64: BOOT prints TURN DISK AND PRESS SPACE, waits for a key and loads PART2, which only
  // turn-disk-b.d64 has. Needs VICE's ROMs, as above.
  const vice = 'C:\\C64\\VICE';
  const drives = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'DRIVES'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !drives(), 'needs VICE\'s ROMs');
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/turn-disk-a.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'turn-disk-b.d64 mounted after it, ready to go into drive 8 when the program asks (the Disk section\'s buttons, Alt+N the next; Sindri turns to them itself)')).toBeVisible();
  const section = await openSection(page, 'Disk');
  await expect(section.getByRole('group', { name: 'Disks mounted' }).getByRole('button')).toHaveText(['1', '2', 'Next']);
  await page.getByRole('list', { name: 'Files on turn-disk-a.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
  const bar = page.locator('.pack-bar');
  await expect(bar).toContainText('the program starts at $c000', { timeout: 60_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  const done = page.locator('.unpack-bar');
  await expect(done).toContainText('starting at $c000', { timeout: 60_000 });
  await done.getByText('Layer report').click();
  await expect(done.locator('.unpack-log')).toContainText(/Drive: 1541 with "SIDE 1" S1, then "SIDE 2" S2 at \d+\.\d s, \d+ bytes read/);
});

test('several disks and tapes mounted: a button puts a specific one or the next into drive 8 (or the datasette), Alt+N and the palette too; one taken out, more added', async ({ app, page }) => {
  await waitForListing(page);
  await openSection(page, 'Files');
  const d64 = (n: string) => join(repoDir, 'fixtures/d64', n), tap = (n: string) => join(repoDir, 'fixtures/tap', n);
  await stubDialogs(app, { open: [d64('mimir-demo.d64'), d64('turn-disk-b.d64'), d64('turn-disk-a.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  // in the order they go in: the release's first side and its next, then the others by name
  await expect(toast(page, /^Mounted turn-disk-a\.d64: "SIDE 1", 1 file; turn-disk-b\.d64, mimir-demo\.d64 mounted after it/)).toBeVisible();
  const section = await openSection(page, 'Disk');
  const disks = section.getByRole('group', { name: 'Disks mounted' });
  const disk = (n: number, name: string) => disks.getByRole('button', { name: `Disk ${n}: ${name}` });
  await expect(disks.getByRole('button')).toHaveText(['1', '2', '3', 'Next']);
  await expect(disk(1, 'turn-disk-a.d64')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('list', { name: 'Files on turn-disk-a.d64' })).toContainText('BOOT');

  // a specific one: its directory in the Explorer
  await disk(3, 'mimir-demo.d64').click();
  await expect(toast(page, /^Drive 8: disk 3 of 3, mimir-demo\.d64: "MIMIR DEMO", 3 files/)).toBeVisible();
  await expect(disk(3, 'mimir-demo.d64')).toHaveAttribute('aria-pressed', 'true');
  await expect(disk(1, 'turn-disk-a.d64')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('list', { name: 'Files on mimir-demo.d64' })).toBeVisible();
  // the next (after the last, the first): Next, Alt+N, Alt+Shift+N the one before, and the palette
  await disks.getByRole('button', { name: 'Next' }).click();
  await expect(disk(1, 'turn-disk-a.d64')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Alt+n');
  await expect(disk(2, 'turn-disk-b.d64')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('list', { name: 'Files on turn-disk-b.d64' })).toContainText('PART2');
  await page.keyboard.press('Alt+Shift+N');
  await expect(disk(1, 'turn-disk-a.d64')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+Shift+P');
  const q = page.getByRole('textbox', { name: 'Command' });
  await q.fill('Disk 3 into drive 8');
  await q.press('Enter');
  await expect(disk(3, 'mimir-demo.d64')).toHaveAttribute('aria-pressed', 'true');

  // one taken out (a right-click): the others stay, the one in the drive too
  await disk(2, 'turn-disk-b.d64').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Take turn-disk-b.d64 out of the disks mounted' }).click();
  await expect(disks.getByRole('button')).toHaveText(['1', '2', 'Next']);
  await expect(disk(2, 'mimir-demo.d64')).toHaveAttribute('aria-pressed', 'true');
  // more added beside them (+): after them, the one in the drive stays
  await stubDialogs(app, { open: [d64('turn-disk-b.d64')] });
  await section.getByRole('button', { name: 'Add disk images' }).click();
  await expect(toast(page, /^Added turn-disk-b\.d64: 3 disks mounted, mimir-demo\.d64 stays in drive 8/)).toBeVisible();
  await expect(disk(3, 'turn-disk-b.d64')).toHaveAttribute('aria-pressed', 'false');
  await expect(disk(2, 'mimir-demo.d64')).toHaveAttribute('aria-pressed', 'true');

  // tapes picked together: the first in the datasette, the other after it (the disks go out, as one tape takes them)
  await stubDialogs(app, { open: [tap('novaload-demo.tap'), tap('mimir-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted mimir-demo\.tap \(\d+ s\): .*; novaload-demo\.tap after it, ready to go into the datasette .*; ejected mimir-demo\.d64 and the other disks$/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Disk', exact: true })).toHaveCount(0);
  const tapeSection = await openSection(page, 'Tape');
  const tapes = tapeSection.getByRole('group', { name: 'Tapes there' });
  await expect(tapes.getByRole('button', { name: 'Tape 1: mimir-demo.tap' })).toHaveAttribute('aria-pressed', 'true');
  await tapes.getByRole('button', { name: 'Tape 2: novaload-demo.tap' }).click();
  await expect(toast(page, /^Datasette: tape 2 of 2, novaload-demo\.tap \(\d+ s\)/)).toBeVisible();
  await expect(tapes.getByRole('button', { name: 'Tape 2: novaload-demo.tap' })).toHaveAttribute('aria-pressed', 'true');
  await tapes.getByRole('button', { name: 'Next' }).click();
  await expect(tapes.getByRole('button', { name: 'Tape 1: mimir-demo.tap' })).toHaveAttribute('aria-pressed', 'true');
  // Eject: all of them
  await tapeSection.getByRole('button', { name: 'Eject tape' }).click();
  await expect(toast(page, 'Ejected mimir-demo.tap and the 1 other tape')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tape', exact: true })).toHaveCount(0);
});

test('open a VICE snapshot like a PRG', async ({ app, page }) => {
  // fixtures/vsf/raster-demo.vsf: x64sc 3.10 stopped in the demo's raster IRQ ($08c7)
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, 'Loaded raster-demo.prg at $0200 from a VICE 3.10 snapshot of a C64SC, PC $08c7, $01 = $37; traced from $08c7, $08b7; program start $0810')).toBeVisible();
  await openSection(page, 'Files');
  await expect(page.locator('.file-row', { hasText: 'raster-demo.prg' })).toContainText('$0200–$ffff');
  // the BASIC stub inside the RAM is the program start the analysis traces from; Build & Run restarts the snapshot
  const start = await openSection(page, 'Program start');
  await expect(start).toContainText(/\$0810\s*start/);
  await expect(start).toContainText('set by you');
  await expect(start).toContainText('VICE restarts the snapshot as it was taken (PC $08c7, $01 = $37); the start is for the analysis');

  await test.step('the listing and the .asm are where VICE\'s PC was when it saved the snapshot, not at the program start', async () => {
    await expect(statusBar(page)).toContainText('$08c7');
    await expect(listing(page).locator('.row.cur')).toBeInViewport();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('08c7');
    const pc = start.locator('.start-at', { hasText: 'snapshot PC' });
    await expect(pc).toContainText('$08c7');
    await expect(pc).toHaveAttribute('title', /^Where the CPU was when VICE saved the snapshot \(A \$\w\w {2}X \$\w\w {2}Y \$\w\w {2}SP \$\w\w {2}\$01 \$37 {2}NV-BDIZC [01]{8}\)/);
    // in the .asm, the line is marked and Monaco's own cursor is on it
    await page.getByRole('tab', { name: 'raster-demo.asm' }).click();
    const host = page.locator('.mon-host');
    await expect(host.locator('.mon-cur')).toBeVisible();
    await expect.poll(() => host.evaluate(el => {
      const top = (x: Element | null | undefined) => (x ? Math.round(x.getBoundingClientRect().top) : NaN);
      return top(el.querySelector('.cursors-layer .cursor')) === top(el.querySelector('.mon-cur'));
    })).toBe(true);
    // elsewhere and back: the PC row goes there again
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await goTo(page, 'start');
    await expect(statusBar(page)).toContainText('$0810');
    await pc.click();
    await expect(statusBar(page)).toContainText('$08c7');
  });
  await goTo(page, 'irq_08b7');
  await expect(statusBar(page)).toContainText('$08b7 · irq_08b7');
  await page.keyboard.press('F7');
  await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });

  await test.step('with the setting, the zero page and the stack come along: from $0002', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('tab', { name: 'Analysis', exact: true }).click();
    await settings.getByLabel('Include the zero page and the stack').check();
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
    await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
    await expect(toast(page, 'Loaded raster-demo.prg at $0002 from a VICE 3.10 snapshot')).toBeVisible();
    await openSection(page, 'Files');
    await expect(page.locator('.file-row', { hasText: 'raster-demo.prg' })).toContainText('$0002–$ffff');
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });
});

test('pack a VICE snapshot: Pack from leaves out the start of its RAM, so the decruncher has room', async ({ app, page }) => {
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, 'Loaded raster-demo.prg at $0200')).toBeVisible();
  await page.locator('nav.activity').getByRole('button', { name: 'Pack' }).click();
  for (const name of ['What to pack', 'Packed file', 'Self-extracting', 'Command']) await openSection(page, name);
  const view = page.locator('.pack-view'), cmd = view.getByLabel('Brokkr command'), from = view.getByLabel('Pack from');
  const failed = view.getByRole('status').filter({ hasText: 'Brokkr failed' }), card = view.getByRole('status', { name: 'Packed file' });

  await test.step('all of its RAM from $0200 leaves the decruncher no room: the view says so before and after Pack', async () => {
    await expect(from).toHaveValue('');
    await expect(from).toHaveAttribute('placeholder', '$0200');
    await expect(view).toContainText("The build fills memory from $0200 up, as a snapshot's RAM does, where a self-extracting file's decruncher works: there is no room for it.");
    await expect(cmd).toHaveText('brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(failed).toContainText('There is no room for the decruncher', { timeout: 120_000 });
    await expect(failed).toContainText('next to the program $0200–$ffff. The program fills memory from $0200 up, where the decruncher works: leave out its start with Pack from, under What to pack');
  });

  await test.step('Pack from $0800 in the failure leaves out $0200–$07ff, and the file decrunches to the rest', async () => {
    await failed.getByRole('button', { name: 'Pack from $0800' }).click();
    await expect(from).toHaveValue('$0800');
    await expect(view).toContainText('Leaves out $0200–$07ff (1536 bytes): after decrunching the program finds there what the decruncher left.');
    await expect(view).not.toContainText('there is no room for it');
    await expect(cmd).toHaveText('brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg,$0800,1536,63488');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText('raster-demo-brokkr.prg', { timeout: 120_000 });
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64: $0800–$ffff has the same 63488 bytes, and it starts at $0810");
  });

  await test.step('a Pack from that leaves out the SYS line, or all of it, says so; emptied, it packs all of it', async () => {
    await from.fill('$0900');
    await from.press('Enter');
    await expect(view).toContainText('Pack from $0900 leaves out the BASIC line, so there is no SYS to start from');
    await from.fill('$ffff');
    await from.press('Enter');
    await expect(view).toContainText('Leaves out $0200–$fffe');
    await from.fill('');
    await from.press('Enter');
    await expect(cmd).toHaveText('brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(view.getByRole('button', { name: 'Pack from $0800' })).toBeVisible();
  });
});

test('deep analysis from the Problems tab: a snapshot\'s ROM calls are not traced into the RAM below', async ({ app, page }) => {
  // the snapshot's RAM covers the KERNAL and BASIC ROM: the normal analysis traces their calls into it
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, 'Loaded raster-demo.prg at $0200')).toBeVisible();
  const tab = page.getByRole('tab', { name: /Problems/ });
  await tab.click();
  // a new project has the deep analysis on: off, the normal analysis traces the ROM calls into the RAM below
  const box = page.getByRole('checkbox', { name: 'Deep analysis' });
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(tab.locator('.count')).toHaveText('4');
  await expect(page.locator('.loglist .logrow', { hasText: 'BRK at $ffd2 ends the code path' })).toBeVisible();
  const result = page.getByRole('status', { name: 'Deep analysis result' });
  await expect(result).toContainText('analyses again until the problems are at a minimum');

  await box.check();
  // the four BRKs in the RAM below the ROM are solved: the calls reach the ROM
  await expect(result).toHaveText(/^4 → 0 problems in 3 rounds, \d+\.\d s: 4 solved, 0 decided · the Log tells what it left out$/, { timeout: 30_000 });
  await expect(tab.locator('.count')).toHaveText('0');
  await expect(page.locator('.bottom-body')).toContainText('No problems found.');
  await page.getByRole('tab', { name: /Analysis log/ }).click();
  await expect(page.locator('.loglist .logrow', { hasText: 'The JSR at $088f to $ffd2 reaches the KERNAL ROM there, so the RAM below it is not traced' })).toBeVisible();
  await page.keyboard.press('F7');
  await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });

  // the setting is the project's, in Settings too; off again, the problems are back
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('tab', { name: 'Analysis', exact: true }).click();
  await expect(settings.getByLabel('Deep analysis (slower)')).toBeChecked();
  await settings.getByLabel('Deep analysis (slower)').uncheck();
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await expect(tab.locator('.count')).toHaveText('4');
});

test('Build & Run restarts a VICE snapshot as it was taken, with the built program in its RAM', async ({ app, page }) => {
  // VICE itself is not started here: a Windows program that ends at once stands in for it (the real VICE restarting
  // a snapshot is tested in packages/core/test/vice.integration.test.ts)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  const vsf = join(repoDir, 'fixtures/vsf/raster-demo.vsf');
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  const build = page.getByRole('button', { name: 'Build & Run', exact: true });
  // (in Mimir's C64 as it starts: the menu beside it picks VICE)
  await expect(build).toHaveAttribute('title', /^Build with KickAss\.jar and run in Mimir's C64 \(F5\): Debug in Mimir going on/);
  await stubDialogs(app, { open: [vsf] });
  await openSection(page, 'Files');
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, 'Loaded raster-demo.prg at $0200 from a VICE 3.10 snapshot')).toBeVisible();
  await expect(build).toHaveAttribute('title', /^Build with KickAss\.jar and restart the snapshot in Mimir's C64 as it was taken, with the built program in its RAM \(F5\)/);
  await fromBuildMenu(page, /^VICE/);
  await expect(toast(page, 'VICE restarted the snapshot as it was taken (PC $08c7, $01 = $37), with the built program in its RAM')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('tab', { name: 'Build output' }).click();
  const log = await page.locator('.build-log').innerText();
  const started = /> VICE started \(pid -?\d+\): (.+?\.vsf)(?: with labels|,)/.exec(log);
  expect(started, log.slice(-600)).toBeTruthy();
  expect(log).toContain('the snapshot restarted as it was taken (PC $08c7, $01 = $37), the built program in its RAM');
  // the program is byte-identical, so the snapshot VICE gets is the one that was opened
  expect(readFileSync(started![1])).toEqual(readFileSync(vsf));
  // (and Build & Run restarts it in VICE from now on)
  await expect(build).toHaveAttribute('title', /^Build with KickAss\.jar and restart the snapshot in VICE as it was taken, with the built program in its RAM \(F5\)\. The arrow's menu runs it in Mimir's C64 instead$/);
});

test('loaders: the Explorer names the loader and lists its parts, which the listing and the source mark', async ({ app, page }) => {
  await waitForListing(page);
  await openSection(page, 'Files');
  const section = await openSection(page, 'Loaders');
  await expect(section).toContainText('No fast, IRQ or tape loader found, and no KERNAL LOAD.');

  // fixtures/prg/loader-demo.prg (packages/core/test/loaders.test.ts): an installer that sends drive code with M-W and
  // starts it with M-E, the drive code, and a Spindle 3 resident page at $0c00 that the program calls
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/loader-demo.prg')] });
  await fromFileMenu(page, 'Open PRG files…');
  await expect(toast(page, 'Loaded loader-demo.prg at $0801')).toBeVisible();
  const spindle = section.getByLabel('Spindle (lft)');
  await expect(spindle).toContainText('2-bit + ATN, synchronous; one resident page that the program calls with jsr, the VIC bank set through $dd02');
  await expect(spindle.locator('li')).toHaveText([/installer$/, /drive command$/, /drive command$/, /^\$0c00–\$0cff\s*on the C64$/, /^\$3000–\$302[0-9a-f]\s*drive code$/]);
  await expect(spindle.getByRole('button', { name: '$0c00–$0cff' })).toHaveAttribute('title', 'resident page (jsr here to load the next part)\nClick to go there');

  await test.step('a part goes to the listing, where it is marked', async () => {
    await spindle.getByRole('button', { name: '$0c00–$0cff' }).click();
    await expect(statusBar(page)).toContainText('$0c00');
    await expect(listing(page).locator('.row .syn-comment.mark', { hasText: '// ==== Spindle (lft): resident page (jsr here to load the next part) ====' })).toBeVisible();
    await expect(listing(page).locator('.row.hdr .hdr-loader').first()).toHaveText('Spindle');
    await spindle.getByRole('button', { name: /^\$3000–/ }).click();
    await expect(listing(page).locator('.row .syn-comment.mark', { hasText: '// ==== Spindle (lft): code for the 1541' })).toBeVisible();
  });

  await test.step('the analysis log says it too, and the build still verifies', async () => {
    await page.getByRole('tab', { name: 'Analysis log' }).click();
    await expect(page.locator('.loglist .logrow', { hasText: 'Loader: Spindle (lft): 2-bit + ATN' })).toBeVisible();
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });
});

test('the Spindle script: a tab when Pefchain drivers are in memory, a row per script line that goes to its driver', async ({ app, page }) => {
  await waitForListing(page);
  await openSection(page, 'Files');
  await expect(page.getByRole('tab', { name: /Spindle script/ })).toHaveCount(0);

  // fixtures/prg/spindle-demo.prg (packages/core/test/spindle.test.ts): the drivers pefchain 3.1 built for five small
  // parts, `space`, `f0 = 05`, `| f0 = 20`, `-`, `@` and its blank part that stays
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/spindle-demo.prg')] });
  await fromFileMenu(page, 'Open PRG files…');
  await expect(toast(page, 'Loaded spindle-demo.prg at $0400')).toBeVisible();
  // the drivers are in the program, not on a mounted disk: the tab is not marked as a disk's script
  await expect(page.getByRole('tab', { name: /Spindle script/ })).not.toHaveClass(/disk-script/);
  await page.getByRole('tab', { name: /Spindle script/ }).click();
  await expect(page.getByRole('tab', { name: /Spindle script/ })).toContainText('6');
  const table = page.getByRole('table', { name: 'Spindle script' });
  await expect(table.locator('tbody td.script-line')).toHaveText(['part1.pef space', 'part2.pef f0 = 05', '| f0 = 20', 'part3.pef -', 'part4.pef @', '- stay']);
  await expect(table.locator('tbody tr').nth(1).locator('td').last()).toHaveText('its | line');
  await expect(table.locator('tbody tr').last().locator('td').last()).toHaveText('the end of the demo');

  await test.step('a row goes to its driver, marked in the listing; a routine goes to the routine', async () => {
    await table.locator('tbody tr').nth(3).locator('td').first().click();
    await expect(statusBar(page)).toContainText('$1201 · part3_driver');
    await expect(listing(page).locator('.row .syn-comment.mark', { hasText: '// ==== Spindle part 3: its driver (script line "part3.pef -") ====' })).toBeVisible();
    await table.locator('tbody tr').nth(4).getByRole('button', { name: 'part4_fadeout' }).click();
    await expect(statusBar(page)).toContainText('$1314 · part4_fadeout');
  });

  await test.step('it copies the script as Pefchain reads it, and the build still verifies', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the Spindle script')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n');
    expect(text.split('\n').slice(2, 4)).toEqual([
      'part1.pef     space      # driver $108c: prepare $1000, setup $1001, irq $1006, fadeout $1013, cleanup $1015; loads',
      'part2.pef     f0 = 05    # driver $1115: setup $1100, irq $1105, main $1112',
    ]);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('a program without drivers has no such tab, and the panel goes back to the log', async () => {
    await page.getByRole('tab', { name: /Spindle script/ }).click();
    await page.getByRole('button', { name: 'Demo', exact: true }).click();
    await expect(page.getByRole('tab', { name: /Spindle script/ })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /Analysis log/ })).toHaveAttribute('aria-selected', 'true');
  });
});

test('a mounted Spindle 3 disk: its load script in the Spindle script tab, each chunk opened as a PRG, all added and saved', async ({ app, page, workDir }) => {
  // fixtures/d64/spindle-demo.d64 (packages/core/test/spindle-disk.test.ts): 4 jobs, labels 01, 02 and 1f, a jump after
  // the last one, and the boot program going to $0800
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/spindle-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted spindle-demo.d64: "SPINDLE DEMO", 1 file, a Spindle 3 disk with 4 jobs')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Spindle 3 disk: 4 jobs the loader reads, not files');

  await test.step('the panel marks the tab of the disk\'s load script, so it is seen', async () => {
    const tab = page.getByRole('tab', { name: /Spindle script/ });
    await expect(tab).toHaveClass(/disk-script/);
    await expect(tab).toHaveAttribute('title', 'Read from the mounted disk spindle-demo.d64');
    await expect(tab).toHaveAttribute('aria-selected', 'false');
    await expect(tab).toBeInViewport();
    // in the accent while it is not open, unlike the other tabs not open
    const color = (name: RegExp) => page.getByRole('tab', { name }).evaluate(e => getComputedStyle(e).color);
    expect(await color(/Spindle script/)).not.toBe(await color(/^Messages/));
  });

  await test.step('the Explorer opens the load script, a row per chunk', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Load script' }).click();
    await expect(page.getByRole('tab', { name: /Spindle script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.spindle-head').first()).toContainText('Load script of spindle-demo.d64 (Spin, Spindle 3): 4 jobs, 6 chunks');
    const table = page.getByRole('table', { name: 'Spindle load script' });
    await expect(table.locator('tbody tr td:nth-child(4)')).toHaveText(['job01_0800.bin', 'job01_1000.bin', 'job02_4000.bin', 'job02_6000.bin', 'job03_2000.bin', 'job04_cf00.bin']);
    await expect(table.locator('tbody tr').nth(4).locator('td').first()).toHaveText('302:1f:');
    await expect(table.locator('tbody tr').nth(5).locator('td').nth(4)).toHaveText('then jumps to $307a · loads under I/O');
  });

  await test.step('a row opens its chunk as a PRG, + adds one', async () => {
    const table = page.getByRole('table', { name: 'Spindle load script' });
    await table.getByRole('row', { name: /job01_0800/ }).click();
    await expect(toast(page, 'Loaded job01_0800.prg at $0800')).toBeVisible();
    // the chunk in the project is marked in the script
    await expect(inProject(table, 4)).toHaveText(['job01_0800.bin']);
    await table.getByRole('button', { name: 'Add job02_4000.bin to this project' }).click();
    await expectFiles(page, ['job01_0800.prg', 'job02_4000.prg']);
    await expect(inProject(table, 4)).toHaveText(['job01_0800.bin', 'job02_4000.bin']);
    await expect(listing(page).locator('.row', { hasText: 'sta VIC_BORDER_COLOR' }).first()).toBeVisible();
  });

  await test.step('it copies the script as Spin reads it', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the load script')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n');
    expect(text.split('\n').slice(2, 6)).toEqual(['# spin -e 0800', '', 'job01_0800.bin     0800    # $0800-$080a, 11 bytes', 'job01_1000.bin     1000    # $1000-$1257, 600 bytes']);
  });

  await test.step('Export files to project needs a project: the work becomes one, then a source per job in a folder named after the disk', async () => {
    const dialog = page.getByRole('dialog', { name: 'Export files to project needs a project' });
    await page.getByRole('button', { name: 'Export files to project' }).click();
    await expect(dialog).toContainText('Export files to project writes the 4 sources of spindle-demo.d64 in a folder of the project, spindle-demo. The work becomes the project first, as Save makes it one.');
    await expect(dialog).toContainText('Moves there: the project (its files, labels, comments, bookmarks and patches)');
    // Cancel leaves the work as it was
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: /^No project/ })).toBeVisible();
    // the project is named after the disk, and goes where the user picks
    await page.getByRole('button', { name: 'Export files to project' }).click();
    await expect(dialog.getByLabel('Name')).toHaveValue('spindle-demo');
    const parent = join(workDir, 'projects'), dir = join(parent, 'spindle-demo'), out = join(dir, 'spindle-demo');
    mkdirSync(parent, { recursive: true });
    await stubDialogs(app, { open: [parent] });
    await dialog.getByRole('button', { name: 'Change…' }).click();
    await dialog.getByRole('button', { name: 'Create project and export the files' }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, `Created the project spindle-demo in ${dir}: the work is saved there`)).toBeVisible();
    await expect(toast(page, `Exported 4 sources of spindle-demo.d64 to ${out}, 2 of them with the files one load call loads, each in a segment written as its own PRG: every one assembles to the same bytes again`)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Project spindle-demo' })).toBeVisible();
    // the project's listing stays as it was
    await expectFiles(page, ['job01_0800.prg', 'job02_4000.prg']);
    expect(readdirSync(out).sort()).toEqual(['include', 'job01.asm', 'job02.asm', 'job03.asm', 'job04.asm', 'original']);
    const job02 = readFileSync(join(out, 'job02.asm'), 'utf8').split('\n');
    expect(job02[0]).toBe('// job02 — job 2 of spindle-demo.d64, re-assembled by Mimir Studio · Kick Assembler 5.x');
    expect(job02.filter(l => l.startsWith('.file'))).toEqual(['.file [name="job02_4000.prg", segments="Job02_4000"]', '.file [name="job02_6000.prg", segments="Job02_6000"]']);
    expect(job02.filter(l => l.startsWith('#import'))).toEqual(['#import "include/c64-hardware.asm"']);
    expect(readdirSync(join(out, 'original')).sort()).toEqual(['job01_0800.prg', 'job01_1000.prg', 'job02_4000.prg', 'job02_6000.prg', 'job03.prg', 'job04.prg']);
    expect(existsSync(join(out, 'include', 'c64-hardware.asm'))).toBe(true);
  });

  await test.step('Save files… saves every chunk as the script names it and as a PRG, with the script', async () => {
    const out = join(workDir, 'spindle-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 6 chunks of spindle-demo\.d64's jobs to .*, and spindle-demo-spin\.txt, the load script Spin reads$/)).toBeVisible();
    const names = ['job01_0800', 'job01_1000', 'job02_4000', 'job02_6000', 'job03_2000', 'job04_cf00'];
    expect(readdirSync(out).sort()).toEqual([...names.flatMap(n => [`${n}.bin`, `${n}.prg`]), 'spindle-demo-spin.txt'].sort());
    const bin = readFileSync(join(out, 'job01_1000.bin')), prg = readFileSync(join(out, 'job01_1000.prg'));
    expect(bin.length).toBe(600);
    expect([...prg.subarray(0, 2)]).toEqual([0x00, 0x10]);
    expect(prg.subarray(2)).toEqual(bin);
    expect(readFileSync(join(out, 'spindle-demo-spin.txt'), 'utf8').split('\n')).toContain('job01_1000.bin     1000    # $1000-$1257, 600 bytes');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Spindle script/ })).toHaveCount(0);
  });
});

test('a Spindle job whose code plays a PETSCII animation: the file with its frames is labelled, and not called packed', async ({ app, page }) => {
  // fixtures/d64/petscii-anim.d64 (packages/core/test/petscii-anim.test.ts): job 2 holds the stream at $8000, the tables
  // at $9000/$9100 and the code at $c000; 12 frames, "MIMIR" sliding in (8) and flashing (4)
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/petscii-anim.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted petscii-anim\.d64: .*a Spindle 3 disk with 2 jobs/)).toBeVisible();
  await openSection(page, 'Disk');
  await page.locator('.disk-spindle').getByRole('button', { name: 'Load script' }).click();
  const table = page.getByRole('table', { name: 'Spindle load script' });
  const cell = (row: number, col: number) => table.locator('tbody tr').nth(row).locator('td').nth(col);

  await test.step('the script says which job plays an animation, and labels the file that holds its frames', async () => {
    await expect(cell(1, 4)).toHaveText(/^PETSCII animation, not packed: 12 frames \(\$8000–\$80[0-9a-f]{2}\) for the player at \$c0[0-9a-f]{2}$/);
    // the stream's chunk alone: not the part before, the tables or the code
    await expect(table.locator('.spin-anim')).toHaveCount(1);
    await expect(cell(1, 3)).toHaveText('job02_8000.binanimation');
    await expect(cell(1, 3).locator('.spin-anim')).toHaveAttribute('title', /^job02_8000\.bin is animation data, not packed: it holds a PETSCII animation of 12 frames \(\$8000–\$80[0-9a-f]{2}\) that the player at \$c0[0-9a-f]{2} in the same job draws on the screen/);
    await expect(table.getByRole('button', { name: /^Open job/ })).toHaveCount(0);
    await expect(table.getByRole('button', { name: /PETSCII animation/ })).toHaveCount(0);
  });

  await test.step('the file opened: the bar says what it is, and nothing calls it packed', async () => {
    await table.locator('tbody tr').nth(1).click();
    await expectFiles(page, ['job02_8000.prg']);
    await expect(page.locator('.anim-data-bar')).toContainText(/^job02_8000\.prg is animation data, not packed: it holds a PETSCII animation of 12 frames \(\$8000–\$80[0-9a-f]{2}\) that the player at \$c0[0-9a-f]{2} in the same job draws on the screen, a frame each time it is called; nothing unpacks it, the player reads it frame by frame\. There is nothing to unpack\.$/);
    await expect(page.locator('.pack-bar')).toHaveCount(0);
  });

  await test.step('Graphics has no Animations view', async () => {
    await page.getByRole('tab', { name: 'Graphics' }).click();
    const view = page.locator('.gfxv');
    await expect(view.getByRole('button', { name: 'Characters' })).toBeVisible();
    await expect(view.getByRole('button', { name: 'Animations' })).toHaveCount(0);
  });
});

test('Spindle jobs that are animation data another job\'s player stores frame by frame: said so, and not called packed', async ({ app, page }) => {
  // fixtures/d64/store-anim.d64 (packages/core/test/store-anim.test.ts): job 1 holds the player at $2000 (the shape of
  // Bliss Machine's), its tables and the code that points it at $5000; jobs 2 and 3 the stream, 60 frames
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/store-anim.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted store-anim\.d64: .*a Spindle 3 disk with 3 jobs/)).toBeVisible();
  await openSection(page, 'Disk');
  await page.locator('.disk-spindle').getByRole('button', { name: 'Load script' }).click();
  const table = page.getByRole('table', { name: 'Spindle load script' });
  const notes = (row: number) => table.locator('tbody tr').nth(row).locator('td').nth(4);

  await test.step('the script says which jobs are animation data, and which job plays them', async () => {
    await expect(notes(0)).toHaveText('its player at $2000 plays the animation data in jobs 2–3 (60 frames)');
    await expect(notes(3)).toHaveText(/^animation data, not packed: frames 1–(\d+) of 60 for the player at \$2000 \(job 1\)$/);
    await expect(notes(4)).toHaveText(/^animation data, not packed: frames \d+–60 of 60 for the player at \$2000 \(job 1\)$/);
    // each file that holds frames is labelled: the chunks of jobs 2 and 3, not the player's
    await expect(table.locator('tbody tr').filter({ has: page.locator('.spin-anim') }).locator('td:nth-child(4)')).toHaveText(['job02_5000.binanimation', /^job03_[0-9a-f]{4}\.binanimation$/]);
  });

  await test.step('a chunk of the stream opened: the bar says what it is, and nothing calls it packed', async () => {
    await table.locator('tbody tr').nth(3).click();
    await expectFiles(page, ['job02_5000.prg']);
    const bar = page.locator('.anim-data-bar');
    await expect(bar).toContainText(/^job02_5000\.prg is animation data, not packed: it holds frames 1–\d+ of the 60 that the player at \$2000 \(job 1\) stores into \$0400–\$07ff, \$d800–\$dbff, a frame each time it is called\. The stream is \$5000–\$5[0-9a-f]{3} in jobs 2–3; nothing unpacks it, the player reads it frame by frame\. There is nothing to unpack\.$/);
    await expect(page.locator('.pack-bar')).toHaveCount(0);
    await page.locator('.titlebar').getByRole('button', { name: 'Analysis overview', exact: true }).click();
    const overview = page.getByRole('dialog', { name: 'Analysis overview' });
    await expect(overview.getByRole('region', { name: 'Animation data' })).toContainText(/^Animation datajob02_5000\.prg is animation data, not packed: it holds frames 1–\d+ of the 60/);
    await expect(overview.getByRole('region', { name: /packed|packing/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await bar.getByRole('button', { name: 'Dismiss the animation data notice' }).click();
    await expect(bar).toHaveCount(0);
  });
});

test('a mounted Bitfire disk: its files in the Bitfire script tab, unpacked, and d64write\'s command line; all saved', async ({ app, page, workDir }) => {
  // fixtures/d64/bitfire-demo.d64 (packages/core/test/bitfire-disk.test.ts): the raster demo packed with an end, a table
  // that is not packed, and a file packed in place that unpacks to $2ed4-$2fff
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/bitfire-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted bitfire-demo.d64: "BITFIRE DEMO", 2 files, a Bitfire disk with 3 files of its own')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Bitfire disk: 3 files the loader reads, not in the directory');
  const table = page.getByRole('table', { name: 'Bitfire files' });

  await test.step('the Explorer opens the tab, a row per file in the order they load', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Bitfire script' }).click();
    await expect(page.getByRole('tab', { name: /Bitfire script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Bitfire script/ })).toContainText('3');
    await expect(page.locator('.spindle-head').first()).toContainText('Files of bitfire-demo.d64 (Bitfire 1.2 or later, side 1): 3 files, 2 unpacked');
    await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['file00_0801.lz', 'file01_4000.lz', 'file02_2ed4.lz']);
    await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['$0801–$37ff', '—', '$2ed4–$2fff']);
    await expect(table.locator('tbody tr').nth(1).locator('td').nth(1)).toHaveText('$4000–$40ff');
    await expect(table.locator('tbody tr').nth(1).locator('td').nth(5)).toHaveText(/^not packed · from 1\/\d+ byte \d+$/);
    await expect(table.locator('tbody tr').nth(2).locator('td').nth(5)).toContainText('packed with dali, in place');
  });

  await test.step('a row opens its file unpacked, as a PRG where it unpacks to; + adds one as it loads', async () => {
    await table.getByRole('row', { name: /file00_0801/ }).click();
    await expect(toast(page, 'Loaded file00_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(listing(page).locator('.row', { hasText: 'jsr music.init' }).first()).toBeVisible();
    await expect(inProject(table, 5)).toHaveText(['file00_0801.lz']);
    await table.getByRole('button', { name: 'Add file01_4000.lz to this project' }).click();
    await expectFiles(page, ['file00_0801.prg', 'file01_4000.prg']);
    await expect(inProject(table, 5)).toHaveText(['file00_0801.lz', 'file01_4000.lz']);
  });

  await test.step('it copies d64write\'s command line, each file in a comment above it', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the d64write command line')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe('# d64write command line, rebuilt by Mimir Studio from bitfire-demo.d64 (Bitfire 1.2 or later): 3 files on side 1.');
    expect(text).toContain('#   file01_4000.lz   loads at $4000-$40ff (256 bytes), not packed');
    expect(text.slice(text.indexOf(''))).toEqual(['', 'd64write -c bitfire-demo.d64 -h "bitfire demo" -i bf --side 1 \\', '  --boot boot.prg \\',
      '  -b file00_0801.lz \\', '  -b file01_4000.lz \\', '  -b file02_2ed4.lz \\', '  -s note.prg']);
  });

  await test.step('Save files… saves every file as it is on the disk (the .lz d64write takes) and unpacked, with the command line', async () => {
    const out = join(workDir, 'bitfire-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of bitfire-demo\.d64 to .* \(2 of them unpacked as well\), and bitfire-demo-d64write\.sh, d64write's command line that writes the disk again$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['bitfire-demo-d64write.sh', 'file00_0801.lz', 'file00_0801.prg', 'file01_4000.lz', 'file02_2ed4.lz', 'file02_2ed4.prg']);
    // the raster demo, as it was before it was packed
    expect(readFileSync(join(out, 'file00_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect([...readFileSync(join(out, 'file01_4000.lz')).subarray(0, 2)]).toEqual([0x00, 0x40]);
    expect(readFileSync(join(out, 'bitfire-demo-d64write.sh'), 'utf8').split('\n')).toContain('  -b file02_2ed4.lz \\');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Bitfire script/ })).toHaveCount(0);
  });
});

test('a mounted Pirate Slayer disk: the files outside its directory in the Pirate Slayer tab, opened decoded and re-assembled, and saved', async ({ app, page, workDir }) => {
  // fixtures/d64/pirateslayer-demo.d64 (packages/core/test/pirateslayer.test.ts): EA and LOADER with the boot's text, the
  // raster demo on 3/0 and a sine table on 9/0, both stored XOR $EA as EA's loader reads them
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/pirateslayer-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted pirateslayer-demo.d64: "ELECTRONIC ARTS", 2 files; Pirate Slayer V2 (Electronic Arts): no key track (a D64 has none: the check fails); boot EA → LOADER; 2 files outside the directory')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Pirate Slayer: a D64 has no key track: the boot fails its check; boot EA → LOADER; 2 files outside the directory');
  const table = page.getByRole('table', { name: 'Pirate Slayer files' });

  await test.step('the Explorer opens the tab, a row per file in disk order', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Pirate Slayer' }).click();
    await expect(page.getByRole('tab', { name: /Pirate Slayer/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.spindle-head').nth(1)).toContainText('Files outside the directory: 2');
    await expect(page.locator('.spindle-head').nth(1)).toContainText('stored XOR $EA on the disk');
    await expect(table.locator('tbody tr td:nth-child(1)')).toHaveText(['3/0', '9/0']);
    await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['t3s0_0801.prg', 't9s0_4000.prg']);
    await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['$0801–$37ff', '$4000–$40ff']);
    await expect(table.locator('tbody tr').first().locator('td').nth(5)).toHaveText('the first file: the drive sends it as soon as it has found the key, and the boot starts it at its load address · XOR $EA');
  });

  await test.step('a row opens its file decoded, as a PRG at its load address; + adds one; the source builds the same bytes', async () => {
    await table.getByRole('row', { name: /t3s0_0801/ }).click();
    await expect(toast(page, 'Loaded t3s0_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was stored XOR $EA
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(listing(page).locator('.row', { hasText: 'jsr music.init' }).first()).toBeVisible();
    await expect(inProject(table, 5)).toHaveText(['t3s0_0801.prg']);
    await table.getByRole('button', { name: 'Add t9s0_4000.prg to this project' }).click();
    await expectFiles(page, ['t3s0_0801.prg', 't9s0_4000.prg']);
    await expect(inProject(table, 5)).toHaveText(['t3s0_0801.prg', 't9s0_4000.prg']);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('Save files… saves every file decoded, with files.txt; Copy list copies that list', async () => {
    await page.getByRole('tab', { name: /Pirate Slayer/ }).click();
    const out = join(workDir, 'pirateslayer-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 2 files of pirateslayer-demo\.d64 to .*, decoded, and files\.txt that lists them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['files.txt', 't3s0_0801.prg', 't9s0_4000.prg']);
    expect(readFileSync(join(out, 't3s0_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    const list = readFileSync(join(out, 'files.txt'), 'utf8').split('\r\n');
    expect(list[0]).toBe('; Pirate Slayer files of pirateslayer-demo.d64, read by Mimir Studio: 2 files outside the directory.');
    expect(list[4]).toMatch(/^t9s0_4000\.prg {6}; 9\/0, 2 blocks, loads at \$4000-\$40ff \(256 bytes\), XOR \$ea: /);
    await page.getByRole('button', { name: 'Copy list' }).click();
    await expect(toast(page, 'Copied the file list')).toBeVisible();
    expect((await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n')).toEqual(list.slice(0, -1));
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Pirate Slayer/ })).toHaveCount(0);
  });
});

test('a mounted Para-Protect disk: its loader\'s files, a page past track 35 and a game\'s own files in the Para-Protect tab, opened, re-assembled and saved', async ({ app, page, workDir }) => {
  // fixtures/d64/paraprotect-demo.g64 (packages/core/test/paraprotect.test.ts): a boot with Para-Protect's loader stub
  // and a table of one request, the raster demo from $0800 on 21/0 on (data blocks marked with their sector's number),
  // a page on 40/14 that calls itself at $45xx, and SINE in a directory of the game's own on 11/0 (no SYNC before data)
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/paraprotect-demo.g64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted paraprotect-demo.g64: "PARA" (G64), 1 file; Para-Protect V2 1987 (Paranoid): boot "PARA" at $0400; 1 loader file (data blocks marked with their sector number); 1 page past track 35; 1 file in the game\'s own directory (11/0) (the Para-Protect tab)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText("Para-Protect: the boot's loader reads 1 file by track and sector, the game 1 page past track 35; 1 file in the game's own directory at 11/0");
  const table = page.getByRole('table', { name: 'Para-Protect files' });

  await test.step('the Explorer opens the tab: the boot, the drive\'s loader and a row per file', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Para-Protect' }).click();
    await expect(page.getByRole('tab', { name: /Para-Protect/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.ps-notes')).toContainText('Its loader stub (at $0440, copied to $02ae) takes the request X from a table: 1 request.');
    await expect(page.locator('.ps-notes')).toContainText("here the sector's number, not the $07 the DOS wants");
    await expect(page.locator('.ps-notes')).toContainText("The game's own directory is at 11/0");
    await expect(table.locator('tbody tr td:nth-child(1)')).toHaveText(['Loader', 'Page', "Game's"]);
    await expect(table.locator('tbody tr td:nth-child(2)')).toHaveText(['21/0', '40/14', '11/1']);
    await expect(table.locator('tbody tr td:nth-child(4)')).toHaveText(['$0800–$37ff', '$4500–$45ff', '$4000–$40ff']);
    await expect(table.locator('tbody tr td:nth-child(6)')).toHaveText(['t21s0_0800.prg', 't40s14_4500.prg', 'SINE.prg']);
  });

  await test.step('a row opens its file as a PRG at its load address; + adds one; the source builds the same bytes', async () => {
    await table.getByRole('row', { name: /SINE\.prg/ }).click();
    await expect(toast(page, 'Loaded SINE.prg at $4000')).toBeVisible();
    await expect(inProject(table, 6)).toHaveText(['SINE.prg']);
    await table.getByRole('button', { name: 'Add t21s0_0800.prg to this project' }).click();
    await expectFiles(page, ['SINE.prg', 't21s0_0800.prg']);
    await expect(inProject(table, 6)).toHaveText(['t21s0_0800.prg', 'SINE.prg']);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('Save files… saves every file with files.txt; Copy list copies that list', async () => {
    await page.getByRole('tab', { name: /Para-Protect/ }).click();
    const out = join(workDir, 'paraprotect-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of paraprotect-demo\.g64 to .*, and files\.txt that lists them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['SINE.prg', 'files.txt', 't21s0_0800.prg', 't40s14_4500.prg']);
    const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
    const loader = readFileSync(join(out, 't21s0_0800.prg'));
    expect(loader.subarray(0, 3)).toEqual(Buffer.from([0x00, 0x08, 0x00]));
    expect(loader.subarray(3, 3 + demo.length - 2)).toEqual(demo.subarray(2));
    expect(readFileSync(join(out, 'SINE.prg')).subarray(0, 2)).toEqual(Buffer.from([0x00, 0x40]));
    const list = readFileSync(join(out, 'files.txt'), 'utf8').split('\r\n');
    expect(list[0]).toBe('; Para-Protect files of paraprotect-demo.g64, read by Mimir Studio: 3 files the directory does not list.');
    expect(list[3]).toMatch(/^t21s0_0800\.prg +; 21\/0, 48 sectors, loads at \$0800-\$37ff \(12288 bytes\): the boot's request 0/);
    await page.getByRole('button', { name: 'Copy list' }).click();
    await expect(toast(page, 'Copied the file list')).toBeVisible();
    expect((await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n')).toEqual(list.slice(0, -1));
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Para-Protect/ })).toHaveCount(0);
  });
});

test('a mounted Disk-Speed disk: the boot, the drive code\'s key and the files of its table in the Disk-Speed tab, opened, re-assembled and saved', async ({ app, page, workDir }) => {
  // fixtures/d64/diskspeed-demo.d64 (packages/core/test/diskspeed.test.ts): a boot at $0308 that decodes a B-E 2 0 14 0
  // and a call of $033c when two files are left, drive code at 14/0 whose checks 14/3 and 14/14 have error 5 (the key),
  // the next stage on 36/11 and 36/1, and a table at 14/4 of the raster demo, a sine table and the hook, inverted
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/diskspeed-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted diskspeed-demo\.d64: "DISKSPEED DEMO", 1 file; Disk-Speed \(Morse Technology\): 3 files from the table at 14\/4, the program starting at \$0810; .* \(the Disk-Speed tab\)$/)).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText("Disk-Speed: the loader's table at 14/4 has 3 files the directory does not list; the key $05 from the checksum errors of 14/3 and 14/14");
  const table = page.getByRole('table', { name: 'Disk-Speed files' });

  await test.step('the Explorer opens the tab: the boot, the drive code and a row per file', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Disk-Speed' }).click();
    await expect(page.getByRole('tab', { name: /Disk-Speed/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.ps-notes')).toContainText('sends B-E 2 0 14 0, so the DOS reads 14/0 into $0500 and runs it. Between files it calls $033c (JSR) when 2 files are left.');
    await expect(page.locator('.ps-notes')).toContainText('has the DOS read 14/3 (status $05) and 14/14 (status $05): their wrong checksums are the key, $05');
    await expect(page.locator('.ps-notes')).toContainText('11 sectors on each time round a track of 21, the next track down');
    await expect(page.locator('.ps-notes')).toContainText("Its text (in the BAM): THIS DEMO USES THE 'DISK-SPEED' LOADING SYSTEM");
    await expect(table.locator('tbody tr td:nth-child(2)')).toHaveText(['DEMO.prg', 'SINE.prg', 'HOOK.prg']);
    await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['14/15', '12/18', '12/8']);
    await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$0801–$37ff', '$4000–$40ff', '$033c–$0345']);
  });

  await test.step('a row opens its file as a PRG at its load address; + adds one; the source builds the same bytes', async () => {
    await table.getByRole('row', { name: /SINE\.prg/ }).click();
    await expect(toast(page, 'Loaded SINE.prg at $4000')).toBeVisible();
    await expect(inProject(table, 2)).toHaveText(['SINE.prg']);
    await table.getByRole('button', { name: 'Add DEMO.prg to this project' }).click();
    await expectFiles(page, ['SINE.prg', 'DEMO.prg']);
    await expect(inProject(table, 2)).toHaveText(['DEMO.prg', 'SINE.prg']);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('Save files… saves every file as the C64 gets it with files.txt; Copy list copies that list', async () => {
    await page.getByRole('tab', { name: /Disk-Speed/ }).click();
    const out = join(workDir, 'diskspeed-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of diskspeed-demo\.d64 to .*, as the C64 gets them, and files\.txt that lists them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['DEMO.prg', 'HOOK.prg', 'SINE.prg', 'files.txt']);
    expect(readFileSync(join(out, 'DEMO.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'HOOK.prg')).subarray(0, 2)).toEqual(Buffer.from([0x3c, 0x03]));
    const list = readFileSync(join(out, 'files.txt'), 'utf8').split('\r\n');
    expect(list[0]).toBe("; Disk-Speed files of diskspeed-demo.d64, read by Mimir Studio: 3 files of the loader's table at 14/4 (the directory lists only the boot).");
    expect(list[3]).toMatch(/^DEMO\.prg +; 14\/15, 48 sectors, loads at \$0801-\$37ff \(12287 bytes\): 47 whole sectors and 255 bytes of one more, inverted on the disk/);
    await page.getByRole('button', { name: 'Copy list' }).click();
    await expect(toast(page, 'Copied the file list')).toBeVisible();
    expect((await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n')).toEqual(list.slice(0, -1));
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Disk-Speed/ })).toHaveCount(0);
  });
});

test('a mounted disk with Ocean\'s disk loader: how it starts and its copy protection\'s sector in the Explorer, the loader file with its drive code at $0600', async ({ app, page }) => {
  // fixtures/d64/ocean-demo.d64 (packages/core/test/ocean-disk.test.ts): the boot LOADER over the KERNAL's vectors,
  // the loader file F (the second version) with its check of sector 22/10, which has a data checksum error in the
  // image's error bytes, a picture, the raster demo as the game and a file that keeps the loader
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/ocean-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  const summary = '"LOADER" starts through CHROUT\'s vector ($0363) and loads "F", which loads "PICCY" and "GAME"; its copy protection\'s sector 22/10 has the read error it wants on this image (error 23); "LAY" keeps the loader too';
  await expect(toast(page, `Mounted ocean-demo.d64: "OCEAN DEMO", 5 files; Ocean's disk loader (the second version): ${summary}`)).toBeVisible();
  await openSection(page, 'Disk');
  // the files are the directory's own: no tab for the disk, a line in the Explorer
  await expect(page.getByRole('list', { name: 'Files on ocean-demo.d64' }).getByRole('listitem')).toHaveCount(5);
  await expect(page.locator('.disk-spindle')).toHaveText(new RegExp(`^Ocean's disk loader: the second version: ${summary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*Loader file$`));

  await test.step('Loader file opens the file with the loader: the Explorer names it, with its parts', async () => {
    const button = page.locator('.disk-spindle').getByRole('button', { name: 'Loader file' });
    await expect(button).toHaveAttribute('title', 'Open "F", the file with the loader: its drive code is in the Drive code tab');
    await button.click();
    await expect(toast(page, 'Loaded F.prg at $1000')).toBeVisible();
    const loader = page.getByRole('region', { name: 'Loaders', exact: true }).getByLabel("Ocean's disk loader (Ocean/Imagine)");
    await expect(loader).toBeVisible();
    await expect(loader).toContainText("a fast loader for the disk's own files, behind a copy protection");
    await expect(loader.locator('li')).toHaveText([/installer$/, /drive command$/, /^\$106a–\$115c\s*drive code$/, /drive command$/, /installer$/, /^\$118d–\$1264\s*on the C64$/]);
  });

  await test.step('the Drive code tab has the drive code where it runs in the 1541, at $0600, and the same bytes again', async () => {
    await page.getByRole('tab', { name: 'Drive code' }).click();
    await expect(page.locator('.drive-check')).toHaveText('Re-assembles to the same 243 bytes');
    await expect(page.locator('.drive .monaco-editor')).toContainText('$106a-$115c  runs at $0600-$06f2');
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('the boot file is the loader\'s too', async () => {
    await page.getByRole('list', { name: 'Files on ocean-demo.d64' }).getByRole('listitem').filter({ hasText: 'LOADER' }).click();
    await expect(toast(page, 'Loaded LOADER.prg at $0316')).toBeVisible();
    const loader = page.getByRole('region', { name: 'Loaders', exact: true }).getByLabel("Ocean's disk loader (Ocean/Imagine)");
    await expect(loader.locator('li')).toHaveText([/^\$0363–\$0394\s*installer$/]);
  });

  await test.step('ejecting the disk takes the line away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.locator('.disk-spindle')).toHaveCount(0);
  });
});

test('a tape in the datasette: its files in the Explorer and the Tape tab, TapeTool\'s command lines, the boot file with its header, Build & Run and Sindri reading the tape', async ({ app, page, workDir }) => {
  // fixtures/tap/mimir-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file whose loader, in the tape buffer,
  // reads the raster demo (TapeTool's TinyHeader format) from the tape and starts it; a sine table in two blocks in
  // reverse order and a file of RLE packed blocks after it. VICE is not started: a Windows program stands in for it
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/mimir-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted mimir-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 TapeTool\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on mimir-demo.tap' });

  await test.step('the Explorer lists its files in tape order, with where each starts', async () => {
    await expect(page.getByRole('region', { name: 'Tape' }).locator('.sec-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"MIMIR TAPE"\s*\+header\s*PRG/, /0:\d\d\s*TinyHeader file\s*TapeTool/, /0:\d\d\s*file 1\s*TapeTool/, /0:\d\d\s*file 2\s*TapeTool/]);
    await expect(page.locator('.disk-spindle')).toContainText('TapeTool tape: 3 turbo files its boot loader reads');
    await expect(page.locator('.side-inner')).toContainText('4 files · TAP v1 · in the datasette on Build & Run');
  });

  await test.step('the Tape tab: every file, a row opens one; TapeTool\'s command lines', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'TapeTool script' }).click();
    await expect(page.getByRole('tab', { name: /^Tape/ })).toHaveAttribute('aria-selected', 'true');
    const table = page.getByRole('table', { name: 'Tape files' });
    await expect(table.locator('tbody tr td:nth-child(4)')).toHaveText(['"MIMIR TAPE"', 'TinyHeader file', 'file 1', 'file 2']);
    await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', '$0801–$37ff', '$4000–$41ff', '$5000–$5257']);
    await expect(table.locator('tbody tr').nth(2).locator('td').nth(6)).toHaveText('name byte 1, 2 blocks, in random order');
    await expect(table.locator('tbody tr').nth(3).locator('td').nth(6)).toHaveText('name byte 2, 3 blocks (3 RLE packed)');
    await table.getByRole('row', { name: /TinyHeader file/ }).click();
    await expect(toast(page, 'Loaded tinyheader.prg at $0801')).toBeVisible();
    await expect(inProject(table, 4)).toHaveText(['TinyHeader file']);
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the TapeTool command lines')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text.filter(l => !l.startsWith('rem'))).toEqual([
      'TapeTool.exe wn "mimir-demo.tap" ocb1 "boot.bin" $2a7 0 16 16 187 187 280 c',
      'TapeTool.exe w "mimir-demo.tap" a otl$c0 otft "tinyheader.prg" c',
      'TapeTool.exe n 1 w "mimir-demo.tap" a otl$40 otfb "file1.prg" 1 c',
      'TapeTool.exe w "mimir-demo.tap" a otl$40 otfbr "file2.prg" 2 c',
      'TapeTool.exe w "mimir-demo.tap" a otl$40 c',
    ]);
  });

  await test.step('Save files… saves every file, boot.bin and build.bat', async () => {
    const out = join(workDir, 'tape-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 6 files of mimir-demo\.tap to .*: build\.bat writes the tape again with TapeTool$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['MIMIR TAPE.prg', 'boot.bin', 'build.bat', 'file1.prg', 'file2.prg', 'tinyheader.prg']);
    expect(readFileSync(join(out, 'tinyheader.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
  });

  await test.step('the boot file opens with its header, the tape buffer, as a second file', async () => {
    await openSection(page, 'Tape');
    await files.getByRole('listitem').filter({ hasText: 'MIMIR TAPE' }).click();
    await expect(toast(page, "MIMIR TAPE's header holds code: it is in the project too, as MIMIR TAPE-header.prg at $033c-$03fb (the tape buffer)")).toBeVisible();
    await expectFiles(page, ['MIMIR TAPE.prg', 'MIMIR TAPE-header.prg']);
  });

  await test.step('Build & Run: VICE loads the tape with the built boot file and its header on it', async () => {
    test.skip(!existsSync(standIn), 'needs where.exe');
    await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
    // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
    await fromBuildMenu(page, /^VICE/);
    await expect(toast(page, /^VICE loads .+\.tap: the built .+ and its header \(.+\) as its first file, then mimir-demo\.tap from after "MIMIR TAPE"$/)).toBeVisible({ timeout: 120_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    const log = await page.locator('.build-log').innerText();
    const started = /> VICE started \(pid -?\d+\): (.+?\.tap) autostarted/.exec(log);
    expect(started, log.slice(-600)).toBeTruthy();
    const tap = readFileSync(started![1]);
    expect(tap.subarray(0, 12).toString('latin1')).toBe('C64-TAPE-RAW');
    // the boot file written again in front of the turbo part, which is the tape's own
    const orig = readFileSync(join(repoDir, 'fixtures/tap/mimir-demo.tap'));
    expect(tap.subarray(tap.length - 50000)).toEqual(orig.subarray(orig.length - 50000));
  });

  await test.step('Sindri plays the tape for the boot file: its loader loads the raster demo, which Unpack takes in place of the boot file and its header', async () => {
    const bar = page.locator('.pack-bar');
    await expect(bar).toContainText('MIMIR TAPE.prg is packed.', { timeout: 60_000 });
    await expect(bar).toContainText(/the program starts at \$0810/);
    await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
    await expect(toast(page, /^Unpacked MIMIR TAPE\.prg with its header MIMIR TAPE-header\.prg: \d+ bytes at \$0801-\$37ff$/)).toBeVisible({ timeout: 60_000 });
    const done = page.locator('.unpack-bar');
    await expect(done).toContainText('(in place of MIMIR TAPE.prg and MIMIR TAPE-header.prg)');
    await done.getByText('Layer report').click();
    await expect(done.locator('.unpack-log')).toContainText(/Tape: datasette: the tape stood after the file \([\d.]+ s\), played [\d.]+ s/);
    // one KERNAL file in two: the header goes with the boot file, so the unpacked program is a project of its own
    await expectFiles(page, ['MIMIR TAPE-unpacked.prg']);
  });

  await test.step('ejecting the tape takes the section and the tab away', async () => {
    await page.getByRole('button', { name: 'Eject tape' }).click();
    await expect(files).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /^Tape/ })).toHaveCount(0);
  });
});

test('a disk mounted takes the tape out of the datasette and a tape put in takes the disk out, unless they come together', async ({ app, page }) => {
  await waitForListing(page);
  await openSection(page, 'Files');
  const tapeFiles = page.getByRole('list', { name: 'Files on mimir-demo.tap' });
  const diskFiles = page.getByRole('list', { name: 'Files on mimir-demo.d64' });
  const tapeTab = page.getByRole('tab', { name: /^Tape/ });
  const insert = async () => { await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/mimir-demo.tap')] }); await fromFileMenu(page, 'Insert tape images (TAP, T64)…'); };
  const mount = async () => { await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64')] }); await fromFileMenu(page, 'Mount disk images (D64, G64)…'); };
  const drop = async (...names: string[]) => {
    const files = names.map(n => ({ name: n.replace(/.*\//, ''), b64: readFileSync(join(repoDir, n)).toString('base64') }));
    await page.evaluate(fs => {
      const dt = new DataTransfer();
      for (const f of fs) dt.items.add(new File([Uint8Array.from(atob(f.b64), c => c.charCodeAt(0))], f.name));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, files);
  };

  await test.step('the tape in the datasette, its tab shown', async () => {
    await insert();
    await expect(toast(page, /^Inserted mimir-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 TapeTool\)$/)).toBeVisible();
    await tapeTab.click();
    await expect(page.getByRole('table', { name: 'Tape files' })).toBeVisible();
  });

  await test.step('a disk mounted: the tape is ejected, its section and its tab gone', async () => {
    await mount();
    await expect(toast(page, /^Mounted mimir-demo\.d64: .*; ejected mimir-demo\.tap$/)).toBeVisible();
    await expect(diskFiles.getByRole('listitem')).toHaveCount(3);
    await expect(tapeFiles).toHaveCount(0);
    await expect(tapeTab).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Tape files' })).toHaveCount(0);
  });

  await test.step('a tape put in: the disk is ejected', async () => {
    await insert();
    await expect(toast(page, /^Inserted mimir-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 TapeTool\); ejected mimir-demo\.d64$/)).toBeVisible();
    await expect(tapeFiles.getByRole('listitem')).toHaveCount(4);
    await expect(diskFiles).toHaveCount(0);
    await expect(tapeTab).toHaveCount(1);
  });

  await test.step('a disk dropped takes the tape out too; a disk and a tape dropped together both stay', async () => {
    await drop('fixtures/d64/mimir-demo.d64');
    await expect(diskFiles.getByRole('listitem')).toHaveCount(3);
    await expect(tapeFiles).toHaveCount(0);
    await expect(toast(page, /^Mounted mimir-demo\.d64: .*; ejected mimir-demo\.tap$/).last()).toBeVisible();
    await page.getByRole('button', { name: 'Eject disk' }).click();
    // (the tape comes first in the drop: the disk mounted after it leaves it in)
    await drop('fixtures/tap/mimir-demo.tap', 'fixtures/d64/mimir-demo.d64');
    await expect(diskFiles.getByRole('listitem')).toHaveCount(3);
    await expect(tapeFiles.getByRole('listitem')).toHaveCount(4);
    await expect(toast(page, /^Mounted mimir-demo\.d64: "[^"]*", 3 files$/)).toBeVisible();
  });

  await test.step('Smart attach with a disk and a tape keeps both; then a disk alone takes the tape out', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await page.getByRole('button', { name: 'Eject tape' }).click();
    await expect(diskFiles).toHaveCount(0);
    await expect(tapeFiles).toHaveCount(0);
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64'), join(repoDir, 'fixtures/tap/mimir-demo.tap')] });
    await fromFileMenu(page, 'Smart attach…');
    await expect(diskFiles.getByRole('listitem')).toHaveCount(3);
    await expect(tapeFiles.getByRole('listitem')).toHaveCount(4);
    await mount();
    await expect(tapeFiles).toHaveCount(0);
    await expect(diskFiles.getByRole('listitem')).toHaveCount(3);
  });
});

test('a Cyberload tape: its four stages read as files in the Explorer and the Tape tab, the fourth stage\'s file opens', async ({ app, page }) => {
  // fixtures/tap/cyberload-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then Cyberload's stages in
  // its formats with bytes of our own, the raster demo the fourth stage's file "DEMO"
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/cyberload-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted cyberload-demo\.tap \(\d+ s\): 5 files \(1 KERNAL, 4 Cyberload\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on cyberload-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"CYBER DEMO"\s*\+header\s*PRG/, /"file_0002"\s*Cyberload/, /"file_c000"\s*Cyberload/, /"file_e000"\s*Cyberload/, /"DEMO"\s*Cyberload/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Cyberload', 'Cyberload', 'Cyberload', 'Cyberload']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$029f–$033a', '$0002–$0394', '$c000–$c257', '$e000–$e257', '$0801–$37ff']);
  await expect(table.locator('tbody tr').nth(2).locator('td').nth(6)).toHaveText(/^second stage: its address and length XOR \$9c, its bytes XOR \$7a/);
  await expect(table.locator('tbody tr').nth(3).locator('td').nth(6)).toHaveText('third stage, 3 blocks; the loader calls $e003 after it');
  await expect(table.locator('tbody tr').nth(4).locator('td').nth(6)).toHaveText('fourth stage (LOAD by name), sync $aa, 48 blocks, read with a timer of 510 cycles');
  await table.getByRole('row', { name: /"DEMO"/ }).click();
  await expect(toast(page, 'Loaded DEMO.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a Mega-Save tape: its files are listed and open, as Tazz\'s and Cauldron\'s do', async ({ app, page }) => {
  // fixtures/tap/megasave-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then a table and the raster demo
  // in Mega-Save's format at Tazz's speed
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/megasave-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted megasave-demo\.tap \(\d+ s\): 3 files \(1 KERNAL, 2 Mega-Save\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on megasave-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"MEGA DEMO"\s*\+header\s*PRG/, /"file_c000"\s*Mega-Save/, /"file_0801"\s*Mega-Save/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Mega-Save', 'Mega-Save']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', '$c000–$c257', /^\$0801–\$[0-9a-f]{4}$/]);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, 'the loader goes on to the next file', 'the loader RUNs it']);
  await table.getByRole('row', { name: /"file_0801"/ }).click();
  await expect(toast(page, 'Loaded file_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a tape of Melbourne House\'s loader: its files are listed and open, as Double Dragon\'s do', async ({ app, page }) => {
  // fixtures/tap/melbourne-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then the raster demo and a
  // table in the format of Double Dragon's loader, a stretch each
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/melbourne-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted melbourne-demo\.tap \(\d+ s\): 3 files \(1 KERNAL, 2 Melbourne House\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on melbourne-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"DRAGON DEMO"\s*\+header\s*PRG/, /"file_09"\s*Melbourne House/, /"file_30"\s*Melbourne House/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Melbourne House', 'Melbourne House']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', /^\$0801–\$[0-9a-f]{4}$/, '$c000–$c257']);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, 'the loader\'s file number $09', 'the loader\'s file number $30']);
  await table.getByRole('row', { name: /"file_09"/ }).click();
  await expect(toast(page, 'Loaded file_09.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a Burner tape: the files its boot file\'s loader reads are listed and open, as Star Wars\' (Domark) are', async ({ app, page }) => {
  // fixtures/tap/burner-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file whose tape header says what
  // Burner's loader would (pilot $e3, sync $ed, the lowest bit first, 2 files, then RUN), then a table and the raster
  // demo in Burner's format at Star Wars' speed
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/burner-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted burner-demo\.tap \(\d+ s\): 3 files \(1 KERNAL, 2 Burner\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on burner-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"BURNER DEMO"\s*\+header\s*PRG/, /"file_c000"\s*Burner/, /"file_0801"\s*Burner/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Burner', 'Burner']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$030b', '$c000–$c257', /^\$0801–\$[0-9a-f]{4}$/]);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, "the 1st of the 2 files the boot file's loader reads; no checksum", "the last of the 2 files the boot file's loader reads; then it RUNs the BASIC program; no checksum"]);
  await table.getByRole('row', { name: /"file_0801"/ }).click();
  await expect(toast(page, 'Loaded file_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a Novaload tape: the pages its boot file\'s loader reads and the files its LOAD reads are listed and open, as Paperboy\'s are', async ({ app, page }) => {
  // fixtures/tap/novaload-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, the pages a Novaload boot's
  // loader reads ($c000-$c1ff, $e000-$e0ff), then the raster demo as Novaload's file "DEMO", at Paperboy's speed
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/novaload-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted novaload-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 Novaload\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on novaload-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"NOVA DEMO"\s*\+header/, /"file_c000"\s*Novaload/, /"file_e000"\s*Novaload/, /"DEMO"\s*Novaload/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText([/^KERNAL/, 'Novaload', 'Novaload', 'Novaload']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText([/^\$0801–\$08b0$/, '$c000–$c1ff', '$e000–$e0ff', /^\$0801–\$[0-9a-f]{4}$/]);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, "the boot file's loader reads it, 2 pages", "the boot file's loader reads it, 1 page", '']);
  await table.getByRole('row', { name: /"DEMO"/ }).click();
  await expect(toast(page, 'Loaded DEMO.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('an Ocean tape: the blocks its boot file\'s loader reads are listed as files and open, as Rambo\'s are', async ({ app, page }) => {
  // fixtures/tap/ocean-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file over the vectors from $0316, then
  // Ocean's blocks at Rambo's speed: a table at $c000, colours into the colour RAM, the raster demo in pages from $0800
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/ocean-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted ocean-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 Ocean\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on ocean-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"OCEAN DEMO"/, /"file_c000"\s*Ocean/, /"file_d800"\s*Ocean/, /"file_0800"\s*Ocean/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText([/^KERNAL/, 'Ocean', 'Ocean', 'Ocean']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$0316–$06ff', '$c000–$c1ff', '$d800–$dbff', /^\$0800–\$[0-9a-f]{2}ff$/]);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, "the boot file's loader reads it, 2 pages; no checksum", "the boot file's loader reads it, 4 pages, into the I/O (the colour RAM); no checksum", /^the boot file's loader reads it, \d+ pages; no checksum$/]);
  await table.getByRole('row', { name: /"file_0800"/ }).click();
  await expect(toast(page, 'Loaded file_0800.prg at $0800')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a Wildload tape: the blocks of its chains are listed and open, as Delta\'s are', async ({ app, page }) => {
  // fixtures/tap/wildload-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then a Wildload chain at
  // Delta's speed (the tape buffer, the VIC's $d011, colour memory under the I/O at $d800, the raster demo) that ends
  // with $ff, and a second chain with a table at $c000 that ends with $fe
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/wildload-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted wildload-demo\.tap \(\d+ s\): 6 files \(1 KERNAL, 5 Wildload\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on wildload-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"WILD DEMO"\s*\+header/, /"file_033c"\s*Wildload/, /"file_d011"\s*Wildload/, /"file_d800"\s*Wildload/, /"file_0801"\s*Wildload/, /"file_c000"\s*Wildload/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText([/^KERNAL/, 'Wildload', 'Wildload', 'Wildload', 'Wildload', 'Wildload']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$029f–$02ff', '$033c–$03fb', '$d011–$d011', '$d800–$d9ff', '$0801–$37ff', '$c000–$c1ff']);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([
    /header 2×, data 2×/, '',
    "stored with the I/O in ($01 = 5): its bytes at $d000-$dfff go to the VIC's and the CIAs' registers and the colour RAM",
    'stored with $01 = 0: into the RAM under the I/O',
    'the loader looks for the next pilot after it (flag $ff)',
    'the end of the chain: the loader stops after it (flag $fe)',
  ]);
  await table.getByRole('row', { name: /"file_0801"/ }).click();
  await expect(toast(page, 'Loaded file_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a Microload tape: its files are listed and open, as Bigtop Barney\'s are', async ({ app, page }) => {
  // fixtures/tap/microload-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then Microload's files at
  // Bigtop Barney's speed, each after its own pilot: a table at $e000, the raster demo, a table at $c000
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/microload-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted microload-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 Microload\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on microload-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"MICRO DEMO"\s*\+header/, /"file_e000"\s*Microload/, /"file_0801"\s*Microload/, /"file_c000"\s*Microload/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText([/^KERNAL/, 'Microload', 'Microload', 'Microload']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', '$e000–$e3ff', '$0801–$37ff', '$c000–$c1ff']);
  await table.getByRole('row', { name: /"file_0801"/ }).click();
  await expect(toast(page, 'Loaded file_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('Unpack on a turbo file its loader starts elsewhere runs the tape from its boot file, as Delta\'s file_1000 needs', async ({ app, page }) => {
  // fixtures/tap/loader-start-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file whose loader reads the
  // TinyHeader file into $0800 and starts it at $080d: a JAM at $0800, then the raster demo packed by fakePack. Alone,
  // SYS $0800 stops at once (as SYS $1000 did on the packed game Delta's Wildload chain loads at $1000-$beff)
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/loader-start-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted loader-start-demo\.tap \(\d+ s\): 3 files \(1 KERNAL, 2 TapeTool\)$/)).toBeVisible();
  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', '$0800–$390c', '$4000–$40ff']);
  await table.getByRole('row', { name: /TinyHeader file/ }).click();
  await expect(toast(page, 'Loaded tinyheader.prg at $0800')).toBeVisible();

  const bar = page.locator('.pack-bar');
  await expect(bar).toContainText('tinyheader.prg is packed.', { timeout: 60_000 });
  await expect(bar).toContainText('A loader on the tape loads it: Sindri ran the tape\'s boot file "LOADER DEMO", and after its loader had loaded it peels off 2 layers');
  await expect(bar).toContainText(/the program starts at \$0810/);
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(toast(page, /^Unpacked tinyheader\.prg: \d+ bytes at \$0800-\$37ff$/)).toBeVisible({ timeout: 60_000 });
  const done = page.locator('.unpack-bar');
  // (with the I/O the tape's loader left: CIA 1's interrupts off, its timer A)
  await expect(done).toContainText("tinyheader-unpacked.prg, $0800-$37ff, starting at $0810 and the I/O it started in (5 steps: CIA 1's interrupts off, CIA 1's timer A) (set as the program start).");
  await expect(done).toContainText('A loader on the tape loads it: Sindri ran the tape\'s boot file "LOADER DEMO" (alone, from $0800, it stopped: jam).');
  await done.getByText('Layer report').click();
  await expect(done.locator('.unpack-log')).toContainText('Alone, started at $0800, it stopped: jam, the CPU stopped on the JAM opcode at $0800');
  await expect(done.locator('.unpack-log')).toContainText('A loader on the tape loads it: run from the tape\'s boot file "LOADER DEMO"; layer 1 on started after its loader had loaded the file');
  await expectFiles(page, ['tinyheader-unpacked.prg']);
});

test('a tape with Firebird\'s loader: its first stage\'s chain and a file of the second kind are listed and open, as Bubble Bobble\'s are', async ({ app, page }) => {
  // fixtures/tap/firebird-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then Firebird's first stage
  // (64 bytes at $0200, the raster demo in blocks from $0801, a last block at $bf00 the loader jumps to) and a table at
  // $c000 as a file of the second kind, at Bubble Bobble's speed
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/firebird-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted firebird-demo\.tap \(\d+ s\): 5 files \(1 KERNAL, 4 Firebird\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on firebird-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"FIREBIRD DEMO"\s*\+header\s*PRG/, /"file_0200"\s*Firebird/, /"file_0801"\s*Firebird/, /"file_bf00"\s*Firebird/, /"file_c000"\s*Firebird/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Firebird', 'Firebird', 'Firebird', 'Firebird']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', '$0200–$023f', '$0801–$3800', '$bf00–$bfff', '$c000–$c1ff']);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, 'first stage, 1 block', 'first stage, 48 blocks', 'first stage, 1 block; the loader jumps to $bf00 after it', 'pilot $34, 2 blocks; the loader returns after it']);
  await table.getByRole('row', { name: /"file_0801"/ }).click();
  await expect(toast(page, 'Loaded file_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a file of the tape\'s other side, heard backwards where this side is blank, is listed with ◂ and opens, as IK+\'s side B is', async ({ app, page }) => {
  // fixtures/tap/other-side-demo.tap (packages/core/test/tap.test.ts): side A's KERNAL file and a Freeload file, then
  // side B's Cyberload file "DEMO" (the raster demo) last pulse first, as a datasette hears the other side
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/other-side-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted other-side-demo\.tap \(\d+ s\): 3 files \(1 KERNAL, 1 Freeload, 1 Cyberload\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on other-side-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"SIDE A"\s*PRG/, /"file_c000"\s*Freeload/, /"DEMO"\s*Cyberload ◂/]);
  await expect(files.getByRole('listitem').nth(2)).toHaveAttribute('title', /on the tape's other side, heard backwards where this side is blank/);
  // nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Freeload', 'Cyberload, other side ◂']);
  await expect(table.locator('tbody tr td:nth-child(7)').nth(2)).toHaveText(/^on the tape's other side, heard backwards where this side is blank \(under this side's recordings it is not heard\); fourth stage \(LOAD by name\), sync \$aa, \d+ blocks, read with a timer of 510 cycles$/);
  await table.getByRole('row', { name: /"DEMO"/ }).click();
  await expect(toast(page, 'Loaded DEMO.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('the tape as a C64 lists its files as a directory, FOUND shows LOAD\'s search with a turbo loader\'s files under it, and Mimir\'s list again', async ({ app, page }) => {
  // fixtures/tap/cyberload-demo.tap: the KERNAL boot file "CYBER DEMO", whose data block starts as a header does and
  // prints a FOUND of its own, then Cyberload's files, which the KERNAL does not see. The directory is listed by the
  // 1541's rules (packages/core/test/tapelist.test.ts and dirlist.test.ts); LOAD's search of it on a C64 is checked
  // cell by cell against VICE there too
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/cyberload-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted cyberload-demo\.tap/)).toBeVisible();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const look = async (value: 'c64' | 'mimir') => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settings.getByRole('tab', { name: 'General', exact: true }).click();
    await settings.getByLabel('The disk and the tape in the Explorer').selectOption(value);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  };
  const dir = page.getByRole('list', { name: 'Files on cyberload-demo.tap, as a C64 lists them' });
  const screen = page.getByRole('list', { name: 'Files on cyberload-demo.tap, as a C64 finds them' });
  const off = page.getByRole('list', { name: 'Files on cyberload-demo.tap that are not on the C64\'s screen' });
  const tape = page.getByRole('region', { name: 'Tape' });
  const found = tape.getByRole('button', { name: 'LOAD\'s search of the tape' });

  await test.step('the directory: the tape\'s name and length, every file with its blocks, the turbo files with a T, READY.', async () => {
    await look('c64');
    await expect(page.getByRole('list', { name: 'Files on cyberload-demo.tap', exact: true })).toHaveCount(0);
    await expect(tape.locator('.disk-head')).toHaveCount(0);
    await expect(found).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => dir.getByRole('listitem').evaluateAll(l => l.map(e => e.getAttribute('aria-label'))))
      .toEqual(['0 "CYBERLOAD-DEMO  " 1:08', '1 "CYBER DEMO" PRG', '4 "file_0002" TPRG', '3 "file_c000" TPRG', '3 "file_e000" TPRG', '49 "DEMO" TPRG', 'READY.']);
    // 27 columns of 8 pixels (49   "DEMO"            TPRG), 8 rows of 8 with the cursor's after READY.
    expect(await tape.locator('.c64-screen canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([216, 64]);
    await expect(tape.locator('.c64-cursor')).toHaveCount(1);
    await expect(off).toHaveCount(0);
    await expect(tape.locator('.c64-off')).toHaveCount(0);
  });

  await test.step('a directory line opens its file, + adds one; the turbo files too', async () => {
    await dir.getByRole('listitem', { name: '1 "CYBER DEMO" PRG' }).click();
    await expect(toast(page, 'Loaded CYBER DEMO.prg at $029f, CYBER DEMO-header.prg at $033c')).toBeVisible();
    await expect(dir.getByRole('listitem', { name: '1 "CYBER DEMO" PRG' })).toHaveAttribute('aria-current', 'true');
    await dir.getByRole('button', { name: 'Add DEMO to this project' }).click();
    await expect(toast(page, 'Loaded DEMO.prg at $0801')).toBeVisible();
    await expectFiles(page, ['CYBER DEMO.prg', 'CYBER DEMO-header.prg', 'DEMO.prg']);
    await expect(dir.getByRole('listitem', { name: '49 "DEMO" TPRG' })).toHaveAttribute('aria-current', 'true');
  });

  await test.step('FOUND: LOAD\'s search, the KERNAL\'s messages, a FOUND for the boot file and one for its data block', async () => {
    await found.click();
    await expect(found).toHaveAttribute('aria-pressed', 'true');
    await expect(dir).toHaveCount(0);
    await expect.poll(() => screen.getByRole('listitem').evaluateAll(l => l.map(e => e.getAttribute('aria-label'))))
      .toEqual(['PRESS PLAY ON TAPE OK SEARCHING', 'FOUND CYBER DEMO']);
    // the boot file's item is both its FOUND lines, the data block's too
    await expect(screen.getByRole('listitem').nth(1)).toHaveAttribute('style', /height: 33\.3333%/);
    // 18 columns of 8 pixels (PRESS PLAY ON TAPE), 6 rows of 8, no cursor: the C64 is still searching
    expect(await tape.locator('.c64-screen canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([144, 48]);
    await expect(tape.locator('.c64-cursor')).toHaveCount(0);
    await expect(tape.locator('.c64-off')).toHaveText('Not on the screen: files in a turbo loader’s format, which the KERNAL does not see');
    await expect(off.getByRole('listitem')).toHaveText([/"file_0002"\s*Cyberload/, /"file_c000"\s*Cyberload/, /"file_e000"\s*Cyberload/, /"DEMO"\s*Cyberload/]);
  });

  await test.step('the files the project has are marked on the FOUND screen and under it; Aa switches the character set; FOUND again: the directory', async () => {
    await expect(screen.getByRole('listitem', { name: 'FOUND CYBER DEMO' })).toHaveAttribute('aria-current', 'true');
    await expect(off.getByRole('listitem').filter({ hasText: '"DEMO"' })).toHaveAttribute('aria-current', 'true');
    const aa = tape.getByRole('button', { name: 'Lower case character set' });
    await aa.click();
    await expect(aa).toHaveAttribute('aria-pressed', 'true');
    await aa.click();
    await expect(aa).toHaveAttribute('aria-pressed', 'false');
    await found.click();
    await expect(found).toHaveAttribute('aria-pressed', 'false');
    await expect(screen).toHaveCount(0);
    await expect(off).toHaveCount(0);
    await expect(dir.getByRole('listitem')).toHaveCount(7);
  });

  await test.step('Mimir\'s list again', async () => {
    await look('mimir');
    await expect(dir).toHaveCount(0);
    await expect(screen).toHaveCount(0);
    await expect(off).toHaveCount(0);
    await expect(found).toHaveCount(0);
    await expect(tape.getByRole('button', { name: 'Lower case character set' })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Files on cyberload-demo.tap', exact: true }).getByRole('listitem')).toHaveCount(5);
  });
});

test('a T64 in the datasette: its directory in the Explorer and the Tape tab, Save files…, Build & Run writing it again and Sindri reading it', async ({ app, page, workDir }) => {
  // fixtures/t64/mimir-demo.t64 (packages/core/test/t64.test.ts): a boot file at $0801 whose LOAD from the tape loads
  // the raster demo and starts it, the demo, and a sine table whose directory entry ends at $c3c6. VICE is not
  // started: a Windows program stands in for it
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/t64/mimir-demo.t64')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, 'Inserted mimir-demo.t64 (a T64, "MIMIR T64"): 3 files')).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on mimir-demo.t64' });

  await test.step('the Explorer lists its directory, each file by its entry', async () => {
    await expect(page.getByRole('region', { name: 'Tape' }).locator('.sec-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(files.getByRole('listitem')).toHaveText([/^1\s*"MIMIR BOOT"\s*PRG/, /^2\s*"MIMIR DEMO"\s*PRG/, /^3\s*"MIMIR SINE"\s*PRG/]);
    await expect(files.getByRole('listitem').nth(2)).toHaveAttribute('title', /the directory's end \$c3c6 is wrong .*Open MIMIR SINE \(T64, \$4000-\$41ff\)/);
    await expect(page.locator('.side-inner')).toContainText('3 files · T64 "MIMIR T64" · in the datasette on Build & Run');
  });

  await test.step('the Tape tab: the directory, a row a file', async () => {
    await page.getByRole('tab', { name: /^Tape/ }).click();
    const table = page.getByRole('table', { name: 'Tape files' });
    await expect(page.locator('.xref-head').first()).toContainText('mimir-demo.t64 (a T64 "MIMIR T64", version $0101, C64S tape image file): 3 files');
    await expect(table.locator('thead th').first()).toHaveText('Entry');
    await expect(table.locator('tbody tr td:nth-child(1)')).toHaveText(['1', '2', '3']);
    await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['T64 PRG', 'T64 PRG', 'T64 PRG']);
    await expect(table.locator('tbody tr td:nth-child(4)')).toHaveText(['"MIMIR BOOT"', '"MIMIR DEMO"', '"MIMIR SINE"']);
    await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText([/^\$0801–\$08[0-9a-f]{2}$/, '$0801–$37ff', '$4000–$41ff']);
    await expect(table.locator('tbody tr').nth(2).locator('td').nth(6)).toContainText('the directory\'s end $c3c6 is wrong');
  });

  await test.step('Save files… saves every file as a PRG', async () => {
    const out = join(workDir, 't64-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of mimir-demo\.t64 to /)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['MIMIR BOOT.prg', 'MIMIR DEMO.prg', 'MIMIR SINE.prg']);
    expect(readFileSync(join(out, 'MIMIR DEMO.prg'))).toEqual(demo);
  });

  await test.step('Export files to project without a project asks for one for the tape\'s sources; Cancel leaves the work as it was', async () => {
    await page.getByRole('button', { name: 'Export files to project' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export files to project needs a project' });
    await expect(dialog).toContainText('Export files to project writes the 3 sources of mimir-demo.t64 in a folder of the project, mimir-demo.');
    await expect(dialog.getByLabel('Name')).toHaveValue('mimir-demo');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: /^No project/ })).toBeVisible();
  });

  await test.step('Build & Run: VICE autostarts a T64 of the built boot file and the files after it', async () => {
    await openSection(page, 'Tape');
    await files.getByRole('listitem').filter({ hasText: 'MIMIR BOOT' }).click();
    await expect(toast(page, 'Loaded MIMIR BOOT.prg at $0801')).toBeVisible();
    await expectFiles(page, ['MIMIR BOOT.prg']);
    test.skip(!existsSync(standIn), 'needs where.exe');
    await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
    // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
    await fromBuildMenu(page, /^VICE/);
    await expect(toast(page, /^VICE autostarts .+\.t64: the built .+ as its first file, then the files of mimir-demo\.t64 after "MIMIR BOOT"$/)).toBeVisible({ timeout: 120_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    const log = await page.locator('.build-log').innerText();
    const started = /> VICE started \(pid -?\d+\): (.+?\.t64) autostarted/.exec(log);
    expect(started, log.slice(-600)).toBeTruthy();
    const t64 = readFileSync(started![1]);
    expect(t64.subarray(0, 20).toString('latin1')).toBe('C64S tape image file');
    // three entries, the demo's bytes as they were, the sine table's end set right ($4200)
    expect(t64.readUInt16LE(0x24)).toBe(3);
    expect(t64.indexOf(demo.subarray(2))).toBeGreaterThan(0);
    expect(t64.readUInt16LE(0x40 + 2 * 32 + 4)).toBe(0x4200);
  });

  await test.step('Sindri runs the boot file with the T64 in its datasette: LOAD from the tape loads the demo, which Unpack takes', async () => {
    const bar = page.locator('.pack-bar');
    await expect(bar).toContainText('MIMIR BOOT.prg is packed.', { timeout: 60_000 });
    await expect(bar).toContainText(/the program starts at \$0810/);
    await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
    await expect(toast(page, /^Unpacked MIMIR BOOT\.prg: \d+ bytes at \$[0-9a-f]{4}-\$37ff$/)).toBeVisible({ timeout: 60_000 });
    const done = page.locator('.unpack-bar');
    await done.getByText('Layer report').click();
    await expect(done.locator('.unpack-log')).toContainText('Tape: datasette: a T64 of 3 files, the tape stood after the file (before file 2), now before file 3');
  });

  await test.step('ejecting the tape takes the section and the tab away', async () => {
    await page.getByRole('button', { name: 'Eject tape' }).click();
    await expect(files).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /^Tape/ })).toHaveCount(0);
  });
});

test('a mounted BoozeLoader disk: its files in the Booze script tab, unpacked, saved, and the script of the program that loads them', async ({ app, page, workDir }) => {
  // fixtures/d64/booze-demo.d64 (packages/core/test/booze-disk.test.ts): a boot program whose code loads files 0-2 by
  // number, the raster demo packed with ByteBoozer 2, a table that is not packed, and a file packed in place
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/booze-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted booze-demo.d64: "BOOZE DEMO", 1 file, a BoozeLoader disk with 3 files of its own')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('BoozeLoader disk: 3 files the loader reads, not in the directory');
  const files = page.getByRole('table', { name: 'BoozeLoader files' }), script = page.getByRole('table', { name: 'BoozeLoader script' });

  await test.step('the Explorer opens the tab, a row per file by its number', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Booze script' }).click();
    await expect(page.getByRole('tab', { name: /Booze script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Booze script/ })).toContainText('3');
    await expect(page.locator('.spindle-head').first()).toContainText('Files of booze-demo.d64 (BoozeLoader, side 1, packed with ByteBoozer 2): 3 files, 2 unpacked');
    await expect(files.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '$02']);
    await expect(files.locator('tbody tr td:nth-child(5)')).toHaveText(['file00_0801.prg', 'file01_4000.prg', 'file02_4c18.prg']);
    await expect(files.locator('tbody tr td:nth-child(3)')).toHaveText(['$0801–$37ff', '—', '$4c18–$4fff']);
    await expect(files.locator('tbody tr').nth(1).locator('td').nth(5)).toHaveText('not packed · from 3/5, 2 sectors');
    await expect(script).toHaveCount(0);
  });

  await test.step('a row opens its file unpacked, as a PRG where it unpacks to', async () => {
    await files.getByRole('row', { name: /file00_0801/ }).click();
    await expect(toast(page, 'Loaded file00_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(files, 5)).toHaveText(['file00_0801.prg']);
  });

  await test.step('Save files… saves them unpacked and as they are on the disk, with the list', async () => {
    const out = join(workDir, 'booze-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of booze-demo\.d64 to .* \(2 unpacked, and as they are on the disk\), and booze-demo-booze\.txt, the list of them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['booze-demo-booze.txt', 'file00_0801.b2', 'file00_0801.prg', 'file01_4000.prg', 'file02_4c18.b2', 'file02_4c18.prg']);
    expect(readFileSync(join(out, 'file00_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'booze-demo-booze.txt'), 'utf8')).toContain('file01_4000.prg');
  });

  await test.step('the boot program\'s code is its script: its loads, with what each file unpacks to on the disk', async () => {
    await page.getByRole('list', { name: 'Files on booze-demo.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
    await expect(toast(page, 'Loaded BOOT.prg at $0801')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Booze script/ })).toContainText('6');
    await expect(page.locator('.spindle-head').nth(1)).toContainText('BoozeLoader script: 3 loads from the code that calls the loader at $082a');
    await expect(script.locator('tbody tr td:nth-child(2)')).toHaveText(['side 1', 'load $00', 'call $1000', 'load $01', 'load $02', 'call $2000 x=$05']);
    await expect(script.locator('tbody tr').nth(1).locator('td').nth(2)).toHaveText('file00_0801.prg → $0801–$37ff');
    await expect(script.locator('tbody tr').nth(2).locator('td').nth(2)).toHaveText('—');
    // the Loaders section knows it
    await openSection(page, 'Loaders');
    await expect(page.locator('.loader-name').first()).toHaveText('BoozeLoader (HCL/Booze Design)');
  });

  await test.step('it copies the script, each load with its file', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the BoozeLoader script')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe('; BoozeLoader script, read back by Mimir Studio from the code that calls the loader at $082a: 3 loads.');
    expect(text).toContain('  load $00                   ; $0812, file00_0801.prg, unpacks to $0801-$37ff');
    expect(text).toContain('  load $01                   ; $081a, file01_4000.prg');
  });

  await test.step('a row of the script goes to its code; a load\'s file opens from its row', async () => {
    await script.getByRole('row', { name: /call \$2000/ }).click();
    await expect(statusBar(page)).toContainText('$0824');
    await script.getByRole('button', { name: 'Open file02_4c18.prg' }).click();
    await expect(toast(page, 'Loaded file02_4c18.prg at $4c18')).toBeVisible();
    // the file is marked in the disk's files and on the script's line that loads it
    await expect(inProject(files, 5)).toHaveText(['file02_4c18.prg']);
    await expect(inProject(script, 2)).toHaveText(['load $02']);
  });

  await test.step('ejecting the disk takes its files away; the program\'s script stays', async () => {
    await page.getByRole('list', { name: 'Files on booze-demo.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
    await expectFiles(page, ['BOOT.prg']);
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(files).toHaveCount(0);
    await expect(script.locator('tbody tr td:nth-child(3)')).toHaveText(['—', '—', '—', '—', '—', '—']);
    await expect(page.getByRole('tab', { name: /Booze script/ })).toContainText('3');
  });
});

test('a mounted Sparkle disk: its bundles in the Sparkle script tab, their files open, the loader script copied and saved', async ({ workDir, app, page }) => {
  // fixtures/d64/sparkle-demo.d64 (packages/core/test/sparkle-disk.test.ts): Memento Mori's layout with the raster demo as
  // the first bundle, a bundle with a file under the I/O area, and a small one in the block where that one ends
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/sparkle-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted sparkle-demo.d64: "SPARKLE DEMO", 1 file, a Sparkle disk with 3 bundles of files (side 1)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Sparkle disk: 3 bundles of files the loader reads, not in the directory');
  const bundles = page.getByRole('table', { name: 'Sparkle bundles' });

  await test.step('the Explorer opens the tab, a row per file of each bundle', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Sparkle script' }).click();
    await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Sparkle script/ })).toContainText('3');
    await expect(page.locator('.spindle-head').first()).toContainText('Bundles of sparkle-demo.d64 (Sparkle, side 1): 3 bundles, 4 files');
    await expect(page.locator('.spindle-head').first()).toContainText('a part loads the next bundle with jsr $01f9, or picks one by its number first (lda #number / jsr $0160');
    await expect(bundles.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '', '$02']);
    await expect(bundles.locator('tbody tr td:nth-child(2)')).toHaveText(['$0801–$37ff', '$3000–$34af', '$d000–$d1f3', '$0400–$0427']);
    await expect(bundles.locator('tbody tr td:nth-child(4)')).toHaveText(['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle01_d000.prg', 'bundle02_0400.prg']);
    await expect(bundles.locator('tbody tr td:nth-child(5)')).toHaveText([/^from 1\/0, \d+ blocks · the boot program goes to \$0810 after it$/, /^from 1\/\d+, \d+ blocks?$/, 'under the I/O area', /^from 1\/\d+, in the block before it$/]);
  });

  await test.step('a row opens its file as a PRG at its address; + adds one', async () => {
    await bundles.getByRole('row', { name: /bundle00_0801/ }).click();
    await expect(toast(page, 'Loaded bundle00_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed into the bundle
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(bundles, 4)).toHaveText(['bundle00_0801.prg']);
    await bundles.getByRole('button', { name: 'Add bundle01_3000.prg to this project' }).click();
    await expectFiles(page, ['bundle00_0801.prg', 'bundle01_3000.prg']);
    await expect(inProject(bundles, 4)).toHaveText(['bundle00_0801.prg', 'bundle01_3000.prg']);
  });

  await test.step('Graphics opens at the start of the file opened last, in every view; one opened while it is open goes there at once', async () => {
    const view = page.getByLabel('Memory as graphics'), scroller = view.locator('.gfxv-scroll');
    // the address of the gutter row at the top of the picture
    const top = () => scroller.evaluate(el => [...el.querySelectorAll<HTMLElement>('.gfxv-row')].find(r => r.offsetTop <= el.scrollTop + 1 && r.offsetTop + r.offsetHeight > el.scrollTop + 1)?.dataset.addr ?? null);
    const mode = (name: string) => view.getByRole('button', { name, exact: true }).click();
    await page.getByRole('tab', { name: 'Graphics', exact: true }).click();
    // 40 characters of 8 bytes a row: $3000 is in the row from $2f80
    await expect.poll(top).toBe('2f80');
    // the file's first byte stays at the top, not the start of its row ($2f80 would be the screen at $2c00)
    await mode('Screens');
    await expect.poll(top).toBe('3000');
    await mode('Bitmaps');
    await expect.poll(top).toBe('2000');
    await mode('Sprites');
    await expect.poll(top).toBe('3000');
    await mode('Characters');
    await expect.poll(top).toBe('2f80');
    // with Graphics open: a file added from the script is at the top at once ($0400 is in the row from $03c0)
    await bundles.getByRole('button', { name: 'Add bundle02_0400.prg to this project' }).click();
    await expectFiles(page, ['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle02_0400.prg']);
    await expect.poll(top).toBe('03c0');
    await mode('Screens');
    await expect.poll(top).toBe('0400');
    await mode('Characters');
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
  });

  await test.step('it copies the loader script: the disk\'s entries, a paragraph per bundle, * under the I/O area', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the loader script')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe('# Sparkle loader script, rebuilt by Mimir Studio from sparkle-demo.d64 (Sparkle): 3 bundles, 4 files.');
    expect(text).toContain('Start:\t0810');
    expect(text).toContain('IL0:\t4');
    expect(text.filter(l => l.startsWith('File:'))).toEqual(['File:\t"bundle00_0801.prg"', 'File:\t"bundle01_3000.prg"', 'File:\t"bundle01_d000.prg*"', 'File:\t"bundle02_0400.prg"']);
  });

  await test.step('Save files… saves every file as a PRG, with the loader script that loads them', async () => {
    const out = join(workDir, 'sparkle-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 4 files of sparkle-demo\.d64's bundles to .*, and sparkle-demo\.sls, the loader script that loads them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle01_d000.prg', 'bundle02_0400.prg', 'sparkle-demo.sls']);
    expect(readFileSync(join(out, 'bundle00_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'sparkle-demo.sls'), 'utf8').split('\r\n')).toContain('File:\t"bundle01_d000.prg*"');
  });

  await test.step('in a project, Export files to project writes a source per bundle in a folder named after the disk', async () => {
    // the work made a project first, with the three files in it
    const parent = join(workDir, 'projects'), out = join(parent, 'sparkle', 'sparkle-demo');
    mkdirSync(parent, { recursive: true });
    await page.getByRole('button', { name: /^No project/ }).click();
    await page.getByRole('menuitem', { name: /^Create a project from this work…/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Create a project from this work' });
    await dialog.getByLabel('Name').fill('sparkle');
    await stubDialogs(app, { open: [parent] });
    await dialog.getByRole('button', { name: 'Change…' }).click();
    await dialog.getByRole('button', { name: 'Create project and move the work' }).click();
    await expect(page.getByRole('button', { name: 'Project sparkle' })).toBeVisible();
    await page.getByRole('button', { name: 'Export files to project' }).click();
    await expect(toast(page, `Exported 3 sources of sparkle-demo.d64 to ${out}, 1 of them with the files one load call loads, each in a segment written as its own PRG: every one assembles to the same bytes again`)).toBeVisible({ timeout: 60_000 });
    // the project's listing stays as it was
    await expectFiles(page, ['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle02_0400.prg']);
    expect(readdirSync(out).sort()).toEqual(['bundle00.asm', 'bundle01.asm', 'bundle02.asm', 'gfx', 'include', 'music', 'original']);
    // the binary files a source imports are named after its group: two never take each other's
    expect(readdirSync(join(out, 'music')).every(n => n.startsWith('bundle00_'))).toBe(true);
    expect(readFileSync(join(out, 'bundle01.asm'), 'utf8').split('\n').filter(l => l.startsWith('.file'))).toEqual(['.file [name="bundle01_3000.prg", segments="Bundle01_3000"]', '.file [name="bundle01_d000.prg", segments="Bundle01_d000"]']);
    // the raster demo as it is in the bundle, and its source as Mimir reads it
    expect(readFileSync(join(out, 'original', 'bundle00.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'bundle00.asm'), 'utf8')).toContain('BasicUpstart2(start)');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveCount(0);
  });
});

test('a Sparkle disk of the newest kind (as Colors keeps its blocks): its bundles listed, a file opened, the files saved', async ({ workDir, app, page }) => {
  // fixtures/d64/sparkle-sent-demo.d64 (packages/core/test/sparkle-disk.test.ts): the same three bundles, each block in
  // the order the drive sends it, the directory backwards, the first of the loader's sides (0) with a next one
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/sparkle-sent-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted sparkle-sent-demo.d64: "SPARKLE DEMO", 1 file, a Sparkle disk with 3 bundles of files (side 0)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Sparkle disk: 3 bundles of files the loader reads, not in the directory');
  const bundles = page.getByRole('table', { name: 'Sparkle bundles' });

  await test.step('the tab lists a row per file, and says the calls of the newest resident part and the next side', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Sparkle script' }).click();
    await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveAttribute('aria-selected', 'true');
    const head = page.locator('.spindle-head').first();
    await expect(head).toContainText('Bundles of sparkle-sent-demo.d64 (Sparkle, side 0): 3 bundles, 4 files');
    await expect(head).toContainText("a part loads the next bundle with jsr $021c, or one by its number with lda #number / jsr $019c (the drive's directory in 18/17 has every bundle)");
    await expect(head).toContainText('interleave 4, 3, 3, 3; then side 1');
    await expect(bundles.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '', '$02']);
    await expect(bundles.locator('tbody tr td:nth-child(2)')).toHaveText(['$0801–$37ff', '$3000–$34af', '$d000–$d1f3', '$0400–$0427']);
    await expect(bundles.locator('tbody tr td:nth-child(4)')).toHaveText(['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle01_d000.prg', 'bundle02_0400.prg']);
    await expect(bundles.locator('tbody tr td:nth-child(5)')).toHaveText([/^from 1\/0, \d+ blocks · the boot program goes to \$0810 after it$/, /^from 1\/\d+, \d+ blocks?$/, 'under the I/O area', /^from 1\/\d+, in the block before it$/]);
  });

  await test.step('a row opens its file: the raster demo as it was before it was packed', async () => {
    await bundles.getByRole('row', { name: /bundle00_0801/ }).click();
    await expect(toast(page, 'Loaded bundle00_0801.prg at $0801')).toBeVisible();
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(bundles, 4)).toHaveText(['bundle00_0801.prg']);
  });

  await test.step('Save files… saves every file as a PRG with the script, which says how the sides are counted', async () => {
    const out = join(workDir, 'sparkle-sent-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 4 files of sparkle-sent-demo\.d64's bundles to .*, and sparkle-sent-demo\.sls, the loader script that loads them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle01_d000.prg', 'bundle02_0400.prg', 'sparkle-sent-demo.sls']);
    expect(readFileSync(join(out, 'bundle00_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    const script = readFileSync(join(out, 'sparkle-sent-demo.sls'), 'utf8').split('\r\n');
    expect(script).toContain('# This is side 0; the loader goes on with side 1 (the loader counts the sides from 0).');
    expect(script).toContain('File:\t"bundle01_d000.prg*"');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveCount(0);
  });
});

test("a Sparkle disk of Median's kind (the walk afresh on each track, the directory backwards): its bundles listed with the loader's calls, a file opened", async ({ app, page }) => {
  // fixtures/d64/sparkle-median-demo.d64 (packages/core/test/sparkle-disk.test.ts): the same three bundles as Lethargy's
  // Median keeps them, with its resident part's calls, the first of the loader's sides (0) with a next one
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/sparkle-median-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted sparkle-median-demo.d64: "SPARKLE DEMO", 1 file, a Sparkle disk with 3 bundles of files (side 0)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Sparkle disk: 3 bundles of files the loader reads, not in the directory');
  const bundles = page.getByRole('table', { name: 'Sparkle bundles' });
  await page.locator('.disk-spindle').getByRole('button', { name: 'Sparkle script' }).click();
  await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveAttribute('aria-selected', 'true');
  const head = page.locator('.spindle-head').first();
  await expect(head).toContainText('Bundles of sparkle-median-demo.d64 (Sparkle, side 0): 3 bundles, 4 files');
  await expect(head).toContainText("a part loads the next bundle with jsr $01fc, or one by its number with lda #number / jsr $0184 (the drive's directory in 18/17 has every bundle)");
  await expect(head).toContainText('interleave 8, 6, 6, 6; then side 1');
  await expect(bundles.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '', '$02']);
  await expect(bundles.locator('tbody tr td:nth-child(2)')).toHaveText(['$0801–$37ff', '$3000–$34af', '$d000–$d1f3', '$0400–$0427']);
  await expect(bundles.locator('tbody tr td:nth-child(4)')).toHaveText(['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle01_d000.prg', 'bundle02_0400.prg']);
  await bundles.getByRole('row', { name: /bundle00_0801/ }).click();
  await expect(toast(page, 'Loaded bundle00_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Eject disk' }).click();
  await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveCount(0);
});

test("a mounted disk for Krill's loader: its files in the Krill script tab, unpacked, cc1541's command line copied and saved", async ({ workDir, app, page }) => {
  // fixtures/d64/krill-demo.d64 (packages/core/test/krill-disk.test.ts): a BASIC boot program, the raster demo packed
  // with the loader's ZX0 (with an end), a file packed in place under a dirart name, and a line of the dirart
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/krill-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted krill-demo.d64: "KRILL DEMO", 4 files, a disk for Krill\'s loader with 2 files packed with its ZX0')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText("Krill's loader: 2 files packed with its ZX0, loaded in the directory's order");
  const files = page.getByRole('table', { name: 'Krill files' });

  await test.step('the Explorer opens the tab, a row per file in the directory\'s order', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Krill script' }).click();
    await expect(page.getByRole('tab', { name: /Krill script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Krill script/ })).toContainText('3');
    await expect(page.locator('.spindle-head').first()).toContainText("Files of krill-demo.d64 (Krill's loader, its ZX0): 3 files, 2 unpacked");
    await expect(page.locator('.spindle-head').first()).toContainText('a part loads a file by its name, or the next file in the directory with an empty name');
    await expect(files.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '$02']);
    await expect(files.locator('tbody tr td:nth-child(2)')).toHaveText(['"KRILL DEMO"', '"----------------"', '"mn·· Aa#"@[]"']);
    await expect(files.locator('tbody tr td:nth-child(3)')).toHaveText(['$0801–$080d', '$597b–$5fff', '$cdc2–$cfff']);
    await expect(files.locator('tbody tr td:nth-child(4)')).toHaveText(['—', '$0801–$37ff', '$c830–$cfff']);
    await expect(files.locator('tbody tr td:nth-child(6)')).toHaveText(['file00_0801.prg', 'file01_0801.zx0', 'file02_c830.zx0']);
    await expect(files.locator('tbody tr td:nth-child(7)')).toHaveText([
      'a BASIC program: loaded with LOAD and RUN · from 1/0 · the directory shows 0 blocks (1)', 'packed with its ZX0, with an end · from 1/1 · the directory shows 0 blocks (7)', 'packed with its ZX0, in place · from 1/8 · the directory shows 0 blocks (3)',
    ]);
  });

  await test.step('a row opens its file unpacked, as a PRG at where it unpacks to; + adds one', async () => {
    await files.getByRole('row', { name: /file01_0801/ }).click();
    await expect(toast(page, 'Loaded file01_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(files, 6)).toHaveText(['file01_0801.zx0']);
    await files.getByRole('button', { name: 'Add file02_c830.zx0 to this project' }).click();
    await expectFiles(page, ['file01_0801.prg', 'file02_c830.prg']);
    await expect(inProject(files, 6)).toHaveText(['file01_0801.zx0', 'file02_c830.zx0']);
  });

  await test.step("it copies cc1541's command line: the directory in order, with its names, blocks and dirart line", async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the cc1541 command line')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe("# cc1541 command line, rebuilt by Mimir Studio from krill-demo.d64 (Krill's loader, its ZX0): 3 files, 2 of them packed.");
    expect(text.slice(text.indexOf(''))).toEqual(['', 'cc1541 -n "krill demo" -i "24#a02a" -S 1 \\', '  -f "krill demo" -B 0 -w file00_0801.prg \\', '  -f "----------------" -B 0 -w file01_0801.zx0 \\',
      '  -f "#6d#6e#bb#9f a#c1#23#22#40#5b#5d" -B 0 -w file02_c830.zx0 \\', '  -T DEL -f "#60#60#60#60" -L \\', '  krill-demo.d64']);
  });

  await test.step('Save files… saves every file as it is on the disk and unpacked, with the command line', async () => {
    const out = join(workDir, 'krill-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of krill-demo\.d64 to .* \(2 of them unpacked as well\), and krill-demo-cc1541\.sh, cc1541's command line that writes the disk again$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['file00_0801.prg', 'file01_0801.prg', 'file01_0801.zx0', 'file02_c830.prg', 'file02_c830.zx0', 'krill-demo-cc1541.sh']);
    expect(readFileSync(join(out, 'file01_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect([...readFileSync(join(out, 'file01_0801.zx0')).subarray(0, 4)]).toEqual([0x7b, 0x59, 0x08, 0x01]);
    expect(readFileSync(join(out, 'krill-demo-cc1541.sh'), 'utf8').split('\n')).toContain('  -f "----------------" -B 0 -w file01_0801.zx0 \\');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Krill script/ })).toHaveCount(0);
  });
});

test('a mounted disk with an IFFL file: the file opens as its parts in the IFFL parts tab, unpacked, and they are saved', async ({ workDir, app, page }) => {
  // fixtures/d64/iffl-demo.d64 (packages/core/test/iffl-disk.test.ts): a BASIC boot program and IFFLDATA, one file with
  // a table of lengths and three parts: the raster demo packed with Exomizer 3, a part of two pieces, a table not packed
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/iffl-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted iffl-demo.d64: "IFFL DEMO", 2 files; "IFFLDATA" is an IFFL file with 3 parts (the IFFL parts tab)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('IFFL: "IFFLDATA" is no program but 3 parts in one file, which the game loads by number');
  const parts = page.getByRole('table', { name: 'IFFL parts' });

  await test.step('the file in the directory does not open as a program: it shows its parts', async () => {
    await page.getByRole('list', { name: 'Files on iffl-demo.d64' }).getByRole('listitem').filter({ hasText: 'IFFLDATA' }).click();
    await expect(toast(page, '"IFFLDATA" is an IFFL file, not a program: 3 parts the game loads by number, packed with Exomizer 3. Open them in the IFFL parts tab')).toBeVisible();
    await expect(page.getByRole('tab', { name: /IFFL parts/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /IFFL parts/ })).toContainText('3');
    await expect(page.locator('.spindle-head').first()).toContainText('IFFL parts of iffl-demo.d64: "IFFLDATA", 3 parts, 2 unpacked (Exomizer 3)');
    await expect(parts.locator('tbody tr td:nth-child(1)')).toHaveText(['0', '1', '2']);
    await expect(parts.locator('tbody tr td:nth-child(3)').first()).toHaveText('$000fe');
    await expect(parts.locator('tbody tr td:nth-child(4)')).toHaveText(['$0801–$37ff', '$c000–$c7cf, $2000–$2257', '—']);
    await expect(parts.locator('tbody tr td:nth-child(6)')).toHaveText(['iffl01_part00.exo', 'iffl01_part01.exo', 'iffl01_part02.bin']);
    await expect(parts.locator('tbody tr td:nth-child(7)')).toHaveText(['packed with Exomizer 3: unpacked as it loads, from its end backwards', 'packed with Exomizer 3, 2 pieces: unpacked as it loads, from its end backwards', 'not packed with Exomizer 3: as it is stored']);
  });

  await test.step('a row opens its part unpacked, a PRG a piece; + adds a part', async () => {
    await parts.getByRole('row', { name: /iffl01_part00/ }).click();
    await expect(toast(page, 'Loaded iffl01_part00_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(parts, 6)).toHaveText(['iffl01_part00.exo']);
    await parts.getByRole('button', { name: 'Add part 1 unpacked to this project' }).click();
    await expectFiles(page, ['iffl01_part00_0801.prg', 'iffl01_part01_c000.prg', 'iffl01_part01_2000.prg']);
    await expect(inProject(parts, 6)).toHaveText(['iffl01_part00.exo', 'iffl01_part01.exo']);
  });

  await test.step('Save parts… saves every part as it is stored and its pieces unpacked', async () => {
    const out = join(workDir, 'iffl-parts');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save parts…' }).click();
    await expect(toast(page, /^Saved 3 IFFL parts of iffl-demo\.d64 to .* \(2 of them unpacked as well\)$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['iffl01_part00.exo', 'iffl01_part00_0801.prg', 'iffl01_part01.exo', 'iffl01_part01_2000.prg', 'iffl01_part01_c000.prg', 'iffl01_part02.bin']);
    expect(readFileSync(join(out, 'iffl01_part00_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'iffl01_part02.bin')).toString('latin1')).toBe('000500 ABC 000400 DEF 000300 GHI ');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /IFFL parts/ })).toHaveCount(0);
  });
});

test("a mounted disk for Krill's loader built with TinyCrunch (revision 166): its files opened unpacked from the Krill script tab", async ({ app, page }) => {
  // fixtures/d64/krill-tc-demo.d64 (packages/core/test/krill-disk.test.ts): a BASIC boot program, the raster demo packed
  // with TinyCrunch in place, as Fossil's Space Beer has its parts, and a file unpacking elsewhere
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/krill-tc-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted krill-tc-demo.d64: "TINY CRUNCH", 3 files, a disk for Krill\'s loader with 2 files packed with TinyCrunch')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText("Krill's loader: 2 files packed with TinyCrunch, loaded in the directory's order");
  const files = page.getByRole('table', { name: 'Krill files' });

  await test.step('the tab lists the files, where they load and where they unpack to', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Krill script' }).click();
    await expect(page.locator('.spindle-head').first()).toContainText("Files of krill-tc-demo.d64 (Krill's loader, TinyCrunch): 3 files, 2 unpacked");
    await expect(files.locator('tbody tr td:nth-child(3)')).toHaveText(['$0801–$080d', '$2cd6–$37ff', '$dd0d–$dfff']);
    await expect(files.locator('tbody tr td:nth-child(4)')).toHaveText(['—', '$0801–$37ff', '$c000–$c7cf']);
    await expect(files.locator('tbody tr td:nth-child(6)')).toHaveText(['file00_0801.prg', 'file01_0801.tc', 'file02_c000.tc']);
    await expect(files.locator('tbody tr td:nth-child(7)')).toHaveText([
      'a BASIC program: loaded with LOAD and RUN · from 1/0', 'packed with TinyCrunch, unpacked in place · from 1/1', 'packed with TinyCrunch, unpacked elsewhere · from 1/13',
    ]);
  });

  await test.step('a row opens its file unpacked, as a PRG at where it unpacks to', async () => {
    await files.getByRole('row', { name: /file01_0801/ }).click();
    await expect(toast(page, 'Loaded file01_0801.prg at $0801')).toBeVisible();
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
  });

  await test.step("it copies cc1541's command line with the files as .tc", async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the cc1541 command line')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe("# cc1541 command line, rebuilt by Mimir Studio from krill-tc-demo.d64 (Krill's loader, TinyCrunch): 3 files, 2 of them packed.");
    expect(text).toContain('  -f "a" -w file01_0801.tc \\');
  });
});

test("Krill's loader loading by track and sector: the program's script, the files outside the directory and the calls in the files", async ({ workDir, app, page }) => {
  // fixtures/prg/krill-ts-script.prg and fixtures/d64/krill-ts-demo.d64 (packages/core/test/krill-exomizer.test.ts): a
  // program with version 146's resident at $0200 and calls of it as Triad's Continuum (2014) has them (ldx #track /
  // ldy #sector / jsr, a raw load to $e000 with the carry set), and a disk whose files are packed with Exomizer 2 (exomizer
  // mem -f), with a part whose code loads files by track and sector and by a table, one of them outside the directory
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/krill-ts-script.prg')] });
  await fromFileMenu(page, 'Open PRG files…');
  await expect(toast(page, 'Loaded krill-ts-script.prg at $0200')).toBeVisible();
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/krill-ts-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted krill-ts-demo.d64: "TS DEMO", 7 files, a disk for Krill\'s loader with 6 files packed with Exomizer 2, loaded by track and sector (1 not in the directory)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText("Krill's loader: 6 files packed with Exomizer 2, loaded by their track and sector (1 not in the directory)");
  const script = page.getByRole('table', { name: 'Krill script' }), files = page.getByRole('table', { name: 'Krill files' }), calls = page.getByRole('table', { name: 'Krill calls' });

  await test.step("the program's calls are the script, each with its file on the mounted disk", async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Krill script' }).click();
    await expect(page.getByRole('tab', { name: /Krill script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Krill script/ })).toContainText('11');
    await expect(page.locator('.spindle-head').nth(1)).toContainText("Krill's loader script: 3 loads from the code that calls the loader at $0200, $020b");
    await expect(page.locator('.spindle-head').nth(1)).toContainText("ldx #track / ldy #sector / jsr: this build names a file by where it starts); the files are krill-ts-demo.d64's");
    await expect(script.locator('tbody tr td:nth-child(1)')).toHaveText(['$0227', '$0232', '$023d']);
    await expect(script.locator('tbody tr td:nth-child(2)')).toHaveText(['load 1/1', 'load 1/14', 'load 1/12 to $e000']);
    await expect(script.locator('tbody tr td:nth-child(3)')).toHaveText(['file01_2000.exo → $2000–$2bb7', 'file06_c000.exo → $c000–$c1d0', 'file05_7000.prg']);
    await expect(script.locator('tbody tr td:nth-child(4)').nth(2)).toHaveText('the carry set: to where the call says, not its load address');
  });

  await test.step('the files: the directory\'s, then the one outside it that the table loads, and the calls in their code', async () => {
    await expect(page.locator('.spindle-head').first()).toContainText("Files of krill-ts-demo.d64 (Krill's loader, Exomizer 2): 8 files, 6 unpacked");
    await expect(page.locator('.spindle-head').first()).toContainText("this build loads a file by its track and sector, as the calls in the files' code show; 1 file is not in the directory");
    await expect(files.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '$02', '$03', '$04', '$05', '$06', '1/6']);
    await expect(files.locator('tbody tr td:nth-child(2)').last()).toHaveText('not in the directory');
    await expect(files.locator('tbody tr td:nth-child(6)')).toHaveText(['file00_0801.prg', 'file01_2000.exo', 'file02_4000.exo', 'file03_6000.exo', 'file04_6800.exo', 'file05_7000.prg', 'file06_c000.exo', 't01s06_5000.exo']);
    await expect(files.locator('tbody tr td:nth-child(7)').nth(1)).toHaveText('packed with Exomizer 2, unpacked in place · from 1/1 · the directory shows 0 blocks (3) · loaded by the program at $0227, file06_c000.exo at $c000');
    await expect(files.locator('tbody tr td:nth-child(7)').last()).toHaveText('packed with Exomizer 2, unpacked elsewhere · from 1/6 · not in the directory · loaded by file06_c000.exo at $c010');
    await expect(calls.locator('tbody tr td:nth-child(2)')).toHaveText(['$c000', '$c010', '$c010', '$c010', '$c010', '$c01b']);
    await expect(calls.locator('tbody tr td:nth-child(3)')).toHaveText(['$020b', '$020b', '$020b', '$020b', '$020b', '$0200']);
    await expect(calls.locator('tbody tr td:nth-child(4)')).toHaveText(['load 1/1', 'load 1/4 (table $c030, entry 0)', 'load 1/6 (table $c030, entry 1)', 'load 1/8 (table $c030, entry 2)', 'load 1/10 (table $c030, entry 3)', 'load 1/12 to $e000']);
  });

  await test.step('it copies the script with cc1541\'s command line, and saves the files with both', async () => {
    await page.locator('.xref').nth(1).getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, "Copied Krill's loader script")).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe("; Krill's loader script, read back by Mimir Studio from the code that calls the loader at $0200 and $020b: 3 loads.");
    expect(text).toContain(`  ${'load 1/12 to $e000'.padEnd(38)} ; $023d, file05_7000.prg`);
    expect(text).toContain("# cc1541 command line, rebuilt by Mimir Studio from krill-ts-demo.d64 (Krill's loader, Exomizer 2): 8 files, 6 of them packed.");
    const out = join(workDir, 'krill-ts-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 8 files of krill-ts-demo\.d64 to .* \(6 of them unpacked as well\), and krill-ts-demo-cc1541\.sh, cc1541's command line that writes the disk again, and krill-ts-demo-krill-script\.txt, the program's calls of the loader$/)).toBeVisible();
    expect(readdirSync(out)).toEqual(expect.arrayContaining(['t01s06_5000.exo', 't01s06_5000.prg', 'krill-ts-demo-krill-script.txt', 'krill-ts-demo-cc1541.sh']));
    expect(readFileSync(join(out, 'krill-ts-demo-krill-script.txt'), 'utf8').split('\n')[0]).toBe(text[0]);
  });

  await test.step('a script row goes to its code; its button opens the file it loads, unpacked', async () => {
    await script.getByRole('row', { name: /load 1\/1\b/ }).click();
    await expect(statusBar(page)).toContainText('$0227');
    await script.getByRole('button', { name: 'Open file06_c000.exo' }).click();
    await expect(toast(page, 'Loaded file06_c000.prg at $c000')).toBeVisible();
    // marked in the script and in the files
    await expect(inProject(script, 2)).toHaveText(['load 1/14']);
    await expect(inProject(files, 6)).toHaveText(['file06_c000.exo']);
    await expect(inProject(calls, 5)).toHaveCount(0);
    // a call in a file's code opens the file it loads: marked in the calls, the files and the script
    await calls.locator('tbody tr').first().click();
    await expect(toast(page, 'Loaded file01_2000.prg at $2000')).toBeVisible();
    await expect(inProject(calls, 4)).toHaveText(['load 1/1']);
    await expect(inProject(files, 6)).toHaveText(['file01_2000.exo']);
    await expect(inProject(script, 2)).toHaveText(['load 1/1']);
  });
});

test('a mounted disk for the Covert Bitops loader: its files in the Covert script tab, opened unpacked, makedisk\'s command file copied and saved', async ({ workDir, app, page }) => {
  // fixtures/d64/covert-demo.d64 (packages/core/test/covert-disk.test.ts): a BASIC boot that loads "01" by its letters,
  // the raster demo packed with exomizer level, a Pucrunch file, an Exomizer 3 file and one as it is, laid out by makedisk
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/covert-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted covert-demo.d64: "COVERT DEMO", 5 files, a disk for the Covert Bitops loader (version 2, 3 files packed (Exomizer 1/2, Exomizer 3, Pucrunch), 1 load call read from the code)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Covert Bitops loader: version 2, 3 files packed (Exomizer 1/2, Exomizer 3, Pucrunch), 1 load call read from the code; files loaded by name, laid out by makedisk');
  const files = page.getByRole('table', { name: 'Covert files' });

  await test.step('the Explorer opens the tab, a row per file, the calls and the command file under them', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Covert script' }).click();
    await expect(page.getByRole('tab', { name: /Covert script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Covert script/ })).toContainText('5');
    await expect(page.locator('.spindle-head').first()).toContainText('Files of covert-demo.d64 (Covert Bitops loader, version 2): 5 files, 3 unpacked');
    await expect(page.locator('.spindle-head').first()).toContainText('laid out by makedisk');
    await expect(files.locator('tbody tr td:nth-child(2)')).toHaveText(['"COVERT DEMO"', '"01 RASTER"', '"02 ART"', '"03 MUSIC"', '"04 TEXT"']);
    await expect(files.locator('tbody tr td:nth-child(4)')).toHaveText(['—', '$0801–$37ff', '$4000–$47cf', '$1000–$15db', '—']);
    await expect(files.locator('tbody tr td:nth-child(6)')).toHaveText(['file00_0801.prg', 'file01_0801.exo', 'file02_4000.puc', 'file03_1000.exo3', 'file04_0400.prg']);
    await expect(files.locator('tbody tr').nth(1).locator('td:nth-child(7)')).toHaveText('Exomizer 1/2 (exomizer level (Exomizer 1: exomizer -r)) · loaded by $080d · from 17/1');
    await expect(page.getByRole('table', { name: 'Covert calls' }).locator('tbody tr td:nth-child(4)')).toHaveText(['ldx #"0" / ldy #"1" / jsr $c000']);
    await expect(page.getByLabel('Covert script', { exact: true })).toContainText('file01_0801.exo 01_RASTER');
    await expect(page.getByLabel('Covert script', { exact: true })).toContainText('makedisk covert-demo.d64 covert-demo.seq COVERT_DEMO_______CB_2A 10');
  });

  await test.step('a row loads its file into Mimir unpacked, as a PRG at where it unpacks to; + adds one', async () => {
    await files.getByRole('row', { name: /file01_0801/ }).click();
    await expect(toast(page, 'Loaded file01_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(files, 6)).toHaveText(['file01_0801.exo']);
    await files.getByRole('button', { name: 'Add file02_4000.puc to this project' }).click();
    await expectFiles(page, ['file01_0801.prg', 'file02_4000.prg']);
    await expect(inProject(files, 6)).toHaveText(['file01_0801.exo', 'file02_4000.puc']);
  });

  await test.step("it copies makedisk's command file, with the notes and the command line", async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the makedisk command file')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe('; makedisk command file, rebuilt by Mimir Studio from covert-demo.d64 (Covert Bitops loader, version 2): 5 files, 3 of them packed.');
    expect(text.slice(text.indexOf(''))).toEqual(['', 'file00_0801.prg COVERT_DEMO', 'file01_0801.exo 01_RASTER', 'file02_4000.puc 02_ART', 'file03_1000.exo3 03_MUSIC', 'file04_0400.prg 04_TEXT', '',
      '; makedisk covert-demo.d64 covert-demo.seq COVERT_DEMO_______CB_2A 10']);
  });

  await test.step('Save files… saves every file as it is on the disk and unpacked, with the command file', async () => {
    const out = join(workDir, 'covert-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 5 files of covert-demo\.d64 to .* \(3 of them unpacked as well\), covert-demo\.seq, makedisk's command file that writes the disk again, and covert-demo-makedisk\.txt$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['covert-demo-makedisk.txt', 'covert-demo.seq', 'file00_0801.prg', 'file01_0801.exo', 'file01_0801.prg', 'file02_4000.prg', 'file02_4000.puc', 'file03_1000.exo3', 'file03_1000.prg', 'file04_0400.prg']);
    expect(readFileSync(join(out, 'file01_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    // as it is on the disk: exomizer level, where it ends ($3800) high byte first
    expect([...readFileSync(join(out, 'file01_0801.exo')).subarray(0, 2)]).toEqual([0x38, 0x00]);
    expect(readFileSync(join(out, 'covert-demo.seq'), 'utf8').split('\r\n')).toEqual(['file00_0801.prg COVERT_DEMO', 'file01_0801.exo 01_RASTER', 'file02_4000.puc 02_ART', 'file03_1000.exo3 03_MUSIC', 'file04_0400.prg 04_TEXT', '']);
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Covert script/ })).toHaveCount(0);
  });
});

test("a mounted disk for DLoC's loader: its files in the order they load, the parts' calls, opened unpacked, the script copied and saved", async ({ workDir, app, page }) => {
  // fixtures/d64/dloc-demo.d64 (packages/core/test/dloc-disk.test.ts): a boot laid out as Six's packer lays it out that
  // loads PART1 by its name, PART1 the raster demo packed with ZX0 (and a load of PART2 after it), PART2 opening DATA
  // by its name and MUSIC through a table, both not packed
  const summary = '2 files packed with ZX0, 3 load calls read from the code; BOOT → PART1 → PART2 (a part reads DATA, MUSIC)';
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/dloc-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, `Mounted dloc-demo.d64: "DLOC DEMO", 5 files, a disk for DLoC's loader (${summary})`)).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText(`DLoC's loader: ${summary}; files loaded by name`);
  const files = page.getByRole('table', { name: 'DLoC files' });

  await test.step('the Explorer opens the tab: a row per file in the order they load, the calls and the script under them', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'DLoC script' }).click();
    await expect(page.getByRole('tab', { name: /DLoC script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /DLoC script/ })).toContainText('5');
    await expect(page.locator('.spindle-head').first()).toContainText("Files of dloc-demo.d64 (DLoC's loader): 5 files, 3 unpacked");
    await expect(files.locator('tbody tr td:nth-child(2)')).toHaveText(['"BOOT"', '"PART1"', '"PART2"', '"DATA"', '"MUSIC"']);
    await expect(files.locator('tbody tr td:nth-child(4)')).toHaveText(['$0801–$081b', '$0801–$380d', '$0801–$0fe6', '—', '—']);
    await expect(files.locator('tbody tr td:nth-child(6)')).toHaveText(['boot.prg', 'part1.zx0', 'part2.zx0', 'data.prg', 'music.prg']);
    await expect(files.locator('tbody tr').nth(1).locator('td:nth-child(7)')).toHaveText('ZX0, unpacked while it loads; starts at $0810 · loaded by $0813 in "BOOT" · from 1/2');
    await expect(files.locator('tbody tr').nth(4).locator('td:nth-child(7)')).toContainText('named in "PART2" at $0a03');
    await expect(page.getByRole('table', { name: 'DLoC calls' }).locator('tbody tr td:nth-child(5)')).toHaveText([
      'lda #$05 / ldx #<name / ldy #>name / jmp $fc00 ("PART1")', 'lda #$05 / ldx #<name / ldy #>name / jmp $fc00 ("PART2")',
      'lda #$04 / ldx #<name / ldy #>name / clc / jsr $fc03 ("DATA")', 'sec / jsr $fc03', 'lda #$08 / jsr $fc06', 'ldx #$00 / ldy #$0b / jsr $fc09',
    ]);
    await expect(page.getByLabel('DLoC script', { exact: true })).toContainText(';       $3800: loads "PART2"');
    await expect(page.getByLabel('DLoC script', { exact: true })).toContainText('c1541 -format "dloc demo,26" d64 dloc-demo.d64 -write boot.prg "boot" -write part1.zx0 "part1"');
  });

  await test.step('a row loads its file into Mimir unpacked, as a PRG at where it unpacks to; + adds one', async () => {
    await files.getByRole('row', { name: /part1\.zx0/ }).click();
    await expect(toast(page, 'Loaded part1_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(files, 6)).toHaveText(['part1.zx0']);
    await files.getByRole('button', { name: 'Add boot.prg to this project' }).click();
    await expectFiles(page, ['part1_0801.prg', 'boot_0801.prg']);
    await expect(inProject(files, 6)).toHaveText(['boot.prg', 'part1.zx0']);
  });

  await test.step('it copies the script: the files in the order they load and c1541 writing the disk again', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the DLoC script')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe("; DLoC's loader (Six/Dark Lords of Chaos), read by Mimir Studio from dloc-demo.d64: 5 files, 2 of them packed with ZX0.");
    expect(text).toContain(';       $0a03: the name "MUSIC" (what it opens)');
    expect(text[text.length - 1]).toBe('c1541 -format "dloc demo,26" d64 dloc-demo.d64 -write boot.prg "boot" -write part1.zx0 "part1" -write part2.zx0 "part2" -write data.prg "data" -write music.prg "music"');
  });

  await test.step('Save files… saves every file as it is on the disk and unpacked, with the script', async () => {
    const out = join(workDir, 'dloc-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 5 files of dloc-demo\.d64 to .* \(3 of them unpacked as well\), and dloc-demo-dloc\.txt: the files in the order they load and c1541's command line that writes the disk again$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['boot.prg', 'boot_0801.prg', 'data.prg', 'dloc-demo-dloc.txt', 'music.prg', 'part1.zx0', 'part1_0801.prg', 'part2.zx0', 'part2_0801.prg']);
    const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
    expect(readFileSync(join(out, 'part1_0801.prg')).subarray(0, demo.length)).toEqual(demo);
    // as it is on the disk: where it unpacks to and where it starts, then the stream
    expect([...readFileSync(join(out, 'part1.zx0')).subarray(0, 4)]).toEqual([0x01, 0x08, 0x10, 0x08]);
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /DLoC script/ })).toHaveCount(0);
  });
});

test('a cartridge image cut short opens repaired: an 8 KB ROM under a header for 16 KB is the 8K cartridge it is, and the Explorer says what was wrong', async ({ workDir: work, app, page }) => {
  // as a converter wrote it (ten cartridges of a collection of 198 are like this, and VICE does not attach them): the
  // header's EXROM and GAME low, a CHIP packet of $4000 bytes, and the file ends after 8 KB of them
  const rom = new Uint8Array(0x2000).fill(0xea);
  rom.set([0x09, 0x80, 0x09, 0x80, 0xc3, 0xc2, 0xcd, 0x38, 0x30, 0xee, 0x20, 0xd0, 0x4c, 0x09, 0x80]);
  const image = new Uint8Array(0x50 + 0x2000);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) image[at + i] = s.charCodeAt(i); };
  text(0, 'C64 CARTRIDGE   '); image[0x13] = 0x40; image[0x14] = 1; text(0x20, 'CUT');
  text(0x40, 'CHIP'); image[0x46] = 0x40; image[0x47] = 0x10; image[0x4c] = 0x80; image[0x4e] = 0x40;
  image.set(rom, 0x50);
  const file = join(work, 'cut.crt');
  writeFileSync(file, image);
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await fromFileMenu(page, 'Open a cartridge (.crt)…');
  await expect(toast(page, 'Opened the cartridge cut.crt: Normal cartridge, 8 KB, 8K mode; bank00_8000.prg at $8000')).toBeVisible();
  await expect(toast(page, /^cut\.crt says its CHIP packet 0 holds 16 KB, but the file ends after 8 KB of them: it is opened with the 8 KB it has, as the 8K cartridge it is/)).toBeVisible();
  await waitForListing(page);
  // the Explorer keeps saying it, with the cartridge
  const note = page.getByRole('note', { name: 'The image was repaired' });
  await expect(note).toContainText('Repaired when it was opened: cut.crt says its CHIP packet 0 holds 16 KB');
  await expect(note).toContainText('VICE does not attach the file as it is');
  if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'cart-repaired.png') });
  // the listing has the cartridge's start, and the image the project keeps is rebuilt byte for byte
  await expect(listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^8009$/ }) })).toContainText('inc');
  await page.keyboard.press('F7');
  await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  await page.getByRole('tab', { name: 'Build output' }).click();
  await expect(page.locator('.build-log')).toContainText('Built-in cartridge OK: cut.crt 8272 / 8272 bytes identical to cut.crt');
});
