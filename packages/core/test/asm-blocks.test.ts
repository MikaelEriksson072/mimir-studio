import { describe, expect, it } from 'vitest';
import { ASM_TYPE_CHOICES, asmApplyLineEdits, asmBlockBytes, asmBlockCount, asmBlockCountEdits, asmBlockMarks, asmBlockText, asmCurve, asmEncodingAt, asmLabel, asmMarkAt, asmMarkMcEdit, asmNumber, asmSequence, asmTextBytes, asmTextProblem, asmTypeChoiceOf, asmTypeEdits, asmTypeTarget, asmTypedTexts, asmValues, libraryLabel, type AsmBlockKind, type AsmCurve, type AsmDataAs } from '../src/asm-blocks';
import { textBytes } from '../src/c64/text';
import { asmLineSpans, asmProgram, checkAsm } from '../src/asm-project';
import { makePsid, parsePsid } from '../src/c64/psid';
import { trkSidFile } from '../src/tracker/player-6510';
import { newPattern, newSong, rowOf, tidySong, type TrkSample } from '../src/tracker/song';
import { pictureData, picture, writePicture } from '../src/c64/pictures';
import type { ScriptLang } from '../src/types';

const bytes = (n: number, f: (i: number) => number) => Uint8Array.from({ length: n }, (_, i) => f(i) & 0xff);
const SPRITES = bytes(128, i => i * 7 + 1);
const LANGS: ScriptLang[] = ['kickass', '64tass'];
/** a program of `lang` with `block` after its code */
const program = (lang: ScriptLang, block: string) => (lang === '64tass'
  ? `        * = $0801\n        .byte $0b, $08, $ea, $07, $9e\n        .text "2061"\n        .byte 0, 0, 0\nstart   lda #0\n        rts\n${block}`
  : `BasicUpstart2(start)\nstart:\n        lda #0\n        rts\n${block}`);

describe('blocks marked in the sources', () => {
  it('reads each block between @block and @end, what it is and how it is drawn or played', () => {
    const { marks, warnings } = asmBlockMarks([{ path: 'main.asm', text: [
      'start: rts',
      '// @block sprite multicolor',
      'spr: .byte 0',
      '// @end',
      '; @block music init=$1000 play=$1003',
      '.byte 1',
      '// @end',
      '  // @block text screen',
      '.text "A"',
    ].join('\n') }]);
    expect(warnings).toEqual([]);
    expect(marks).toEqual([
      { file: 'main.asm', line: 2, end: 4, kind: 'sprite', props: { mc: true } },
      { file: 'main.asm', line: 5, end: 7, kind: 'music', props: { init: 0x1000, play: 0x1003 } },
      // a block without an @end goes to the end of its file
      { file: 'main.asm', line: 8, end: 10, kind: 'text', props: { enc: 'screen' } },
    ]);
    expect(asmMarkAt(marks, 'main.asm', 3)?.kind).toBe('sprite');
    expect(asmMarkAt(marks, 'main.asm', 4)).toBe(null);
    expect(asmMarkAt(marks, 'other.asm', 3)).toBe(null);
  });
  it('says what it does not understand, on its line', () => {
    const { marks, warnings } = asmBlockMarks([{ path: 'a.asm', text: '// @block pictures\n.byte 1\n// @end\n// @end\n// @block sprite sideways\n// @block data\n' }]);
    expect(marks.map(m => m.kind)).toEqual(['data', 'sprite', 'data']);
    expect(warnings.map(w => w.line)).toEqual([1, 4, 5, 6]);
    expect(warnings[0].msg).toMatch(/not a kind of block/);
  });
  it('makes the program\'s bytes code, its BASIC line BASIC, and a block\'s bytes what the block is', () => {
    const text = program('kickass', '        .align $40\n// @block sprite hires\nspr:\n        .fill 64, i\n// @end\ntail:   .byte 1, 2\n');
    const c = checkAsm({ 'main.asm': text }, 'main.asm', 'kickass');
    expect(c.ok).toBe(true);
    const p = asmProgram(c, 'main.asm', asmBlockMarks([{ path: 'main.asm', text }]).marks);
    const spr = c.names.get('spr')!, tail = c.names.get('tail')!;
    expect(spr % 64).toBe(0);
    expect(p.overrides).toEqual([
      { start: 0x0801, end: 0x080d, type: 'basic' },
      // (the code, then the .align's zeros: no block)
      { start: 0x080e, end: spr, type: 'code' },
      { start: spr, end: spr + 64, type: 'sprite', props: { mc: false } },
      { start: tail, end: tail + 2, type: 'code' },
    ]);
  });
});

