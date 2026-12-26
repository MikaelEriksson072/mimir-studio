/* The SIDs a program's music is for (c64/program-sids.ts, spec 13.2m): found in the .sid files the sources take in and
 * in SidTracker's own player, given to the whole C64 of the debuggers and to VICE; and the sound of several together
 * (c64/sid-mix.ts). */
import { describe, expect, it } from 'vitest';
import { AsmC64, FRAME_CYCLES, PAL_CLOCK } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { filesSids, pickedSids, prgSids, programSids, sidsPick, viceArgsWithSids, viceSidArgs } from '../src/c64/program-sids';
import { moreSidsOf, psidFile } from '../src/c64/psid';
import { mixSids, panSids } from '../src/c64/sid-mix';
import { templateScripts } from '../src/export';
import { DEFAULT_SETTINGS } from '../src/model';
import { findC64Roms, viceArgv } from '../src/node';
import { trkExport, trkPrgFile, trkSidFile } from '../src/tracker/player-6510';
import { newInstrument, newPattern, newSong, rowOf, SECOND_SID, tidySong, type TrkSong } from '../src/tracker/song';
import { assembleTass } from '../src/verify/tass-subset-assembler';
import { assemble } from '../src/verify/kick-subset-assembler';

/** a song of SidTracker's: a note in voice 1, and one an octave higher in voice 4 (the second SID's first, at $d420, where
 *  most tunes have it) */
function song(more: Partial<TrkSong> = {}): TrkSong {
  const p = newPattern(16), q = newPattern(16); p.rows[0] = rowOf('A-3 01 ...'); q.rows[0] = rowOf('A-4 01 ...');
  return tidySong({ ...newSong(), title: 'Two', sids: 2, models: [8580, 8580], address2: 0xd420, instruments: [newInstrument()], patterns: [p, q], scenes: [{ name: '', rows: 16, cells: [{ pattern: 0, transpose: 0 }, null, null, { pattern: 1, transpose: 0 }, null, null, null] }], ...more });
}
const none = new Uint8Array(0x10000);
/** a memory with these bytes at an address, and which are the program's */
const at = (load: number, bytes: Uint8Array) => { const mem = new Uint8Array(0x10000), written = new Uint8Array(0x10000); mem.set(bytes, load); written.fill(1, load, load + bytes.length); return { mem, written }; };

