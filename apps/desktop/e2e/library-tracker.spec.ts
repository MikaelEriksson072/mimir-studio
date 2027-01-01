/* SidTracker and the library (spec 10.6, 10.10): the song added as it is and saved there from then on, instruments of its
 * list marked and added in one go, each in the folder of its kind, and in the Library tab's SidTracker those heard with a
 * press, moved to another folder in three ways, and put in a song again. The user: "Låt användaren lägga till sidtracks
 * till library. Library skall ha en ny flik för sidtracker." */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { makePsid } from '@mimir/core';
import { expect, test } from './fixtures';
import { stubDialogs, toast } from './helpers';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'The song' });
const title = (page: Page) => bar(page).getByRole('button', { name: /^Song info: / });
async function fromFile(page: Page, item: string): Promise<void> {
  await bar(page).getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}
const tab = (page: Page, name: string | RegExp) => page.getByRole('tab', { name, exact: typeof name === 'string' });
/** what is asked of SidTracker's sound: each `try` with its note, each `untry`, and the loudest that was heard of them */
const watchSound = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { tries: string[]; loud: number }, post = Worker.prototype.postMessage, seen = new WeakSet<Worker>();
  w.tries = []; w.loud = 0;
  Worker.prototype.postMessage = function (this: Worker, ...a: unknown[]) {
    const m = a[0] as { t?: string; note?: number; instrument?: { name: string } | null };
    if (!seen.has(this)) { seen.add(this); this.addEventListener('message', e => { const d = e.data as { t?: string; now?: { tried: number } }; if (d.t === 'now' && d.now) w.loud = Math.max(w.loud, d.now.tried); }); }
    if (m?.t === 'try') w.tries.push(`${m.instrument?.name} ${m.note}`); else if (m?.t === 'untry') w.tries.push('over');
    return (post as (...x: unknown[]) => void).apply(this, a);
  } as typeof post;
});
const tries = (page: Page) => page.evaluate(() => (window as unknown as { tries: string[] }).tries);