describe('a new block, written for its assembler', () => {
  const check = (lang: ScriptLang, text: string, vfs: Record<string, string | Uint8Array> = {}) => {
    const src = program(lang, text);
    const c = checkAsm({ 'main.asm': src, ...vfs }, 'main.asm', lang);
    expect(c.problems).toEqual([]);
    return { c, p: asmProgram(c, 'main.asm', asmBlockMarks([{ path: 'main.asm', text: src }]).marks) };
  };
  const at = (c: ReturnType<typeof checkAsm>, a: number, n: number) => [...c.asm.mem.subarray(a, a + n)];

  for (const lang of LANGS) {
    it(`writes sprites as 21 rows of 3 binary bytes and the 64th byte, aligned to 64, as .byte lines or a file (${lang})`, () => {
      const t = asmBlockText({ kind: 'sprite', lang, name: 'ship', bytes: SPRITES, mc: true, at: null });
      const lines = t.text.split('\n');
      expect(lines[0]).toBe('        .align $40');
      expect(lines[1]).toBe(`${lang === '64tass' ? ';' : '//'} @block sprite multicolor`);
      expect(lines[t.labelLine]).toBe(lang === '64tass' ? 'ship' : 'ship:');
      expect(lines.filter(l => /^\s+\.byte %[01]{8}, %[01]{8}, %[01]{8}$/.test(l))).toHaveLength(42);
      const { c, p } = check(lang, t.text);
      const ship = c.names.get('ship')!;
      expect(ship % 64).toBe(0);
      expect(at(c, ship, 128)).toEqual([...SPRITES]);
      expect(p.overrides.find(o => o.start === ship)).toEqual({ start: ship, end: ship + 128, type: 'sprite', props: { mc: true } });
      // the same from a file of the project, after its load address
      const f = asmBlockText({ kind: 'sprite', lang, name: 'ship', bytes: SPRITES, mc: true, at: 0x2000, file: { path: 'sprites/ship.spr', offset: 2 } });
      expect(f.text).toContain(lang === '64tass' ? '.binary "sprites/ship.spr", 2, 128' : '.import binary "sprites/ship.spr", 2, 128');
      const g = check(lang, f.text, { 'sprites/ship.spr': Uint8Array.from([0, 0x20, ...SPRITES]) });
      expect(g.c.names.get('ship')).toBe(0x2000);
      expect(at(g.c, 0x2000, 128)).toEqual([...SPRITES]);
      expect(g.p.overrides.find(o => o.start === 0x2000)?.type).toBe('sprite');
    });

    it(`writes a charset a char a line, a screen a row a line, data 8 a line (${lang})`, () => {
      const chars = bytes(32, i => i ^ 0x55), screen = bytes(1000, i => i % 40), data = bytes(10, i => 100 + i);
      const block = [
        asmBlockText({ kind: 'charset', lang, name: 'font', bytes: chars, mc: null, at: null }).text,
        asmBlockText({ kind: 'screen', lang, name: 'scr', bytes: screen, at: null }).text,
        asmBlockText({ kind: 'data', lang, name: 'tab', bytes: data, at: null }).text,
      ].join('');
      expect(block).toMatch(/\.byte \$55, \$54, \$57, \$56, \$51, \$50, \$53, \$52\s+(\/\/|;) char \$00/);
      const { c, p } = check(lang, block);
      const font = c.names.get('font')!, scr = c.names.get('scr')!, tab = c.names.get('tab')!;
      expect(font % 0x800).toBe(0);
      expect(scr % 0x400).toBe(0);
      expect(at(c, font, 32)).toEqual([...chars]);
      expect(at(c, scr, 1000)).toEqual([...screen]);
      expect(at(c, tab, 10)).toEqual([...data]);
      expect(p.overrides.filter(o => o.type !== 'code' && o.type !== 'basic').map(o => [o.type, o.start, o.end - o.start])).toEqual([['charset', font, 32], ['screen', scr, 1000], ['data', tab, 10]]);
    });

    it(`writes a picture: its bitmap, screen and colours as blocks, and its background (${lang})`, () => {
      const pic = picture({ mc: true, bitmap: bytes(8000, i => i * 3), screen: bytes(1000, i => i), color: bytes(1000, i => i & 15), bg: 6 });
      const body = pictureData(pic), koala = writePicture('koala', pic);
      for (const file of [null, { path: 'bitmaps/pic.kla', offset: 2 }]) {
        const t = asmBlockText({ kind: 'bitmap', lang, name: 'pic', bytes: body, picture: true, mc: true, at: 0x4000, file });
        const { c, p } = check(lang, t.text, file ? { 'bitmaps/pic.kla': koala } : {});
        expect(c.names.get('pic')).toBe(0x4000);
        expect(at(c, 0x4000, 10000)).toEqual([...body.subarray(0, 10000)]);
        expect(c.names.get('pic_screen')).toBe(0x4000 + 8000);
        expect(c.names.get('pic_colors')).toBe(0x4000 + 9000);
        expect(c.names.get('pic_bg')).toBe(6);
        expect(p.overrides.filter(o => o.start >= 0x4000).map(o => [o.type, o.start, o.end])).toEqual([['bitmap', 0x4000, 0x4000 + 8000], ['screen', 0x4000 + 8000, 0x4000 + 9000], ['data', 0x4000 + 9000, 0x4000 + 10000]]);
      }
    });

    it(`writes music at its load address, with init and play, as .byte lines or the .sid (${lang})`, () => {
      const sid = makePsid(bytes(40, i => i + 1), 0x1000, 0x1000, 0x1003, 'Tune');
      for (const file of [null, { path: 'music/tune.sid' }]) {
        const t = asmBlockText({ kind: 'music', lang, name: 'tune', bytes: sid, at: null, file });
        const { c, p } = check(lang, t.text, file ? { 'music/tune.sid': sid } : {});
        expect(at(c, 0x1000, 40)).toEqual([...bytes(40, i => i + 1)]);
        expect(p.overrides.find(o => o.start === 0x1000)).toEqual({ start: 0x1000, end: 0x1028, type: 'music', props: { init: 0x1000, play: 0x1003 } });
        // Kick Assembler reads the .sid with LoadSid: init and play are its variable's
        if (lang === 'kickass' && file) expect(t.text).toContain('.var tune = LoadSid("music/tune.sid")');
        else { expect(c.names.get('tune_init')).toBe(0x1000); expect(c.names.get('tune_play')).toBe(0x1003); }
      }
    });

    it(`never says to call the play of a .sid that has none (${lang})`, () => {
      // an RSID has play 0, and jsr tune.play would be jsr $0000. A SidTracker song with samples is one, and is called at
      // the two jumps it begins with; another is played by the interrupts its init starts
      const smp: TrkSample = { name: 'Drum', pcm: new Int8Array(300).fill(50), pcmRate: 8000, rate: 6000, from: 0, to: 300, loop: -1, gain: 100, dither: false };
      const hits = newPattern(16); hits.rows[0] = rowOf('C-4 01 ...');
      const song = trkSidFile(tidySong({ ...newSong(), samples: [smp], patterns: [hits], scenes: [{ name: '', rows: 16, cells: [null, null, null, { pattern: 0, transpose: 0 }] }] })), other = makePsid(bytes(40, i => i + 1), 0x1000, 0x1010, 0, 'Digi', true);
      expect([parsePsid(song).play, parsePsid(song).init !== 0x1000, parsePsid(other).play]).toEqual([0, true, 0]);
      const text = (sid: Uint8Array, file: { path: string } | null) => {
        const t = asmBlockText({ kind: 'music', lang, name: 'tune', bytes: sid, at: null, file });
        return { text: t.text, ...check(lang, t.text, file ? { 'music/tune.sid': sid } : {}) };
      };
      for (const file of [null, { path: 'music/tune.sid' }]) {
        const a = text(song, file), b = text(other, file);
        for (const x of [a, b]) expect(x.text).not.toMatch(/jsr tune\.play/);
        expect(a.p.overrides.find(o => o.start === 0x1000)).toMatchObject({ type: 'music', props: { init: parsePsid(song).init } });
        if (lang === 'kickass' && file) {
          expect(a.text).toContain('jsr tune.location, jsr tune.location + 3 (it has samples: no .play)');
          expect(b.text).toContain('jsr tune.init, whose interrupts play it (no .play)');
        } else {
          // (JMP init, JMP play)
          expect([a.c.names.get('tune_init'), a.c.names.get('tune_play')]).toEqual([0x1000, 0x1003]);
          expect([at(a.c, 0x1000, 1), at(a.c, 0x1003, 1)]).toEqual([[0x4c], [0x4c]]);
          expect([b.c.names.get('tune_init'), b.c.names.get('tune_play')]).toEqual([0x1010, undefined]);
          expect(b.text).toContain('and its interrupts play it');
        }
      }
    });

    it(`writes data as words, and as a table of the low bytes and one of the high bytes (${lang})`, () => {
      const cm = lang === '64tass' ? ';' : '//';
      // words of bytes, the low byte first; a byte left over is a .byte
      const w = asmBlockText({ kind: 'data', as: 'words', lang, name: 'ptrs', bytes: Uint8Array.of(0x00, 0x04, 0x28, 0x04, 0x50, 0x04, 0x99), at: null });
      expect(w.text.split('\n').slice(0, 3)).toEqual([`${cm} @block words`, lang === '64tass' ? 'ptrs' : 'ptrs:', '        .word $0400, $0428, $0450']);
      expect(w.text).toMatch(/\.byte \$99\s+(\/\/|;) a byte left over/);
      // values as the source writes them: numbers, labels, expressions
      const v = asmBlockText({ kind: 'data', as: 'words', lang, name: 'jumps', bytes: new Uint8Array(6), values: ['start', 'start+1', '$1234'], at: 0x3000 });
      expect(v.text).toContain('        .word start, start+1, $1234\n');
      const b = asmBlockText({ kind: 'data', lang, name: 'vals', bytes: new Uint8Array(3), values: ['1', '%10', '<start'], at: null });
      expect(b.text).toContain('        .byte 1, %10, <start\n');
      // two tables: the low bytes at <name>_lo, the high bytes at <name>_hi (an expression in brackets)
      const seq = asmSequence(0x0400, 40, 25, 'lohi');
      if ('problem' in seq) throw new Error(seq.problem);
      const t = asmBlockText({ kind: 'data', as: 'lohi', lang, name: 'rows', bytes: new Uint8Array(50), values: seq.values, note: '$0400 + 40 * i', at: null });
      const tl = t.text.split('\n');
      expect(tl.slice(0, 4)).toEqual([`${cm} @block table`, lang === '64tass' ? 'rows_lo' : 'rows_lo:', `        ${cm} $0400 + 40 * i`, '        .byte <$0400, <$0428, <$0450, <$0478, <$04a0, <$04c8, <$04f0, <$0518']);
      expect(tl[t.labelLine]).toMatch(/^rows_lo/);
      expect(tl).toContain(lang === '64tass' ? 'rows_hi' : 'rows_hi:');
      const e = asmBlockText({ kind: 'data', as: 'lohi', lang, name: 'tab', bytes: new Uint8Array(4), values: ['start', 'start + 2'], at: null });
      expect(e.text).toContain('.byte <start, <(start + 2)\n');
      expect(e.text).toContain('.byte >start, >(start + 2)\n');
      // (bytes two and two are words; an empty one to fill in)
      const z = asmBlockText({ kind: 'data', as: 'lohi', lang, name: 'empty', bytes: new Uint8Array(4), at: null });
      expect(z.text).toContain('.byte <$0000, <$0000\n');
      expect(() => asmBlockText({ kind: 'data', as: 'lohi', lang, name: 'f', bytes: new Uint8Array(4), at: null, file: { path: 'data/f.bin' } })).toThrow(/written in the source/);

      const { c, p } = check(lang, w.text + v.text + b.text + t.text + e.text + z.text);
      const start = c.names.get('start')!, ptrs = c.names.get('ptrs')!, lo = c.names.get('rows_lo')!, hi = c.names.get('rows_hi')!, tab = c.names.get('tab_lo')!;
      expect(at(c, ptrs, 7)).toEqual([0x00, 0x04, 0x28, 0x04, 0x50, 0x04, 0x99]);
      expect(at(c, 0x3000, 6)).toEqual([start & 0xff, start >> 8, (start + 1) & 0xff, (start + 1) >> 8, 0x34, 0x12]);
      expect(at(c, c.names.get('vals')!, 3)).toEqual([1, 2, start & 0xff]);
      expect(hi).toBe(lo + 25);
      expect(at(c, lo, 25)).toEqual(Array.from({ length: 25 }, (_, i) => (0x0400 + 40 * i) & 0xff));
      expect(at(c, hi, 25)).toEqual(Array.from({ length: 25 }, (_, i) => (0x0400 + 40 * i) >> 8));
      expect(at(c, tab, 4)).toEqual([start & 0xff, (start + 2) & 0xff, start >> 8, (start + 2) >> 8]);
      const kinds = p.overrides.filter(o => o.type !== 'code' && o.type !== 'basic').map(o => [o.type, o.start, o.end - o.start]);
      expect(kinds).toContainEqual(['words', ptrs, 7]);
      expect(kinds).toContainEqual(['words', 0x3000, 6]);
      expect(kinds).toContainEqual(['table', lo, 50]);
    });

    it(`writes text in its encoding, each text with its end: a 0, its length first, bit 7 of its last character (${lang})`, () => {
      const cm = lang === '64tass' ? ';' : '//', dir = lang === '64tass' ? '.enc' : '.encoding';
      const typed = (text: string, enc: Parameters<typeof asmTypedTexts>[1], lines?: 'texts' | 'return') => { const r = asmTypedTexts(text, enc, lines); expect(r.bad).toEqual([]); return r.texts; };
      const block = (name: string, text: string, enc: Parameters<typeof asmTypedTexts>[1], end: Parameters<typeof asmTextBytes>[1], more: { lines?: 'texts' | 'return'; encBefore?: string } = {}) => {
        const texts = typed(text, enc, more.lines);
        expect(asmTextProblem(texts, end, enc)).toBeNull();
        const bytes = asmTextBytes(texts, end);
        return { bytes, t: asmBlockText({ kind: 'text', lang, name, bytes, texts, enc, end, at: null, ...(more.encBefore ? { encBefore: more.encBefore } : {}) }) };
      };
      // screen codes, a 0 after it: the letters are 1-26 whatever case they are typed in
      const zero = block('hello', 'Hello World', 'screen', 'zero');
      expect([...zero.bytes]).toEqual([8, 5, 12, 12, 15, 32, 23, 15, 18, 12, 4, 0]);
      const zl = zero.t.text.split('\n');
      expect(zl[0]).toBe(`${cm} @block text screen`);
      expect(zl[zero.t.labelLine]).toBe(lang === '64tass' ? 'hello' : 'hello:');
      expect(zl[2]).toBe(`        ${dir} "${lang === '64tass' ? 'screen' : 'screencode_upper'}"`);
      expect(zl[3]).toBe(`        .text "${lang === '64tass' ? 'hello world' : 'HELLO WORLD'}"`);
      expect(zl[4]).toMatch(/^ {8}\.byte 0\s+(\/\/|;) the end of the text$/);
      // (the encoding the source had comes back after the block)
      expect(zl[5]).toMatch(new RegExp(`^ {8}\\${dir} "${lang === '64tass' ? 'none' : 'screencode_mixed'}"\\s+(//|;) as before the block$`));
      expect(zl[6]).toBe(`${cm} @end`);
      // the length first; PETSCII is 64tass's own encoding, and Kick Assembler's when the source said so above
      const len = block('counted', 'READY.', 'petscii', 'length', { encBefore: lang === '64tass' ? 'none' : 'petscii_upper' });
      expect([...len.bytes]).toEqual([6, 0x52, 0x45, 0x41, 0x44, 0x59, 0x2e]);
      expect(len.t.text).not.toContain(dir);
      expect(len.t.text).toMatch(/\.byte 6\s+(\/\/|;) its length: 6 characters/);
      // bit 7 of the last character, each line a text of its own
      const bit = block('words', 'ONE\nTWO\n\n', 'screen', 'bit7');
      expect([...bit.bytes]).toEqual([15, 14, 5 | 0x80, 20, 23, 15 | 0x80]);
      expect(bit.t.text).toMatch(/\.text "(ON|on)"\n {8}\.byte \$85\s+(\/\/|;) "E" with bit 7 set: the last character/);
      // mixed case, a quotation mark and £ as bytes where the assembler's strings have no character, RETURN for a new line
      const mix = block('mixed', 'Say "Hi" £5\nBye', 'petscii-mixed', 'zero', { lines: 'return' });
      expect([...mix.bytes]).toEqual([0xd3, 0x41, 0x59, 0x20, 0x22, 0xc8, 0x49, 0x22, 0x20, 0x5c, 0x35, 0x0d, 0xc2, 0x59, 0x45, 0]);
      expect(mix.t.text).toMatch(/\.byte \$22\s+(\/\/|;) a quotation mark/);
      expect(mix.t.text).toMatch(/\.byte \$0d\s+(\/\/|;) return: the start of the next line/);
      // a long text: 40 characters a line; no end
      const long = block('scroll', 'a'.repeat(95), 'screen-mixed', 'none');
      expect(long.t.text.match(/^ {8}\.text "a+"$/gm)!.map(l => l.length - 16)).toEqual([40, 40, 15]);

      const { c, p } = check(lang, zero.t.text + len.t.text + bit.t.text + mix.t.text + long.t.text);
      for (const [name, b] of [['hello', zero], ['counted', len], ['words', bit], ['mixed', mix], ['scroll', long]] as const) expect(at(c, c.names.get(name)!, b.bytes.length), name).toEqual([...b.bytes]);
      const hello = c.names.get('hello')!;
      expect(p.overrides.find(o => o.start === hello)).toEqual({ start: hello, end: hello + 12, type: 'text', props: { enc: 'screen' } });
      expect(p.overrides.find(o => o.start === c.names.get('mixed'))).toMatchObject({ type: 'text', props: { enc: 'petscii-mixed' } });
    });

    it(`writes a table of a curve as its values or as the formula the assembler works out: the same bytes (${lang})`, () => {
      const cm = lang === '64tass' ? ';' : '//', pi = lang === '64tass' ? 'pi' : 'PI';
      const sine = asmCurve({ shape: 'sine', count: 256, low: 0, high: 255, waves: 1 }, 'bytes', lang);
      if ('problem' in sine) throw new Error(sine.problem);
      // from the middle up: the highest a quarter on, the middle half way, the lowest three quarters on
      expect([sine.bytes[0], sine.bytes[64], sine.bytes[128], sine.bytes[192]]).toEqual([0x80, 0xff, 0x80, 0x00]);
      expect(sine.values.slice(0, 4)).toEqual(['$80', '$83', '$86', '$89']);
      const vals = asmBlockText({ kind: 'table', lang, name: 'sine', bytes: sine.bytes, values: sine.values, note: sine.note, as: 'bytes', at: null });
      const vl = vals.text.split('\n');
      expect(vl[0]).toBe(`${cm} @block table`);
      expect(vl[vals.labelLine]).toBe(lang === '64tass' ? 'sine' : 'sine:');
      expect(vl[vals.labelLine + 1]).toBe(`        ${cm} sine from 0 to 255, 1 wave in 256 values: floor(127.5 + 127.5 * sin(2 * ${pi} * i / 256${lang === '64tass' ? '.0' : ''}) + 0.5), i = 0-255`);
      expect(vl[vals.labelLine + 2]).toBe('        .byte $80, $83, $86, $89, $8c, $8f, $92, $95');
      const form = asmBlockText({ kind: 'table', lang, name: 'sine', bytes: sine.bytes, values: sine.values, as: 'bytes', formula: { shape: 'sine', count: 256, low: 0, high: 255, waves: 1 }, at: null });
      expect(form.text).toBe([`${cm} @block table`, lang === '64tass' ? 'sine' : 'sine:', `        ${cm} sine from 0 to 255, 1 wave in 256 values`,
        lang === '64tass' ? '        .byte floor(127.5 + 127.5 * sin(2 * pi * range(256) / 256.0) + 0.5)' : '        .fill 256, floor(127.5 + 127.5 * sin(2 * PI * i / 256) + 0.5)', `${cm} @end`, ''].join('\n'));

      // every curve, of bytes, words and low/high tables, signed, half a wave: its values and its formula give the bytes asmCurve says
      const curves: [string, AsmCurve, AsmDataAs][] = [
        ['c_sine', { shape: 'sine', count: 256, low: 0, high: 255, waves: 1 }, 'bytes'],
        ['c_cos', { shape: 'cosine', count: 64, low: 0, high: 2000, waves: 2 }, 'words'],
        ['c_bounce', { shape: 'bounce', count: 32, low: 10, high: 100, waves: 2 }, 'bytes'],
        ['c_tri', { shape: 'triangle', count: 40, low: 5, high: 55, waves: 3 }, 'bytes'],
        ['c_signed', { shape: 'sine', count: 16, low: -64, high: 63, waves: 1 }, 'bytes'],
        ['c_x', { shape: 'sine', count: 16, low: 24, high: 320, waves: 1 }, 'lohi'],
        ['c_half', { shape: 'sine', count: 50, low: 0, high: 99, waves: 0.5 }, 'bytes'],
        ['c_wsigned', { shape: 'triangle', count: 20, low: -1000, high: 1000, waves: 1.5 }, 'words'],
      ];
      let text = '';
      const want: [string, number[]][] = [];
      for (const [name, curve, as] of curves) {
        const r = asmCurve(curve, as, lang);
        if ('problem' in r) throw new Error(`${name}: ${r.problem}`);
        for (const [n, formula] of [[name, curve], [`${name}_v`, null]] as const) {
          text += asmBlockText({ kind: 'table', lang, name: n, bytes: r.bytes, values: r.values, note: r.note, as, formula, at: null }).text;
          if (as === 'lohi') { want.push([`${n}_lo`, [...r.bytes.subarray(0, curve.count)]], [`${n}_hi`, [...r.bytes.subarray(curve.count)]]); }
          else want.push([n, [...r.bytes]]);
        }
      }
      const { c, p } = check(lang, text);
      for (const [n, b] of want) expect(at(c, c.names.get(n)!, b.length), n).toEqual(b);
      // marked as a table (of bytes, low/high), as words
      expect(p.overrides.find(o => o.start === c.names.get('c_sine'))).toMatchObject({ type: 'table', end: c.names.get('c_sine')! + 256 });
      expect(p.overrides.find(o => o.start === c.names.get('c_cos'))).toMatchObject({ type: 'words' });
      expect(p.overrides.find(o => o.start === c.names.get('c_x_lo'))).toMatchObject({ type: 'table', end: c.names.get('c_x_lo')! + 32 });
      // (signed: the two's complement, the lowest -64 = $c0)
      expect(Math.min(...want.find(w => w[0] === 'c_signed')![1].map(v => (v >= 0x80 ? v - 0x100 : v)))).toBe(-64);
    });

    it(`writes a fill: one value repeated (${lang})`, () => {
      const cm = lang === '64tass' ? ';' : '//';
      const fill = asmBlockText({ kind: 'fill', lang, name: 'gap', bytes: new Uint8Array(100).fill(0xea), at: 0x3000 });
      const fl = fill.text.split('\n');
      expect(fl[1]).toBe(`${cm} @block fill`);
      expect(fl[fill.labelLine]).toBe(lang === '64tass' ? 'gap' : 'gap:');
      expect(fl[fill.labelLine + 1]).toMatch(/^ {8}\.fill 100, \$ea\s+(\/\/|;) 100 bytes of \$ea$/);
      expect(() => asmBlockText({ kind: 'fill', lang, name: 'x', bytes: Uint8Array.of(1, 2), at: null })).toThrow(/one value repeated/);
      const { c, p } = check(lang, fill.text);
      expect(at(c, 0x3000, 101)).toEqual([...new Array(100).fill(0xea), 0]);
      expect(p.overrides.find(o => o.start === 0x3000)).toEqual({ start: 0x3000, end: 0x3064, type: 'fill' });
    });
  }

  it('says why a curve cannot be a table', () => {
    const why = (o: Partial<AsmCurve>, as: AsmDataAs = 'bytes') => { const r = asmCurve({ shape: 'sine', count: 256, low: 0, high: 255, waves: 1, ...o }, as, 'kickass'); return 'problem' in r ? r.problem : null; };
    expect(why({})).toBeNull();
    expect(why({ high: 256 })).toBe('a byte holds -128 to 127 (signed) or 0 to 255: 256 does not fit');
    expect(why({ high: 256 }, 'words')).toBeNull();
    expect(why({ low: -10, high: 200 })).toBe('a byte holds -128 to 127 (signed) or 0 to 255: -10 to 200 does not fit');
    expect(why({ low: -129, high: 0 })).toMatch(/does not fit/);
    expect(why({ low: 10, high: 10 })).toMatch(/under the highest/);
    expect(why({ count: 0 })).toMatch(/1 to 65536 values/);
    expect(why({ count: 40000 }, 'words')).toMatch(/1 to 32768 values/);
    expect(why({ waves: 0 })).toMatch(/the waves/);
    expect(why({ waves: Number.NaN })).toMatch(/the waves/);
    expect(why({ low: 1.5 })).toMatch(/whole numbers/);
  });
});