describe('the SIDs a program\'s music is for', () => {
  it('are in the header of the .sid files its sources take in, however they do it, in both languages', () => {
    const two = trkSidFile(song()), far = trkSidFile(song({ address2: 0xde00 })), one = trkSidFile(song({ sids: 1 }));
    const three = psidFile({ data: Uint8Array.of(0x60, 0x60), load: 0x3000, init: 0x3000, play: 0x3001, title: 'Three', author: '', released: '', sids: [{ address: 0xd400 }, { address: 0xd420 }, { address: 0xd440 }] });
    expect([two, far, one, three, Uint8Array.of(1, 2, 3)].map(moreSidsOf)).toEqual([[0xd420], [0xde00], [], [0xd420, 0xd440], []]);
    const files = { 'music/two.sid': two, 'far.sid': far, 'one.sid': one, 'three.sid': three, 'x.bin': Uint8Array.of(1, 2, 3) };
    const kick = (src: string) => { const r = assemble({ 'a.asm': `* = $1000\n${src}\n`, ...files }, 'a.asm'); expect(r.errors).toEqual([]); return r.sids; };
    expect(kick('.var m = LoadSid("music/two.sid")\n.fill m.size, m.getData(i)')).toEqual([0xd420]);
    expect(kick('.import binary "far.sid", $7e')).toEqual([0xde00]);
    expect(kick('.var b = LoadBinary("three.sid")\n.fill 4, b.get(i)')).toEqual([0xd420, 0xd440]);
    expect(kick('.var m = LoadSid("one.sid")\n.fill m.size, m.getData(i)\n.import binary "x.bin"')).toBeUndefined();
    const tass = (src: string) => { const r = assembleTass({ 'a.asm': `* = $1000\n${src}\n`, ...files }, 'a.asm'); expect(r.errors).toEqual([]); return r.sids; };
    expect(tass('        .binary "music/two.sid", $7e')).toEqual([0xd420]);
    expect(tass('m = binary("far.sid")\n        .text m[$7e:]')).toEqual([0xde00]);
    expect(tass('        .binary "one.sid", $7e\n        .binary "x.bin"')).toBeUndefined();
    // (of all of them the two lowest, which is what a C64 is given)
    expect(programSids({ mem: none, written: none, sids: [0xde00, 0xd440, 0xd420, 0xd420] })).toEqual([0xd420, 0xd440]);
  });

  it('are in SidTracker\'s player, however its bytes came into the program', () => {
    for (const a of [0xd420, 0xd500, 0xde00]) {
      const x = trkExport(song({ address2: a }), { at: 0x4321 });
      expect(programSids(at(x.load, x.data))).toEqual([a]);
      expect(prgSids(Uint8Array.from([x.load & 255, x.load >> 8, ...x.data]))).toEqual([a]);
    }
    // the PRG that plays it, its source, and in each form the player has: with samples, and with a pitch curve
    const src = (s: TrkSong) => { const c = checkAsm({ 'a.asm': new TextDecoder().decode(trkExport(s, { kind: 'asm' }).data) }, 'a.asm', 'kickass'); expect(c.problems).toEqual([]); return programSids(c.asm); };
    const drum = { name: 'D', pcm: Int8Array.from({ length: 90 }, (_, i) => i), pcmRate: 8000, rate: 8000, from: 0, to: 90, loop: -1, gain: 100, dither: false };
    const hit = song({ samples: [drum] }); hit.scenes[0].cells[6] = { pattern: 0, transpose: 0 };
    const bent = song({ instruments: [{ ...newInstrument(), bend: { points: [{ t: 0, v: 64 }, { t: 9, v: 0 }], loop: -1 } }] });
    for (const s of [song(), hit, bent]) { expect(src(s)).toEqual([0xd420]); expect(prgSids(trkPrgFile(s))).toEqual([0xd420]); }
    // (a new song has it where VICE has an extra SID until it is told otherwise)
    expect(prgSids(trkPrgFile(song({ address2: newSong().address2 })))).toEqual([0xde00]);
    // a song for one SID, bytes that only look like the player, and those that are not the program's
    expect(prgSids(trkPrgFile(song({ sids: 1 })))).toEqual([]);
    const x = trkExport(song()), bad = x.data.slice(); bad[11] = 99; expect(programSids(at(x.load, bad))).toEqual([]);
    expect(programSids({ mem: at(x.load, x.data).mem, written: none })).toEqual([]);
    expect([prgSids(new Uint8Array(0)), prgSids(Uint8Array.of(0xff, 0xff, 0x4d))]).toEqual([[], []]);
  });

  it('are VICE\'s options, after the user\'s own, which win when they say something of extra SIDs', () => {
    expect(viceSidArgs([])).toEqual([]);
    expect(viceSidArgs([0xd420])).toEqual(['-sidextra', '1', '-sid2address', '0xd420']);
    expect(viceSidArgs([0xd420, 0xde00], ['-warp'])).toEqual(['-sidextra', '2', '-sid2address', '0xd420', '-sid3address', '0xde00']);
    for (const own of [['-sidextra', '0'], ['+sidstereo'], ['-SID2address', '0xd500']]) expect(viceSidArgs([0xd420], own)).toEqual([]);
    // (what is no SID's address, or more than VICE is given)
    expect(viceSidArgs([0xd410, 0xc000])).toEqual([]);
    expect(viceArgsWithSids(' -warp ', [0xd500])).toBe('-warp -sidextra 1 -sid2address 0xd500');
    expect(viceArgsWithSids('', [])).toBe('');
    expect(viceArgsWithSids('-sidextra 1 -sid2address 0xdf00', [0xd420])).toBe('-sidextra 1 -sid2address 0xdf00');
    expect(viceArgv({ args: ['-warp'], prgPath: 'p.prg', sids: [0xd420] })).toEqual(['-warp', '-sidextra', '1', '-sid2address', '0xd420', '-autostart', 'p.prg']);
    expect(viceArgv({ args: ['-warp'], prgPath: 'p.prg', sids: [] })).toEqual(viceArgv({ args: ['-warp'], prgPath: 'p.prg' }));
  });

  it('are in the build scripts of a re-assembled program with SidTracker\'s player in it', () => {
    const file = (s: TrkSong) => { const p = trkPrgFile(s); return { id: 'f1', name: 'song.prg', load: p[0] | (p[1] << 8), bytes: p.subarray(2) }; };
    const two = [file(song({ address2: 0xd500 }))], S = { ...DEFAULT_SETTINGS, viceArgs: '-warp' };
    expect(filesSids([{ load: 0x0400, bytes: Uint8Array.of(1, 2, 3) }, ...two])).toEqual([0xd500]);
    const scripts = templateScripts({ files: two }, S, ['song']);
    for (const text of [scripts['build.bat'], scripts['build.sh']]) expect(text).toContain('-warp -sidextra 1 -sid2address 0xd500 ');
    const one = [file(song({ sids: 1 }))];
    expect(templateScripts({ files: one }, S, ['song'])).toEqual(templateScripts({}, S, ['song']));
    expect(templateScripts({ files: one }, S, ['song'])['build.bat']).not.toContain('-sidextra');
  });

  it('can be picked instead: the C64\'s own alone, or a second at an address', () => {
    expect(['music', 'one', 0xd500, 0xd410, undefined, null, 'x', '54560'].map(sidsPick)).toEqual(['music', 'one', 0xd500, 'music', 'music', 'music', 'music', 'music']);
    expect((['music', 'one', 0xd500] as const).map(pickedSids)).toEqual([null, [], [0xd500]]);
  });
});

