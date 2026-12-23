/* Scripts in series in a script block of an Assembler project (spec 10.7, Skript i serie): a block calls several
 * scripts one after the other, each going on with what the ones before it gave (`// @then name`, and `// @in input <-
 * output` for what it takes), and writes what the last one gives. The block's dialog puts a script after another and
 * says what each input takes; the Inspector's Script of a block of graphics has Then under the script's inputs. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openScriptPicker, pickScript, scriptPicker, stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
/** the rows of the window a script is chosen in, by what each was called in the lists before (a template's title) */
const labels = (picker: Locator) => picker.getByRole('option').evaluateAll(els => els.map(e => e.getAttribute('data-label') ?? ''));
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
    await pickScript(insert.getByLabel('Script', { exact: true }), 'Sine table, for a script block · JavaScript');
    await insert.getByLabel('Input count', { exact: true }).fill('STEPS');
    await insert.getByLabel('Input high', { exact: true }).fill('100');
    await expect(insert.getByLabel('Label of sine')).toHaveValue('sine');
    // the series' list has the scripts of the library and the templates
    const more = insert.getByLabel('Then another', { exact: true });
    await expect(more).toHaveText(/Another script goes on with what table_sine gives…/);
    await pickScript(more, 'stretch · JavaScript');
    const step = insert.getByRole('group', { name: 'Step 2 of the series' });
    await expect(step.getByLabel('Then 2', { exact: true })).toHaveAttribute('data-value', 'stretch');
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
    // the scripts are the Inspector's chain of steps: each framed in a colour of its own, what goes on said on the
    // line between them, what an input takes in the colour of the script it takes from, the outputs in the last one's
    const steps = insert.locator('.gfs-step'), edge = (l: Locator) => l.evaluate(e => getComputedStyle(e).borderLeftColor);
    await expect(steps.locator('.gfs-does')).toHaveText(['makes sine and size', 'goes on with what table_sine made', 'another script after stretch', 'of stretch, what the block writes in the source']);
    await expect(insert.locator('.gfs-link')).toHaveText(['its sine goes on to', 'and then']);
    const colours = await Promise.all([0, 1, 2, 3].map(k => edge(steps.nth(k))));
    expect(new Set(colours.slice(0, 3)).size).toBe(3);
    expect(colours[3]).toBe(colours[1]);
    const from = await step.locator('.scb-port-field.taken').first().evaluate(e => getComputedStyle(e).getPropertyValue('--gfs-from').trim());
    expect(from).toBe(await steps.first().evaluate(e => getComputedStyle(e).getPropertyValue('--gfs').trim()));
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

  await test.step('a script put between two: Before over the second script lists the scripts that can go there; the one chosen takes the first one\'s table, and the second goes on with what it gives; taken out again, the second takes the first one\'s', async () => {
    await lens('Edit…').click();
    const before = own.getByRole('button', { name: 'Put a script before step 2' });
    const list = page.getByRole('dialog', { name: 'A script between table_sine and stretch' });
    await expect(list).toHaveCount(0);
    await before.click();
    await expect(list).toBeVisible();
    await expect(list.getByRole('searchbox', { name: 'Search the scripts' })).toBeFocused();
    // (the scripts that take a table in and give one: the library's stretch, the project's sine table does neither)
    await list.getByRole('tab', { name: /^Your scripts/ }).click();
    await expect(list.getByRole('option')).toHaveText([/^stretch/]);
    await expect(list.getByRole('option').first()).toContainText('JavaScript · library');
    await shot(page, 'script-series-between');
    // Escape puts the window away, the dialog under it stays, and nothing is put in
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    await expect(own).toBeVisible();
    await expect(own.getByRole('group', { name: 'Step 3 of the series' })).toHaveCount(0);
    await before.click();
    await list.getByRole('tab', { name: /^Your scripts/ }).click();
    await list.getByRole('option', { name: /^stretch/ }).dblclick();
    await expect(list).toHaveCount(0);
    // the new one is the second script: it takes the sine table and the first one's high, its times is its own (2)
    const second = step2(own), third = own.getByRole('group', { name: 'Step 3 of the series' });
    await expect(second.getByLabel('Then 2', { exact: true })).toHaveAttribute('data-value', 'stretch');
    await expect(second.getByLabel('Input source of stretch takes')).toHaveValue('sine');
    await expect(second.getByLabel('Input high of stretch takes')).toHaveValue('high');
    await expect(second.getByLabel('Input times of stretch', { exact: true })).toHaveValue('');
    // the one that was second is the third: its times is still 3, and it goes on with the table the new one gives
    await expect(third.getByLabel('Then 3', { exact: true })).toHaveAttribute('data-value', 'stretch');
    await expect(third.getByLabel('Input source of stretch takes')).toHaveValue('table');
    await expect(third.getByLabel('Input times of stretch', { exact: true })).toHaveValue('3');
    await expect(third.getByLabel('Input high of stretch takes')).toHaveValue('high');
    // (the block's labels are the last script's still)
    await expect(own.getByLabel('Label of table')).toHaveValue('table');
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect(toast(page, /Updated the script block table_sine → stretch → stretch: table \(12 bytes\)/)).toBeVisible();
    await expect.poll(flat).toContain('\n// @then stretch\n// @in source <- sine\n// @in high <- high\n// @then stretch\n// @in source <- table\n// @in times = 3\n// @in high <- high\n// @out table = table\n// @out length = length\n');
    // 2 values, each twice, then each three times
    expect(disk()).toContain('        .byte $32, $32, $32, $32, $32, $32, $32, $32\n        .byte $32, $32, $32, $32\n');
    // taken out again: the second script takes the first one's table, as it did
    await lens('Edit…').click();
    await own.getByRole('button', { name: 'Take step 2 out of the series' }).click();
    await expect(own.getByRole('group', { name: 'Step 3 of the series' })).toHaveCount(0);
    await expect(step2(own).getByLabel('Input source of stretch takes')).toHaveValue('sine');
    await expect(step2(own).getByLabel('Input times of stretch', { exact: true })).toHaveValue('3');
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect.poll(flat).toContain('\n// @in high = 100\n// @then stretch\n// @in source <- sine\n// @in times = 3\n// @in high <- high\n// @out table = table\n');
    expect(disk()).toContain('        .byte $32, $32, $32, $32, $32, $32\n');
    expect(disk().match(/@then/g)).toHaveLength(1);
  });

  await test.step('Edit… has the series as the source has it; an input given a value of its own, and one that takes what does not fit is refused', async () => {
    await lens('Edit…').click();
    const step = step2(own);
    await expect(own.getByLabel('Script', { exact: true })).toHaveAttribute('data-value', 'table_sine');
    await expect(step.getByLabel('Then 2', { exact: true })).toHaveAttribute('data-value', 'stretch');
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
    // (the labels stay with the block: the table is still table, the number still length, whatever the script calls them)
    await expect(own.getByLabel('Label of sine')).toHaveValue('table');
    await expect(own.getByLabel('Label of size')).toHaveValue('length');
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect.poll(disk).toContain(['// @script table_sine', '// @in  count = STEPS', '// @in  high  = 100', '// @out sine  = table', '// @out size  = length'].join('\n'));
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
  const script = block.getByRole('button', { name: 'Script', exact: true }), state = block.getByRole('status', { name: 'How the block stands' });
  const more = block.getByRole('button', { name: 'Then another', exact: true });

  await line(/ship:\s+\.fill/).click();
  await openInspector();
  // (no script yet: nothing to go on with)
  await expect(more).toHaveCount(0);
  await pickScript(script, 'Sprite animation: spinning star · JavaScript');
  await expect.poll(disk).toContain('\n// @script anim_star\n// @out sprites = ship\n// @out count   = ship_count\n// @generated ');
  await openInspector();
  await expect(state).toContainText('up to date');

  await test.step('Then: the animations that take sprites in; the one chosen takes the star\'s sprites and its frames', async () => {
    await expect(more).toHaveText(/Another script goes on with them…/);
    // (the eleven templates: the four that move a sprite, the five that draw, which join theirs with the ones before, the one that inverts and the one that masks)
    const offered = await labels(await openScriptPicker(more, 'Templates', 'JavaScript'));
    expect(offered).toContain('Sprite animation: sprite turned round');
    expect(offered).toContain('Sprite animation: explosion');
    expect(offered).toHaveLength(11);
    await pickScript(more, 'Sprite animation: sprite turned round · JavaScript');
    await expect.poll(flat).toContain('\n// @script anim_star\n// @then anim_rotate\n// @in source <- sprites\n// @in frames <- frames\n// @out sprites = ship\n// @out count = ship_count\n// @generated ');
    await expect(toast(page, /Updated the script block anim_star → anim_rotate/)).toBeVisible();
    expect(disk()).toContain('        // sprite 15 of 16: 24×21\n');
    expect(disk()).toMatch(/\n\.const ship_count = \$10 /);
    await openInspector();
    const step = block.getByRole('group', { name: 'Step 2 of the series' });
    await expect(step.getByRole('button', { name: 'Then 2', exact: true })).toHaveAttribute('data-value', 'anim_rotate');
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
    await pickScript(more, 'Sprite animation: sprite flipped over · JavaScript');
    await expect.poll(flat).toContain('\n// @then anim_rotate\n// @in source <- sprites\n// @in frames <- frames\n// @in turn = 180\n// @then anim_flip\n// @in source <- sprites\n');
    await openInspector();
    await expect(block.getByRole('group', { name: 'Step 3 of the series' }).getByRole('button', { name: 'Then 3', exact: true })).toHaveAttribute('data-value', 'anim_flip');
    await expect(block.getByRole('group', { name: 'Step 3 of the series' }).getByLabel('Input source of anim_flip takes')).toHaveText('← sprites of anim_rotate');
    await expect(state).toContainText('up to date');
    // the second out of the series
    await block.getByRole('group', { name: 'Step 2 of the series' }).getByRole('button', { name: 'Take step 2 out of the series' }).click();
    await expect.poll(flat).toContain('\n// @script anim_star\n// @in frames = 4\n// @then anim_flip\n// @in source <- sprites\n');
    expect(disk()).not.toContain('anim_rotate');
    await openInspector();
    await expect(block.getByRole('group', { name: 'Step 2 of the series' }).getByLabel('Input source of anim_flip takes')).toHaveText('← sprites of anim_star');
    await expect(block.getByRole('group', { name: 'Step 3 of the series' })).toHaveCount(0);
    await expect(state).toContainText('up to date');
    // a script put between the two: Before over the flip, the project's turning script; the flip goes on with its sprites
    const flip = block.getByRole('group', { name: 'Step 2 of the series' });
    await flip.getByRole('button', { name: 'Put a script before step 2' }).click();
    const between = page.getByRole('dialog', { name: 'A script between anim_star and anim_flip' });
    await expect(between).toBeVisible();
    await shot(page, 'script-series-inspector-between');
    await pickScript(flip.getByRole('button', { name: 'Put a script before step 2' }), 'anim_rotate · JavaScript');
    await expect.poll(flat).toContain('\n// @script anim_star\n// @in frames = 4\n// @then anim_rotate\n// @in source <- sprites\n// @in frames <- frames\n// @then anim_flip\n// @in source <- sprites\n');
    await expect.poll(disk).toMatch(/\n\/\/ @out sprites += ship\n/);
    await openInspector();
    await expect(scriptPicker(page)).toHaveCount(0);
    await expect(block.getByRole('group', { name: 'Step 2 of the series' }).getByRole('button', { name: 'Then 2', exact: true })).toHaveAttribute('data-value', 'anim_rotate');
    await expect(block.getByRole('group', { name: 'Step 2 of the series' }).getByLabel('Input source of anim_rotate takes')).toHaveText('← sprites of anim_star');
    await expect(block.getByRole('group', { name: 'Step 3 of the series' }).getByRole('button', { name: 'Then 3', exact: true })).toHaveAttribute('data-value', 'anim_flip');
    await expect(block.getByRole('group', { name: 'Step 3 of the series' }).getByLabel('Input source of anim_flip takes')).toHaveText('← sprites of anim_rotate');
    await expect(state).toContainText('up to date');
    await expect(block.locator('.insp-asm-script')).toContainText('(anim_star → anim_rotate → anim_flip');
    // and out again
    await block.getByRole('group', { name: 'Step 2 of the series' }).getByRole('button', { name: 'Take step 2 out of the series' }).click();
    await expect.poll(flat).toContain('\n// @script anim_star\n// @in frames = 4\n// @then anim_flip\n// @in source <- sprites\n');
    await openInspector();
    // and the last one out: the star alone again
    await block.getByRole('group', { name: 'Step 2 of the series' }).getByRole('button', { name: 'Take step 2 out of the series' }).click();
    await expect.poll(disk).toContain('\n// @script anim_star\n// @in  frames  = 4\n// @out sprites = ship\n// @out count   = ship_count\n// @generated ');
    expect(disk()).not.toContain('@then');
  });
});

