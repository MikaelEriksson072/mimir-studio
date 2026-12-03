/* The C64 screen of a running C64 drawn cycle by cycle (vicFrame, spec 10.7): the VIC's sequencer with the writes to its
 * registers played back in the cycles they were made in. Against VICE: three programs whose picture depends on it
 * (fixtures/vic-frames: FLD with raster bars and an opened border, the line buffer kept with no bad line, FLI), run in
 * Mimir's whole C64 and compared pixel for pixel with VICE's screenshots; and what each part does, without ROMs. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AsmC64, C64Pace, c64Speed, c64SpeedText, C64_SPEEDS, C64_TURBO, FRAME_CYCLES, PAL_CLOCK } from '../src/asm-c64';
import { findC64Roms } from '../src/node';
import { beamPixel, vicFrame, VIC_BANK, VIC_SCREEN, type VicWrite } from '../src/c64/vicscreen';
import { baCycles, badCycles, baRuns } from '../src/c64/vic-lines';
import type { AsmC64Options } from '../src/asm-c64';
import { readPng } from './helpers/png';

const roms = findC64Roms();
const fixture = (p: string) => new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/vic-frames', p)));
/** VICE 3.10's palette in its screenshots, C64 colour by colour */
const VICE_RGB = ['0,0,0', '255,255,255', '175,60,88', '126,243,214', '170,64,245', '98,213,50', '44,61,236', '255,255,70', '183,99,30', '119,83,0', '238,123,149', '98,98,98', '148,148,148', '183,255,134', '115,133,255', '205,205,205'];