describe('what is typed for a data block and a text block', () => {
  it('reads numbers as a source writes them', () => {
    expect([asmNumber('$0400'), asmNumber('%1010'), asmNumber(' 40 '), asmNumber('-40'), asmNumber('0x10'), asmNumber('start'), asmNumber('')]).toEqual([0x400, 10, 40, -40, null, null, null]);
  });
  it('takes values with commas or spaces between them, as they are typed, and says what is none', () => {
    expect(asmValues('1, 2,3\n$ff %1010\nstart + 1, end\n\n', 'bytes')).toEqual({ values: ['1', '2', '3', '$ff', '%1010', 'start + 1', 'end'] });
    expect(asmValues('irq1 irq2\n$ffff', 'words')).toEqual({ values: ['irq1', 'irq2', '$ffff'] });
    expect(asmValues('', 'lohi')).toEqual({ values: [] });
    expect(asmValues('1, 256', 'bytes')).toEqual({ problem: '256 is more than a byte holds' });
    expect(asmValues('$10000', 'lohi')).toEqual({ problem: '$10000 is more than a word holds' });
    expect(asmValues('-1, -128', 'bytes')).toEqual({ values: ['-1', '-128'] });
    expect(asmValues('-129', 'bytes')).toMatchObject({ problem: expect.stringMatching(/more than a byte/) });
    expect(asmValues('0x10', 'bytes')).toMatchObject({ problem: expect.stringMatching(/"0x10" is not a value/) });
    expect(asmValues('"text"', 'bytes')).toMatchObject({ problem: expect.stringMatching(/is not a value/) });
    // (a comma left out in a line that has commas: not one value)
    expect(asmValues('start, $1234 70000', 'words')).toMatchObject({ problem: expect.stringMatching(/"\$1234 70000" is not a value/) });
    expect(asmValues('a + 1, (b - 2) * 3, <c', 'bytes')).toEqual({ values: ['a + 1', '(b - 2) * 3', '<c'] });
  });
  it('makes a sequence, and says where it leaves what a byte or a word holds', () => {
    expect(asmSequence(0, 8, 4, 'bytes')).toEqual({ values: ['$00', '$08', '$10', '$18'] });
    expect(asmSequence(0x0400, 40, 3, 'words')).toEqual({ values: ['$0400', '$0428', '$0450'] });
    expect(asmSequence(0x10, -8, 3, 'bytes')).toEqual({ values: ['$10', '$08', '$00'] });
    expect(asmSequence(0, 8, 40, 'bytes')).toEqual({ problem: 'value 32 of the sequence is $100: more than a byte holds' });
    expect(asmSequence(8, -8, 3, 'words')).toEqual({ problem: 'value 2 of the sequence is -8: less than 0' });
    expect(asmSequence(0, 1, 0, 'bytes')).toMatchObject({ problem: expect.stringMatching(/1 to 65536/) });
  });
  it('gives the bytes of a typed text in each encoding, and the characters it has none for', () => {
    expect([...textBytes('Ab@[]1 !', 'petscii').bytes]).toEqual([0x41, 0x42, 0x40, 0x5b, 0x5d, 0x31, 0x20, 0x21]);
    expect([...textBytes('Ab@[]1 !', 'screen').bytes]).toEqual([1, 2, 0, 0x1b, 0x1d, 0x31, 0x20, 0x21]);
    expect([...textBytes('Ab', 'petscii-mixed').bytes]).toEqual([0xc1, 0x42]);
    expect([...textBytes('Ab', 'screen-mixed').bytes]).toEqual([0x41, 2]);
    expect([...textBytes('£↑←"', 'petscii').bytes]).toEqual([0x5c, 0x5e, 0x5f, 0x22]);
    expect([...textBytes('£↑←', 'screen').bytes]).toEqual([0x1c, 0x1e, 0x1f]);
    expect(textBytes('a_é_b{', 'petscii')).toEqual({ bytes: Uint8Array.of(0x41, 0x42), bad: ['_', 'é', '{'] });
  });
  it('splits a typed text into texts, or keeps it one with RETURN between its lines (PETSCII)', () => {
    expect(asmTypedTexts('A\r\n\nB\n\n', 'screen').texts.map(t => [...t])).toEqual([[1], [], [2]]);
    expect(asmTypedTexts('A\nB\n', 'petscii', 'return').texts.map(t => [...t])).toEqual([[0x41, 0x0d, 0x42, 0x0d]]);
    // (screen codes have no RETURN: each line a text)
    expect(asmTypedTexts('A\nB', 'screen', 'return').texts).toHaveLength(2);
    expect(asmTypedTexts('', 'petscii').texts).toEqual([]);
    expect(asmTypedTexts('x~', 'petscii').bad).toEqual(['~']);
  });
  it('says why a text cannot end as asked', () => {
    const t = (s: string, enc: Parameters<typeof asmTypedTexts>[1]) => asmTypedTexts(s, enc).texts;
    expect(asmTextProblem(t('MAIL@HOME', 'screen'), 'zero', 'screen')).toMatch(/@ is 0 in screen codes/);
    expect(asmTextProblem(t('MAIL@HOME', 'petscii'), 'zero', 'petscii')).toBeNull();
    expect(asmTextProblem(t('x'.repeat(256), 'petscii'), 'length', 'petscii')).toMatch(/256 characters: the byte before it counts 255/);
    expect(asmTextProblem(t('x'.repeat(255), 'petscii'), 'length', 'petscii')).toBeNull();
    expect(asmTextProblem(t('Hello', 'petscii-mixed'), 'bit7', 'petscii-mixed')).toMatch(/capital letters have bit 7 set/);
    expect(asmTextProblem(t('hello', 'petscii-mixed'), 'bit7', 'petscii-mixed')).toBeNull();
    expect(asmTextProblem(t('A\n\nB', 'screen'), 'bit7', 'screen')).toMatch(/an empty text has no last character/);
    expect([...asmTextBytes(t('A\n\nB', 'screen'), 'length')]).toEqual([1, 1, 0, 1, 2]);
  });
  it('finds the encoding a source has where a block goes', () => {
    const kick = 'start: rts\n.encoding "petscii_upper"\n.text "A"\nmsg: .encoding "screencode_upper"\n.text "B"\n';
    expect([1, 2, 3, 4, 5, 9].map(l => asmEncodingAt(kick, l, 'kickass'))).toEqual(['screencode_mixed', 'screencode_mixed', 'petscii_upper', 'petscii_upper', 'screencode_upper', 'screencode_upper']);
    const tass = 'start rts\n        .enc "screen"\n        .text "a"\n        .enc "none"\n';
    expect([2, 3, 4, 5].map(l => asmEncodingAt(tass, l, '64tass'))).toEqual(['none', 'screen', 'screen', 'none']);
  });
});

