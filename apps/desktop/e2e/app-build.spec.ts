/* End-to-end tests of what goes out of Mimir and of its tools: export, Verify, Build & Run, the assemblers, unpacking
 * and packing, music, the library and Git. Moved out of app.spec.ts, each test as it was. */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, repoDir, test } from './fixtures';
import { dialogOptions, fromBuildMenu, fromFileMenu, fromSubmenu, goTo, expectFiles, headerRow, listing, listingRows, openSection, statusBar, stubDialogs, libScript, templateFolder, toast, waitForListing, playMusicIn } from './helpers';
import { OLD, NEW, outTab, rowAt } from './app-helpers';

test('exclude a block from the build', async ({ page }) => {
  await waitForListing(page);
  await goTo(page, 'sine_09b5');

  await test.step('right-click → Exclude block from the build', async () => {
    await headerRow(page, '09b5').click({ button: 'right' });
    await fromSubmenu(page, 'Block', 'Exclude block from the build');
    await expect(toast(page, '$09b5–$0ab4 is left out of the build')).toBeVisible();
    await expect(headerRow(page, '09b5').locator('.hdr-excluded')).toBeVisible();
    const text = (await listingRows(page)).map(r => r.text);
    expect(text).toContain('#if INCLUDE_sine_09b5');
    expect(text).toContain('.label sine_09b5 = $09b5');
    expect(text).toContain('#endif');
    expect(text).toContain('// #define INCLUDE_sine_09b5');
  });

  await test.step('F7 verifies the rest and says what was left out', async () => {
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await expect(page.locator('.bottom .build')).toContainText('(256 bytes left out of the build)');
  });

  await test.step('the inspector puts it back', async () => {
    await page.keyboard.press('Control+j');
    await goTo(page, 'sine_09b5');
    const box = page.locator('.inspector').getByLabel('Include in the build');
    await expect(box).not.toBeChecked();
    await box.check();
    await expect(headerRow(page, '09b5').locator('.hdr-excluded')).toHaveCount(0);
    await expect(box).toBeChecked();
  });
});

test('open a PRG, save and export through stubbed file dialogs', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  const prg = join(repoDir, 'fixtures/prg/raster-demo.prg');

  const file = page.getByRole('button', { name: 'File', exact: true });
  const menu = page.getByRole('menu');

  await test.step('File → Open PRG files… opens a PRG; the File button closes its menu too', async () => {
    await file.click();
    await expect(file).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.getByRole('menuitem')).toHaveText(['Smart attach…', 'Open PRG files…Ctrl+O', 'Add PRG files to the project…', 'Open a cartridge (.crt)…', 'Open a VICE snapshot (.vsf)…', 'Open the VICE quicksave snapshotF9', 'Mount disk images (D64, G64)…', 'Insert tape images (TAP, T64)…', 'Continue in the Assembler…', 'Save: create a project from this work…Ctrl+S', 'Save a copy of the project file…']);
    await file.click();
    await expect(menu).toBeHidden();
    await expect(file).toHaveAttribute('aria-expanded', 'false');

    await stubDialogs(app, { open: [prg] });
    await file.click();
    await menu.getByRole('menuitem', { name: 'Open PRG files…' }).click();
    await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
    await expect(statusBar(page)).toContainText('$0810 · start');
  });

  await test.step('rename, then File → Save makes a project of the work', async () => {
    await goTo(page, OLD);
    await page.keyboard.press('n');
    await page.getByLabel('Label at $092d').fill(NEW);
    await page.getByLabel('Label at $092d').press('Enter');
    await expect(statusBar(page)).toContainText(`$092d · ${NEW}`);

    await file.click();
    await menu.getByRole('menuitem', { name: 'Save: create a project from this work…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Create a project from this work' });
    await expect(dialog.getByLabel('Name')).toHaveValue('raster-demo');
    await dialog.getByLabel('Name').fill('demo');
    await stubDialogs(app, { open: [work] });
    await dialog.getByRole('button', { name: 'Change…' }).click();
    await expect(dialog.locator('.np-parent')).toContainText(work);
    await dialog.getByRole('button', { name: 'Create project and move the work' }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, `Created the project demo in ${join(work, 'demo')}: the work is saved there`)).toBeVisible();
    expect(readFileSync(join(work, 'demo', 'demo.mimir.json'), 'utf8')).toContain(NEW);
    await expect(page.getByRole('button', { name: 'Project demo' })).toBeVisible();

    await file.click();
    await menu.getByRole('menuitem', { name: 'Save project' }).click();
    await expect(toast(page, `Project saved to ${join(work, 'demo', 'demo.mimir.json')}`)).toBeVisible();
  });

  await test.step("Ctrl+E verifies and exports the Kick Assembler project into the project's source folder", async () => {
    const out = join(work, 'demo', 'source');
    await page.keyboard.press('Control+e');
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    expect(readdirSync(out)).toEqual(expect.arrayContaining(['raster-demo.asm', 'raster-demo.mimir.json', 'build.bat', 'build.sh', 'include', 'original']));
    const asm = readFileSync(join(out, 'raster-demo.asm'), 'utf8');
    expect(asm).toContain(`ldx ${NEW}`);
    expect(asm).not.toContain(OLD);
    expect(existsSync(join(out, 'original', 'raster-demo.prg'))).toBe(true);
    // nothing to put in it: no bookmarks, no comments
    expect(existsSync(join(out, 'NOTES.html'))).toBe(false);
  });
});

test('the Editor button opens the export in the external editor, with its first .asm file', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  // the editor set in Settings; what the main process starts is recorded instead of opening a real editor
  const subl = join(work, 'Sublime Text', 'subl.exe');
  mkdirSync(dirname(subl), { recursive: true });
  writeFileSync(subl, '');
  await app.evaluate((_e, exe) => {
    const req = (process as unknown as { mainModule: { require: (m: string) => any } }).mainModule.require; // eslint-disable-line @typescript-eslint/no-explicit-any
    const cp = req('node:child_process'), { EventEmitter } = req('node:events');
    const g = globalThis as unknown as { spawned: { file: string; args: string[]; cwd: string }[] };
    g.spawned = [];
    const real = cp.spawn;
    cp.spawn = (file: string, args: string[], o: { cwd: string }) => {
      // Kick Assembler (verify, export) still runs for real
      if (file !== exe) return real(file, args, o);
      g.spawned.push({ file, args, cwd: o.cwd });
      const child = Object.assign(new EventEmitter(), { pid: 4242, unref: () => {} });
      setImmediate(() => child.emit('spawn'));
      return child;
    };
  }, subl);
  const spawned = () => app.evaluate(() => (globalThis as unknown as { spawned: { file: string; args: string[]; cwd: string }[] }).spawned);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Packers & editor' }).click();
  await page.locator('#set-editorPath').fill(subl);
  await expect(page.locator('#set-editorArgs')).toHaveValue('{dir} {file}');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
  const editor = page.getByRole('button', { name: 'Editor', exact: true });
  await expect(editor).toHaveAttribute('title', /^Open the export in Sublime Text:/);
  const out = join(work, 'export');

  await test.step('before an export it exports the project first, then opens that', async () => {
    await stubDialogs(app, { open: [out] });
    await editor.click();
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    await expect(toast(page, `Sublime Text opened ${out} with raster-demo.asm`)).toBeVisible();
    expect(await spawned()).toEqual([{ file: subl, args: [out, join(out, 'raster-demo.asm')], cwd: out }]);
  });

  await test.step('after it, the export is opened as it is', async () => {
    writeFileSync(join(out, 'raster-demo.asm'), '// edited in the editor\n');
    await editor.click();
    await expect.poll(async () => (await spawned()).length).toBe(2);
    expect((await spawned())[1]).toEqual({ file: subl, args: [out, join(out, 'raster-demo.asm')], cwd: out });
    expect(readFileSync(join(out, 'raster-demo.asm'), 'utf8')).toBe('// edited in the editor\n');
  });
});

