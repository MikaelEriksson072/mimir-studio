/* Page helpers for the e2e tests. The app has no test ids; these use its roles, labels and the
 * class names of the listing, status bar and toasts. */
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

export interface ListingRow {
  /** address column as shown (lower-case hex, '' for lines without bytes) */
  adr: string;
  /** source text; the block description for header rows */
  text: string;
  hdr: boolean;
  /** block type chip of a header row ('' for other rows) */
  chip: string;
  /** header of a block whose type was set by the user */
  user: boolean;
}

export const listing = (page: Page): Locator => page.getByLabel('Disassembly listing');
export const statusBar = (page: Page): Locator => page.locator('footer.statusbar');
/** a notice: a box in the window's corner, or (while the re-assembler's debugger is on) the status bar's line */
export const toast = (page: Page, text: string | RegExp): Locator => page.locator('.toasts .toast, footer.statusbar .sb-notice', { hasText: text });
/** column `col` of a loader tab's rows marked as a file in the project (`aria-current`, a line on the left) */
export const inProject = (table: Locator, col: number): Locator => table.locator('tbody tr[aria-current="true"]').locator(`td:nth-child(${col})`);

/** A switch of a C64 screen's Views (the icon in its head opens them, and they are put away again after): `on` sets
 *  it (Watch puts them away itself); without it the switch is only read. Its state then. */
/** `run` with the Graphics or the Memory tab's View box open (spec 14.5, Vyns inställningar: the settings in a box under
 *  the icon in the view's head, the settings' names in the view as before), closed with Esc afterwards if it still is
 *  (it covers part of the picture; a click outside it, on the picture say, has closed it already) */
export async function inViewBox(page: Page, name: 'Graphics view' | 'Memory view', run: () => Promise<void>): Promise<void> {
  const box = page.getByRole('dialog', { name });
  if (!await box.isVisible()) await page.getByRole('button', { name, exact: true }).click();
  await expect(box).toBeVisible();
  await run();
  if (await box.isVisible()) {
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
  }
}

/** a switch of the listing's view (spec 10, Listningens vy: the box under the icon in the listing's top right corner,
 *  Data as code, Offset, Cycles, Text columns): set when `on` is given; gives what it is. Esc closes the box and gives
 *  the keys back to the listing */
export async function listingView(page: Page, name: string, on?: boolean): Promise<boolean> {
  const box = page.getByRole('dialog', { name: 'Listing view' });
  if (!(await box.isVisible())) await page.getByRole('button', { name: 'Listing view', exact: true }).click();
  const sw = box.getByRole('switch', { name, exact: true });
  await expect(sw).toBeVisible();
  if (on != null && (await sw.isChecked()) !== on) await sw.click();
  const now = on ?? (await sw.isChecked());
  await expect(sw).toBeChecked({ checked: now });
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  return now;
}

/** the listing's left column, in its view's box: picked when `to` is given; gives the one picked */
export async function listingColumn(page: Page, to?: 'Address' | 'Line'): Promise<'Address' | 'Line'> {
  const box = page.getByRole('dialog', { name: 'Listing view' });
  if (!(await box.isVisible())) await page.getByRole('button', { name: 'Listing view', exact: true }).click();
  const col = box.getByRole('group', { name: 'Left column' });
  if (to) { await col.getByRole('button', { name: to, exact: true }).click(); await expect(col.getByRole('button', { name: to, exact: true })).toHaveAttribute('aria-pressed', 'true'); }
  const now = (await col.getByRole('button', { name: 'Line', exact: true }).getAttribute('aria-pressed')) === 'true' ? 'Line' : 'Address';
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  return now;
}

/** a folder of templates opened, if it is closed (they are, until opened), on the Scripts dashboard or in the editor's
 *  list, whichever is shown (the open folders are the same in both); its list */
export async function templateFolder(page: Page, lang: 'JavaScript' | 'Python' | 'Assembler'): Promise<Locator> {
  const folder = page.getByRole('button', { name: `${lang} templates`, exact: true });
  if ((await folder.getAttribute('aria-expanded')) !== 'true') await folder.click();
  await expect(folder).toHaveAttribute('aria-expanded', 'true');
  return page.getByRole('list', { name: `${lang} templates`, exact: true });
}

/** a script of the library's list (the dashboard's or the editor's, whichever is shown), opened if it is not: its row
 *  with what it is for, its code, its colour and Add to the project, Copy, Show in folder and Remove */
