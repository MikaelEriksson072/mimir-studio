/* Scripts in series in a script block of an Assembler project (spec 10.7, Skript i serie): a block calls several
 * scripts one after the other, each going on with what the ones before it gave (`// @then name`, and `// @in input <-
 * output` for what it takes), and writes what the last one gives. The block's dialog puts a script after another and
 * says what each input takes; the Inspector's Script of a block of graphics has Then under the script's inputs. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

/** a script of the library that goes on with a table: each value so many times, and what a script before it was given
 *  as its `high` (a number taken from an input of an earlier script) */
const STRETCH = [
  '// @about Each value of a table so many times',
  '// @in  source: byte[]        // the table to go on with',
  '// @in  times:  byte = 2      // each value so many times',
  '// @in  high:   byte = 0      // the highest value the table may hold',
  '// @out table:  byte[]        // the table, stretched',
  '// @out length: number        // how many values it has',
  'const { source, times, high } = block.inputs;',
  'const table = source.flatMap(v => Array(times).fill(Math.min(v, high)));',
  'block.output("table", table);',
  'block.output("length", table.length);',
  'print(source.length + " values made " + table.length + ", none over " + high);',
  '',
].join('\n');

test('scripts in series in a script block: Then puts a script after another in the block\'s dialog, its inputs take what the ones before it gave, the block writes what the last one gives; Run again runs them all, Edit… takes one out', async ({ workDir: work, userData, app, page }) => {
  const dir = join(work, 'series');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\n.const STEPS = 4\nstart:  rts\n');
  mkdirSync(join(userData, 'library', 'Scripts'), { recursive: true });
  writeFileSync(join(userData, 'library', 'Scripts', 'stretch.js'), STRETCH);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const editor = page.locator('.scr-editor'), insert = page.getByRole('dialog', { name: 'Insert block' }), own = page.getByRole('dialog', { name: 'Script block' });
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  /** the source with each run of spaces as one (the head's columns are as wide as its longest name) */
  const flat = () => disk().replace(/ +/g, ' ');
  const lens = (name: string | RegExp) => editor.locator('.codelens-decoration a', { hasText: name });

  await test.step('a script, then another: the second one\'s table input takes the first one\'s table, its high the first one\'s input', async () => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.getByRole('button', { name: 'Insert block' }).click();
    await insert.getByRole('radio', { name: 'Script' }).click();
    await insert.getByLabel('Script', { exact: true }).selectOption({ label: 'Sine table, for a script block · JavaScript' });
    await insert.getByLabel('Input count', { exact: true }).fill('STEPS');
    await insert.getByLabel('Input high', { exact: true }).fill('100');
    await expect(insert.getByLabel('Label of sine')).toHaveValue('sine');
    // the series' list has the scripts of the library and the templates
    const more = insert.getByLabel('Then another', { exact: true });
    await expect(more.locator('option').first()).toHaveText('Another script goes on with what table_sine gives…');
    await more.selectOption({ label: 'stretch · JavaScript' });
    const step = insert.getByRole('group', { name: 'Step 2 of the series' });
    await expect(step.getByLabel('Then 2', { exact: true })).toHaveValue('stretch');
    await expect(step).toContainText('Each value of a table so many times');
    // what it takes: the table the script before it gives, and the number of the same name that one was given
    await expect(step.getByLabel('Input source of stretch takes')).toHaveValue('sine');
    await expect(step.getByLabel('Input source of stretch reads')).toContainText('given by table_sine (byte[count])');
    await expect(step.getByLabel('Input high of stretch takes')).toHaveValue('high');
    await expect(step.getByLabel('Input high of stretch reads')).toContainText('as given to table_sine (byte)');
    await expect(step.getByLabel('Input times of stretch takes')).toHaveValue('');
    await expect(step.getByLabel('Input times of stretch', { exact: true })).toHaveAttribute('placeholder', '2');
    // (an input that takes has no field of its own; a list offers only what fits its type)
    await expect(step.getByLabel('Input source of stretch', { exact: true })).toHaveCount(0);
    await expect(step.getByLabel('Input source of stretch takes').locator('option')).toHaveText(['A value of its own', '← sine of table_sine · byte[count]']);
    // the outputs are the last script's
    const outputs = insert.getByRole('table', { name: 'Outputs', exact: true });
    await expect(outputs).toContainText('Outputs of stretch');
    await expect(insert.getByLabel('Label of table')).toHaveValue('table');
    await expect(insert.getByLabel('Label of length')).toHaveValue('length');
    await expect(insert.getByLabel('Label of sine')).toHaveCount(0);
    await shot(page, 'script-series-dialog');
  });

  await test.step('Try it runs them one after the other; Run and insert writes the series and the last script\'s table', async () => {
    await step2(insert).getByLabel('Input times of stretch', { exact: true }).fill('3');
    await insert.getByRole('button', { name: 'Try it' }).click();
    // sine of 4 values from 0 to 100: 50, 100, 50, 0; each three times
    await expect(insert.getByLabel('The lines')).toContainText('.byte $32, $32, $32, $64, $64, $64, $32, $32\n        .byte $32, $00, $00, $00');
    await expect(insert.getByLabel('The script printed')).toHaveText('table_sine: 4 values from 0 to 100\nstretch: 4 values made 12, none over 100');
    expect(disk()).not.toContain('@script');
    await insert.getByRole('button', { name: 'Run and insert' }).click();
    await expect(insert).toBeHidden();
    await expect(toast(page, /Inserted the script block table_sine → stretch: table \(12 bytes\), length/)).toBeVisible();
    await expect.poll(disk).toContain([
      '// @script table_sine', '// @in  count  = STEPS', '// @in  high   = 100', '// @then stretch', '// @in  source <- sine', '// @in  times  = 3', '// @in  high   <- high', '// @out table  = table', '// @out length = length',
    ].join('\n'));
    expect(disk()).toContain('        .byte $32, $32, $32, $64, $64, $64, $32, $32\n        .byte $32, $00, $00, $00\n');
    // (what the first script gave is not in the source: the block writes the last one's)
    expect(disk()).not.toContain('sine:');
    await expect(lens('as its scripts and their inputs make it')).toBeVisible();
  });

  await test.step('the constant the first script reads is changed: the block is not as its scripts make it, Run again runs both', async () => {
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('2');
    await expect.poll(disk).toContain('.const STEPS = 2\n');
    await expect(lens('a script or an input has changed: run it again')).toHaveCount(1);
    await lens('Run again').click();
    await expect(toast(page, /Updated the script block table_sine → stretch: table \(6 bytes\)/)).toBeVisible();
    await expect.poll(disk).toContain('        .byte $32, $32, $32, $32, $32, $32\n');
  });

  await test.step('Scripts in the code names the scripts in the order they run', async () => {
    const dock = page.locator('.asm-list').getByRole('region', { name: 'Scripts in the code', exact: true });
    await dock.getByRole('button', { name: 'Scripts in the code', exact: true }).click();
    const row = dock.getByRole('list', { name: 'The script blocks' }).getByRole('listitem').first();
    await expect(row).toContainText('table_sine → stretch');
    await expect(row.getByRole('button', { name: /^table_sine → stretch, main\.asm line \d+: up to date/ })).toHaveAttribute('title', /@then stretch\n@in  source <- sine\n@in  high <- high\n@in  times = 3/);
  });

  await test.step('Edit… has the series as the source has it; an input given a value of its own, and one that takes what does not fit is refused', async () => {
    await lens('Edit…').click();
    const step = step2(own);
    await expect(own.getByLabel('Script', { exact: true })).toHaveValue('table_sine');
    await expect(step.getByLabel('Then 2', { exact: true })).toHaveValue('stretch');
    await expect(step.getByLabel('Input source of stretch takes')).toHaveValue('sine');
    await expect(step.getByLabel('Input times of stretch', { exact: true })).toHaveValue('3');
    // high a value of its own: 40 cuts the wave's top
    await step.getByLabel('Input high of stretch takes').selectOption('');
    await step.getByLabel('Input high of stretch', { exact: true }).fill('40');
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect.poll(disk).toContain('// @in  high   = 40\n');
    expect(disk()).toContain('        .byte $28, $28, $28, $28, $28, $28\n');
    // a script that takes nothing from the ones before it is no series: the block says so and does not run
    await lens('Edit…').click();
    await step2(own).getByLabel('Input source of stretch takes').selectOption('');
    await expect(own.getByText('the script "stretch" takes nothing of what the scripts before it give')).toBeVisible();
    await expect(own.getByRole('button', { name: 'Run and update' })).toBeDisabled();
    await shot(page, 'script-series-problem');
  });

  await test.step('a script taken out of the series: the block is the first script\'s again, with its own outputs', async () => {
    await own.getByRole('button', { name: 'Take step 2 out of the series' }).click();
    await expect(own.getByRole('group', { name: 'Step 2 of the series' })).toHaveCount(0);
    await expect(own.getByLabel('Label of sine')).toHaveValue('sine');
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect.poll(disk).toContain(['// @script table_sine', '// @in  count = STEPS', '// @in  high  = 100', '// @out sine  = sine', '// @out size  = size'].join('\n'));
    expect(disk()).not.toContain('@then');
    expect(disk()).toContain('        .byte $32, $32\n');
    await expect(lens('as its script and inputs make it')).toBeVisible();
  });
});

