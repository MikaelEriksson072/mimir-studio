/* A block of music moved in an Assembler's sources (spec 10.7, Flytta musiken): the file or the lines it is in, its `* =`,
 * its mark and names, the calls of its old address, and what is where in memory to choose a place from. */
import { describe, expect, it } from 'vitest';
import { asmBlockLines, asmBlockMarks, asmBlockText, asmFreePlaces, asmMemoryParts, asmMusicFit, asmMusicMove, asmMusicSource, checkAsm, checkMovedSid, moveSid, parsePsid, sidMoveMap, type AsmBlockLines, type AsmMusicSource, type ScriptLang, type Vfs } from '../src';
import { psidFile } from '../src/c64/psid';

const L = (...l: string[]) => l.join('\n');
/** a tune of a few bytes: play writes its table's notes one after the other, through a pointer */
const DATA = (hi: number) => [0x4c, 0x06, hi, 0x4c, 0x0c, hi, 0xa9, 0, 0x8d, 0x23, hi, 0x60, 0xac, 0x23, hi, 0xb9, 0x24, hi, 0x8d, 1, 0xd4, 0xee, 0x23, hi, 0xc0, 3, 0xd0, 5, 0xa9, 0, 0x8d, 0x23, hi, 0x60, 0xea, 0, 0x10, 0x11, 0x12, 0x10];
const SID = psidFile({ data: Uint8Array.from(DATA(0x10)), load: 0x1000, init: 0x1000, play: 0x1003, title: 'Tune', author: 'Me', released: '2026' });

const linesOf = (text: string, lang: ScriptLang) => asmBlockLines(text, asmBlockMarks([{ path: 'main.asm', text }]).marks.find(m => m.kind === 'music')!, lang) as AsmBlockLines;
function move(text: string, to: number, o: { vfs?: Vfs; lang?: ScriptLang; calls?: boolean } = {}) {
  const lang = o.lang ?? 'kickass', vfs: Vfs = { 'main.asm': text, ...o.vfs }, check = checkAsm(vfs, 'main.asm', lang);
  expect(check.problems).toEqual([]);
  const b = linesOf(text, lang), source = asmMusicSource(vfs, check, b, lang) as AsmMusicSource;
  expect(source).not.toHaveProperty('problem');
  const map = sidMoveMap(source.sid, { seconds: 5 }), moved = moveSid(source.sid, map, to);
  expect(checkMovedSid(moved, map).same).toBe(true);
  const r = asmMusicMove({ vfs, main: 'main.asm', lang, check, b, source, map, moved, to, calls: o.calls ?? true });
  const now: Vfs = { ...vfs, ...(r.file ? { [r.file.path]: r.file.bytes } : {}), ...r.texts };
  return { r, source, before: check, after: checkAsm(now, 'main.asm', lang), text: now['main.asm'] as string };
}
const block = (lang: ScriptLang, file: { path: string; offset: number } | null) => asmBlockText({ kind: 'music', lang, name: 'tune', bytes: SID, picture: false, mc: null, at: null, file } as Parameters<typeof asmBlockText>[0]).text.trimEnd();
const at = (c: ReturnType<typeof checkAsm>, a: number, n: number) => [...c.asm.mem.subarray(a, a + n)];

