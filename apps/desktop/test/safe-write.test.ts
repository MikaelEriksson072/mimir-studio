/* Files written so that half a file is never on the disk (electron/main/safe-write.ts): the project file, the
 * Assembler's sources, the user's scripts, macros and pieces of code, the index of the quicksaves and the app's own
 * settings files. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs, { closeSync, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { CODE_LIB_KINDS } from '@mimir/core';
import { isSafeWriteTemp, writeFileSafe, writeFileSafeSync } from '../electron/main/safe-write';
import { listFolder, writeInFolder } from '../electron/main/assembler';
import { CodeLibStore } from '../electron/main/code-library';
import { QuicksaveHistory, quicksaveName } from '../electron/main/quicksave';
import { ScriptStore } from '../electron/main/scripts';

const tmp = () => mkdtempSync(join(tmpdir(), 'mimir-safe-write-test-'));

describe('a file written in one step', () => {
  it('writes a new file and takes the place of an old one, with nothing left beside it', async () => {
    const dir = tmp();
    try {
      const file = join(dir, 'p.mimir');
      await writeFileSafe(file, '{"a":1}');
      expect(readFileSync(file, 'utf8')).toBe('{"a":1}');
      await writeFileSafe(file, '{"a":2,"b":"longer than the first"}');
      expect(readFileSync(file, 'utf8')).toBe('{"a":2,"b":"longer than the first"}');
      await writeFileSafe(file, Uint8Array.from([1, 2, 3]));
      expect([...readFileSync(file)]).toEqual([1, 2, 3]);
      writeFileSafeSync(file, 'x');
      expect(readFileSync(file, 'utf8')).toBe('x');
      expect(readdirSync(dir)).toEqual(['p.mimir']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a reader never sees half a file while it is written over and over', async () => {
    const dir = tmp();
    try {
      const file = join(dir, 'p.json');
      const text = (n: number) => JSON.stringify({ n, fill: 'x'.repeat(200_000) });
      await writeFileSafe(file, text(0));
      let going = true, reads = 0;
      const bad: string[] = [];
      const reader = (async () => {
        while (going) {
          // (Windows may refuse a read at the moment the file is replaced: that is no half file)
          let s: string | null = null;
          try { s = readFileSync(file, 'utf8'); } catch { /* held for the moment */ }
          if (s != null) { reads++; try { JSON.parse(s); } catch { bad.push(`${s.length} characters`); } }
          await new Promise(r => setTimeout(r, 0));
        }
      })();
      for (let n = 1; n <= 40; n++) await writeFileSafe(file, text(n));
      going = false;
      await reader;
      expect(bad).toEqual([]);
      expect(reads).toBeGreaterThan(5);
      expect(JSON.parse(readFileSync(file, 'utf8')).n).toBe(40);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('writes asked for at once are done in their order: the last one is the file', async () => {
    const dir = tmp();
    try {
      const file = join(dir, 'p.json');
      await Promise.all(Array.from({ length: 25 }, (_, n) => writeFileSafe(file, `save ${n} ${'.'.repeat((25 - n) * 4000)}`)));
      expect(readFileSync(file, 'utf8').slice(0, 8)).toBe('save 24 ');
      expect(readdirSync(dir)).toEqual(['p.json']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('writes the plain way where the file cannot be replaced, and fails as a plain write does', async () => {
    const dir = tmp();
    try {
      // a folder in the file's place beside it: the file beside cannot be made there, the plain write still works
      const file = join(dir, 'held.json');
      mkdirSync(`${file}.${process.pid}.mimir-tmp`);
      await writeFileSafe(file, 'plain');
      expect(readFileSync(file, 'utf8')).toBe('plain');
      writeFileSafeSync(file, 'plain 2');
      expect(readFileSync(file, 'utf8')).toBe('plain 2');
      // no folder to write in: the error is the write's
      await expect(writeFileSafe(join(dir, 'no', 'such', 'folder', 'x.json'), 'x')).rejects.toThrow(/ENOENT/);
      expect(() => writeFileSafeSync(join(dir, 'no', 'such', 'folder', 'x.json'), 'x')).toThrow(/ENOENT/);
      // and the next write of the same file is not held up by the one that failed
      mkdirSync(join(dir, 'no', 'such', 'folder'), { recursive: true });
      await writeFileSafe(join(dir, 'no', 'such', 'folder', 'x.json'), 'now');
      expect(readFileSync(join(dir, 'no', 'such', 'folder', 'x.json'), 'utf8')).toBe('now');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('the Assembler writes its sources so, and its list of files leaves a file beside out', async () => {
    const dir = tmp();
    try {
      await writeInFolder(dir, 'main.asm', 'start: rts\n');
      const r = await writeInFolder(dir, 'main.asm', 'start: inc $d020\n        rts\n');
      expect(readFileSync(join(dir, 'main.asm'), 'utf8')).toBe('start: inc $d020\n        rts\n');
      expect(r.mtime).toBeGreaterThan(0);
      await writeInFolder(dir, 'data/sprite.bin', Uint8Array.from([255, 0, 255]));
      expect([...readFileSync(join(dir, 'data', 'sprite.bin'))]).toEqual([255, 0, 255]);
      // one left by a save that was cut off (the app ended in the middle of it)
      closeSync(openSync(join(dir, 'main.asm.1234.mimir-tmp'), 'w'));
      writeFileSync(join(dir, 'notes.tmp'), '');
      expect(isSafeWriteTemp('main.asm.1234.mimir-tmp')).toBe(true);
      expect(isSafeWriteTemp('notes.tmp')).toBe(false);
      expect((await listFolder(dir)).entries.map(e => e.path)).toEqual(['data', 'data/sprite.bin', 'main.asm', 'notes.tmp']);
      expect(existsSync(join(dir, 'main.asm.1234.mimir-tmp'))).toBe(true);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

/* The user's own files that are changed in their place (spec 4.2): the scripts (10.3), the macro and code libraries (10.8)
 * and the index of the quicksaves (13.7b), each store in folders of its own here. */
describe('the scripts, the macro and code libraries and the quicksaves', () => {
  const made: string[] = [];
  const folder = () => { const d = tmp(); made.push(d); return d; };
  afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); });

  const scriptsIn = (lib: string) => new ScriptStore(() => lib, async p => rmSync(p));
  const codeIn = (lib: string, now = Date.now, state?: string) => new CodeLibStore(() => lib, async p => rmSync(p), now, state);
  const macro = (name: string, op: string) => ({ kind: 'macro' as const, name, code: `.macro ${name}() {\n  ${op}\n}`, lang: 'kickass' as const, description: '' });
  /** a folder for the quicksaves, and a quicksave as VICE writes it */
  const quicksaves = () => {
    const base = folder(), vice = join(base, 'C64SC.vsf'), dir = join(base, 'quicksaves');
    copyFileSync(join(__dirname, '../../../fixtures/vsf/raster-demo.vsf'), vice);
    return { vice, dir, index: join(dir, 'index.json'), kept: new QuicksaveHistory(dir) };
  };

  /** A second name for the file as it is on the disk now (a hard link), read by what is returned. A plain write empties
   *  that very file and fills it again, which the second name shows, and a crash in between leaves half of it; a new file
   *  put in its place leaves the old one whole under the second name. */
  const secondName = (file: string): (() => string) => { const to = join(folder(), 'second name'); linkSync(file, to); return () => readFileSync(to, 'utf8'); };
  /** `change` made: each of `files` is a new file after it, and the one that was there is whole until then */
  const replaces = async (change: () => Promise<unknown>, ...files: string[]) => {
    const was = files.map(f => readFileSync(f, 'utf8')), old = files.map(secondName);
    await change();
    files.forEach((f, i) => {
      expect(old[i](), `${basename(f)}: the old one is whole`).toBe(was[i]);
      expect(readFileSync(f, 'utf8'), `${basename(f)}: the new one is there`).not.toBe(was[i]);
    });
  };

  /** `run` with what `spy` does to node:fs for as long as it takes */
  const withFs = async <T>(spy: () => void, run: () => Promise<T>): Promise<T> => {
    spy(); syncBuiltinESMExports();
    try { return await run(); } finally { vi.restoreAllMocks(); syncBuiltinESMExports(); }
  };
  /** `run` while another program holds `file` each time it is read, and lets go of it before it is written: the write waits
   *  for that (safe-write.ts), a read does not */
  const held = <T>(file: string, run: () => Promise<T>): Promise<T> => withFs(() => {
    const { readFile } = fsp, { readFileSync: readSync } = fs;
    const busy = (p: string) => { if (p === file) throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${file}'`), { code: 'EBUSY' }); };
    vi.spyOn(fsp, 'readFile').mockImplementation((async (p: string, ...o: []) => { busy(p); return readFile(p, ...o); }) as typeof readFile);
    vi.spyOn(fs, 'readFileSync').mockImplementation(((p: string, ...o: []) => { busy(p); return readSync(p, ...o); }) as typeof readSync);
  }, run);

  it('put a script saved again in the old one\'s place, with the time it had when only its colour was set', async () => {
    const lib = folder(), scripts = scriptsIn(lib), file = join(lib, 'Scripts', 'decrypt.js'), then = new Date(2001, 1, 3, 12);
    await scripts.save({ file: 'decrypt.js', text: '// as it was\n' });
    utimesSync(file, then, then);
    await replaces(() => scripts.save({ file: 'decrypt.js', text: '// in teal\n', keep: true }), file);
    expect((await scripts.list()).files).toEqual([{ file: 'decrypt.js', text: '// in teal\n', mtime: then.getTime() }]);
    await replaces(() => scripts.save({ file: 'decrypt.js', text: '// changed\n' }), file);
    expect((await scripts.list()).files).toEqual([{ file: 'decrypt.js', text: '// changed\n', mtime: expect.any(Number) }]);
    expect(statSync(file).mtimeMs).toBeGreaterThan(then.getTime());
    expect(readdirSync(join(lib, 'Scripts'))).toEqual(['decrypt.js']);
  });

  it('put a file of macros that is changed in the old one\'s place, also where it is exported to, and the list of where that was', async () => {
    const base = folder(), lib = join(base, 'Library'), state = join(base, 'codelib-files.json'), out = join(base, 'mine.asm');
    const code = codeIn(lib, Date.now, state), one = { kind: 'macro' as const, file: 'One.asm' }, file = join(lib, 'Macros', one.file);
    await code.save(macro('One', 'nop'));
    await replaces(() => code.save({ ...macro('One', 'inx'), was: one }), file);
    await replaces(() => code.save({ ...macro('Two', 'iny'), into: { file: one.file } }), file);
    await replaces(() => code.remove({ ...one, macro: 'Two' }), file);
    writeFileSync(out, '// a file of the user\'s\n');
    await replaces(() => code.export({ macros: [one], to: 'file', lines: false }, async () => out), out);
    await replaces(() => code.export({ macros: [one], to: 'file', lines: true }, async () => out), out, state);
    expect([readdirSync(base).sort(), readdirSync(join(lib, 'Macros'))]).toEqual([['Library', 'codelib-files.json', 'mine.asm'], ['One.asm']]);
  });

  it('put the index of the quicksaves in the old one\'s place: one more kept, a name given, a favourite', async () => {
    const { vice, dir, index, kept } = quicksaves(), [first] = await kept.add(vice, 1000);
    await replaces(() => kept.add(vice, 2000), index);
    await replaces(() => kept.rename(first.id, 'title screen'), index);
    await replaces(() => kept.favourite(first.id, true), index);
    expect(readdirSync(dir).filter(f => !f.endsWith('.vsf'))).toEqual(['index.json']);
  });

  it('take a file that a write cut off has left beside another for no script, no macro and no piece of code', async () => {
    const lib = folder(), scripts = scriptsIn(lib), code = codeIn(lib);
    for (const file of ['a.asm', 'b.js', 'c.py']) await scripts.save({ file, text: 'nop' });
    for (const kind of CODE_LIB_KINDS) await code.save({ ...macro('One', 'nop'), kind });
    writeFileSync(join(lib, 'Macros', 'by hand.s'), 'Two .macro\n .endm\n');
    const was = [await scripts.list(), await code.list()] as const;
    expect([was[0].files.length, was[1].items.length]).toEqual([3, 4]);
    // (whole copies of the files: the name alone says what they are)
    for (const p of readdirSync(lib, { recursive: true, encoding: 'utf8' })) if (statSync(join(lib, p)).isFile()) copyFileSync(join(lib, p), join(lib, `${p}.1234.mimir-tmp`));
    expect([await scripts.list(), await code.list()]).toEqual(was);
  });

  it('write no new macro over a file of its name that has come there meanwhile', async () => {
    const lib = folder(), code = codeIn(lib), file = join(lib, 'Macros', 'One.asm'), from = join(folder(), 'One.asm');
    mkdirSync(join(lib, 'Macros'));
    for (const f of [file, from]) writeFileSync(f, '// not Mimir\'s\n.macro One() {\n}\n');
    await withFs(() => { vi.spyOn(fsp, 'readdir').mockResolvedValue([]); }, async () => {
      for (const add of [() => code.save(macro('One', 'nop')), () => code.save({ ...macro('One', 'nop'), into: { name: 'One' } })]) await expect(add()).rejects.toThrow('EEXIST');
      expect(await code.importFiles('macro', [from])).toMatchObject({ imported: [], skipped: [expect.stringContaining('EEXIST')] });
    });
    expect(readFileSync(file, 'utf8')).toBe('// not Mimir\'s\n.macro One() {\n}\n');
  });

  it('do not take an index of the quicksaves that another program holds for an empty one: nothing is changed then, and the names and the favourites stay', async () => {
    const { vice, dir, index, kept } = quicksaves(), [a] = await kept.add(vice, 1000), [b] = await kept.add(vice, 2000);
    await kept.rename(a.id, 'title screen');
    await kept.favourite(a.id, true);
    const all = () => [readFileSync(index, 'utf8'), ...readdirSync(dir)], was = all();
    for (const change of [() => kept.add(vice, 3000), () => kept.rename(b.id, 'intro'), () => kept.favourite(b.id, true)]) await expect(held(index, change)).rejects.toThrow('EBUSY');
    // (nor is one that is kept said to be gone)
    await expect(held(index, () => kept.get(a.id))).rejects.toThrow('EBUSY');
    expect(all()).toEqual(was);
    expect((await kept.add(vice, 3000)).map(e => [e.saved, e.name, !!e.favourite])).toEqual([[3000, quicksaveName(3000), false], [2000, quicksaveName(2000), false], [1000, 'title screen', true]]);
    // one that is no index is as none
    writeFileSync(index, was[0].slice(0, 40));
    expect(await kept.list()).toEqual([]);
  });

  it('do not take a file of macros that another program holds for one that is gone: nothing is changed then, and the file still says when it was made and that it is a collection', async () => {
    let clock = Date.UTC(2026, 10, 26);
    const base = folder(), lib = join(base, 'Library'), code = codeIn(lib, () => clock), coll = { kind: 'macro' as const, file: 'irq_lib.asm' }, file = join(lib, 'Macros', coll.file);
    const edited = { ...macro('One', 'inx'), name: 'irq_lib', was: coll }, { created } = (await code.save({ ...macro('One', 'nop'), name: 'irq_lib', collection: true })).item, was = readFileSync(file, 'utf8');
    clock += 86_400_000;
    const changes: (() => Promise<unknown>)[] = [
      () => code.save(edited), () => code.save({ ...macro('Two', 'nop'), into: { file: coll.file } }), () => code.save({ ...macro('Two', 'nop'), into: { name: 'IRQ_lib' } }),
      () => code.remove({ ...coll, macro: 'One' }), () => code.export({ macros: [coll], to: 'file', lines: false }, async () => join(base, 'out.asm')),
    ];
    for (const change of changes) await expect(held(file, change)).rejects.toThrow('EBUSY');
    expect([readFileSync(file, 'utf8'), readdirSync(join(lib, 'Macros')), readdirSync(base)]).toEqual([was, [coll.file], ['Library']]);
    // (the list is made all the same, without it)
    expect((await held(file, () => code.list())).items).toEqual([]);
    expect((await code.save(edited)).item).toMatchObject({ created, collection: true, code: edited.code });
  });

  it('do not forget where macros were exported to when another program holds the list of that as it is read', async () => {
    const base = folder(), lib = join(base, 'Library'), state = join(base, 'codelib-files.json'), first = codeIn(lib, Date.now, state), next = codeIn(lib, Date.now, state);
    const send = (code: CodeLibStore, name: string) => code.export({ macros: [{ kind: 'macro', file: `${name}.asm` }], to: 'file', lines: false }, async () => join(base, `${name} out.asm`));
    const known = () => Object.keys(JSON.parse(readFileSync(state, 'utf8')) as object);
    for (const name of ['A', 'B', 'C']) await first.save(macro(name, 'nop'));
    for (const name of ['A', 'B']) await send(first, name);
    // the next run of the app: it is held as the libraries are listed, and as a macro is exported
    expect((await held(state, () => next.list())).exports).toEqual({});
    expect(await held(state, () => send(next, 'C'))).toMatchObject({ path: join(base, 'C out.asm') });
    expect(known()).toEqual(['macro/A.asm', 'macro/B.asm']);
    expect(Object.keys((await send(next, 'C')).listing.exports)).toEqual(['macro/A.asm', 'macro/B.asm', 'macro/C.asm']);
    expect(known()).toEqual(['macro/A.asm', 'macro/B.asm', 'macro/C.asm']);
  });
});
