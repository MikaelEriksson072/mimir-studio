/* Squares of the C64's screen that are watched (screen-watch.ts, spec 13.2g): a breakpoint on the picture. Checked in
 * the whole C64 with programs that draw as a game does: a digit printed on the screen, a character's picture changed,
 * a sprite over the square. */
import { describe, expect, it } from 'vitest';
import { AsmC64, PAL_CLOCK } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { breakMatches, breakRows, screenWatched, tidyBreakInfo } from '../src/break-list';
import { VIC_SCREEN } from '../src/c64/vicscreen';
import { findC64Roms } from '../src/node';
import { createProject, deserializeProject, serializeProject } from '../src/project';
import { ScreenWatch, screenCell, screenHitText, screenKey, screenSquareAt, screenSquareText, tidyScreenStops, toggleScreenStop, type ScreenHit } from '../src/screen-watch';
import type { ScreenStop } from '../src/types';

const roms = findC64Roms();
const sec = (s: number) => Math.round(s * PAL_CLOCK);
/** a third of a second, counted with X and Y */
const DELAY = `delay:
  ldy #0
d1:
  ldx #0
d2:
  dex
  bne d2
  dey
  bne d1
  rts
`;
/** the lives in $fb, their digit printed in the screen's top right corner three times a second, one less each time */
const LIVES = `* = $c000
start:
  lda #$39        // c000
  sta $fb         // c002
loop:
  lda $fb         // c004
  sta $0427       // c006: the digit, column 39 of row 0
  jsr delay       // c009
  dec $fb         // c00c
  jmp loop        // c00e
${DELAY}`;
const PRINT = 0xc006;
/** the square of column `col`, row `row` */
const cell = (col: number, row: number, on: ScreenStop['on'] = 'write'): ScreenStop => ({ x: 32 + 8 * col, y: 35 + 8 * row, on });
const CORNER = cell(39, 0);

/** on until a square stops the run or the C64's time is `until` */
function run(m: AsmC64, until: number): ScreenHit | null {
  m.screens.takeHit();
  m.runUntil(() => m.screens.hit != null || m.cycles >= until);
  return m.screens.takeHit();
}

