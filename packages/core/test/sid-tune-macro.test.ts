/* The template "SID tune macro" (asm-templates.ts, spec 10.7): SidTune plays a .sid from a program's own code, a frame
 * at a time. What it writes is held against SidTracker's engine and against the tune's own player, in a C64 with the
 * SIDs the tune is for and in one that has only its own. */
import { C64, POWER_ON, standInRoms } from '@mimir/sindri';
import { describe, expect, it } from 'vitest';
import { asmTemplateText } from '../src/asm-templates';
import { checkAsm } from '../src/asm-project';
import { TrkEngine } from '../src/tracker/engine';
import { trkExport, trkSidFile } from '../src/tracker/player-6510';
import { newInstrument, newPattern, newSong, rowOf, sampleNibbles, SECOND_SID, tidySong, type TrkSample, type TrkSong } from '../src/tracker/song';
import { assemble } from '../src/verify/kick-subset-assembler';

type Lang = 'kickass' | '64tass';
const LANGS: readonly Lang[] = ['kickass', '64tass'];

/** a program that starts a tune and calls its play again and again; $02f0 counts the calls, $02f1 is stored in tune.two
 *  after the start when it is not 0 */
const program = (lang: Lang, start = 'jsr tune.start') => ['* = $0900', '        sei', `        ${start}`, '        lda $02f1', '        beq loop', '        sta tune.two', `loop${lang === 'kickass' ? ':' : ''}`,
  '        jsr tune.play', '        inc $02f0', '        jmp loop', lang === 'kickass' ? '#import "sid_tune.asm"' : '        .include "sid_tune.asm"', ''].join('\n');

/** the program assembled with the tune's file */
function built(lang: Lang, sid: Uint8Array, start?: string) {
  const text = asmTemplateText('sidtune', lang, {}, { file: 'music/song.sid', bytes: sid });
  const c = checkAsm({ 'main.asm': program(lang, start), 'sid_tune.asm': text, 'music/song.sid': sid }, 'main.asm', lang);
  expect(c.problems.map(p => `${p.file}:${p.line} ${p.msg}`)).toEqual([]);
  return c;
}

/** where one of the macro's labels is */
const sym = (c: ReturnType<typeof checkAsm>, name: string): number => Number(c.asm.symbols.get(`tune.${name}`));

/** a C64 with these SIDs besides its own, the program started in it */
function machine(c: ReturnType<typeof checkAsm>, sids: readonly number[], also: Record<number, number> = {}): C64 {
  const m = new C64(standInRoms());
  m.ram.set(POWER_ON); m.ram.fill(0, 0x0002, 0x0400);
  m.ram[0x0314] = 0x31; m.ram[0x0315] = 0xea; m.ram[0x0318] = 0x47; m.ram[0x0319] = 0xfe;
  if (sids.length) m.setExtraSids(sids);
  for (let a = 0; a < 0x10000; a++) if (c.asm.written[a]) m.ram[a] = c.asm.mem[a];
  m.ram.fill(0, 0xc100, 0xc102);
  for (const [a, v] of Object.entries(also)) m.ram[+a] = v;
  m.cpu.pc = 0x0900; m.cpu.s = 0xf6; m.cpu.i = 1;
  return m;
}
function step(m: C64): void {
  const cpu = m.cpu, was = cpu.i;
  m.dmaWait();
  const n = cpu.step(); m.icount++;
  if (cpu.jammed) throw new Error(`the CPU stopped at $${cpu.pc.toString(16)}`);
  m.advance(n);
  if (m.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : was)) m.advance(m.takeIrq());
  if (m.nmiDue()) m.advance(m.takeNmi());
}
/** the machine run until play has been called once more */
function frame(m: C64): void {
  const was = m.ram[0x02f0];
  for (let k = 0; m.ram[0x02f0] === was; k++) { if (k > 200_000) throw new Error(`no frame ends: it is at $${m.cpu.pc.toString(16)}`); step(m); }
}
const regsOf = (r: ArrayLike<number>) => Array.from({ length: 25 }, (_, i) => r[i].toString(16).padStart(2, '0')).join(' ');