export async function libScript(page: Page, name: string): Promise<Locator> {
  const item = page.getByRole('list', { name: 'Library', exact: true }).getByRole('listitem').filter({ has: page.locator('.cl-name', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
  const row = item.locator('.cl-row');
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  return item;
}

/** an Assembler project's macro and code libraries at the foot of the Assembler's file list, the Assembler tab shown
 *  (its file list unfolded) and the libraries opened upward if they are folded down (spec 10.8): their region */
export async function openCodeLib(page: Page): Promise<Locator> {
  const dock = page.getByRole('region', { name: 'Macros and code', exact: true });
  const toggle = dock.getByRole('button', { name: 'Macros and code', exact: true });
  if (!(await dock.isVisible())) {
    await page.getByRole('tab', { name: 'Assembler', exact: true }).click();
    const unfold = page.getByRole('button', { name: 'Unfold the file list' });
    if (await unfold.isVisible()) await unfold.click();
  }
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  return dock;
}

export async function screenView(screen: Locator, name: string, on?: boolean): Promise<boolean> {
  const page = screen.page(), box = page.getByRole('dialog', { name: 'Views' });
  if (!(await box.isVisible())) await screen.getByRole('button', { name: 'Views', exact: true }).click();
  const sw = box.getByRole('switch', { name, exact: true });
  await expect(sw).toBeVisible();
  if (on != null && (await sw.isChecked()) !== on) await sw.click();
  const now = on ?? (await sw.isChecked());
  // (Esc: the box has the focus, so the key is not the C64's RUN/STOP)
  if (await box.isVisible()) { await expect(sw).toBeChecked({ checked: now }); await page.keyboard.press('Escape'); }
  await expect(box).toBeHidden();
  return now;
}

/** An element's box once it stays where it is. The C64 screen's picture is drawn once at 1× as its tab opens and then
 *  fitted to its column, and a place worked out from the box of that first frame is another line of the fitted one
 *  (line 224 for line 200 in a column 319 pixels wide); a row of the listing is on its way while the listing scrolls
 *  to it, and a pointer put where it was a moment ago is on another row when it gets there. */
export async function settledBox(el: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const got = { box: null as Awaited<ReturnType<Locator['boundingBox']>>, was: '' };
  await expect.poll(async () => {
    got.box = await el.boundingBox();
    const now = JSON.stringify(got.box), same = !!got.box && now === got.was;
    got.was = now;
    return same;
  }, { intervals: [60], timeout: 10_000 }).toBe(true);
  return got.box!;
}

/** Wait until the analysis worker delivered the first listing, and (a new project has the deep analysis on) the deep
 *  analysis took the place of the normal one shown first: a test starts from where the listing stays. */
export async function waitForListing(page: Page): Promise<void> {
  await expect(listing(page).locator('.row').first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => statusBar(page).textContent(), { timeout: 30_000 }).toMatch(/analysis [\d.]+ ms · render [\d.]+ ms \(worker\)(?! · deep analysis)/);
}

/**
 * Every row of the virtualized listing: scrolls through it one screen at a time, collects the
 * rendered rows by position and restores the scroll position.
 */
export async function listingRows(page: Page): Promise<ListingRow[]> {
  return listing(page).evaluate(async (el: HTMLElement) => {
    const frames = (n: number) => new Promise<void>(done => { const step = () => (n-- > 0 ? requestAnimationFrame(step) : done()); step(); });
    const rows = new Map<number, { adr: string; text: string; hdr: boolean; chip: string; user: boolean }>();
    const start = el.scrollTop;
    for (let y = 0; ; y += Math.max(100, el.clientHeight - 40)) {
      el.scrollTop = y;
      await frames(3);
      for (const r of el.querySelectorAll<HTMLElement>('.row')) {
        const hdr = r.classList.contains('hdr');
        rows.set(parseFloat(r.style.top), {
          adr: r.querySelector('.adr')?.textContent ?? '',
          text: (hdr ? r.querySelector('.hdr-text') : r.querySelector('.src'))?.textContent ?? r.textContent ?? '',
          hdr,
          chip: r.querySelector('.hdr-chip')?.textContent ?? '',
          user: !!r.querySelector('.hdr-user'),
        });
      }
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) break;
    }
    el.scrollTop = start;
    await frames(2);
    return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r);
  });
}

/** How often `name` appears as a whole identifier in the rows. */
export function occurrences(rows: ListingRow[], name: string): number {
  const re = new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`, 'g');
  return rows.reduce((n, r) => n + (r.text.match(re)?.length ?? 0), 0);
}

/** The side panel's section `name` (Files, Loaders, What to pack…), opened: every section is closed when the app starts. */
export async function openSection(page: Page, name: string): Promise<Locator> {
  const section = page.getByRole('region', { name, exact: true });
  // (one with nothing in it is a name in the dimmed line under the cards, spec 14.1 Tomma sektioner: a click opens it)
  const empty = emptySections(page).getByRole('button', { name, exact: true });
  if (!await section.count() && await empty.count()) await empty.click();
  const toggle = section.locator('.sec-toggle');
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  return section;
}

/** The dimmed line under the Explorer's cards with the names of the sections that hold nothing (spec 14.1, Tomma
 *  sektioner): `toHaveText` of its buttons says which */
export function emptySections(page: Page): Locator {
  return page.getByRole('group', { name: 'Sections with nothing in them' });
}

/** The files in the Explorer's Files section, which is opened for it: a load folds it up (spec 14.1), so it is opened
 *  again until the names are there (a load still on its way folds it once more). */
export async function expectFiles(page: Page, names: (string | RegExp)[]): Promise<void> {
  await expect(async () => {
    await openSection(page, 'Files');
    await expect(page.locator('.file-name')).toHaveText(names, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
}

/** G opens "Go to address, label or range"; Enter jumps there, or selects the range ("$2000-$27ff"). A label that a
 *  change has just made (a script's .name) is the dialog's once the analysis has run again, as it looks names up in the
 *  rendered listing: until then the dialog says there is no such label and stays open, and Enter is pressed again. */
export async function goTo(page: Page, target: string): Promise<void> {
  await page.keyboard.press('g');
  const dialog = page.getByRole('dialog', { name: 'Go to address, label or range' });
  const input = dialog.getByLabel('Address (hex), label or range');
  await input.fill(target);
  await input.press('Enter');
  await expect(async () => {
    if (await dialog.locator('.err-text').isVisible()) await input.press('Enter', { timeout: 1000 });
    await expect(dialog).toBeHidden({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
}

/** The header row of the block that starts at `adr` (lower-case hex, as the listing shows it). */
/**
 * Where music plays, picked in Settings → Toolchain → VICE & music (Mimir's own SID player as the app comes). Before a
 * test gives the main process a setting of its own (kr.setSettings): Save writes the dialog's settings.
 */
export async function playMusicIn(page: Page, where: 'mimir' | 'vice' | 'deepsid'): Promise<void> {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'VICE & music' }).click();
  await page.locator('#set-musicPlayer').selectOption(where);
  await page.getByRole('button', { name: 'Save settings' }).click();
}

export const headerRow = (page: Page, adr: string): Locator => listing(page).locator('.row.hdr', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) });

/**
 * Replace Electron's file dialogs in the main process: `open` answers the next showOpenDialog
 * calls (files or a folder), `save` the next showSaveDialog calls.
 */
export async function stubDialogs(app: ElectronApplication, answers: { open?: string[]; save?: string }): Promise<void> {
  await app.evaluate(({ dialog }, a) => {
    const d = dialog as unknown as Record<string, unknown>;
    // every dialog's options (the last argument; the first is the window) are kept for dialogOptions()
    const g = globalThis as unknown as { dialogOptions?: { title?: string; defaultPath?: string }[] };
    const seen = (args: unknown[]) => { (g.dialogOptions ??= []).push(args[args.length - 1] as { title?: string; defaultPath?: string }); };
    if (a.open) d.showOpenDialog = async (...args: unknown[]) => { seen(args); return { canceled: false, filePaths: a.open }; };
    if (a.save) d.showSaveDialog = async (...args: unknown[]) => { seen(args); return { canceled: false, filePath: a.save }; };
  }, answers);
}

/** A choice of the title bar's File menu ("Open PRG files…", "Mount disk images (D64, G64)…"…); stub its dialog first. */
export async function fromFileMenu(page: Page, item: string): Promise<void> {
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: item }).click();
}

/** A choice in the menu beside Build & Run in the title bar (spec 14.1, Titelraden): where it runs (Mimir's C64, VICE:
 *  ticked items, run there), Verify, Export, …, e.g. `fromBuildMenu(page, /^Export/)` */
export async function fromBuildMenu(page: Page, item: string | RegExp): Promise<void> {
  await page.locator('.titlebar').getByRole('button', { name: 'Build, verify and export' }).click();
  const menu = page.getByRole('menu');
  await menu.getByRole('menuitem', { name: item }).or(menu.getByRole('menuitemcheckbox', { name: item })).click();
}

/** A choice in the menu on the arrow beside the Assembler's Run (spec 10.7, Assemblerns verktygsrad): Build, Release…,
 *  the external debugger, e.g. `fromAsmRunMenu(page, /^Build /)` */
export async function fromAsmRunMenu(page: Page, item: string | RegExp): Promise<void> {
  await page.locator('.asm-toolbar').getByRole('button', { name: 'Build and release' }).click();
  const menu = page.getByRole('menu');
  await menu.getByRole('menuitem', { name: item }).or(menu.getByRole('menuitemcheckbox', { name: item })).click();
}

/** What the Assembler's Debug runs the program in, picked from the menu on the arrow beside Debug (spec 10.7,
 *  Assemblerns verktygsrad; it was a select, "Runs in") */
export async function asmRunsIn(page: Page, kind: 'c64' | 'memory'): Promise<void> {
  await page.locator('.asm-toolbar').getByRole('button', { name: 'What Debug runs in' }).click();
  await page.getByRole('menu').getByRole('menuitemcheckbox', { name: kind === 'memory' ? /memory only/ : /whole C64/ }).click();
  await expect(page.getByRole('menu')).toBeHidden();
}

/** A choice in a submenu of the open menu: each name but the last opens the submenu it names (pointed at, as a hand
 *  would), and the last is clicked, e.g. `fromSubmenu(page, 'Block', 'Exclude block from the build')`. */
export async function fromSubmenu(page: Page, ...path: string[]): Promise<void> {
  for (const name of path.slice(0, -1)) await page.getByRole('menuitem', { name, exact: true }).hover();
  await page.getByRole('menuitem', { name: path[path.length - 1] }).click();
}

/** the title and start folder of every stubbed dialog so far */
export const dialogOptions = (app: ElectronApplication): Promise<{ title?: string; defaultPath?: string }[]> =>
  app.evaluate(() => ((globalThis as unknown as { dialogOptions?: { title?: string; defaultPath?: string }[] }).dialogOptions ?? []).map(o => ({ title: o.title, defaultPath: o.defaultPath })));

/** The window a script is chosen in (ScriptPicker.tsx), which a script's button opens in place of the pull-down list
 *  that was there: `scriptPicker(page)` is the window. */
export const scriptPicker = (page: Page): Locator => page.locator('.modal.script-picker');
/** The script picker opened from a script's button and shown in a tab (and, the templates, in a language), with every
 *  category and nothing typed: the window, whose rows are `getByRole('option')`. */
export async function openScriptPicker(control: Locator, tab?: 'Your scripts' | 'Templates', lang?: 'JavaScript' | 'Python'): Promise<Locator> {
  const page = control.page(), picker = scriptPicker(page);
  if (!(await picker.isVisible())) await control.click();
  await expect(picker).toBeVisible();
  if (tab) await picker.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
  if (lang) await picker.getByRole('radiogroup', { name: 'Templates in' }).getByRole('radio', { name: lang, exact: true }).click();
  // (no categories where every script is of one kind, as for a block of sprites)
  const all = picker.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: /^All/ });
  if (await all.count()) await all.click();
  return picker;
}
/** A script chosen with a script's button, by what the pull-down list called it: `stretch · JavaScript` a script of
 *  the project or the library, `Sprite animation: spinning star · JavaScript` a template (its whole title), and
 *  `New script · Python` the button at the window's foot. */
export async function pickScript(control: Locator, label: string): Promise<void> {
  const page = control.page(), m = /^(.*) · (JavaScript|Python)$/.exec(label);
  if (!m) throw new Error(`pickScript: "${label}" is not "name · JavaScript" or "name · Python"`);
  const [, name, lang] = m, code = lang === 'Python' ? 'py' : 'js';
  const picker = scriptPicker(page);
  // (the window may be open already: looked at first, or opened by another button than the script's own)
  if (!(await picker.isVisible())) await control.click();
  await expect(picker).toBeVisible();
  if (name === 'New script') { await picker.getByRole('button', { name: label, exact: true }).click(); await expect(picker).toHaveCount(0); return; }
  for (const tab of ['Your scripts', 'Templates'] as const) {
    await openScriptPicker(control, tab, tab === 'Templates' ? lang as 'JavaScript' | 'Python' : undefined);
    const row = picker.locator(`[role="option"][data-code="${code}"]`).and(picker.locator(`[data-label=${JSON.stringify(name)}]`));
    if (await row.count()) { await row.first().dblclick(); await expect(picker).toHaveCount(0); return; }
  }
  throw new Error(`pickScript: the window has no "${label}"`);
}

/** New project… on the start screen, the kind of project chosen in its dialog: that kind's form */
export async function newProject(page: Page, kind: 'Re-assembler' | 'Assembler' | 'SidTracker' = 'Re-assembler'): Promise<Locator> {
  await page.getByRole('button', { name: 'New project…' }).click();
  await page.getByRole('dialog', { name: 'New project' }).getByRole('button', { name: `${kind} project`, exact: true }).click();
  return page.getByRole('form', { name: kind === 'Re-assembler' ? 'New project' : `New ${kind} project` });
}