describe('squares of the screen', () => {
  it('are the screen\'s characters, and the same grid on into the border', () => {
    expect(screenSquareAt(32, 35)).toEqual({ x: 32, y: 35 });
    expect(screenSquareAt(39.9, 42.9)).toEqual({ x: 32, y: 35 });
    expect(screenSquareAt(40, 43)).toEqual({ x: 40, y: 43 });
    expect(screenSquareAt(351, 234)).toEqual({ x: 344, y: 227 });
    // (the border: the grid goes on, kept inside the picture)
    expect(screenSquareAt(5, 20)).toEqual({ x: 0, y: 19 });
    expect(screenSquareAt(0, 0)).toEqual({ x: 0, y: 0 });
    expect(screenSquareAt(383, 271)).toEqual({ x: VIC_SCREEN.width - 8, y: VIC_SCREEN.height - 8 });
    expect(screenCell(CORNER)).toEqual({ col: 39, row: 0 });
    expect(screenCell(cell(0, 24))).toEqual({ col: 0, row: 24 });
    expect(screenCell({ x: 0, y: 19 })).toBe(null);
    expect(screenCell({ x: 33, y: 35 })).toBe(null);
    expect(screenSquareText(CORNER)).toBe('column 39, row 0');
    expect(screenSquareText({ x: 0, y: 19 })).toBe('pixel 0, 19 of the picture (the border)');
    expect(screenKey(CORNER)).toBe('s344-35');
  });

  it('are kept tidy: inside the picture, one for each place, by row then column', () => {
    const list = tidyScreenStops([cell(5, 3), cell(1, 3), cell(9, 0, 'drawn'), { x: 380, y: 0, on: 'write' }, { x: 1.5, y: 0, on: 'write' }, { x: 8, y: 8, on: 'x' as 'write' }, cell(5, 3, 'none')]);
    expect(list).toEqual([cell(9, 0, 'drawn'), cell(1, 3), cell(5, 3, 'none')]);
    // put in, changed, and taken away when it is there as it is
    expect(toggleScreenStop([], CORNER, 'write')).toEqual([CORNER]);
    expect(toggleScreenStop([CORNER], CORNER, 'drawn')).toEqual([{ ...CORNER, on: 'drawn' }]);
    expect(toggleScreenStop([CORNER], CORNER, 'write')).toEqual([]);
  });

  it('are rows of the list of breakpoints, with a name and a switch, and are kept in the project file', () => {
    const p = { ...createProject({ files: [] }), screenStops: [CORNER, cell(0, 0, 'none')], breakInfo: { 's344-35': { name: 'Lives', off: true }, 's32-35': { off: true }, 's8-8': { name: 'gone' } } };
    const rows = breakRows(p);
    expect(rows.map(r => [r.key, r.kind, r.x, r.y, r.shot, r.name, r.off])).toEqual([['s32-35', 'screen', 32, 35, 'none', '', false], ['s344-35', 'screen', 344, 35, 'write', 'Lives', true]]);
    expect(breakMatches(rows[1], 'lives screen column 39 off')).toBe(true);
    expect(breakMatches(rows[1], 'column 38')).toBe(false);
    expect(breakMatches(rows[0], 'watched')).toBe(true);
    // (a square that is gone takes its name with it)
    expect(tidyBreakInfo(p)).toEqual({ 's344-35': { name: 'Lives', off: true }, 's32-35': { off: true } });
    expect(screenWatched(p)).toEqual([{ ...cell(0, 0, 'none'), off: true }, { ...CORNER, off: true }]);
    const back = deserializeProject(JSON.parse(JSON.stringify(serializeProject(p))));
    expect(back.screenStops).toEqual([cell(0, 0, 'none'), CORNER]);
    expect(back.breakInfo).toEqual({ 's344-35': { name: 'Lives', off: true }, 's32-35': { off: true } });
    expect(deserializeProject(JSON.parse(JSON.stringify(serializeProject(createProject({ files: [] }))))).screenStops).toBeUndefined();
  });

  it('follow the bytes the VIC read for their pixels, and let go of those it no longer reads', () => {
    const ram = new Uint8Array(0x10000), color = new Uint8Array(1024), w = new ScreenWatch({ ram, color });
    expect(w.set([cell(1, 0)])).toBe(true);
    expect(w.set([cell(1, 0)])).toBe(false);
    expect([...w.lines].map((v, i) => (v ? i : -1)).filter(i => i >= 0)).toEqual([51, 52, 53, 54, 55, 56, 57, 58]);
    // the screen scrolled three pixels: two characters have pixels in the square
    w.read(51, 32 + 3, 0x3008, 0x0400, 0, false);
    w.read(51, 40 + 3, 0x3010, 0x0401, 1, false);
    w.read(51, 48 + 3, 0x3018, 0x0402, 2, false);
    w.read(50, 40, 0x3020, 0x0403, 3, false);
    w.read(52, 40, 0x2140, 0x0401, 1, true);
    w.read(53, 40, -1, -1, -1, false);
    expect(w.sources(screenKey(cell(1, 0))).map(s => [s.kind, s.at])).toEqual([['char', 0x0400], ['char', 0x0401], ['colour', 0xd800], ['colour', 0xd801], ['glyph', 0x3008], ['glyph', 0x3010], ['bitmap', 0x2140]]);
    // a write that leaves the value as it was is none; one that changes it is told with what it was
    ram[0x0401] = 0; color[1] = 0; w.after(0x1000);
    expect(w.hit).toBe(null);
    color[1] = 7; w.after(0x1234);
    expect(w.takeHit()).toMatchObject({ how: 'write', writes: [{ kind: 'colour', at: 0xd801, by: 0x1234, old: 0, value: 7 }] });
    // (RAM under the colour RAM's address is another byte)
    ram[0xd801] = 9; w.after(0x1000);
    expect(w.hit).toBe(null);
    // two frames on with nothing read: the bytes are no longer the square's
    const pic = new Uint8Array(VIC_SCREEN.width * VIC_SCREEN.height);
    w.frameDone(pic); w.frameDone(pic);
    expect(w.sources('s40-35').length).toBe(7);
    w.frameDone(pic);
    expect(w.sources('s40-35')).toEqual([]);
    ram[0x0401] = 5; w.after(0x1000);
    expect(w.hit).toBe(null);
  });

  it('say a stop in a sentence', () => {
    const name = (a: number) => `sub_c004+2 ($${a.toString(16)})`;
    expect(screenHitText({ key: 's344-35', stop: CORNER, how: 'write', writes: [{ kind: 'char', at: 0x0427, by: PRINT, old: 0x39, value: 0x38 }], sprites: [] }, name))
      .toBe('Stopped after sub_c004+2 ($c006) wrote $38 to $0427, the screen\'s byte of its character in the square at column 39, row 0: it was $39');
    expect(screenHitText({ key: 's344-35', stop: CORNER, how: 'drawn', writes: [{ kind: 'char', at: 0x0427, by: PRINT, old: 0x39, value: 0x38 }], sprites: [] }, name))
      .toBe('Stopped as the frame ended: the picture changed in the square at column 39, row 0. Written since the frame before: $0427 (the screen\'s byte of its character) by sub_c004+2 ($c006), $39 to $38');
    expect(screenHitText({ key: 's344-35', stop: CORNER, how: 'drawn', writes: [], sprites: [0, 3] }, name)).toContain('None of the bytes it is drawn from was written: sprites 0, 3 are drawn over it');
    expect(screenHitText({ key: 's344-35', stop: CORNER, how: 'drawn', writes: [], sprites: [] }, name)).toContain('a register of the VIC\'s, a sprite or the screen\'s scroll changed it');
  });
});

