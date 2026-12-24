/* Mimir's own file picker (spec 13.5v): the question the main process asks the window (electron/main/picker.ts), the
 * answer checked as Windows' dialog would give it, the filters (shared/picker.ts), the folders kept for each kind of
 * file (recent.ts) and the setting. A stand-in for the window's WebContents. */
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { WebContents } from 'electron';
import { DEFAULT_SETTINGS, TOOLCHAIN_KEYS } from '@mimir/core';
import { FilePicker, pickerChecked, pickerQuestion } from '../electron/main/picker';
import { RecentFolders, recentKindOfFile, recentKindOfPicked } from '../electron/main/recent';
import { pickerAnswerSchema, toolchainSettingsSchema } from '../electron/main/schemas';
import { filterExtensions, filterLabel, filterTakes, PICKER_MAX, type PickerAskEvent } from '../shared/picker';

const tmp = () => mkdtempSync(join(tmpdir(), 'mimir-picker-'));
/** a folder with a disk, a tape, a program and a folder in it */
function folder(): { dir: string; d64: string; tap: string; prg: string; sub: string } {
  const dir = tmp(), sub = join(dir, 'Games');
  mkdirSync(sub);
  const put = (n: string) => { const p = join(dir, n); writeFileSync(p, 'x'); return p; };
  return { dir, d64: put('Disk one.d64'), tap: put('tape.TAP'), prg: put('raster.prg'), sub };
}

/** a window: what it is sent, and its going away */
class FakeContents extends EventEmitter {
  sent: { channel: string; q: PickerAskEvent }[] = [];
  destroyed = false;
  isDestroyed() { return this.destroyed; }
  send(channel: string, q: PickerAskEvent) { this.sent.push({ channel, q }); }
}
const asWc = (f: FakeContents) => f as unknown as WebContents;

describe('the setting', () => {
  it('is Mimir\'s own picker as the app comes, the app\'s (kept with the toolchain), and Windows\' dialog can be set', () => {
    expect(DEFAULT_SETTINGS.filePicker).toBe('mimir');
    expect(TOOLCHAIN_KEYS).toContain('filePicker');
    expect(toolchainSettingsSchema.shape.filePicker.parse('windows')).toBe('windows');
    expect(() => toolchainSettingsSchema.shape.filePicker.parse('explorer')).toThrow();
  });
});

describe('the filters', () => {
  const disks = { name: 'C64 disk images', extensions: ['d64', 'D64', 'g64', 'G64', 'd81'] };
  it('take the files of their extensions in any case, every file for *', () => {
    expect(filterExtensions(disks)).toEqual(['d64', 'g64', 'd81']);
    expect(filterTakes(disks, 'Last Ninja.D64')).toBe(true);
    expect(filterTakes(disks, 'game.tap')).toBe(false);
    expect(filterTakes(disks, 'd64')).toBe(false);
    expect(filterTakes({ name: 'All files', extensions: ['*'] }, 'anything')).toBe(true);
    expect(filterTakes(undefined, 'anything')).toBe(true);
  });
  it('are named with their kinds unless the name says them', () => {
    expect(filterLabel(disks)).toBe('C64 disk images (*.d64, *.g64, *.d81)');
    expect(filterLabel({ name: 'C64 tape images (TAP, T64)', extensions: ['tap', 't64'] })).toBe('C64 tape images (TAP, T64)');
    expect(filterLabel({ name: 'All files', extensions: ['*'] })).toBe('All files');
  });
});

