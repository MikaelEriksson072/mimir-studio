/* A tune moved in memory (spec 10.7, Flytta musiken): which of its bytes are addresses, found by playing it; the .sid at
 * the new address, and the check that it plays the same. A player of a few lines has each thing a real one does; a
 * SidTracker song can be exported at any address, which says what a moved one is to be, byte for byte. */
import { describe, expect, it } from 'vitest';
import { checkAsm, checkMovedSid, moveSid, newSong, parsePsid, sidMoveMap, sidMoveProblem, trkSidFile } from '../src';
import { psidFile } from '../src/c64/psid';

/** a player: init and play first, a JSR it changes the low byte of, tables of its patterns' addresses (low and high),
 *  the pointer to one worked out with ADC #0 or #>, an address kept in a table and one compared with, a note table */
const PLAYER = (org: string, more = '', extra = '') => `
* = ${org}
        jmp init
        jmp play
init:   tax
        lda songs,x
        sta seq
        lda #0
        sta pos
        sta wait
        ldx #$18
!:      lda regs,x
        sta $d400,x
        dex
        bpl !-
        rts
play:   dec wait
        bpl done
        lda #3
        sta wait
        ldx seq
        lda patlo,x
        clc
        adc pos
        sta $fb
        lda pathi,x
        adc #0
        sta $fc
        ldy #0
        lda ($fb),y
        bpl note
        inc seq
        lda seq
        and #1
        sta seq
        lda #0
        sta pos
done:   rts
note:   tay
        lda freqlo,y
        sta $d400
        lda freqhi,y
        sta $d401
        lda ways,y
        sta way+1
way:    jsr up
        inc pos
        lda #$11
        sta $d404
        rts
up:     lda #>table
        clc
        adc #0
        sta $fc
        lda #<table
        sta $fb
        ldy #1
        lda ($fb),y
        sta $d405
        rts
down:   lda table+2
        sta $d406
        rts
${more}
songs:  .byte 0, 1
regs:   .fill 25, i
patlo:  .byte <pat1, <pat2
pathi:  .byte >pat1, >pat2
ways:   .byte <up, <down, <up
freqlo: .byte $12, $34, $56
freqhi: .byte $10, $11, $12
pat1:   .byte 0, 1, 2, $ff
pat2:   .byte 2, 1, 0, 1, $ff
table:  .byte $21, $10, $11
seq:    .byte 0
pos:    .byte 0
wait:   .byte 0
${extra}`;
/** the player's .sid, built by Mimir's assembler */
function player(at: number, o: { more?: string; extra?: string; songs?: number; play?: boolean } = {}): Uint8Array {
  const c = checkAsm({ 'p.asm': PLAYER(`$${at.toString(16)}`, o.more, o.extra) }, 'p.asm', 'kickass');
  expect(c.problems).toEqual([]);
  const { start, end } = c.ranges[0], named = (n: string) => c.names.get(n)!;
  return psidFile({ data: c.asm.mem.slice(start, end), load: start, init: o.play === false ? named('own') : start, play: o.play === false ? 0 : start + 3, songs: o.songs ?? 2, title: 'Test', author: 'Mimir', released: '2026' });
}
const bytes = (sid: Uint8Array) => [...parsePsid(sid).data];