test('a packed PRG is reported and unpacked with Sindri, or an external unpacker', async ({ app, page }) => {
  // fixtures/prg/packed-demo.prg: the demo behind a decruncher stub (fakePack: a mover, then a decoder at $0340),
  // which Sindri runs in its emulated C64; fake-unp64.cjs (a stand-in for unp64, run with this Node)
  // undoes it as an external unpacker and names its result `<name>.0810` the way unp64 does
  const fake = join(repoDir, 'packages/core/test/helpers/fake-unp64.cjs');
  await waitForListing(page);
  await openSection(page, 'Files');
  await openSection(page, 'Program start');
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  const open = async () => {
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/packed-demo.prg')] });
    await page.keyboard.press('Control+o');
    await expect(bar).toContainText('packed-demo.prg is packed.');
  };

  await test.step('opening it shows the packed notice with the layers, the Explorer badge and a problem', async () => {
    await open();
    await expect(toast(page, 'Loaded packed-demo.prg at $0801')).toBeVisible();
    await expect(bar).toContainText('The listing shows the decruncher at $080d and the packed data, not the program.');
    // Sindri runs every file opened and reports what it peeled off
    await expect(bar).toContainText(/Sindri peels off 2 layers: an unknown mover at \$080d \(fingerprint [0-9a-f]{8}\), then an unknown decoder at \$0340 \(fingerprint [0-9a-f]{8}\); the program starts at \$0810/, { timeout: 30_000 });
    await openSection(page, 'Files');
    await expect(page.locator('.file-row', { hasText: 'packed-demo.prg' }).locator('.pill.pack')).toHaveText('packed');
    await page.keyboard.press('Control+j');
    await page.getByRole('tab', { name: /Problems/ }).click();
    await expect(page.locator('.loglist')).toContainText('packed-demo.prg is packed');
    await expect(page.locator('.loglist')).toContainText('Unpack it (Unpack) to see the program.');
  });

  await test.step('Unpack replaces it with the program and sets its start', async () => {
    await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
    await expect(toast(page, 'Unpacked packed-demo.prg: 12287 bytes at $0801-$37ff')).toBeVisible({ timeout: 30_000 });
    await expect(done).toContainText('Unpacked packed-demo.prg: packed-demo-unpacked.prg, $0801-$37ff, starting at $0810 (set as the program start).');
    await done.getByText('Layer report').click();
    await expect(done.locator('.unpack-log')).toContainText('layer 0  $080d  start           mover');
    await expect(done.locator('.unpack-log')).toContainText('layer 1  $0340  jmp from $0839  decoder');
    await expect(done.locator('.unpack-log')).toContainText('saved layer 2: $0801-$37ff (12.0 KB), start with SYS 2064 = $0810');
    await expect(bar).toHaveCount(0);
    await expectFiles(page, ['packed-demo-unpacked.prg']);
    await expect(page.locator('.side-sec', { hasText: 'Program start' })).toContainText('set by you');
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('with Unpack packed files when they are opened, it is unpacked as it opens; a program that is not packed opens as it is', async () => {
    await page.getByRole('button', { name: 'Dismiss the unpacker result' }).click();
    await page.getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('tab', { name: 'General', exact: true }).click();
    await settings.getByLabel('Unpack packed files when they are opened').check();
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/packed-demo.prg')] });
    await page.keyboard.press('Control+o');
    await expect(done).toContainText('Unpacked packed-demo.prg as it was opened (Settings → General): packed-demo-unpacked.prg, $0801-$37ff, starting at $0810', { timeout: 30_000 });
    await expect(bar).toHaveCount(0);
    await expectFiles(page, ['packed-demo-unpacked.prg']);
    // a program that is not packed opens as it is
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
    await page.keyboard.press('Control+o');
    await expect(statusBar(page)).toContainText('$0810 · start');
    await expect(statusBar(page)).not.toContainText('analysing');
    await expectFiles(page, ['raster-demo.prg']);
    // off again for the external unpacker below
    await page.getByRole('button', { name: 'Settings' }).click();
    await settings.getByRole('tab', { name: 'General', exact: true }).click();
    await settings.getByLabel('Unpack packed files when they are opened').uncheck();
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  });

  await test.step('an external unpacker set in Settings runs instead', async () => {
    await page.getByRole('button', { name: 'Dismiss the unpacker result' }).click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Packers & editor' }).click();
    await expect(page.locator('#set-unpackerPath')).toHaveValue('');
    await page.locator('#set-unpackerPath').fill(process.execPath);
    await page.locator('#set-unpackerArgs').fill(`"${fake}" {in}`);
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
    await open();
    await bar.getByRole('button', { name: 'Unpack with node' }).click();
    await expect(done).toContainText('Unpacked packed-demo.prg with node (FakePack): packed-demo-unpacked.prg, $0801-$37ff, starting at $0810 (set as the program start).', { timeout: 30_000 });
    await done.getByText('node output').click();
    await expect(done.locator('.unpack-log')).toContainText('return to mem: $0810');
    await expect(done.locator('.unpack-log')).toContainText('saved $0801-$37ff as packed-demo.prg.0810');
    await expectFiles(page, ['packed-demo-unpacked.prg']);
  });
});

test('a program that waits for a key in front of more packing: Unpack again runs it from the start the first one set', async ({ app, page }) => {
  // fixtures/prg/packed-menu.prg (packages/core/test/sindri.test.ts), as a cracked game's trainer menu waits in front
  // of the packed game: fakePack unpacks $07f0-$390c and starts it at $07f8, which waits for a key and then starts the
  // demo packed by fakePack. As LOAD leaves it, neither SYS to where it loads ($07f0) nor RUN starts it: JAMs there
  await waitForListing(page);
  await openSection(page, 'Files');
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/packed-menu.prg')] });
  await page.keyboard.press('Control+o');
  await expect(bar).toContainText('packed-menu.prg is packed.');
  await expect(bar).toContainText(/Sindri peels off 2 layers: an unknown mover at \$080d .*; the program starts at \$07f8/, { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(done).toContainText('Unpacked packed-menu.prg: packed-menu-unpacked.prg, $07f0-$390c, starting at $07f8 (set as the program start).', { timeout: 30_000 });
  // Sindri runs the unpacked program from that start, and the keys it presses get past the wait to the packed demo
  await expect(bar).toContainText('packed-menu-unpacked.prg is packed.', { timeout: 30_000 });
  await expect(bar).toContainText(/Sindri peels off 2 layers: an unknown mover at \$07f8 .*, then an unknown decoder at \$0340 .*; the program starts at \$0810/, { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(toast(page, 'Unpacked packed-menu-unpacked.prg: 12287 bytes at $0801-$37ff')).toBeVisible({ timeout: 30_000 });
  await expect(done).toContainText('packed-menu-unpacked_2.prg, $0801-$37ff, starting at $0810 (set as the program start).');
  await expect(bar).toHaveCount(0);
});

test('a program that looks packed but runs as it is: Unpack says it is not packed, not that Sindri failed', async ({ app, page, workDir }) => {
  // 10 SYS2061, inc $d020 / jmp $080d, then 3 KB of bytes that look compressed (a program that unpacks data of its own
  // that it never runs, or a one-block intro: Sindri finds no layer to peel off)
  const noise = Array.from({ length: 3072 }, (_, i) => ((i * 1103515245 + 12345) >>> 16) & 0xff);
  const file = join(workDir, 'noise.prg');
  writeFileSync(file, Uint8Array.from([0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xee, 0x20, 0xd0, 0x4c, 0x0d, 0x08, ...noise]));
  await waitForListing(page);
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  // the signs are strong, so the notice stays, with what Sindri found
  await expect(bar).toContainText('noise.prg is packed.');
  await expect(bar).toContainText(/Sindri finds it not packed: it ran as it is and never jumped into code it wrote \(it stopped: settled/, { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(toast(page, 'noise.prg is not packed')).toBeVisible({ timeout: 30_000 });
  await expect(done).toContainText(/^noise\.prg is not packed: Sindri ran it, and it never jumped into code it wrote \(it stopped: settled, [^)]*\)\. There is nothing to unpack\./);
  await expect(done).not.toHaveClass(/\bbad\b/);
  await done.getByText('Layer report').click();
  await expect(done.locator('.unpack-log')).toContainText('layer 0  $080d  start           program');
  await expect(done.locator('.unpack-log')).not.toContainText('depacker');
  await expect(done.locator('.unpack-log')).toContainText('not packed: it ran as it is and never jumped into code it wrote');
  await expect(page.getByText('Sindri could not unpack noise.prg')).toHaveCount(0);
  await expectFiles(page, ['noise.prg']);
});

test('a program whose name starts with a - is verified after Unpack: its source does not start with a -', async ({ app, page, workDir }) => {
  // Booze Design's Uncensored loads "- THE DEMO -": its source was -_THE_DEMO_--unpacked.asm, which the build refuses
  // as an option to the assembler, and F7 said Verification failed: invalid source file name
  await waitForListing(page);
  const prg = join(workDir, '- THE DEMO -.prg');
  writeFileSync(prg, readFileSync(join(repoDir, 'fixtures/prg/packed-demo.prg')));
  const bar = page.locator('.pack-bar');
  await stubDialogs(app, { open: [prg] });
  await page.keyboard.press('Control+o');
  await expect(bar).toContainText('- THE DEMO -.prg is packed.');
  await expect(bar).toContainText('the program starts at $0810', { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(page.locator('.unpack-bar')).toContainText('Unpacked - THE DEMO -.prg: - THE DEMO --unpacked.prg, $0801-$37ff, starting at $0810 (set as the program start).', { timeout: 30_000 });
  await waitForListing(page);
  await page.keyboard.press('F7');
  await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  await expect(toast(page, 'Verification failed')).toHaveCount(0);
  await expect(page.locator('pre.build-log')).toContainText('built-in Kick-subset assembler: THE_DEMO_--unpacked.asm');
});

test('a program Unpack saved under the BASIC ROM keeps its $01 with the start: Build & Run starts it through a stub', async ({ app, page }) => {
  // fixtures/prg/packed-rom.prg (packages/core/test/sindri.test.ts), as Cybernoid 2's game starts at $a2ab with $01 =
  // $36: with $37 the CPU would run BASIC's ROM there. VICE itself is not started: a Windows program that ends at once
  // stands in for it (the real VICE is in packages/core/test/vice.integration.test.ts)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await openSection(page, 'Files');
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/packed-rom.prg')] });
  await page.keyboard.press('Control+o');
  await expect(bar).toContainText(/Sindri peels off 2 layers: an unknown mover at \$080d .*, then an unknown decoder at \$0340 .*; the program starts at \$a000/, { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(done).toContainText('Unpacked packed-rom.prg: packed-rom-unpacked.prg, $a000-$a005, starting at $a000 with $01 = $36 (set as the program start).', { timeout: 30_000 });
  await openSection(page, 'Program start');
  await expect(page.locator('.start-vice')).toContainText('Or, from the arrow\'s menu: VICE loads it and starts it at $a000 with $01 = $36, through a stub at $02a7 (sys 679)');
  await expect(page.locator('.start-mimir')).toHaveText('Build & Run (F5): Mimir\'s C64 puts it in memory and types SYS40960 at READY; at $a000 it sets $01 = $36');
  // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
  await fromBuildMenu(page, /^VICE/);
  await expect(toast(page, /^VICE started at \$a000 with \$01 = \$36/)).toBeVisible({ timeout: 120_000 });
  await page.getByRole('tab', { name: 'Build output' }).click();
  await expect(page.locator('.build-log')).toContainText('starting at $a000 with $01 = $36 (after loading, POKEs put a stub at $02a7 that sets $01 and jumps there, and sys 679 runs it: BASIC cannot set $01 itself)');
  // a start of the user's own: Sindri's $01 was for the one Unpack set
  await page.locator('.start-row input').fill('$a003');
  await page.locator('.start-row').getByRole('button', { name: 'Set' }).click();
  // (VICE picked in the menu: Build & Run's now, first; Mimir's C64 under it)
  await expect(page.locator('.start-run')).toHaveText(['Build & Run (F5): VICE loads it and types sys 40963',
    'Or, from the arrow\'s menu: Mimir\'s C64 puts it in memory and types SYS40963 at READY']);
});

test('a program Unpack saved in I/O of its own keeps it with the start: Build & Run starts it from the monitor through a routine that sets it', async ({ app, page }) => {
  // fixtures/prg/start-io.prg (packages/core/test/sindri.test.ts), as Elite's chain leaves the game: CIA 1's interrupts
  // off, VIC bank 1, the raster interrupt on, the volume, light green colours, and the program at $1000 started with
  // interrupts off. VICE itself is not started: a Windows program stands in for it (the real VICE runs such a start in
  // packages/core/test/vice.integration.test.ts)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await openSection(page, 'Files');
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/start-io.prg')] });
  await page.keyboard.press('Control+o');
  await expect(bar).toContainText(/the program starts at \$1000/, { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(done).toContainText(/Unpacked start-io\.prg.*: start-io-unpacked\.prg, \$1000-\$1006, starting at \$1000 and the I\/O it started in \(\d+ steps: VIC bank 1, .*the raster interrupt on, CIA 1's interrupts off, the SID's volume 15, interrupts off, the colour RAM\) \(set as the program start\)\./, { timeout: 30_000 });
  await openSection(page, 'Program start');
  await expect(page.locator('.start-vice')).toContainText(/Or, from the arrow's menu: VICE loads it from the monitor and jumps to \$1000, after a routine sets the I\/O it started in \(\d+ steps: VIC bank 1, /);
  await expect(page.locator('.start-mimir')).toContainText(/^Build & Run \(F5\): Mimir's C64 puts it in memory and types SYS4096 at READY; at \$1000 it sets the I\/O it started in \(\d+ steps: VIC bank 1, .*, the colour RAM\)$/);
  // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
  await fromBuildMenu(page, /^VICE/);
  await expect(toast(page, /^VICE started at \$1000 and the I\/O it started in \(/)).toBeVisible({ timeout: 120_000 });
  await page.getByRole('tab', { name: 'Build output' }).click();
  const log = page.locator('.build-log');
  await expect(log).toContainText('(loaded and started from the VICE monitor: a routine sets the I/O it started in before the jump, and typing sys has no room for it)');
  // the monitor's commands, next to the program: load it, write the routine at $02a7, the colour RAM, go there
  const prg = /[A-Za-z]:\\[^\n]*?start-io-unpacked\.prg/.exec(await log.innerText())![0];
  const mon = readFileSync(prg.replace(/\.prg$/i, '.start.mon'), 'utf8');
  expect(mon).toContain(`bank ram\nl "${prg}" 0\n`);
  expect(mon).toMatch(/\n> 02a7 78 a9 7f 8d 0d dc /);
  expect(mon).toContain(`bank io\n> d800 ${'0d '.repeat(31)}0d\n`);
  expect(mon.endsWith('bank cpu\ng 02a7\n')).toBe(true);
  // a start of the user's own: Sindri's I/O was for the one Unpack set
  await page.locator('.start-row input').fill('$1003');
  await page.locator('.start-row').getByRole('button', { name: 'Set' }).click();
  await expect(page.locator('.start-vice')).toHaveText('Build & Run (F5): VICE loads it and types sys 4099');
  await expect(page.locator('.start-mimir')).toHaveText('Or, from the arrow\'s menu: Mimir\'s C64 puts it in memory and types SYS4099 at READY');
});

test('the export writes NOTES.html, or NOTES.txt when set, with the bookmarks and comments', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  await goTo(page, 'start');
  await page.keyboard.press('b');
  await page.locator('#bm-title').fill('Set up');
  await page.locator('#bm-text').fill('clears the screen\nand starts the <raster> IRQ');
  await page.locator('#bm-text').press('Control+Enter');
  await page.keyboard.press('/');
  await page.getByLabel('Comment line above $0810').fill('entry from the BASIC stub');
  await page.getByLabel('Comment line above $0810').press('Enter');

  const out = join(work, 'export');
  await stubDialogs(app, { open: [out] });
  await fromBuildMenu(page, /^Export/);
  await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
  const doc = readFileSync(join(out, 'NOTES.html'), 'utf8');
  const src = readFileSync(join(out, 'raster-demo.asm'), 'utf8');
  const line = src.split('\n').findIndex(l => l.trimStart().startsWith('jsr CLRSCR')) + 1;
  expect(doc).toContain('<h3>Set up</h3>');
  expect(doc).toContain('clears the screen\nand starts the &lt;raster&gt; IRQ');
  expect(doc).toContain(`raster-demo.asm, line ${line}`);
  expect(doc).toMatch(/<dt>Exported<\/dt><dd>\d{4}-\d\d-\d\d \d\d:\d\d<\/dd>/);
  expect(doc).toContain('<span class="tag">Comment line</span>');
  expect(doc).toContain('entry from the BASIC stub');
  // the bookmark is not in the source, the comment is
  expect(src).not.toContain('Set up');
  expect(src).toContain('// entry from the BASIC stub');
  expect(readFileSync(join(out, 'README.md'), 'utf8')).toContain('NOTES.html');

  await test.step('Settings → NOTES.txt writes the plain-text document instead', async () => {
    await page.keyboard.press('Control+,');
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    await dialog.getByRole('tab', { name: 'Assembler output' }).click();
    await dialog.getByLabel('Bookmarks and comments in the export').selectOption('txt');
    await dialog.getByRole('button', { name: 'Save settings' }).click();
    await expect(dialog).toBeHidden();
    const out2 = join(work, 'export-txt');
    await stubDialogs(app, { open: [out2] });
    await fromBuildMenu(page, /^Export/);
    await expect(toast(page, `Exported verified Kick Assembler project to ${out2}`)).toBeVisible({ timeout: 90_000 });
    expect(existsSync(join(out2, 'NOTES.html'))).toBe(false);
    const txt = readFileSync(join(out2, 'NOTES.txt'), 'utf8');
    expect(txt.startsWith('raster-demo: bookmarks and comments\n')).toBe(true);
    expect(txt).toContain(`$0810  Set up\n  start · Code · start · $0810-$0865 (86 bytes) · raster-demo.asm, line ${line}`);
    expect(txt).toContain('  clears the screen\n  and starts the <raster> IRQ');
    expect(txt).toMatch(new RegExp(`^  > +${line}  0810  20 44 e5 +jsr CLRSCR`, 'm'));
    expect(txt).toContain('Comment line');
    expect(readFileSync(join(out2, 'README.md'), 'utf8')).toContain('NOTES.txt');
  });
});

test('the installed app unpacks with Sindri: no unp64 comes with it', async ({ app, page }) => {
  // only an installed (packaged) app has resources\: run with MIMIR_E2E_EXE
  const installed = process.env.MIMIR_E2E_EXE;
  test.skip(!installed, 'needs the installed app (MIMIR_E2E_EXE)');
  expect(existsSync(join(dirname(installed!), 'resources', 'unp64'))).toBe(false);
  await waitForListing(page);
  await openSection(page, 'Files');

  await test.step('a fresh profile has no external unpacker', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Packers & editor' }).click();
    await expect(page.locator('#set-unpackerPath')).toHaveValue('');
    await expect(page.locator('#set-unpackerArgs')).toHaveValue('{in}');
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  await test.step('it unpacks the packed demo', async () => {
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/packed-demo.prg')] });
    await page.keyboard.press('Control+o');
    const bar = page.locator('.pack-bar');
    await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
    await expect(toast(page, 'Unpacked packed-demo.prg: 12287 bytes at $0801-$37ff')).toBeVisible({ timeout: 30_000 });
    const done = page.locator('.unpack-bar');
    await expect(done).toContainText('starting at $0810 (set as the program start).');
    await expect(done.locator('.unpack-log')).toContainText('saved layer 2: $0801-$37ff (12.0 KB), start with SYS 2064 = $0810');
    await expectFiles(page, ['packed-demo-unpacked.prg']);
  });
});

test('edit build.bat in the source view: the export writes it, Restore generated takes it back', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'raster-demo.asm' }).click();
  const file = page.getByLabel('File', { exact: true });
  const note = page.locator('.source .tb-note');
  const editor = page.locator('.mon-host .view-lines');
  await expect(editor).toBeVisible();
  await expect(note).toContainText('read-only');

  await test.step('build.bat can be edited, and the edit is kept in the project', async () => {
    await file.selectOption('build.bat');
    await expect(note).toContainText('Editable');
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('rem my own step');
    await expect(note).toContainText('Edited by you');
    await expect(page.getByRole('button', { name: 'Restore generated' })).toBeVisible();
  });

  await test.step('the export writes it; build.sh stays generated', async () => {
    const out = join(work, 'export');
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Export…', exact: true }).click();
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    expect(readFileSync(join(out, 'build.bat'), 'utf8')).toMatch(/\r?\nrem my own step$/);
    expect(readFileSync(join(out, 'build.sh'), 'utf8')).toContain('# Build script generated by Mimir Studio');
    expect(readFileSync(join(out, 'raster-demo.mimir.json'), 'utf8')).toContain('rem my own step');
  });

  await test.step('the source stays read-only; Restore generated brings the generated script back', async () => {
    await file.selectOption('raster-demo.asm');
    await expect(note).toContainText('read-only');
    await file.selectOption('build.bat');
    await page.getByRole('button', { name: 'Restore generated' }).click();
    await expect(toast(page, 'build.bat is generated again from the toolchain settings')).toBeVisible();
    await expect(editor).not.toContainText('rem my own step');
    await expect(note).toContainText('Editable');
  });
});

test('build templates: Pack with Exomizer, a template of my own from the original build.bat, the export writes them', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'raster-demo.asm' }).click();
  const file = page.getByLabel('File', { exact: true });
  const template = page.getByLabel('Build template');
  const note = page.locator('.source .tb-note');
  const editor = page.locator('.mon-host .view-lines');
  await expect(editor).toBeVisible();
  await file.selectOption('build.bat');

  await test.step('Pack with Exomizer: build.bat packs out\\raster-demo.prg and starts the packed file', async () => {
    await template.selectOption({ label: 'Pack with Exomizer' });
    await expect(toast(page, 'build.bat and build.sh are made from the template "Pack with Exomizer"')).toBeVisible();
    await expect(note).toContainText('Made from the template “Pack with Exomizer”');
    await expect(editor).toContainText('"%EXOMIZER%" sfx sys -o out\\raster-demo-exo.prg out\\raster-demo.prg || exit /b 1');
    await expect(editor).toContainText('-autostart out\\raster-demo-exo.prg');
    await file.selectOption('build.sh');
    await expect(editor).toContainText('"$EXOMIZER" sfx sys -o out/raster-demo-exo.prg out/raster-demo.prg');
    await file.selectOption('build.bat');
  });

  const dialog = page.getByRole('dialog', { name: 'Build templates' });
  const tplEditor = dialog.locator('.tpl-editor .view-lines');
  await test.step('a new template starts as the original build.bat and build.sh, with placeholders', async () => {
    await page.getByRole('button', { name: 'Templates…' }).click();
    await expect(dialog.getByRole('tab', { name: /Pack with Exomizer/ })).toHaveAttribute('aria-selected', 'true');
    await expect(dialog.getByRole('button', { name: 'In use in this project' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'New template' }).click();
    await expect(dialog.getByRole('tab', { name: 'My build' })).toHaveAttribute('aria-selected', 'true');
    await expect(tplEditor).toContainText('"%JAVA%" -jar "%KICKASS%" {source}.asm -odir {out} {kickArgs} || exit /b 1');
    await expect(tplEditor).toContainText('-moncommands {out}\\{labels}.vs {start}');
    await expect(tplEditor).not.toContainText('EXOMIZER');
  });

  await test.step('it is edited and renamed, and shows what it makes for this project', async () => {
    await tplEditor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('copy {out}\\{name}.prg D:\\c64\\');
    await page.keyboard.press('Enter');
    await dialog.getByLabel('Name').fill('Copy to D');
    await dialog.getByLabel('Name').press('Enter');
    await expect(dialog.getByRole('tab', { name: 'Copy to D' })).toHaveAttribute('aria-selected', 'true');
    await dialog.getByRole('button', { name: 'Filled in for raster-demo' }).click();
    await expect(tplEditor).toContainText('copy out\\raster-demo.prg D:\\c64\\');
    await expect(tplEditor).toContainText('"%JAVA%" -jar "%KICKASS%" raster-demo.asm -odir out');
    await dialog.getByRole('button', { name: 'Use in this project' }).click();
    await expect(toast(page, 'build.bat and build.sh are made from the template "Copy to D"')).toBeVisible();
    await expect(dialog.getByRole('tab', { name: /Copy to D/ })).toContainText('in use');
    await dialog.locator('.modal-foot').getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    await expect(template).toHaveValue('user:Copy to D');
    await expect(editor).toContainText('copy out\\raster-demo.prg D:\\c64\\');
  });

  await test.step('a change to the template in use: the project follows it when the editor closes', async () => {
    await page.getByRole('button', { name: 'Templates…' }).click();
    await expect(dialog.getByRole('tab', { name: /Copy to D/ })).toHaveAttribute('aria-selected', 'true');
    await tplEditor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('rem {name} copied');
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('button', { name: 'Update this project’s copy' })).toBeEnabled();
    // the × in the dialog's head closes it as Close does
    await dialog.getByRole('button', { name: 'Close' }).first().click();
    await expect(toast(page, 'build.bat and build.sh follow your changes to the template "Copy to D"')).toBeVisible();
    await expect(editor).toContainText('rem raster-demo copied');
  });

  await test.step('the export writes the template\'s scripts, and the project file keeps it', async () => {
    const out = join(work, 'export-template');
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Export…', exact: true }).click();
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    expect(readFileSync(join(out, 'build.bat'), 'utf8')).toMatch(/copy out\\raster-demo\.prg D:\\c64\\\r?\nrem raster-demo copied/);
    expect(readFileSync(join(out, 'README.md'), 'utf8')).toContain('made from the build template "Copy to D"');
    expect(JSON.parse(readFileSync(join(out, 'raster-demo.mimir.json'), 'utf8')).buildTemplate).toMatchObject({ name: 'Copy to D', assembler: 'kick' });
  });

  await test.step('Generated again: the scripts follow the settings', async () => {
    await template.selectOption({ label: 'Generated (the settings)' });
    await expect(toast(page, 'build.bat and build.sh are generated from the toolchain settings again')).toBeVisible();
    await expect(editor).not.toContainText('copied');
    await expect(note).toContainText('Editable');
    // the template stays in the library for every project
    await expect(template.locator('option', { hasText: 'Copy to D' })).toHaveCount(1);
  });
});

test('pack with Brokkr: checked in an emulated C64, effort max on threads, and crunched data', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  const view = page.locator('.pack-view');
  const cmd = view.getByLabel('Brokkr command');
  const card = view.getByRole('status', { name: 'Packed file' });
  const packedSize = async () => Number(/packed to (\d+)/.exec(await card.innerText())?.[1]);

  await test.step('Brokkr packs by default: the view shows its command, Pack builds, packs and checks it', async () => {
    await page.locator('nav.activity').getByRole('button', { name: 'Pack' }).click();
    // the view's sections are closed when the app starts
    for (const name of ['What to pack', 'Packed file', 'Self-extracting', 'Command']) await openSection(page, name);
    await expect(view.getByRole('tab', { name: 'Brokkr' })).toHaveAttribute('aria-selected', 'true');
    await expect(cmd).toHaveText('brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText('raster-demo-brokkr.prg', { timeout: 90_000 });
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64: $0801–$37ff has the same 12287 bytes, and it starts at $0810");
    await expect(card).toContainText('Decruncher');
    await expect(toast(page, /^Packed \d+ bytes into raster-demo-brokkr\.prg \(\d+ bytes\), decrunch verified/)).toBeVisible();
    await page.getByRole('tab', { name: 'Build output' }).click();
    await expect(page.locator('.build-log')).toContainText('> brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(page.locator('.build-log')).toContainText('checked in an emulated C64');
  });

  await test.step('only the settings that take effect are shown: no $01 with RUN, the border flash on or off', async () => {
    const flash = view.getByLabel('Flash the border while decrunching');
    await expect(view.getByLabel('More options')).toHaveCount(0);
    await expect(view.getByLabel('Load address')).toHaveCount(0);
    await view.getByLabel('Start', { exact: true }).selectOption('basic');
    await expect(view.getByLabel('$01 after')).toHaveCount(0);
    await flash.uncheck();
    await expect(cmd).toHaveText('brokkr sfx --start basic --no-effect -o raster-demo-brokkr.prg raster-demo.prg');
    await flash.check();
    await view.getByLabel('Start', { exact: true }).selectOption('sys');
    await expect(view.getByLabel('$01 after')).toBeVisible();
    await expect(cmd).toHaveText('brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(card).not.toContainText('Out of date');
  });

  await test.step('effort max searches on threads and gives no larger file', async () => {
    const normal = await packedSize();
    await view.getByLabel('Effort').selectOption('max');
    await expect(cmd).toHaveText('brokkr sfx --start sys --effort max -o raster-demo-brokkr.prg raster-demo.prg');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    // while it packs: the steps and the time in a card, the button says so, and the Pack view's button spins
    const progress = view.getByRole('status', { name: 'Packing' });
    await expect(progress).toBeVisible();
    await expect(progress).toContainText('Build and verify the program');
    await expect(progress).toContainText('Crunch and check with Brokkr');
    await expect(progress).toContainText("Exomizer's format, effort Max, on threads; then the file runs in Brokkr's emulated C64");
    await expect(view.getByRole('button', { name: 'Packing…' })).toBeDisabled();
    await expect(page.locator('nav.activity').getByRole('button', { name: 'Pack' })).toHaveAttribute('aria-busy', 'true');
    await expect(card).not.toContainText('Out of date', { timeout: 120_000 });
    await expect(progress).toHaveCount(0);
    await expect(page.locator('nav.activity').getByRole('button', { name: 'Pack' })).not.toHaveAttribute('aria-busy');
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64");
    expect(await packedSize()).toBeLessThanOrEqual(normal);
  });

  await test.step('crunched data with its decruncher, a PRG and source, which decrunches it in an emulated C64', async () => {
    await view.getByLabel('Effort').selectOption('normal');
    await view.getByRole('tab', { name: 'Crunched data' }).click();
    await openSection(page, 'Crunched data');
    const decruncher = ['brokkr decruncher -o raster-demo-brokkr-decrunch.asm', 'brokkr decruncher -o raster-demo-brokkr-decrunch.prg'];
    await expect(cmd).toHaveText(['brokkr mem -o raster-demo-brokkr.prg raster-demo.prg', ...decruncher].join('\n'));
    // no start and nothing after decrunching: your own code decrunches it
    await expect(view.getByLabel('Start', { exact: true })).toHaveCount(0);
    await expect(view.getByLabel('Flash the border while decrunching')).toHaveCount(0);
    await expect(view.getByLabel(/Write the decruncher too/)).toBeChecked();
    // where the decruncher written goes: its own defaults, or as set
    const section = await openSection(page, "Decruncher's memory");
    const line = (id: string) => section.locator(`#${id} ~ small`);
    await expect(line('pack-dec-at')).toHaveText(/^Takes \d+ bytes: \$c000–\$c[0-9a-f]{3} in the PRG; the source goes where you #import it\.$/);
    await expect(line('pack-tables-at')).toHaveText('Takes 156 bytes: $0334–$03cf.');
    await expect(line('pack-zp')).toHaveText('Takes 9 bytes: $f7–$ff.');
    await expect(view.getByLabel('Keep free', { exact: true })).toHaveCount(0);
    await view.getByLabel('No literal sequences (-T 5)').check();
    await expect(cmd).toHaveText(['brokkr mem -T 5 -o raster-demo-brokkr.prg raster-demo.prg', ...decruncher.map(c => c.replace(' -o', ' --no-literal-sequences -o'))].join('\n'));
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText("Decrunched by raster-demo-brokkr-decrunch.prg in Brokkr's emulated C64: $0801–$37ff has the same 12287 bytes", { timeout: 90_000 });
    const written = card.getByRole('list', { name: 'Files written' });
    await expect(written.getByRole('listitem')).toHaveCount(3);
    await expect(written).toContainText(/raster-demo-brokkr-decrunch\.prg.*the decruncher at \$c000–\$c[0-9a-f]{3}: set stream \(\$c[0-9a-f]{3}\) to the address after a file's last byte, then jsr \$c000/);
    await expect(written).toContainText('the decruncher as Kick Assembler source, to #import (it goes where it is imported)');
    // without it, Brokkr decrunches the stream again
    await view.getByLabel(/Write the decruncher too/).uncheck();
    await expect(cmd).toHaveText('brokkr mem -T 5 -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(page.getByRole('region', { name: "Decruncher's memory", exact: true })).toHaveCount(0);
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText(/Brokkr decrunched the stream again: the same 12287 bytes\. In place it loads at \$0[0-9a-f]{3} or lower\./, { timeout: 90_000 });
    await view.getByLabel(/Write the decruncher too/).check();
  });

  await test.step('a file for each block, with one decruncher for all, and each file saved on its own', async () => {
    const ranges = view.getByRole('list', { name: 'Ranges to pack' });
    await view.getByRole('tab', { name: 'Chosen blocks' }).click();
    await goTo(page, '$0900-$0fff');
    await view.getByRole('button', { name: /^Selection \$0900–\$0fff$/ }).click();
    await goTo(page, '$2000-$27ff');
    await view.getByRole('button', { name: /^Selection \$2000–\$27ff$/ }).click();
    await expect(ranges).toHaveText('$0900–$0fff$2000–$27ff');
    const split = view.getByLabel(/A file for each block/);
    await expect(view.getByText('— 2 files, one decruncher for all, instead of one')).toBeVisible();
    await split.check();
    await expect(cmd).toHaveText([
      'brokkr mem -T 5 -o raster-demo-brokkr-0900.prg raster-demo.prg,$0900,255,1792', 'brokkr mem -T 5 -o raster-demo-brokkr-2000.prg raster-demo.prg,$2000,6143,2048',
      'brokkr decruncher --no-literal-sequences -o raster-demo-brokkr-decrunch.asm', 'brokkr decruncher --no-literal-sequences -o raster-demo-brokkr-decrunch.prg',
    ].join('\n'));
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText('each of the 2 files gives the same bytes', { timeout: 90_000 });
    await expect(card.locator('.pack-result-head')).toHaveText('2 crunched files');
    await expect(toast(page, /^Packed 3840 bytes into 2 files \(\d+ bytes\) with the decruncher, decrunch verified$/)).toBeVisible();
    const written = card.getByRole('list', { name: 'Files written' });
    await expect(written.getByRole('listitem')).toHaveCount(4);
    await expect(written).toContainText(/raster-demo-brokkr-2000\.prg.*\$2000–\$27ff, loaded at \$[0-9a-f]{4}–\$[0-9a-f]{4}: stream \$[0-9a-f]{4}/);
    await expect(card.getByRole('button', { name: 'Save as…', exact: true })).toHaveCount(0);
    const out = join(work, 'level2.prg');
    await stubDialogs(app, { save: out });
    await card.getByRole('button', { name: 'Save raster-demo-brokkr-2000.prg as…' }).click();
    await expect(toast(page, `Saved ${out}`)).toBeVisible();
    expect((await dialogOptions(app)).pop()).toMatchObject({ title: 'Save raster-demo-brokkr-2000.prg', defaultPath: expect.stringMatching(/raster-demo-brokkr-2000\.prg$/) });
    expect(readFileSync(out).length).toBeGreaterThan(2);
    await split.uncheck();
    await view.getByRole('tab', { name: 'Whole build' }).click();
  });

  await test.step("Brokkr's own format: a self-extracting file with its probabilities, checked the same way", async () => {
    await view.getByLabel('Format').selectOption('brokkr');
    // decrunched backward by Brokkr's own decruncher: no forward, no literal sequences to leave out
    await expect(view.getByLabel(/Crunch forward/)).toHaveCount(0);
    await expect(view.getByLabel(/No literal sequences/)).toHaveCount(0);
    await expect(cmd).toHaveText(['brokkr mem --format brokkr -o raster-demo-brokkr.prg raster-demo.prg',
      'brokkr decruncher --format brokkr -o raster-demo-brokkr-decrunch.asm', 'brokkr decruncher --format brokkr -o raster-demo-brokkr-decrunch.prg'].join('\n'));
    await view.getByRole('tab', { name: 'Self-extracting' }).click();
    // the -T 5 ticked for crunched data takes no effect in a self-extracting file
    await expect(cmd).toHaveText('brokkr sfx --format brokkr --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(view).toContainText('decrunching takes about 9 times as long');
    await expect(view.getByLabel('Flash the border while decrunching')).toBeChecked();
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).not.toContainText('Out of date', { timeout: 120_000 });
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64: $0801–$37ff has the same 12287 bytes, and it starts at $0810");
    await expect(card).toContainText('Probabilities');
  });

  await test.step("Brokkr's fast format: whole bytes, the decruncher in the stack page, checked the same way", async () => {
    await view.getByLabel('Format').selectOption('fast');
    await expect(cmd).toHaveText('brokkr sfx --format fast --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(view).toContainText('decrunched about twice as fast, without a border flash');
    await expect(view.getByLabel('Flash the border while decrunching')).toHaveCount(0);
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).not.toContainText('Out of date', { timeout: 120_000 });
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64: $0801–$37ff has the same 12287 bytes, and it starts at $0810");
    await expect(card).toContainText('$0100–$01d2');
  });

  await test.step('format auto: a file in each format, the smallest of those that decrunch within the time set', async () => {
    await view.getByLabel('Format').selectOption('auto');
    await expect(view).toContainText('Packs in all three formats and keeps the smallest file');
    await expect(cmd).toHaveText('brokkr sfx --format auto --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    const time = view.getByLabel('At most, seconds to decrunch');
    await time.fill('0');
    await expect(view).toContainText('A time in seconds, above 0 and at most 3600.');
    await time.fill('2');
    await time.press('Enter');
    await expect(cmd).toHaveText('brokkr sfx --format auto --max-seconds 2 --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    const tried = card.getByRole('list', { name: 'What auto tried' });
    await expect(tried.getByRole('listitem')).toHaveCount(3, { timeout: 120_000 });
    await expect(tried).toContainText(/Exomizer's format: \d+ bytes, \d+\.\d s to decrunch/);
    await expect(tried.locator('li.on')).toHaveText(/\(taken\)$/);
    // crunched data takes one format: Exomizer's, as auto is not one
    await view.getByRole('tab', { name: 'Crunched data' }).click();
    await expect(view.getByLabel('Format')).toHaveValue('exomizer');
    await expect(view.locator('#pack-format option[value="auto"]')).toHaveCount(0);
    await view.getByRole('tab', { name: 'Self-extracting' }).click();
    await view.getByLabel('Format').selectOption('fast');
  });

  await test.step('no folder for the packed file in the Pack view: Save as… on the result puts it elsewhere', async () => {
    await expect(view.getByLabel('Folder', { exact: true })).toHaveCount(0);
    await expect(view.getByRole('button', { name: 'Choose…' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Save as…' })).toBeVisible();
  });

  await test.step("the decruncher's memory: places that suit it or one's own, the bytes each takes and where it ends", async () => {
    await view.getByLabel('Format').selectOption('exomizer');
    const section = await openSection(page, "Decruncher's memory");
    const line = (id: string) => section.locator(`#${id} ~ small`);
    const dec = view.getByLabel('Decruncher at', { exact: true });
    await expect(line('pack-dec-at')).toHaveText('Takes 201 to 229 bytes, where Brokkr finds room.');
    await dec.selectOption({ label: '$0334: tape buffer' });
    await expect(line('pack-dec-at')).toHaveText('It takes up to 229 bytes, and the tape buffer has 204.');
    await dec.selectOption({ label: '$c000: free RAM' });
    await expect(line('pack-dec-at')).toHaveText('Takes 201 to 229 bytes: $c000–$c0e4 at most.');
    const tables = view.getByLabel('Tables at', { exact: true });
    await tables.selectOption({ label: 'An address of your own…' });
    await expect(line('pack-tables-at')).toHaveText('Type the address below.');
    await view.getByLabel('Tables address', { exact: true }).fill('$c080');
    await view.getByLabel('Tables address', { exact: true }).press('Enter');
    await expect(line('pack-tables-at')).toHaveText('It overlaps the decruncher ($c000–$c0e4).');
    await view.getByLabel('Tables address', { exact: true }).fill('$c400');
    await view.getByLabel('Tables address', { exact: true }).press('Enter');
    await expect(line('pack-tables-at')).toHaveText('Takes 156 bytes: $c400–$c49b.');
    await view.getByLabel('Zero page at', { exact: true }).selectOption({ label: '$22: BASIC temp pointers' });
    await expect(line('pack-zp')).toHaveText('Takes 9 bytes: $22–$2a.');
    const keep = view.getByLabel('Keep free', { exact: true });
    await keep.fill('$d000-$c000');
    await expect(view).toContainText('the last address comes before the first');
    await keep.fill('$0334-$03ff');
    await keep.press('Enter');
    await expect(section).toContainText('Keeps 204 bytes free');
    await expect(cmd).toHaveText('brokkr sfx --start sys --zp $22 --at $c000 --table $c400 --keep $0334-$03ff -o raster-demo-brokkr.prg raster-demo.prg');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).not.toContainText('Out of date', { timeout: 120_000 });
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64");
    await expect(card).toContainText('$c000–$c0c8');
    await expect(card).toContainText('$c400–$c49b');
  });
});

test('pack with Exomizer: the whole build or chosen blocks, checked with desfx, saved with a dialog', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  const view = page.locator('.pack-view');
  const cmd = view.getByLabel('Exomizer command');
  const card = view.getByRole('status', { name: 'Packed file' });

  await test.step('Settings points at an Exomizer (the installed app at its own)', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Packers & editor' }).click();
    const installed = process.env.MIMIR_E2E_EXE;
    if (installed) await expect(page.locator('#set-exomizerPath')).toHaveValue(join(dirname(installed), 'resources', 'exomizer', 'exomizer.exe'));
    else await expect(page.locator('#set-exomizerPath')).toHaveValue(/exomizer(\.exe)?$/i);
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  await test.step('the whole build: the Pack view shows the command, Pack builds, packs and checks it', async () => {
    await page.locator('nav.activity').getByRole('button', { name: 'Pack' }).click();
    for (const name of ['What to pack', 'Packed file', 'Self-extracting', 'Command']) await openSection(page, name);
    await view.getByRole('tab', { name: 'Exomizer' }).click();
    await expect(cmd).toHaveText(/^exomizer(\.exe)? sfx sys -o raster-demo-exo\.prg raster-demo\.prg$/);
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText('raster-demo-exo.prg', { timeout: 90_000 });
    await expect(card).toContainText(/Decrunched by desfx: \$0801–\$[0-9a-f]{4} has the same \d+ bytes, and it starts at \$0810/);
    await expect(card).toContainText('Decrunched data');
    await expect(toast(page, /^Packed \d+ bytes into raster-demo-exo\.prg \(\d+ bytes\), decrunch verified/)).toBeVisible();
    await page.getByRole('tab', { name: 'Build output' }).click();
    await expect(page.locator('.build-log')).toContainText(/> "?[^\n]*exomizer(\.exe)?"? sfx sys -o raster-demo-exo\.prg raster-demo\.prg/i);
  });

  await test.step('Save as… writes the packed PRG', async () => {
    const saved = join(work, 'release.prg');
    await stubDialogs(app, { save: saved });
    await card.getByRole('button', { name: 'Save as…' }).click();
    await expect(toast(page, `Saved ${saved}`)).toBeVisible();
    const b = readFileSync(saved);
    expect([b[0], b[1]]).toEqual([0x01, 0x08]);
    expect((await dialogOptions(app)).pop()).toMatchObject({ title: 'Save the packed file', defaultPath: expect.stringMatching(/raster-demo-exo\.prg$/) });
  });

  await test.step('chosen blocks: from the listing, a selection and ticks, jumping to the code, packed again', async () => {
    const ranges = view.getByRole('list', { name: 'Ranges to pack' });
    await view.getByRole('tab', { name: 'Chosen blocks' }).click();
    await expect(view).toContainText('Nothing chosen yet');
    await expect(view.getByRole('button', { name: 'Pack', exact: true })).toBeDisabled();
    await expect(card).toContainText('Out of date');
    // the code block at $0810 from the listing's menu
    await headerRow(page, '0810').click({ button: 'right' });
    await fromSubmenu(page, 'Program', 'Pack block with Exomizer');
    await expect(toast(page, /is packed with the chosen blocks/)).toBeVisible();
    await expect(ranges).toHaveText('$0810–$0865');
    // without the BASIC line there is no SYS to start from
    await expect(view.getByText(/The chosen blocks leave out the BASIC line/)).toBeVisible();
    // the rest of the program as a selection in the listing
    await goTo(page, '$0810-$37ff');
    await view.getByRole('button', { name: /^Selection \$0810–\$37ff$/ }).click();
    await expect(ranges).toHaveText('$0810–$37ff');
    // a block unticked and ticked again
    await view.getByRole('checkbox', { name: 'Pack $0810-$0865' }).uncheck();
    await expect(ranges).toHaveText('$0866–$37ff');
    await view.getByRole('checkbox', { name: 'Pack $0810-$0865' }).check();
    await expect(ranges).toHaveText('$0810–$37ff');
    await view.getByLabel('Start', { exact: true }).selectOption('jmp');
    await expect(view.getByLabel('Jump to')).toHaveValue('$0810');
    await view.getByLabel('Decrunch effect').selectOption('none');
    await expect(cmd).toHaveText(/ sfx \$0810 -n -o raster-demo-exo\.prg raster-demo\.prg,\$0810,15,12272$/);
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText('Decrunched by desfx: $0810–$37ff has the same 12272 bytes, and it starts at $0810', { timeout: 90_000 });
    await expect(card).not.toContainText('Out of date');
  });

  await test.step('the pack settings are undoable and kept in the project', async () => {
    await listing(page).click();
    await page.keyboard.press('Control+z');
    await expect(cmd).toHaveText(/ sfx \$0810 -o /);
    // without a project, a copy of the project file (Save makes a project of the work)
    const out = join(work, 'packed.mimir.json');
    await stubDialogs(app, { save: out });
    await fromFileMenu(page, 'Save a copy of the project file…');
    await expect(toast(page, `A copy of the project saved to ${out}`)).toBeVisible();
    expect(JSON.parse(readFileSync(out, 'utf8')).pack).toMatchObject({ mode: 'sfx', start: 'jmp', jmp: 0x0810, effect: 'default' });
  });
});

test('a music block plays in VICE: from its right-click menu, the inspector, the command palette and the Blocks view', async ({ page }) => {
  // VICE itself is not started: a Windows program that ends at once stands in for it (the player's PRG playing in the
  // real VICE is tested in packages/core/test/sidplayer.test.ts)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);
  await playMusicIn(page, 'vice');
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await listing(page).click();
  // (no label at $1800: the source calls it as music.init, through LoadSid; the export's file is music_1800.sid)
  const played = /^VICE plays music_1800 \(\$1800-\$19cc\): init \$1800 with song \$00, then play \$1803 each frame\. Keys 1-9 and 0 start songs \$00-\$09/;
  const newest = () => {
    const dirs = readdirSync(tmpdir()).filter(d => d.startsWith('mimir-play-')).map(d => join(tmpdir(), d)).filter(d => existsSync(join(d, 'music_1800.prg')));
    return dirs.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  };
  const seen: string[] = [];

  await test.step('the music block\'s right-click menu plays it', async () => {
    await goTo(page, '1800');
    await expect(statusBar(page)).toContainText('$1800 · Music (SID)');
    await expect(headerRow(page, '1800')).toBeVisible();
    await headerRow(page, '1800').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Play music in VICE ($1800)' }).click();
    await expect(toast(page, played)).toBeVisible();
    // the PRG VICE was given: RUN starts it at $0801, and the block's bytes (JMP init) are in it from $0c00
    const dir = newest();
    seen.push(dir);
    const prg = readFileSync(join(dir, 'music_1800.prg'));
    expect(prg[0] | (prg[1] << 8)).toBe(0x0801);
    const at = 2 + 0x0c00 - 0x0801, table = prg.subarray(at, at + 6);
    expect([table[0], table[2], table[3], table[5]]).toEqual([0x4c, 0x18, 0x4c, 0x18]);
    expect(prg.length).toBe(at + 0x19cd - 0x1800);
  });

  await test.step('so does the inspector\'s Play in VICE, and the command palette', async () => {
    // the cursor is still on the block
    await expect(statusBar(page)).toContainText('$1800 · Music (SID)');
    await page.locator('aside.insp-col').getByRole('button', { name: 'Play in VICE' }).click();
    await expect(toast(page, played)).toHaveCount(2);
    seen.push(newest());
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command' });
    await q.fill('Play music ($1800-$19cc) in VICE');
    await q.press('Enter');
    await expect(toast(page, played)).toHaveCount(3);
    seen.push(newest());
  });

  await test.step('and the play button beside the block in the Blocks view, wherever the cursor is', async () => {
    await listing(page).click();
    await goTo(page, '0801');
    await expect(statusBar(page)).not.toContainText('Music (SID)');
    await page.locator('nav.activity').getByRole('button', { name: 'Blocks' }).click();
    const folder = page.getByRole('list', { name: 'Block types' }).locator('.blk-folder-head').filter({ hasText: 'Music (SID)' });
    if (await folder.getAttribute('aria-expanded') !== 'true') await folder.click();
    const play = page.getByRole('group', { name: 'Music (SID) blocks' }).getByRole('button', { name: 'Play music_1800 in VICE' });
    await expect(play).toHaveAttribute('title', /^Play music_1800 in VICE: init with song \$00, then play each frame\. Settings → Toolchain picks Mimir, VICE or DeepSID$/);
    // the toasts before it go first, so the one it brings is its own
    await expect(toast(page, played)).toHaveCount(0, { timeout: 15_000 });
    const before = newest();
    await play.click();
    await expect(toast(page, played)).toBeVisible();
    await expect.poll(newest).not.toBe(before);
    seen.push(newest());
    // the cursor stays where it was
    await expect(statusBar(page)).not.toContainText('Music (SID)');
  });
  for (const d of new Set(seen)) rmSync(d, { recursive: true, force: true });
});

test('a music block plays in Mimir\'s own SID player, as the app comes: its window has the tune\'s time, its voices and the raster time of play, and is minimised to a strip', async ({ app, page }) => {
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);

  await test.step('Settings → Toolchain → VICE & music has Mimir for music blocks, as the app comes', async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'VICE & music' }).click();
    await expect(page.locator('#set-musicPlayer')).toHaveValue('mimir');
    await page.getByRole('button', { name: 'Save settings' }).click();
  });

  const win = page.getByRole('dialog', { name: 'SID player' });
  const time = win.getByRole('timer', { name: 'The tune\'s time' });
  const seconds = async () => { const [m, s] = ((await time.textContent()) ?? '0:00').split(':').map(Number); return m * 60 + s; };

  await test.step('the right-click menu plays the block in the player\'s window: no VICE, no toast, the tune\'s time runs', async () => {
    await listing(page).click();
    await goTo(page, '1800');
    await expect(statusBar(page)).toContainText('$1800 · Music (SID)');
    await expect(headerRow(page, '1800')).toBeVisible();
    await expect(win).toHaveCount(0);
    await headerRow(page, '1800').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Play music in Mimir ($1800)' }).click();
    await expect(win).toBeVisible();
    await expect(win.locator('.sidp-name')).toHaveText('music_1800');
    await expect(win.locator('.sidp-from').first()).toHaveText(/^\$1800-\$19cc of \S+ · init \$1800, play \$1803, \$01 = \$37$/);
    await expect(win.getByRole('status')).toHaveText('Playing', { timeout: 20_000 });
    await expect(win.locator('.sidp-song')).toHaveText('Song $00');
    await expect.poll(seconds, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
    // what plays: a voice has a note, play's raster time is measured, and sound goes to the output
    await expect.poll(async () => (await win.locator('.sidp-note').allTextContents()).some(t => /^[A-G][-#]\d$/.test(t))).toBe(true);
    await expect(win.locator('.sidp-facts')).toContainText(/Play: [\d.]+ raster lines \(\d+ cycles\), most [\d.]+ \(\d+\)/);
    await expect(win.locator('.sidp-facts')).toContainText(/Filter: .* volume \$[0-9a-f]/);
    await expect.poll(async () => Number(await win.getByRole('meter', { name: 'Sound level' }).getAttribute('aria-valuenow')), { timeout: 15_000 }).toBeGreaterThan(0);
    await expect(win.locator('.sidp-problem')).toHaveCount(0);
    // (it is not VICE's: nothing was started, nothing said in a toast)
    await expect(toast(page, /plays music_1800/)).toHaveCount(0);
  });

  await test.step('Pause holds the tune still and Play lets it go on; a voice is muted and heard again', async () => {
    await win.getByRole('button', { name: 'Pause' }).click();
    await expect(win.getByRole('status')).toHaveText('Paused');
    const at = await seconds();
    await page.waitForTimeout(1600);
    expect(await seconds()).toBe(at);
    await expect(win.getByRole('meter', { name: 'Sound level' })).toHaveAttribute('aria-valuenow', '0');
    await win.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(win.getByRole('status')).toHaveText('Playing');
    await expect.poll(seconds, { timeout: 15_000 }).toBeGreaterThan(at);
    const mute = win.getByRole('button', { name: /^Voice 1 / });
    await expect(mute).toHaveAttribute('aria-pressed', 'false');
    await mute.click();
    await expect(mute).toHaveAttribute('aria-pressed', 'true');
    await expect(mute).toHaveText('Muted');
    await mute.click();
    await expect(mute).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('the next song starts from its init, and From the start starts the song again', async () => {
    await expect(win.getByRole('button', { name: 'The song before' })).toBeDisabled();
    await win.getByRole('button', { name: 'The next song' }).click();
    await expect(win.locator('.sidp-song')).toHaveText('Song $01');
    await expect(win.getByRole('status')).toHaveText('Playing', { timeout: 20_000 });
    expect(await seconds()).toBeLessThan(2);
    await win.getByRole('button', { name: 'The song before' }).click();
    await expect(win.locator('.sidp-song')).toHaveText('Song $00');
    await expect.poll(seconds, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
    await win.getByRole('button', { name: 'From the start' }).click();
    await expect.poll(seconds).toBeLessThan(2);
  });

  await test.step('the SID model and the volume are the player\'s own, kept by the app', async () => {
    await win.getByLabel('The SID model').selectOption('6581');
    // (the arrow keys in the slider are the slider's, not the songs')
    await win.getByLabel('The player\'s volume').focus();
    await page.keyboard.press('ArrowLeft');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.sidPlayer') ?? '{}') as { volume: number; model: number })).toMatchObject({ volume: 69, model: 6581 });
    await expect(win.locator('.sidp-song')).toHaveText('Song $00');
    await expect(win.getByRole('status')).toHaveText('Playing');
  });

  await test.step('minimised, the window is a strip with the tune\'s name, its time and Pause: the tune plays on, and the app keeps it so', async () => {
    const whole = await win.boundingBox();
    await win.getByRole('button', { name: 'Minimise the SID player' }).click();
    await expect(win.getByRole('group', { name: 'The SID\'s voices' })).toHaveCount(0);
    await expect(win.locator('.sg-title')).toHaveText('music_1800');
    const strip = await win.boundingBox();
    expect(strip!.height).toBeLessThan(40);
    expect(strip!.height).toBeLessThan(whole!.height / 4);
    const t0 = await seconds();
    await expect.poll(seconds, { timeout: 15_000 }).toBeGreaterThanOrEqual(t0 + 2);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.sidPlayer') ?? '{}') as { small: boolean })).toMatchObject({ small: true });
    await win.getByRole('button', { name: 'Pause the tune' }).click();
    await expect(win.getByRole('status')).toHaveText('Paused');
    const held = await seconds();
    await page.waitForTimeout(1300);
    expect(await seconds()).toBe(held);
    await win.getByRole('button', { name: 'Play the tune' }).click();
    await expect.poll(seconds, { timeout: 15_000 }).toBeGreaterThan(held);
    // (another tune or song started comes in the strip too; the whole window is a click away)
    await win.getByRole('button', { name: 'Show the whole SID player' }).click();
    await expect(win.getByRole('group', { name: 'The SID\'s voices' })).toBeVisible();
    await expect(win.getByRole('status')).toHaveText('Playing');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.sidPlayer') ?? '{}') as { small: boolean })).toMatchObject({ small: false });
  });

  await test.step('the whole window and the strip have a place each: moved, each comes back where it was left', async () => {
    const place = async () => { const b = (await win.boundingBox())!; return { x: Math.round(b.x), y: Math.round(b.y) }; };
    /** the window dragged by its head's title */
    const drag = async (dx: number, dy: number) => {
      const t = (await win.locator('.sg-title').boundingBox())!;
      await page.mouse.move(t.x + 20, t.y + t.height / 2);
      await page.mouse.down();
      await page.mouse.move(t.x + 20 + dx / 2, t.y + t.height / 2 + dy / 2, { steps: 4 });
      await page.mouse.move(t.x + 20 + dx, t.y + t.height / 2 + dy, { steps: 4 });
      await page.mouse.up();
    };
    const w0 = await place();
    await drag(-300, 120);
    const whole = await place();
    expect(whole).toEqual({ x: w0.x - 300, y: w0.y + 120 });
    // (the strip comes where the whole window is, until it is moved itself)
    await win.getByRole('button', { name: 'Minimise the SID player' }).click();
    await expect(win.getByRole('group', { name: 'The SID\'s voices' })).toHaveCount(0);
    expect(await place()).toEqual(whole);
    await drag(-200, 380);
    const strip = await place();
    expect(strip).toEqual({ x: whole.x - 200, y: whole.y + 380 });
    await win.getByRole('button', { name: 'Show the whole SID player' }).click();
    await expect(win.getByRole('group', { name: 'The SID\'s voices' })).toBeVisible();
    expect(await place()).toEqual(whole);
    await win.getByRole('button', { name: 'Minimise the SID player' }).click();
    await expect(win.getByRole('group', { name: 'The SID\'s voices' })).toHaveCount(0);
    expect(await place()).toEqual(strip);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.sidPlayer') ?? '{}') as object)).toMatchObject({ x: whole.x, y: whole.y, sx: strip.x, sy: strip.y, small: true });
    // (a double-click on the head shows it whole again, where the whole window was)
    await win.locator('.sg-title').dblclick();
    await expect(win.getByRole('group', { name: 'The SID\'s voices' })).toBeVisible();
    expect(await place()).toEqual(whole);
    await expect(win.getByRole('status')).toHaveText('Playing');
  });

  await test.step('the app window made smaller keeps the whole player inside it, the strip and the whole window; larger again, each is back where it was put', async () => {
    const view = () => page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    /** the player's box, and whether the whole of it is inside the app window */
    const inside = async () => {
      const b = (await win.boundingBox())!, v = await view();
      return b.x >= 0 && b.y >= 0 && b.x + b.width <= v.w - 3 && b.y + b.height <= v.h - 3;
    };
    const place = async () => { const b = (await win.boundingBox())!; return { x: Math.round(b.x), y: Math.round(b.y) }; };
    const whole = await place();
    // the strip dragged as far as it goes to the bottom right: it stops with the whole of it inside
    await win.getByRole('button', { name: 'Minimise the SID player' }).click();
    await expect(win.getByRole('group', { name: 'The SID\'s voices' })).toHaveCount(0);
    const t = (await win.locator('.sg-title').boundingBox())!;
    await page.mouse.move(t.x + 20, t.y + t.height / 2);
    await page.mouse.down();
    await page.mouse.move(t.x + 1200, t.y + 900, { steps: 6 });
    await page.mouse.up();
    expect(await inside()).toBe(true);
    const corner = await place();
    const v0 = await view(), b0 = (await win.boundingBox())!;
    expect(v0.w - (b0.x + b0.width)).toBeLessThan(8);
    expect(v0.h - (b0.y + b0.height)).toBeLessThan(8);
    // (paused: nothing but the window's new size draws the player again)
    await win.getByRole('button', { name: 'Pause the tune' }).click();
    await expect(win.getByRole('status')).toHaveText('Paused');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1000, 600));
    await expect.poll(async () => (await view()).w).toBeLessThan(1001);
    await expect.poll(inside).toBe(true);
    // the whole window too, wherever it was put
    await win.getByRole('button', { name: 'Show the whole SID player' }).click();
    await expect(win.getByRole('group', { name: 'The SID\'s voices' })).toBeVisible();
    await expect.poll(inside).toBe(true);
    await win.getByRole('button', { name: 'Minimise the SID player' }).click();
    await expect.poll(inside).toBe(true);
    // the places kept are the ones they were put at: the app window as large as it was puts each back
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.sidPlayer') ?? '{}') as object)).toMatchObject({ x: whole.x, y: whole.y, sx: corner.x, sy: corner.y });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1480, 920));
    await expect.poll(place).toEqual(corner);
    await win.getByRole('button', { name: 'Show the whole SID player' }).click();
    await expect(win.getByRole('group', { name: 'The SID\'s voices' })).toBeVisible();
    expect(await place()).toEqual(whole);
    await win.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(win.getByRole('status')).toHaveText('Playing');
  });

  await test.step('the inspector\'s button and the Blocks view\'s say Mimir and play it in the same window; closing it stops the tune', async () => {
    await page.locator('aside.insp-col').getByRole('button', { name: 'Play in Mimir' }).click();
    await expect(win).toHaveCount(1);
    await expect.poll(seconds).toBeLessThan(2);
    await page.locator('nav.activity').getByRole('button', { name: 'Blocks' }).click();
    const folder = page.getByRole('list', { name: 'Block types' }).locator('.blk-folder-head').filter({ hasText: 'Music (SID)' });
    if (await folder.getAttribute('aria-expanded') !== 'true') await folder.click();
    const play = page.getByRole('group', { name: 'Music (SID) blocks' }).getByRole('button', { name: 'Play music_1800 in Mimir' });
    await expect(play).toHaveAttribute('title', 'Play music_1800 in Mimir, Mimir\'s own SID player: init with song $00, then play each frame. Settings → Toolchain picks Mimir, VICE or DeepSID');
    await play.click();
    await expect(win.getByRole('status')).toHaveText('Playing', { timeout: 20_000 });
    await win.getByRole('button', { name: 'Close the SID player' }).click();
    await expect(win).toHaveCount(0);
  });
});

test('with DeepSID chosen in Settings, a music block plays there: its .sid goes to DeepSID\'s Load SID, in a window of its own', async ({ app, page }) => {
  // a stand-in for DeepSID's page (fixtures/deepsid/index.html): its Load SID input and its list of songs, without the
  // internet (the real page's input, handler and list are checked by hand; nothing is sent to DeepSID in the tests)
  const standIn = pathToFileURL(join(repoDir, 'fixtures/deepsid/index.html')).href;
  await app.evaluate((_e, url) => { process.env.MIMIR_DEEPSID_URL = url; }, standIn);
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);

  await test.step('Settings → Toolchain → VICE & music picks DeepSID for music blocks (Mimir until then)', async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'VICE & music' }).click();
    const player = page.locator('#set-musicPlayer');
    await expect(player).toHaveValue('mimir');
    await player.selectOption('deepsid');
    await page.getByRole('button', { name: 'Save settings' }).click();
  });

  /** what DeepSID's window got: the file Load SID was given, and the row clicked */
  const deepSid = () => app.evaluate(async ({ BrowserWindow }, url) => {
    const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL() === url);
    return w ? await w.webContents.executeJavaScript('({ received: window.received, played: window.played })') as { received: { name: string; magic: string; load: number; init: number; play: number; songs: number; title: string } | null; played: string | null } : null;
  }, standIn);

  await test.step('the right-click menu plays the block in DeepSID: the .sid the export writes, under a name of its own', async () => {
    await listing(page).click();
    await goTo(page, '1800');
    await expect(statusBar(page)).toContainText('$1800 · Music (SID)');
    await expect(headerRow(page, '1800')).toBeVisible();
    await headerRow(page, '1800').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Play music in DeepSID ($1800)' }).click();
    await expect(toast(page, /^DeepSID plays music_1800 \(\$1800-\$19cc\): the \.sid with init \$1800 and play \$1803, as music_1800-[0-9a-f]{6}\.sid$/)).toBeVisible({ timeout: 30_000 });
    const got = await deepSid();
    expect(got?.received).toMatchObject({ magic: 'PSID', load: 0x1800, init: 0x1800, play: 0x1803, songs: 1, title: 'mimir-showcase 1800' });
    expect(got?.received?.name).toMatch(/^music_1800-[0-9a-f]{6}\.sid$/);
    expect(got?.played).toBe(got?.received?.name);
  });

  await test.step('the inspector\'s button says DeepSID and plays it in the same window', async () => {
    await page.locator('aside.insp-col').getByRole('button', { name: 'Play in DeepSID' }).click();
    await expect(toast(page, /^DeepSID plays music_1800/)).toHaveCount(2, { timeout: 30_000 });
    expect(await app.evaluate(({ BrowserWindow }, url) => BrowserWindow.getAllWindows().filter(w => w.webContents.getURL() === url).length, standIn)).toBe(1);
  });

  await test.step('the Blocks view\'s play button beside the block says DeepSID too, and plays it there', async () => {
    await page.locator('nav.activity').getByRole('button', { name: 'Blocks' }).click();
    const folder = page.getByRole('list', { name: 'Block types' }).locator('.blk-folder-head').filter({ hasText: 'Music (SID)' });
    if (await folder.getAttribute('aria-expanded') !== 'true') await folder.click();
    const play = page.getByRole('group', { name: 'Music (SID) blocks' }).getByRole('button', { name: 'Play music_1800 in DeepSID' });
    await expect(play).toHaveAttribute('title', /^Play music_1800 in DeepSID: the \.sid the export writes, in DeepSID's window\. Settings → Toolchain picks Mimir, VICE or DeepSID$/);
    // the toasts before it go first, so the one it brings is its own
    await expect(toast(page, /^DeepSID plays music_1800/)).toHaveCount(0, { timeout: 15_000 });
    await play.click();
    await expect(toast(page, /^DeepSID plays music_1800/)).toBeVisible({ timeout: 30_000 });
    expect(await app.evaluate(({ BrowserWindow }, url) => BrowserWindow.getAllWindows().filter(w => w.webContents.getURL() === url).length, standIn)).toBe(1);
  });

  // the .sid files given to DeepSID, kept in build folders of their own
  for (const d of readdirSync(tmpdir()).filter(x => x.startsWith('mimir-deepsid-'))) rmSync(join(tmpdir(), d), { recursive: true, force: true });
});

test('a player the program calls with a command in A, and a tune with JMP play first that never sets the volume, play in VICE as the program calls them (Rambo\'s)', async ({ app, page }) => {
  // fixtures/prg/command-tune.prg (packages/core/test/music.test.ts): $1000 jumps through a table by A (0 plays a frame,
  // 2 and 3 start songs, 4 a sound effect); $3000 is JMP play / JMP init / JMP busy, and the program sets the volume
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/command-tune.prg')] });
  await fromFileMenu(page, 'Open PRG files…');
  await expect(toast(page, 'Loaded command-tune.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await playMusicIn(page, 'vice');
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  const insp = page.locator('aside.insp-col');
  const newest = (file: string) => readdirSync(tmpdir()).filter(d => d.startsWith('mimir-play-')).map(d => join(tmpdir(), d)).filter(d => existsSync(join(d, file)))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];

  await test.step('the inspector says how the program calls the first, and VICE plays it so', async () => {
    await listing(page).click();
    await goTo(page, '1000');
    await expect(statusBar(page)).toContainText('$1000 · Music (SID)');
    await expect(insp).toContainText('the program calls it with a command in A: A = $00 plays a frame, 2 songs ($02 $03); Mimir calls it so');
    await insp.getByRole('button', { name: 'Play in VICE' }).click();
    await expect(toast(page, 'VICE plays music_1000 ($1000-$1187): $1188 calls $1000 with song $00\'s command (A = $02, 2 songs: $02 $03), then $11a4 calls it with A = $00 each frame, as the program does. Keys 1-2 start songs $00-$01')).toBeVisible();
    // the block from $0c00 in the PRG, the routines right after it: init's table of commands, play's lda #0 / jmp $1000
    const dir = newest('music_1000.prg'), prg = readFileSync(join(dir, 'music_1000.prg'));
    const at = 2 + 0x0c00 - 0x0801 + 0x188;
    expect([...prg.subarray(at, at + 7)]).toEqual([0xc9, 0x02, 0x90, 0x02, 0xa9, 0x00, 0xaa]);
    expect([...prg.subarray(at + 22, at + 24)]).toEqual([0x02, 0x03]);
    expect([...prg.subarray(at + 0x1c, at + 0x25)]).toEqual([0xa9, 0x00, 0xa2, 0x00, 0xa0, 0x00, 0x4c, 0x00, 0x10]);
    rmSync(dir, { recursive: true, force: true });
  });

  await test.step('the second gets the volume the program sets, before its init at $3003', async () => {
    await goTo(page, '3000');
    await expect(statusBar(page)).toContainText('$3000 · Music (SID)');
    await expect(insp).toContainText('it never writes $d418: Mimir sets it to $0f before init, as the program does');
    await insp.getByRole('button', { name: 'Play in VICE' }).click();
    await expect(toast(page, 'VICE plays music_3000 ($3000-$315c): init $3003 with song $00, then play $3000 each frame; $315d sets the volume to $0f first (the player never writes $d418). Keys 1-9 and 0 start it again with songs $00-$09')).toBeVisible();
    const dir = newest('music_3000.prg'), prg = readFileSync(join(dir, 'music_3000.prg'));
    const at = 2 + 0x0c00 - 0x0801 + 0x15d;
    // (pha / lda #$0f / sta $d418 / pla / jmp $3003: init gets the song in A)
    expect([...prg.subarray(at, at + 10)]).toEqual([0x48, 0xa9, 0x0f, 0x8d, 0x18, 0xd4, 0x68, 0x4c, 0x03, 0x30]);
    rmSync(dir, { recursive: true, force: true });
  });
});

test('a sample player (a digi) is found, and plays in VICE with its samples and in DeepSID as an RSID', async ({ app, page }) => {
  // fixtures/prg/sample-demo.prg (packages/core/test/music.test.ts), as Voodoo People's: `jsr $0814` copies an NMI to
  // $0080, points $fffa at it and starts CIA 2's timer; the NMI writes the samples at $4000-$5fff to the pulse width
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  const deepSidPage = pathToFileURL(join(repoDir, 'fixtures/deepsid/index.html')).href;
  await app.evaluate((_e, url) => { process.env.MIMIR_DEEPSID_URL = url; }, deepSidPage);
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/sample-demo.prg')] });
  await fromFileMenu(page, 'Open PRG files…');
  await expect(toast(page, 'Loaded sample-demo.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await playMusicIn(page, 'vice');
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  const insp = page.locator('aside.insp-col');

  await test.step('the overview and the inspector say what it is: no play routine, its NMI and the samples', async () => {
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command' });
    await q.fill('Show the analysis overview');
    await q.press('Enter');
    const music = page.getByRole('dialog', { name: 'Analysis overview' }).getByRole('region', { name: 'Music' });
    await expect(music).toContainText('$0814–$0875');
    await expect(music).toContainText('init $0814 · samples, NMI');
    await expect(music).toContainText('A sample player: its NMI plays 6158 samples a second, from 8192 bytes outside the block.');
    await page.keyboard.press('Escape');
    await listing(page).click();
    await goTo(page, '0814');
    await expect(statusBar(page)).toContainText('$0814 · Music (SID)');
    await expect(insp).toContainText('none: init starts the samples');
    await expect(insp).toContainText('its NMI at $0080, 6158 a second, to $d402 $d403');
    await expect(insp).toContainText('$4000-$5fff');
    await goTo(page, '4000');
    await expect(statusBar(page)).toContainText('$4000 · Data');
    await expect(insp).toContainText('samples and song of the sample player at $0814: its NMI reads them');
  });

  await test.step('VICE plays it: the samples go where they play, init is wrapped, nothing is called each frame', async () => {
    await goTo(page, '0814');
    await insp.getByRole('button', { name: 'Play in VICE' }).click();
    await expect(toast(page, 'VICE plays music_0814 ($0814-$0875): init $0814 starts its NMI, which plays 6158 samples a second with its samples and song ($4000-$5fff); nothing is called each frame ($0876 calls init and switches off the demo\'s other interrupts). Keys 1-9 and 0 start it again with songs $00-$09')).toBeVisible();
    const dir = readdirSync(tmpdir()).filter(d => d.startsWith('mimir-play-')).map(d => join(tmpdir(), d)).filter(d => existsSync(join(d, 'music_0814.prg')))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
    const prg = readFileSync(join(dir, 'music_0814.prg')), demo = readFileSync(join(repoDir, 'fixtures/prg/sample-demo.prg'));
    // the samples in the PRG where they run (it loads from $0801 as the demo does); the block, under the PRG's own code,
    // from $0c00 on, which the driver moves, with the wrapper after it: $01, jsr $0814
    expect(prg.subarray(2 + 0x4000 - 0x0801, 2 + 0x6000 - 0x0801)).toEqual(demo.subarray(2 + 0x4000 - 0x0801, 2 + 0x6000 - 0x0801));
    expect(prg.subarray(2 + 0x0c00 - 0x0801, 2 + 0x0c62 - 0x0801)).toEqual(demo.subarray(2 + 0x0814 - 0x0801, 2 + 0x0876 - 0x0801));
    expect([...prg.subarray(2 + 0x0c62 - 0x0801, 2 + 0x0c69 - 0x0801)]).toEqual([0xa9, 0x37, 0x85, 0x01, 0x20, 0x14, 0x08]);
    rmSync(dir, { recursive: true, force: true });
  });

  await test.step('DeepSID gets an RSID of the block and the samples, init the wrapper, play 0', async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'VICE & music' }).click();
    await page.locator('#set-musicPlayer').selectOption('deepsid');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await page.locator('nav.activity').getByRole('button', { name: 'Blocks' }).click();
    const folder = page.getByRole('list', { name: 'Block types' }).locator('.blk-folder-head').filter({ hasText: 'Music (SID)' });
    if (await folder.getAttribute('aria-expanded') !== 'true') await folder.click();
    const play = page.getByRole('group', { name: 'Music (SID) blocks' }).getByRole('button', { name: 'Play music_0814 in DeepSID' });
    await expect(play).toHaveAttribute('title', 'Play music_0814 in DeepSID: an RSID of the block and its samples, in DeepSID\'s window. Settings → Toolchain picks Mimir, VICE or DeepSID');
    await play.click();
    await expect(toast(page, /^DeepSID plays music_0814 \(\$0814-\$0875\): init \$0814 starts its NMI/)).toBeVisible({ timeout: 30_000 });
    const got = await app.evaluate(async ({ BrowserWindow }, url) => {
      const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL() === url);
      return w ? await w.webContents.executeJavaScript('window.received') as { magic: string; load: number; init: number; play: number; size: number } : null;
    }, deepSidPage);
    expect(got).toMatchObject({ magic: 'RSID', load: 0x0814, init: 0x0876, play: 0, size: 0x7e + 0x6000 - 0x0814 });
  });
  for (const d of readdirSync(tmpdir()).filter(x => x.startsWith('mimir-deepsid-'))) rmSync(join(tmpdir(), d), { recursive: true, force: true });
});

test('a VICE quicksave (Alt+F11 in VICE) opens by itself, F9 opens it again, Ctrl+Z goes back; the newest are kept, named, saved and made favourites', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  // a file of its own instead of VICE's settings folder: the user's quicksaves are never touched
  const qs = join(work, 'C64SC.vsf'), snapshot = join(repoDir, 'fixtures/vsf/raster-demo.vsf');
  await openSection(page, 'Files');
  const section = await openSection(page, 'VICE quicksave');
  const status = section.getByRole('status', { name: 'Latest VICE quicksave' });
  const open = section.getByRole('button', { name: /Open the latest quicksave/ });
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'VICE & music' }).click();
  await page.locator('#set-viceQuicksave').fill(qs);
  await page.getByRole('button', { name: 'Save settings' }).click();

  await test.step('the Explorer says how to make one in VICE, and that there is none yet', async () => {
    await expect(section).toContainText('In VICE press Alt+F11 (Snapshot → Quicksave snapshot): the snapshot opens here by itself');
    await expect(status).toContainText('None yet. VICE writes it as C64SC.vsf in its settings folder.');
    await expect(open).toBeDisabled();
  });

  await test.step('F9 before VICE has saved one says where it will be', async () => {
    await listing(page).click();
    await page.keyboard.press('F9');
    await expect(toast(page, `No VICE quicksave yet: in VICE, Snapshot → Quicksave snapshot (Alt+F11) writes ${qs}`)).toBeVisible();
  });

  await test.step('VICE writing a quicksave opens it', async () => {
    // as VICE does: a new file, saved now
    writeFileSync(qs, readFileSync(snapshot));
    await expect(toast(page, /^Opened the VICE quicksave from .+: VICE 3\.10 snapshot of a C64SC.*, traced from \$08c7, \$08b7\. Ctrl\+Z goes back to the project before$/)).toBeVisible({ timeout: 15_000 });
    await expectFiles(page, ['quicksave.prg']);
    await expect(status).toContainText(/^Latest: today \d{1,2}[:.]\d{2}[:.]\d{2}.* C64SC\.vsf$/);
    await expect(open).toBeEnabled();
  });

  await test.step('Ctrl+Z brings the project before back, Ctrl+Y the quicksave', async () => {
    await listing(page).click();
    await page.keyboard.press('Control+z');
    await expectFiles(page, ['raster-demo.prg']);
    await page.keyboard.press('Control+y');
    await expectFiles(page, ['quicksave.prg']);
  });

  await test.step('with following off a new quicksave is only announced, and F9 opens it', async () => {
    await page.getByLabel('Open each new VICE quicksave').uncheck();
    await expect(section).toContainText('the snapshot opens here with F9');
    writeFileSync(qs, readFileSync(snapshot));
    utimesSync(qs, new Date(), new Date(Date.now() + 5000));
    await expect(toast(page, 'VICE saved a new quicksave: F9 opens it')).toBeVisible({ timeout: 15_000 });
    await open.click();
    // (the toast of the first one may still be there)
    await expect(toast(page, /^Opened the VICE quicksave from /).last()).toBeVisible();
    await page.getByLabel('Open each new VICE quicksave').check();
  });

  await test.step('both quicksaves are kept, the newest first; one is named, saved in a folder, and the other opened', async () => {
    const kept = section.getByRole('list', { name: 'Kept VICE quicksaves' }).getByRole('listitem');
    const stamp = /^quicksave \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/;
    await expect(kept).toHaveCount(2);
    await expect(kept.locator('.qs-name-text')).toHaveText([stamp, stamp]);
    const [newest, older] = await kept.locator('.qs-name-text').allTextContents();
    await section.getByRole('button', { name: `Rename the quicksave ${newest}` }).click();
    const input = section.getByLabel(`Name of the quicksave ${newest}`);
    await expect(input).toBeFocused();
    await input.fill('intro');
    await input.press('Enter');
    await expect(kept.locator('.qs-name-text')).toHaveText(['intro', older]);
    const file = join(work, 'saved', 'intro.vsf');
    mkdirSync(join(work, 'saved'), { recursive: true });
    await stubDialogs(app, { save: file });
    await section.getByRole('button', { name: 'Save the quicksave intro' }).click();
    await expect(toast(page, `The quicksave "intro" saved to ${file}`)).toBeVisible();
    expect(readFileSync(file)).toEqual(readFileSync(snapshot));
    expect((await dialogOptions(app)).pop()).toMatchObject({ title: 'Save the quicksave "intro"', defaultPath: expect.stringMatching(/intro\.vsf$/) });
    await kept.nth(1).getByRole('button', { name: new RegExp(`^${older.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).click();
    await expect(toast(page, `Opened the quicksave "${older}": VICE 3.10 snapshot of a C64SC`)).toBeVisible();
    await expectFiles(page, [`${older.replace(/:/g, '-')}.prg`]);
  });

  await test.step('the star makes one a favourite, in a list of its own above the newest, and takes it back', async () => {
    const lists = section.getByRole('list');
    const favourites = section.getByRole('list', { name: 'Favourite VICE quicksaves' }).getByRole('listitem');
    const kept = section.getByRole('list', { name: 'Kept VICE quicksaves' }).getByRole('listitem');
    const older = await kept.nth(1).locator('.qs-name-text').textContent() ?? '';
    await expect(favourites).toHaveCount(0);
    const star = section.getByRole('button', { name: 'Add the quicksave intro to the favourites' });
    await expect(star).toHaveAttribute('aria-pressed', 'false');
    await star.click();
    await expect(toast(page, '"intro" is a favourite: it stays when VICE saves new quicksaves')).toBeVisible();
    await expect(favourites.locator('.qs-name-text')).toHaveText(['intro']);
    await expect(kept.locator('.qs-name-text')).toHaveText([older]);
    expect(await lists.evaluateAll(l => l.map(e => e.getAttribute('aria-label')))).toEqual(['Favourite VICE quicksaves', 'Kept VICE quicksaves']);
    await expect(section).toContainText('Favourites, always kept');
    // it opens, is named and saved there as well
    await favourites.getByRole('button', { name: /^intro/ }).click();
    await expect(toast(page, 'Opened the quicksave "intro": VICE 3.10 snapshot of a C64SC')).toBeVisible();
    await expectFiles(page, ['intro.prg']);
    const off = section.getByRole('button', { name: 'Remove the quicksave intro from the favourites' });
    await expect(off).toHaveAttribute('aria-pressed', 'true');
    await off.click();
    await expect(toast(page, '"intro" is no favourite now: it goes when VICE saves a new quicksave, unless it is among the newest 5')).toBeVisible();
    await expect(favourites).toHaveCount(0);
    await expect(kept.locator('.qs-name-text')).toHaveText(['intro', older]);
  });
});

test('Build & Run in a debugger (Shift+F5): Settings picks Retro Debugger or C64 Debugger, which gets the program with start code at its load address', async ({ app, page }) => {
  // the debuggers themselves are not started here: a Windows program that ends at once stands in for them (what the
  // start code does in a C64 is tested in packages/core/test/debugger-start.test.ts)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const log = page.locator('.build-log');

  await test.step('nothing set: Shift+F5 says where to set it', async () => {
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /Where Retro Debugger is, is not set: set it in Settings → Toolchain/)).toBeVisible({ timeout: 120_000 });
  });

  await test.step('Retro Debugger: -wait, then the start PRG and -jmp to its load address', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await settings.getByRole('tab', { name: 'Debuggers' }).click();
    await expect(settings.locator('#set-debugger')).toHaveValue('retro');
    await expect(settings.locator('#set-debuggerWait')).toHaveValue('3000');
    await settings.locator('#set-retroDebuggerPath').fill(standIn);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /^Retro Debugger started/)).toBeVisible({ timeout: 120_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    await expect(log).toContainText('> Retro Debugger started (pid');
    const text = await log.innerText();
    // (a path with a space in it is in quotes)
    const cmd = /> \S*where\.exe (?:-symbols "?[^"\n]*?\.vs"? )?-wait 3000 -prg "?([^"\n]*?\.debugger\.prg)"? -jmp x([0-9a-f]{4})/.exec(text);
    expect(cmd, text.slice(-800)).toBeTruthy();
    expect(text).toMatch(/\(start code at \$[0-9a-f]{4}-\$[0-9a-f]{4}; it types (run|sys\d+)\)/);
    // the debugger jumps to the PRG's load address; the built program is in it at its own addresses
    const prg = readFileSync(cmd![1]), built = readFileSync(cmd![1].replace(/\.debugger\.prg$/, '.prg'));
    expect((prg[0] | (prg[1] << 8)).toString(16).padStart(4, '0')).toBe(cmd![2]);
    const off = (built[0] | (built[1] << 8)) - (prg[0] | (prg[1] << 8));
    expect(prg.subarray(2 + off, 2 + off + built.length - 2)).toEqual(built.subarray(2));
  });

  await test.step('a breakpoint (F8) and a watch (Shift+F8) are on their lines and go to the debugger in the debug info, with the source', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, '0810');
    const row = listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^0810$/ }) });
    await page.keyboard.press('F8');
    await expect(toast(page, /^Breakpoint at \$0810: Mimir's Debug \(Ctrl\+F5\) stops there, and Retro Debugger when Shift\+F5 starts it/)).toBeVisible();
    await expect(row).toHaveClass(/\bbp\b/);
    await expect(row.locator('.bp-tag')).toHaveText('break');
    await page.keyboard.press('Shift+F8');
    await expect(row.locator('.watch-tag')).toHaveText('watch');
    // F8 again takes it off, and Ctrl+Z brings it back
    await page.keyboard.press('F8');
    await expect(row.locator('.bp-tag')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(row.locator('.bp-tag')).toHaveCount(1);
    // on a line that is no instruction it says why not
    await goTo(page, '3000');
    await page.keyboard.press('F8');
    await expect(toast(page, /A breakpoint goes on an instruction/)).toBeVisible();
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /^Retro Debugger started.* and the source, 1 breakpoint, 1 watch/)).toBeVisible({ timeout: 120_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    const text = await log.innerText();
    const m = /the source of (\d+) lines in its Source code view, 1 breakpoint, 1 watch \(([^)\n]*?\.debugger\.dbg)\)/.exec(text.slice(text.lastIndexOf('> Retro Debugger started')));
    expect(m, text.slice(-900)).toBeTruthy();
    expect(Number(m![1])).toBeGreaterThan(50);
    // the labels are never on its command line: they are in the debug info (and a file) next to the PRG
    expect(text.slice(text.lastIndexOf('> Retro Debugger started'))).not.toMatch(/-symbols|-debuginfo/);
    const dbg = readFileSync(m![2], 'utf8');
    expect(dbg).toContain('   <Breakpoints values="SEGMENT,ADDRESS,ARGUMENT">\n      Default,$0810,\n   </Breakpoints>');
    expect(dbg).toContain('   <Watchpoints values="SEGMENT,ADDRESS,ARGUMENT">\n      Default,$0810\n   </Watchpoints>');
    expect(dbg).toMatch(/\n {6}Default,\$[0-9a-f]{4},\w+\n/);
    // the source it names is there, and the line the map gives $0810 is that instruction
    const src = /\n {6}0,([^\n]+)\n/.exec(dbg)![1], line = /\n {9}\$0810,\$[0-9a-f]{4},0,(\d+),/.exec(dbg)![1];
    expect(readFileSync(src, 'utf8').split('\n')[Number(line) - 1]).toMatch(/^\s+[a-z]{3}\b/);
    expect(existsSync(m![2].replace(/\.dbg$/, '.labels'))).toBe(true);
    await page.getByRole('tab', { name: 'Listing' }).click();
    // both taken back: the project is as it was opened (the next step opens another without being asked to save)
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await goTo(page, '0810');
    await expect(row.locator('.bp-tag, .watch-tag')).toHaveCount(0);
  });

  await test.step('C64 Debugger: -alwaysjmp, and the command palette names it', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await settings.getByRole('tab', { name: 'Debuggers' }).click();
    await settings.locator('#set-debugger').selectOption('c64d');
    await settings.locator('#set-c64DebuggerPath').fill(standIn);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    await page.keyboard.press('F1');
    await page.keyboard.type('run in C64 Debugger');
    await expect(page.locator('.palette')).toContainText('Shift+F5');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /^C64 Debugger started/)).toBeVisible({ timeout: 120_000 });
    await expect(log).toContainText(/> \S*where\.exe (?:-symbols "?[^"\n]*?\.vs"? )?-prg "?[^"\n]*?\.debugger\.prg"? -alwaysjmp/);
  });

  await test.step('a VICE snapshot: C64 Debugger gets it written as it reads one, passed to the running debugger', async () => {
    // fixtures/vsf/raster-demo.vsf is VICE 3.10's (format 2.0, a C64C): the debugger's is format 1.1, of its C64 PAL
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
    await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
    await expect(toast(page, /^Loaded raster-demo\.prg at \$0200 from a VICE 3\.10 snapshot/)).toBeVisible();
    await waitForListing(page);
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /^C64 Debugger restarted the snapshot as it was taken \(PC \$08c7, \$01 = \$37\), with the built program in its RAM.*Its C64 model must be the 6569 \(C64 PAL\)/)).toBeVisible({ timeout: 120_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    const text = await log.innerText();
    const cmd = /> \S*where\.exe -pass (?:-symbols "?[^"\n]*?\.vs"? )?-snapshot "?([^"\n]*?\.c64d\.snap)"?/.exec(text);
    expect(cmd, text.slice(-800)).toBeTruthy();
    expect(text).toContain('Note: The snapshot is of a 8565 (C64C PAL); it is written as a 6569 (C64 PAL), the model C64 Debugger has for it');
    expect(text).toContain("Note: C64 Debugger's C64 model must be the 6569 (C64 PAL)");
    const snap = readFileSync(cmd![1]);
    expect([snap[19], snap[20]]).toEqual([1, 1]);
    expect(snap.includes(Buffer.from('DRIVECPU0'))).toBe(true);
  });

  await test.step('Retro Debugger does not read VICE\'s snapshots, and says who does', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await settings.getByRole('tab', { name: 'Debuggers' }).click();
    await settings.locator('#set-debugger').selectOption('retro');
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /Retro Debugger cannot restart a VICE snapshot.*C64 Debugger does/)).toBeVisible({ timeout: 120_000 });
  });
});

test('the title bar: Verify and Export in the menu beside Build & Run, Terminal and Editor as icons, the theme in Settings', async ({ app, page }) => {
  await waitForListing(page);
  const bar = page.locator('.titlebar'), more = bar.getByRole('button', { name: 'Build, verify and export' });

  await test.step('no Verify, Export or theme button; Terminal and Editor are icons; Build & Run and Settings in a window of 1100 px', async () => {
    await expect(bar.getByRole('button', { name: /Verify/ })).toHaveCount(0);
    await expect(bar.getByRole('button', { name: 'Export', exact: true })).toHaveCount(0);
    await expect(bar.getByRole('button', { name: 'Toggle theme' })).toHaveCount(0);
    for (const name of ['Terminal', 'Editor']) await expect(bar.getByRole('button', { name, exact: true })).toHaveText('');
    await expect(bar.getByRole('button', { name: /Build & Run/ })).toBeVisible();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 800));
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThan(1110);
    const w = await page.evaluate(() => window.innerWidth);
    for (const b of [bar.getByRole('button', { name: /Build & Run/ }), more, bar.getByRole('button', { name: 'Settings', exact: true })]) {
      const r = (await b.boundingBox())!;
      expect(r.x + r.width).toBeLessThanOrEqual(w);
    }
    await expect(bar.getByRole('button', { name: /Build & Run/ })).toContainText('Build & Run');
  });

  await test.step('the menu: where Build & Run runs it (Mimir\'s C64 ticked, VICE), Verify and Export (the editor and the terminal are icons and in Tools); Verify from it verifies', async () => {
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitemcheckbox')).toHaveText([/^Mimir's C64: build with KickAss.jar and run there, Debug in Mimir going on\s*F5$/, /^VICE \(x64sc\): build with KickAss.jar and run there$/]);
    await expect(menu.getByRole('menuitemcheckbox', { name: /^Mimir's C64/ })).toBeChecked();
    await expect(menu.getByRole('menuitemcheckbox', { name: /^VICE/ })).not.toBeChecked();
    await expect(menu.getByRole('menuitem')).toHaveText([/^C64 Ultimate: build with KickAss\.jar and run on it \(its address is asked for first\)\s*Alt\+F5$/, /^C64 Ultimate…: its window/, /^Verify the round-trip/, /^Export the Kick Assembler project to a folder…/]);
    // in the window, under the button
    const m = (await menu.boundingBox())!, b = (await more.boundingBox())!;
    expect(m.y).toBeGreaterThanOrEqual(b.y + b.height);
    expect(m.x + m.width).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
    // the button closes it again
    await more.click();
    await expect(menu).toBeHidden();
    await expect(statusBar(page)).toContainText('round-trip not verified');
    await fromBuildMenu(page, /^Verify/);
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('the theme in Settings → General: light, kept, and dark again', async () => {
    const settings = page.getByRole('dialog', { name: 'Settings' });
    for (const theme of ['light', 'dark']) {
      await bar.getByRole('button', { name: 'Settings', exact: true }).click();
      await settings.getByRole('tab', { name: 'General' }).click();
      const pick = settings.getByLabel('Theme', { exact: true });
      await expect(pick).toHaveValue(theme === 'light' ? 'dark' : 'light');
      await pick.selectOption(theme);
      await settings.getByRole('button', { name: 'Save settings' }).click();
      await expect(settings).toBeHidden();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      expect(await page.evaluate(() => localStorage.getItem('kr.theme'))).toContain(theme);
    }
  });
});

test('patch: new code over the selected lines, marked as patched, saved as a PRG, exported, removed', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  const dialog = page.getByRole('dialog');
  const code = dialog.locator('#patch-code');
  const patchedRow = (adr: string) => listing(page).locator('.row.patched', { has: page.locator('.adr', { hasText: adr }) });

  await test.step('P on a selection opens the patch dialog with the lines\' code', async () => {
    // fx_091e: lda SID_OSC3 / and #$0f / sta COLOR_RAM+999 (8 bytes), then rts
    await goTo(page, 'fx_091e');
    for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowDown');
    await expect(statusBar(page)).toContainText('sel $091e–$0925 (8 B)');
    await page.keyboard.press('p');
    await expect(dialog).toHaveAccessibleName('Patch $091e–$0925');
    await expect(code).toHaveValue(/^fx_091e:\n\s*lda SID_OSC3 .*\n\s*and #\$0f\n\s*sta COLOR_RAM\+24\*40\+39 /);
    await expect(dialog.getByRole('status')).toContainText('8 of 8 bytes');
    // each line's address and bytes beside it, as in an assembler listing
    await expect(dialog.locator('.pe-gl')).toHaveText([/^091e$/, /^091e\s*ad 1b d4$/, /^0921\s*29 0f$/, /^0923\s*8d e7 db$/]);
  });

  await test.step('the cursor starts on the first instruction; Tab goes to the next, Shift+Tab back, Enter keeps the indent', async () => {
    const caret = () => code.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionStart + 3));
    await expect(code).toBeFocused();
    expect(await caret()).toBe('lda');
    await expect(dialog.locator('.pe-gl.cur')).toHaveText(/^091e\s*ad 1b d4$/);
    await page.keyboard.press('Tab');
    expect(await caret()).toBe('and');
    await page.keyboard.press('Tab');
    expect(await caret()).toBe('sta');
    await page.keyboard.press('Tab');
    expect(await caret()).toBe('lda');
    await page.keyboard.press('Shift+Tab');
    expect(await caret()).toBe('sta');
    await expect(code).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('nop');
    await expect(code).toHaveValue(/\n        nop$/);
    // one byte too many: the line past the range is marked
    await expect(dialog.locator('.pe-gl').last()).toHaveText(/^0926\s*ea$/);
    await expect(dialog.locator('.pe-gl.past')).toHaveCount(1);
  });

  await test.step('writing over an original instruction moves it to the Original column, out of the code', async () => {
    const original = dialog.getByLabel('Original instructions written over');
    await expect(original).toHaveCount(0);
    // Tab from the new last line goes round to the first instruction: typing there writes over all of `lda SID_OSC3`
    await page.keyboard.press('Tab');
    await page.keyboard.type('lda #$02');
    await expect(original.locator('.pe-wl')).toHaveText(['', 'lda SID_OSC3', '', '', '']);
    // editing inside a line changes just that, and the original moves over too
    await page.keyboard.press('Tab');
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('1');
    await expect(code).toHaveValue(/^fx_091e:\n        lda #\$02\n        and #\$01\n        sta COLOR_RAM\+24\*40\+39 .*\n        nop$/);
    await expect(original.locator('.pe-wl')).toHaveText(['', 'lda SID_OSC3', 'and #$0f', '', '']);
    await expect(dialog.locator('.pe-gl').nth(1)).toHaveText(/^091e\s*a9 02$/);
    await expect(dialog.getByRole('status').first()).toContainText('8 of 8 bytes');
  });

  await test.step('keeping the cycle count: the cycles of each line, how many are left at the bottom, fixed times only', async () => {
    // the original: lda SID_OSC3 (4) / and #$0f (2) / sta COLOR_RAM+999 (4) = 10 cycles
    const bar = dialog.getByRole('status', { name: 'Cycles' });
    await expect(bar).toHaveCount(0);
    await dialog.locator('#patch-cycles').check();
    // lda #$02 (2) / and #$01 (2) / sta (4) / nop (2): the same
    await expect(bar).toContainText('Cycles 10 of 10');
    await expect(bar).toContainText('the same as the original');
    await expect(dialog.locator('.pe-gl .pe-cy')).toHaveText(['', '2', '2', '4', '2']);
    await expect(dialog.getByRole('button', { name: 'Apply patch' })).toBeEnabled();
    // 2 + 4, and 3 NOPs of fill
    await code.fill('  lda #$02\n  sta $d020');
    await expect(bar).toContainText('Cycles 12 of 10');
    await expect(bar).toContainText('2 too many');
    await expect(dialog.getByRole('alert')).toHaveText('The patch takes 12 cycles, 2 more than the 10 of the original.');
    await code.fill('  lda #0\n  lda #0\n  lda #0\n  lda #0');
    await expect(bar).toContainText('2 left to use');
    // a branch takes 2 or 3
    await code.fill('  bne *+2\n  sta $d020\n  lda #0');
    await expect(dialog.locator('.pe-gl .pe-cy.varies')).toHaveText(['2/3']);
    await expect(dialog.getByRole('alert')).toHaveText(/^Line 1: bne \*\+2 takes 2 or 3 cycles \(a branch, not taken or taken\), and the original has none\./);
    await expect(dialog.getByRole('button', { name: 'Apply patch' })).toBeDisabled();
    await dialog.locator('#patch-cycles').uncheck();
    await expect(bar).toHaveCount(0);
  });

  await test.step('longer code needs "Overwrite past the range"; shorter code is filled with NOPs', async () => {
    await code.fill('  lda #$02\n  sta $d020\n  sta $d021\n  nop');
    await expect(dialog.getByRole('alert')).toHaveText('The code is 9 bytes, 1 more than the 8 of the original. Tick "Overwrite past the range" to write over the bytes after it.');
    await expect(dialog.getByRole('button', { name: 'Apply patch' })).toBeDisabled();
    await dialog.locator('#patch-over').check();
    await expect(dialog.getByRole('status')).toContainText('9 of 8 bytes; 1 byte past the range, over $0926.');
    await dialog.locator('#patch-over').uncheck();
    await code.fill('  lda #$02\n  sta $d020');
    await expect(dialog.getByRole('status')).toContainText('5 of 8 bytes; the other 3 become NOP ($ea).');
    await expect(dialog.getByRole('status')).toContainText('a9 02 8d 20 d0 ea ea ea');
    await dialog.locator('#patch-name').fill('red border');
    await dialog.getByRole('button', { name: 'Apply patch' }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, 'Patch "red border" written over $091e–$0925 (8 bytes)')).toBeVisible();
  });

  await test.step('the listing marks the patched bytes, the Explorer lists the patch, F7 verifies', async () => {
    // (the listing is drawn again once the analysis has the patch: read it when it has)
    await expect.poll(async () => rowAt(await listingRows(page), '091e')?.text).toMatch(/^lda #\$02/);
    const rows = await listingRows(page);
    expect(rowAt(rows, '091e')?.text).toMatch(/^lda #\$02/);
    expect(rowAt(rows, '0923')?.text).toBe('nop');
    expect(rows.some(r => r.text === '// ==== patch "red border": $091e-$0925, 8 bytes written over the original ====')).toBe(true);
    await expect(patchedRow('091e')).toContainText('patch red border');
    await expect(listing(page).locator('.row.patched')).toHaveCount(5);
    await openSection(page, 'Patches');
    const list = page.getByRole('list', { name: 'Patches' });
    await expect(list.getByRole('listitem')).toHaveText([/red border\s*\$091e–\$0925$/]);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('P on a patched line edits the patch', async () => {
    await goTo(page, '$091e');
    await page.keyboard.press('p');
    await expect(dialog).toHaveAccessibleName('Edit patch "red border"');
    await expect(code).toHaveValue('  lda #$02\n  sta $d020');
    await code.fill('  inc $d020');
    await dialog.getByRole('button', { name: 'Save patch' }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => rowAt(await listingRows(page), '091e')?.text).toMatch(/^inc /);
    await expect(listing(page).locator('.row.patched')).toHaveCount(6);
  });

  await test.step('the switch in the Explorer turns the patch off (the original bytes) and on again', async () => {
    const sw = page.getByRole('switch', { name: 'Patch red border on' });
    const section = page.locator('.side-sec', { hasText: 'Patches' });
    await expect(sw).toBeChecked();
    await sw.uncheck();
    await expect(toast(page, 'Patch "red border" is off: $091e–$0925 has its original bytes')).toBeVisible();
    await expect(listing(page).locator('.row.patched')).toHaveCount(0);
    await expect.poll(async () => rowAt(await listingRows(page), '091e')?.text).toMatch(/^lda SID_OSC3/);
    await expect(section.locator('.sec-sum')).toHaveText('0 of 1 on');
    await sw.check();
    await expect(listing(page).locator('.row.patched')).toHaveCount(6);
    await expect.poll(async () => rowAt(await listingRows(page), '091e')?.text).toMatch(/^inc /);
    await expect(section.locator('.sec-sum')).toHaveText('1 on');
  });

  await test.step('saved as a PRG, and exported to patches/ as a source of its own, with the original files kept', async () => {
    const want = [0x1e, 0x09, 0xee, 0x20, 0xd0, 0xea, 0xea, 0xea, 0xea, 0xea];
    const file = join(work, 'red_border.prg');
    await stubDialogs(app, { save: file });
    await page.getByRole('button', { name: 'Save patch red border as PRG' }).click();
    await expect(toast(page, `Patch "red border" saved to ${file} (loads at $091e)`)).toBeVisible();
    expect([...readFileSync(file)]).toEqual(want);
    const out = join(work, 'export');
    await stubDialogs(app, { open: [out] });
    await page.keyboard.press('Control+e');
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    expect(readdirSync(join(out, 'patches'))).toEqual(['red_border.asm']);
    expect(readFileSync(join(out, 'patches', 'red_border.asm'), 'utf8')).toContain('.pc = $091e "red border"\n  inc $d020\n  .fill 5, $ea');
    expect(readFileSync(join(out, 'original', 'raster-demo.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'raster-demo.asm'), 'utf8')).toContain('// ==== patch "red border": $091e-$0925, 8 bytes written over the original ====');
    expect(readFileSync(join(out, 'README.md'), 'utf8')).toContain('`patches/red_border.asm`');
  });

  await test.step('removed from the Explorer: the original bytes are back; Ctrl+Z brings the patch back', async () => {
    await page.getByRole('button', { name: 'Remove patch red border' }).click();
    await expect(toast(page, 'Patch "red border" removed: $091e–$0925 has its bytes back')).toBeVisible();
    await expect.poll(async () => rowAt(await listingRows(page), '091e')?.text).toMatch(/^lda SID_OSC3/);
    await expect(listing(page).locator('.row.patched')).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Patches' })).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(listing(page).locator('.row.patched')).toHaveCount(6);
  });
});

test('the library of scripts is a folder of files: Save to library writes one, a file put there by hand shows, and a script whose routine a program has fits it and is offered', async ({ workDir, userData, app, page }) => {
  // the program of the suggestions test: xorit at $0818 EORs the 32 bytes at $0840 with $5a
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...[...TEXT].map(c => c.charCodeAt(0) ^ 0x5a)];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  const folder = join(userData, 'library', 'Scripts');
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  const editor = page.locator('.scr-editor');
  const library = page.getByRole('list', { name: 'Library' });
  const open = async (again = false) => {
    await stubDialogs(app, { open: [file] });
    await page.keyboard.press('Control+o');
    // (the second time the work on the first is asked about)
    if (again) await page.getByRole('dialog', { name: 'The work is not saved' }).getByRole('button', { name: 'Do not save' }).click();
    await expect(toast(page, 'Loaded crypt-demo.prg at $0801').last()).toBeVisible();
    if (await overview.isVisible()) await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Scripts' }).click();
  };
  const run = async (lines: string[]) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(lines.join('\n'));
    // (the script checks out first: a name the run before gave the program is known once the program's analysis is in
    // again, which takes longer under load; the Returned of the run before is still shown)
    await expect(page.locator('.scr-run')).toBeEnabled({ timeout: 15_000 });
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.scr-end')).toContainText('Returned');
  };
  await waitForListing(page);
  await open();

  await test.step('Save to library writes the script as a file: its code under a line that says the rest, with the names it needs', async () => {
    await page.getByRole('button', { name: 'New script' }).first().click();
    // the program's routine gets a name of the user's, and the script that calls it is saved
    await run(['        .name $0818, "unscramble"', '        rts']);
    await run(['        jsr unscramble', '        rts']);
    await page.getByRole('textbox', { name: 'Script name' }).fill('caller');
    await page.getByRole('textbox', { name: 'Script name' }).press('Enter');
    await page.getByRole('button', { name: /^Save to library/ }).click();
    await expect(toast(page, '"caller" saved in the library: every project can add it')).toBeVisible();
    await expect.poll(() => existsSync(join(folder, 'caller.asm'))).toBe(true);
    const text = readFileSync(join(folder, 'caller.asm'), 'utf8').split('\n');
    expect(text[0]).toBe('// mimir-script {"lang":"kickass","needs":["unscramble"]}');
    // (the editor indents what is put in after the first line)
    expect(text.slice(1).map(l => l.trim())).toEqual(['jsr unscramble', 'rts']);
    await expect(library.getByRole('listitem')).toHaveText([/^caller/]);
  });

  await test.step('a file put in the folder by hand is a script of the library, and Remove takes its file away', async () => {
    writeFileSync(join(folder, 'by hand.js'), 'print("hello from a file");\n');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(library.getByRole('listitem')).toHaveText([/^by hand/, /^caller/]);
    await page.getByRole('button', { name: 'Add by hand to the project' }).click();
    await expect(page.getByLabel('Language')).toHaveText('JavaScript');
    await (await libScript(page, 'by hand')).getByRole('button', { name: 'Remove by hand from the library' }).click();
    await expect(library.getByRole('listitem')).toHaveText([/^caller/]);
    await expect.poll(() => existsSync(join(folder, 'by hand.js'))).toBe(false);
  });

  await test.step('in a program without the routine\'s name the script does not fit; once the routine has it, it fits and the overview offers it', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await open(true);
    await expect(library.getByRole('listitem')).toHaveText([/^caller/]);
    await expect(library.getByLabel('fits this program')).toHaveCount(0);
    await page.getByRole('button', { name: 'New script' }).first().click();
    await run(['        .name $0818, "unscramble"', '        rts']);
    await expect(library.getByLabel('fits this program')).toHaveCount(1);
    await page.locator('.titlebar').getByRole('button', { name: 'Analysis overview', exact: true }).click();
    const card = overview.getByRole('region', { name: 'Scripts that fit' });
    await expect(card).toContainText('caller');
    await expect(card).toContainText('unscramble');
    await card.getByRole('button', { name: 'Add the script caller' }).click();
    await expect(toast(page, /^"caller" added from the library: Ctrl\+Enter runs it on this program$/)).toBeVisible();
    await expect(page.getByRole('option', { name: 'caller' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    // added, it is no longer offered
    await expect(library.getByLabel('fits this program')).toHaveCount(0);
  });
});

test('the library\'s list of scripts is made as the macro and code libraries\' list: a group a letter, the letters, colours kept in the files, a click opens a script, a double-click adds it, the search finds code', async ({ userData, page }) => {
  const folder = join(userData, 'library', 'Scripts');
  mkdirSync(folder, { recursive: true });
  // scripts written by hand: one with a colour, one in JavaScript, one in Python saved long ago, one whose name starts
  // with no letter and whose code starts with no comment
  writeFileSync(join(folder, 'DelayCycles.asm'), ['// mimir-script {"lang":"kickass","color":"red"}', '// DelayCycles: waits a number of cycles in a loop', '        ldx #10', 'l:      dex', '        bne l', '        rts', ''].join('\n'));
  writeFileSync(join(folder, 'decrypt_xor.js'), ['// Decrypt a block XORed with one key byte', 'for (let a = 0x0840; a < 0x0860; a++) mem[a] ^= 0x5a;', ''].join('\n'));
  writeFileSync(join(folder, 'muppo.py'), ['# Finds the texts in memory', 'print("hi")', ''].join('\n'));
  writeFileSync(join(folder, '2nd pass.asm'), ['        lda #1', '        rts', ''].join('\n'));
  const old = new Date(2026, 7, 24, 12, 0, 0);
  utimesSync(join(folder, 'muppo.py'), old, old);
  const first = (f: string) => readFileSync(join(folder, f), 'utf8').split('\n')[0];
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts', exact: true }).click();
  const dash = page.getByRole('region', { name: 'Scripts dashboard' });
  const lib = page.getByRole('list', { name: 'Library', exact: true });
  const item = (name: string) => lib.getByRole('listitem').filter({ has: page.locator('.cl-name', { hasText: new RegExp(`^${name}$`) }) });

  await test.step('on the dashboard: a group a letter in the alphabet\'s order, a row a script with its language, its day and what it is for, tinted in its colour', async () => {
    await expect(lib.locator('.cl-letter')).toHaveText(['D2', 'M1', '#1']);
    await expect(lib.locator('.cl-name')).toHaveText(['decrypt_xor', 'DelayCycles', 'muppo', '2nd pass']);
    await expect(lib.locator('.scr-kind')).toHaveText(['JavaScript', 'Kick Assembler', 'Python', 'Kick Assembler']);
    await expect(lib.locator('.cl-desc')).toHaveText(['Decrypt a block XORed with one key byte', 'DelayCycles: waits a number of cycles in a loop', 'Finds the texts in memory', 'lda #1']);
    await expect(item('muppo').locator('.cl-date')).toHaveText('2026-08-24');
    await expect(item('DelayCycles')).toHaveClass(/tinted/);
    await expect(item('muppo')).not.toHaveClass(/tinted/);
    const letters = dash.getByRole('navigation', { name: 'Letters of the library' });
    await expect(letters.getByRole('button', { name: 'Go to M' })).toBeEnabled();
    await expect(letters.getByRole('button', { name: 'Go to A' })).toBeDisabled();
    await letters.getByRole('button', { name: 'Go to the names that start with no letter' }).click();
    await expect(item('2nd pass')).toBeInViewport();
    // (the + of a row adds it, as a double-click does; Remove is in the script opened)
    await expect(item('muppo').getByRole('button', { name: 'Add muppo to the project' })).toHaveCount(1);
    await expect(item('muppo').getByRole('button', { name: 'Remove muppo from the library' })).toHaveCount(0);
  });

  await test.step('a click opens a script: what it is for, its code, its file; a colour given is written in its file, which keeps its time', async () => {
    const muppo = await libScript(page, 'muppo');
    await expect(muppo.getByLabel('The code of muppo')).toHaveText('# Finds the texts in memory\nprint("hi")');
    await expect(muppo.locator('.cl-meta')).toContainText('Python · muppo.py');
    await muppo.getByRole('group', { name: 'The colour of muppo' }).getByRole('button', { name: 'Teal', exact: true }).click();
    await expect.poll(() => first('muppo.py')).toBe('# mimir-script {"lang":"kickass","color":"teal"}');
    expect(statSync(join(folder, 'muppo.py')).mtimeMs).toBe(old.getTime());
    await expect(item('muppo')).toHaveClass(/tinted/);
    await expect(item('muppo').locator('.cl-date')).toHaveText('2026-08-24');
    // the colours over the list show the scripts of one colour alone
    const colours = dash.getByRole('group', { name: 'Show the scripts of a colour' }).getByRole('button');
    await expect(colours).toHaveCount(3);
    await dash.getByRole('button', { name: 'Only the Red scripts' }).click();
    await expect(lib.locator('.cl-name')).toHaveText(['DelayCycles']);
    await dash.getByRole('button', { name: 'Only the scripts without a colour' }).click();
    await expect(lib.locator('.cl-name')).toHaveText(['decrypt_xor', '2nd pass']);
    await dash.getByRole('button', { name: 'All colours' }).click();
    await expect(lib.locator('.cl-name')).toHaveCount(4);
  });

  await test.step('letters typed go to the dashboard\'s search: the script they start picked, Enter adds it', async () => {
    await page.keyboard.type('mupp');
    await expect(dash.getByRole('searchbox')).toHaveValue('mupp');
    await expect(lib.locator('.cl-name')).toHaveText(['muppo']);
    await expect(item('muppo')).toHaveAttribute('data-act', '1');
    await page.keyboard.press('Enter');
    await expect(toast(page, /^"muppo" added from the library/)).toBeVisible();
    await expect(page.getByRole('option', { name: 'muppo' })).toHaveAttribute('aria-selected', 'true');
  });

  await test.step('beside the editor the same list, the script open there too; its own search finds code; the menu gives a colour; a double-click adds a script; Remove', async () => {
    await expect(lib.locator('.cl-name')).toHaveText(['decrypt_xor', 'DelayCycles', 'muppo', '2nd pass']);
    await expect(item('muppo').locator('.cl-row')).toHaveAttribute('aria-expanded', 'true');
    const search = page.getByRole('textbox', { name: 'Search the library' });
    await search.fill('0x5a');
    await expect(lib.locator('.cl-name')).toHaveText(['decrypt_xor']);
    await expect(item('decrypt_xor')).toContainText('found in the code');
    await search.press('Escape');
    await expect(lib.locator('.cl-name')).toHaveCount(4);
    await item('DelayCycles').locator('.cl-row').click({ button: 'right' });
    await expect(page.getByRole('menuitem')).toContainText(['Add to the project', 'Copy the code', 'Colour', 'Show it in the folder', 'Remove from the library (to the Recycle Bin)']);
    // (the colours are ticked: the one it has)
    await page.getByRole('menuitem', { name: 'Colour', exact: true }).hover();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Red', exact: true })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitemcheckbox', { name: 'No colour', exact: true }).click();
    await expect.poll(() => first('DelayCycles.asm')).toBe('// mimir-script {"lang":"kickass"}');
    await expect(item('DelayCycles')).not.toHaveClass(/tinted/);
    await item('decrypt_xor').locator('.cl-row').dblclick();
    await expect(toast(page, /^"decrypt_xor" added from the library/)).toBeVisible();
    await expect(page.getByRole('option', { name: 'decrypt_xor' })).toHaveAttribute('aria-selected', 'true');
    await (await libScript(page, '2nd pass')).getByRole('button', { name: 'Remove 2nd pass from the library' }).click();
    await expect(lib.locator('.cl-name')).toHaveText(['decrypt_xor', 'DelayCycles', 'muppo']);
    await expect.poll(() => existsSync(join(folder, '2nd pass.asm'))).toBe(false);
  });
});

test('more ways to start a script: a command of the palette, a key of its own, and a run by itself before Build & Run on the built program', async ({ workDir, app, page }) => {
  // the program of the suggestions test: the 32 bytes at $0840 are EORed with $5a
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const crypted = [...TEXT].map(c => c.charCodeAt(0) ^ 0x5a);
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...crypted];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded crypt-demo.prg at $0801')).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  if (await overview.isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  const init = page.getByRole('region', { name: 'Init' });
  // EOR over the block: run on the program it decrypts it, run on the built program it encrypts it again
  const XOR = ['        ldx #31', 'loop:   lda $0840,x', '        eor #$5a', '        sta $0840,x', '        dex', '        bpl loop', '        rts'];

  await test.step('the script decrypts the block into the program', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(XOR.join('\n'));
    await page.keyboard.press('Control+Enter');
    await expect(toast(page, /It changed 32 bytes of the program in 1 place/)).toBeVisible();
  });

  await test.step('Init gives it a key and says it runs before Build & Run', async () => {
    await outTab(page, 'Init');
    await init.getByLabel('Key that runs the script').selectOption('Alt+3');
    await init.getByRole('checkbox', { name: 'Before Build & Run, on the built program' }).check();
    await expect(init).toContainText('What it changes then is in the program the emulator gets, not in the project or the exported source.');
  });

  await test.step('it is a command of the palette with its key, and the key runs it from the listing', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.keyboard.press('Control+Shift+p');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('textbox').fill('run the script');
    await expect(palette).toContainText('Run the script "script"');
    await expect(palette).toContainText('Alt+3');
    await page.keyboard.press('Escape');
    await listing(page).click();
    await page.keyboard.press('Alt+3');
    await expect(toast(page, /^script: Returned .* It changed 32 bytes of the program in 1 place/).last()).toBeVisible();
  });

  await test.step('Build & Run runs it on the built program: what the emulator gets has the block encrypted again, the project keeps it decrypted', async () => {
    // VICE itself is not started: a Windows program that ends at once stands in for it
    const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
    test.skip(!existsSync(standIn), 'needs where.exe');
    await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
    // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
    await fromBuildMenu(page, /^VICE/);
    await expect(toast(page, /^VICE /).last()).toBeVisible({ timeout: 120_000 });
    const log = await page.locator('.build-log').innerText();
    expect(log).toContain('> the script "script" ran on the built program: 32 bytes changed in 1 place');
    const dir = /is the built program with these changes, in (.+?); the project and its source are as they were/.exec(log);
    expect(dir, log.slice(-800)).toBeTruthy();
    const ran = [...readFileSync(join(dir![1], 'crypt-demo.prg'))];
    expect(ran.slice(0, 2)).toEqual([0x01, 0x08]);
    expect(ran.slice(2 + 0x0840 - 0x0801, 2 + 0x0840 - 0x0801 + 32)).toEqual(crypted);
    // the project still has the block as the script decrypted it: its change is in the program
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await outTab(page, 'In the program');
    await expect(page.getByRole('list', { name: 'Changed in the program' }).getByRole('listitem')).toHaveCount(1);
    await expect(page.locator('.scr-dump')).toContainText('48 45 4c 4c 4f');
  });
});

test('the JavaScript templates have a folder of their own: one is added with its settings shown, set there and run on the program', async ({ workDir, app, page }) => {
  // the program of the suggestions test: the 32 bytes at $0840 are EORed with $5a; sta $d020 is at $0828
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...[...TEXT].map(c => c.charCodeAt(0) ^ 0x5a)];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded crypt-demo.prg at $0801')).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  if (await overview.isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const settings = page.getByRole('region', { name: 'Settings' });
  const printed = page.getByLabel('What the run printed');
  const editor = page.locator('.scr-editor');
  const set = async (name: string, value: string) => { const f = settings.getByLabel(`Setting ${name}`, { exact: true }); await f.fill(value); await f.press('Enter'); };
  const runIt = async () => { await editor.locator('.view-lines').click(); await page.keyboard.press('Control+Enter'); await expect(page.locator('.scr-end')).toContainText('Ran to its end'); };

  await test.step('the dashboard has a folder of templates for JavaScript, closed until it is opened', async () => {
    await expect(page.getByRole('button', { name: 'JavaScript templates', exact: true })).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('list', { name: 'JavaScript templates' })).toHaveCount(0);
    // every one of them, in the alphabet's order (the dashboard's lists are)
    const js = (await templateFolder(page, 'JavaScript')).getByRole('listitem');
    await expect(js).toHaveCount(76);
    const titles = await js.locator('.scr-row-name').allTextContents();
    expect(titles).toEqual([...titles].sort(new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }).compare));
    for (const want of [/^XOR key byte/, /^Find text/, /^Find bytes/, /^Name a jump table/, /^Unpack RLE/, /^Read the disk/, /^Call a routine/, /^Unpack with Sindri/, /^Run in a C64/, /^Pack with Brokkr/, /^List the loader's files/, /^Export with a header and a file list/, /^Pack and start/, /^List the music and make \.sid files/, /^Print the notes a tune plays/, /^List the library and add the music/, /^List the blocks and mark a table of records/, /^Print the snapshot and change it/, /^List the scripts and use one as a library/, /^Make a disk of the program/, /^Make a tape of the program/, /^Make a cartridge of the program/, /^Make a cartridge of a standard structure/, /^List the cartridge/, /^Check the Assembler project/, /^Step through code/, /^Profile code/, /^Debug in a whole C64/, /^Ask the debugger/, /^Snapshots: tries from the same moment/, /^Show a screen/, /^Hex dump on the screen/, /^Try XOR keys in a window/, /^Sprites in a window/, /^Find bytes, with dialogs/, /^Sine table, for a script block/, /^Waveforms, for a script block/, /^Colour tables, for a script block/, /^Records sorted, for a script block/, /^Code written out, for a script block/, /^Sprite animation: spinning star/, /^Sprite animation: sprite dissolving/, /^Sprite animation: sprite inverted/, /^Char animation: water waves/, /^Char animation: chars inverted/, /^Bitmap animation: tunnel/, /^Bitmap animation: bitmap inverted/, /^Screen animation: plasma/]) expect(titles.some(x => want.test(x)), String(want)).toBe(true);
  });

  await test.step('XOR key byte is added as JavaScript with its settings shown; set, it decrypts the block into its scratchpad', async () => {
    await page.getByRole('button', { name: 'Add the template XOR key byte to the project' }).click();
    await expect(toast(page, '"xor_js" added from the JavaScript templates: set its settings (the Settings tab) and press Ctrl+Enter')).toBeVisible();
    await expect(page.getByLabel('Language')).toHaveText('JavaScript');
    await expect(settings.getByRole('row')).toHaveCount(4);
    await set('source', '0x0840');
    await set('length', '32');
    await set('key', '0x5a');
    await runIt();
    await outTab(page, 'Last run');
    await expect(printed).toHaveText('$0840-$085f EOR $5a -> ' + (await printed.innerText()).split('-> ')[1]);
    await outTab(page, 'Scratchpads');
    await page.getByRole('group', { name: 'Show as' }).getByRole('button', { name: 'Text' }).click();
    await expect(page.locator('.scr-dump')).toContainText(TEXT);
  });

  await test.step('Find bytes finds sta $d020, and Call a routine comes in safe mode', async () => {
    await page.getByRole('button', { name: 'Add the template Find bytes to the project' }).click();
    await expect(page.getByRole('option', { name: 'find_bytes' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await outTab(page, 'Last run');
    await expect(printed).toHaveText('$0828  8d 20 d0 \n1 place');
    await page.getByRole('button', { name: 'Add the template Call a routine to the project' }).click();
    await expect(toast(page, /^"call_many" added from the JavaScript templates: .* It is in safe mode/)).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Safe mode' })).toBeChecked();
  });

  await test.step('the editor\'s list has the same folders, no tabs: the JavaScript one open as on the dashboard, and kept so; the Assembler one opens beside it', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(page.locator('.scr-list').getByRole('tablist')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'JavaScript templates', exact: true })).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('list', { name: 'JavaScript templates', exact: true }).getByRole('listitem')).toHaveCount(76);
    await expect((await templateFolder(page, 'Assembler')).getByRole('listitem')).toHaveCount(6);
    await expect(page.getByRole('list', { name: 'JavaScript templates', exact: true }).getByRole('listitem')).toHaveCount(76);
  });
});