/** a script of the library that draws its own sprites and takes none in: as the animations that draw were before they
 *  could go on with the sprites made before them */
const DOTS = [
  '// @about A dot going down a sprite',
  '// @in  frames:  byte = 4      // how many sprites',
  '// @out sprites: sprite[frames]',
  '// @out count:   number',
  'const { frames } = block.inputs;',
  'block.output("sprites", Array.from({ length: frames }, (_, f) => Array.from({ length: 64 }, (_, i) => (i === 3 * f ? 0x80 : 0))));',
  'block.output("count", frames);',
  '',
].join('\n');

test('two animations that draw, in series: a star, then an explosion joined with it (over it, or after it); the lists of a series leave out the scripts that cannot go on, and one the source has all the same is told why, with what to do; then the sprites inverted (EOR)', async ({ workDir: work, userData, app, page }) => {
  const dir = join(work, 'idraw');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  lda #(ship & $3fff) / 64', '        sta $07f8', '        rts', '', '* = $2000 "sprites"', '// @block sprite', 'ship:   .fill 64, 0', '// @end', 'after:  .byte $aa', ''].join('\n'));
  mkdirSync(join(userData, 'library', 'Scripts'), { recursive: true });
  writeFileSync(join(userData, 'library', 'Scripts', 'dots.js'), DOTS);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const block = page.locator('.inspector .insp-asm'), own = page.getByRole('dialog', { name: 'Script block' });
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const disk = () => readFileSync(file, 'utf8');
  const flat = () => disk().replace(/ +/g, ' ');
  const script = block.getByRole('button', { name: 'Script', exact: true }), state = block.getByRole('status', { name: 'How the block stands' });

  await line(/ship:\s+\.fill/).click();
  await openInspector();
  await pickScript(script, 'Sprite animation: spinning star · JavaScript');
  // (the star alone: its before is a series' only, nothing of the block is given to it)
  await expect.poll(flat).toContain('\n// @script anim_star\n// @out sprites = ship\n// @out count = ship_count\n// @generated ');
  await expect.poll(disk).toMatch(/\n\.const ship_count = \$10 /);

  await test.step('the dialog\'s list has only the scripts that can go on with the star\'s sprites: dots, which takes none in, is not in it', async () => {
    await openInspector();
    await block.getByRole('button', { name: 'Edit…' }).click();
    const more = own.getByLabel('Then another', { exact: true });
    // (the star itself is one of them: its before takes sprites in; dots is not there, and the library has none)
    const mine = await openScriptPicker(more, 'Your scripts');
    await expect(mine.getByRole('option')).toHaveText([/^anim_star/]);
    await expect(mine.getByRole('option').first()).toContainText('JavaScript · project');
    const js = await labels(await openScriptPicker(more, 'Templates', 'JavaScript')), py = await labels(await openScriptPicker(more, 'Templates', 'Python'));
    expect(js).toContain('Sprite animation: explosion');
    expect(py).toContain('Sprite animation: sprite turned round');
    // (and no template that makes a table or chars: nothing of theirs takes sprites in)
    expect([...js, ...py].filter(o => !o.startsWith('Sprite animation: '))).toEqual([]);
    expect(js).toHaveLength(11);
    expect(py).toHaveLength(11);
    // (so every one of them is a sprite's, and there are no categories to choose from)
    await expect(mine.getByRole('radiogroup', { name: 'Category' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    // the first script's own list is as it was: every script that gives something
    const first = await openScriptPicker(own.getByLabel('Script', { exact: true }), 'Your scripts');
    await expect(first.locator('[role="option"][data-label="dots"]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(scriptPicker(page)).toHaveCount(0);
    await own.getByRole('button', { name: 'Cancel' }).click();
    await expect(own).toBeHidden();
  });

  await test.step('a block whose source has such a script after the star: its frame says why it cannot go on and what does, and the list keeps it until another is chosen', async () => {
    // written by hand in the source, under the star's line
    await line(/@script\s+anim_star/).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('// @then dots');
    await expect.poll(disk).toContain('// @script anim_star\n// @then dots\n');
    await page.locator('.scr-editor .codelens-decoration a', { hasText: 'Edit…' }).click();
    const step = step2(own), wrong = step.getByLabel('What is wrong with step 2');
    await expect(step.getByLabel('Then 2', { exact: true })).toHaveAttribute('data-value', 'dots');
    const dots = (await openScriptPicker(step.getByLabel('Then 2', { exact: true }), 'Your scripts')).locator('[role="option"][data-label="dots"]');
    await expect(dots).toContainText('It cannot go on with what anim_star gives.');
    await expect(dots).toContainText('chosen now');
    await page.keyboard.press('Escape');
    await expect(scriptPicker(page)).toHaveCount(0);
    await expect(wrong).toContainText('dots cannot go on with what anim_star gives (sprites: sprite[], count: number): it has no input that takes sprites in, only a number of it.');
    await expect(wrong).toContainText('A script goes on with it when it declares an input of that type, such as // @in source: sprite[]');
    await expect(own.getByRole('button', { name: 'Run and update' })).toBeDisabled();
    await shot(page, 'script-series-cannot');
    // the explosion in its place: its before takes the star's sprites, its frames the star's; how it joins is its own
    await pickScript(step.getByLabel('Then 2', { exact: true }), 'Sprite animation: explosion · JavaScript');
    await expect(step.getByLabel('Then 2', { exact: true })).toHaveAttribute('data-value', 'anim_explosion');
    await expect(wrong).toHaveCount(0);
    // (dots is gone from the list now that the series does not have it)
    await expect((await openScriptPicker(step.getByLabel('Then 2', { exact: true }), 'Your scripts')).locator('[role="option"][data-label="dots"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(scriptPicker(page)).toHaveCount(0);
    await expect(step.getByLabel('Input before of anim_explosion takes')).toHaveValue('sprites');
    await expect(step.getByLabel('Input frames of anim_explosion takes')).toHaveValue('frames');
    await expect(step.getByLabel('Input join of anim_explosion takes')).toHaveValue('');
    // (how it is joined is one of three: a list, the script's own first)
    await expect(step.getByRole('combobox', { name: 'Input join of anim_explosion', exact: true })).toHaveValue('');
    await expect(step.getByRole('combobox', { name: 'Input join of anim_explosion', exact: true }).locator('option')).toHaveText(["over (the script's own)", 'over', 'cut', 'after', 'Another value…']);
    // the block's labels stay: the sprites are still ship (the program points a sprite at it), their number ship_count
    await expect(own.getByLabel('Label of sprites')).toHaveValue('ship');
    await expect(own.getByLabel('Label of count')).toHaveValue('ship_count');
    await shot(page, 'script-series-explosion');
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect.poll(flat).toContain('\n// @script anim_star\n// @then anim_explosion\n// @in frames <- frames\n// @in before <- sprites\n// @out sprites = ship\n// @out count = ship_count\n// @generated ');
    // over the star: as many sprites as before
    expect(disk()).toMatch(/\n\.const ship_count = \$10 /);
    await expect(toast(page, /Updated the script block anim_star → anim_explosion: ship \(16 sprites, 1024 bytes\)/)).toBeVisible();
  });

  await test.step('the Inspector: joined after the star in place of over it, the explosion\'s frames come after the star\'s', async () => {
    // (the caret back on the block's sprites: the dialog left it on the block's first line)
    await line(/^ship:/).click();
    await openInspector();
    const step = block.getByRole('group', { name: 'Step 2 of the series' });
    await expect(step.getByRole('button', { name: 'Then 2', exact: true })).toHaveAttribute('data-value', 'anim_explosion');
    await expect(step.getByLabel('Input before of anim_explosion takes')).toHaveText('← sprites of anim_star');
    // (chosen in its list: the script runs with it at once)
    const how = step.getByRole('combobox', { name: 'Input join of anim_explosion', exact: true });
    await expect(how).toHaveValue('');
    await how.selectOption({ label: 'after' });
    await expect.poll(flat).toContain('\n// @in before <- sprites\n// @in join = "after"\n// @out sprites = ship\n');
    await expect.poll(disk).toMatch(/\n\.const ship_count = \$20 /);
    expect(disk()).toContain('        // sprite 31 of 32: 24×21\n');
    await openInspector();
    await expect(state).toContainText('up to date');
    await expect(how).toHaveValue('"after"');
    await block.locator('.insp-asm-script').evaluate(e => e.scrollIntoView({ block: 'center' }));
    await shot(page, 'script-series-after');
  });

  await test.step('then inverted: the template that EORs every byte goes on with the 32 sprites, a sprite for each; its mask is its own, a word with a byte for every other row', async () => {
    // the first sprite's first row as it is now, and its second
    const rowAt = (n: number) => disk().split('\n').filter(l => /^\s+\.byte %/.test(l))[n].trim(), row = () => rowAt(0);
    const was = row(), was2 = rowAt(1), other = (bits: string, mask: number) => bits.replace(/%([01]{8})/g, (_, b: string) => '%' + (parseInt(b, 2) ^ mask).toString(2).padStart(8, '0'));
    await pickScript(block.getByRole('button', { name: 'Then another', exact: true }), 'Sprite animation: sprite inverted · JavaScript');
    await expect.poll(flat).toContain('\n// @then anim_explosion\n// @in frames <- frames\n// @in before <- sprites\n// @in join = "after"\n// @then anim_invert\n// @in source <- sprites\n// @out sprites = ship\n// @out count = ship_count\n// @generated ');
    await expect(toast(page, /Updated the script block anim_star → anim_explosion → anim_invert/)).toBeVisible();
    // as many sprites as before, every bit of them the other way round
    await expect.poll(disk).toMatch(/\n\.const ship_count = \$20 /);
    expect(disk()).toContain('        // sprite 31 of 32: 24×21\n');
    expect(row()).toBe(other(was, 0xff));
    await openInspector();
    const step = block.getByRole('group', { name: 'Step 3 of the series' });
    await expect(step.getByRole('button', { name: 'Then 3', exact: true })).toHaveAttribute('data-value', 'anim_invert');
    await expect(step.getByLabel('Input source of anim_invert takes')).toHaveText('← sprites of anim_explosion');
    expect(rowAt(1)).toBe(other(was2, 0xff));
    // another mask, a checkerboard: $aa for the rows 0, 2, 4 …, $55 for the rows 1, 3, 5 …
    const mask = step.getByRole('textbox', { name: 'Input mask of anim_invert' });
    await expect(mask).toHaveAttribute('placeholder', '$ffff');
    await mask.fill('$aa55');
    await mask.press('Enter');
    await expect.poll(flat).toContain('\n// @then anim_invert\n// @in source <- sprites\n// @in mask = $aa55\n// @out sprites = ship\n');
    await expect.poll(row).toBe(other(was, 0xaa));
    expect(rowAt(1)).toBe(other(was2, 0x55));
    await openInspector();
    await expect(state).toContainText('up to date');
    await block.locator('.insp-asm-script').evaluate(e => e.scrollIntoView({ block: 'end' }));
    await shot(page, 'script-series-inverted');
  });
});

test('a sprite as a mask in the Assembler\'s Inspector: the sprite drawn in a block ANDed, ORed or XORed with the sprite of another block, and the frames of a star through the same mask', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'imask');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  lda #(ship & $3fff) / 64', '        sta $07f8', '        rts', '', '* = $2000 "hole"', '// @block sprite', 'hole:   .fill 64, $0f', '// @end', '', '* = $2400 "sprites"', '// @block sprite', 'ship:   .fill 64, $55', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const block = page.locator('.inspector .insp-asm');
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const disk = () => readFileSync(file, 'utf8'), flat = () => disk().replace(/ +/g, ' ');
  /** the first row of the first sprite the script made (the drawn ones are .fill lines) */
  const row = () => (/^\s+\.byte (%.*)$/m.exec(disk())?.[1] ?? '').trim();
  const bits = (v: number) => Array(3).fill('%' + v.toString(2).padStart(8, '0')).join(', ');
  const state = block.getByRole('status', { name: 'How the block stands' });

  await page.locator('.scr-editor .view-line', { hasText: /ship:\s+\.fill/ }).click();
  await openInspector();
  await pickScript(block.getByRole('button', { name: 'Script', exact: true }), 'Sprite animation: sprite masked · JavaScript');
  await expect.poll(flat).toContain('\nship_base: .fill 64, $55\n// @end\n\n// @script anim_mask\n// @in source = ship_base\n// @out sprites = ship\n// @out count = ship_count\n// @generated ');
  await openInspector();
  await expect(state).toContainText('up to date');

  await test.step('the mask is the other block\'s sprite; and when nothing says, or and xor from the list', async () => {
    const mask = block.getByRole('textbox', { name: 'Input mask' });
    await mask.fill('hole');
    await mask.press('Enter');
    await expect.poll(flat).toContain('\n// @in source = ship_base\n// @in mask = hole\n');
    await expect.poll(row).toBe(bits(0x55 & 0x0f));
    const op = block.getByRole('combobox', { name: 'Input op', exact: true });
    for (const [how, v] of [['or', 0x55 | 0x0f], ['xor', 0x55 ^ 0x0f]] as const) {
      await openInspector();
      await expect(state).toContainText('up to date');
      await op.selectOption({ label: how });
      await expect.poll(flat).toContain(`\n// @in op = "${how}"\n`);
      await expect.poll(row).toBe(bits(v));
    }
    expect(disk()).toMatch(/\n\.const ship_count = \$01 /);
    await openInspector();
    await block.locator('.insp-asm-script').evaluate(e => e.scrollIntoView({ block: 'center' }));
    await shot(page, 'sprite-masked');
  });

  await test.step('in a series: the star through the mask, which takes the star\'s sprites as its source and not as its mask', async () => {
    await pickScript(block.getByRole('button', { name: 'Script', exact: true }), 'Sprite animation: spinning star · JavaScript');
    await expect.poll(flat).toContain('\n// @script anim_star\n// @out sprites = ship\n');
    await openInspector();
    await expect(state).toContainText('up to date');
    await pickScript(block.getByRole('button', { name: 'Then another', exact: true }), 'anim_mask · JavaScript');
    await expect.poll(flat).toContain('\n// @then anim_mask\n// @in source <- sprites\n// @out sprites = ship\n');
    await expect.poll(disk).toMatch(/\n\.const ship_count = \$10 /);
  });
});

test('chars and a bitmap as masks in the Assembler\'s Inspector: the chars drawn in a block with those of another block, a bitmap with another bitmap, op chosen in the list', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'cbmask');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  rts', '', '* = $2000 "holes"', '// @block charset', 'hole:   .fill 8, $0f', '// @end', '', '* = $2800 "chars"', '// @block charset', 'font:   .fill 16, $55', '// @end', '', '* = $4000 "over"', '// @block bitmap', 'over:   .fill 8000, $3c', '// @end', '', '* = $6000 "picture"', '// @block bitmap', 'pic:    .fill 8000, $55', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const block = page.locator('.inspector .insp-asm');
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const disk = () => readFileSync(file, 'utf8'), flat = () => disk().replace(/ +/g, ' ');
  const script = block.getByRole('button', { name: 'Script', exact: true }), state = block.getByRole('status', { name: 'How the block stands' });
  /** the first line of bytes under a label a script made, each byte's value */
  const first = (label: string) => [...(new RegExp(`\\n${label}:\\n[^]*?\\.byte ([^\\n/]*)`).exec(disk())?.[1] ?? '').matchAll(/\$([0-9a-f]{2})|%([01]{8})/g)].map(m => (m[1] ? parseInt(m[1], 16) : parseInt(m[2], 2)));
  const all = (v: number) => expect.poll(() => { const b = first(label); return [b.length >= 8, [...new Set(b)]]; }).toEqual([true, [v]]);
  let label = 'pic';
  const masked = async (mask: string, by: number) => {
    await openInspector();
    await expect(state).toContainText('up to date');
    const field = block.getByRole('textbox', { name: 'Input mask' });
    await field.fill(mask);
    await field.press('Enter');
    await expect.poll(flat).toContain(`\n// @in source = ${label}_base\n// @in mask = ${mask}\n`);
    await all(0x55 & by);
    for (const [how, v] of [['or', 0x55 | by], ['xor', 0x55 ^ by]] as const) {
      await openInspector();
      await expect(state).toContainText('up to date');
      await block.getByRole('combobox', { name: 'Input op', exact: true }).selectOption({ label: how });
      await expect.poll(flat).toContain(`\n// @in mask = ${mask}\n// @in op = "${how}"\n`);
      await all(v);
    }
    await openInspector();
    await expect(state).toContainText('up to date');
  };

  // the chars: one char of a mask over both of them
  label = 'font';
  await page.locator('.scr-editor .view-line', { hasText: /font:\s+\.fill/ }).click();
  await openInspector();
  await pickScript(script, 'Char animation: chars masked · JavaScript');
  await expect.poll(flat).toContain('\n// @script chars_mask\n// @in source = font_base\n// @out chars = font\n');
  await masked('hole', 0x0f);
  expect(disk()).toMatch(/\n\.const font_count = \$02 /);
  await shot(page, 'chars-masked');

  // the bitmap, the file's last block (its copy pic_base is 8000 bytes more, up to $9fff)
  label = 'pic';
  await page.locator('.scr-editor .inputarea').focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await openInspector();
  await pickScript(script, 'Bitmap animation: bitmap masked · Python');
  await expect.poll(flat).toContain('\n// @script bitmap_mask\n// @in source = pic_base\n// @out picture = pic\n');
  await masked('over', 0x3c);
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await shot(page, 'bitmap-masked');
});