/** a song with notes, slides, a filter and a tempo of its own in each of its voices, its second SID at $d420 */
function song(more: Partial<TrkSong> = {}, sids: 1 | 2 = 2): TrkSong {
  const lead = { ...newInstrument('Lead'), pulse: { points: [{ t: 0, v: 0x200 }, { t: 40, v: 0xc00 }], loop: 0 }, vibrato: { speed: 4, depth: 3, delay: 4 } };
  const bass = { ...newInstrument('Bass'), ad: 0x09, sr: 0xa6, filter: { use: 'own' as const, mode: 1, resonance: 9, cutoff: { points: [{ t: 0, v: 0x600 }, { t: 30, v: 0x80 }], loop: -1 } } };
  const patterns = Array.from({ length: 6 }, (_, v) => {
    const p = newPattern(16);
    p.rows[v % 4] = rowOf(`C-${2 + v % 4} 0${1 + v % 2} ...`); p.rows[5] = rowOf('G-4 01 A21'); p.rows[8 + v % 3] = rowOf('--- .. 108'); p.rows[13] = rowOf(v % 2 ? '=== .. ...' : 'E-3 02 ...');
    return p;
  });
  const cells = [...Array.from({ length: sids * 3 }, (_, v) => ({ pattern: v, transpose: 0 })), null];
  return tidySong({ ...newSong(), title: 'Both', author: 'Mimir', sids, address2: 0xd420, instruments: [lead, bass], patterns, scenes: [{ name: '', rows: 16, cells }, { name: '', rows: 16, cells: [...cells].reverse().slice(1).concat(null) }], ...more });
}
/** the frames in which a machine's SIDs do not have what the engine leaves in them (`chips`: how many it has) */
function unlike(m: C64, s: TrkSong, frames: number, chips: number): string {
  const e = new TrkEngine(s); e.play();
  for (let f = 1; f <= frames; f++) {
    e.tick(); frame(m);
    const got = [m.sidRegs, ...m.extraSids.map(x => x.regs)].slice(0, chips).map(regsOf);
    for (let k = 0; k < chips; k++) if (got[k] !== regsOf(e.regs[k])) return `frame ${f}, SID ${k + 1}: ${got[k]}, the engine has ${regsOf(e.regs[k])}`;
  }
  return '';
}

