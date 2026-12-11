/* Comment blocks in an Assembler project (spec 10.7, Kommentarsblock): Insert block's kind Comment puts a framed
 * comment above the caret's line, made from a template (a routine's with its label and the date it is made, a file's
 * header, a macro's in a block comment …); Design… changes a template's frame and fields and keeps it as one of the
 * user's own, for every project. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { statusBar, stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
const two = (n: number) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

const SOURCE = [
  'BasicUpstart2(start)',
  'start:  jsr clear_screen',
  '        rts',
  'clear_screen:',
  '        lda #$20',
  '        rts',
  '',
].join('\n');

/** an Assembler project of the folder `name` with main.asm `text`: its editor, the Insert block dialog, the file on disk */
async function open(page: Page, app: Parameters<typeof stubDialogs>[0], work: string, name: string, text: string) {
  const dir = join(work, name);
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), text);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const editor = page.locator('.scr-editor');
  return {
    editor, insert: page.getByRole('dialog', { name: 'Insert block' }),
    disk: () => readFileSync(join(dir, 'main.asm'), 'utf8'),
    /** the caret on a line of the source */
    goLine: async (n: number) => {
      await editor.locator('.view-lines').click();
      await expect(editor.locator('.inputarea')).toBeFocused();
      await page.keyboard.press('Control+Home');
      for (let i = 1; i < n; i++) await page.keyboard.press('ArrowDown');
    },
  };
}

test('a comment block in the Assembler: Insert block → Comment writes a routine\'s frame with its label and today\'s date above the caret\'s line, one undo step', async ({ workDir: work, app, page }) => {
  const { editor, insert, disk, goLine } = await open(page, app, work, 'cmt', SOURCE);
  await expect(page.locator('.scr-check')).toContainText('Ready');

  await test.step('the kind Comment: the templates, the routine\'s with the label of the caret\'s line and the date filled in', async () => {
    await goLine(4);
    await page.getByRole('button', { name: 'Insert block' }).click();
    await insert.getByRole('radio', { name: 'Comment' }).click();
    await expect(insert.getByRole('radio', { name: 'Comment' })).toHaveAttribute('aria-checked', 'true');
    const list = insert.getByRole('listbox', { name: 'Templates' });
    for (const t of ['Routine', 'File header', 'Macro', 'Interrupt (IRQ)', 'Data table', 'Section', 'Note']) await expect(list.getByRole('option', { name: new RegExp(`^${t.replace(/[()]/g, '\\$&')}`) })).toBeVisible();
    await expect(list.getByRole('option', { name: /^Routine/ })).toHaveAttribute('aria-selected', 'true');
    await expect(insert.getByLabel('Name', { exact: true })).toHaveValue('clear_screen');
    await expect(insert.getByLabel('Created', { exact: true })).toHaveValue(today());
    await insert.getByLabel('Description', { exact: true }).fill('Fills the screen with spaces, all 1000 characters of it, so that the next screen starts on an empty one');
    await insert.getByLabel('Parameters', { exact: true }).fill('none');
    await insert.getByLabel('Clobbers', { exact: true }).fill('A');
    const pre = insert.getByLabel('The lines');
    await expect(pre).toContainText('// clear_screen');
    await expect(pre).toContainText('// Description: Fills the screen with spaces, all 1000\n//              characters of it, so that the next screen starts\n//              on an empty one\n');
    await shot(page, '99-comment-block');
  });

  await test.step('Insert: the lines above the label, an empty line before them, the program as it was', async () => {
    await insert.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(insert).toBeHidden();
    await expect(toast(page, 'Inserted the comment block (Routine)')).toBeVisible();
    const rule = (c: string) => `//${c.repeat(62)}`;
    await expect.poll(disk).toContain([
      '        rts', '', rule('='), '// clear_screen', rule('-'),
      '// Description: Fills the screen with spaces, all 1000',
      '//              characters of it, so that the next screen starts',
      '//              on an empty one',
      '// Parameters:  none', '// Returns:', '// Clobbers:    A', `// Created:     ${today()}`, rule('='), 'clear_screen:', '',
    ].join('\n'));
    await expect(page.locator('.scr-check')).toContainText('Ready');
    // the caret on the label the block is for
    await page.keyboard.type('x');
    await expect.poll(disk).toContain('\nxclear_screen:');
    await page.keyboard.press('Control+z');
    await expect.poll(disk).toContain('\nclear_screen:');
    // one undo step takes the block away
    await page.keyboard.press('Control+z');
    await expect.poll(disk).toBe(SOURCE);
  });

  await test.step('the editor\'s menu and the palette start at the kind Comment; a section with its title in the middle', async () => {
    await goLine(2);
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command' });
    await q.fill('Insert a comment block');
    await q.press('Enter');
    await expect(insert.getByRole('radio', { name: 'Comment' })).toHaveAttribute('aria-checked', 'true');
    // (the template used last is kept: the routine's, its name the label of the caret's line)
    await expect(insert.getByLabel('Name', { exact: true })).toHaveValue('start');
    await insert.getByRole('option', { name: /^Section/ }).click();
    await insert.getByLabel('Title', { exact: true }).fill('Start');
    await insert.getByLabel('Title', { exact: true }).press('Enter');
    await expect(insert).toBeHidden();
    await expect.poll(disk).toContain(`BasicUpstart2(start)\n\n//${'='.repeat(62)}\n//${' '.repeat(29)}Start\n//${'='.repeat(62)}\nstart:  jsr clear_screen\n`);
    await expect(editor).toBeVisible();
  });
});

