/* SidTracker (spec 10.10): a song made and heard, an instrument changed by its handles, clips started live, and the
 * song's files: saved, opened, exported as a .sid and taken back from it. The user: "En sidtracker med sin egen
 * specialitet för live spelningar ... våg former som man kan ändra med handtag i våg formen ... Fullt stöd för .sid". */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { assemble, makePsid } from '@mimir/core';
import { expect, test } from './fixtures';
import { statusBar, stubDialogs, toast, waitForListing } from './helpers';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'The song' });
const grid = (page: Page) => page.getByRole('group', { name: /^Scene 1, \d+ rows/ });
const title = (page: Page) => bar(page).getByRole('button', { name: /^Song info: / });
async function fromTrkFile(page: Page, item: string | RegExp): Promise<void> {
  await bar(page).getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: item }).click();
}
async function openTracker(page: Page): Promise<void> {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
  await expect(bar(page)).toBeVisible({ timeout: 30_000 });
}

const plays = (page: Page) => expect(bar(page).getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
const still = (page: Page) => expect(bar(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();

test('a new song says where to begin: the demo song, or a sound that the keys then play as it was heard', async ({ page }) => {
  await openTracker(page);
  const card = page.getByRole('region', { name: 'Where to begin' }), name = page.getByRole('textbox', { name: 'The instrument\'s name' });

  await test.step('played, the empty song says why nothing is heard', async () => {
    await expect(card).toBeVisible();
    await page.keyboard.press('Space');
    await expect(page.getByRole('status').filter({ hasText: 'No notes yet, so nothing is heard' })).toBeVisible();
    await page.keyboard.press('Space');
    await still(page);
    await expect(card).toBeVisible();
  });

  await test.step('the demo song is opened and plays, with an instrument shown that is heard', async () => {
    await card.getByRole('button', { name: /^Play the demo song/ }).click();
    await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
    await plays(page);
    await expect(card).toBeHidden();
    await expect(name).toHaveValue('Pluck');
    await page.keyboard.press('Space');
    await still(page);
  });

  await test.step('a ready-made bass is added, and the keys are in the octave it was heard in', async () => {
    await fromTrkFile(page, 'New song');
    await card.getByRole('button', { name: /^Pick a sound/ }).click();
    const sounds = page.getByRole('dialog', { name: 'Ready-made sounds' });
    await sounds.getByRole('button', { name: /^Acid bass/ }).click();
    await sounds.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(sounds.getByRole('status')).toContainText('The keys play it in octave 2');
    await page.keyboard.press('Escape');
    await expect(sounds).toBeHidden();
    await expect(card).toBeHidden();
    await expect(name).toHaveValue('Acid bass');
    await page.keyboard.press('z');
    await expect(grid(page)).toContainText('C-2 02');
  });
});

test('the tracker has its keys with the focus outside it, and is stopped from another tab', async ({ page }) => {
  await openTracker(page);
  await fromTrkFile(page, 'Open the demo song');
  await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
  const tab = page.getByRole('tab', { name: 'SidTracker', exact: true });
  /** the focus on nothing, as after a click on the status bar */
  const outside = async () => { await statusBar(page).evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true); };

  await test.step('Space, F1 and F2 play and stop from the tab row and from nowhere', async () => {
    await outside();
    await page.keyboard.press('F2');
    await plays(page);
    await page.keyboard.press('Space');
    await still(page);
    await tab.focus();
    await page.keyboard.press('F1');
    await plays(page);
  });

  await test.step('F5, F7 and F9 are not Mimir\'s there, and the song goes on', async () => {
    const said = await page.locator('.toasts .toast').count();
    for (const k of ['F5', 'F7', 'F9']) await page.keyboard.press(k);
    await plays(page);
    await expect(page.locator('.toasts .toast')).toHaveCount(said);
    await expect(page.locator('[aria-modal=true]')).toHaveCount(0);
    await outside();
    await page.keyboard.press('F3');
    await expect(page.getByRole('region', { name: 'Piano roll', exact: true })).toBeVisible();
    await page.keyboard.press('F3');
    await expect(page.getByRole('region', { name: 'Live', exact: true })).toBeVisible();
    await page.keyboard.press('F3');
    await expect(grid(page)).toBeVisible();
  });

  await test.step('from another tab it is stopped in the box of its own tab', async () => {
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await tab.hover();
    const box = page.getByRole('group', { name: 'SidTracker plays' });
    await box.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(box).toBeHidden();
    await tab.click();
    await still(page);
  });
});

// (the unit tests have a MIDI of their own: only here is it the app that lets the page use it, or does not)
test('MIDI may be used: it is on with the keyboards that are there, or says that none is', async ({ page }) => {
  await openTracker(page);
  const midi = page.getByRole('button', { name: /^MIDI: / });
  await expect(midi).toHaveAccessibleName('MIDI: off');
  await midi.click();
  await expect(midi).toHaveAccessibleName(/^MIDI: (No MIDI keyboard is connected|Playing from )/);
  await expect(midi).toHaveAttribute('aria-pressed', 'true');
  await midi.click();
  await expect(midi).toHaveAccessibleName('MIDI: off');
});

test('the song may get shorter than the scene that plays: scenes deleted, or another song', async ({ page }) => {
  await openTracker(page);
  const scenes = page.getByRole('option', { name: /^Scene \d+, / }), last = scenes.last(), list = page.getByRole('listbox', { name: /^Scenes: / });
  for (const how of ['the last scenes are deleted', 'a new song is made']) await test.step(how, async () => {
    await fromTrkFile(page, 'Open the demo song');
    await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
    await expect(scenes).toHaveCount(10);
    await last.click({ position: { x: 14, y: 30 } });
    await list.focus();
    await page.keyboard.press('Shift+Enter');
    await plays(page);
    await expect(last).toHaveClass(/playing/);
    if (how.startsWith('the last')) { for (const n of [9, 8]) { await page.getByRole('button', { name: 'Delete the scene' }).click(); await expect(scenes).toHaveCount(n); } await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await expect(scenes).toHaveCount(10); }
    else { await fromTrkFile(page, 'New song'); await expect(title(page)).toHaveAccessibleName('Song info: Untitled song'); await still(page); await expect(scenes).toHaveCount(1); await expect(grid(page)).toBeVisible(); }
    await expect(page.getByText('This panel hit an error')).toHaveCount(0);
  });
});

/* The user: "om man spelar en låt och råkar klicka på en scene, så slutar edit/piano roll följa låten. Dom fastnar på den
 * scenen. Jag lyckas inte få edit/piano roll view följa vad som spelas igen." */
test('a scene clicked as the song plays is shown, and there are many ways back to the song: a button that says so, Follow, F8, the scene that plays, and playing from somewhere', async ({ page }) => {
  await openTracker(page);
  await fromTrkFile(page, 'Open the demo song');
  await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
  const scene = (n: number) => page.getByRole('option', { name: new RegExp(`^Scene ${n}, `) }), back = page.getByRole('button', { name: /^Follow the song now in \d+ / });
  // (in Edit it is in the bar, in the piano roll among its own tools, beside the zoom)
  const inBar = bar(page).getByRole('button', { name: 'Follow the song', exact: true }), inTools = page.getByRole('toolbar', { name: 'Tools of the piano roll' }).getByRole('button', { name: 'Follow the song', exact: true }), follow = inBar.or(inTools);
  /** the scene that plays is the one that is shown, and that is said */
  const along = async (n: number) => { await expect(scene(n)).toHaveClass(/playing/); await expect(scene(n)).toHaveAttribute('aria-selected', 'true'); await expect(follow).toHaveAttribute('aria-pressed', 'true'); await expect(back).toHaveCount(0); };
  const slip = async (n: number) => { await scene(n).click({ position: { x: 60, y: 14 } }); await expect(scene(n)).toHaveAttribute('aria-selected', 'true'); await expect(back).toContainText('now in 1 Intro'); await expect(follow).toHaveAttribute('aria-pressed', 'false'); };
  // (the first scene again and again, so that the song is still there however long it takes)
  await page.keyboard.press('Control+Space');
  await along(1);

  for (const view of ['Edit', 'Piano roll']) await test.step(view, async () => {
    if (view !== 'Edit') { await page.keyboard.press('F3'); await expect(page.getByRole('region', { name: view, exact: true })).toBeVisible(); }
    await expect(view === 'Edit' ? inBar : inTools).toBeVisible();
    await expect(view === 'Edit' ? inTools : inBar).toHaveCount(0);
    await slip(5);
    await back.click();
    await along(1);
    await slip(3);
    await follow.click();
    await along(1);
    await slip(4);
    await page.keyboard.press('F8');
    await along(1);
    await slip(2);
    await scene(1).click({ position: { x: 60, y: 14 } });
    await along(1);
  });

  await test.step('turned off, the button is there all the same, also after the song was stopped and played', async () => {
    await page.keyboard.press('F3'); await page.keyboard.press('F3');
    await follow.click();
    await expect(follow).toHaveAttribute('aria-pressed', 'false');
    await slip(5);
    await page.keyboard.press('Space');
    await still(page);
    await expect(back).toHaveCount(0);
    await page.keyboard.press('F1');
    await expect(back).toContainText('now in 1 Intro');
    await back.click();
    await along(1);
  });

  await test.step('played from a scene by its number, by a double click and from the start, the song takes the editor along', async () => {
    await scene(5).hover();
    await page.getByRole('button', { name: 'Play from scene 5' }).click();
    await along(5);
    await scene(3).dblclick({ position: { x: 180, y: 14 } });
    await along(3);
    await scene(5).click({ position: { x: 60, y: 14 } });
    await expect(back).toContainText('now in 3 Verse');
    await page.keyboard.press('F1');
    await along(1);
  });

  await test.step('folded, the scenes\' numbers do the same', async () => {
    await page.getByRole('button', { name: 'Fold the arrangement' }).click();
    const number = (n: number) => page.locator(`.trk-ar-nums [data-scene="${n - 1}"]`);
    await page.keyboard.press('Control+Space');
    await number(5).click();
    await expect(back).toBeVisible();
    await page.locator('.trk-ar-nums .playing').click();
    await expect(back).toHaveCount(0);
    await expect(follow).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.trk-ar-nums .playing')).toHaveAttribute('aria-pressed', 'true');
  });
});

test('up and down among the keys the piano roll goes on along with the song, also to the next scene; sideways it stays', async ({ page }) => {
  await openTracker(page);
  await fromTrkFile(page, 'Open the demo song');
  await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
  await page.keyboard.press('F3');
  const roll = page.getByRole('region', { name: 'Piano roll', exact: true }), tools = roll.getByRole('toolbar', { name: 'Tools of the piano roll' }), follow = tools.getByRole('button', { name: 'Follow the song', exact: true });
  const back = page.locator('.trk-refollow'), scene = (n: number) => page.getByRole('option', { name: new RegExp(`^Scene ${n}, `) }), scroller = roll.locator('.trk-rv-scroll');
  const at = () => scroller.evaluate(s => ({ top: Math.round(s.scrollTop), left: Math.round(s.scrollLeft) })), top = async () => (await at()).top;
  /** where the view is once it has stopped going up or down */
  const still = async () => { let was = -1; await expect.poll(async () => { const now = await top(), same = now === was; was = now; return same; }, { intervals: [150] }).toBe(true); return was; };
  const along = async () => { await expect(follow).toHaveAttribute('aria-pressed', 'true'); await expect(back).toHaveCount(0); };
  const point = async () => { const b = (await scroller.boundingBox())!; await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); };
  /** the view has gone on to another page of the scene, by itself */
  const turns = async () => { const { left } = await at(); await expect.poll(async () => (await at()).left, { timeout: 30_000 }).not.toBe(left); };
  await expect(roll).toBeVisible();
  // (a bar at a time, so that there are pages to go to)
  for (const less = tools.getByRole('button', { name: 'Zoom in' }); await less.isEnabled();) await less.click();
  await page.keyboard.press('Control+Space');
  await expect(scene(1)).toHaveClass(/playing/);

  await test.step('the wheel, up and down', async () => {
    await point();
    const was = await still();
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -100);
    await expect.poll(top).toBeLessThan(was);
    await along();
    const now = await still();
    await turns();
    expect(await top()).toBe(now);
    await along();
  });

  await test.step('the keys, and a finger that slips to the side on its way', async () => {
    const was = await still();
    await page.keyboard.press('PageDown');
    await expect.poll(top).toBeGreaterThan(was);
    await page.keyboard.press('ArrowUp');
    await along();
    await point();
    for (let i = 0; i < 8; i++) await page.mouse.wheel(6, 20);
    await along();
    await turns();
    await along();
  });

  await test.step('the chip that goes to notes out of sight', async () => {
    await point();
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 200);
    const chip = roll.locator('.trk-rv-chips.up button').first();
    await expect(chip).toBeVisible();
    const was = await still();
    await chip.click();
    await expect.poll(top).toBeLessThan(was);
    await along();
  });

  await test.step('sideways it stays, and F8 is the way back', async () => {
    await point();
    await page.mouse.wheel(120, 0);
    await expect(follow).toHaveAttribute('aria-pressed', 'false');
    await expect(back).toBeVisible();
    await page.keyboard.press('F8');
    await along();
  });

  await test.step('in the next scene the same keys are seen', async () => {
    await point();
    await page.mouse.wheel(0, -40);
    const was = await still();
    await page.keyboard.press('Space');
    await expect(bar(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    // (from the last beat of the scene)
    await page.keyboard.press('End');
    await expect.poll(async () => (await at()).left).toBeGreaterThan(0);
    await page.keyboard.press('Shift+Space');
    await expect(scene(2)).toHaveClass(/playing/, { timeout: 30_000 });
    await expect(scene(2)).toHaveAttribute('aria-selected', 'true');
    await along();
    expect(await top()).toBe(was);
  });
});

test('a song is typed, played, shaped with a handle, saved, opened, exported as a .sid and taken back from it', async ({ workDir, app, page }) => {
  await openTracker(page);
  const song = join(workDir, 'first.mtrk'), sid = join(workDir, 'first.sid');

  await test.step('a key writes a note where the cursor is, and Ctrl+Z takes it back', async () => {
    await expect(title(page)).toHaveAccessibleName('Song info: Untitled song');
    await grid(page).click({ position: { x: 70, y: 9 } });
    await page.keyboard.press('z');
    await expect(grid(page)).toContainText('C-4');
    await expect(title(page)).toHaveAccessibleName('Song info: Untitled song, not saved');
    await page.keyboard.press('Control+z');
    await expect(grid(page)).not.toContainText('C-4');
    // (as it was: there is nothing to save)
    await expect(title(page)).toHaveAccessibleName('Song info: Untitled song');
    await page.keyboard.press('Control+y');
    await expect(grid(page)).toContainText('C-4');
  });

  await test.step('Space plays it, the place in the bar goes on, and Space stops it', async () => {
    const place = page.locator('.trk-place');
    await page.keyboard.press('Space');
    await expect(bar(page).getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await expect(place).toContainText('0:01', { timeout: 15_000 });
    await page.keyboard.press('Space');
    await expect(bar(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });

  await test.step('a handle in the envelope is dragged: the sound is another, and the drag is undone as one', async () => {
    const release = page.getByRole('slider', { name: 'Release', exact: true });
    const was = await release.getAttribute('aria-valuetext'), box = (await release.boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (const dx of [-8, -20, -35]) await page.mouse.move(x + dx, y);
    await page.mouse.up();
    await expect(release).not.toHaveAttribute('aria-valuetext', was!);
    await bar(page).getByRole('button', { name: /^Undo/ }).click();
    await expect(release).toHaveAttribute('aria-valuetext', was!);
    await release.press('ArrowLeft');
    await expect(release).not.toHaveAttribute('aria-valuetext', was!);
  });

  await test.step('a dialog has the keys while it is open, and the tracker has them again after it', async () => {
    await page.keyboard.press('Control+e');
    const dialog = page.getByRole('dialog', { name: 'Export the song' });
    await expect(dialog.getByRole('button', { name: 'Export .sid…' })).toBeFocused({ timeout: 30_000 });
    const before = await grid(page).textContent();
    await page.keyboard.press('x');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await grid(page).textContent()).toBe(before);
    await page.keyboard.press('Space');
    await expect(bar(page).getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(bar(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });

  await test.step('it is saved, and opened again as it was', async () => {
    await title(page).click();
    const info = page.getByRole('dialog', { name: 'Song info' });
    await info.getByRole('textbox', { name: 'Name' }).fill('First steps');
    await info.getByRole('textbox', { name: 'By' }).fill('Tester');
    await page.keyboard.press('Escape');
    await expect(info).toBeHidden();
    await stubDialogs(app, { save: song });
    await fromTrkFile(page, /^Save\b(?! as)/);
    await expect(title(page)).toHaveAccessibleName('Song info: First steps');
    await expect.poll(() => existsSync(song)).toBe(true);
    const kept = JSON.parse(readFileSync(song, 'utf8')) as { title: string; author: string };
    expect([kept.title, kept.author]).toEqual(['First steps', 'Tester']);

    await fromTrkFile(page, 'New song');
    await expect(title(page)).toHaveAccessibleName('Song info: Untitled song');
    await expect(grid(page)).not.toContainText('C-4');
    await stubDialogs(app, { open: [song] });
    await fromTrkFile(page, /^Open…/);
    await expect(title(page)).toHaveAccessibleName('Song info: First steps');
    await expect(grid(page)).toContainText('C-4');
  });

  await test.step('changed and saved again, it goes in the file it has with no dialog', async () => {
    const other = join(workDir, 'elsewhere.mtrk'), was = readFileSync(song, 'utf8');
    await stubDialogs(app, { save: other });
    await grid(page).click({ position: { x: 70, y: 9 } });
    await page.keyboard.press('x');
    await expect(title(page)).toHaveAccessibleName('Song info: First steps, not saved');
    await page.keyboard.press('Control+s');
    await expect(title(page)).toHaveAccessibleName('Song info: First steps');
    await expect.poll(() => readFileSync(song, 'utf8') !== was).toBe(true);
    expect(existsSync(other)).toBe(false);
    // (the note as it was, for what follows)
    await grid(page).click({ position: { x: 70, y: 9 } });
    await page.keyboard.press('z');
    await page.keyboard.press('Control+s');
    await expect(title(page)).toHaveAccessibleName('Song info: First steps');
  });

  await test.step('a C64 program of a song for two SIDs: the dialog says how VICE is set for them', async () => {
    await fromTrkFile(page, /^Export…/);
    const dialog = page.getByRole('dialog', { name: 'Export the song' }), note = dialog.getByRole('note', { name: 'The SIDs its music is for' });
    const program = dialog.getByRole('button', { name: /^C64 program/ });
    await program.click();
    await expect(program).toContainText('Starts on any C64');
    await expect(note).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Two SIDs' }).click();
    await expect(program).toContainText('For a C64 with two SIDs');
    // a new song's second SID is where VICE has an extra one; most other tunes have it at $D420
    const address = dialog.getByRole('combobox', { name: 'The second SID\'s address' });
    await expect(address).toHaveValue(String(0xde00));
    await expect(address.locator('option').first()).toHaveText('$DE00 (VICE)');
    await expect(note).toHaveText(/^The music is for two SIDs, \$D400 and \$DE00\..*Extra SIDs is 1 and SID #2 is \$DE00 \(VICE's default\)\. Otherwise what the second SID plays is not heard\./);
    await address.selectOption(String(0xd420));
    await expect(note).toHaveText(/^The music is for two SIDs, \$D400 and \$D420\..*Extra SIDs is 1 and SID #2 is \$D420 \(not \$DE00\)/);
    // (seen without scrolling)
    await expect(note).toBeInViewport({ ratio: 1 });
    await dialog.getByRole('button', { name: 'One SID' }).click();
    await expect(note).toHaveCount(0);
    await dialog.getByRole('button', { name: /^SID file/ }).click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.keyboard.press('Control+s');
    await expect(title(page)).toHaveAccessibleName('Song info: First steps');
  });

  await test.step('exported as a .sid, which has the song\'s names and starts where the dialog says', async () => {
    await fromTrkFile(page, /^Export…/);
    const dialog = page.getByRole('dialog', { name: 'Export the song' });
    await dialog.getByRole('textbox', { name: /address/ }).fill('2000');
    const button = dialog.getByRole('button', { name: 'Export .sid…' });
    await expect(dialog.locator('.trk-facts')).toContainText('$2000-', { timeout: 30_000 });
    await expect(button).toBeEnabled();
    await stubDialogs(app, { save: sid });
    await button.click();
    await expect(toast(page, /^Exported /)).toBeVisible();
    await expect.poll(() => existsSync(sid)).toBe(true);
    const b = readFileSync(sid);
    expect(b.toString('latin1', 0, 4)).toBe('PSID');
    expect(b.toString('latin1', 0x16, 0x36).replace(/\0+$/, '')).toBe('First steps');
    expect([b.readUInt16BE(0x0a), b.readUInt16BE(0x0c), b.readUInt16LE(0x7c)]).toEqual([0x2000, 0x2003, 0x2000]);
  });

  await test.step('and the .sid gives the song back, notes and instrument', async () => {
    await fromTrkFile(page, 'New song');
    await expect(grid(page)).not.toContainText('C-4');
    await stubDialogs(app, { open: [sid] });
    await fromTrkFile(page, /^Import a \.sid/);
    await expect(toast(page, /was made with SidTracker/)).toBeVisible({ timeout: 30_000 });
    await expect(title(page)).toHaveAccessibleName(/^Song info: First steps/);
    await expect(grid(page)).toContainText('C-4');
  });
});

test('an instrument gets a pitch curve: a ready shape, moved by its handle, which its strip tells of and the song keeps', async ({ workDir, app, page }) => {
  await openTracker(page);
  const panel = page.getByRole('region', { name: 'Pitch curve', exact: true }), first = panel.getByRole('slider', { name: /^Pitch curve, handle 1 of / }), undo = bar(page).getByRole('button', { name: /^Undo/ });
  const semis = async () => Number(/^\+(\d+) semitones?$/.exec(await first.getAttribute('aria-valuetext') ?? '')?.[1]);

  await test.step('one press makes it fall from two octaves over the note, as a drum does', async () => {
    await expect(first).toHaveAttribute('aria-valuetext', 'The note itself');
    await panel.getByRole('button', { name: /^Pluck: from \+24 semitones down to the note/ }).click();
    await expect(first).toHaveAttribute('aria-valuetext', '+24 semitones');
    await expect(undo).toHaveAccessibleName('Undo: Shape: pluck');
  });

  await test.step('its first handle is dragged down by whole semitones, and a key moves it one', async () => {
    const box = (await first.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (const dy of [5, 14, 25]) await page.mouse.move(x, y + dy);
    await page.mouse.up();
    await expect(undo).toHaveAccessibleName('Undo: Pitch curve');
    const at = await semis();
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(18);
    await first.press('ArrowUp');
    await expect.poll(semis).toBe(at + 1);
  });

  await test.step('one that stands between two semitones is drawn sideways, and keeps its pitch', async () => {
    const fourth = panel.getByRole('slider', { name: /^Pitch curve, handle 4 of / });
    await expect(fourth).toHaveAttribute('aria-valuetext', '+1.88 semitones at 120 ms');
    const box = (await fourth.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (const dx of [5, 12, 20]) await page.mouse.move(x + dx, y + 1);
    await page.mouse.up();
    await expect(fourth).toHaveAttribute('aria-valuetext', /^\+1\.88 semitones at (1[4-9]|2\d)\d ms$/);
  });

  await test.step('folded beside another panel its strip says that there is one, and shows it', async () => {
    const steps = page.getByRole('region', { name: 'Steps', exact: true }), strip = page.getByRole('button', { name: 'Show Pitch curve' });
    await page.getByRole('button', { name: 'Steps: the whole width' }).click();
    await expect(panel).toBeHidden();
    await expect(strip).toHaveAttribute('title', 'Pitch curve: this instrument has one. Show it in the whole width');
    await strip.click();
    await expect(panel).toBeVisible();
    await expect(steps).toBeHidden();
    await page.getByRole('button', { name: 'All panels', exact: true }).click();
    await expect(steps).toBeVisible();
  });

  await test.step('the song has it when it is saved', async () => {
    const file = join(workDir, 'drum.mtrk'), at = await semis();
    await stubDialogs(app, { save: file });
    await fromTrkFile(page, /^Save\b(?! as)/);
    await expect.poll(() => existsSync(file)).toBe(true);
    const { bend } = (JSON.parse(readFileSync(file, 'utf8')) as { instruments: { bend: { points: { t: number; v: number }[]; loop: number } }[] }).instruments[0];
    expect([bend.points[0], bend.points[bend.points.length - 1], bend.loop]).toEqual([{ t: 0, v: at * 32 }, { t: 12, v: 0 }, -1]);
  });
});

test('a step of an instrument has a filter of its own while it lasts, chosen by a button or the right one, which the song keeps', async ({ workDir, app, page }) => {
  await openTracker(page);
  const steps = page.getByRole('region', { name: 'Steps', exact: true }), filter = page.getByRole('region', { name: 'Filter', exact: true }), undo = bar(page).getByRole('button', { name: /^Undo/ });
  const button = steps.getByRole('button', { name: /^Filter of this step: / }), sign = steps.locator('.trk-dstep .filter'), block = (n: number) => steps.getByRole('slider', { name: new RegExp(`^Step ${n} of 2: .*Pitch$`) });
  const item = (name: string) => page.getByRole('menuitemcheckbox', { name, exact: true });

  await test.step('there is nothing to choose while the instrument goes past the filter', async () => {
    await steps.getByRole('button', { name: 'Copy this step after it' }).click();
    await expect(block(2)).toBeVisible();
    await expect(button).toHaveCount(0);
    await filter.getByRole('button', { name: 'Own', exact: true }).click();
    await expect(button).toHaveAccessibleName('Filter of this step: As the filter is set');
  });

  await test.step('the button gives the step band-pass, and the step its letter', async () => {
    await block(1).click();
    await button.click();
    await item('Band-pass').click();
    await expect(button).toHaveAccessibleName('Filter of this step: Band-pass');
    await expect(sign).toHaveText(['B']);
    await expect(block(1)).toHaveAccessibleName(/, band-pass\. Pitch$/);
    await expect(undo).toHaveAccessibleName('Undo: Filter of a step');
  });

  await test.step('the right button on the other has the same, and takes it away', async () => {
    const choose = async (name: string) => { await block(2).click({ button: 'right' }); await page.getByRole('menuitem', { name: 'Filter', exact: true }).hover(); await item(name).click(); };
    await choose('Low and high');
    await expect(sign).toHaveText(['B', 'LH']);
    await choose('As the filter is set');
    await expect(sign).toHaveText(['B']);
  });

  await test.step('the song has it when it is saved', async () => {
    const file = join(workDir, 'band.mtrk');
    await stubDialogs(app, { save: file });
    await fromTrkFile(page, /^Save\b(?! as)/);
    await expect.poll(() => existsSync(file)).toBe(true);
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { version: number; instruments: { steps: { filter?: number }[] }[] };
    expect([saved.version, saved.instruments[0].steps.map(s => s.filter)]).toEqual([3, [2, undefined]]);
  });
});

/** where a place of the piano roll's grid is in the window: so many rows into the scene, on the line of a note */
const rollPlace = (page: Page, row: number, note: number) => page.locator('.trk-rv-grid').evaluate((el, [r, n]) => {
  const box = el.getBoundingClientRect(), s = getComputedStyle(el), px = parseFloat(s.getPropertyValue('--px')), h = parseFloat(s.getPropertyValue('--h'));
  return { x: box.left + r * px, y: box.top + (96 - n + 0.5) * h };
}, [row, note]);

test('notes are drawn in the piano roll, put on the beat, and seen shaded behind another voice\'s', async ({ page }) => {
  await openTracker(page);
  const roll = page.getByRole('region', { name: 'Piano roll', exact: true }), tools = roll.getByRole('toolbar', { name: 'Tools of the piano roll' });
  const notes = roll.getByRole('option'), said = roll.getByRole('status'), undo = bar(page).getByRole('button', { name: /^Undo/ }), C4 = 49;
  const place = (row: number, note: number) => rollPlace(page, row, note);
  const click = async (row: number, note: number, how: { button?: 'right'; key?: string } = {}) => {
    const at = await place(row + 0.5, note);
    if (how.key) await page.keyboard.down(how.key);
    await page.mouse.click(at.x, at.y, { button: how.button ?? 'left' });
    if (how.key) await page.keyboard.up(how.key);
  };

  await test.step('a click draws a note of a beat, and its right end drawn on makes it two', async () => {
    await page.keyboard.press('F3');
    await expect(roll).toBeVisible();
    await click(0, C4);
    await expect(notes).toHaveAccessibleName(/^C4, .*, row 0, 1 beat$/);
    const from = await place(3.9, C4), to = await place(7.9, C4);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, from.y);
    await page.mouse.move(to.x, to.y);
    await page.mouse.up();
    await expect(notes).toHaveAccessibleName(/^C4, .*, row 0, 2 beats$/);
    await expect(undo).toHaveAccessibleName('Undo: Length of a note');
  });

  await test.step('a note beside the beat: Quantize shows where it would go, and puts it there', async () => {
    await click(9, C4 + 4, { key: 'Alt' });
    await expect(notes.nth(1)).toHaveAccessibleName(/^E4, .*, row 9, 2 beats$/);
    const quantize = tools.getByRole('button', { name: 'Quantize to ½ beat' });
    await quantize.hover();
    await expect(roll.locator('.trk-rv-out.ahead')).toHaveCount(1);
    await quantize.click();
    await expect(notes.nth(1)).toHaveAccessibleName(/^E4, .*, row 8, 2 beats$/);
    await expect(said).toHaveText('1 note put on ½ beat');
  });

  await test.step('a voice plays one note at a time: what took another\'s place can go to a voice that is silent', async () => {
    await click(0, C4 + 7);
    await expect(said).toHaveText('Voice 1 plays one note at a time: G4 took the place of C4');
    await expect(notes).toHaveCount(2);
    await roll.getByRole('button', { name: 'G4 to Voice 2' }).click();
    await expect(said).toHaveText('G4 is in Voice 2');
    await expect(notes.first()).toHaveAccessibleName(/^C4, /);
  });

  await test.step('in voice 2 the notes of voice 1 are shaded behind, and the marked ones go by the keys', async () => {
    await roll.getByRole('group', { name: 'Voices' }).getByRole('button', { name: /^Voice 2/ }).click();
    await expect(roll.getByRole('listbox', { name: 'Notes of Voice 2, scene 1' })).toBeVisible();
    await expect(roll.locator('.trk-rv-shades i')).toHaveCount(2);
    await expect(notes).toHaveAccessibleName(/^G4, .*, row 0, /);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('ArrowRight');
    await expect(notes).toHaveAccessibleName(/^G5, .*, row 1, /);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect(notes).toHaveAccessibleName(/^G4, .*, row 0, /);
  });

  await test.step('the right button takes a note away, and Ctrl+Z has it back', async () => {
    await click(1, C4 + 7, { button: 'right' });
    await expect(notes).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(notes).toHaveCount(1);
  });

  await test.step('a press that puts a box away draws no note', async () => {
    const box = bar(page).getByRole('dialog', { name: 'Tempo' });
    await bar(page).getByRole('button', { name: 'Tempo', exact: true }).click();
    await expect(box).toBeVisible();
    await click(16, C4);
    await expect(box).toBeHidden();
    await expect(notes).toHaveCount(1);
    await click(16, C4);
    await expect(notes).toHaveCount(2);
    await page.keyboard.press('Control+z');
    await expect(notes).toHaveCount(1);
  });

  await test.step('a name typed for a pattern is that pattern\'s, also when the field is left for another scene', async () => {
    const list = page.getByRole('listbox', { name: /^Scenes: / }), name = roll.getByRole('textbox', { name: 'The pattern\'s name' });
    const sceneAt = (n: number) => page.getByRole('option', { name: new RegExp(`^Scene ${n}, `) }).locator('.trk-ar-name');
    if (!await list.isVisible()) await page.getByRole('button', { name: 'Show the arrangement' }).click();
    await page.getByRole('button', { name: 'Duplicate the scene' }).click();
    await expect(page.getByRole('option', { name: /^Scene \d+, / })).toHaveCount(2);
    // (the new scene has the same patterns: here voice 2 gets one of its own, so that they can be told apart)
    await roll.getByRole('button', { name: 'Menu of Voice 2' }).click();
    await page.getByRole('menuitem', { name: /^Make its own copy here/ }).click();
    await roll.getByRole('button', { name: 'Menu of Voice 2' }).click();
    await page.getByRole('menuitem', { name: 'Rename the pattern…' }).click();
    await name.fill('Answer');
    await sceneAt(1).click();
    await expect(name).toBeHidden();
    await expect(roll.locator('.trk-rt-pat')).not.toContainText('Answer');
    await sceneAt(2).click();
    await expect(roll.locator('.trk-rt-pat')).toContainText('Answer');
    await sceneAt(1).click();
  });

  await test.step('Space plays the scene, and the rows in Edit are the same song', async () => {
    await page.keyboard.press('Space');
    await plays(page);
    await expect(page.locator('.trk-place')).toContainText('0:01', { timeout: 15_000 });
    await page.keyboard.press('Space');
    await still(page);
    await page.keyboard.press('Shift+F3');
    await expect(grid(page)).toContainText('C-4 01');
    await expect(grid(page)).toContainText('E-4 01');
    await expect(grid(page)).toContainText('G-4 01');
  });
});

test('the effects are seen in the piano roll and set there: a slide is dragged, each has its sign and its box, and a button hides them', async ({ page }) => {
  await openTracker(page);
  const roll = page.getByRole('region', { name: 'Piano roll', exact: true }), tools = roll.getByRole('toolbar', { name: 'Tools of the piano roll' }), shown = tools.getByRole('button', { name: 'Effects', exact: true });
  const lane = roll.getByRole('group', { name: 'Effects of Voice 1' }), signs = lane.getByRole('img'), notes = roll.getByRole('option'), undo = bar(page).getByRole('button', { name: /^Undo/ }), commands = page.getByRole('listbox', { name: 'Commands' }), C4 = 49;
  const sign = (name: string, row: number) => lane.getByRole('img', { name: new RegExp(`^${name}, row ${row}: `) });
  const middle = async (of: Locator) => { const b = (await of.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  /** the mouse pressed there and moved so many rows and lines, in steps, and let go */
  const drag = async (from: { x: number; y: number }, rows: number, up: number) => {
    const [a, b] = [await rollPlace(page, 0, C4), await rollPlace(page, rows, C4 + up)], to = { x: from.x + b.x - a.x, y: from.y + b.y - a.y };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (const k of [0.4, 0.8, 1]) await page.mouse.move(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k);
  };
  const inLane = async (row: number) => { const b = (await lane.boundingBox())!, at = await rollPlace(page, row + 0.4, C4); return { x: at.x, y: b.y + b.height / 2 }; };

  await test.step('a slide is drawn from the end of a note, over the notes, and says where it comes to', async () => {
    await page.keyboard.press('F3');
    await expect(lane).toContainText('Click for an effect');
    const at = await rollPlace(page, 0.5, C4);
    await page.mouse.click(at.x, at.y);
    await expect(notes).toHaveAccessibleName(/^C4, .*, row 0, 1 beat$/);
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(notes).toHaveAccessibleName(/^C4, .*, row 0, 2 beats$/);
    await drag(await middle(roll.locator('.trk-fk.new circle')), 0, 4);
    await expect(roll.locator('.trk-fx-tip')).toHaveText('E4 +4');
    await page.mouse.up();
    await expect(sign('Slide up', 4)).toHaveAccessibleName('Slide up, row 4: C4 to E4');
    await expect(undo).toHaveAccessibleName('Undo: Draw a slide');
    await expect(roll.locator('.trk-fw path.on:not(.after)')).toHaveCount(1);
  });

  await test.step('its end dragged down makes it a slide down, dragged to the left a shorter one; the keys go on from there', async () => {
    await drag(await middle(roll.locator('.trk-fk.end circle')), -2, -7);
    await page.mouse.up();
    await expect(sign('Slide down', 4)).toHaveAccessibleName('Slide down, row 4: C4 to A3');
    await expect(roll.locator('.trk-rf-fx')).toContainText('Slide down');
    await expect(roll.locator('.trk-rl-pair').nth(1)).toHaveText('Length↔½ beat');
    await page.keyboard.press('ArrowDown');
    await expect(sign('Slide down', 4)).toHaveAccessibleName('Slide down, row 4: C4 to G#3');
    await page.keyboard.press('ArrowLeft');
    await expect(sign('Slide down', 3)).toHaveAccessibleName('Slide down, row 3: C4 to G#3');
    await expect(notes).toHaveAccessibleName(/^C4, .*, row 0, 2 beats$/);
  });

  await test.step('a click in the lane has the list, and what is chosen has a sign and opens its box', async () => {
    const at = await inLane(6);
    await page.mouse.click(at.x, at.y);
    await expect(commands.getByRole('option', { name: /^3/ })).toHaveCount(0);
    await commands.getByRole('option', { name: /Vibrato/ }).click();
    const box = page.getByRole('dialog', { name: 'Vibrato' }), wave = box.getByRole('slider', { name: 'Vibrato speed and depth' });
    await expect(box).toBeVisible();
    await expect(undo).toHaveAccessibleName('Undo: Put: vibrato');
    const before = await wave.getAttribute('aria-valuetext');
    await wave.press('ArrowUp');
    await expect(wave).not.toHaveAttribute('aria-valuetext', before!);
    await expect(roll.locator('.trk-fw path.wave')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(signs).toHaveCount(2);
  });

  await test.step('a press beside an open box puts it away and draws nothing', async () => {
    const at = await inLane(6), other = await rollPlace(page, 16.5, C4 + 3), box = page.getByRole('dialog', { name: 'Vibrato' });
    await page.mouse.click(at.x, at.y);
    await expect(box).toBeVisible();
    await page.mouse.click(other.x, other.y);
    await expect(box).toBeHidden();
    await expect(notes).toHaveCount(1);
  });

  await test.step('a sign is dragged to another row, and the right button takes it away', async () => {
    await drag(await inLane(6), -5, 0);
    await page.mouse.up();
    await expect(sign('Vibrato', 1)).toBeVisible();
    await expect(undo).toHaveAccessibleName('Undo: Move an effect');
    const at = await inLane(1);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect(sign('Vibrato', 1)).toHaveCount(0);
    await expect(signs).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(sign('Vibrato', 1)).toBeVisible();
  });

  await test.step('Escape while a slide is dragged puts it back as it was', async () => {
    const steps = await undo.getAttribute('aria-label');
    await drag(await middle(roll.locator('.trk-fk.end circle')), 1, 6);
    await expect(roll.locator('.trk-fx-tip')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(sign('Slide down', 3)).toHaveAccessibleName('Slide down, row 3: C4 to G#3');
    expect(await undo.getAttribute('aria-label')).toBe(steps);
  });

  await test.step('a glide: the second of two notes that meet is slid to from the first', async () => {
    const at = await rollPlace(page, 8.5, C4 + 7);
    await page.mouse.click(at.x, at.y);
    await expect(notes).toHaveCount(2);
    await drag(await middle(roll.locator('.trk-fk.glide circle')), 2, 0);
    await page.mouse.up();
    await expect(sign('Glide to the note', 8)).toHaveAccessibleName(/^Glide to the note, row 8: G#3 to G4 in /);
    await expect(undo).toHaveAccessibleName('Undo: Draw a glide');
  });

  await test.step('the button hides all of it, and the notes are drawn as without it; it is remembered', async () => {
    await expect(shown).toHaveAttribute('aria-pressed', 'true');
    await shown.click();
    await expect(lane).toHaveCount(0);
    await expect(roll.locator('.trk-fw')).toHaveCount(0);
    await expect(notes).toHaveCount(2);
    await page.keyboard.press('Shift+F3');
    await expect(grid(page)).toContainText('G-4 01 3');
    await page.keyboard.press('F3');
    await expect(roll).toBeVisible();
    await expect(shown).toHaveAttribute('aria-pressed', 'false');
    await expect(lane).toHaveCount(0);
    await shown.click();
    await expect(signs).toHaveCount(3);
  });
});

test('rows of the scene are picked on the bars over the piano roll, the left button where they begin and the right one where they end: they go round, and are written in', async ({ page }) => {
  await openTracker(page);
  const roll = page.getByRole('region', { name: 'Piano roll', exact: true }), said = roll.getByRole('status'), notes = roll.getByRole('option'), all = roll.getByRole('button', { name: 'Play all of the scene again' }), at = page.locator('.trk-place b');
  /** a press on the bars, a little into a row, let go over another one */
  const bars = async (button: 'left' | 'right', row: number, to = row) => {
    const b = (await roll.locator('.trk-rv-ruler').boundingBox())!, x = async (r: number) => (await rollPlace(page, r + 0.1, 49)).x;
    await page.mouse.move(await x(row), b.y + b.height / 2);
    await page.mouse.down({ button });
    if (to !== row) for (const k of [0.5, 1]) await page.mouse.move(await x(row + (to - row) * k), b.y + b.height / 2);
    await page.mouse.up({ button });
  };
  /** the bars the song is in for so long, ms */
  const barsPlayed = async (ms: number) => {
    const seen = new Set<string>();
    for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(40)) seen.add((await at.innerText()).split('.')[0]);
    return [...seen].sort();
  };

  await test.step('a click with each button, and what goes round is said and shown; no menu opens', async () => {
    await page.keyboard.press('F3');
    await expect(roll).toBeVisible();
    await expect(all).toBeHidden();
    await bars('left', 16);
    await expect(said).toHaveText('Space plays bars 2 to 4 round and round');
    await bars('right', 32);
    await expect(said).toHaveText('Space plays bar 2 round and round');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(at).toHaveText('2.1');
    const band = (await roll.locator('.trk-rv-ruler > u').boundingBox())!, a = await rollPlace(page, 16, 49), b = await rollPlace(page, 32, 49);
    expect(Math.abs(band.x - a.x) + Math.abs(band.x + band.width - b.x)).toBeLessThan(3);
  });

  await test.step('Space plays those rows round and round, and a key held over their end is a note to there', async () => {
    await page.keyboard.press('Space');
    await plays(page);
    await expect(at).toHaveText('2.4');
    await page.keyboard.down('q');
    await expect(at).toHaveText('2.2');
    await page.keyboard.up('q');
    expect(await barsPlayed(4500)).toEqual(['2']);
    await page.keyboard.press('Space');
    await still(page);
    await expect(notes).toHaveCount(1);
    const [, row, length] = /, row (\d+), (.*)$/.exec((await notes.getAttribute('aria-label'))!)!, end = (await notes.boundingBox())!, b = await rollPlace(page, 32, 49);
    expect(Number(row)).toBeGreaterThan(26); expect(Number(row)).toBeLessThan(32); expect(length).not.toMatch(/bar/);
    expect(Math.abs(end.x + end.width - b.x)).toBeLessThan(4);
  });

  await test.step('they are drawn along with the pointer as the song goes, which comes after', async () => {
    await page.keyboard.press('Space');
    await plays(page);
    await bars('right', 48, 64);
    await expect(said).toHaveText('Space plays bars 2 to 4 round and round');
    await bars('left', 16, 48);
    await expect(said).toHaveText('Space plays bar 4 round and round');
    await expect(at).toHaveText(/^4\./);
    expect(await barsPlayed(3000)).toEqual(['4']);
  });

  await test.step('the loop beside the bars has all of the scene again, and so has Ctrl+Space with the rows kept', async () => {
    await all.click();
    await expect(all).toBeHidden();
    await expect(at).toHaveText(/^1\./, { timeout: 15_000 });
    await page.keyboard.press('Space');
    await still(page);
    await bars('left', 32);
    await page.keyboard.press('Control+Space');
    await expect(at).toHaveText(/^1\./);
    await expect(at).toHaveText(/^2\./);
    await page.keyboard.press('Space');
    await still(page);
    await bar(page).getByRole('button', { name: 'Loop the scene' }).click();
    await plays(page);
    await expect(at).toHaveText(/^3\./);
    expect(await barsPlayed(5000)).toEqual(['3', '4']);
    await page.keyboard.press('Space');
    await still(page);
  });
});

test('the knobs of the effects are in the way of no notes, and a sign opens its box by a click, with a note marked, and by a double click', async ({ page }) => {
  await openTracker(page);
  const roll = page.getByRole('region', { name: 'Piano roll', exact: true }), lane = roll.getByRole('group', { name: 'Effects of Voice 1' }), signs = lane.getByRole('img'), notes = roll.getByRole('option'), commands = page.getByRole('listbox', { name: 'Commands' }), C4 = 49;
  const box = page.getByRole('dialog', { name: 'Vibrato' }), wave = box.getByRole('slider', { name: 'Vibrato speed and depth' }), inLane = async (row: number) => { const b = (await lane.boundingBox())!, at = await rollPlace(page, row + 0.4, C4); return { x: at.x, y: b.y + b.height / 2 }; };

  await test.step('a scale is drawn by one click after another, each right by the knob for a slide of the note before', async () => {
    await page.keyboard.press('F3');
    for (let k = 0; k < 4; k++) {
      const at = await rollPlace(page, 4 * k + 0.2, C4 + k);
      await page.mouse.click(at.x, at.y);
      await expect(notes).toHaveCount(k + 1);
      await expect(roll.locator('.trk-fk.new')).toHaveCount(1);
    }
    await expect(signs).toHaveCount(0);
  });

  await test.step('an effect put in the lane has its box, and there its keys: Escape puts that away', async () => {
    const at = await inLane(1);
    await page.mouse.click(at.x, at.y);
    await commands.getByRole('option', { name: /Vibrato/ }).click();
    await expect(wave).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(signs).toHaveCount(1);
  });

  await test.step('with a note marked a click on the sign picks the effect instead, and opens the box', async () => {
    const on = await rollPlace(page, 9.5, C4 + 2), at = await inLane(1);
    await page.mouse.click(on.x, on.y);
    await expect(notes.nth(2)).toHaveAttribute('aria-selected', 'true');
    await page.mouse.click(at.x, at.y);
    await expect(box).toBeVisible();
    await expect(notes.nth(2)).toHaveAttribute('aria-selected', 'false');
  });

  await test.step('its knob dragged away and back leaves what there was', async () => {
    const was = (await wave.getAttribute('aria-valuetext'))!, b = (await wave.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 20, y - 12, { steps: 4 });
    await expect(wave).not.toHaveAttribute('aria-valuetext', was);
    await page.mouse.move(x, y, { steps: 4 });
    await page.mouse.up();
    await expect(wave).toHaveAttribute('aria-valuetext', was);
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
  });

  await test.step('a double click has the box open too', async () => {
    const at = await inLane(1);
    await page.mouse.dblclick(at.x, at.y);
    await expect(box).toBeVisible();
    await expect(notes).toHaveCount(4);
  });
});

test('the instruments are moved to the left side, beside the scenes, in all three views, and back', async ({ page }) => {
  await openTracker(page);
  await fromTrkFile(page, 'Open the demo song');
  await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
  const list = page.getByRole('complementary', { name: 'Instruments and samples', exact: true }), scenes = page.locator('.trk-ar'), part = (name: string) => page.getByRole('region', { name, exact: true });
  const toLeft = list.getByRole('button', { name: 'Move the instruments and samples to the left side' }), toRight = list.getByRole('button', { name: 'Move the instruments and samples to the right side' });
  const box = async (x: Locator) => { const b = (await x.boundingBox())!; return { left: Math.round(b.x), right: Math.round(b.x + b.width), y: b.y + b.height / 2 }; };
  /** the parts stand in this order from the left, and none over another */
  const inOrder = (...parts: Locator[]) => expect(async () => { const at = await Promise.all(parts.map(box)); for (let i = 1; i < at.length; i++) expect(at[i].left).toBeGreaterThanOrEqual(at[i - 1].right); }).toPass({ timeout: 5_000 });

  await test.step('one press, and it stands between the scenes and the patterns', async () => {
    await inOrder(scenes, part('Patterns'), list);
    // (a double-click moves it once: the second press would be the samples' Mute or Solo, which stand there then)
    await toLeft.dblclick();
    await inOrder(scenes, list, part('Patterns'));
    for (const what of ['Mute', 'Solo']) await expect(part('Patterns').getByRole('button', { name: `${what} Samples` })).toHaveAttribute('aria-pressed', 'false');
    // (the arrow is no instrument: F2 after it plays the scene, and does not ask for a name)
    await page.keyboard.press('F2');
    await plays(page);
    await page.keyboard.press('Space');
    await still(page);
  });

  await test.step('Tab goes there from the scenes, also when the cursor has moved', async () => {
    await page.keyboard.press('ArrowRight');
    await scenes.getByLabel('Rows of scene 10').focus();
    await page.keyboard.press('Tab');
    await expect(toRight).toBeFocused();
  });

  await test.step('it is drawn wider by its right edge there, and the ready-made sounds open at the right of it', async () => {
    const was = await box(list), edge = await box(page.getByRole('separator', { name: 'The width of the instruments' })), sounds = page.getByRole('dialog', { name: 'Ready-made sounds' });
    await page.mouse.move(edge.left + 2, edge.y);
    await page.mouse.down();
    await page.mouse.move(edge.left + 42, edge.y);
    await page.mouse.up();
    await expect.poll(async () => (await box(list)).right - was.right).toBe(40);
    await list.getByRole('button', { name: 'Add an instrument' }).click();
    await inOrder(list, sounds);
    // (and go with it to another view, where it stands elsewhere)
    await bar(page).getByRole('button', { name: 'Live', exact: true }).click();
    await inOrder(list, sounds);
    await bar(page).getByRole('button', { name: 'Edit', exact: true }).click();
    await inOrder(scenes, list, sounds);
    // (or to the other side; a double-click on the arrow presses nothing in them, and does not put them away)
    await toRight.dblclick();
    await inOrder(sounds, list);
    await expect(sounds.getByRole('checkbox', { name: 'Play as I point' })).not.toBeChecked();
    await toLeft.click();
    await inOrder(scenes, list, sounds);
    // (an instrument pressed beside them has the keys, and Escape puts them away all the same)
    await list.getByRole('option').nth(4).click();
    await expect(sounds).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sounds).toBeHidden();
  });

  await test.step('it is there in the piano roll and in Live too, and the next time', async () => {
    await page.keyboard.press('F3');
    await inOrder(scenes, list, part('Piano roll'));
    await page.keyboard.press('F3');
    await inOrder(list, part('Live'));
    // (a double-click on the button that folds it does that alone: the tempo's Slower or Tap may come under the pointer)
    const tempo = part('Live').locator('.trk-lv-bpm'), was = await tempo.textContent();
    await list.getByRole('button', { name: 'Fold the instruments and samples away' }).dblclick();
    const strip = page.getByRole('complementary', { name: 'Instruments and samples, folded' });
    await inOrder(strip, part('Live'));
    await expect(tempo).toHaveText(was!);
    await strip.getByRole('button', { name: 'Show the instruments and samples' }).click();
    await inOrder(list, part('Live'));
    // (the tab that was shown is shown again)
    await page.reload();
    await expect(part('Live')).toBeVisible({ timeout: 30_000 });
    await inOrder(list, part('Live'));
  });

  await test.step('and back to the right', async () => {
    await toRight.click();
    await inOrder(part('Live'), list);
    await bar(page).getByRole('button', { name: 'Edit', exact: true }).click();
    await inOrder(scenes, part('Patterns'), list);
  });
});

test('clips are started live, and unsaved work is asked about before another song is opened', async ({ page }) => {
  await openTracker(page);
  await fromTrkFile(page, 'Open the demo song');
  await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
  await bar(page).getByRole('button', { name: 'Live', exact: true }).click();
  const live = page.getByRole('region', { name: 'Live', exact: true });
  const pad = live.getByRole('button', { name: /^Voice 1, scene 1: / });

  await test.step('a pad starts its clip and is seen to play, another waits for its turn', async () => {
    await expect(pad).toHaveAccessibleName(/stopped$/);
    await pad.click();
    await expect(pad).toHaveAccessibleName(/playing$/, { timeout: 15_000 });
    await live.getByRole('button', { name: /^Voice 2, scene 1: / }).click();
    await expect(live.getByRole('button', { name: /^Voice 2, scene 1: / })).toHaveAccessibleName(/playing$/, { timeout: 15_000 });
  });

  await test.step('the voice\'s head shows the instrument it sounds with, to be shaped', async () => {
    await live.getByRole('button', { name: 'Voice 2: shape Pluck', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'The instrument\'s name' })).toHaveValue('Pluck');
  });

  await test.step('Space stops all at the next bar, the large button at once', async () => {
    await page.keyboard.press('Space');
    await expect(pad).toHaveAccessibleName(/stopped$/, { timeout: 15_000 });
    await page.keyboard.press('Space');
    await expect(pad).toHaveAccessibleName(/playing$/, { timeout: 15_000 });
    await live.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(pad).toHaveAccessibleName(/stopped$/);
  });

  await test.step('a changed song is not thrown away without asking', async () => {
    await bar(page).getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('slider', { name: 'Release', exact: true }).press('ArrowLeft');
    await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk, not saved');
    await fromTrkFile(page, 'New song');
    const ask = page.locator('.trk-dialogs').getByRole('dialog');
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk, not saved');
    await fromTrkFile(page, 'New song');
    await ask.getByRole('button', { name: /without saving|Do not save|Don.t save/ }).click();
    await expect(title(page)).toHaveAccessibleName('Song info: Untitled song');
  });
});

test('a set is recorded live: its sound is saved, and its clips become a scene', async ({ workDir, app, page }) => {
  await openTracker(page);
  await fromTrkFile(page, 'Open the demo song');
  await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
  // (back from Edit is the last of the three views)
  await page.keyboard.press('Shift+F3');
  const live = page.getByRole('region', { name: 'Live', exact: true }), set = live.getByRole('group', { name: 'The set you recorded' });
  const pad = live.getByRole('button', { name: /^Voice 1, scene 1: / }), taken = live.getByRole('button', { name: /^Scene 11, / });

  await test.step('F4 records, Space starts the scene, and F4 ends the set while the music goes on', async () => {
    await page.keyboard.press('F4');
    await expect(live.getByRole('button', { name: 'Stop recording the set' })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(pad).toHaveAccessibleName(/playing$/, { timeout: 15_000 });
    await expect(live.getByRole('timer', { name: 'Bar and beat' })).toContainText('3.', { timeout: 30_000 });
    await page.keyboard.press('F4');
    await expect(set.getByRole('status')).toContainText(/^\d bars, 0:\d\d of sound/, { timeout: 15_000 });
    await expect(live.getByRole('button', { name: 'Record the set' })).toBeVisible();
    await expect(pad).toHaveAccessibleName(/playing$/);
  });

  await test.step('its sound is a .wav that is not silent', async () => {
    const wav = join(workDir, 'set.wav');
    await stubDialogs(app, { save: wav });
    await set.getByRole('button', { name: 'Save the sound (.wav)…' }).click();
    await expect(toast(page, /^Saved .*set\.wav/)).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => existsSync(wav)).toBe(true);
    const b = readFileSync(wav), rate = b.readUInt32LE(24), channels = b.readUInt16LE(22), bytes = b.readUInt32LE(40);
    expect([b.toString('latin1', 0, 4), b.toString('latin1', 8, 12), b.readUInt16LE(34)]).toEqual(['RIFF', 'WAVE', 16]);
    expect(b.length).toBe(44 + bytes);
    expect(bytes / 2 / channels / rate).toBeGreaterThan(2);
    let loud = 0;
    for (let at = 44; at + 1 < b.length; at += 2) loud = Math.max(loud, Math.abs(b.readInt16LE(at)));
    expect(loud).toBeGreaterThan(1000);
  });

  await test.step('made into a scene it is a new row of pads, and nothing stops', async () => {
    await expect(taken).toHaveCount(0);
    await set.getByRole('button', { name: 'Add it to the song as scenes' }).click();
    await expect(set.getByRole('button', { name: 'Added to the song' })).toBeDisabled();
    await expect(taken).toHaveAccessibleName(/^Scene 11, Take 1/);
    await expect(taken).toBeInViewport();
    await expect(pad).toHaveAccessibleName(/playing$/);
    await set.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(set).toBeHidden();
  });

  await test.step('the new scene is played with Space, once all is stopped', async () => {
    await live.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(pad).toHaveAccessibleName(/stopped$/);
    await page.keyboard.press('Space');
    await expect(taken).toHaveAccessibleName(/, playing/, { timeout: 15_000 });
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    await expect(live.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });
});

test('Add to library as a .sid in File puts the song among the library\'s SIDs, once', async ({ page, userData }) => {
  await openTracker(page);
  await fromTrkFile(page, 'Add to library as a .sid');
  await expect(toast(page, 'The song has no notes yet')).toBeVisible();
  await fromTrkFile(page, 'Open the demo song');
  await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
  await fromTrkFile(page, 'Add to library as a .sid');
  await expect(toast(page, /^Added to the library: SIDs\\.*Ratatosk.*\.sid/)).toBeVisible();
  const dir = join(userData, 'library', 'SIDs'), [file, ...more] = readdirSync(dir);
  expect(more).toEqual([]);
  expect(readFileSync(join(dir, file)).subarray(0, 4).toString('latin1')).toBe('RSID');
  await fromTrkFile(page, 'Add to library as a .sid');
  await expect(toast(page, 'This song is in the library already, as Ratatosk')).toBeVisible();
  expect(readdirSync(dir)).toHaveLength(1);
  // (the song is as it was: it is in no file of its own yet, and nothing is changed)
  await expect(title(page)).toHaveAccessibleName('Song info: Ratatosk');
  await page.getByRole('tab', { name: 'Library', exact: true }).click();
  await expect(page.getByText('Ratatosk').first()).toBeVisible();
});

test('a .sid by someone else is listened to and written down', async ({ workDir, app, page }) => {
  // A player of a few bytes: init sets the sound up, play counts frames and starts a note anew each 60 of them
  const code = Uint8Array.of(
    0xa9, 0x0f, 0x8d, 0x18, 0xd4, 0xa9, 0x09, 0x8d, 0x05, 0xd4, 0xa9, 0x00, 0x8d, 0x06, 0xd4, 0x85, 0xfb, 0x60, // $1000 init
    0xa5, 0xfb, 0xd0, 0x0f, 0xa9, 0x67, 0x8d, 0x00, 0xd4, 0xa9, 0x11, 0x8d, 0x01, 0xd4, 0xa9, 0x21, 0x8d, 0x04, 0xd4, // $1012 play
    0xe6, 0xfb, 0xa5, 0xfb, 0xc9, 0x0c, 0xd0, 0x05, 0xa9, 0x20, 0x8d, 0x04, 0xd4, 0xc9, 0x3c, 0xd0, 0x04, 0xa9, 0x00, 0x85, 0xfb, 0x60);
  const file = join(workDir, 'other.sid');
  writeFileSync(file, makePsid(code, 0x1000, 0x1000, 0x1012, 'Somebody else'));
  await openTracker(page);
  await stubDialogs(app, { open: [file] });
  await fromTrkFile(page, /^Import a \.sid/);
  const dialog = page.getByRole('dialog', { name: 'Import a .sid' });
  await expect(dialog).toContainText('Somebody else', { timeout: 30_000 });
  // (nothing is asked: it is listened to at once, until it goes round, and Enter opens the song)
  await expect(dialog).toContainText(/Mimir listened to Somebody else until it went round, after \d:\d\d, and wrote it down/, { timeout: 60_000 });
  if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'sid-import-made.png') });
  await expect(dialog.getByRole('button', { name: 'Open the song' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(title(page)).toHaveAccessibleName(/^Song info: Somebody else/);
  await expect(grid(page)).toContainText(/C-4/);
});

test('of a .sid with several songs the one that is picked is listened to', async ({ workDir, app, page }) => {
  // (a note each 60 frames: C-4 in the first song, C-5 in the second, and none in the third)
  const code = assemble({ 'a.asm': `* = $1000
init: tax
        lda lows,x
        sta low
        lda highs,x
        sta high
        lda #$0f
        sta $d418
        lda #$09
        sta $d405
        lda #0
        sta $d406
        sta $fb
        rts
play: lda $fb
        bne on
        lda low
        sta $d400
        lda high
        sta $d401
        beq on
        lda #$21
        sta $d404
on: inc $fb
        lda $fb
        cmp #12
        bne off
        lda #$20
        sta $d404
off: cmp #60
        bne end
        lda #0
        sta $fb
end: rts
low: .byte 0
high: .byte 0
lows: .byte $67, $cf, 0
highs: .byte $11, $22, 0
last:` }, 'a.asm'), at = (name: string) => Number(code.symbols.get(name));
  const file = join(workDir, 'three.sid');
  writeFileSync(file, makePsid(code.mem.slice(0x1000, at('last')), 0x1000, 0x1000, at('play'), 'Three songs', false, 0, 3));
  await openTracker(page);
  await stubDialogs(app, { open: [file] });
  await fromTrkFile(page, /^Import a \.sid/);
  const dialog = page.getByRole('dialog', { name: 'Import a .sid' }), which = dialog.getByRole('combobox', { name: 'Which song' }), open = dialog.getByRole('button', { name: 'Open the song' });
  await expect(which).toHaveValue('1', { timeout: 30_000 });
  await expect(open).toBeEnabled({ timeout: 60_000 });
  await which.selectOption('3');
  await expect(dialog.getByRole('alert')).toContainText('There is nothing to take from this .sid', { timeout: 60_000 });
  await expect(open).toHaveCount(0);
  await which.selectOption('2');
  await expect(dialog).toContainText('Mimir listened to song 2 of Three songs until it went round', { timeout: 60_000 });
  if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'sid-import-songs.png') });
  // (one that was listened to before is there at once)
  await which.selectOption('3');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await which.selectOption('2');
  await open.click();
  await expect(dialog).toBeHidden();
  await expect(grid(page)).toContainText('C-5');
  await expect(grid(page)).not.toContainText('C-4');
});