describe('several SIDs together', () => {
  const s = (...v: number[]) => Float32Array.from(v);
  it('sound as one, as much of each, or on two sides: the first to the left, the second to the right', () => {
    const one = s(0.5, -0.5);
    expect(mixSids([one])).toBe(one);
    expect(panSids([one])).toEqual({ left: one, right: one });
    expect([...mixSids([s(1, 0), s(0, 1)])]).toEqual([0.5, 0.5]);
    const { left, right } = panSids([s(1, 0), s(0, 1)]);
    expect([...left].map(v => +v.toFixed(2))).toEqual([0.85, 0.15]); expect([...right].map(v => +v.toFixed(2))).toEqual([0.15, 0.85]);
    // each side is never louder than the loudest SID, and a third is in the middle
    const three = panSids([s(1), s(1), s(1)]); expect(three.left[0]).toBeCloseTo(1, 5); expect(three.right[0]).toBeCloseTo(1, 5);
    const mid = panSids([s(0), s(0), s(1)]); expect(mid.left[0]).toBe(mid.right[0]);
    // (as long as the shortest)
    expect(mixSids([s(1, 1, 1), s(1, 1)]).length).toBe(2);
  });
});

const roms = findC64Roms();
describe.skipIf(!roms)('the whole C64 with the SIDs its program\'s music is for', () => {
  const RATE = 48_000;
  const main = 'BasicUpstart2(start)\n.var m = LoadSid("two.sid")\n* = m.location\n.fill m.size, m.getData(i)\n* = $0810\nstart: sei\n lda #0\n jsr m.init\nloop: lda #$90\nwait: cmp $d012\n bne wait\n jsr m.play\n jmp loop\n';
  const built = (s: TrkSong) => checkAsm({ 'main.asm': main, 'two.sid': trkSidFile(s) }, 'main.asm', 'kickass'), c = built(song());
  /** the pitch of a sound: the times a second it goes from under its middle to over it */
  const pitch = (x: Float32Array) => { let mean = 0; for (const v of x) mean += v; mean /= x.length; let n = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < mean && x[i] >= mean) n++; return n * RATE / x.length; };
  const loud = (x: Float32Array) => { let a = 0; for (const v of x) a = Math.max(a, Math.abs(v)); return a; };
  /** both sides of `seconds` of the machine, a frame at a time as a debugger takes them */
  const play = (m: AsmC64, seconds: number) => {
    const l: number[] = [], r: number[] = []; let same = true;
    for (const until = m.cycles + Math.round(seconds * PAL_CLOCK); m.cycles < until;) { m.runFor(Math.min(FRAME_CYCLES, until - m.cycles), null); const s = m.takeStereo(); if (s) { l.push(...s.left); r.push(...s.right); same &&= s.left === s.right; } }
    return { left: Float32Array.from(l), right: Float32Array.from(r), same };
  };
  const hold = (sids?: readonly number[] | null, of = c) => { const m = new AsmC64(of, { roms: roms!, sids }); m.sound({ rate: RATE, model: 8580 }); m.takeSound(); return m; };

  it('has the second by itself: voices 4 to 6 are on it, heard to the right, and the first SID\'s to the left', () => {
    expect(c.problems).toEqual([]);
    const m = hold(); expect([m.sids, m.musicSids]).toEqual([[0xd420], [0xd420]]);
    play(m, 0.4); const x = play(m, 0.12);
    // (the frequencies of the two notes, each in its own SID)
    expect(m.m.sidRegs[1]).toBeGreaterThan(0); expect(m.m.extraSids[0].regs[1]).toBeGreaterThan(m.m.sidRegs[1]);
    expect(x.same).toBe(false); expect(loud(x.left)).toBeGreaterThan(0.01);
    // the louder of each side is its own SID's: less the other side's part, one note remains
    const apart = (a: Float32Array, b: Float32Array) => a.map((v, i) => v - b[i] * 0.15 / 0.85);
    expect(pitch(apart(x.left, x.right))).toBeGreaterThan(190); expect(pitch(apart(x.left, x.right))).toBeLessThan(260);
    expect(pitch(apart(x.right, x.left))).toBeGreaterThan(400); expect(pitch(apart(x.right, x.left))).toBeLessThan(480);
  });

  it('has only its own, or one somewhere else, when that is asked for: then the second\'s voices are written over the first\'s', () => {
    const one = hold([]); expect([one.sids, one.musicSids]).toEqual([[], [0xd420]]);
    play(one, 0.4); const two = hold(); play(two, 0.4);
    expect(one.m.extraSids).toEqual([]);
    expect(one.m.sidRegs[1]).toBe(two.m.extraSids[0].regs[1]);
    expect(play(one, 0.1).same).toBe(true);
    const far = hold([0xd500]); play(far, 0.4);
    expect(far.sids).toEqual([0xd500]); expect(far.m.sidRegs[1]).toBe(one.m.sidRegs[1]); expect([...far.m.extraSids[0].regs].every(v => v === 0)).toBe(true);
    // (an address that is no SID's is left out, and no more than two are taken)
    expect(hold([0xd410, 0xd420, 0xd440, 0xd460]).sids).toEqual([0xd420, 0xd440]);
  });

  it('plays a new song\'s first three voices as they are when it has no second SID: at $de00 there is nothing to write over', () => {
    const s = built(song({ address2: SECOND_SID })), both = hold(null, s), one = hold([], s);
    expect([both.sids, one.sids, one.musicSids]).toEqual([[0xde00], [], [0xde00]]);
    play(both, 0.4); play(one, 0.4);
    expect(both.m.extraSids[0].regs[1]).toBeGreaterThan(both.m.sidRegs[1]); expect(both.m.sidRegs[1]).toBeGreaterThan(0);
    expect([...one.m.sidRegs]).toEqual([...both.m.sidRegs]);
    // (what is heard is the note of voice 1)
    const x = play(one, 0.12); expect(x.same).toBe(true); expect(pitch(x.left)).toBeGreaterThan(190); expect(pitch(x.left)).toBeLessThan(260);
  });

  it('runs the same with the second\'s sound and without, and goes back in time with both as they were', () => {
    const a = new AsmC64(c, { roms: roms! }), b = hold();
    b.keepPast(true);
    a.runFor(FRAME_CYCLES * 30, null); play(b, 30 * FRAME_CYCLES / PAL_CLOCK);
    expect([b.cycles, b.cpu.pc, b.m.icount]).toEqual([a.cycles, a.cpu.pc, a.m.icount]);
    expect(b.m.extraSids[0].regs).toEqual(a.m.extraSids[0].regs);
    // back to where frame 12 was, and on again: the same registers, and both are heard
    const at = 12 * FRAME_CYCLES, regs = () => [[...b.m.sidRegs], [...b.m.extraSids[0].regs]];
    const now = regs(); expect(b.goTo(at)).not.toBeNull();
    const then = new AsmC64(c, { roms: roms! }); then.runFor(b.cycles, null);
    expect(regs()).toEqual([[...then.m.sidRegs], [...then.m.extraSids[0].regs]]);
    b.takeStereo(); const again = play(b, (a.cycles - b.cycles) / PAL_CLOCK);
    expect(regs()).toEqual(now);
    expect(Math.min(loud(again.left), loud(again.right))).toBeGreaterThan(0.05);
  });
});