test('a comment block of the user\'s own design: Design… changes the frame and the fields, kept as a template for the next time', async ({ workDir: work, app, page }) => {
  const { insert, disk, goLine } = await open(page, app, work, 'own', SOURCE);

  await test.step('Design… on the note: a copy with another frame, a field of the date and time made, saved as the user\'s own', async () => {
    await goLine(4);
    await page.getByRole('button', { name: 'Insert block' }).click();
    await insert.getByRole('radio', { name: 'Comment' }).click();
    await insert.getByRole('option', { name: /^Note/ }).click();
    await insert.getByRole('button', { name: 'Design…' }).click();
    const design = insert.getByRole('group', { name: 'Design' });
    await expect(design.getByLabel('Template name')).toHaveValue('Note (mine)');
    await design.getByLabel('Template name').fill('Change log');
    await design.getByLabel('Width').fill('40');
    await design.getByLabel('At the top: filled with').fill('~');
    await design.getByLabel('At the bottom: filled with').fill('~');
    await design.getByLabel('Each line starts with').fill(' # ');
    await design.getByLabel('Each line ends with').fill('');
    await design.getByLabel('Title text').fill('CHANGES');
    await design.getByRole('button', { name: 'Remove field 3' }).click();
    await design.getByRole('button', { name: 'Add a field' }).click();
    await design.getByLabel('Field 3 label').fill('Changed');
    await design.getByLabel('Field 3 filled with').selectOption({ label: 'Date and time made' });
    await design.getByRole('button', { name: 'Move field 3 up' }).click();
    await design.getByLabel('An empty field').selectOption('keep');
    const pre = insert.getByLabel('The lines');
    await expect(pre).toContainText(`/*${'~'.repeat(38)}`);
    await expect(pre).toContainText(' # CHANGES');
    await expect(design.getByLabel('About')).toHaveValue('Made from the template Note');
    await shot(page, '99-comment-block-designer');
    // a frame too narrow is said, and not saved
    await design.getByLabel('Width').fill('16');
    await expect(design.getByRole('alert')).toContainText('leaves');
    await expect(design.getByRole('button', { name: 'Save as a new template' })).toBeDisabled();
    await design.getByLabel('Width').fill('40');
    await design.getByRole('button', { name: 'Save as a new template' }).click();
    await expect(design).toBeHidden();
    await expect(insert.getByRole('option', { name: /^Change log · yours/ })).toHaveAttribute('aria-selected', 'true');
    await expect(insert.getByRole('option', { name: /^Change log · yours/ })).toBeInViewport();
    await insert.getByLabel('Text', { exact: true }).fill('The screen is cleared with spaces now');
    await expect(insert.getByLabel('Changed', { exact: true })).toHaveValue(new RegExp(`^${today()} \\d\\d:\\d\\d$`));
    await expect(insert.getByLabel('By', { exact: true })).toHaveValue('');
    await insert.getByLabel('By', { exact: true }).fill('Ada');
    await shot(page, '99-comment-block-design');
    await insert.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(insert).toBeHidden();
    await expect.poll(disk).toMatch(new RegExp([
      `/\\*${'~'.repeat(38)}`, ' # CHANGES', ' # The screen is cleared with spaces now', ` # Changed: ${today()} \\d\\d:\\d\\d`, ' # By:      Ada', ` ${'~'.repeat(37)}\\*/`, 'clear_screen:',
    ].join('\\n')));
    await expect(page.locator('.scr-check')).toContainText('Ready');
  });

  await test.step('kept by the app: the template, the user\'s name and the template used last', async () => {
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kr.commentBlocks') ?? 'null'));
    expect(saved.own.map((t: { name: string }) => t.name)).toEqual(['Change log']);
    expect(saved.author).toBe('Ada');
    expect(saved.last).toBe(saved.own[0].id);
  });
});

test('a comment block in a 64tass project: the macro\'s block comment is .comment … .endc, the label a 64tass one, the user\'s own template kept by the app', async ({ workDir: work, app, page }) => {
  // (a template of the user's own and their name, as the app keeps them)
  await page.evaluate(() => localStorage.setItem('kr.commentBlocks', JSON.stringify({
    own: [{ id: 'own-log', name: 'Change log', comment: 'block', width: 40, top: { start: '', fill: '~', end: '' }, bottom: { start: ' ', fill: '~', end: '' }, left: ' # ', title: 'left', titleFrom: 'typed', titleText: 'CHANGES', fields: [{ label: '', kind: 'lines' }, { label: 'By', kind: 'author' }] }],
    author: 'Ada', last: 'own-log',
  })));
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  const { insert, disk, goLine } = await open(page, app, work, 'tass', '; a 64tass source\n        * = $1000\nstart   rts\nwait    .macro\n        nop\n        .endm\n');
  await expect(statusBar(page)).toContainText('64tass');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await goLine(4);
  await page.getByRole('button', { name: 'Insert block' }).click();
  await insert.getByRole('radio', { name: 'Comment' }).click();
  // (the user's own template is there, the last one used chosen, their name filled in)
  await expect(insert.getByRole('option', { name: /^Change log · yours/ })).toHaveAttribute('aria-selected', 'true');
  await expect(insert.getByLabel('By', { exact: true })).toHaveValue('Ada');
  await expect(insert.getByLabel('The lines')).toContainText(`.comment\n${'~'.repeat(40)}\n # CHANGES`);
  await insert.getByRole('option', { name: /^Macro/ }).click();
  await expect(insert.getByLabel('Name', { exact: true })).toHaveValue('wait');
  await insert.getByLabel('Description', { exact: true }).fill('Waits a while .endc');
  await insert.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(insert).toBeHidden();
  await expect.poll(disk).toContain(['start   rts', '', '.comment', ' * wait', ' *', ';* Description: Waits a while .endc', ' * Parameters:', ' * Example:', ` * Created:     ${today()}`, '.endc', 'wait    .macro'].join('\n'));
  await expect(page.locator('.scr-check')).toContainText('Ready');
});
