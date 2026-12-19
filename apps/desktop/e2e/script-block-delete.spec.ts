/* A script block deleted in the Assembler (spec 10.7, Skriptblock → Ta bort): from its row in Scripts in the code (the
 * bin) and from the lens over it (✕ Delete…). Before anything goes, the dialog shows every line of code that names what
 * its lines define (not comments: another block's @in line is not one), each a click away, and asks; Cancel and a reference leave it, Delete
 * takes its lines out (the empty line between it and the next with them), and Ctrl+Z puts them back. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

const SOURCE = [
  'BasicUpstart2(start)',            // 1
  'start:',                          // 2
  '  ldx #0',                        // 3
  '  lda colors,x',                  // 4
  '  sta $d020',                     // 5
  '  ldy #colors_count',             // 6
  '  rts',                           // 7
  '',                                // 8
  '// @script colortable',           // 9
  '// @in  colors = [6, 14]',        // 10
  '// @out frames = colors',         // 11
  '// @out count  = colors_count',   // 12
  '// @generated 0a1b2c3d 4e5f6a7b - Mimir wrote the lines down to @endscript from the script: run the block again in place of changing them',
  '// @block table',                 // 14
  'colors:',                         // 15
  '        .byte $06, $0e',          // 16
  '// @end',                         // 17
  '.const colors_count = $01',       // 18
  '// @endscript',                   // 19
  '',                                // 20
  '// @script waveform',             // 21
  '// @in  count = colors_count * 2',// 22
  '// @out wave = sine',             // 23
  '// @endscript',                   // 24
  '',
].join('\n');

test('a script block deleted from Scripts in the code and from its lens: what names its tables shown first, asked; Cancel, a reference, Delete and Ctrl+Z', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'tables');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, SOURCE);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const dialog = (script: string) => page.getByRole('dialog', { name: `Delete the script block ${script}?` });
  const bin = (script: string, line: number) => page.getByRole('button', { name: `Delete the script block ${script} (main.asm line ${line})…` });
  // (the lens ✕ Delete… over the block whose @script is on `line`: the lenses in the order of their places, top first)
  const lens = async (nth: number) => {
    const all = page.locator('.scr-editor .codelens-decoration a', { hasText: 'Delete…' });
    await expect(all.first()).toBeVisible();
    const tops = await all.evaluateAll(els => els.map(e => e.getBoundingClientRect().top));
    const order = tops.map((t, i) => [t, i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    await all.nth(order[nth]).click();
  };

  await test.step('the bin in Scripts in the code: the block\'s lines and names, the two lines of code that name them (not the next block\'s @in), the question', async () => {
    // (Scripts in the code starts folded at the foot of the file list)
    const line = page.locator('.asm-list').getByRole('region', { name: 'Scripts in the code', exact: true }).getByRole('button', { name: 'Scripts in the code', exact: true });
    if ((await line.getAttribute('aria-expanded')) !== 'true') await line.click();
    await bin('colortable', 9).click();
    const d = dialog('colortable');
    await expect(d).toBeVisible();
    await expect(d).toContainText('main.asm lines 9–20: the block\'s head (@script, its inputs and outputs) and the lines its script wrote, which define colors, colors_count.');
    await expect(d.locator('.sec-sub')).toHaveText('2 references');
    const refs = d.getByRole('list', { name: 'References' }).getByRole('listitem');
    await expect(refs).toHaveCount(2);
    await expect(refs.nth(0)).toHaveText('main.asm:4lda colors,x');
    await expect(refs.nth(1)).toHaveText('main.asm:6ldy #colors_count');
    // (waveform's `// @in count = colors_count * 2` on line 22 is a comment: not listed)
    await expect(d).not.toContainText('main.asm:22');
    await expect(refs.nth(0).locator('mark')).toHaveText('colors');
    await expect(d.getByRole('status')).toHaveText('With the block gone, these 2 places name what is no more: the program does not assemble until they are changed.');
    await expect(d).toContainText('Are you sure you want to delete it?');
    await expect(d.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await shot(page, 'script-block-delete');
    // (Cancel: nothing goes)
    await d.getByRole('button', { name: 'Cancel' }).click();
    await expect(d).toBeHidden();
    expect(disk()).toBe(SOURCE);
  });

  await test.step('the lens over the block: the same dialog; a reference clicked goes to its line, and the block stays', async () => {
    await lens(0);
    const d = dialog('colortable');
    await expect(d).toBeVisible();
    await d.getByRole('button', { name: /^main\.asm:6/ }).click();
    await expect(d).toBeHidden();
    await expect(page.locator('.scr-editor .line-numbers.active-line-number').first()).toHaveText('6');
    expect(disk()).toBe(SOURCE);
  });

  await test.step('Delete: the block\'s lines and the empty line after it go; the toast says who still names its tables; Ctrl+Z puts it back', async () => {
    await bin('colortable', 9).click();
    await dialog('colortable').getByRole('button', { name: 'Delete' }).click();
    await expect(dialog('colortable')).toBeHidden();
    await expect.poll(disk).toBe(SOURCE.split('\n').filter((_, i) => i < 8 || i >= 20).join('\n'));
    await expect(toast(page, 'The script block colortable is deleted (main.asm lines 9–20): main.asm line 4, main.asm line 6 still name colors, colors_count. Ctrl+Z puts it back')).toBeVisible();
    await expect(bin('colortable', 9)).toHaveCount(0);
    await page.locator('.scr-editor .inputarea').focus();
    await page.keyboard.press('Control+z');
    await expect.poll(disk).toBe(SOURCE);
    await expect(bin('colortable', 9)).toBeVisible();
  });

  await test.step('a block nothing names (not run: its output\'s label), deleted from its lens at the end of the file', async () => {
    await lens(1);
    const d = dialog('waveform');
    await expect(d).toContainText('main.asm lines 21–25: the block\'s head (@script, its inputs and outputs), which define sine.');
    await expect(d.getByRole('status')).toHaveText('Nothing else in the sources names sine: the program does not miss it.');
    await expect(d.getByRole('list', { name: 'References' })).toHaveCount(0);
    await d.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(disk).toBe(SOURCE.split('\n').slice(0, 19).join('\n') + '\n');
    await expect(toast(page, 'The script block waveform is deleted (main.asm lines 21–25). Ctrl+Z puts it back')).toBeVisible();
  });
});
