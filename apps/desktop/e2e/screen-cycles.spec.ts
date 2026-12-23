/* The cycle view of the whole C64's screen (spec 10.7, Rastertid per cykel): Cycles, a switch of the screen's Views,
 * shows the whole frame, the blanks round the picture too, with each cycle of each raster line in the colour of what
 * the CPU did in it; the cycle under the pointer says what the CPU and the VIC did in it, as the VIC's timing chart has
 * it, and Ctrl+click on it goes to its instruction in the code. */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { asmRunsIn, listing, screenView, stubDialogs, toast, waitForListing } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
const vice = 'C:\\C64\\VICE';
const roms = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };

/** a raster interrupt on line 100 whose routine takes a few lines (the border white while it runs), a sprite on line
 *  140, and a main program that only jumps to itself */
const SOURCE = ['BasicUpstart2(start)', 'start:', '  sei', '  lda #$7f', '  sta $dc0d', '  lda $dc0d', '  lda #<irq', '  sta $0314', '  lda #>irq', '  sta $0315',
  '  lda #100', '  sta $d012', '  lda $d011', '  and #$7f', '  sta $d011', '  lda #1', '  sta $d01a',
  '  lda #140', '  sta $d001', '  lda #100', '  sta $d000', '  lda #1', '  sta $d015', '  cli',
  'loop:', '  jmp loop',
  'irq:', '  inc $d020', '  ldx #40', '!w:', '  dex', '  bne !w-', '  dec $d020', '  asl $d019', '  jmp $ea81', ''];
/** the line of the source (from 1) that has `text` */
const lineOf = (text: string) => SOURCE.findIndex(l => l.trim() === text) + 1;