describe('the SID tune macro', () => {
  it('plays a song for two SIDs on both of them, wherever the second is, and says so in two', () => {
    for (const lang of LANGS) for (const at of [0xd420, 0xd500, 0xde00]) {
      const s = song({ address2: at }), c = built(lang, trkSidFile(s)), m = machine(c, [at]);
      expect(unlike(m, s, 260, 2), `${lang}, $${at.toString(16)}`).toBe('');
      expect(m.ram[sym(c, 'two')]).toBe(1);
    }
  });

  it('plays the first SID\'s voices alone in a C64 that has only one: its registers are the first SID\'s in every frame', () => {
    for (const lang of LANGS) for (const at of [0xd420, 0xd500, 0xde00]) {
      const s = song({ address2: at }), c = built(lang, trkSidFile(s)), m = machine(c, []);
      expect(unlike(m, s, 260, 1), `${lang}, $${at.toString(16)}`).toBe('');
      expect(m.ram[sym(c, 'two')]).toBe(0);
      // $01 and the interrupts are the program's again
      expect(m.ram[0x01] & 7).toBe(7); expect(m.cpu.i).toBe(1);
    }
    // (without the macro voices 4 to 6 land in the same registers; at $de00, where a new song has them, nowhere)
    for (const at of [0xd420, SECOND_SID]) {
      const s = song({ address2: at }), x = trkExport(s), plain = checkAsm({ 'main.asm': '* = $0900\n sei\n jsr $1000\nloop: jsr $1003\n inc $02f0\n jmp loop\n* = $1000\n.import binary "b.bin"\n', 'b.bin': x.data }, 'main.asm', 'kickass');
      expect(plain.problems).toEqual([]);
      expect(unlike(machine(plain, []), s, 60, 1) === '', `$${at.toString(16)}`).toBe(at === SECOND_SID);
    }
  });

  it('a second SID at another address than the tune\'s does not count; a 1 in two has both halves played all the same', () => {
    const s = song(), c = built('kickass', trkSidFile(s)), two = sym(c, 'two');
    const other = machine(c, [0xd500]);
    expect(unlike(other, s, 60, 1)).toBe('');
    expect(other.ram[two]).toBe(0); expect(regsOf(other.extraSids[0].regs)).toBe(regsOf(new Uint8Array(25)));
    // (as for a C64 with two SIDs the search does not know: here there is none, and it is heard as without the macro)
    const forced = machine(c, [], { 0x02f1: 1 });
    expect(unlike(forced, s, 60, 1)).not.toBe('');
    expect(forced.ram[two]).toBe(1);
  });

  it('plays a song for one SID as it is, from the song in A too, and costs it nothing', () => {
    for (const lang of LANGS) {
      const s = song({}, 1), c = built(lang, trkSidFile(s)), m = machine(c, []);
      expect(unlike(m, s, 200, 1), lang).toBe('');
      expect(m.ram[sym(c, 'two')]).toBe(0);
      // the macro's own bytes: lda #0, jmp init, jmp play and two, right after the music
      expect(sym(c, 'two') + 1 - sym(c, 'start')).toBe(2 + 3 + 3 + 1);
      expect(sym(c, 'start')).toBe(0x1000 + trkExport(s).size);
    }
  });

  it('plays a song with samples: the values of each, by its interrupts, and the SIDs\' registers as the engine has them', () => {
    const pcm = Int8Array.from({ length: 300 }, (_, i) => Math.round(110 * Math.sin(i * i / 60)));
    const drum: TrkSample = { name: 'Drum', pcm, pcmRate: 8000, rate: 6000, from: 0, to: 300, loop: -1, gain: 100, dither: false };
    const hits = newPattern(16); hits.rows[0] = rowOf('C-4 01 ...'); hits.rows[8] = rowOf('C-4 01 ...');
    // (its second SID at $d420, and at $de00, where a new song has it)
    for (const second of [0xd420, SECOND_SID]) {
      const base = song({ address2: second }), s = tidySong({ ...base, samples: [drum], patterns: [...base.patterns, hits], scenes: base.scenes.map(x => ({ ...x, cells: [...x.cells.slice(0, 6), { pattern: 6, transpose: 0 }] })) });
      const file = trkSidFile(s);
      expect(String.fromCharCode(...file.subarray(0, 4))).toBe('RSID');
      const own = trkExport(s, { kind: 'asm' }), names = assemble({ 'a.asm': own.source }, 'a.asm').symbols, from = Number(names.get('nmiA')), to = Number(names.get('nmiEnd'));
      for (const lang of LANGS) {
        // (called once a frame of the screen, as the samples' pace is the clock's)
        const text = asmTemplateText('sidtune', lang, {}, { file: 'music/song.sid', bytes: file }), colon = lang === 'kickass' ? ':' : '';
        const main = ['* = $0900', '        sei', '        jsr tune.start', `loop${colon}`, '        lda #$90', `wait${colon}`, '        cmp $d012', '        bne wait', '        jsr tune.play', '        inc $02f0', '        jmp loop', lang === 'kickass' ? '#import "sid_tune.asm"' : '        .include "sid_tune.asm"', ''].join('\n');
        const c = checkAsm({ 'main.asm': main, 'sid_tune.asm': text, 'music/song.sid': file }, 'main.asm', lang);
        expect(c.problems.map(p => p.msg)).toEqual([]);
        const m = machine(c, [second]), values: number[] = [], e = new TrkEngine(s);
        m.onSidWrite = (reg, v, _at, chip) => { if (reg === 0x18 && !chip && m.cpu.pc >= from && m.cpu.pc <= to) values.push(v & 15); };
        e.play();
        for (let f = 1; f <= 60; f++) {
          e.tick(); frame(m);
          // (the volume's register is the samples')
          expect(regsOf(m.sidRegs).slice(0, -3), `${lang} frame ${f}`).toBe(regsOf(e.regs[0]).slice(0, -3));
          expect(regsOf(m.extraSids[0].regs), `${lang} frame ${f}, SID 2`).toBe(regsOf(e.regs[1]));
        }
        const want = [...sampleNibbles(drum).data];
        expect(values.length, lang).toBeGreaterThanOrEqual(want.length);
        expect(values.slice(0, want.length), lang).toEqual(want);
        expect(m.ram[sym(c, 'two')]).toBe(1);
      }
    }
  });

  it('is called with BASIC\'s ROM in wherever the song ends: its code goes before the music where it would lie under the ROM', () => {
    const s = song(), { size, codeSize } = trkExport(s), at = sym;
    for (const lang of LANGS) {
      // a song that goes on over $9fff (its player, under it, puts BASIC out itself): on two SIDs, as it is not taken
      // apart for one
      const load = 0xa000 - codeSize - 0x60, over = built(lang, trkSidFile(s, { at: load })), m = machine(over, [0xd420]);
      expect(load + size).toBeGreaterThan(0xa000);
      expect([at(over, 'start') < load, at(over, 'two') < load], lang).toEqual([true, true]);
      expect(unlike(m, s, 200, 2), lang).toBe('');
      expect(m.ram[0x01] & 7).toBe(7);
      // one that ends just under it, the code after it not: on two and on one
      const near = built(lang, trkSidFile(s, { at: 0xa000 - size - 40 }));
      expect([at(near, 'start') < 0xa000 - size - 40, at(near, 'two') < 0xa000 - size - 40], lang).toEqual([true, true]);
      expect(unlike(machine(near, [0xd420]), s, 60, 2), lang).toBe('');
      expect(unlike(machine(near, []), s, 60, 1), lang).toBe('');
      // and one with just enough room
      const fits = built(lang, trkSidFile(s, { at: 0xa000 - size - 0xb0 }));
      expect(at(fits, 'start'), lang).toBe(0xa000 - 0xb0);
      expect(at(fits, 'two'), lang).toBeLessThan(0xa000);
      expect(unlike(machine(fits, []), s, 60, 1), lang).toBe('');
    }
  });

  it('plays somebody else\'s tune by the header: its first song, its init and play, and the second SID\'s voices only where there is one', () => {
    // init: A is kept at $c100; play: $d400 gets a count and $d420 its opposite, the register after each the song
    const code = [0x8d, 0x00, 0xc1, 0x60, 0xee, 0x01, 0xc1, 0xad, 0x01, 0xc1, 0x8d, 0x00, 0xd4, 0x49, 0xff, 0x8d, 0x20, 0xd4, 0xad, 0x00, 0xc1, 0x8d, 0x01, 0xd4, 0x8d, 0x21, 0xd4, 0x60];
    const file = (second: number) => {
      const h = new Uint8Array(0x7c), w = (at: number, v: number) => { h[at] = v >> 8; h[at + 1] = v & 255; };
      h.set([0x50, 0x53, 0x49, 0x44]); w(4, second ? 3 : 2); w(6, 0x7c); w(10, 0x2000); w(12, 0x2004); w(14, 4); w(16, 3); h[0x7a] = second;
      return Uint8Array.from([...h, 0x00, 0x20, ...code]);
    };
    for (const lang of LANGS) {
      const two = machine(built(lang, file(0x42)), [0xd420]); for (let k = 0; k < 5; k++) frame(two);
      expect([two.ram[0xc100], two.sidRegs[0], two.sidRegs[1], two.extraSids[0].regs[0], two.extraSids[0].regs[1]]).toEqual([2, 5, 2, 0xfa, 2]);
      const one = machine(built(lang, file(0x42)), []); for (let k = 0; k < 5; k++) frame(one);
      expect([one.ram[0xc100], one.sidRegs[0], one.sidRegs[1]]).toEqual([2, 5, 2]);
      // a header that says one SID: played as it is, the last write wins
      const plain = machine(built(lang, file(0)), []); for (let k = 0; k < 5; k++) frame(plain);
      expect([plain.ram[0xc100], plain.sidRegs[0]]).toEqual([2, 0xfa]);
      // another of its songs
      const c = built(lang, file(0x42), 'lda #1\n        jsr tune.init'), m = machine(c, []); frame(m);
      expect([m.ram[0xc100], m.sidRegs[1]]).toEqual([1, 1]);
    }
  });
});