test('a song and its instruments go in the library, are heard there, moved between folders and used again', async ({ app, page, userData }) => {
  const lib = join(userData, 'library', 'SidTracker'), ins = join(lib, 'Instruments');
  await tab(page, 'SidTracker').click();
  await expect(bar(page)).toBeVisible();
  const list = page.getByRole('listbox', { name: 'Instruments' }), row = (n: string) => list.getByRole('option', { name: new RegExp(`^${n} `) }), marked = page.getByRole('group', { name: 'The marked instruments' });
  const picked = () => list.getByRole('option', { selected: true }).evaluateAll(x => x.map(e => (e as HTMLElement).dataset.n));

  await test.step('the song is a .mtrk there, and Save writes it there', async () => {
    await fromFile(page, 'Add to library');
    await expect(toast(page, 'The song has no notes yet')).toBeVisible();
    await fromFile(page, 'Open the demo song');
    await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
    await fromFile(page, 'Add to library');
    await expect(toast(page, 'Added to the library: SidTracker\\Ratatosk.mtrk. Save (Ctrl+S) writes it there from now on')).toBeVisible();
    expect(JSON.parse(readFileSync(join(lib, 'Ratatosk.mtrk'), 'utf8'))).toMatchObject({ format: 'mimir-sidtracker', title: 'Ratatosk' });
    await fromFile(page, 'Add to library');
    await expect(toast(page, 'This song is in the library already, as Ratatosk')).toBeVisible();
    await row('04').click();
    await row('04').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk, not saved');
    await fromFile(page, 'Add to library');
    await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
    expect(JSON.parse(readFileSync(join(lib, 'Ratatosk.mtrk'), 'utf8')).instruments).toHaveLength(23);
    expect(readdirSync(lib)).toEqual(['Ratatosk.mtrk']);
  });

  await test.step('instruments are marked with Ctrl, Shift and the keys, and nothing is moved or renamed by it', async () => {
    await row('01').click();
    await row('04').click({ modifiers: ['Control'] });
    await row('08').click({ modifiers: ['Control'] });
    expect(await picked()).toEqual(['1', '4', '8']);
    await expect(marked).toContainText('3 marked');
    await row('08').click({ modifiers: ['Control'] });
    await row('05').click({ modifiers: ['Control'] });
    await row('07').click({ modifiers: ['Shift'] });
    expect(await picked()).toEqual(['1', '5', '6', '7']);
    await list.press('Escape');
    await expect(marked).toHaveCount(0);
    expect(await picked()).toEqual(['1']);
    await list.press('Shift+ArrowDown'); await list.press('Shift+ArrowDown'); await list.press('Shift+ArrowUp');
    expect(await picked()).toEqual(['1', '2']);
    await list.press('Control+a');
    await expect(marked).toContainText('23 marked');
    await list.press('Escape');
    // the keys are the list's after a click that marks: Delete takes the instruments, and no row of the pattern
    const cell = () => page.locator('.trk-pat').innerText(), was = await cell();
    await row('01').click();
    await row('14').click({ modifiers: ['Control'] });
    await row('15').click({ modifiers: ['Shift'] });
    await expect(marked).toContainText('2 marked');
    await row('16').click({ modifiers: ['Control'] });
    await page.keyboard.press('Escape');
    await expect(marked).toHaveCount(0);
    await row('16').click({ modifiers: ['Control'] });
    await row('17').click({ modifiers: ['Control'] });
    await page.keyboard.press('Delete');
    await expect(toast(page, /^Deleted 3 instruments/)).toBeVisible();
    await expect(list.getByRole('option')).toHaveCount(20);
    await expect(marked).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(list.getByRole('option')).toHaveCount(23);
    expect(await cell()).toBe(was);
    await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
    await row('01').click();
    await row('02').click({ modifiers: ['Control'] });
    // (a plain click is one instrument again)
    await row('02').click();
    await expect(marked).toHaveCount(0);
    await expect(list.getByRole('option')).toHaveCount(23);
    await expect(row('04')).toHaveAccessibleName('04 Kick');
  });

  await test.step('those that are marked go in the library in one go, each in the folder of its kind', async () => {
    await row('01').click();
    for (const n of ['04', '08', '0B']) await row(n).click({ modifiers: ['Control'] });
    await marked.getByRole('button', { name: 'Add to library' }).click();
    await expect(toast(page, 'Added 4 instruments to the library: 1 to Bass, 1 to Drums, 1 to Chords and 1 to Lead')).toBeVisible();
    expect(['Bass/Bass', 'Drums/Kick', 'Chords/Minor stab', 'Lead/Lead'].filter(f => !existsSync(join(ins, `${f}.mins`)))).toEqual([]);
    // all of them, from the menu: the four are there, and the copy of the kick is the same sound
    await row('01').click();
    await list.press('Control+a');
    await row('03').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Add 23 instruments to library' }).click();
    await expect(toast(page, /^Added 18 instruments to the library: .*\. 5 are there already/)).toBeVisible();
    // one alone, by its own menu
    await row('0B').click({ button: 'right' });
    await expect(marked).toBeVisible();
    await page.keyboard.press('Escape');
    await row('02').click();
    await row('0B').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Add to library', exact: true }).click();
    await expect(toast(page, 'Lead is there already')).toBeVisible();
  });

  const cards = page.locator('.lib-gallery'), detail = page.locator('.lib-detail'), card = (name: string) => cards.getByRole('button', { name, exact: true });
  const folder = (name: string) => cards.getByRole('group', { name: 'The instruments\' folders' }).getByRole('button', { name: new RegExp(`^${name}`) });
  await test.step('the Library tab has them in its SidTracker, the instruments in their folders', async () => {
    await tab(page, 'Library').click();
    await tab(page, /^SidTracker 23$/).click();
    await expect(tab(page, /^Songs 1$/)).toHaveAttribute('aria-selected', 'true');
    await expect(card('Ratatosk')).toContainText('23 instruments');
    await tab(page, /^Instruments 22$/).click();
    await expect(cards.locator('.lib-group-head').first()).toHaveText('Bass 5');
    await folder('Drums').click();
    await expect(cards.locator('.lib-card-name')).toHaveCount(4);
    await expect(card('Kick')).toBeVisible();
  });

  await test.step('every kind is in sight beside a picked instrument too', async () => {
    await card('Snare').click();
    await expect(detail).toBeVisible();
    const edge = (await cards.boundingBox())!;
    for (const n of [/^All/, /^Snapshots/, /^SidTracker \d/, /^Playlists/]) { const b = (await tab(page, n).boundingBox())!; expect(b.x + b.width).toBeLessThanOrEqual(edge.x + edge.width); }
  });

  await test.step('a press on one is heard at once, and until it is let go', async () => {
    await watchSound(page);
    const b = (await card('Kick').boundingBox())!;
    await page.mouse.move(b.x + 40, b.y + 30);
    await page.mouse.down();
    await expect.poll(() => tries(page)).toEqual(['Kick 49']);
    await expect.poll(() => page.evaluate(() => (window as unknown as { loud: number }).loud), { timeout: 15_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(600);
    expect(await tries(page)).toEqual(['Kick 49']);
    await page.mouse.up();
    await expect.poll(() => tries(page)).toEqual(['Kick 49', 'over']);
    await expect(detail.getByRole('heading', { name: 'Kick' })).toBeVisible();
    // at another note from the pane beside it, and with the keys
    await detail.getByRole('button', { name: 'C-2', exact: true }).click();
    await expect.poll(() => tries(page)).toEqual(['Kick 49', 'over', 'Kick 25', 'over']);
    await card('Snare').press('Enter');
    await expect.poll(async () => (await tries(page)).slice(4)).toEqual(['Snare 49', 'over']);
    // (the song in SidTracker is as it was: nothing was put in it, and nothing is changed)
    await tab(page, 'SidTracker').click();
    await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
    await tab(page, 'Library').click();
  });

  await test.step('it is moved to another folder from its card, beside the cards and by the right button', async () => {
    const said = async (to: string) => { await expect(toast(page, `Kick is among the library's ${to} now: SidTracker\\Instruments\\${to}\\Kick.mins`)).toBeVisible(); expect(existsSync(join(ins, to, 'Kick.mins'))).toBe(true); };
    await cards.getByRole('button', { name: 'Kick is in Drums: move it to another folder' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Bass' }).or(page.getByRole('menuitem', { name: 'Bass', exact: true })).click();
    await said('Bass');
    expect(existsSync(join(ins, 'Drums', 'Kick.mins'))).toBe(false);
    // (the folder that is listed has it no more, and it is shown beside the cards still when it was)
    await expect(card('Kick')).toHaveCount(0);
    await folder('Bass').click();
    await card('Kick').click();
    await detail.getByRole('radio', { name: 'Effects' }).click();
    await said('Effects');
    await expect(detail.getByRole('radio', { name: 'Effects' })).toHaveAttribute('aria-checked', 'true');
    await expect(detail).toContainText('SidTracker\\Instruments\\Effects\\Kick.mins');
    await folder('Effects').click();
    await card('Kick').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move to folder' }).hover();
    await page.getByRole('menuitemcheckbox', { name: 'Drums' }).or(page.getByRole('menuitem', { name: 'Drums', exact: true })).click();
    await said('Drums');
  });

  await test.step('one with a new name has it in its file, and one put in a folder by hand is there', async () => {
    await folder('Drums').click();
    await card('Kick').click();
    await detail.getByRole('button', { name: 'Rename' }).click();
    await detail.getByLabel('Its name').fill('Thud');
    await detail.getByLabel('Its name').press('Enter');
    await expect(toast(page, 'Renamed: SidTracker\\Instruments\\Drums\\Thud.mins')).toBeVisible();
    const text = readFileSync(join(ins, 'Drums', 'Thud.mins'), 'utf8');
    expect(JSON.parse(text).instrument.name).toBe('Thud');
    mkdirSync(join(ins, 'Mine'));
    writeFileSync(join(ins, 'Mine', 'hand.mins'), text.replace('Thud', 'By hand'));
    await cards.getByRole('button', { name: 'Read the library again' }).click();
    await folder('Mine').click();
    await expect(card('By hand')).toBeVisible();
  });

  await test.step('it is put in the song that is open, and a song is opened from where it is', async () => {
    await card('By hand').dblclick();
    await expect(list.getByRole('option')).toHaveCount(24);
    await expect(row('18')).toHaveAccessibleName('18 By hand');
    await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk, not saved');
    await page.keyboard.press('Control+s');
    await expect(toast(page, /Saved .*\\library\\SidTracker\\Ratatosk\.mtrk/)).toBeVisible();
    // renamed in the library: the open song is that file still
    await tab(page, 'Library').click();
    await tab(page, /^Songs 1$/).click();
    await card('Ratatosk').click();
    await detail.getByRole('button', { name: 'Rename' }).click();
    await detail.getByLabel('Its name').fill('Squirrel');
    await detail.getByLabel('Its name').press('Enter');
    await expect(toast(page, 'Renamed: SidTracker\\Squirrel.mtrk')).toBeVisible();
    await tab(page, 'SidTracker').click();
    await expect(title(page)).toHaveAccessibleName('Song info: Squirrel');
    await expect(title(page)).toHaveAttribute('title', /library\\SidTracker\\Squirrel\.mtrk/);
    await fromFile(page, 'New song');
    await expect(title(page)).toHaveAccessibleName('Song info: Untitled song');
    await tab(page, 'Library').click();
    await card('Squirrel').dblclick();
    await expect(title(page)).toHaveAccessibleName('Song info: Squirrel');
    await expect(list.getByRole('option')).toHaveCount(24);
  });

  await test.step('a song is played there, in Mimir\'s own SID player', async () => {
    await tab(page, 'Library').click();
    await card('Squirrel').click();
    await detail.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'SID player' })).toContainText('Squirrel');
  });
});

test('Import takes .mtrk and .mins files, and the empty tabs say how something comes there', async ({ app, page, userData }) => {
  const from = join(userData, 'from'); mkdirSync(from);
  await tab(page, 'Library').click();
  await tab(page, /^SidTracker 0$/).click();
  await expect(page.getByText('No songs yet').or(page.getByText('The library is empty'))).toBeVisible();
  const kick = '{"format":"mimir-sidtracker-instrument","version":1,"instrument":{"name":"Snare 9"}}';
  writeFileSync(join(from, 'a.mins'), kick); writeFileSync(join(from, 'b.mins'), kick.replace('Snare 9', 'What')); writeFileSync(join(from, 'c.mtrk'), '{"format":"mimir-sidtracker","version":1,"title":"Tune"}'); writeFileSync(join(from, 'd.mins'), 'no');
  await stubDialogs(app, { open: ['a.mins', 'b.mins', 'c.mtrk', 'd.mins'].map(f => join(from, f)) });
  await page.getByRole('button', { name: 'Import…' }).click();
  await expect(toast(page, /^Imported to the library: 1 SidTracker song, 1 instrument\. In the library already: b\.mins\. Not imported: d\.mins/)).toBeVisible();
  expect(readdirSync(join(userData, 'library', 'SidTracker', 'Instruments', 'Drums'))).toEqual(['a.mins']);
  await tab(page, /^SidTracker 2$/).click();
  await expect(page.locator('.lib-card-name')).toHaveText('Tune');
});

test('Open in SidTracker beside a SID\'s play buttons: one by someone else is taken in with the song picked, one of SidTracker\'s own opens as it was', async ({ app, page, userData }) => {
  const from = join(userData, 'from'); mkdirSync(from);
  writeFileSync(join(from, 'Three.sid'), makePsid(Uint8Array.of(0x60, 0x60, 0x60), 0x1000, 0x1000, 0x1001, 'Three songs', false, 1, 3));
  await tab(page, 'SidTracker').click();
  await fromFile(page, 'Open the demo song');
  await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
  await fromFile(page, 'Add to library as a .sid');
  await expect(toast(page, /^Added to the library: SIDs\\/)).toBeVisible();
  await fromFile(page, 'New song');
  await expect(title(page)).not.toHaveAccessibleName('Song info: Ratatosk');
  const card = (name: string) => page.locator('.lib-card').filter({ hasText: name }), open = (name: string) => page.getByLabel(`${name} in the library`).getByRole('button', { name: 'Open in SidTracker' });
  const dialog = page.getByRole('dialog', { name: 'Import a .sid' });

  await test.step('the dialog starts at the song the tune does, and at the one picked in the library', async () => {
    await tab(page, 'Library').click();
    await stubDialogs(app, { open: [join(from, 'Three.sid')] });
    await page.getByRole('button', { name: 'Import…' }).click();
    await card('Three songs').click();
    await open('Three songs').click();
    await expect(dialog.getByRole('combobox')).toHaveValue('2');
    // (it is listened to at once, and there is nothing in it)
    await expect(dialog.getByRole('alert')).toContainText('There is nothing to take from this .sid');
    await dialog.locator('.modal-foot').getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    await tab(page, 'Library').click();
    await page.getByLabel('Three songs in the library').getByLabel('Song', { exact: true }).selectOption('2');
    if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'library-sid-tracker.png') });
    await open('Three songs').click();
    await expect(dialog.getByRole('combobox')).toHaveValue('3');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  await test.step('SidTracker\'s own opens with its notes at once', async () => {
    await tab(page, 'Library').click();
    await card('Ratatosk').click();
    await open('Ratatosk').click();
    await expect(toast(page, /was made with SidTracker: its notes and instruments are as they were/)).toBeVisible();
    // (it is in no file of its own yet)
    await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk, not saved');
    await expect(dialog).toBeHidden();
  });
});
