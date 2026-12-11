/* A block comment typed in the Assembler (spec 10.7, Blockkommentaren stängs av sig själv): `/*` gets its `*\/` with
 * the caret between, Backspace right after the `/*` takes both away, a `*\/` typed closes the comment there instead of
 * leaving the one put in; not in a line comment or a string, nor before a word. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stubDialogs } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

test('a block comment in the Assembler: /* typed gets its */ with the caret between, Backspace takes the pair, a */ typed closes it over the one put in, over lines too; not in a comment, a string or before a word; format assist lays the line out', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'bc');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart: rts\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const editor = page.locator('.scr-editor');
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  /** the file's last lines (the line the caret is in last) */
  const end = (n = 1) => disk().split('\n').slice(-n).join('\n');
  await editor.locator('.view-lines').click();
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Control+End');
  const kb = page.keyboard;

  await test.step('/* gets its */ after the caret, what is typed goes between, and a */ typed closes the comment over the one put in', async () => {
    await kb.type('lda #1 /*');
    await expect.poll(end).toBe('lda #1 /**/');
    await kb.type(' one');
    await expect.poll(end).toBe('lda #1 /* one*/');
    await shot(page, '98-block-comment');
    await kb.type(' */');
    await expect.poll(end).toBe('lda #1 /* one */');
    // (the caret after the comment: what is typed goes after it)
    await kb.type(' ');
    await expect.poll(end).toBe('lda #1 /* one */ ');
  });

  await test.step('Backspace right after the /* takes the * and the */ away together', async () => {
    await kb.press('Enter');
    await kb.type('sta $d020 /*');
    await expect.poll(end).toBe('sta $d020 /**/');
    await kb.press('Backspace');
    await expect.poll(end).toBe('sta $d020 /');
    await kb.type('/ border');
    await expect.poll(end).toBe('sta $d020 // border');
  });

  await test.step('over lines: Return in /**/ puts the */ on the next line, and a */ typed there closes it over the one put in', async () => {
    await kb.press('Enter');
    await kb.type('/*');
    await kb.press('Enter');
    await kb.type('a note');
    await kb.press('Enter');
    await expect.poll(() => end(3)).toBe('/*\na note\n*/');
    await kb.type('*/');
    await expect.poll(() => end(3)).toBe('/*\na note\n*/');
  });

  await test.step('in a line comment, in a string and before a word /* is only typed', async () => {
    await kb.press('Enter');
    await kb.type('// a /*');
    await expect.poll(end).toBe('// a /*');
    await kb.press('Enter');
    await kb.type('.text "/*"');
    await expect.poll(end).toBe('.text "/*"');
    await kb.press('Enter');
    await kb.type('nop');
    await kb.press('Home');
    await kb.type('/*');
    await expect.poll(end).toBe('/*nop');
    await kb.press('End');
    await kb.type('*/');
    await expect.poll(end).toBe('/*nop*/');
  });

  await test.step('with format assist on, the line with the comment is laid out as Return leaves it', async () => {
    await page.locator('.asm-toolbar').getByRole('button', { name: 'Format assist', exact: true }).click();
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await kb.press('Control+End');
    await kb.press('Enter');
    await kb.type('inc $d021 /* flash');
    await expect.poll(end).toMatch(/inc \$d021 \/\* flash\*\/$/);
    await kb.press('End');
    await kb.press('Enter');
    // (the comment at the comment column; the new line at the code column)
    await expect.poll(() => end(2).replace(/\n[ \t]*$/, '')).toBe(`${'        inc $d021'.padEnd(40)}/* flash*/`);
  });

  // the program assembles with them all (no comment left open, no */ outside one)
  await expect(page.locator('.scr-check')).toContainText('Ready');
});
