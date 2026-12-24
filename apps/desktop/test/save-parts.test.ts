/* A file saved a part at a time (electron/main/save-parts.ts): it has its name when all of it is there. */
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PartSaver } from '../electron/main/save-parts';

describe('a file saved in parts', () => {
  const at = () => join(mkdtempSync(join(tmpdir(), 'mimir-parts-')), 'set.wav');
  it('is there when the last one is, in place of the one before', async () => {
    const p = new PartSaver(), path = at();
    writeFileSync(path, 'old');
    const id = await p.begin(path, Uint8Array.of(1, 2)); expect(readFileSync(path, 'utf8')).toBe('old');
    expect(await p.more(id, Uint8Array.of(3), false)).toBeNull(); expect(await p.more(id, Uint8Array.of(4, 5), true)).toBe(path);
    expect([...readFileSync(path)]).toEqual([1, 2, 3, 4, 5]); expect(existsSync(`${path}.part`)).toBe(false);
    await expect(p.more(id, Uint8Array.of(6), false)).rejects.toThrow(/not being saved/);
  });
  it('given up leaves the one before as it was', async () => {
    const p = new PartSaver(), path = at();
    writeFileSync(path, 'old');
    const id = await p.begin(path, Uint8Array.of(1)); await p.drop(id);
    expect(readFileSync(path, 'utf8')).toBe('old'); expect(existsSync(`${path}.part`)).toBe(false);
  });
  it('that cannot be begun says so', async () => { await expect(new PartSaver().begin(join(at(), 'no', 'set.wav'), Uint8Array.of(1))).rejects.toThrow(); });
});