describe('the question', () => {
  it('is the dialog\'s: its title, filters, files or a folder, one or several', () => {
    const f = folder();
    const q = pickerQuestion(3, { title: 'Insert tape images', properties: ['openFile', 'multiSelections'], defaultPath: f.dir, filters: [{ name: 'Tapes', extensions: ['tap'] }] });
    expect(q).toEqual({ id: 3, title: 'Insert tape images', folder: false, many: true, filters: [{ name: 'Tapes', extensions: ['tap'] }], start: f.dir, name: null });
    const d = pickerQuestion(4, { title: 'Open a folder', properties: ['openDirectory', 'createDirectory'], defaultPath: f.dir, filters: [{ name: 'x', extensions: ['x'] }] });
    expect(d).toMatchObject({ folder: true, many: false, filters: [] });
  });
  it('opens in the folder of a file given, the cursor on it; in the nearest folder there of one that is not', () => {
    const f = folder();
    expect(pickerQuestion(1, { defaultPath: f.prg })).toMatchObject({ start: f.dir, name: 'raster.prg' });
    expect(pickerQuestion(1, { defaultPath: join(f.sub, 'not', 'there') })).toMatchObject({ start: f.sub, name: null });
    expect(pickerQuestion(1, {})).toMatchObject({ start: null, title: 'Open' });
  });
});

describe('the answer', () => {
  const f = folder();
  const q = (o: Partial<PickerAskEvent> = {}): PickerAskEvent => ({ id: 1, title: 't', folder: false, many: true, filters: [], start: null, name: null, ...o });
  it('keeps the files that are there, once each; a folder only where a folder is asked for', () => {
    expect(pickerChecked(q(), { id: 1, paths: [f.d64, f.tap, join(f.dir, 'gone.d64'), 'relative.d64', f.sub, f.d64.toUpperCase()] })).toEqual({ paths: [f.d64, f.tap] });
    expect(pickerChecked(q({ folder: true, many: false }), { id: 1, paths: [f.d64, f.sub] })).toEqual({ paths: [f.sub] });
  });
  it('one file unless several may be picked, and no more than the most', () => {
    expect(pickerChecked(q({ many: false }), { id: 1, paths: [f.d64, f.tap] })).toEqual({ paths: [f.d64] });
    expect(pickerChecked(q(), { id: 1, paths: Array(PICKER_MAX + 4).fill(0).map((_, k) => (k % 2 ? f.d64 : f.tap)) })).toEqual({ paths: [f.tap, f.d64] });
  });
  it('a cancel is nothing picked; Windows\' dialog asked for is said', () => {
    expect(pickerChecked(q(), { id: 1, paths: null })).toEqual({ paths: [] });
    expect(pickerChecked(q(), { id: 1, paths: null, windows: true })).toEqual({ windows: true });
  });
  it('the request is of the shape the schema allows', () => {
    expect(pickerAnswerSchema.parse({ id: 2, paths: ['C:\\a.d64'] })).toEqual({ id: 2, paths: ['C:\\a.d64'] });
    expect(pickerAnswerSchema.parse({ id: 2, paths: null, windows: true })).toEqual({ id: 2, paths: null, windows: true });
    expect(() => pickerAnswerSchema.parse({ id: 2, paths: [''] })).toThrow();
    expect(() => pickerAnswerSchema.parse({ id: 2, paths: [], more: 1 })).toThrow();
  });
});

