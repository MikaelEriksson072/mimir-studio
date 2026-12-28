/* Insert block's Insert at… (spec 10.7): the window of Move… for a block that is not in the program yet, for every kind
 * that Move… moves: in the middle of code, where the rest of the program stays as it is; graphics a script makes, from
 * Sprites and from the kind Script; Escape and Back give Insert block back as it was. (Its map and registers are
 * move-gfx.spec.ts's, music move-music.spec.ts's.) */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { pickScript, stubDialogs } from './helpers';

test.use({ start: 'none' });

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

const SOURCE = [
  'BasicUpstart2(start)',
  '* = $0810 "Program"',
  'start:  lda #$80',
  '        sta $07f8',
  '        inc $d020',
  '        jmp start',
  'last:   .byte 1, 2, 3',
  '',
].join('\n');

test('Insert at…: a block of graphics put in the middle of code at a place chosen in the map, the code where it was; an animation; the kind Script; Escape and Back', async ({ workDir: work, app, page }) => {
  test.setTimeout(150_000);
  const dir = join(work, 'at');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, SOURCE);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  const check = page.locator('.scr-check');
  await expect(check).toContainText('Ready');
  const disk = () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const insert = page.getByRole('dialog', { name: 'Insert block' });
  const at = (name: string) => page.getByRole('dialog', { name: `Insert the ${name} at…` });
  const begins = (d: ReturnType<typeof at>) => d.getByRole('textbox', { name: 'Begins at' });
  const undo = async () => { await page.locator('.scr-editor .inputarea').focus(); await page.keyboard.press('Control+z'); };
  /** Insert block with the caret on line `n` */
  const onLine = async (n: number) => {
    await page.locator('.scr-editor .inputarea').focus();
    await page.keyboard.press('Control+Home');
    for (let i = 1; i < n; i++) await page.keyboard.press('ArrowDown');
    await page.getByRole('button', { name: 'Insert block' }).click();
    await expect(insert).toBeVisible();
  };
  const kind = async (name: string) => { await insert.getByRole('radio', { name, exact: true }).click(); await insert.getByRole('radio', { name: 'Empty .byte lines to fill in' }).check(); };

  await test.step('data has its address in a field still, and no map', async () => {
    await onLine(5);
    await insert.getByRole('radio', { name: 'Data', exact: true }).click();
    await expect(insert.getByRole('radio', { name: 'At', exact: true })).toBeVisible();
    await expect(insert.getByRole('button', { name: 'Insert at…' })).toHaveCount(0);
  });
  await test.step('sprites: Escape closes the window of the place alone, and Insert block is as it was', async () => {
    await kind('Sprites');
    await insert.getByLabel('Name', { exact: true }).fill('ship');
    await insert.getByRole('button', { name: 'Insert at…' }).click();
    const w = at('sprites ship');
    await expect(w.getByLabel('What changes')).toContainText('What comes after the block stays at $0815');
    await shot(page, 'insert-at-sprite');
    // a place the VIC cannot show them from, and one that is taken
    await begins(w).fill('$1000');
    await expect(w.getByRole('status', { name: 'What the place is' })).toContainText('character ROM');
    await expect(w.getByRole('button', { name: 'Insert', exact: true })).toBeDisabled();
    await begins(w).fill('$0800');
    await expect(w.getByRole('status', { name: 'What the place is' })).toContainText('would lie over');
    await page.keyboard.press('Escape');
    await expect(w).toBeHidden();
    await expect(insert).toBeVisible();
    await expect(insert.getByLabel('Name', { exact: true })).toHaveValue('ship');
    await expect(insert.getByRole('button', { name: 'Insert at…' })).toBeFocused();
  });
  await test.step('they go in above the line, the code after them where it was', async () => {
    await insert.getByRole('button', { name: 'Insert at…' }).click();
    const w = at('sprites ship');
    await begins(w).fill('$2000');
    // ($80 in $07f8 is $2000: the program shows them there)
    await expect(w.getByLabel('What changes')).not.toContainText('No line of the program was found');
    await w.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(insert).toBeHidden();
    await expect.poll(disk).toContain('* = $0815 // what comes after the block stays where it was');
    expect(disk()).toContain('        * = $2000 "ship"\n// @block sprite');
    expect(disk()).toMatch(/sta \$07f8\n\n {8}\* = \$2000/);
    await expect(check).toContainText('Ready');
    await undo();
    await expect.poll(disk).toBe(SOURCE);
  });
  for (const [name, label, to] of [['Charset', 'charset', '$3800'], ['Bitmap', 'bitmap', '$6000'], ['Screen', 'screen', '$0c00']] as const) {
    await test.step(`${label}: a place too`, async () => {
      await onLine(5);
      await kind(name);
      await insert.getByRole('button', { name: 'Insert at…' }).click();
      const w = at(label);
      await begins(w).fill(to);
      await w.getByRole('button', { name: 'Insert', exact: true }).click();
      await expect.poll(disk).toContain(`* = ${to}`);
      expect(disk()).toContain('* = $0815');
      await expect(check).toContainText('Ready');
      await undo();
      await expect.poll(disk).toBe(SOURCE);
    });
  }
  await test.step('an animation: as many bytes as its script makes, and it runs again there', async () => {
    await onLine(5);
    await kind('Sprites');
    const made = insert.getByRole('group', { name: 'Made by a script' });
    await pickScript(made.getByRole('button', { name: 'Script', exact: true }), 'Sprite animation: spinning star · JavaScript');
    await made.getByRole('textbox', { name: 'Input frames' }).fill('4');
    await expect(insert.getByRole('status', { name: 'The preview' })).toContainText('It makes 4 frames', { timeout: 15_000 });
    await insert.getByRole('button', { name: 'Insert at…' }).click();
    const w = page.getByRole('dialog', { name: /^Insert the sprites.* at…$/ });
    await expect(w).toContainText('take 256 B');
    await begins(w).fill('$4000');
    await shot(page, 'insert-at-animation');
    await w.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect.poll(disk, { timeout: 20_000 }).toMatch(/\* = \$4000[^\n]*\n\/\/ @script anim_star\n[\s\S]*\/\/ @endscript\n[\s\S]*\* = \$0815/);
    await expect(check).toContainText('Ready');
    await undo();
    await expect.poll(disk).toBe(SOURCE);
  });
  await test.step('a sprite of a file that a script turns round: what it makes is at the address, the one it was given after it', async () => {
    const drawn = join(work, 'arrow.bin');
    writeFileSync(drawn, new Uint8Array(64).map((_, i) => (i < 63 ? (i * 7) & 0xff : 0)));
    await onLine(5);
    await insert.getByRole('radio', { name: 'Sprites', exact: true }).click();
    await stubDialogs(app, { open: [drawn] });
    await insert.getByRole('radio', { name: 'From a file…' }).check();
    await insert.getByLabel('Name', { exact: true }).fill('arrow');
    const made = insert.getByRole('group', { name: 'Made by a script' });
    await pickScript(made.getByRole('button', { name: 'Script', exact: true }), 'Sprite animation: sprite turned round · JavaScript');
    await made.getByRole('textbox', { name: 'Input frames' }).fill('4');
    await expect(insert.getByRole('status', { name: 'The preview' })).toContainText('It makes 4 frames', { timeout: 15_000 });
    await insert.getByRole('button', { name: 'Insert at…' }).click();
    const w = at('sprites arrow');
    await begins(w).fill('$4000');
    await w.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect.poll(disk, { timeout: 20_000 }).toMatch(/\* = \$4000[^\n]*\n\/\/ @script anim_rotate\n\/\/ @in +source +=? ?arrow_base\n[\s\S]*\/\/ @endscript\n\n[\s\S]*arrow_base:[\s\S]*\* = \$0815/);
    await expect(check).toContainText('Ready');
    await undo();
    await expect.poll(disk).toBe(SOURCE);
  });
  await test.step('the kind Script: the script is run, its graphics get a place, Move… is there after', async () => {
    await onLine(5);
    await insert.getByRole('radio', { name: 'Script', exact: true }).click();
    await pickScript(insert.getByLabel('Script', { exact: true }), 'Sprite animation: spinning star · JavaScript');
    await insert.getByRole('button', { name: 'Insert at…' }).click();
    const w = page.getByRole('dialog', { name: /^Insert the sprites.* at…$/ });
    await begins(w).fill('$c000');
    await expect(w.getByLabel('What changes')).toContainText('$c000');
    await shot(page, 'insert-at-script');
    await w.getByRole('button', { name: 'Back' }).click();
    await expect(insert).toBeVisible();
    await insert.getByRole('button', { name: 'Insert at…' }).click();
    await begins(w).fill('$c000');
    await w.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(insert).toBeHidden();
    await expect.poll(disk, { timeout: 20_000 }).toMatch(/\* = \$c000\n\/\/ @script anim_star2\n[\s\S]*\/\/ @endscript\n {8}\* = \$0815/);
    await expect(check).toContainText('Ready');
    await expect(page.locator('.scr-editor .codelens-decoration a', { hasText: 'Move…' })).toHaveCount(1);
    await undo();
    await expect.poll(disk).toBe(SOURCE);
  });
  await test.step('a program that does not assemble: it goes in at the address, and that is said', async () => {
    await page.locator('.scr-editor .inputarea').focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('        jmp nowhere');
    await expect(check).not.toContainText('Ready');
    await onLine(5);
    await kind('Sprites');
    await insert.getByRole('button', { name: 'Insert at…' }).click();
    const w = page.getByRole('dialog', { name: /^Insert the sprites.* at…$/ });
    await expect(w.getByLabel('What changes')).toContainText('The program does not assemble as it is now');
    await w.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect.poll(disk).toContain('// @block sprite');
  });
});