describe('what a block takes from a file, and its name', () => {
  it('takes sprites and charsets after a load address, a picture whole, a .sid whole', () => {
    expect(asmBlockBytes('sprite', 'a.spr', bytes(64, i => i))).toEqual({ bytes: bytes(64, i => i), offset: 0 });
    expect(asmBlockBytes('sprite', 'a.bin', bytes(130, i => i))).toMatchObject({ offset: 2, bytes: bytes(128, i => i + 2) });
    expect(asmBlockBytes('charset', 'font.64c', bytes(10, i => i))).toMatchObject({ offset: 2 });
    expect(asmBlockBytes('data', 'x.prg', bytes(5, i => i))).toMatchObject({ offset: 2, bytes: bytes(3, i => i + 2) });
    const pic = picture({ mc: true, bitmap: bytes(8000, i => i), screen: bytes(1000, i => i), color: bytes(1000, i => i & 15), bg: 1 });
    expect(asmBlockBytes('bitmap', 'p.kla', writePicture('koala', pic))).toMatchObject({ picture: true, mc: true, koala: true, offset: 2, bytes: pictureData(pic) });
    expect(asmBlockBytes('bitmap', 'raw.bin', bytes(100, i => i))).toMatchObject({ problem: expect.stringMatching(/a bitmap is 8000/) });
    expect(asmBlockBytes('music', 'x.sid', bytes(10, i => i))).toMatchObject({ problem: expect.stringMatching(/not a PSID/) });
  });
  it('gives a label both assemblers take', () => {
    expect(asmLabel('Player ship #2')).toBe('Player_ship_2');
    expect(asmLabel('2nd')).toBe('_2nd');
    expect(asmLabel('lda')).toBe('lda_');
    expect(asmLabel('Åka')).toBe('Aka');
    expect(asmLabel('   ')).toBe('block');
    expect(libraryLabel('Comaland side 1 - file25 - spr_2000 ($2000-$203f)')).toBe('spr_2000');
    expect(libraryLabel('My own')).toBe('My_own');
  });
});

