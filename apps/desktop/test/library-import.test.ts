/* The Library tab's Import (spec 10.6): the files sorted, those the library has left out, and what is said of it. */
import { describe, expect, it } from 'vitest';
import { libraryHash, makePsid, type LibraryItem } from '@mimir/core';
import { importFiles, importPick, importRun, importText } from '../src/lib/library-import';
import { LIBRARY_IMPORT_MAX, type LibraryAddRequest } from '../shared/ipc';
import { filePickSchema, libraryImportSchema } from '../electron/main/schemas';

const tune = (n: number) => makePsid(new Uint8Array([0x60, n & 255, n >> 8]), 0x1000, 0x1000, 0x1001, `Tune ${n}`);
const sent: LibraryAddRequest[][] = [];
const send = async (items: LibraryAddRequest[]) => { sent.push(items); return { added: items.map(i => ({ kind: i.kind, file: `${i.stem}.x` })), failed: [], listing: { dir: '', exists: true, items: [], playlists: [] } }; };

describe('Import', () => {
  it('asks for files the main process takes, the kind listed first after all of them', () => {
    for (const want of [null, 'sprites'] as const) expect(filePickSchema.safeParse(importPick(want)).success).toBe(true);
    expect(importPick('sprites').filters!.slice(0, 2).map(f => f.name)).toEqual(['Files the library keeps', 'Sprites']);
  });
  it('leaves out what the library has, the same file twice and what is said to be left out', async () => {
    const { files, problems } = importFiles([{ name: 'a.sid', bytes: tune(1) }, { name: 'b.sid', bytes: tune(2) }, { name: 'c.sid', bytes: tune(2) }, { name: 'x.bin', bytes: new Uint8Array(640).fill(9) }, { name: 'n.txt', bytes: new Uint8Array(4) }], null);
    expect(files.map(f => f.kinds.length)).toEqual([1, 1, 1, 4]);
    expect(problems.map(p => p.name)).toEqual(['n.txt']);
    files[3].kind = null;
    const have = { kind: 'sid', file: 'old.sid', name: 'old', added: 0, data: tune(1), hash: libraryHash(tune(1)) } as LibraryItem;
    sent.length = 0;
    const r = await importRun(files, [have], send);
    expect(sent).toHaveLength(1);
    expect(libraryImportSchema.safeParse({ items: sent[0] }).success).toBe(true);
    expect(r).toEqual({ added: [{ kind: 'sid', file: 'b.x' }], same: ['a.sid', 'c.sid'], problems: [] });
    expect(importText({ ...r, problems })).toMatch(/^Imported to the library: 1 SID tune\. In the library already: a\.sid, c\.sid\. Not imported: n\.txt \(not a kind of file the library keeps\)$/);
    expect(importText({ added: [], same: ['a.sid'], problems: [] })).toBe('Nothing was imported. In the library already: a.sid');
  });
  it('sends more than one request takes in several', async () => {
    sent.length = 0;
    const { files } = importFiles(Array.from({ length: LIBRARY_IMPORT_MAX + 1 }, (_, i) => ({ name: `${i}.sid`, bytes: tune(i) })), null);
    expect((await importRun(files, [], send)).added).toHaveLength(LIBRARY_IMPORT_MAX + 1);
    expect(sent.map(s => s.length)).toEqual([LIBRARY_IMPORT_MAX, 1]);
  });
});