describe.skipIf(!roms)('a running C64\'s screen against VICE', () => {
  /** the PRG run from RUN (BasicUpstart2's SYS 2062: $080e) for a while; its picture's pixels that are not VICE's */
  const differing = (name: string) => {
    const prg = fixture(`${name}.prg`);
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [] } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    m.runFor(100 * FRAME_CYCLES, null);
    const pic = m.picture(), vice = readPng(fixture(`${name}.png`));
    expect([vice.width, vice.height]).toEqual([VIC_SCREEN.width, VIC_SCREEN.height]);
    let diff = 0;
    for (let y = 0; y < pic.height; y++) for (let x = 0; x < pic.width; x++) if (VICE_RGB[pic.pixels[y * pic.width + x]] !== vice.pixel(x, y).join(',')) diff++;
    return diff;
  };

  it('FLD with raster bars (each colour from the cycle it is written in, light grey where it is), the bottom border opened into the next frame, a sprite and the idle byte in it', () => {
    expect(differing('fld')).toBe(0);
  });

  it('the line buffer kept: one bad line, the rest kept away until after the fetches; charsets switched in the middle of the line', () => {
    expect(differing('buffer')).toBe(0);
  });

  it('FLI: a bad line on every line from its $d011 in cycle 13, the screen fetched again each line, the first three columns $ff', () => {
    expect(differing('fli')).toBe(0);
  });

  it('says where the raster beam is: the line $D012 and bit 7 of $D011 read, on either side of line 255', () => {
    const prg = fixture('fld.prg');
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [] } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    const seen = new Set<number>();
    for (let k = 0; k < 40; k++) {
      m.runFor(FRAME_CYCLES / 7, null);
      const b = m.beam(), vic = m.m.vic;
      expect(b).toMatchObject({ line: vic.line, cycle: vic.lineCycle });
      expect(vic.read(0x12)).toBe(b.line & 0xff);
      expect(vic.read(0x11) >> 7).toBe(b.line >> 8);
      seen.add(b.line >> 8);
    }
    // (the beam was found both above line 256 and below it)
    expect([...seen].sort()).toEqual([0, 1]);
  });

  it('runs on to a raster line: the first instruction on it, and from that line its next time round, a frame on', () => {
    const prg = fixture('fld.prg');
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [] } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    m.runFor(3 * FRAME_CYCLES, null);
    for (const line of [100, 300, 0, 299]) {
      expect(m.runUntil(m.untilLine(line), 100_000)).toBe('stopped');
      expect(m.beam().line).toBe(line);
    }
    // (on the line already: its next time round)
    const t = m.m.cycles;
    expect(m.runUntil(m.untilLine(299), 100_000)).toBe('stopped');
    expect(m.beam().line).toBe(299);
    expect(Math.abs(m.m.cycles - t - FRAME_CYCLES)).toBeLessThan(63);
  });

  it('says where the raster interrupt\'s line is: the line written to $D012 with bit 7 of $D011, and whether $D01A enables it', () => {
    // 10 SYS2062: sei, $D011 $9b (bit 7 set), $D012 $20: line $120 = 288; $D01A 1; jmp *
    const prg = new Uint8Array([0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x32, 0x00, 0x00, 0x00, 0x00,
      0x78, 0xa9, 0x9b, 0x8d, 0x11, 0xd0, 0xa9, 0x20, 0x8d, 0x12, 0xd0, 0xa9, 0x01, 0x8d, 0x1a, 0xd0, 0x4c, 0x1e, 0x08]);
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [] } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    // (at READY the KERNAL's: line $137 (311) from its VIC table, the raster interrupt off)
    expect(m.beam()).toMatchObject({ compare: 0x137, irq: false });
    m.runFor(FRAME_CYCLES, null);
    expect(m.cpu.pc).toBe(0x081e);
    expect(m.beam()).toMatchObject({ compare: 0x120, irq: true });
  });

  it('says what the VIC takes of each raster line: bad lines, sprite fetches, the cycles the CPU waited', () => {
    const run = (prg: Uint8Array, frames: number) => {
      const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [] } };
      const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
      m.runFor(frames * FRAME_CYCLES, null);
      return m;
    };
    const taking = (ls: ReturnType<AsmC64['vicLines']>) => ls.flatMap((u, L) => (u && (u.lo || u.hi) ? [L] : []));
    // 10 SYS2062: jmp * under the KERNAL's screen: 25 bad lines (YSCROLL 3), BA low in cycles 11-53, the loop's reads
    // held all 43
    const loop = run(new Uint8Array([0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x32, 0x00, 0x00, 0x00, 0x00, 0x4c, 0x0e, 0x08]), 3);
    const ready = loop.vicLines();
    expect(ready).toHaveLength(312);
    expect(ready.every(u => u && !u.before)).toBe(true);
    expect(taking(ready)).toEqual(Array.from({ length: 25 }, (_, k) => 51 + 8 * k));
    for (const L of taking(ready)) {
      expect(ready[L]).toMatchObject({ bad: true, sprites: 0, waited: 43 });
      expect(baRuns(ready[L]!)).toEqual([[11, 53]]);
      expect([baCycles(ready[L]!), badCycles(ready[L]!)]).toEqual([43, 43]);
    }
    expect(ready[52]).toMatchObject({ lo: 0, hi: 0, bad: false, waited: 0 });
    // FLI: a bad line on every line from 52 to 147 (YSCROLL 3's after it), its $d011 written in cycle 13 (BA low from
    // the CPU's next cycle on)
    const fli = run(fixture('fli.prg'), 60).vicLines();
    for (let L = 53; L < 148; L++) { expect(fli[L]!.bad).toBe(true); expect(baRuns(fli[L]!)).toEqual([[15, 53]]); expect(fli[L]!.waited).toBe(39); }
    // FLD: no bad line in lines 50-149; the sprite in the opened bottom border fetched on its 21 lines (sprite 0: BA
    // low in cycles 54-58)
    const fld = run(fixture('fld.prg'), 60).vicLines();
    expect(taking(fld).filter(L => L >= 50 && L < 150)).toEqual([]);
    const sprite = fld.flatMap((u, L) => (u?.sprites ? [L] : []));
    expect(sprite).toEqual(Array.from({ length: 21 }, (_, k) => 252 + k));
    for (const L of sprite) { expect(fld[L]).toMatchObject({ bad: false, sprites: 1 }); expect(baRuns(fld[L]!)).toEqual([[54, 58]]); }
    // stopped: this frame's lines above the beam, the frame before's from its line on
    loop.runUntil(loop.untilLine(120), 100_000);
    const now = loop.vicLines(true);
    expect(now.slice(0, 120).every(u => u && !u.before)).toBe(true);
    expect(now.slice(120).every(u => u && u.before)).toBe(true);
    expect(taking(now)).toEqual(taking(ready));
  });

  it('says where each write to the VIC was made in the frame, and by which instruction', () => {
    const run = (name: string) => {
      const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg: fixture(`${name}.prg`), written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [] } };
      const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
      m.runFor(60 * FRAME_CYCLES, null);
      return m;
    };
    // FLD: $d011 early in each line, then $d021 and $d020 in a cycle that moves on from line to line
    const fld = run('fld'), ws = fld.vicWrites();
    expect(ws.every(w => w.line >= 0 && w.line < 312 && w.cycle >= 0 && w.cycle < 63 && !w.before)).toBe(true);
    const on60 = ws.filter(w => w.line === 60);
    expect(on60.map(w => [w.reg, w.ins])).toEqual([[0x11, 'sta $d011'], [0x21, 'sta $d021'], [0x20, 'sta $d020']]);
    expect(on60[0].cycle).toBeLessThan(on60[1].cycle);
    expect(on60[1].cycle).toBeLessThan(on60[2].cycle);
    expect(ws.find(w => w.line === 61 && w.reg === 0x20)!.cycle).toBeGreaterThan(on60[2].cycle);
    // (the instruction's address: the program's own code)
    expect(on60.every(w => w.at >= 0x0801 && w.at < 0x2000)).toBe(true);
    // the raster IRQ's registers marked too, not played back into the picture (which stays VICE's); a read-modify-
    // write's two writes one mark: the value read written back, then the new one
    const buffer = run('buffer').vicWrites();
    expect(buffer.some(w => w.reg === 0x12 && w.ins === 'sta $d012')).toBe(true);
    const ack = buffer.find(w => w.reg === 0x19)!;
    expect(ack.ins).toBe('asl $d019');
    expect(ack.first).toBeDefined();
    expect(ack.value).toBe((ack.first! << 1) & 0xff);
    expect(buffer.filter(w => w.reg === 0x19 && w.line === ack.line)).toHaveLength(1);
    // stopped: this frame's writes above the beam, the frame before's from it on
    fld.runUntil(fld.untilLine(100), 100_000);
    const b = fld.beam(), now = fld.vicWrites(true), t = (w: { line: number; cycle: number }) => w.line * 63 + w.cycle;
    expect(now.filter(w => !w.before).every(w => t(w) < t(b))).toBe(true);
    expect(now.filter(w => w.before).every(w => t(w) >= t(b))).toBe(true);
    expect(now.filter(w => w.line === 60).map(w => w.reg)).toEqual([0x11, 0x21, 0x20]);
    expect(now.filter(w => w.line === 200 && w.before).map(w => w.reg)).toEqual(ws.filter(w => w.line === 200).map(w => w.reg));
  });

  it('shows the picture as the beam draws it: this frame down to the beam, the frame before after it', () => {
    const prg = fixture('fld.prg');
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [] } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    m.runFor(50 * FRAME_CYCLES, null);
    m.runUntil(m.untilLine(150), 100_000);
    m.runFor(20, null);
    const b = beamPixel(m.beam()), w = VIC_SCREEN.width;
    expect(b.y).toBe(150 - VIC_SCREEN.firstLine);
    const cut = b.y * w + Math.max(0, Math.min(w, b.x));
    const now = m.picture(true), last = m.picture(), so = m.pictureSoFar();
    expect([so.width, so.height]).toEqual([VIC_SCREEN.width, VIC_SCREEN.height]);
    expect(Array.from(so.pixels.subarray(0, cut))).toEqual(Array.from(now.pixels.subarray(0, cut)));
    expect(Array.from(so.pixels.subarray(cut))).toEqual(Array.from(last.pixels.subarray(cut)));
    // (neither picture is changed by it)
    expect(Array.from(m.picture().pixels)).toEqual(Array.from(last.pixels));
  });
});