describe('a file to save as', () => {
  const f = folder();
  it('suggests the name of the dialog\'s defaultPath, in its folder, there or not', () => {
    expect(pickerQuestion(5, { title: 'Save Mimir project', defaultPath: join(f.dir, 'game.mimir'), filters: [{ name: 'Mimir project', extensions: ['mimir'] }] }, true))
      .toEqual({ id: 5, title: 'Save Mimir project', folder: false, many: false, filters: [{ name: 'Mimir project', extensions: ['mimir'] }], start: f.dir, name: 'game.mimir', save: true });
    // (a file there: still the name suggested, to be written over once said yes to)
    expect(pickerQuestion(5, { defaultPath: f.prg }, true)).toMatchObject({ start: f.dir, name: 'raster.prg', save: true });
    // (its folder not there: the nearest one above it that is)
    expect(pickerQuestion(5, { defaultPath: join(f.sub, 'gone', 'x.prg') }, true)).toMatchObject({ start: f.sub, name: 'x.prg' });
    // (a name alone: in the folder given for it)
    expect(pickerQuestion(5, { defaultPath: 'packed.prg' }, true, f.sub)).toMatchObject({ start: f.sub, name: 'packed.prg', title: 'Save' });
    expect(pickerQuestion(5, { defaultPath: 'packed.prg' }, true)).toMatchObject({ start: null, name: 'packed.prg' });
  });
  it('takes one file in a folder that is there, new or written over, never a folder', () => {
    const q = pickerQuestion(1, {}, true);
    expect(pickerChecked(q, { id: 1, paths: [join(f.dir, 'new.prg'), f.tap] })).toEqual({ paths: [join(f.dir, 'new.prg')] });
    expect(pickerChecked(q, { id: 1, paths: [f.prg] })).toEqual({ paths: [f.prg] });
    expect(pickerChecked(q, { id: 1, paths: [f.sub] })).toEqual({ paths: [] });
    expect(pickerChecked(q, { id: 1, paths: [join(f.dir, 'no folder', 'x.prg')] })).toEqual({ paths: [] });
    expect(pickerChecked(q, { id: 1, paths: ['x.prg'] })).toEqual({ paths: [] });
    expect(pickerChecked(q, { id: 1, paths: null })).toEqual({ paths: [] });
  });
});

describe('Auto Run', () => {
  const f = folder();
  it('is offered only where it was asked for, and only to open files', () => {
    const o = { title: 'Mount disk images', properties: ['openFile', 'multiSelections'] as const, defaultPath: f.dir };
    expect(pickerQuestion(1, { ...o, properties: [...o.properties] }, false, null, true)).toMatchObject({ run: true, many: true });
    expect(pickerQuestion(1, { ...o, properties: [...o.properties] })).not.toHaveProperty('run');
    expect(pickerQuestion(1, { defaultPath: f.prg }, true, null, true)).not.toHaveProperty('run');
    expect(pickerQuestion(1, { properties: ['openDirectory'] }, false, null, true)).not.toHaveProperty('run');
  });
  it('is said in the answer for disk images (.d64, .g64) where it was offered; else the files are opened', () => {
    const g64 = join(f.dir, 'Side B.G64'), d81 = join(f.dir, 'scripts.d81');
    writeFileSync(g64, 'x'); writeFileSync(d81, 'x');
    const q = pickerQuestion(1, { properties: ['openFile', 'multiSelections'] }, false, null, true);
    expect(pickerChecked(q, { id: 1, paths: [f.d64], run: true })).toEqual({ paths: [f.d64], run: true });
    expect(pickerChecked(q, { id: 1, paths: [f.d64, g64], run: true })).toEqual({ paths: [f.d64, g64], run: true });
    expect(pickerChecked(q, { id: 1, paths: [f.d64] })).toEqual({ paths: [f.d64] });
    // (a tape, a program or a D81 with it: opened as Open opens them, nothing run)
    expect(pickerChecked(q, { id: 1, paths: [f.d64, f.tap], run: true })).toEqual({ paths: [f.d64, f.tap] });
    expect(pickerChecked(q, { id: 1, paths: [d81], run: true })).toEqual({ paths: [d81] });
    // (not offered: not taken)
    expect(pickerChecked(pickerQuestion(1, { properties: ['openFile'] }), { id: 1, paths: [f.d64], run: true })).toEqual({ paths: [f.d64] });
    expect(pickerChecked(q, { id: 1, paths: null, run: true })).toEqual({ paths: [] });
    expect(pickerAnswerSchema.parse({ id: 2, paths: ['C:\\a.d64'], run: true })).toEqual({ id: 2, paths: ['C:\\a.d64'], run: true });
  });
  it('goes to the window with the question and back with the answer', async () => {
    const wc = new FakeContents(), picker = new FilePicker();
    const got = picker.ask(asWc(wc), { properties: ['openFile'], defaultPath: f.dir }, false, null, true);
    expect(wc.sent[0].q.run).toBe(true);
    picker.answer(asWc(wc), { id: wc.sent[0].q.id, paths: [f.d64], run: true });
    await expect(got).resolves.toEqual({ paths: [f.d64], run: true });
  });
});

