/* The library of scripts (spec 10.3) when it cannot do what it is asked: what the main process says of the folder
 * (electron/main/scripts.ts), and the window's store on top of that (store/scripts.ts), where a script is saved or removed
 * only when its file is. A file is held here as another program holds it: libuv's O_EXLOCK opens it for itself alone. */
import { closeSync, constants, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { SCRIPT_FILE_MAX } from '@mimir/core';
import { ScriptStore } from '../electron/main/scripts';

const roots: string[] = [];
afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });

/** a library with these scripts in its folder, and the main process's store of it. Its Recycle Bin takes a file, or says
 *  what Electron does: of one that is not there, and of one it does not take (`stuck`) */
function library(scripts: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'mimir-desktop-test-')), dir = join(root, 'Scripts'), stuck = new Set<string>();
  const at = (file: string) => join(dir, file), put = (file: string, text: string) => writeFileSync(at(file), text);
  const trash = async (path: string) => {
    if (!existsSync(path)) throw new Error('Failed to parse path');
    if ([...stuck].some(f => at(f) === path)) throw new Error('Operation was aborted');
    rmSync(path);
  };
  roots.push(root);
  mkdirSync(dir);
  for (const [file, text] of Object.entries(scripts)) put(file, text);
  return { dir, at, put, stuck, files: () => readdirSync(dir).sort(), text: (file: string) => readFileSync(at(file), 'utf8'), store: new ScriptStore(() => root, trash) };
}
/** `path` as another program has it, until what is given back is called */
const hold = (path: string) => { const fd = openSync(path, constants.O_RDONLY | 0x10000000); return () => closeSync(fd); };
const HELD = 'another program has it open';

describe('the folder of scripts in the main process', () => {
  it('a script that is there and cannot be read is told of, and not taken for gone', async () => {
    const lib = library({ 'a.js': '1', 'b.py': '2', 'c.asm': 'rts', 'large.js': 'x'.repeat(SCRIPT_FILE_MAX + 1) }), letGo = hold(lib.at('b.py'));
    // (no scripts: a folder, and a name that there is no file of when it is looked at, as of one removed just then)
    mkdirSync(lib.at('folder.js'));
    symlinkSync(join(lib.dir, 'nowhere'), lib.at('gone.js'), 'junction');
    const list = async () => { const l = await lib.store.list(); return [l.files.map(f => f.file), l.unread]; }, large = { file: 'large.js', why: 'it is larger than 2 MB' };
    try { expect(await list()).toEqual([['a.js', 'c.asm'], [{ file: 'b.py', why: HELD }, large]]); } finally { letGo(); }
    expect(await list()).toEqual([['a.js', 'b.py', 'c.asm'], [large]]);
  });

  it('a folder that is not there has no scripts, and one that cannot be read is an error', async () => {
    const lib = library({ 'a.js': '1' }), letGo = hold(lib.dir);
    try { await expect(lib.store.list()).rejects.toThrow('EBUSY'); } finally { letGo(); }
    rmSync(lib.dir, { recursive: true });
    expect(await lib.store.list()).toEqual({ dir: lib.dir, files: [], unread: [] });
  });

  it('a script is too long by its file\'s size, as it is when it is listed', async () => {
    const lib = library();
    await expect(lib.store.save({ file: 'a.js', text: 'å'.repeat(SCRIPT_FILE_MAX / 2 + 1) })).rejects.toThrow('too long');
    expect(lib.files()).toEqual([]);
  });

  it('a script that the Recycle Bin does not take is an error, and one that is gone already is none', async () => {
    const lib = library({ 'b.js': '2', 'find it.js': '1' });
    lib.stuck.add('find it.js');
    await expect(lib.store.remove({ file: 'find it.js' })).rejects.toThrow('find it.js could not be moved to the Recycle Bin (Operation was aborted)');
    expect((await lib.store.remove({ file: 'gone.js' })).files.map(f => f.file)).toEqual(['b.js', 'find it.js']);
  });
});