describe('C64Pace', () => {
  /** a machine that only counts: runFor runs instructions of 3 cycles (so it runs up to 2 cycles past what was asked) */
  const counter = (cost = 0) => {
    const m = { cycles: 0, calls: 0, clock: 0, runFor(n: number, stop: unknown) { void stop; m.calls++; const until = m.cycles + n; while (m.cycles < until) m.cycles += 3; m.clock += cost; return 'more' as const; } };
    return m;
  };

  it('has the speeds: slower than the C64, its own, faster, and Turbo', () => {
    expect(C64_SPEEDS).toContain(1);
    expect(C64_SPEEDS.some(s => s > 0 && s < 1)).toBe(true);
    expect(C64_SPEEDS[C64_SPEEDS.length - 1]).toBe(C64_TURBO);
    expect(C64_SPEEDS.map(c64SpeedText)).toEqual(['1%', '5%', '10%', '25%', '50%', '100%', '200%', 'Turbo']);
    expect([c64Speed(0.25), c64Speed(C64_TURBO), c64Speed(0.3), c64Speed(undefined), c64Speed('1')]).toEqual([0.25, C64_TURBO, 1, 1, 1]);
  });

  it('runs in the time of the C64 at 100%: a second of animation frames is a second of its clock', () => {
    const m = counter(), p = new C64Pace(0);
    for (let k = 1; k <= 60; k++) p.frame(m, k * 1000 / 60, 1, null);
    expect(Math.abs(m.cycles - PAL_CLOCK)).toBeLessThan(4);
    expect(p.rate).toBeCloseTo(1, 2);
  });

  it('runs a share of it slower and faster: 1% is 1% (what is left of the cycles of a frame is carried over), 200% twice', () => {
    for (const speed of [0.01, 0.05, 0.5, 2]) {
      const m = counter(), p = new C64Pace(0);
      // (144 animation frames a second: 68 cycles a frame at 1%, never a whole number)
      for (let k = 1; k <= 288; k++) p.frame(m, k * 1000 / 144, speed, null);
      expect(Math.abs(m.cycles - 2 * speed * PAL_CLOCK)).toBeLessThan(4);
      expect(p.rate).toBeCloseTo(speed, 3);
    }
  });

  it('does not make up for a window that was busy: at most three frames of the C64 for one animation frame', () => {
    const m = counter(), p = new C64Pace(0);
    p.frame(m, 5000, 1, null);
    expect(m.cycles).toBeLessThanOrEqual(Math.ceil(0.06 * PAL_CLOCK) + 3);
    expect(m.cycles).toBeGreaterThan(2.9 * FRAME_CYCLES);
  });

  it('Turbo runs whole frames of the C64 for the time of an animation frame, and says how fast that was', () => {
    // (a frame of the C64 takes 2 ms of the computer's time: 6 of them fit, 60 times a second is 360 frames for 50)
    const m = counter(2), p = new C64Pace(0);
    for (let k = 1; k <= 60; k++) { m.clock = k * 1000 / 60; p.frame(m, m.clock, C64_TURBO, null, () => m.clock); }
    expect(m.calls).toBe(60 * 6);
    expect(p.rate!).toBeGreaterThan(7);
    // back at the C64's own speed, nothing of it is owed
    const c = m.cycles;
    p.frame(m, 1000 + 1000 / 60, 1, null);
    expect(m.cycles - c).toBeLessThan(FRAME_CYCLES);
  });

  it('stops where the run stops', () => {
    const p = new C64Pace(0);
    const stopping = { cycles: 0, runFor: () => 'stopped' as const };
    expect(p.frame(stopping, 20, 1, null)).toBe('stopped');
    expect(p.frame(stopping, 40, C64_TURBO, null)).toBe('stopped');
    const ended = { cycles: 0, runFor: () => 'ended' as const };
    expect(p.frame(ended, 60, 0.5, null)).toBe('ended');
  });
});

