/* library_add in the app (spec 13.11): what a client asked to have added, made into the library's files from the
 * showcase program, as Add to library makes them. */
import { describe, expect, it } from 'vitest';
import {
  analyze, libraryHash, mcpLibraryAsk, mcpNames, musicPlayData, parsePsid, pictureData, readLibraryFile, readPicture, render, showcaseProject, spaceAddr,
  type Addr, type LibraryItem, type McpLibraryPlan,
} from '@mimir/core';
import { mcpLibraryPlan, type McpLibraryEnv } from '../src/lib/mcp-library';
import { draftPicture, libraryDraft } from '../src/lib/library-draft';

const project = showcaseProject(), A = analyze(project), R = render(A, project);
const names = mcpNames({ project, A, R, S: A.S });
const env = (items: LibraryItem[] = []): McpLibraryEnv => ({
  A, R, items,
  source: (start: Addr, end: Addr) => ({ project: project.name, file: project.files[A.owner[start]]?.name, start: spaceAddr(start), end: spaceAddr(end - 1) + 1 }),
  music: b => { const m = A.music.find(x => x.start === b.start)!; return { d: musicPlayData(A.mem.slice(b.start, b.end), b.start, m.init, m.play), name: 'music_1800' }; },
  colors: { bg: 0, fg: 1, mc1: 15, mc2: 12 },
  formats: { mc: 'koala', hires: 'art' },
});
const plan = (items: unknown, lib: LibraryItem[] = []): McpLibraryPlan => { const a = mcpLibraryAsk({ items }, names); if ('error' in a) throw new Error(a.error); return mcpLibraryPlan(env(lib), a); };