test('the cycle view of the whole C64\'s screen: the whole frame with each cycle in the colour of what the CPU did, the cycle under the pointer said, Ctrl+click to its instruction', async ({ workDir: work, app, page }) => {
  test.setTimeout(180_000);
  test.skip(!process.env.C64_ROMS && !roms(), 'needs VICE\'s ROMs');
  const dir = join(work, 'cycles');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), SOURCE.join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'c64');
  await page.getByRole('button', { name: /^Debug/ }).click();
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 3', { timeout: 30_000 });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const img = screen.getByRole('img');
  await expect(img).toBeVisible();
  const cells = screen.getByRole('group', { name: /^Cycles of the frame/ });
  const said = screen.getByRole('group', { name: /^Cycle\. / });
  /** the middle of cycle `cycle` of raster line `line`, in the window: eight pixels a cycle from 96 pixels left of the
   *  picture, a line a pixel from 16 lines over it */
  const cellAt = async (line: number, cycle: number) => {
    const b = (await img.boundingBox())!, k = b.width / 384;
    return { x: b.x + (8 * cycle - 96 + 4) * k, y: b.y + (line - 16 + 0.5) * k };
  };
  const point = async (line: number, cycle: number) => { const p = await cellAt(line, cycle); await page.mouse.move(p.x, p.y); };

  await test.step('off at first: the picture alone; on, the whole frame is shown and no cycle is kept yet', async () => {
    expect(await screenView(screen, 'Cycle view')).toBe(false);
    await expect(cells).toHaveCount(0);
    await expect(screen.locator('.c64s-frame')).toHaveCount(0);
    const before = (await img.boundingBox())!;
    await screenView(screen, 'Cycle view', true);
    await expect(cells).toHaveAttribute('aria-label', /: none kept yet$/);
    await expect(screen.locator('.c64s-cyc-legend')).toHaveText('No cycle of the run is kept yet: step, or run on');
    // the frame is 504 × 312 where the picture is 384 × 272: the picture in it is smaller, the blanks round it
    const frame = (await screen.locator('.c64s-frame').boundingBox())!, pic = (await img.boundingBox())!, k = pic.width / 384;
    expect(pic.width).toBeLessThan(before.width);
    expect(Math.abs(frame.width - 504 * k)).toBeLessThan(1.5);
    expect(Math.abs(pic.x - frame.x - 96 * k)).toBeLessThan(1.5);
    const all = (await cells.boundingBox())!;
    expect([Math.abs(all.width - 504 * k) < 1.5, Math.abs(all.height - 312 * k) < 1.5, Math.abs(pic.y - all.y - 16 * k) < 1.5]).toEqual([true, true, true]);
    // (the frame is inside the screen's room, with its rows of numbers and of colours)
    const body = (await screen.locator('.c64s-body').boundingBox())!;
    expect(frame.x).toBeGreaterThanOrEqual(body.x - 0.5);
    expect(frame.y + frame.height).toBeLessThanOrEqual(body.y + body.height + 0.5);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kr.scriptScreen') ?? '{}').cycles)).toBe(true);
  });

  await test.step('a step: the instruction\'s cycles are kept, and the cycle under the pointer says it', async () => {
    const [, l0, c0] = /Stopped on raster line (\d+), cycle (\d+)/.exec((await screen.textContent()) ?? '')!;
    await page.getByRole('button', { name: /^Step/ }).click();
    await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 4');
    await expect(cells).toHaveAttribute('aria-label', /: main program 2 \(0%\)$/);
    // (sei at the place the beam was: its two cycles)
    await point(Number(l0), Number(c0));
    await expect(said).toHaveAttribute('aria-label', new RegExp(`^Cycle\\. Cycle: line ${l0}, cycle ${c0} \\(the timing chart's ${Number(c0) + 1} of 63\\) · CPU: sei at \\$080e \\(main\\.asm line 3\\): cycle 1 of 2, reads the opcode · VIC ϕ1: `.replace('$080e', '$080E')));
    await page.mouse.move(0, 0);
    await expect(said).toHaveCount(0);
  });

  await test.step('running: the frame\'s cycles by what the CPU did, the interrupt\'s routine on its lines', async () => {
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    // every cycle of the frame is one of them: the main program's, the routine's, the CPU stopped on the 25 bad
    // lines (the jmp's reads: all 43 cycles of each) and for the sprite, the seven cycles the interrupt is taken in
    await expect(cells).toHaveAttribute('aria-label', /: main program [\d,]+ \(\d+(\.\d)?%\), IRQ routine [\d,]+ \(\d+(\.\d)?%\), stopped: bad line [\d,]+ \(\d+(\.\d)?%\), stopped: sprites \d+ \(\d+(\.\d)?%\), interrupt taken 7 \(0%\)$/, { timeout: 15_000 });
    const label = (await cells.getAttribute('aria-label'))!;
    const n = (word: string) => Number(new RegExp(`${word} ([\\d,]+)`).exec(label)![1].replace(/,/g, ''));
    expect(n('main program') + n('IRQ routine') + n('stopped: bad line') + n('stopped: sprites') + 7).toBe(312 * 63);
    expect(n('stopped: bad line')).toBeGreaterThan(24 * 43 - 1);
    // (the routine: KERNAL's part and the program's 40 turns of dex and bne, some 300 cycles)
    expect(n('IRQ routine')).toBeGreaterThan(250);
    expect(n('IRQ routine')).toBeLessThan(600);
    await expect(screen.locator('.c64s-cyc-legend')).toHaveText(/^main [\d.]+%IRQ [\d.]+%bad line [\d.]+%sprites [\d.]+%taken 0%$/);
    // (the row of colours is as wide as the frame and all of it is in it)
    const legend = (await screen.locator('.c64s-cyc-legend').boundingBox())!, lastWord = (await screen.locator('.c64s-cyc-legend > span').last().boundingBox())!;
    expect(lastWord.x + lastWord.width).toBeLessThanOrEqual(legend.x + legend.width + 0.5);
    // the cells are drawn: in the left blank on line 102 the routine's amber, on a line far from it the main program's green
    const colour = (line: number, cycle: number) => cells.locator('canvas').evaluate((cv: HTMLCanvasElement, at) => { const d = cv.getContext('2d')!.getImageData(at[1], at[0], 1, 1).data; return [d[0], d[1], d[2], d[3] > 0]; }, [line, cycle]);
    // (a canvas keeps its colours multiplied by their alpha: a step of rounding either way)
    const near = (got: (number | boolean)[], want: number[]) => got[3] === true && want.every((v, i) => Math.abs((got[i] as number) - v) <= 4);
    expect(near(await colour(102, 30), [255, 176, 32])).toBe(true);
    expect(near(await colour(200, 5), [72, 208, 124])).toBe(true);
    await shot(page, '10d-c64-cycles');
    if (process.env.MIMIR_E2E_SHOTS) await screen.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, '10d-c64-cycles-screen.png') });
  });

  await test.step('stopped: a cycle of the routine said with its instruction, a cycle in the left blank with the sprite\'s fetch, a bad line\'s cycle with the screen\'s byte', async () => {
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    // the routine's loop on line 102, in the picture: dex or bne, in an IRQ's routine, from the source's line
    await point(102, 30);
    await expect(said).toHaveAttribute('aria-label', new RegExp(`^Cycle\\. Cycle: line 102, cycle 30 \\(the timing chart's 31 of 63\\)( · the frame before)? · CPU: (dex at \\$[0-9A-F]{4} \\(main\\.asm line ${lineOf('dex')}\\): cycle [12] of 2|bne \\$[0-9a-f]{4} at \\$[0-9A-F]{4} \\(main\\.asm line ${lineOf('bne !w-')}\\): cycle [123] of 3), [a-z' ,:]+, in an IRQ's routine · VIC ϕ1: g-access`));
    await expect(said).toHaveAttribute('aria-label', / · BA: high: the CPU runs · Ctrl\+click: show the instruction in the code$/);
    // (its box is beside the cell, the cell framed where the pointer is)
    const cell = (await said.boundingBox())!, at = await cellAt(102, 30);
    expect(Math.abs(cell.x + cell.width / 2 - at.x)).toBeLessThan(2);
    expect(Math.abs(cell.y + cell.height / 2 - at.y)).toBeLessThan(3);
    await expect(said.locator('.c64s-cyc-row').first()).toHaveText(/^Cycleline 102, cycle 30/);
    // (the box is whole inside the frame, also where its cycle is near the frame's right edge)
    const inFrame = async () => { const f = (await screen.locator('.c64s-frame').boundingBox())!, b = (await said.locator('.c64s-cyc-box').boundingBox())!; return b.x >= f.x - 0.5 && b.x + b.width <= f.x + f.width + 0.5 && b.width > 150; };
    expect(await inFrame()).toBe(true);
    await point(102, 61);
    await expect(said).toHaveAttribute('aria-label', /^Cycle\. Cycle: line 102, cycle 61 /);
    expect(await inFrame()).toBe(true);
    await point(102, 30);
    await expect(said).toHaveAttribute('aria-label', /^Cycle\. Cycle: line 102, cycle 30 /);
    // Ctrl+click: the instruction in the code
    const ins = /CPU: (dex|bne)/.exec((await said.getAttribute('aria-label'))!)![1];
    await page.keyboard.down('Control');
    await page.mouse.down(); await page.mouse.up();
    await page.keyboard.up('Control');
    await expect(page.locator('.scr-editor .line-numbers.active-line-number')).toHaveText(String(lineOf(ins === 'dex' ? 'dex' : 'bne !w-')));
    // left of the picture, in the blank: cycle 2 of a line, where sprite 4's pointer is read (no DMA: the CPU's half)
    await point(180, 2);
    await expect(said).toHaveAttribute('aria-label', /^Cycle\. Cycle: line 180, cycle 2 \(the timing chart's 3 of 63\)( · the frame before)? · CPU: jmp \$080e|^Cycle\. Cycle: line 180, cycle 2 /);
    await expect(said).toHaveAttribute('aria-label', / · VIC ϕ1: p-access: sprite 4's pointer at \$07FC is \$[0-9A-F]{2} · ϕ2: the CPU's · /);
    // the sprite's line: sprite 0's bytes fetched in cycles 57 and 58, right of the picture
    await point(150, 58);
    await expect(said).toHaveAttribute('aria-label', / · VIC ϕ1: s-access: sprite 0's second byte at \$[0-9A-F]{4} is \$[0-9A-F]{2} · ϕ2: s-access: sprite 0's third byte at \$[0-9A-F]{4} is \$[0-9A-F]{2} · /);
    await expect(said).toHaveAttribute('aria-label', / · BA: low for the sprites' fetches: the CPU stops at its next read/);
    // a bad line: the CPU stopped, the screen's byte and its colour read in the second half
    await point(59, 20);
    await expect(said).toHaveAttribute('aria-label', /CPU: stopped by the VIC \(BA is low\): it waits to go on with cycle \d of 3 of jmp \$[0-9a-f]{4} at \$[0-9A-F]{4} \(main\.asm line \d+\) · VIC ϕ1: g-access: the character's pixel row 0 at \$D[0-9A-F]{3} in the character ROM is \$[0-9A-F]{2} · ϕ2: c-access: the screen's byte at \$042E is \$[0-9A-F]{2}, its colour at \$D82E is \$[0-9A-F], into the line buffer's place 6 · /);
    await expect(said).toHaveAttribute('aria-label', / · BA: low for the bad line's fetches: the CPU stops at its next read · /);
    // cycle 13 of it (the chart's 14): the VIC's counters
    await point(59, 13);
    await expect(said).toHaveAttribute('aria-label', / · VIC: VC ← VCBASE \(\$028\), VMLI ← 0 · RC ← 0 \(a bad line\) · /);
    await shot(page, '10e-c64-cycle-said');
    if (process.env.MIMIR_E2E_SHOTS) await screen.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, '10e-c64-cycle-said-screen.png') });
    await page.mouse.move(0, 0);
  });

  await test.step('shown large too; off, the picture is alone again and as big as before', async () => {
    await screen.getByRole('button', { name: 'Show the screen large' }).click();
    const large = page.getByRole('dialog', { name: 'The C64 screen, large' });
    await expect(large.getByRole('group', { name: /^Cycles of the frame.*main program/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(large).toHaveCount(0);
    const small = (await img.boundingBox())!;
    await screenView(screen, 'Cycle view', false);
    await expect(cells).toHaveCount(0);
    await expect(screen.locator('.c64s-frame')).toHaveCount(0);
    expect((await img.boundingBox())!.width).toBeGreaterThan(small.width);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kr.scriptScreen') ?? '{}').cycles)).toBe(false);
  });
  await page.getByRole('button', { name: 'Stop' }).click();
  await asmRunsIn(page, 'memory');
});

test.describe('in the re-assembler\'s debugger', () => {
  test.use({ start: 'without' });

  /** 10 SYS2061: a border that counts, in a loop of its own
   *    080d inc $d020 / 0810 ldx #0 / 0812 dex / 0813 bne $0812 / 0815 jmp $080d */
  const PRG = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xee, 0x20, 0xd0, 0xa2, 0x00, 0xca, 0xd0, 0xfd, 0x4c, 0x0d, 0x08];

  test('the cycle view beside the listing: the frame\'s cycles while a loaded program runs in the whole C64, and Ctrl+click on a cycle shows its instruction in the listing', async ({ app, page, workDir }) => {
    test.setTimeout(120_000);
    test.skip(!process.env.C64_ROMS && !roms(), 'needs VICE\'s ROMs');
    const file = join(workDir, 'border.prg');
    writeFileSync(file, Uint8Array.from(PRG));
    await waitForListing(page);
    await stubDialogs(app, { open: [file] });
    await page.keyboard.press('Control+o');
    await expect(toast(page, 'Loaded border.prg at $0801')).toBeVisible();
    await waitForListing(page);
    const screen = page.getByRole('region', { name: 'C64 screen' });
    const img = screen.getByRole('img');
    const cells = screen.getByRole('group', { name: /^Cycles of the frame/ });
    const said = screen.getByRole('group', { name: /^Cycle\. / });
    const pcAdr = listing(page).locator('.row.at-pc .adr');
    await page.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ }).click();
    await expect(pcAdr).toHaveText('080d', { timeout: 30_000 });
    // (a window too narrow for the registers and the screen side by side has a tab for each)
    const tab = page.getByRole('tab', { name: 'C64 screen' });
    if (await tab.count()) await tab.click();
    expect(await screenView(screen, 'Cycle view')).toBe(false);
    await screenView(screen, 'Cycle view', true);
    await expect(cells).toHaveAttribute('aria-label', /: none kept yet$/);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    // the program's loop, the 25 bad lines, and (in the frames it comes in) the KERNAL's interrupt of the CIA's timer
    await expect(cells).toHaveAttribute('aria-label', /: main program [\d,]+ \(\d+(\.\d)?%\)(, IRQ routine [\d,]+ \(\d+(\.\d)?%\))?, stopped: bad line [\d,]+ \(\d+(\.\d)?%\)/, { timeout: 15_000 });
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    if (await tab.count()) await tab.click();
    await expect(cells).toBeVisible();
    // a cycle of the loop (a line where the interrupt's routine did not run): its instruction with its address
    const b = (await img.boundingBox())!, k = b.width / 384;
    let adr = '';
    for (const line of [200, 120, 240, 80]) {
      await page.mouse.move(b.x + (8 * 30 - 96 + 4) * k, b.y + (line - 16 + 0.5) * k);
      await expect(said).toHaveAttribute('aria-label', new RegExp(`^Cycle\\. Cycle: line ${line}, cycle 30 `));
      const m = /CPU: (?:dex|bne \$0812|inc \$d020|ldx #\$00|jmp \$080d) at \$(08[0-9A-F]{2})[^·]*?: cycle \d of \d/.exec((await said.getAttribute('aria-label'))!);
      if (m) { adr = m[1].toLowerCase(); break; }
    }
    expect(adr).toMatch(/^08(0d|1[0-5])$/);
    await expect(said).toHaveAttribute('aria-label', / · VIC ϕ1: g-access.* · BA: high: the CPU runs · Ctrl\+click: show the instruction in the code$/);
    await shot(page, 'reasm-cycles');
    await page.keyboard.down('Control');
    await page.mouse.down(); await page.mouse.up();
    await page.keyboard.up('Control');
    await expect(listing(page).locator('.row.cur .adr')).toHaveText(adr);
    await page.mouse.move(0, 0);
    await screenView(screen, 'Cycle view', false);
    await expect(cells).toHaveCount(0);
  });
});