describe('the library of scripts in the window', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  /** Mimir started: the window's store on the main process's, and the folder read once. `own`: what the app has in its own
   *  keeping. A request put in `fail` is not done, once: it fails with what the function says. */
  const start = async (lib: ReturnType<typeof library>, own: Record<string, unknown> = {}) => {
    vi.resetModules();
    const fail: Partial<Record<'list' | 'save' | 'remove', () => string>> = {}, asked: string[] = [];
    const ask = <R, T>(name: keyof typeof fail, run: (r: R) => Promise<T>) => async (r: R): Promise<T> => {
      const why = fail[name];
      asked.push(name);
      if (why) { delete fail[name]; throw new Error(why()); }
      return run(r);
    };
    vi.stubGlobal('localStorage', { getItem: (k: string) => (k in own ? JSON.stringify(own[k]) : null), setItem: (k: string, v: string) => { own[k] = JSON.parse(v); } });
    vi.stubGlobal('window', { kr: { scriptsList: ask('list', () => lib.store.list()), scriptsSave: ask('save', (r: Parameters<ScriptStore['save']>[0]) => lib.store.save(r)), scriptsRemove: ask('remove', (r: { file: string }) => lib.store.remove(r)) } });
    const { libraryAt, useScripts } = await import('../src/store/scripts'), now = useScripts.getState;
    await now().loadLibrary();
    return { fail, asked, now, setState: useScripts.setState, has: (name: string) => libraryAt(now(), name),
      /** the list: each script as `name: its code (its colour)` */
      list: () => now().library.map(s => `${s.name}: ${s.source}${s.color ? ` (${s.color})` : ''}`),
      save: (name: string, source: string, code?: 'js') => now().saveToLibrary({ name, source, lang: 'kickass', pads: [], ...(code ? { code } : {}) }) };
  };
  /** a script's file, as the library writes it */
  const file = (source: string, color?: string) => `// mimir-script ${JSON.stringify({ lang: 'kickass', ...(color ? { color } : {}) })}\n${source}`;

  it('a script is in the list when its file is written, in place of the one of its name in any language', async () => {
    const lib = library({ 'Decrypt.asm': file('rts', 'teal') }), w = await start(lib), saved = w.save('fill', 'nop');
    expect(w.list()).toEqual(['Decrypt: rts (teal)']);
    expect(await saved).toEqual({ replaced: false });
    expect(w.list()).toEqual(['Decrypt: rts (teal)', 'fill: nop']);
    expect(await w.save('decrypt', '1', 'js')).toEqual({ replaced: true });
    expect([w.list(), lib.files()]).toEqual([['decrypt: 1 (teal)', 'fill: nop'], ['decrypt.js', 'fill.asm']]);
    // (by the file's name, which cannot have all that a script's can)
    expect([await w.save('in/out', '1'), await w.save('in/out', '2')]).toEqual([{ replaced: false }, { replaced: true }]);
  });

  it('a script that cannot be written is an error, and the list is what the folder has then', async () => {
    const lib = library({ 'a.js': file('old') }), w = await start(lib);
    w.fail.save = () => { lib.put('b.js', 'by hand'); return 'ENOSPC: no space left on device, write'; };
    await expect(w.save('a', 'new', 'js')).rejects.toThrow('ENOSPC');
    expect(w.list()).toEqual(['a: old', 'b: by hand']);
    await expect(w.save('a', 'x'.repeat(SCRIPT_FILE_MAX), 'js')).rejects.toThrow('it is larger than 2 MB, the most a script there can be');
    // (nothing is written in a folder that cannot be read)
    w.asked.length = 0;
    w.fail.list = () => { w.fail.list = () => 'EBUSY'; return 'EBUSY: resource busy or locked, scandir'; };
    await expect(w.save('a', 'new', 'js')).rejects.toThrow('scandir');
    expect([w.asked, w.list()]).toEqual([['list', 'list'], ['a: old', 'b: by hand']]);
    expect(await w.save('a', 'new', 'js')).toEqual({ replaced: true });
  });

  it('a script that another program holds has its name still, and is not replaced unread', async () => {
    const lib = library({ 'decrypt.js': file('old') }), w = await start(lib), letGo = hold(lib.at('decrypt.js')), why = 'decrypt.js is there already, and cannot be read (another program has it open)';
    try {
      await w.now().loadLibrary();
      // (in the list it is as it was read last, if that was in this folder: the settings can have moved the library)
      expect(w.list()).toEqual(['decrypt: old']);
      await expect(w.save('Decrypt', 'new', 'js')).rejects.toThrow(why);
      await expect(w.now().colorInLibrary('decrypt', 'red')).rejects.toThrow('decrypt.js cannot be read (another program has it open)');
      w.setState({ libraryDir: 'elsewhere' });
      await w.now().loadLibrary();
      expect(w.list()).toEqual([]);
      // held already when Mimir starts
      const next = await start(lib);
      expect([next.list(), next.has('Decrypt'), next.has('decrypted')]).toEqual([[], { unread: { file: 'decrypt.js', why: HELD } }, {}]);
      await expect(next.save('Decrypt', 'new')).rejects.toThrow(why);
      expect(lib.files()).toEqual(['decrypt.js']);
    } finally { letGo(); }
    expect(lib.text('decrypt.js')).toBe(file('old'));
    expect(await w.save('Decrypt', 'new')).toEqual({ replaced: true });
    expect([w.list(), w.now().libraryUnread, lib.files()]).toEqual([['Decrypt: new'], [], ['Decrypt.asm']]);
  });

  it('a script saved in another language tells of the file it takes the place of, when that is there still', async () => {
    const lib = library({ 'decrypt.asm': file('rts') }), w = await start(lib);
    lib.stuck.add('decrypt.asm');
    expect(await w.save('decrypt', '1', 'js')).toEqual({ replaced: true, left: 'decrypt.asm' });
    expect(w.list()).toEqual(['decrypt: rts', 'decrypt: 1']);
  });

  it('a script is out of the list when its file is in the Recycle Bin, and not before', async () => {
    const lib = library({ 'a.js': file('1'), 'b.js': file('2') }), w = await start(lib), remove = (name: string) => w.now().removeFromLibrary(name);
    w.now().set({ libOpen: 'a' });
    lib.stuck.add('a.js');
    await expect(remove('a')).rejects.toThrow('a.js could not be moved to the Recycle Bin');
    lib.stuck.clear();
    const gone = remove('a');
    expect([w.list(), w.now().libOpen]).toEqual([['a: 1', 'b: 2'], 'a']);
    await gone;
    expect([w.list(), w.now().libOpen, lib.files()]).toEqual([['b: 2'], null, ['b.js']]);
    // (one taken away by hand since it was listed is gone as it should be)
    rmSync(lib.at('b.js'));
    await remove('b');
    expect(w.list()).toEqual([]);
  });

  it('a colour is written in the script as it is now, and one that cannot be is an error', async () => {
    const lib = library({ 'a.js': file('1', 'red') }), w = await start(lib), color = (c: string) => w.now().colorInLibrary('a', c);
    w.fail.save = () => 'EPERM: operation not permitted, open';
    await expect(color('teal')).rejects.toThrow('EPERM');
    expect(w.list()).toEqual(['a: 1 (red)']);
    // (changed in another editor since it was listed)
    lib.put('a.js', file('2', 'red'));
    await color('teal');
    expect(lib.text('a.js')).toBe(file('2', 'teal'));
    await Promise.all([w.save('a', '3', 'js'), color('red'), color('teal'), color('red')]);
    expect([w.list(), lib.text('a.js')]).toEqual([['a: 3 (red)'], file('3', 'red')]);
    w.asked.length = 0;
    await color('red');
    expect(w.asked).toEqual(['list']);
    rmSync(lib.at('a.js'));
    await expect(color('teal')).rejects.toThrow('it is not in the library any more');
    expect([w.list(), lib.files()]).toEqual([[], []]);
  });

  it('what the app once kept itself takes no script\'s place in the folder, and is not shown in place of it', async () => {
    const own = { 'kr.scriptLibrary': ['decrypt', 'fill'].map(name => ({ name, lang: 'kickass', source: 'kept', pads: [], saved: 1 })) }, lib = library({ 'decrypt.js': file('1') });
    const letGo = hold(lib.at('decrypt.js'));
    try { expect((await start(lib, own)).list()).toEqual(['fill: kept']); } finally { letGo(); }
    expect(lib.files()).toEqual(['decrypt.js', 'fill.asm']);
    // (the next time Mimir starts the folder cannot be read)
    const folder = hold(lib.dir);
    try { expect((await start(lib, own)).list()).toEqual([]); } finally { folder(); }
  });
});