describe('64tass\'s .align in Mimir\'s assembler', () => {
  it('leaves the gap unwritten, or fills it', () => {
    const c = checkAsm({ 'm.asm': '        * = $1001\n        .byte 1\n        .align 16\nx       .byte 2\n        .align 8, $ee\n        .byte 3\n' }, 'm.asm', '64tass');
    expect(c.problems).toEqual([]);
    expect(c.names.get('x')).toBe(0x1010);
    expect(c.asm.written[0x1005]).toBe(0);
    expect([...c.asm.mem.subarray(0x1011, 0x1019)]).toEqual([0xee, 0xee, 0xee, 0xee, 0xee, 0xee, 0xee, 3]);
  });
});

void (null as unknown as AsmBlockKind);

describe('a block\'s type changed (the Inspector\'s Type in the Assembler)', () => {
  const src = [
    'BasicUpstart2(start)',       // 1
    'start:  lda #1',             // 2
    '        rts',                // 3
    '',                           // 4
    'table:',                     // 5
    '        .byte 1, 2, 3',      // 6
    '        .byte 4, 5, 6',      // 7
    'after:',                     // 8
    '        nop',                // 9
    '',                           // 10
    '// @block sprite multicolor // the ship', // 11
    'ship:   .fill 64, 0',        // 12
    '// @end',                    // 13
    '',                           // 14
  ].join('\n');
  const marks = asmBlockMarks([{ path: 'main.asm', text: src }]).marks;
  const target = (line: number, sel: { from: number; to: number } | null = null) => asmTypeTarget(src, 'main.asm', line, sel, marks);
  it('the lines: a mark\'s, the lines selected, the data around the caret, else the caret\'s line', () => {
    expect(target(12)).toEqual({ file: 'main.asm', from: 12, to: 12, kind: 'sprite', markLine: 11, endLine: 13 });
    expect(target(11)).toMatchObject({ markLine: 11 });
    expect(target(13)).toMatchObject({ markLine: 11 });
    // (the label before the data is the block's, the one after it the next thing's)
    expect(target(6)).toEqual({ file: 'main.asm', from: 5, to: 7, kind: null, markLine: null, endLine: null });
    expect(target(5)).toMatchObject({ from: 5, to: 7 });
    expect(target(9)).toMatchObject({ from: 9, to: 9, kind: null });
    expect(target(2, { from: 2, to: 3 })).toMatchObject({ from: 2, to: 3, kind: null });
    expect(target(9, { from: 9, to: 12 })).toBeNull();
  });
  it('the edits: a mark around the lines, its word changed (what the kind keeps of it), taken away', () => {
    const wrapped = asmApplyLineEdits(src, asmTypeEdits(src, target(6)!, 'data', 'kickass'));
    expect(wrapped.split('\n').slice(4, 10)).toEqual(['// @block data', 'table:', '        .byte 1, 2, 3', '        .byte 4, 5, 6', '// @end', 'after:']);
    const m2 = asmBlockMarks([{ path: 'main.asm', text: wrapped }]).marks;
    expect(m2.map(m => [m.kind, m.line, m.end])).toEqual([['data', 5, 9], ['sprite', 13, 15]]);
    // (64tass: ;)
    expect(asmTypeEdits(src, target(6)!, 'charset', '64tass')).toEqual([{ at: 5, text: '; @block charset' }, { at: 8, text: '; @end' }]);
    // the sprite block made a charset (multicolour kept), music (it keeps none of it), code (the mark gone)
    expect(asmTypeEdits(src, target(12)!, 'charset', 'kickass')).toEqual([{ line: 11, text: '// @block charset multicolor // the ship' }]);
    expect(asmTypeEdits(src, target(12)!, 'music', 'kickass')).toEqual([{ line: 11, text: '// @block music // the ship' }]);
    const code = asmApplyLineEdits(src, asmTypeEdits(src, target(12)!, 'code', 'kickass'));
    expect(code.split('\n').slice(9)).toEqual(['', 'ship:   .fill 64, 0', '']);
    expect(asmTypeEdits(src, target(12)!, 'sprite', 'kickass')).toEqual([]);
    expect(asmTypeEdits(src, target(9)!, 'code', 'kickass')).toEqual([]);
    // the last lines of a file without a newline at its end
    const t = 'x:\n .byte 1';
    expect(asmApplyLineEdits(t, asmTypeEdits(t, asmTypeTarget(t, 'a.asm', 2, null, [])!, 'data', 'kickass'))).toBe('// @block data\nx:\n .byte 1\n// @end');
  });
  it('the types are the re-assembler\'s Mark as by its names, text in each encoding, which the mark then says', () => {
    expect(ASM_TYPE_CHOICES.map(c => c.label)).toEqual(['Code (no mark)', 'Bytes (.byte)', 'Words (.word)', 'Text (PETSCII)', 'Text (screen codes)', 'Text (PETSCII, mixed case)', 'Text (screen codes, mixed case)', 'Table (curve/values)', 'Sprite data', 'Charset', 'Bitmap', 'Screen matrix', 'Music (SID binary)', 'Fill']);
    expect(ASM_TYPE_CHOICES.map(c => c.kind)).toEqual(['code', 'data', 'words', 'text', 'text', 'text', 'text', 'table', 'sprite', 'charset', 'bitmap', 'screen', 'music', 'fill']);
    expect(asmTypeChoiceOf('text', 'screen').id).toBe('textsc');
    expect(asmTypeChoiceOf('text').id).toBe('text');
    expect(asmTypeChoiceOf(null).id).toBe('code');
    expect(asmTypeChoiceOf('lohi').label).toBe('Lo/Hi table');
    const t = 'x:\n// @block text petscii // greeting\n        .text "HI"\n// @end\n';
    const tt = asmTypeTarget(t, 'a.asm', 3, null, asmBlockMarks([{ path: 'a.asm', text: t }]).marks)!;
    expect(tt.enc).toBe('petscii');
    expect(asmTypeEdits(t, tt, 'text', 'kickass', 'screen-mixed')).toEqual([{ line: 2, text: '// @block text screen-mixed // greeting' }]);
    expect(asmTypeEdits(t, tt, 'text', 'kickass', 'petscii')).toEqual([]);
    expect(asmTypeEdits(t, tt, 'table', 'kickass')).toEqual([{ line: 2, text: '// @block table // greeting' }]);
    // (a sprite block made text in screen codes; lines with no mark get one that says it)
    expect(asmTypeEdits(src, target(12)!, 'text', 'kickass', 'screen')).toEqual([{ line: 11, text: '// @block text screen // the ship' }]);
    expect(asmTypeEdits(src, target(6)!, 'text', '64tass', 'screen')).toEqual([{ at: 5, text: '; @block text screen' }, { at: 8, text: '; @end' }]);
  });
  it('the program then has the block as the type says', () => {
    const text = asmApplyLineEdits(src, asmTypeEdits(src, target(6)!, 'charset', 'kickass'));
    const c = checkAsm({ 'main.asm': text }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    const p = asmProgram(c, 'main.asm', asmBlockMarks([{ path: 'main.asm', text }]).marks);
    const table = c.names.get('table')!;
    expect(p.overrides.find(o => o.start === table)).toMatchObject({ type: 'charset' });
  });
});

describe('a block\'s mark says how it is drawn (the Inspector\'s Multicolor in the Assembler)', () => {
  it('multicolor, hires, or neither word (as the VIC registers say); the other words and a comment stay', () => {
    expect(asmMarkMcEdit('// @block sprite', 4, true)).toEqual({ line: 4, text: '// @block sprite multicolor' });
    expect(asmMarkMcEdit('// @block sprite multicolor // the ship', 4, false)).toEqual({ line: 4, text: '// @block sprite hires // the ship' });
    expect(asmMarkMcEdit('; @block charset mc', 9, null)).toEqual({ line: 9, text: '; @block charset' });
    expect(asmMarkMcEdit('// @block bitmap hires', 2, true)).toEqual({ line: 2, text: '// @block bitmap multicolor' });
    expect(asmMarkMcEdit('// @block sprite multicolor', 4, true)).toBeNull();
    expect(asmMarkMcEdit('sprite: .fill 64, 0', 4, true)).toBeNull();
  });
  it('the program then has the block drawn so', () => {
    const text = '* = $2000\n// @block sprite\nsprite: .fill 64, $55\n// @end\n';
    const e = asmMarkMcEdit('// @block sprite', 2, true)!;
    const out = asmApplyLineEdits(text, [e]);
    expect(asmBlockMarks([{ path: 'main.asm', text: out }]).marks[0].props).toEqual({ mc: true });
    expect(asmBlockMarks([{ path: 'main.asm', text: asmApplyLineEdits(out, [asmMarkMcEdit('// @block sprite multicolor', 2, false)!]) }]).marks[0].props).toEqual({ mc: false });
  });
});

describe('a sprite or charset block given another count (the Inspector\'s Sprites and Chars in the Assembler)', () => {
  /** the block marked in `text` (its @block line), as the check of `text` counts it */
  const counted = (lang: ScriptLang, text: string) => {
    const c = checkAsm({ 'main.asm': text, 's.bin': bytes(256, i => i + 1) }, 'main.asm', lang);
    expect(c.problems).toEqual([]);
    const line = text.split('\n').findIndex(l => /@block/.test(l)) + 1;
    const t = asmTypeTarget(text, 'main.asm', line, null, asmBlockMarks([{ path: 'main.asm', text }]).marks)!;
    const spans = asmLineSpans(c).get('main.asm')!;
    return { c, n: asmBlockCount(t, spans), spans };
  };
  /** `text` with the block made `want` sprites or chars (and the labels taken away) */
  const recount = (lang: ScriptLang, text: string, want: number) => {
    const { n, spans } = counted(lang, text), r = asmBlockCountEdits(text, n!, spans, want, lang);
    if ('problem' in r) throw new Error(r.problem);
    return { text: asmApplyLineEdits(text, r.edits), gone: r.gone };
  };
  const problem = (lang: ScriptLang, text: string, want: number) => {
    const { n, spans } = counted(lang, text), r = asmBlockCountEdits(text, n!, spans, want, lang);
    return 'problem' in r ? r.problem : null;
  };
  const memOf = (lang: ScriptLang, text: string, n: number) => { const { c } = counted(lang, text); const a = c.names.get('ship')!; return [...c.asm.mem.subarray(a, a + n)]; };

  for (const lang of LANGS) {
    it(`sprites Insert block wrote: one more is an empty one after the last, the comments say the count; one less takes the last away (${lang})`, () => {
      const text = program(lang, asmBlockText({ kind: 'sprite', lang, name: 'ship', bytes: SPRITES, at: 0x2000 }).text);
      const { n } = counted(lang, text);
      expect(n).toMatchObject({ kind: 'sprite', unit: 64, count: 2, extra: 0, start: 0x2000, end: 0x2080, max: 256 });
      expect(n!.problem).toBeUndefined();
      const three = recount(lang, text, 3).text, cm = lang === '64tass' ? ';' : '//';
      expect(counted(lang, three).n).toMatchObject({ count: 3, start: 0x2000, end: 0x20c0 });
      expect(memOf(lang, three, 192)).toEqual([...SPRITES, ...new Array(64).fill(0)]);
      expect(three).toContain(`        ${cm} sprite 0 of 3: 24×21\n`);
      expect(three).toContain(`        ${cm} sprite 2 of 3: 24×21\n        .byte %00000000, %00000000, %00000000\n`);
      expect(three).toMatch(/ {8}\.byte \$00 +(\/\/|;) the 64th byte: not drawn\n(\/\/|;) @end/);
      // back to two: the text as Insert block wrote it
      expect(recount(lang, three, 2).text).toBe(text);
      // one: the second sprite's lines and its comment gone, the first's comment says no count
      const one = recount(lang, text, 1).text;
      expect(counted(lang, one).n).toMatchObject({ count: 1, end: 0x2040 });
      expect(memOf(lang, one, 64)).toEqual([...SPRITES.subarray(0, 64)]);
      expect(one).toContain(`${cm} sprite 0: 24×21\n`);
      expect(one).not.toContain('sprite 1');
      expect(recount(lang, one, 2).text).toContain(`${cm} sprite 1 of 2: 24×21\n`);
      // none, or more than a bank holds: not
      expect(problem(lang, text, 0)).toMatch(/1 to 256 sprites/);
      expect(problem(lang, text, 257)).toMatch(/1 to 256 sprites/);
      expect(recount(lang, text, 2).text).toBe(text);
    });

    it(`chars a line each: one more with its number, the last ones taken away (${lang})`, () => {
      const chars = bytes(24, i => i * 3 + 5);
      const text = program(lang, asmBlockText({ kind: 'charset', lang, name: 'ship', bytes: chars, at: 0x3000 }).text);
      expect(counted(lang, text).n).toMatchObject({ kind: 'charset', unit: 8, count: 3, start: 0x3000, end: 0x3018 });
      const four = recount(lang, text, 4).text;
      expect(four).toMatch(/\n {8}\.byte \$00, \$00, \$00, \$00, \$00, \$00, \$00, \$00 +(\/\/|;) char \$03\n(\/\/|;) @end/);
      expect(memOf(lang, four, 32)).toEqual([...chars, 0, 0, 0, 0, 0, 0, 0, 0]);
      const one = recount(lang, four, 1).text;
      expect(memOf(lang, one, 8)).toEqual([...chars.subarray(0, 8)]);
      expect(counted(lang, one).n).toMatchObject({ count: 1, end: 0x3008 });
      expect(one).not.toContain('char $01');
    });
  }

  it('a file read: its length (an offset put before it), the count in its comment; more: rows after it', () => {
    const kick = program('kickass', '* = $2000\n// @block sprite\nship:   .import binary "s.bin", 0, 192         // 3 sprites, 64 bytes each\n// @end\n');
    expect(counted('kickass', kick).n).toMatchObject({ count: 3 });
    expect(recount('kickass', kick, 2).text).toContain('ship:   .import binary "s.bin", 0, 128         // 2 sprites, 64 bytes each\n');
    const tass = program('64tass', '        * = $2000\n; @block charset\nship    .binary "s.bin", 8\n; @end\n');
    expect(counted('64tass', tass).n).toMatchObject({ kind: 'charset', count: 31, extra: 0 });
    const less = recount('64tass', tass, 2).text;
    expect(less).toContain('ship    .binary "s.bin", 8, 16\n');
    expect(memOf('64tass', less, 17)).toEqual([...bytes(16, i => i + 9), 0]);
    const whole = program('64tass', '        * = $2000\n; @block charset\nship    .binary "s.bin"\n; @end\n');
    expect(recount('64tass', whole, 1).text).toContain('ship    .binary "s.bin", 0, 8\n');
    // (more: the file's lines stay, an empty sprite after them)
    const more = recount('kickass', kick, 4).text;
    expect(more).toContain('64 bytes each\n        // sprite 3 of 4: 24×21\n        .byte %00000000');
    expect(memOf('kickass', more, 256)).toEqual([...bytes(192, i => i + 1), ...new Array(64).fill(0)]);
  });

  it('a .fill\'s count, a .byte line\'s values; a part of one is made whole first', () => {
    const fill = program('kickass', '* = $2000\n// @block sprite multicolor\nship:   .fill 256, $55\n// @end\n');
    expect(recount('kickass', fill, 3).text).toContain('ship:   .fill 192, $55\n');
    // (one more: after it, multicolour as the mark says)
    expect(recount('kickass', fill, 5).text).toContain('ship:   .fill 256, $55\n        // sprite 4 of 5: 24×21, multicolour\n');
    const rows = program('kickass', '* = $3000\n// @block charset\nship:\n  .byte 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12  // two chars, half\n  .byte 13, 14, 15, 16\n// @end\n');
    expect(counted('kickass', rows).n).toMatchObject({ count: 2, extra: 0 });
    expect(recount('kickass', rows, 1).text).toContain('ship:\n  .byte 1, 2, 3, 4, 5, 6, 7, 8  // two chars, half\n// @end\n');
    // 63 bytes, the 64th left out: one sprite with a part of a byte; one more puts the 64th byte first
    const short = program('kickass', '* = $2000\n// @block sprite\nship:   .fill 63, 1\n// @end\n');
    expect(counted('kickass', short).n).toMatchObject({ count: 1, extra: 63 });
    const two = recount('kickass', short, 2).text;
    expect(two).toMatch(/ship: {3}\.fill 63, 1\n {8}\.byte \$00 +\/\/ the 64th byte: not drawn\n {8}\/\/ sprite 1 of 2: 24×21\n/);
    expect(memOf('kickass', two, 128)).toEqual([...new Array(63).fill(1), ...new Array(65).fill(0)]);
  });

  it('labels and comments among the last ones go with them; the listing\'s comments (Continue in the Assembler) for new ones', () => {
    const text = program('64tass', ['        * = $2000', '; @block sprite', 'ship', '        ; sprite $2000 · 24×21', '        .fill 64, 1', 'spr1', '        ; sprite $2040 · pointer $81 (sprite 0) · 24×21', '        .fill 64, 2', '; @end', '        lda spr1', ''].join('\n'));
    const r = recount('64tass', text, 1);
    expect(r.gone).toEqual(['spr1']);
    expect(r.text).toContain('        .fill 64, 1\n; @end\n');
    expect(recount('64tass', text, 3).text).toContain('        .fill 64, 2\n        ; sprite $2080 · 24×21\n        .byte %00000000, %00000000, %00000000\n');
  });

  it('what is not changed here: a loop, a * = among its lines, a line of other things among those of the last ones', () => {
    const loop = program('kickass', '* = $2000\n// @block sprite\nship:\n.for (var i = 0; i < 2; i++) {\n        .fill 64, i\n}\n// @end\n');
    expect(problem('kickass', loop, 1)).toMatch(/line \d+ writes its bytes more than once/);
    const apart = program('kickass', '* = $2000\n// @block sprite\nship:   .fill 64, 1\n* = $3000\n        .fill 64, 2\n// @end\n');
    expect(counted('kickass', apart).n!.problem).toMatch(/one after another/);
    expect(problem('kickass', apart, 3)).toMatch(/one after another/);
    const other = program('kickass', '* = $2000\n// @block charset\nship:   .byte 1, 2, 3, 4, 5, 6, 7, 8\n        .encoding "petscii_upper"\n        .byte 1, 2, 3, 4, 5, 6, 7, 8\n// @end\n');
    expect(problem('kickass', other, 1)).toMatch(/is no data, comment or label/);
    // (a code block, a block of text: no count)
    const t = 'x:\n// @block text petscii\n        .text "HI"\n// @end\n';
    expect(asmBlockCount(asmTypeTarget(t, 'a.asm', 3, null, asmBlockMarks([{ path: 'a.asm', text: t }]).marks)!, new Map([[3, { start: 0, end: 2 }]]))).toBeNull();
  });
});
