/* Files written so that half a file is never on the disk (electron/main/safe-write.ts): the project file, the
 * Assembler's sources and the app's own settings files. */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isSafeWriteTemp, writeFileSafe, writeFileSafeSync } from '../electron/main/safe-write';
import { listFolder, writeInFolder } from '../electron/main/assembler';

const tmp = () => mkdtempSync(join(tmpdir(), 'mimir-safe-write-test-'));

describe('a file written in one step', () => {
  it('writes a new file and takes the place of an old one, with nothing left beside it', async () => {
    const dir = tmp();
    try {
      const file = join(dir, 'p.mimir.json');
      await writeFileSafe(file, '{"a":1}');
      expect(readFileSync(file, 'utf8')).toBe('{"a":1}');
      await writeFileSafe(file, '{"a":2,"b":"longer than the first"}');
      expect(readFileSync(file, 'utf8')).toBe('{"a":2,"b":"longer than the first"}');
      await writeFileSafe(file, Uint8Array.from([1, 2, 3]));
      expect([...readFileSync(file)]).toEqual([1, 2, 3]);
      writeFileSafeSync(file, 'x');
      expect(readFileSync(file, 'utf8')).toBe('x');
      expect(readdirSync(dir)).toEqual(['p.mimir.json']);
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