describe('library_add in the app', () => {
  it('takes a music block as a .sid with its name, its author and where it was taken from', () => {
    const p = plan([{ address: '$1803', name: 'Showcase tune', author: 'Mimir', from: 'The showcase demo' }]);
    expect(p.refused).toEqual([]);
    const a = p.adds[0];
    expect(a).toMatchObject({ line: 1, kind: 'sid', name: 'Showcase tune', from: { project: 'mimir-showcase', file: 'mimir-showcase.prg', text: 'The showcase demo', start: 0x1800, end: 0x19cd } });
    const sid = parsePsid(a.bytes);
    expect(sid).toMatchObject({ name: 'Showcase tune', author: 'Mimir', released: 'The showcase demo', init: 0x1800, play: 0x1803 });
    expect(a.data).toBe(a.bytes);
    expect(a.text).toBe('SIDs: Showcase tune (PSID, $1800-$19cc)');
  });

  it('takes sprite, charset and bitmap blocks whole, named and drawn as the program has them', () => {
    const p = plan([{ address: 'spr_2000' }, { address: '$2900' }, { address: '$4000' }]);
    expect(p.refused).toEqual([]);
    const [spr, chr, bmp] = p.adds;
    expect(spr).toMatchObject({ kind: 'sprites', name: 'spr_2000', mc: true, colors: { bg: 0, fg: 1, mc1: 15, mc2: 12 } });
    expect(spr.bytes).toEqual(A.mem.slice(0x2000, 0x2100));
    expect(spr.text).toBe('Sprites: spr_2000 (4 sprites, multicolour, $2000-$20ff)');
    expect(chr).toMatchObject({ kind: 'chars', name: 'charset_2800', from: { start: 0x2800, end: 0x3000 } });
    // (a .64c has its load address; the library compares and draws the characters without it)
    expect([chr.bytes[0], chr.bytes[1], chr.bytes.length]).toEqual([0x00, 0x28, 0x802]);
    expect(chr.data).toEqual(A.mem.slice(0x2800, 0x3000));
    expect(readLibraryFile('chars', 'x.64c', chr.bytes)).toMatchObject({ load: 0x2800 });
    expect(bmp).toMatchObject({ kind: 'bitmaps', name: 'bitmap_4000', mc: true, format: 'koala' });
    expect(bmp.colors).toBeUndefined();
    // the file is the picture Add to library's dialog makes with what it finds
    const d = libraryDraft(env(), 0x4000)!, f = d.pic!.find(true);
    const pic = draftPicture(d.pic!, { mc: true, screen: f.screen, color: f.color, bg: f.bg ?? 0, fg: 1, mc1: 15, mc2: 12 });
    expect(bmp.data).toEqual(pictureData(pic));
    const read = readPicture('koala', bmp.bytes);
    expect('problem' in read).toBe(false);
    expect(bmp.text).toMatch(/^Bitmaps: bitmap_4000 \(multicolour bitmap, Koala Painter, \$4000-\$5f3f; /);
  });

  it('takes any bytes of the program as sprites, characters or a bitmap', () => {
    const p = plan([
      { address: '$2040', kind: 'sprites', length: 128, multicolor: false, colors: { fg: 7 }, name: 'two' },
      { address: '$2808', kind: 'chars', end: '$2818' },
      { address: '$4000', kind: 'bitmap', multicolor: false, screen: '$6000', background: 6, format: 'doodle', name: 'hires' },
    ]);
    expect(p.refused).toEqual([]);
    const [spr, chr, bmp] = p.adds;
    expect(spr).toMatchObject({ kind: 'sprites', name: 'two', mc: false, colors: { bg: 0, fg: 7, mc1: 15, mc2: 12 }, from: { start: 0x2040, end: 0x20c0 } });
    expect(spr.bytes).toEqual(A.mem.slice(0x2040, 0x20c0));
    expect(spr.text).toBe('Sprites: two (2 sprites, $2040-$20bf)');
    expect(chr).toMatchObject({ kind: 'chars', name: 'charset_2808' });
    expect(chr.data).toEqual(A.mem.slice(0x2808, 0x2818));
    expect(chr.text).toMatch(/^Chars: charset_2808 \(2 characters/);
    expect(bmp).toMatchObject({ kind: 'bitmaps', name: 'hires', mc: false, format: 'doodle' });
    expect(bmp.text).toBe('Bitmaps: hires (hires bitmap, Doodle!, $4000-$5f3f; the screen at $6000, background 6)');
    const read = readPicture('doodle', bmp.bytes);
    if ('problem' in read) throw new Error(read.problem);
    expect(read.screen.subarray(0, 40)).toEqual(A.mem.subarray(0x6000, 0x6028));
  });

  it('leaves out what the library has already, unless asked to add it again, and the same bytes twice in a call', () => {
    const first = plan([{ address: '$2000' }]).adds[0];
    const lib: LibraryItem[] = [{ kind: 'sprites', file: 'old ship.spr', name: 'ship', added: 1, hash: libraryHash(first.data), data: first.data }];
    const p = plan([{ address: '$2000' }, { address: '$2000', again: true }, { address: '$2800' }, { address: '$2800', kind: 'chars', length: 0x800 }], lib);
    expect(p.there).toEqual([{ line: 1, text: 'Sprites: spr_2000 (4 sprites, multicolour, $2000-$20ff)', file: 'Sprites\\old ship.spr' }]);
    expect(p.adds.map(a => a.line)).toEqual([2, 3]);
    expect(p.refused).toEqual([{ line: 4, why: 'the same bytes as item 3 of this call (again: true adds them twice)' }]);
  });

  it('says why something cannot be added', () => {
    const p = plan([
      { address: '$0810' }, { address: '$c000' }, { address: '$7000', kind: 'sprites', length: 64 },
      { address: '$4000', format: 'koala', multicolor: false }, { address: '$4000', multicolor: false, color_ram: '$6000' }, { address: '$2000', format: 'koala' },
      { address: '$2000', kind: 'sprites', length: 100 },
    ]);
    expect(p.adds).toEqual([]);
    expect(p.refused.map(r => r.line)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const why = p.refused.map(r => r.why);
    expect(why[0]).toMatch(/^\$0810 is in a code block \(\$0810-\$[0-9a-f]{4}\): only a music, sprite, charset or bitmap block goes in the library as it is\. Give kind and end/);
    expect(why[1]).toBe('$c000 is in no block of the program: nothing is loaded there');
    expect(why[2]).toBe('$7000-$703f: no file of the program has a byte at $7000, so there is nothing to take there');
    expect(why[3]).toBe('format: Koala Painter keeps a multicolour picture, and multicolor is false');
    expect(why[4]).toBe('color_ram: a hires bitmap has no colour RAM (multicolor: true takes it as multicolour)');
    expect(why[5]).toBe('format, screen, color_ram and background are a bitmap\'s: this is sprites');
    expect(why[6]).toBe('sprites are 64 bytes each: 100 bytes is not whole sprites');
  });
});