describe('asking the window', () => {
  it('sends the question to the window that asked and gives what it answers', async () => {
    const f = folder(), wc = new FakeContents(), picker = new FilePicker();
    const got = picker.ask(asWc(wc), { title: 'Mount disk images', properties: ['openFile'], defaultPath: f.dir });
    expect(wc.sent).toHaveLength(1);
    expect(wc.sent[0].channel).toBe('picker:ask');
    const { q } = wc.sent[0];
    // (another window, and a question that was not asked, are not listened to)
    picker.answer(asWc(new FakeContents()), { id: q.id, paths: [f.tap] });
    picker.answer(asWc(wc), { id: q.id + 7, paths: [f.tap] });
    expect(picker.open).toBe(1);
    picker.answer(asWc(wc), { id: q.id, paths: [f.d64] });
    await expect(got).resolves.toEqual({ paths: [f.d64] });
    expect(picker.open).toBe(0);
    // (answered once: a second answer does nothing)
    picker.answer(asWc(wc), { id: q.id, paths: [f.tap] });
    expect(wc.listenerCount('destroyed') + wc.listenerCount('did-start-loading')).toBe(0);
  });
  it('a window that goes away or loads its page again has cancelled', async () => {
    const picker = new FilePicker();
    const a = new FakeContents(), b = new FakeContents();
    const ga = picker.ask(asWc(a), {}), gb = picker.ask(asWc(b), {});
    a.emit('destroyed');
    b.emit('did-start-loading');
    await expect(ga).resolves.toEqual({ paths: [] });
    await expect(gb).resolves.toEqual({ paths: [] });
    const gone = new FakeContents();
    gone.destroyed = true;
    await expect(picker.ask(asWc(gone), {})).resolves.toEqual({ paths: [] });
    expect(gone.sent).toHaveLength(0);
  });
  it('the questions have ids of their own', () => {
    const picker = new FilePicker(), wc = new FakeContents();
    void picker.ask(asWc(wc), {}); void picker.ask(asWc(wc), {});
    expect(new Set(wc.sent.map(s => s.q.id)).size).toBe(2);
  });
});

describe('the folder kept for each kind of file', () => {
  it('knows a file\'s own kind', () => {
    expect(['a.d64', 'a.G64', 'a.d71', 'a.d81', 'a.tap', 'a.T64', 'a.crt', 'a.vsf', 'a.prg', 'a.P00', 'a.asm', 'p.mimir'].map(recentKindOfPicked))
      .toEqual(['disk', 'disk', 'disk', 'disk', 'tape', 'tape', 'crt', 'vsf', 'prg', 'prg', null, null]);
    expect(['a.mtrk', 'a.MINS', 'a.wav'].map(recentKindOfFile)).toEqual(['tracker', 'tracker', 'prg']);
    expect(['a.crt', 'a.vsf', 'a.asm', 'p.mimir'].map(recentKindOfFile)).toEqual(['crt', 'vsf', 'prg', 'project']);
  });
  it('a tape\'s folder is not a disk\'s, and both are kept across a restart', () => {
    const user = tmp(), tapes = tmp(), disks = tmp(), carts = tmp();
    const r = new RecentFolders(user);
    r.remember('tape', tapes); r.remember('disk', disks); r.remember('crt', carts);
    const again = new RecentFolders(user);
    expect([again.folder('tape'), again.folder('disk'), again.folder('crt')]).toEqual([tapes, disks, carts]);
    // (a kind with no folder yet opens where any dialog was used last)
    expect(again.folder('vsf')).toBe(carts);
    expect(JSON.parse(readFileSync(join(user, 'recent-folders.json'), 'utf8'))).toMatchObject({ tape: tapes, disk: disks, crt: carts, last: carts });
  });
});
