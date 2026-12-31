/* The C64 screen of a running C64 drawn cycle by cycle (vicFrame, spec 10.7): the VIC's sequencer with the writes to its
 * registers played back in the cycles they were made in. Against VICE: three programs whose picture depends on it
 * (fixtures/vic-frames: FLD with raster bars and an opened border, the line buffer kept with no bad line, FLI), run in
 * Mimir's whole C64 and compared pixel for pixel with VICE's screenshots; and what each part does, without ROMs. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AsmC64, C64Pace, c64Speed, c64SpeedText, C64_SPEEDS, C64_TURBO, FRAME_CYCLES, PAL_CLOCK } from '../src/asm-c64';
import { readyC64 } from '@mimir/sindri';
import { findC64Roms } from '../src/node';
import { beamPixel, pixelBeam, VIC_SCREEN } from '../src/c64/vicscreen';
import { VicBeam, vicFrame, VIC_BANK, type VicWrite } from '../src/c64/vic-beam';
import { baCycles, badCycles, baRuns } from '../src/c64/vic-lines';
import { lineGfxOf, lineGfxText, type VicLineGfx } from '../src/c64/vic-line-gfx';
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
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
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

  it('sprites: eight shown twice in a frame with other shapes, stretched with $d017, the cycles they take from the code; MCM, ECM and BMM changed in the middle of lines; the interrupt of a raster line written while the beam is on it', () => {
    expect(differing('sprites')).toBe(0);
  });

  it('sprites\' X, priority, multicolour and X expansion written in the middle of a line: an X counts from the next cycle, the others from the write\'s seventh pixel', () => {
    // (spriteregs.asm. The Hat, Fairlight and Genesis Project 2026, shows three of its sprites twice on a line with
    // $D010 written in cycle 13: with the X counting at once, they were drawn at the left edge a line too many)
    expect(differing('spriteregs')).toBe(0);
  });

  it('the raster interrupt acknowledged as it comes: LDA, STA and ASL on $D019, STA and ASL on $D01A, STA and LDA on $D012 begun in each cycle round the start of a line and of a frame', () => {
    // rasterack.asm: its tables at $4000-$4b3f as VICE left them (rasterack.txt), $4f00 set when it is done
    const prg = fixture('rasterack.prg');
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    for (let k = 0; k < 20 * 50 && m.peek(0x4f00) !== 1; k++) m.runFor(FRAME_CYCLES, null);
    expect(m.peek(0x4f00)).toBe(1);
    const vice = new TextDecoder().decode(fixture('rasterack.txt')).split('\n').flatMap(l => l.slice(l.indexOf(':') + 1).trim().split(/\s+/).filter(Boolean).map(x => parseInt(x, 16)));
    expect(vice.length).toBe(0xb40);
    const mem = m.memory(), kinds = ['lda $d019', 'sta $d019', 'asl $d019', 'sta $d01a', 'sta $d012 (another line)', 'sta $d012 (this line)', 'sta $d012 (the line before)', 'lda $d012', 'asl $d01a'];
    // (six bytes of each eight: A, the interrupts, the timer, the address returned to, $D019 in it and after)
    const rows = (v: ArrayLike<number>, from: number) => Array.from({ length: 20 }, (_, p) => Array.from({ length: 6 }, (_, i) => v[from + 8 * p + i].toString(16).padStart(2, '0')).join(' '));
    for (let t = 0; t < 18; t++) expect({ what: `line ${t < 9 ? 100 : 0}, ${kinds[t % 9]}`, rows: rows(mem, 0x4000 + t * 160) }).toEqual({ what: `line ${t < 9 ? 100 : 0}, ${kinds[t % 9]}`, rows: rows(vice, t * 160) });
  });

  it('sprite collisions as VICE has them: $D01E and $D01F read in each cycle round a sprite\'s pixel and what the read clears, their flags of $D019, the cycle their IRQ is taken in, and the borders', () => {
    // collisions.asm: its tables at $4000-$47ff as VICE left them (collisions.txt), $4f00 set when it is done
    const prg = fixture('collisions.prg');
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    for (let k = 0; k < 20 * 50 && m.peek(0x4f00) !== 1; k++) m.runFor(FRAME_CYCLES, null);
    expect(m.peek(0x4f00)).toBe(1);
    const vice = new TextDecoder().decode(fixture('collisions.txt')).split('\n').flatMap(l => l.slice(l.indexOf(':') + 1).trim().split(/\s+/).filter(Boolean).map(x => parseInt(x, 16)));
    expect(vice.length).toBe(0x800);
    const mem = m.memory(), row = (v: ArrayLike<number>, from: number, n: number) => Array.from({ length: n }, (_, i) => v[from + i].toString(16).padStart(2, '0')).join(' ');
    // A: two sprites of one pixel on the characters, X 216-223: $D01F read in cycles 29-53 of the line and $D01E nine
    // cycles later, then both again (what came after the first read's clear), and $D019
    for (const t of [0x4000, 0x4100, 0x4200, 0x4300, 0x4400]) expect(`${t.toString(16)}: ${row(mem, t, 200)}`).toBe(`${t.toString(16)}: ${row(vice, t - 0x4000, 200)}`);
    // B: $D01A 2, one sprite at X 120-143: timer A's low byte in the collision's IRQ (from NOPs of either phase), $D019
    for (const t of [0x4500, 0x4580]) expect(`${t.toString(16)}: ${row(mem, t, 48)}`).toBe(`${t.toString(16)}: ${row(vice, t - 0x4000, 48)}`);
    // C: a sprite in the top, bottom, right border, 38 columns' covered column, the left border, over the top edge,
    // the screen off, and two sprites above the picture: $D01F, $D01E, $D019
    for (const t of [0x4600, 0x4610, 0x4620]) expect(`${t.toString(16)}: ${row(mem, t, 8)}`).toBe(`${t.toString(16)}: ${row(vice, t - 0x4000, 8)}`);
  });

  it('the open bus as VICE has it: $DE00-$DFFF with no cartridge and colour RAM\'s top four bits read in each cycle are the byte the VIC read in the cycle\'s first half', () => {
    // openbus.asm: its tables at $4000-$41ff as VICE left them (openbus.txt), $4f00 set when it is done. Eight phases of
    // 63 reads, one a frame and a cycle later each frame: lines in the top border (idle, with ECM), in display state in
    // text, ECM and bitmap, with two sprites taking the CPU's cycles, of colour RAM, and the last row's last line
    const prg = fixture('openbus.prg');
    const vice = new TextDecoder().decode(fixture('openbus.txt')).split('\n').flatMap(l => l.slice(l.indexOf(':') + 1).trim().split(/\s+/).filter(Boolean).map(x => parseInt(x, 16)));
    expect(vice.length).toBe(0x200);
    const row = (v: ArrayLike<number>, from: number) => Array.from({ length: 63 }, (_, i) => v[from + i].toString(16).padStart(2, '0')).join(' ');
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    for (let k = 0; k < 20 * 50 && m.peek(0x4f00) !== 1; k++) m.runFor(FRAME_CYCLES, null);
    expect(m.peek(0x4f00)).toBe(1);
    const mem = m.memory();
    for (let p = 0; p < 8; p++) expect(`${p}: ${row(mem, 0x4000 + p * 0x40)}`).toBe(`${p}: ${row(vice, p * 0x40)}`);
    // Sindri by itself (the unpacker: no VIC that fetches) works the byte out from where the beam is, which on a screen
    // with no tricks, as this one, is VICE's too
    const s = readyC64(roms!)!, cpu = s.cpu;
    s.ram.set(prg.subarray(2), 0x0801); cpu.pc = 0x080e;
    for (let n = 0; n < 40_000_000 && s.ram[0x4f00] !== 1; n++) {
      const iWas = cpu.i;
      s.dmaWait();
      s.advance(cpu.step());
      if (s.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : iWas)) s.advance(s.takeIrq());
      if (s.nmiDue()) s.advance(s.takeNmi());
    }
    expect(s.ram[0x4f00]).toBe(1);
    for (let p = 0; p < 8; p++) expect(`Sindri ${p}: ${row(s.ram, 0x4000 + p * 0x40)}`).toBe(`Sindri ${p}: ${row(vice, p * 0x40)}`);
  });

  it('says where the raster beam is: the line $D012 and bit 7 of $D011 read, on either side of line 255', () => {
    const prg = fixture('fld.prg');
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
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
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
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
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    // (at READY the KERNAL's: line $137 (311) from its VIC table, the raster interrupt off)
    expect(m.beam()).toMatchObject({ compare: 0x137, irq: false });
    m.runFor(FRAME_CYCLES, null);
    expect(m.cpu.pc).toBe(0x081e);
    expect(m.beam()).toMatchObject({ compare: 0x120, irq: true });
  });

  it('says what the VIC takes of each raster line: bad lines, sprite fetches, the cycles the CPU waited', () => {
    const run = (prg: Uint8Array, frames: number) => {
      const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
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

  it('says what the VIC showed on each raster line: the border, or the mode and where the line\'s graphics are in memory', () => {
    const run = (prg: Uint8Array, frames: number) => {
      const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
      const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
      m.runFor(frames * FRAME_CYCLES, null);
      return m;
    };
    const text = (ls: ReturnType<AsmC64['vicLines']>, L: number) => lineGfxText(ls[L]!.gfx!, L).join(' · ');
    // the KERNAL's screen: the borders, rows of 40 from $0400 and $D800 in the character ROM's upper case
    const loop = run(new Uint8Array([0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x32, 0x00, 0x00, 0x00, 0x00, 0x4c, 0x0e, 0x08]), 3);
    const ready = loop.vicLines();
    expect(text(ready, 50)).toBe('Upper border: no graphics, the border\'s colour only');
    expect(text(ready, 51)).toBe('Text · character row 0, pixel row 0 · screen $0400-$0427, colour RAM $D800-$D827 · characters $1000-$17FF (the character ROM: upper case)');
    expect(text(ready, 99)).toBe('Text · character row 6, pixel row 0 · screen $04F0-$0517, colour RAM $D8F0-$D917 · characters $1000-$17FF (the character ROM: upper case)');
    expect(text(ready, 250)).toBe('Text · character row 24, pixel row 7 · screen $07C0-$07E7, colour RAM $DBC0-$DBE7 · characters $1000-$17FF (the character ROM: upper case)');
    expect(text(ready, 251)).toBe('Lower border: no graphics, the border\'s colour only');
    for (let L = 51; L < 251; L++) expect(ready[L]!.gfx).toMatchObject({ border: false, display: true, bad: (L - 51) % 8 === 0, bank: 0, vc: 40 * ((L - 51) >> 3), rc: (L - 51) & 7, screen: 0x0400 + 40 * ((L - 51) >> 3), changed: 0, sprites: 0 });
    // FLI: a bitmap at $6000 in bank 1, each line's colours read from the screen $D018 has on it ($4000 + $400 × the
    // line's low bits; the first three characters not read from memory), $D018 written in cycle 15 on line 52
    const fli = run(fixture('fli.prg'), 60).vicLines();
    for (let L = 53; L < 148; L++) {
      const row = (L - 51) >> 3;
      expect(fli[L]!.gfx).toMatchObject({ display: true, bad: true, bank: 1, vc: 40 * row, rc: (L - 51) & 7, screen: 0x4000 + 0x400 * (L & 7) + 40 * row, colours: 40 * row });
    }
    expect(text(fli, 100)).toBe('Bitmap · character row 6, pixel row 1 · bitmap $6000-$7F3F: the line\'s bytes $6781, $6789 … $68B9 · screen $50F0-$5117 (their colours)');
    expect(text(fli, 52)).toMatch(/ · \$D018 written in cycle 15 changes the rest of the line$/);
    // FLD: no row in lines 51-148 (no bad line: idle), the bottom border opened, sprite 0 drawn in it
    const fld = run(fixture('fld.prg'), 60).vicLines();
    for (let L = 51; L < 149; L++) expect(fld[L]!.gfx).toMatchObject({ border: false, display: false });
    expect(text(fld, 100)).toBe('Idle state: no row of the screen, the byte at $3FFF in black');
    expect(text(fld, 260)).toBe('Border opened, idle state: no row of the screen, the byte at $3FFF in black · sprite 0 drawn on it');
    // the line buffer kept: row 0's screen drawn on and on under the charsets switched in the middle of the line
    const buffer = run(fixture('buffer.prg'), 60).vicLines();
    expect(text(buffer, 100)).toBe('Text · character row 0, pixel row 4 · screen $0400-$0427, colour RAM $D800-$D827 · characters $1000-$17FF (the character ROM: upper case) · $D018 written in cycle 30 changes the rest of the line');
    expect(text(buffer, 148)).toMatch(/^Text · character row 0, pixel row 4 · screen \$0400-\$0427, .* · characters \$1800-\$1FFF \(the character ROM: lower case\) · /);
    // sprites.asm: the eight drawn on lines 61-81 (sprite 3 twice as tall to 102)
    const sprites = run(fixture('sprites.prg'), 100).vicLines();
    expect(sprites[70]!.gfx!.sprites).toBe(0xff);
    expect(sprites[90]!.gfx!.sprites).toBe(0x08);
    // stopped on line 120: as picture(true) draws it, the lines from the beam's on as the C64 stands now; as the beam
    // draws (vicLinesSoFar), the frame before's from there
    loop.runUntil(loop.untilLine(120), 100_000);
    const now = loop.vicLines(true), so = loop.vicLinesSoFar();
    expect(now.slice(51, 120).every(u => !u!.gfx!.ahead && !u!.gfx!.before)).toBe(true);
    expect(now.slice(120, 312).every(u => u!.gfx!.ahead)).toBe(true);
    expect(text(now, 200)).toMatch(/^Text · character row 18, pixel row 5 · .* \(the beam is not there yet: as the C64 stands now\)$/);
    expect(so.slice(0, 120).every(u => !u!.gfx!.before)).toBe(true);
    expect(so.slice(120).every(u => u!.gfx!.before)).toBe(true);
    expect(text(so, 200)).toMatch(/ \(the frame before\)$/);
  });

  it('says where each write to the VIC was made in the frame, and by which instruction', () => {
    const run = (name: string) => {
      const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg: fixture(`${name}.prg`), written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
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
    // the VIC's bank: the mark's value is the bank, its port what was written to CIA 2 ($dd00, $dd02). 10 SYS2062:
    // lda #$94 / sta $dd00 (bits 0-1 %00: bank 3) / inc $dd00 (the byte read written back, then one more: %01, bank
    // 2) / lda #$3f / sta $dd02 / jmp $080e
    const prg = new Uint8Array([0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x32, 0x00, 0x00, 0x00, 0x00,
      0xa9, 0x94, 0x8d, 0x00, 0xdd, 0xee, 0x00, 0xdd, 0xa9, 0x3f, 0x8d, 0x02, 0xdd, 0x4c, 0x0e, 0x08]);
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    m.runFor(3 * FRAME_CYCLES, null);
    const banks = m.vicWrites().filter(w => w.reg === VIC_BANK).slice(0, 3);
    expect(banks.map(w => [w.ins, w.value, w.port?.reg, w.port?.value])).toEqual([['sta $dd00', 3, 0, 0x94], ['inc $dd00', 2, 0, banks[1].port!.first! + 1], ['sta $dd02', 2, 2, 0x3f]]);
    expect([banks[1].first, banks[1].port!.first! & 0x3f]).toEqual([3, 0x14]);
  });

  it('says the VIC\'s registers at a place of the frame: as written there, as a read gives them, the last write to each (vicRegsAt)', () => {
    // 10 SYS2062: sei / loop: wait for line 100, $d020 = 2; line 150, $d020 = 5 and $d018 = $17 (lower case); line 200,
    // $d018 = $15 / jmp loop
    const prg = new Uint8Array([0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x32, 0x00, 0x00, 0x00, 0x00, 0x78,
      0xa9, 0x64, 0xcd, 0x12, 0xd0, 0xd0, 0xfb, 0xa9, 0x02, 0x8d, 0x20, 0xd0,
      0xa9, 0x96, 0xcd, 0x12, 0xd0, 0xd0, 0xfb, 0xa9, 0x05, 0x8d, 0x20, 0xd0, 0xa9, 0x17, 0x8d, 0x18, 0xd0,
      0xa9, 0xc8, 0xcd, 0x12, 0xd0, 0xd0, 0xfb, 0xa9, 0x15, 0x8d, 0x18, 0xd0, 0x4c, 0x0f, 0x08]);
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    m.runFor(5 * FRAME_CYCLES, null);
    // running: the last frame drawn whole
    const was = m.vicRegsAt(120, 30);
    expect([was.when, was.written[0x20], was.written[0x18]]).toEqual(['last', 2, 0x15]);
    expect(m.runUntil(m.untilLine(180), 1_000_000)).toBe('stopped');
    expect(m.beam().line).toBe(180);
    // above line 100: the frame began with the frame before's last writes, none made in it yet; the KERNAL's $D011
    // ($9B: its bit 7 the raster IRQ's line's ninth, $137) and $D012 as written, a read giving the place's line
    const top = m.vicRegsAt(60, 30, true);
    expect([top.when, top.written[0x20], top.written[0x18], top.set.has(0x20), top.set.has(0x18), top.bank]).toEqual(['frame', 5, 0x15, false, false, 0]);
    expect([top.written[0x11], top.written[0x12], top.read[0x11], top.read[0x12], top.read[0x20], top.read[0x16], top.read[0x18]]).toEqual([0x9b, 0x37, 0x1b, 60, 0xf5, 0xc8, 0x15]);
    // past line 100: $D020 2, the STA that wrote it its last write
    const mid = m.vicRegsAt(120, 30, true), d020 = mid.set.get(0x20)!;
    expect([mid.written[0x20], mid.read[0x20], d020.ins, d020.value]).toEqual([2, 0xf2, 'sta $d020', 2]);
    expect(d020.line === 100 || d020.line === 101).toBe(true);
    // (the place is the write's own cycle: the write is in it, as the picture shows it from that cycle; a cycle before,
    // it is not)
    expect(m.vicRegsAt(d020.line, d020.cycle, true).written[0x20]).toBe(2);
    expect(m.vicRegsAt(d020.line, d020.cycle - 1, true).written[0x20]).toBe(5);
    // past line 150, before the beam: $D020 5, lower case
    const low = m.vicRegsAt(170, 10, true);
    expect([low.written[0x20], low.written[0x18], low.read[0x12]]).toEqual([5, 0x17, 170]);
    // past the beam: the registers as they are now (line 200's $D018 not written yet), the writes so far
    const ahead = m.vicRegsAt(270, 0, true);
    expect([ahead.when, ahead.written[0x18], ahead.set.get(0x18)!.ins, ahead.read[0x11] & 0x80, ahead.read[0x12]]).toEqual(['ahead', 0x17, 'sta $d018', 0x80, 270 & 0xff]);
    // the interrupt flags, the light pen and the collisions as the VIC has them now
    expect(top.written[0x19]).toBe(ahead.written[0x19]);
  });

  it('shows the picture as the beam draws it: this frame down to the beam, the frame before after it', () => {
    const prg = fixture('fld.prg');
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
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

  it('says where the sprites were drawn: sprites.asm\'s eight at Y 60, and again from Y 112 (a multiplexer)', () => {
    const prg = fixture('sprites.prg');
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
    const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    m.runFor(100 * FRAME_CYCLES, null);
    const shows = m.vicSprites();
    // the first eight from line 61 (row 45), X + 8 across; 1 and 2 twice as wide, 3 twice as tall; their pointers
    // written from sprite 7's down, $c0 and $c1 by turns
    const X = [40, 76, 112, 148, 184, 220, 256, 292];
    expect(shows.slice(0, 8).map(s => [s.n, s.x, s.y, s.w, s.h, s.ptr])).toEqual(X.map((x, n) => [n, x + 8, 45, n === 1 || n === 2 ? 48 : 24, n === 3 ? 42 : 21, n & 1 ? 0xc0 : 0xc1]));
    expect(shows.slice(0, 8).map(s => [s.mc, s.behind])).toEqual(X.map((_, n) => [n === 4 || n === 5, n === 0 || n === 6]));
    // and again from line 113, all twice as tall and stretched: 65 high
    expect(shows.slice(8).map(s => [s.n, s.x, s.y, s.h, s.sy, s.tall])).toEqual(X.map((x, n) => [n, x + 8, 97, 65, 112, true]));
    // (every row of both shapes has pixels set: sprite 3's, purple, are on the rows of its two boxes from the first to
    // the last, within its columns)
    const span = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k);
    const pic = m.picture(), rows: number[] = [];
    for (let y = 0; y < pic.height; y++) for (let x = 156; x < 180; x++) if (pic.pixels[y * pic.width + x] === 4) { rows.push(y); break; }
    expect(rows).toEqual([...span(45, 42), ...span(97, 65)]);
    // stopped on line 150, as picture(true) draws it: the stretching is not done yet there, and the rest of the frame
    // is drawn with $d017 as it is now, so the second boxes are shorter; they are where picture(true)'s pixels are
    m.runUntil(m.untilLine(150), 100_000);
    const now = m.vicSprites(true), npic = m.picture(true), nrows: number[] = [];
    for (let y = 0; y < npic.height; y++) for (let x = 156; x < 180; x++) if (npic.pixels[y * npic.width + x] === 4) { nrows.push(y); break; }
    expect(now.map(s => [s.n, s.y])).toEqual(shows.map(s => [s.n, s.y]));
    const h3 = now[11].h;
    expect(h3).toBeLessThan(65);
    expect(nrows).toEqual([...span(45, 42), ...span(97, h3)]);
    // as the beam draws: this frame's down to it (line 149: on 150 it has not got to them), the frame before's below
    const so = m.vicSpritesSoFar();
    expect(so.filter(s => !s.before).map(s => [s.n, s.y, s.h])).toEqual(shows.map(s => [s.n, s.y, s.y < 97 ? s.h : 150 - 16 - s.y]));
    expect(so.filter(s => s.before).map(s => [s.n, s.y, s.h])).toEqual(shows.slice(8).map(s => [s.n, 150 - 15, s.y + s.h - 135]));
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

describe('VicBeam', () => {
  // sprite 0 (white, X 100, Y 100) and sprite 1 (red, X 200, Y 100) from pointers at $07f8: shape $c0 all set, $c1
  // every other pixel
  const scene = () => {
    const ram = new Uint8Array(0x10000), color = new Uint8Array(0x400);
    ram.fill(0x20, 0x0400, 0x07e8); ram.fill(0xff, 0x3000, 0x303f); ram.fill(0xaa, 0x3040, 0x307f);
    ram[0x07f8] = 0xc0; ram[0x07f9] = 0xc0;
    const regs = new Array(VIC_BANK + 1).fill(0);
    Object.assign(regs, { 0x00: 100, 0x01: 100, 0x02: 200, 0x03: 100, 0x11: 0x1b, 0x15: 0x03, 0x16: 0x08, 0x18: 0x18, 0x20: 14, 0x21: 6, 0x27: 1, 0x28: 2 });
    return { ram, beam: new VicBeam({ ram, color, chars: null }, regs, { clock: 0, line: 0, cycle: 0 }) };
  };
  const at = (line: number, cycle: number) => line * 63 + cycle;
  /** eight pixels of the last frame from a sprite's X on a raster line (X 24 is the picture's column 32) */
  const sprite = (b: VicBeam, line: number, x: number) => [...b.frame!.subarray((line - 16) * 384 + x + 8, (line - 16) * 384 + x + 16)].join('');
  /** the raster lines sprite pixels of colour c are on at column X + 8 */
  const lines = (b: VicBeam, x: number, c: number) => { const out: number[] = []; for (let L = 16; L < 288; L++) if (b.frame![(L - 16) * 384 + x + 8] === c) out.push(L); return out; };
  const span = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k);

  it('draws a sprite from the line after its Y for 21 lines, 42 twice as tall', () => {
    const { beam } = scene();
    beam.write(at(50, 10), 0x17, 0x02);
    beam.run(FRAME_CYCLES);
    expect(lines(beam, 100, 1)).toEqual(span(101, 21));
    expect(lines(beam, 200, 2)).toEqual(span(101, 42));
    expect(sprite(beam, 110, 100)).toBe('11111111');
  });

  it('reads a sprite\'s pointer and bytes when the VIC fetches them: a pointer changed in the frame shows from that line', () => {
    const { ram, beam } = scene();
    // (the VIC's own part of the cycle first, then the program's write to memory)
    beam.touch(at(110, 20)); ram[0x07f8] = 0xc1;
    beam.touch(at(115, 20)); ram.fill(0x0f, 0x3000, 0x303f);
    beam.run(FRAME_CYCLES);
    // sprite 0: the pointer read at the end of line 110 is $c1's, shown from line 111
    expect([sprite(beam, 110, 100), sprite(beam, 111, 100)]).toEqual(['11111111', '16161616']);
    // sprite 1 keeps $c0, whose bytes changed under it: fetched at the end of line 115, shown on 116
    expect([sprite(beam, 115, 200), sprite(beam, 116, 200)]).toEqual(['22222222', '66662222']);
  });

  it('shows a sprite again in the frame when its Y is written after it has ended (a multiplexer)', () => {
    const { beam } = scene();
    beam.write(at(130, 10), 0x01, 150);
    beam.write(at(130, 14), 0x00, 60);
    beam.run(FRAME_CYCLES);
    expect(lines(beam, 100, 1)).toEqual(span(101, 21));
    expect(lines(beam, 60, 1)).toEqual(span(151, 21));
  });

  it('holds a sprite\'s rows while the program sets the Y expansion flip-flop after cycle 15 of each line (stretched)', () => {
    const { beam } = scene();
    beam.write(at(50, 10), 0x17, 0x01);
    // lines 101-130: expansion off (the flip-flop set) and on again, so that it is clear again after cycle 55 and
    // MCBASE stays; left alone from 131, the sprite goes on for its 42 lines
    for (let L = 101; L <= 130; L++) { beam.write(at(L, 20), 0x17, 0x00); beam.write(at(L, 30), 0x17, 0x01); }
    beam.run(FRAME_CYCLES);
    expect(lines(beam, 100, 1)).toEqual(span(101, 72));
    expect(lines(beam, 200, 2)).toEqual(span(101, 21));
  });

  it('starts a sprite once for each fetch of its bytes: far right on one line and moved left for the next, it shows on both', () => {
    // sprite 7 (green) at X 368, which the beam reaches in cycle 60: after cycle 57 and before the sprite's fetch in
    // cycles 9-10 of the line after. Written to X 140 in cycle 5 of line 110, it is on that line too, with the bytes
    // fetched there. (Armed for all sprites in cycle 57, the far right start had used the next line's up, and the
    // sprites of Codeboys & Endians' border part lost a row each time they moved left)
    const { ram, beam } = scene();
    ram[0x07ff] = 0xc0;
    beam.write(at(10, 10), 0x0f, 100); beam.write(at(10, 14), 0x0e, 368 & 0xff); beam.write(at(10, 18), 0x10, 0x80);
    beam.write(at(10, 22), 0x2e, 5); beam.write(at(10, 26), 0x15, 0x83);
    beam.write(at(110, 4), 0x10, 0x00); beam.write(at(110, 5), 0x0e, 140);
    beam.run(FRAME_CYCLES);
    expect(lines(beam, 140, 5)).toEqual(span(110, 12));
  });

  it('says where each sprite was drawn: a box from its first row to its last, 24 or 48 wide, with its registers', () => {
    const { beam } = scene();
    beam.write(at(50, 10), 0x17, 0x02); beam.write(at(50, 14), 0x1d, 0x01); beam.write(at(50, 18), 0x1c, 0x02);
    beam.run(FRAME_CYCLES);
    expect(beam.showing).toEqual([]);
    expect(beam.shown).toEqual([
      { n: 0, x: 108, y: 85, w: 48, h: 21, sx: 100, sy: 100, ptr: 0xc0, addr: 0x3000, color: 1, mc: false, wide: true, tall: false, behind: false },
      { n: 1, x: 208, y: 85, w: 24, h: 42, sx: 200, sy: 100, ptr: 0xc0, addr: 0x3000, color: 2, mc: true, wide: false, tall: true, behind: false },
    ]);
    // (the box is where its pixels are: sprite 0 is all set)
    const s = beam.shown[0], f = beam.frame!;
    for (let y = s.y - 1; y <= s.y + s.h; y++) for (const x of [s.x - 1, s.x, s.x + s.w - 1, s.x + s.w]) {
      const inside = y >= s.y && y < s.y + s.h && x >= s.x && x < s.x + s.w;
      expect(f[y * 384 + x] === 1).toBe(inside);
    }
  });

  it('gives a sprite used again further down a box each time (its DMA started anew), and a box as wide as a sprite moved on its way down', () => {
    const { beam } = scene();
    // sprite 1 four pixels to the right from line 110
    beam.write(at(109, 20), 0x02, 204);
    beam.write(at(130, 10), 0x01, 150);
    beam.write(at(130, 14), 0x00, 60);
    beam.run(FRAME_CYCLES);
    expect(beam.shown.map(s => [s.n, s.x, s.y, s.w, s.h, s.sx, s.sy])).toEqual([
      [0, 108, 85, 24, 21, 100, 100], [1, 208, 85, 28, 21, 200, 100], [0, 68, 135, 24, 21, 60, 150]]);
  });

  it('makes a box no wider for a sprite\'s rows with no pixels: one started 256 pixels to the left on its empty rows has the box of the rows it drew', () => {
    // As Sit Tibi Terra Levis' last part does: sprite 0 at X $111 has $D010 written as 0 on its empty rows (0-2 and
    // 9-11), so it is started at X $11 there and draws nothing. Sprite 1 has no pixels at all ($c2: zeros) and is moved
    // to the left on its way down. (Each row of the empty ones made the box wider before: sprite 0's was 280 pixels)
    const { ram, beam } = scene();
    ram.fill(0, 0x3000, 0x3009); ram.fill(0, 0x301b, 0x3024); ram[0x07f9] = 0xc2;
    beam.write(at(50, 10), 0x00, 0x11);
    beam.write(at(103, 30), 0x10, 0x01);
    beam.write(at(109, 50), 0x10, 0x00);
    beam.write(at(110, 20), 0x02, 150);
    beam.write(at(112, 30), 0x10, 0x01);
    beam.run(FRAME_CYCLES);
    expect(lines(beam, 0x111, 1)).toEqual([...span(104, 6), ...span(113, 9)]);
    expect(lines(beam, 0x11, 1)).toEqual([]);
    expect(beam.shown.map(s => [s.n, s.x, s.y, s.w, s.h, s.sx, s.wide])).toEqual([[0, 0x111 + 8, 85, 24, 21, 0x111, false], [1, 208, 85, 24, 21, 200, false]]);
  });

  it('keeps the boxes of a copy that goes on by itself apart from its own', () => {
    const { beam } = scene();
    beam.run(FRAME_CYCLES);
    // (lines 101-109 drawn; on line 110 the beam has not got to the sprites yet)
    beam.run(at(312 + 110, 0));
    expect(beam.showing.map(s => [s.n, s.h])).toEqual([[0, 9], [1, 9]]);
    const copy = beam.clone();
    copy.finish();
    expect(copy.shown.map(s => [s.n, s.h])).toEqual([[0, 21], [1, 21]]);
    expect(beam.showing.map(s => [s.n, s.h])).toEqual([[0, 9], [1, 9]]);
  });

  it('is the picture as the beam draws it: this frame down to the beam, the frame before under it', () => {
    const { beam } = scene();
    beam.run(FRAME_CYCLES);
    beam.write(at(312 + 20, 10), 0x20, 2);
    beam.run(at(312 + 100, 0));
    const px = (L: number) => beam.pixels[(L - 16) * 384 + 4];
    expect([px(30), px(99), px(101), px(200), beam.frame![(30 - 16) * 384 + 4], beam.frames]).toEqual([2, 2, 14, 14, 14, 1]);
    // a copy goes on by itself
    const copy = beam.clone().finish();
    expect([copy[(200 - 16) * 384 + 4], px(200)]).toEqual([2, 14]);
  });

  // the collisions: character $20 all foreground (the screen is full of it), or the sprites one pixel each (row 0)
  const solid = (ram: Uint8Array) => ram.fill(0xff, 0x2100, 0x2108);
  const dot = (ram: Uint8Array) => { ram.fill(0, 0x3000, 0x303f); ram[0x3000] = 0x80; };

  it('says which sprites touched: each other where two have a pixel ($D01E), the graphics\' foreground ($D01F)', () => {
    // apart, over a screen of background: nothing
    const a = scene();
    a.beam.run(FRAME_CYCLES);
    expect([a.beam.spriteSprite, a.beam.spriteGraphics]).toEqual([0, 0]);
    // sprite 1 moved onto sprite 0
    const b = scene();
    b.beam.write(at(50, 10), 0x02, 110);
    b.beam.run(FRAME_CYCLES);
    expect([b.beam.spriteSprite, b.beam.spriteGraphics]).toEqual([3, 0]);
    // apart, over characters that are all foreground; sprite 1 in the right border touches none (the 40 columns end
    // at X 344), but in 38 columns it touches the column the border covers
    const c = scene();
    solid(c.ram);
    c.beam.write(at(50, 10), 0x10, 0x02); c.beam.write(at(50, 14), 0x02, 350 - 256);
    c.beam.run(FRAME_CYCLES);
    expect([c.beam.spriteSprite, c.beam.spriteGraphics]).toEqual([0, 1]);
    const d = scene();
    solid(d.ram);
    d.beam.write(at(50, 10), 0x10, 0x02); d.beam.write(at(50, 14), 0x02, 336 - 256); d.beam.write(at(50, 18), 0x16, 0x00);
    d.beam.run(FRAME_CYCLES);
    expect(d.beam.spriteGraphics).toBe(3);
  });

  it('has no graphics for a sprite to touch in the top and bottom border (the idle byte $3fff set), nor with the screen off', () => {
    const top = scene();
    solid(top.ram); top.ram[0x3fff] = 0xff;
    top.beam.write(at(5, 10), 0x01, 20); top.beam.write(at(5, 14), 0x03, 252);
    top.beam.run(FRAME_CYCLES);
    expect(top.beam.spriteGraphics).toBe(0);
    // over the picture's top edge (lines 46-66), sprite 0 does
    const edge = scene();
    solid(edge.ram);
    edge.beam.write(at(5, 10), 0x01, 45); edge.beam.write(at(5, 14), 0x03, 252);
    edge.beam.run(FRAME_CYCLES);
    expect(edge.beam.spriteGraphics).toBe(1);
    const off = scene();
    solid(off.ram); off.ram[0x3fff] = 0xff;
    off.beam.write(at(5, 10), 0x11, 0x0b);
    off.beam.run(FRAME_CYCLES);
    expect(off.beam.spriteGraphics).toBe(0);
  });

  it('touches above and below the picture too: two sprites on line 6', () => {
    // (one pixel each, in row 0: line 6 only, which is above the picture's first line, 16)
    const { ram, beam } = scene();
    dot(ram);
    beam.write(at(2, 10), 0x01, 5); beam.write(at(2, 14), 0x03, 5); beam.write(at(2, 18), 0x02, 100);
    beam.run(at(40, 0));
    expect(beam.spriteSprite).toBe(3);
  });

  it('reads a collision register as the pixels of the cycles before the read left it, and clears it after the pixels of the read\'s own cycle', () => {
    // sprite 0's one pixel at X 216 is the first of cycle 40 on line 101 (measured in VICE: collisions.asm)
    const one = () => { const s = scene(); solid(s.ram); dot(s.ram); s.beam.write(at(50, 10), 0x00, 216); s.beam.write(at(50, 14), 0x15, 0x01); return s.beam; };
    // read in the pixel's cycle: not there yet, and cleared with it
    const a = one();
    expect([a.readCollisions(at(101, 40), 0x1f), a.readCollisions(at(101, 50), 0x1f)]).toEqual([0, 0]);
    // in the cycle after: there
    const b = one();
    expect([b.readCollisions(at(101, 41), 0x1f), b.readCollisions(at(101, 50), 0x1f)]).toEqual([1, 0]);
    // in the cycle before: the pixel comes after the clear and stays
    const c = one();
    expect([c.readCollisions(at(101, 39), 0x1f), c.readCollisions(at(101, 50), 0x1f)]).toEqual([0, 1]);
    // $D01E the same way, and a read of one leaves the other
    const two = () => { const s = scene(); solid(s.ram); dot(s.ram); s.beam.write(at(50, 10), 0x00, 216); s.beam.write(at(50, 14), 0x02, 216); return s.beam; };
    const d = two();
    expect([d.readCollisions(at(101, 40), 0x1e), d.readCollisions(at(101, 50), 0x1e), d.readCollisions(at(101, 52), 0x1f)]).toEqual([0, 0, 3]);
    const e = two();
    expect([e.readCollisions(at(101, 41), 0x1e), e.readCollisions(at(101, 50), 0x1e)]).toEqual([3, 0]);
  });

  it('tells of a collision that began (its register was 0), once, with the cycle after its pixels; one that goes on begins anew after a read', () => {
    const s = scene();
    solid(s.ram); dot(s.ram);
    s.beam.write(at(50, 10), 0x00, 216); s.beam.write(at(50, 14), 0x15, 0x01);
    const got: number[][] = [], take = (flag: number, cycle: number) => { got.push([flag, cycle]); };
    s.beam.run(at(101, 40)); s.beam.collided(take);
    expect(got).toEqual([]);
    s.beam.run(at(101, 41)); s.beam.collided(take);
    expect(got).toEqual([[2, at(101, 41)]]);
    // not read: the next frame's pixel is no new collision
    s.beam.run(FRAME_CYCLES + at(200, 0)); s.beam.collided(take);
    expect(got.length).toBe(1);
    // read: the frame after's is
    expect(s.beam.readCollisions(FRAME_CYCLES + at(200, 0), 0x1f)).toBe(1);
    s.beam.run(2 * FRAME_CYCLES + at(200, 0)); s.beam.collided(take);
    expect(got).toEqual([[2, at(101, 41)], [2, 2 * FRAME_CYCLES + at(101, 41)]]);
    // two sprites: both flags, sprite and graphics, sprite and sprite
    const t = scene();
    solid(t.ram);
    t.beam.write(at(50, 10), 0x02, 100);
    const both: number[] = [];
    t.beam.run(FRAME_CYCLES); t.beam.collided(flag => { both.push(flag); });
    expect(both).toEqual([2, 4]);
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
  it('goes back from a pixel to the line and the cycle whose eight pixels it is one of (pixelBeam)', () => {
    expect(pixelBeam(32, 35)).toEqual({ line: 51, cycle: 16 });
    expect(pixelBeam(39, 35)).toEqual({ line: 51, cycle: 16 });
    expect(pixelBeam(40, 35)).toEqual({ line: 51, cycle: 17 });
    expect([pixelBeam(0, 0), pixelBeam(383, 271)]).toEqual([{ line: 16, cycle: 12 }, { line: 287, cycle: 59 }]);
    for (const b of [{ line: 100, cycle: 30 }, { line: 16, cycle: 12 }, { line: 287, cycle: 59 }]) { const p = beamPixel(b); expect(pixelBeam(p.x, p.y)).toEqual(b); }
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

  it('fetches a graphics byte in the mode $D011 had a cycle before: BMM written in a cycle counts from the fetch after the next', () => {
    // line 53 (RC 2 of row 0), bitmap mode written in cycle 33: column 19, fetched in 34, is still the character's
    // byte (its code, 20), shown as a bitmap's with the code's nibbles as colours (1 and 4); column 20 is the bitmap's
    // byte (the charset is where the bitmap is: character 20's byte, 20) under code 21
    const p = vicFrame(start(), [{ at: at(53, 33), reg: 0x11, value: 0x3b }], ram, color);
    const line = p.pixels.subarray((53 - 16) * 384, (54 - 16) * 384);
    expect([...line.subarray(32 + 19 * 8, 32 + 20 * 8)]).toEqual([4, 4, 4, 1, 4, 1, 4, 4]);
    expect([...line.subarray(32 + 20 * 8, 32 + 21 * 8)]).toEqual([5, 5, 5, 1, 5, 1, 5, 5]);
    // (column 18, fetched and shown before the write counts, is the text's: white on blue)
    expect([...line.subarray(32 + 17 * 8, 32 + 18 * 8)]).toEqual([6, 6, 6, 1, 6, 6, 1, 6]);
  });

  it('MCM written in the middle of a character: on, its bits are pairs from the cycle\'s fifth pixel; off, pairs for two pixels more, shown as bits', () => {
    // multicolour characters (colour 13) on line 53; $d022 red, $d023 cyan
    const mc = new Uint8Array(0x400).fill(13);
    const regs = () => { const r = start(); r[0x22] = 2; r[0x23] = 3; return r; };
    const cell = (writes: VicWrite[], col: number) => [...vicFrame(regs(), writes, ram, mc).pixels.subarray((53 - 16) * 384 + 32 + col * 8, (53 - 16) * 384 + 40 + col * 8)];
    // column 19 (character 20, %00010100) is drawn in cycle 35. Plain: 0 0 0 1 0 1 0 0 as light green on blue
    expect(cell([], 19)).toEqual([6, 6, 6, 13, 6, 13, 6, 6]);
    // in multicolour: the pairs 00 01 01 00
    expect(cell([{ at: at(53, 20), reg: 0x16, value: 0x18 }], 19)).toEqual([6, 6, 2, 2, 2, 2, 6, 6]);
    // on in cycle 35: four pixels as bits, then the pairs 01 and 00
    expect(cell([{ at: at(53, 35), reg: 0x16, value: 0x18 }], 19)).toEqual([6, 6, 6, 13, 2, 2, 6, 6]);
    // off in cycle 35: the pairs 00 01, then 01 taken as a pair and shown as a bit (its high bit clear: background),
    // then bits
    expect(cell([{ at: at(53, 20), reg: 0x16, value: 0x18 }, { at: at(53, 35), reg: 0x16, value: 0x08 }], 19)).toEqual([6, 6, 2, 2, 6, 6, 6, 6]);
  });

  it('a bad line made in the middle of a line shows from the fetch after the next: the cycle after the write is idle still', () => {
    // YSCROLL 7: lines 48-54 are idle. Written to 4 in cycle 30 of line 52, the line is a bad line from cycle 31, whose
    // graphics fetch is an idle one still (the VIC goes to its display state after it): column 16 is the background,
    // and the screen's first characters show from column 17 on, the three fetched before the VIC had the bus as $ff,
    // then characters 4 and 5 in columns 20 and 21. (A character earlier, Codeboys & Endians' pictures moved
    // sideways by such lines, VSP, stood a character to the left)
    const p = vicFrame(Object.assign(start(), { 0x11: 0x1f }), [{ at: at(52, 30), reg: 0x11, value: 0x1c }], ram, color);
    const line = p.pixels.subarray((52 - 16) * 384, (53 - 16) * 384);
    const column = (c: number) => [...line.subarray(32 + c * 8, 40 + c * 8)].map(v => v === 6 ? '.' : '#').join('');
    expect([column(15), column(16), column(17), column(19), column(20), column(21)]).toEqual(['........', '........', '########', '########', '.....#..', '.....#.#']);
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

describe('the graphics of a raster line (VicBeam.gfx, lineGfxOf, lineGfxText)', () => {
  // the text screen of vicFrame's tests: $0400, the characters at $2000 ($D018 $18), YSCROLL 3
  const ram = new Uint8Array(0x10000), color = new Uint8Array(0x400);
  ram.fill(0x20, 0x0400, 0x07e8); ram.fill(0xff, 0x3000, 0x303f); ram[0x07f8] = 0xc0;
  const regs = () => { const r = new Array(VIC_BANK + 1).fill(0); Object.assign(r, { 0x00: 100, 0x01: 100, 0x11: 0x1b, 0x15: 0x01, 0x16: 0x08, 0x18: 0x18, 0x20: 14, 0x21: 6, 0x27: 1 }); return r; };
  const at = (line: number, cycle: number) => line * 63 + cycle;
  /** a frame drawn from the start with the writes, and the next frame's start: the frame's lines */
  const frame = (writes: VicWrite[] = []) => {
    const b = new VicBeam({ ram, color, chars: null }, regs(), { clock: 0, line: 0, cycle: 0 });
    for (const w of writes) b.write(w.at, w.reg, w.value);
    b.run(at(312, 0));
    return { b, line: (L: number) => lineGfxOf(b.gfx(true), L) };
  };

  it('keeps each line of the frame: the border, the rows of the screen with VC and RC, the bad lines and where the screen was read', () => {
    const { line } = frame();
    expect(line(50)).toMatchObject({ border: true });
    expect(line(251)).toMatchObject({ border: true });
    expect(line(51)).toMatchObject({ border: false, display: true, bad: true, d011: 0x1b, d016: 0x08, d018: 0x18, bank: 0, vc: 0, rc: 0, screen: 0x0400, colours: 0, changed: 0 });
    expect(line(60)).toMatchObject({ bad: false, vc: 40, rc: 1, screen: 0x0428, colours: 40 });
    expect(line(250)).toMatchObject({ vc: 960, rc: 7, screen: 0x07c0 });
    // the sprite: Y 100, drawn on lines 101-121
    expect([100, 101, 121, 122].map(L => line(L)!.sprites)).toEqual([0, 1, 1, 0]);
    // (the frame being drawn has none yet; the copy's own go on by themselves)
    const { b } = frame();
    expect(lineGfxOf(b.gfx(false), 60)).toBe(null);
    const c = b.clone();
    c.run(at(312 + 100, 0));
    expect(lineGfxOf(c.gfx(false), 60)).toMatchObject({ vc: 40 });
    expect(lineGfxOf(b.gfx(false), 60)).toBe(null);
  });

  it('takes the registers at the line\'s first graphics fetch, and tells a write that changed the mode or the memory later in the line', () => {
    const { line } = frame([
      { at: at(100, 10), reg: 0x18, value: 0x1a }, { at: at(100, 30), reg: 0x18, value: 0x1c },
      { at: at(110, 20), reg: 0x16, value: 0x18 }, { at: at(120, 20), reg: 0x20, value: 1 }, { at: at(130, 20), reg: 0x18, value: 0x1d },
      { at: at(140, 54), reg: 0x11, value: 0x5b }, { at: at(150, 40), reg: VIC_BANK, value: 3 },
    ].sort((a, b) => a.at - b.at));
    // (written in cycle 10: before the fetch, the line's own; in cycle 30: a change)
    expect(line(100)).toMatchObject({ d018: 0x1a, changed: 30, changedReg: 0x18 });
    expect(line(101)).toMatchObject({ d018: 0x1c, changed: 0 });
    expect(line(110)).toMatchObject({ changed: 20, changedReg: 0x16 });
    // (a colour is not of the graphics' place; $D018's lowest bit is not used)
    expect(line(120)!.changed).toBe(0);
    expect(line(130)!.changed).toBe(0);
    // (ECM written after the line's fetches: the next line's)
    expect(line(140)).toMatchObject({ d011: 0x1b, changed: 0 });
    expect(line(141)!.d011).toBe(0x5b);
    expect(line(150)).toMatchObject({ bank: 0, changed: 40, changedReg: 0x40 });
    expect(line(151)!.bank).toBe(3);
  });

  it('says it in words: the border, idle state, each mode with its memory, the row, a change, the sprites, a line not drawn yet', () => {
    const g = (o: Partial<VicLineGfx>): VicLineGfx => ({ border: false, display: true, bad: false, d011: 0x1b, d016: 0x08, d018: 0x14, bank: 0, vc: 80, rc: 3, screen: 0x0450, colours: 80, changed: 0, changedReg: 0, sprites: 0, ...o });
    const say = (o: Partial<VicLineGfx>, L = 70) => lineGfxText(g(o), L);
    expect(say({ border: true }, 30)).toEqual(['Upper border: no graphics, the border\'s colour only']);
    expect(say({ border: true, d011: 0x0b, changed: 30, changedReg: 0x18 }, 100)).toEqual(['Lower border: no graphics, the border\'s colour only', 'the screen is off ($D011 bit 4 is 0)']);
    expect(say({})).toEqual(['Text', 'character row 2, pixel row 3', 'screen $0450-$0477, colour RAM $D850-$D877', 'characters $1000-$17FF (the character ROM: upper case)']);
    // (bank 3: the characters in RAM, $D000 of the VIC's 16 KB not the character ROM there)
    expect(say({ bank: 3, d018: 0x16, d016: 0x18, screen: 0xc450 })).toEqual(['Multicolour text', 'character row 2, pixel row 3', 'screen $C450-$C477, colour RAM $D850-$D877', 'characters $D800-$DFFF']);
    expect(say({ d011: 0x5b, d018: 0x18 })).toEqual(['Extended colour text', 'character row 2, pixel row 3', 'screen $0450-$0477, colour RAM $D850-$D877', 'characters $2000-$21FF']);
    expect(say({ d011: 0x3b, d018: 0x18 })).toEqual(['Bitmap', 'character row 2, pixel row 3', 'bitmap $2000-$3F3F: the line\'s bytes $2283, $228B … $23BB', 'screen $0450-$0477 (their colours)']);
    expect(say({ d011: 0x3b, d016: 0x18, d018: 0x10, bank: 2, screen: 0x8450 })).toEqual(['Multicolour bitmap', 'character row 2, pixel row 3', 'bitmap $8000-$9F3F (its $1000-$1FFF the character ROM): the line\'s bytes $8283, $828B … $83BB', 'screen $8450-$8477 (their colours), colour RAM $D850-$D877']);
    expect(say({ d011: 0x7b })[0]).toBe('Invalid mode (ECM with BMM or MCM): black');
    // (the row of the line buffer for characters, VC's for a bitmap; one not at a row's start)
    expect(say({ vc: 200, colours: 0, screen: 0x0400 }).slice(1, 3)).toEqual(['character row 0, pixel row 3', 'screen $0400-$0427, colour RAM $D800-$D827']);
    expect(say({ vc: 3, colours: 3, screen: 0x0403 })[1]).toBe('VC $003, not at a row\'s start, pixel row 3');
    expect(say({ display: false })).toEqual(['Idle state: no row of the screen, the byte at $3FFF in black']);
    expect(say({ display: false, d011: 0x5b, bank: 1 }, 260)).toEqual(['Border opened, idle state: no row of the screen, the byte at $79FF in black']);
    expect(say({ changed: 30, changedReg: 0x18, sprites: 0x81 }).slice(4)).toEqual(['$D018 written in cycle 30 changes the rest of the line', 'sprites 0, 7 drawn on it']);
    expect(say({ changed: 22, changedReg: 0x40, sprites: 4 }).slice(4)).toEqual(['$DD00 (the bank) written in cycle 22 changes the rest of the line', 'sprite 2 drawn on it']);
    expect(say({ ahead: true }).at(-1)).toBe('characters $1000-$17FF (the character ROM: upper case) (the beam is not there yet: as the C64 stands now)');
    expect(say({ border: true, before: true }, 300)).toEqual(['Lower border: no graphics, the border\'s colour only (the frame before)']);
  });
});