describe('a block of music moved', () => {
  it('that LoadSid reads: a file of its own at the new address, and what follows it stays', () => {
    const text = L(block('kickass', { path: 'music/tune.sid', offset: 0 }), '', 'after:  jsr tune.init', '        jsr tune.play', '        rts');
    const { r, after, text: now } = move(text, 0x4000, { vfs: { 'music/tune.sid': SID } });
    expect(r).toMatchObject({ problem: null, path: 'music/tune_4000.sid', kept: 0x1028, calls: [] });
    expect(parsePsid(r.file!.bytes)).toMatchObject({ location: 0x4000, init: 0x4000, play: 0x4003, name: 'Tune' });
    expect(after.problems).toEqual([]);
    expect(at(after, 0x4000, 40)).toEqual(DATA(0x40));
    expect(at(after, 0x1028, 6)).toEqual([0x20, 0, 0x40, 0x20, 3, 0x40]);
    expect(after.names.get('after')).toBe(0x1028);
    expect(now).toContain('LoadSid("music/tune_4000.sid")');
    expect(now).toContain('// @block music init=$4000 play=$4003');
    expect(now).toMatch(/\/\/ @end\n +\* = \$1028 \/\/ what comes after the music stays where it was\n/);
    // moved on: the file's name has the last address only, and nothing more is put after it
    const again = move(now, 0x2000, { vfs: { 'music/tune_4000.sid': r.file!.bytes } });
    expect(again.r).toMatchObject({ problem: null, path: 'music/tune_2000.sid', kept: null });
    // (and back, where the first file is: it has the name without an address)
    expect(again.text.match(/\* = \$1028/g)).toHaveLength(1);
  });
  it('that is .byte lines: the bytes, the names and the comments', () => {
    const text = L('* = $0810', 'start:  jsr tune_init', '        jmp tune_play', '', block('kickass', null));
    const { r, after, text: now } = move(text, 0x3000);
    expect(r).toMatchObject({ problem: null, file: null, path: null, kept: null });
    expect(at(after, 0x3000, 40)).toEqual(DATA(0x30));
    expect([after.names.get('tune_init'), after.names.get('tune_play'), after.names.get('tune')]).toEqual([0x3000, 0x3003, 0x3000]);
    expect(now).toContain('* = $3000 "tune"');
    expect(now.split('\n').length).toBe(text.split('\n').length);
  });
  it('in 64tass, from a .sid and from .byte lines', () => {
    for (const file of [{ path: 'tune.sid', offset: 0 }, null]) {
      const text = L('* = $0810', 'start   jsr tune_init', '        jmp tune_play', '', block('64tass', file), '', 'after   rts');
      const { r, after } = move(text, 0x2000, { lang: '64tass', vfs: file ? { 'tune.sid': SID } : {} });
      expect(r.problem).toBeNull();
      expect(r.kept).toBe(0x1028);
      expect(at(after, 0x2000, 40)).toEqual(DATA(0x20));
      expect(after.names.get('after')).toBe(0x1028);
    }
  });
  it('that is code of the source: its labels move by themselves, and its words of addresses too', () => {
    const text = L('* = $0810', '        jsr $1000', '* = $1000', '// @block music init=$1000 play=$1003', '        jmp init', '        jmp play', 'init:   lda #0', '        sta pos', '        rts', 'play:   ldx pos', '        lda list', '        sta $fb', '        lda list+1', '        sta $fc', '        ldy #0', '        lda ($fb),y', '        sta $d401', '        rts', 'list:   .word $1025', 'pos:    .byte 0', '        .byte $44, $45, $46, $47', '// @end');
    const { r, after, text: now } = move(text, 0x5000);
    expect(r.problem).toBeNull();
    expect(now).toContain('list:   .word $5025');
    expect(at(after, 0x0810, 3)).toEqual([0x20, 0x00, 0x50]);
  });
  it('changes the calls of its old address by number, when that is asked', () => {
    const text = L('.const play_it = $1003', '.const colour = $1024', '* = $0810', 'start:  lda #0', '        jsr $1000 // init at $1000', '        jsr play_it', '        lda $1023', '        lda #<$1003', '        ldx $2000', '        rts', block('kickass', null));
    const a = move(text, 0x4000), b = move(text, 0x4000, { calls: false });
    expect(a.r.calls.map(c => [c.line, c.now])).toEqual([[1, '.const play_it = $4003'], [5, 'jsr $4000'], [7, 'lda $4023'], [8, 'lda #<$4003']]);
    expect(a.text).toContain('jsr $4000 // init at $1000');
    expect(a.text).toContain('.const colour = $1024');
    expect(at(a.after, 0x0812, 3)).toEqual([0x20, 0x00, 0x40]);
    expect(b.r.calls).toHaveLength(4);
    expect(at(b.after, 0x0812, 3)).toEqual([0x20, 0x00, 0x10]);
  });
  it('is not done over something else, and says what is there', () => {
    const text = L('* = $0810', 'start:  rts', block('kickass', null), '* = $2000 "more"', 'more:   .fill 16, 1');
    const { r, text: now } = move(text, 0x2000);
    expect(r.problem).toMatch(/does not assemble with it at \$2000: memory at \$2000 written twice/);
    expect(now).toBe(text);
  });
});

describe('what is in memory', () => {
  const text = L('* = $0810', 'start:  lda #0', '        sta $4000,x', '        jsr tune_init', '        rts', block('kickass', null), '* = $2000', '// @block sprite', 'ship:   .fill 64, 1', '// @end');
  const check = checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), src = [{ path: 'main.asm', text }];
  it('is the blocks and the code, the music itself left out when it is moved', () => {
    expect(asmMemoryParts(check, src).map(p => [p.start, p.end, p.kind, p.name])).toEqual([[0x0810, 0x0819, 'code', 'start'], [0x1000, 0x1028, 'music', 'tune'], [0x2000, 0x2040, 'sprite', 'ship']]);
    const b = linesOf(text, 'kickass');
    expect(asmMemoryParts(check, src, null, { file: 'main.asm', from: b.from, to: b.to }).map(p => p.kind)).toEqual(['code', 'sprite']);
    expect(asmMemoryParts(null, src)).toEqual([]);
  });
  it('is what the code uses without bytes there too', () => {
    const mem = check.asm.mem, xrefs = new Map([[0x4000, [{ from: 0x0812, kind: 'write' as const }]], [0xd020, [{ from: 0x0812, kind: 'write' as const }]]]);
    expect(asmMemoryParts(check, src, { mem, xrefs, insLen: new Uint8Array(0x10000) }).filter(p => p.kind === 'used')).toMatchObject([{ start: 0x4000, end: 0x4100 }]);
  });
  it('leaves places free, and a tune begins in one by whole pages', () => {
    const free = asmFreePlaces(asmMemoryParts(check, src), 0x100);
    expect(free).toEqual([{ start: 0x0819, end: 0x1000, rom: false }, { start: 0x1028, end: 0x2000, rom: false }, { start: 0x2040, end: 0xd000, rom: true }, { start: 0xe000, end: 0xfffa, rom: true }]);
    const map = { image: { start: 0x1000, end: 0x1300 }, area: { start: 0x1000, end: 0x1310 } };
    expect(free.map(f => asmMusicFit(f, map))).toEqual([0x0900, 0x1100, 0x2100, 0xe000]);
    expect(asmMusicFit({ start: 0x1080, end: 0x1400, rom: false }, map)).toBeNull();
    expect(asmMusicFit({ start: 0x9f00, end: 0xd000, rom: true }, map)).toBe(0xc000);
  });
});