describe('beamPixel', () => {
  it('puts a line and a cycle where vicFrame draws them: the first text column\'s first pixel is cycle 16 of line 51', () => {
    expect(beamPixel({ line: 51, cycle: 16 })).toEqual({ x: 32, y: 35 });
    // (the colour written in cycle 30 shows from screen x 144: the test of vicFrame below)
    expect(beamPixel({ line: 20, cycle: 30 }).x).toBe(144);
  });

  it('is outside the picture in the blanks VICE does not show', () => {
    expect(beamPixel({ line: 15, cycle: 12 })).toEqual({ x: 0, y: -1 });
    expect(beamPixel({ line: 16, cycle: 11 }).x).toBe(-8);
    expect(beamPixel({ line: 287, cycle: 59 })).toEqual({ x: 376, y: 271 });
    expect(beamPixel({ line: 288, cycle: 60 })).toEqual({ x: 384, y: 272 });
  });
});

describe('vicFrame', () => {
  // a text screen: row 0 the characters 1-40, row 1 41-80; a character's eight bytes all its code
  const ram = new Uint8Array(0x10000);
  for (let i = 0; i < 1000; i++) ram[0x0400 + i] = (i % 80) + 1;
  for (let c = 0; c < 256; c++) for (let r = 0; r < 8; r++) { ram[0x2000 + c * 8 + r] = c; ram[0x2800 + c * 8 + r] = c ^ 0xff; }
  const color = new Uint8Array(0x400).fill(1);
  const start = (): number[] => { const r = new Array(VIC_BANK + 1).fill(0); Object.assign(r, { 0x11: 0x1b, 0x16: 0x08, 0x18: 0x18, 0x20: 14, 0x21: 6 }); return r; };
  const at = (line: number, cycle: number) => line * 63 + cycle;
  const row = (p: { pixels: Uint8Array }, line: number) => [...p.pixels.subarray((line - 16) * 384, (line - 15) * 384)].join('');

  it('reads the screen on bad lines only: kept away (YSCROLL changed too late for the fetches) the line buffer stays, under another charset', () => {
    const plain = vicFrame(start(), [], ram, color);
    // without writes: row 1 (lines 59-66) shows characters 41-80
    expect(row(plain, 59)).not.toBe(row(plain, 51));
    // YSCROLL 7 late on line 55, 0 late on 56 (as the user's program does), and so on every eighth line; the charset at
    // $2800 from line 59
    const writes: VicWrite[] = [];
    for (let k = 0; k < 4; k++) writes.push({ at: at(55 + 8 * k, 55), reg: 0x11, value: 0x1f }, { at: at(56 + 8 * k, 53), reg: 0x11, value: 0x18 });
    const kept = vicFrame(start(), [...writes, { at: at(64, 3), reg: 0x18, value: 0x1a }].sort((a, b) => a.at - b.at), ram, color);
    // line 64 (RC 0 again) shows row 0's characters (1-40), under the charset at $2800 (each byte inverted)
    const want = vicFrame(start(), [{ at: at(50, 0), reg: 0x18, value: 0x1a }], ram, color);
    expect(row(kept, 64).slice(32, 352)).toBe(row(want, 51).slice(32, 352));
    expect(row(kept, 51)).toBe(row(plain, 51));
  });

  it('a colour written shows from its own cycle\'s pixels (x = 8 × cycle − 104), the first light grey where it is drawn', () => {
    const p = vicFrame(start(), [{ at: at(20, 30), reg: 0x20, value: 2 }], ram, color);
    // line 20 is border: x 136 (screen x 144) light grey, red after it, light blue before
    const line = p.pixels.subarray((20 - 16) * 384, (21 - 16) * 384);
    expect([line[143], line[144], line[145], line[383]]).toEqual([14, 15, 2, 2]);
    // a background colour written in the border: no grey pixel
    const q = vicFrame(start(), [{ at: at(20, 30), reg: 0x21, value: 2 }], ram, color);
    expect(q.pixels[(20 - 16) * 384 + 144]).toBe(14);
  });

  it('keeps a border opened into the next frame (carry), and its idle byte shows there', () => {
    // 24 rows from line 249, 25 again from 252: the bottom border is not set
    const one = vicFrame(start(), [{ at: at(249, 10), reg: 0x11, value: 0x13 }, { at: at(252, 10), reg: 0x11, value: 0x1b }], ram, color);
    expect(one.carry.vborder).toBe(false);
    expect(one.pixels[(260 - 16) * 384 + 200]).toBe(6);
    // the next frame's top: open (the background, $3fff is 0) with the carry, the border without it
    expect(vicFrame(start(), [], ram, color, null, one.carry).pixels[(20 - 16) * 384 + 200]).toBe(6);
    expect(vicFrame(start(), [], ram, color).pixels[(20 - 16) * 384 + 200]).toBe(14);
  });
});