describe.skipIf(!roms)('a square of the screen in the whole C64', () => {
  const mk = (src: string) => { const c = checkAsm({ 'main.asm': src }, 'main.asm', 'kickass'); expect(c.problems).toEqual([]); return new AsmC64(c, { roms: roms!, disk: null, tape: null }); };

  it('stops the run after the instruction that prints in it, each time the digit changes', () => {
    const m = mk(LIVES);
    m.setScreenStops([CORNER]);
    // (the bytes it is drawn from are known at once: the screen's byte, its colour; the character's picture is the ROM's)
    expect(m.screens.sources('s344-35').map(s => [s.kind, s.at])).toEqual([['char', 0x0427], ['colour', 0xd827]]);
    const digits: number[] = [];
    let at = 0;
    for (let i = 0; i < 4; i++) {
      const h = run(m, sec(3));
      expect(h).toMatchObject({ key: 's344-35', how: 'write' });
      const w = h!.writes[0];
      expect([w.kind, w.at, w.by, w.old]).toEqual(['char', 0x0427, PRINT, i ? digits[i - 1] : 0x20]);
      // the run stands after the instruction that printed
      expect(m.at).toBe(PRINT);
      expect(m.cpu.pc).toBe(0xc009);
      digits.push(w.value);
      // (a third of a second between two digits: the change of the picture the write made stopped nothing)
      if (i > 1) { expect(m.cycles - at).toBeGreaterThan(sec(0.25)); expect(m.cycles - at).toBeLessThan(sec(0.45)); }
      at = m.cycles;
    }
    expect(digits).toEqual([0x39, 0x38, 0x37, 0x36]);
    expect(m.screens.seen.get('s344-35')).toMatchObject({ writes: 4, hits: 4, last: { by: PRINT, value: 0x36 } });
    expect(m.screens.seen.get('s344-35')!.changes).toBe(3);
  });

  it('stops as the frame ends in which its picture changed, and says who wrote', () => {
    const m = mk(LIVES);
    m.setScreenStops([{ ...CORNER, on: 'drawn' }]);
    let at = 0;
    for (let i = 0; i < 3; i++) {
      const h = run(m, sec(3));
      expect(h).toMatchObject({ how: 'drawn', sprites: [] });
      expect(h!.writes.map(w => [w.at, w.by, w.value])).toEqual([[0x0427, PRINT, 0x39 - i]]);
      // the frame has just ended: the beam is at the top again
      expect(m.m.vic.line).toBeLessThan(2);
      if (i) { expect(m.cycles - at).toBeGreaterThan(sec(0.25)); expect(m.cycles - at).toBeLessThan(sec(0.45)); }
      at = m.cycles;
    }
    expect(m.screens.seen.get('s344-35')).toMatchObject({ changes: 3, writes: 3, hits: 3 });
  });

  it('is followed and never stops when it is watched only, or switched off; another square is not its', () => {
    const m = mk(LIVES);
    m.setScreenStops([{ ...CORNER, on: 'none' }, cell(38, 0), { ...cell(39, 1), off: true }]);
    expect(m.screens.stopping).toBe(true);
    expect(run(m, sec(1))).toBe(null);
    const seen = m.screens.seen.get('s344-35')!;
    expect(seen.hits).toBe(0);
    expect(seen.writes).toBeGreaterThanOrEqual(3);
    expect(seen.changes).toBeGreaterThanOrEqual(3);
    expect(seen.last).toMatchObject({ by: PRINT, at: 0x0427 });
    expect(m.screens.seen.get('s336-35')).toBeUndefined();
    // switched off: followed, and no stop
    m.setScreenStops([{ ...CORNER, off: true }]);
    expect(m.screens.stopping).toBe(false);
    expect(run(m, sec(2))).toBe(null);
    expect(m.screens.seen.get('s344-35')!.writes).toBeGreaterThanOrEqual(5);
    // on again: it stops at the next digit
    m.setScreenStops([CORNER]);
    expect(run(m, sec(3))).toMatchObject({ how: 'write', writes: [{ by: PRINT }] });
  });

  it('finds the write to a character\'s picture, where the program has its own character set', () => {
    const m = mk(`* = $c000
start:
  lda #$1c        // c000: the characters at $3000
  sta $d018       // c002
  lda #1          // c005
  sta $0400       // c007
loop:
  jsr delay       // c00a
  inc $300b       // c00d: the fourth row of character 1
  jmp loop
${DELAY}`);
    m.setScreenStops([cell(0, 0)]);
    expect(run(m, sec(2))).toMatchObject({ how: 'write', writes: [{ kind: 'char', at: 0x0400, by: 0xc007, old: 0x20, value: 1 }] });
    // (the picture changes as the new character set is shown: that is the write's, already told)
    const h = run(m, sec(2));
    expect(h).toMatchObject({ how: 'write', writes: [{ kind: 'glyph', at: 0x300b, by: 0xc00d }] });
    expect(m.at).toBe(0xc00d);
    expect(m.screens.sources('s32-35').filter(s => s.kind === 'glyph').map(s => s.at)).toEqual([0x3008, 0x3009, 0x300a, 0x300b, 0x300c, 0x300d, 0x300e, 0x300f]);
  });

  it('stops as the frame ends when a sprite changed its picture, with none of its bytes written', () => {
    const m = mk(`* = $c000
start:
  ldx #62
  lda #$ff
fill:
  sta $0340,x
  dex
  bpl fill
  lda #$0d
  sta $07f8
  lda #24
  sta $d000
  lda #50
  sta $d001
  jsr delay
  lda #1
  sta $d015       // the sprite on, over the screen's top left corner
  jsr delay
  lda #0
  sta $d015
  jsr delay
hang:
  jmp hang
${DELAY}`);
    m.setScreenStops([cell(0, 0), cell(10, 10)]);
    const on = run(m, sec(3));
    expect(on).toMatchObject({ key: 's32-35', how: 'drawn', writes: [], sprites: [0] });
    expect(screenHitText(on!, a => `$${a.toString(16)}`)).toContain('sprite 0 is drawn over it');
    const off = run(m, sec(3));
    expect(off).toMatchObject({ key: 's32-35', how: 'drawn', writes: [], sprites: [] });
    expect(run(m, m.cycles + sec(1))).toBe(null);
    expect(m.screens.seen.get('s32-35')).toMatchObject({ changes: 2, writes: 0, hits: 2 });
    expect(m.screens.seen.get('s112-115')).toBeUndefined();
  });

  it('goes back in time with the machine: a step back over the print, and the same stop again', () => {
    const m = mk(LIVES);
    m.keepPast(true);
    m.setScreenStops([CORNER]);
    run(m, sec(3)); run(m, sec(3));
    const h = run(m, sec(3));
    expect(h).toMatchObject({ how: 'write', writes: [{ value: 0x37 }] });
    const n = m.m.icount;
    expect(m.screens.seen.get('s344-35')).toMatchObject({ writes: 3, hits: 3 });
    expect(m.stepBack(1)).toBe(1);
    // (the machine's squares are as they were then: set again as the debugger has them now)
    m.setScreenStops([CORNER]);
    expect(m.screens.hit).toBe(null);
    expect(m.cpu.pc).toBe(PRINT);
    expect(m.peek(0x0427)).toBe(0x38);
    expect(m.screens.seen.get('s344-35')).toMatchObject({ writes: 2, hits: 2 });
    m.step();
    expect(m.m.icount).toBe(n);
    expect(m.screens.takeHit()).toMatchObject({ how: 'write', writes: [{ by: PRINT, old: 0x38, value: 0x37 }] });
    expect(m.screens.seen.get('s344-35')).toMatchObject({ writes: 3, hits: 3 });
  });

  it('takes a byte set by hand as no write of the program\'s', () => {
    const m = mk(LIVES);
    m.setScreenStops([CORNER]);
    run(m, sec(3));
    m.poke(0x0427, 0x01);
    // (the picture changes by it, and stops nothing; the next print is the program's, from the value set by hand)
    const h = run(m, sec(3));
    expect(h).toMatchObject({ how: 'write', writes: [{ by: PRINT, old: 0x01, value: 0x38 }] });
  });
});