/** the second script's frame in a script block's dialog */
const step2 = (dialog: ReturnType<Page['getByRole']>) => dialog.getByRole('group', { name: 'Step 2 of the series' });

test('scripts in series in the Assembler\'s Inspector: Then under a sprite block\'s script puts an animation after it that goes on with its sprites; its inputs, another after it, and one taken out', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'iseries');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  lda #(ship & $3fff) / 64', '        sta $07f8', '        rts', '', '* = $2000 "sprites"', '// @block sprite', 'ship:   .fill 64, $55', '// @end', 'after:  .byte $aa', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const block = page.locator('.inspector .insp-asm');
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const disk = () => readFileSync(file, 'utf8');
  /** the source with each run of spaces as one (the head's columns are as wide as its longest name) */
  const flat = () => disk().replace(/ +/g, ' ');
  const script = block.getByRole('combobox', { name: 'Script', exact: true }), state = block.getByRole('status', { name: 'How the block stands' });
  const more = block.getByRole('combobox', { name: 'Then another', exact: true });

  await line(/ship:\s+\.fill/).click();
  await openInspector();
  // (no script yet: nothing to go on with)
  await expect(more).toHaveCount(0);
  await script.selectOption({ label: 'Sprite animation: spinning star · JavaScript' });
  await expect.poll(disk).toContain('\n// @script anim_star\n// @out sprites = ship\n// @out count   = ship_count\n// @generated ');
  await openInspector();
  await expect(state).toContainText('up to date');

  await test.step('Then: the animations that take sprites in; the one chosen takes the star\'s sprites and its frames', async () => {
    await expect(more.locator('option').first()).toHaveText('Another script goes on with them…');
    // (the star draws its own and takes none in: it is not among them)
    const offered = await more.locator('optgroup[label="Templates to start from · JavaScript"] option').allTextContents();
    expect(offered).toContain('Sprite animation: sprite turned round · JavaScript');
    expect(offered).not.toContain('Sprite animation: spinning star · JavaScript');
    await more.selectOption({ label: 'Sprite animation: sprite turned round · JavaScript' });
    await expect.poll(flat).toContain('\n// @script anim_star\n// @then anim_rotate\n// @in source <- sprites\n// @in frames <- frames\n// @out sprites = ship\n// @out count = ship_count\n// @generated ');
    await expect(toast(page, /Updated the script block anim_star → anim_rotate/)).toBeVisible();
    expect(disk()).toContain('        // sprite 15 of 16: 24×21\n');
    expect(disk()).toMatch(/\n\.const ship_count = \$10 /);
    await openInspector();
    const step = block.getByRole('group', { name: 'Step 2 of the series' });
    await expect(step.getByRole('combobox', { name: 'Then 2', exact: true })).toHaveValue('anim_rotate');
    await expect(step.getByLabel('Input source of anim_rotate takes')).toHaveText('← sprites of anim_star');
    await expect(step.getByLabel('Input frames of anim_rotate takes')).toHaveText('← frames of anim_star');
    await expect(step.getByLabel('Input frames of anim_rotate reads')).toContainText('as that script was given it');
    await expect(step.getByRole('textbox', { name: 'Input turn of anim_rotate' })).toHaveAttribute('placeholder', '360');
    await expect(state).toContainText('up to date');
    await expect(block.locator('.insp-asm-script')).toContainText('The scripts run in series, each with what the one before it made, and the last one writes ship, ship_count (anim_star → anim_rotate');
    await block.locator('.insp-asm-script').evaluate(e => e.scrollIntoView({ block: 'center' }));
    await shot(page, 'script-series-inspector');
  });

  await test.step('an input of the second script, and one of the first: the series runs again with each', async () => {
    const step = block.getByRole('group', { name: 'Step 2 of the series' });
    const turn = step.getByRole('textbox', { name: 'Input turn of anim_rotate' });
    await turn.fill('180');
    await turn.press('Enter');
    await expect.poll(flat).toContain('\n// @then anim_rotate\n// @in source <- sprites\n// @in frames <- frames\n// @in turn = 180\n// @out sprites = ship\n');
    await openInspector();
    await expect(block.getByRole('group', { name: 'Step 2 of the series' }).getByRole('textbox', { name: 'Input turn of anim_rotate' })).toHaveValue('180');
    // the star's frames: the second script takes them, so both make 4
    const frames = block.getByRole('textbox', { name: 'Input frames', exact: true });
    await frames.fill('4');
    await frames.press('Enter');
    await expect.poll(flat).toContain('\n// @script anim_star\n// @in frames = 4\n// @then anim_rotate\n');
    await expect.poll(disk).toMatch(/\n\.const ship_count = \$04 /);
    expect(disk()).toContain('        // sprite 3 of 4: 24×21\n');
    expect(disk()).not.toContain('        // sprite 4 of 4');
  });

  await test.step('a third script after it, then the second taken out: the third takes the first one\'s sprites', async () => {
    await openInspector();
    await more.selectOption({ label: 'Sprite animation: sprite flipped over · JavaScript' });
    await expect.poll(flat).toContain('\n// @then anim_rotate\n// @in source <- sprites\n// @in frames <- frames\n// @in turn = 180\n// @then anim_flip\n// @in source <- sprites\n');
    await openInspector();
    await expect(block.getByRole('group', { name: 'Step 3 of the series' }).getByRole('combobox', { name: 'Then 3', exact: true })).toHaveValue('anim_flip');
    await expect(block.getByRole('group', { name: 'Step 3 of the series' }).getByLabel('Input source of anim_flip takes')).toHaveText('← sprites of anim_rotate');
    await expect(state).toContainText('up to date');
    // the second out of the series
    await block.getByRole('group', { name: 'Step 2 of the series' }).getByRole('combobox', { name: 'Then 2', exact: true }).selectOption({ label: 'Take it out of the series' });
    await expect.poll(flat).toContain('\n// @script anim_star\n// @in frames = 4\n// @then anim_flip\n// @in source <- sprites\n');
    expect(disk()).not.toContain('anim_rotate');
    await openInspector();
    await expect(block.getByRole('group', { name: 'Step 2 of the series' }).getByLabel('Input source of anim_flip takes')).toHaveText('← sprites of anim_star');
    await expect(block.getByRole('group', { name: 'Step 3 of the series' })).toHaveCount(0);
    await expect(state).toContainText('up to date');
    // and the last one out: the star alone again
    await block.getByRole('group', { name: 'Step 2 of the series' }).getByRole('combobox', { name: 'Then 2', exact: true }).selectOption({ label: 'Take it out of the series' });
    await expect.poll(disk).toContain('\n// @script anim_star\n// @in  frames  = 4\n// @out sprites = ship\n// @out count   = ship_count\n// @generated ');
    expect(disk()).not.toContain('@then');
  });
});