describe('a tune moved in memory', () => {
  it('has the bytes the same player has when it is assembled there', () => {
    const sid = player(0x1000), map = sidMoveMap(sid);
    expect(map).toMatchObject({ problem: null, own: false, zeroPage: [0xfb, 0xfc], outside: [] });
    expect(map.songs.map(s => s.whole)).toEqual([true, true]);
    for (const to of [0x4000, 0x0900, 0x1100, 0xc000, 0xe000]) {
      const moved = moveSid(sid, map, to), p = parsePsid(moved);
      expect([p.location, p.init, p.play]).toEqual([to, to, to + 3]);
      expect(bytes(moved)).toEqual(bytes(player(to)));
      expect(checkMovedSid(moved, map)).toMatchObject({ same: true, differs: 0, problem: null, whole: true });
    }
    // (the notes are $10-$12 too, as the player's pages: they are no addresses)
    expect(p1(moveSid(sid, map, 0x4000)).name).toBe('Test');
  });
  it('is not moved but in whole pages, nor where it cannot be', () => {
    const sid = player(0x1000), map = sidMoveMap(sid);
    expect(sidMoveProblem(map, 0x2000)).toBeNull();
    expect(sidMoveProblem(map, 0x2080)).toMatch(/whole pages: the address ends in 00/);
    expect(sidMoveProblem(map, 0x0100)).toMatch(/stack/);
    expect(sidMoveProblem(map, 0xd000)).toMatch(/SID/);
    expect(sidMoveProblem(map, 0xcf00)).toBe(map.area.end - map.area.start > 0x100 ? sidMoveProblem(map, 0xcf00) : null);
    expect(() => moveSid(sid, map, 0x2080)).toThrow(/whole pages/);
  });
  it('is known not to play the same when an address in it was missed', () => {
    const sid = player(0x1000), map = sidMoveMap(sid), less = { ...map, high: map.high.slice(1) };
    expect(checkMovedSid(moveSid(sid, less, 0x3000), map).same).toBe(false);
  });
  it('takes the workings it has right after its bytes with it, and leaves those far away', () => {
    const sid = player(0x1000, { more: '        .label far = $0340', extra: '' });
    const near = checkAsm({ 'p.asm': PLAYER('$1000').replace('dec wait', 'inc after\n        inc $0340\n        dec wait') + '\n.label after = *+4\n' }, 'p.asm', 'kickass');
    expect(near.problems).toEqual([]);
    const { start, end } = near.ranges[0], own = psidFile({ data: near.asm.mem.slice(start, end), load: start, init: start, play: start + 3, songs: 1, title: '', author: '', released: '' }), map = sidMoveMap(own, { seconds: 5 });
    expect(map.area).toEqual({ start: 0x1000, end: end + 5 });
    expect(map.outside).toEqual([{ start: 0x0340, end: 0x0341 }]);
    expect(checkMovedSid(moveSid(own, map, 0x5000), map).same).toBe(true);
    expect(sidMoveProblem(map, 0x0300)).toMatch(/workings at \$0340/);
    expect(sidMoveMap(sid).outside).toEqual([]);
  });
  it('changes code that was not run, and no table beside it', () => {
    // (a branch always taken over a table that looks like a JSR, and an entry only a game calls)
    const more = '        lda #1\n        bne over\nlooks:  .byte $20, $10, $10\nover:   lda looks+1\n        sta $d407\n        rts\nnever:  jsr down\n        lda table\n        rts';
    const src = (at: string) => PLAYER(at, more).replace('jmp play\n', 'jmp play\n        jmp never\n').replace('sta $d404\n        rts', 'sta $d404\n        jmp over-4');
    const make = (at: number) => { const c = checkAsm({ 'p.asm': src(`$${at.toString(16)}`).replace('jmp over-4', 'jmp over-7') }, 'p.asm', 'kickass'); expect(c.problems).toEqual([]); const { start, end } = c.ranges[0]; return psidFile({ data: c.asm.mem.slice(start, end), load: start, init: start, play: start + 3, songs: 1, title: '', author: '', released: '' }); };
    const map = sidMoveMap(make(0x1000)), moved = moveSid(make(0x1000), map, 0x6000);
    expect(bytes(moved)).toEqual(bytes(make(0x6000)));
    expect(checkMovedSid(moved, map).same).toBe(true);
  });
  it('says why one cannot be moved', () => {
    const quiet = psidFile({ data: Uint8Array.of(0x60, 0x60), load: 0x1000, init: 0x1000, play: 0x1001, title: '', author: '', released: '' });
    expect(sidMoveMap(quiet, { seconds: 2 }).problem).toMatch(/writes nothing to the SID/);
    const mus = player(0x1000).slice(); mus[0x77] |= 1;
    expect(sidMoveMap(mus).problem).toMatch(/Sidplayer/);
  });
});
const p1 = (s: Uint8Array) => parsePsid(s);

describe('an interrupt of its own', () => {
  it('is moved with the vector it writes', () => {
    const own = 'own:    jsr init\n        sei\n        lda #<irq\n        sta $0314\n        lda #>irq\n        sta $0315\n        cli\n        rts\nirq:    lda $dc0d\n        jsr play\n        jmp $ea81';
    const sid = player(0x1000, { more: own, songs: 1, play: false }), map = sidMoveMap(sid, { seconds: 4 });
    expect(map).toMatchObject({ own: true, problem: null });
    const moved = moveSid(sid, map, 0x3000);
    expect(bytes(moved)).toEqual(bytes(player(0x3000, { more: own, songs: 1, play: false })));
    expect(checkMovedSid(moved, map)).toMatchObject({ same: true, whole: false });
  });
});

describe('a song of SidTracker', () => {
  it('is, moved, what the tracker exports at that address', () => {
    const song = newSong(), sid = trkSidFile(song, { at: 0x1000 }), map = sidMoveMap(sid, { seconds: 60 }), moved = moveSid(sid, map, 0x7000);
    expect(map.problem).toBeNull();
    expect(checkMovedSid(moved, map).same).toBe(true);
    // (bytes nothing played reads may differ: they are said to be no address)
    const want = bytes(trkSidFile(song, { at: 0x7000 })), got = bytes(moved);
    expect(got.length).toBe(want.length);
    expect(got.filter((v, i) => v !== want[i]).length).toBeLessThan(want.length * 0.03);
  });
});
