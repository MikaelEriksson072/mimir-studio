/* Cheats (spec 13.2d): the search of the memory, the writes of a run, the code read as code, the recipes and the scan,
 * on a small game run in Mimir's 6510. */
import { describe, expect, it } from 'vitest';
import { analyze, asmMachineMemory, createProject, deserializeProject, reasmDebugProgram, reasmMachine, serializeProject, type Cheat, type ScriptMachine } from '../src';
import { CHEAT_OP, CheatSearch, CheatWrites, cheatBasic, cheatCode, cheatFreezes, cheatHitBytes, cheatHitHi, cheatHitLo, cheatHitNumber, cheatHitPokes, cheatHitValue, cheatKeep, cheatKeep16, cheatName, cheatOffers, cheatRegDead, cheatRevert, cheatRuns, cheatsApply, cheatScan, cheatStartValue, cheatState, cheatsText, cheatWriters } from '../src';
import { fromSource } from './helpers/programs';

const STUB = '.pc = $0801\n.byte $0b, $08, $0a, $00, $9e, $32, $30, $36, $31, $00, $00, $00\n';
const LIVES = 0x0a00, TIMER = 0x0a01, AMMO = 0x0a02, ENERGY = 0xfb, SHIELD = 0xfc;
/** A game as games are written: three lives shown as a digit on the screen, energy in BCD-like steps taken off with
 *  SBC, ammunition counted with DEX, a shield counted with DEC and BPL, a loop's count, and a collision read. Every
 *  eight rounds the energy goes down; out of energy a life is lost; out of lives it stops. */
const GAME = fromSource('game.prg', `${STUB}.label lives = $0a00
.label timer = $0a01
.label ammo = $0a02
.label energy = $fb
.label shield = $fc
.pc = $080d
start:  lda #$03
        sta lives
        lda #$63
        sta energy
        lda #$05
        sta ammo
        sta shield
        lda #$00
        sta timer
main:   lda lives
        ora #$30
        sta $0400
        ldy #$04
wait:   dey
        sty $0a03
        dec $0a04
        bne wait
        inc timer
        lda timer
        and #$07
        bne main
        ldx ammo
        dex
        stx ammo
        dec shield
        bpl hit
        lda #$05
        sta shield
hit:    lda energy
        sec
        sbc #$21
        sta energy
        bcs main
        lda #$63
        sta energy
        dec lives
        bne main
        lda $d01e
        and #$01
        beq over
        ldx $d01f
over:   jmp over
`);

const find = (bytes: number[]): number => {
  const b = GAME.bytes;
  for (let i = 0; i + bytes.length <= b.length; i++) if (bytes.every((v, j) => b[i + j] === v)) return GAME.load + i;
  throw new Error('not in the game');
};
const DEC_LIVES = find([0xce, 0x00, 0x0a]), DEC_SHIELD = find([0xc6, 0xfc]), SBC = find([0xe9, 0x21]), DEX = find([0xca, 0x8e, 0x02, 0x0a]), MAIN = find([0xad, 0x00, 0x0a, 0x09, 0x30]);
const INIT_LIVES = find([0xa9, 0x03, 0x8d, 0x00, 0x0a]), COLL = find([0xad, 0x1e, 0xd0]), COLL_X = find([0xae, 0x1f, 0xd0]), LOOP_DEC = find([0xce, 0x04, 0x0a]);

function machine(): ScriptMachine {
  const p = reasmDebugProgram(analyze(createProject({ name: 'game', files: [GAME] })), {});
  if ('problem' in p) throw new Error(p.problem);
  return reasmMachine(p);
}
/** on until the byte at `a` is `v` (at most `most` instructions) */
const until = (m: ScriptMachine, a: number, v: number, most = 2_000_000, tap?: () => void) => { for (let i = 0; i < most && !m.end && m.peek(a) !== v; i++) { tap?.(); m.step(); } expect(m.peek(a)).toBe(v); };
const run = (m: ScriptMachine, n: number) => { for (let i = 0; i < n && !m.end; i++) m.step(); };
const codeOf = (m: ScriptMachine) => {
  const cover = m.cover!, seeds: number[] = [];
  for (let a = 0; a < 0x10000; a++) if (cover[a]) seeds.push(a);
  return cheatCode(a => m.peek(a), seeds);
};

describe('the search of the memory', () => {
  it('follows the number shown down to the byte that holds it, and its digit on the screen', () => {
    const m = machine(), s = new CheatSearch();
    expect(s.started).toBe(false);
    expect(s.problem({ how: 'down' })).toMatch(/compares with the search before/);
    expect(s.search(asmMachineMemory(m), { how: 'down' })).toMatch(/compares/);
    expect(s.problem({ how: 'shown', value: 300 })).toMatch(/0 to 255/);
    until(m, 0x0400, 0x33);
    const first = s.search(asmMachineMemory(m), { how: 'shown', value: 3 });
    expect(typeof first).toBe('number');
    expect(s.has(LIVES)).toBe(true);
    expect(s.has(0x0400)).toBe(true);
    until(m, LIVES, 2); until(m, 0x0400, 0x32);
    s.search(asmMachineMemory(m), { how: 'shown', value: 2 });
    until(m, LIVES, 1); until(m, 0x0400, 0x31);
    const left = s.search(asmMachineMemory(m), { how: 'shown', value: 1 });
    expect(left).toBe(2);
    expect(s.list()).toEqual([{ addr: 0x0400, was: 0x31, first: 0x33, rel: 'as its digit' }, { addr: LIVES, was: 1, first: 3, rel: 'as shown' }]);
    expect(s.steps.map(x => x.left)).toEqual([first, s.steps[1].left, 2]);
    // a byte that fitted as one less first is not kept by fitting as shown later
    const t = new CheatSearch(0x0a00, 0x0a10), mem = new Uint8Array(0x10000);
    mem[0x0a00] = 2; mem[0x0a05] = 3;
    expect(t.search(mem, { how: 'shown', value: 3 })).toBe(2);
    expect(t.list().map(h => h.rel)).toEqual(['one less than shown', 'as shown']);
    mem[0x0a00] = 2; mem[0x0a05] = 2;
    expect(t.search(mem, { how: 'shown', value: 2 })).toBe(1);
    expect(t.list()[0].addr).toBe(0x0a05);
    // taken back
    expect(t.canUndo).toBe(true);
    expect(t.undo()).toBe(true);
    expect(t.count).toBe(2);
    expect(t.undo()).toBe(true);
    expect(t.started).toBe(false);
    expect(t.count).toBe(0x10);
  });

  it('finds what is not shown as a number by how it changes', () => {
    const m = machine(), s = new CheatSearch();
    until(m, ENERGY, 0x63);
    expect(s.search(asmMachineMemory(m), { how: 'any' })).toBe(0x10000);
    until(m, ENERGY, 0x42);
    s.search(asmMachineMemory(m), { how: 'down' });
    expect(s.has(ENERGY)).toBe(true);
    expect(s.has(LIVES)).toBe(false);
    run(m, 3);
    s.search(asmMachineMemory(m), { how: 'same' });
    until(m, ENERGY, 0x21);
    s.search(asmMachineMemory(m), { how: 'downBy', value: 0x21 });
    expect(s.list().map(h => h.addr)).toEqual([ENERGY]);
    s.drop(ENERGY);
    expect(s.count).toBe(0);
    // in BCD
    const t = new CheatSearch(), mem = new Uint8Array(0x10000);
    mem[0x1000] = 0x42; mem[0x1001] = 42;
    expect(t.search(mem, { how: 'shown', value: 42 })).toBe(2);
    expect(t.list().map(h => h.rel)).toEqual(['in BCD', 'as shown']);
    mem[0x1000] = 0x39; mem[0x1001] = 39;
    expect(t.search(mem, { how: 'shown', value: 39 })).toBe(2);
    expect(t.search(mem, { how: 'above', value: 0x30 })).toBe(1);
    expect(t.search(mem, { how: 'is', value: 0x39 })).toBe(1);
    expect(t.search(mem, { how: 'not', value: 0x39 })).toBe(0);
  });

  /** Values of two bytes: money (1000, the low byte first) that 100 is taken from with SBC #100 and SBC #0, a score in
   *  BCD with the high byte first that 125 is added to, and a time (300) counted down with DEC of both bytes. A buy
   *  every sixteenth tick; out of money it stops. */
  const MONEY = 0x0a10, SCORE = 0x0a20, TIME = 0x0a30;
  const WIDE = fromSource('wide.prg', `${STUB}.label money = $0a10
.label score = $0a20
.label time = $0a30
.pc = $080d
start:  lda #$e8
        sta money
        lda #$03
        sta money+1
        lda #$00
        sta score
        sta score+1
        lda #$2c
        sta time
        lda #$01
        sta time+1
main:   lda time
        bne tick
        dec time+1
tick:   dec time
        lda time
        and #$0f
        bne main
        sec
        lda money
        sbc #$64
        sta money
        lda money+1
        sbc #$00
        sta money+1
        sed
        clc
        lda score+1
        adc #$25
        sta score+1
        lda score
        adc #$01
        sta score
        cld
        lda money
        ora money+1
        bne main
over:   jmp over
`);
  const wide = (): ScriptMachine => {
    const p = reasmDebugProgram(analyze(createProject({ name: 'wide', files: [WIDE] })), {});
    if ('problem' in p) throw new Error(p.problem);
    return reasmMachine(p);
  };
  const at = (bytes: number[]): number => {
    const b = WIDE.bytes;
    for (let i = 0; i + bytes.length <= b.length; i++) if (bytes.every((v, j) => b[i + j] === v)) return WIDE.load + i;
    throw new Error('not in the program');
  };
  const word = (m: ScriptMachine, a: number) => m.peek(a) | (m.peek(a + 1) << 8);
  /** on until the two bytes at `a` are `v`, the low byte first */
  const untilWord = (m: ScriptMachine, a: number, v: number) => { for (let i = 0; i < 2_000_000 && !m.end && word(m, a) !== v; i++) m.step(); expect(word(m, a)).toBe(v); };

  it('follows a number of two bytes: the low byte first, and BCD with the high byte first', () => {
    const m = wide(), s = new CheatSearch(0, 0x10000, 2);
    expect(s.size).toBe(2);
    expect(s.count).toBe(0xffff);
    expect(s.problem({ how: 'shown', value: 70000 })).toMatch(/0 to 65535/);
    expect(s.problem({ how: 'shown', value: 1000 })).toBeNull();
    expect(new CheatSearch().problem({ how: 'shown', value: 1000 })).toMatch(/0 to 255/);
    untilWord(m, TIME, 300);
    expect(typeof s.search(asmMachineMemory(m), { how: 'shown', value: 1000 })).toBe('number');
    expect(s.has(MONEY)).toBe(true);
    untilWord(m, MONEY, 900);
    s.search(asmMachineMemory(m), { how: 'shown', value: 900 });
    untilWord(m, MONEY, 800);
    expect(s.search(asmMachineMemory(m), { how: 'shown', value: 800 })).toBe(1);
    const [hit] = s.list();
    expect(hit).toEqual({ addr: MONEY, size: 2, was: 800, first: 1000, rel: 'low byte first' });
    expect(cheatHitBytes(hit)).toEqual([MONEY, MONEY + 1]);
    expect([cheatHitLo(hit), cheatHitHi(hit)]).toEqual([MONEY, MONEY + 1]);
    expect(cheatHitValue(hit, a => m.peek(a))).toBe(800);
    expect(cheatHitPokes(hit, 9999)).toEqual([{ at: MONEY, value: 0x0f }, { at: MONEY + 1, value: 0x27 }]);
    expect(cheatHitBytes({ addr: LIVES })).toEqual([LIVES]);
    expect(cheatHitPokes({ addr: LIVES }, 3)).toEqual([{ at: LIVES, value: 3 }]);
    // taken down by 100, in binary (a pair that is not BCD is not followed as BCD)
    untilWord(m, MONEY, 700);
    expect(s.search(asmMachineMemory(m), { how: 'downBy', value: 100 })).toBe(1);
    expect(s.undo()).toBe(true);
    expect(s.search(asmMachineMemory(m), { how: 'upBy', value: 100 })).toBe(0);

    // the score: 0375 after three buys, as the bytes $03 $75
    const n = wide(), t = new CheatSearch(0, 0x10000, 2), peek = (a: number) => n.peek(a);
    untilWord(n, MONEY, 800);
    for (let i = 0; i < 100_000 && n.peek(SCORE) !== 0x02; i++) n.step();
    t.search(asmMachineMemory(n), { how: 'shown', value: 250 });
    expect(t.has(SCORE)).toBe(true);
    for (let i = 0; i < 100_000 && n.peek(SCORE) !== 0x03; i++) n.step();
    expect(t.search(asmMachineMemory(n), { how: 'shown', value: 375 })).toBe(1);
    const [score] = t.list();
    expect(score).toEqual({ addr: SCORE, size: 2, hiFirst: true, bcd: true, was: 0x0375, first: 0x0250, rel: 'high byte first, in BCD' });
    expect(cheatHitNumber(score, score.was)).toBe(375);
    expect(cheatHitNumber(score, 0x03a5)).toBe(-1);
    expect([cheatHitLo(score), cheatHitHi(score)]).toEqual([SCORE + 1, SCORE]);
    expect(cheatHitValue(score, peek)).toBe(0x0375);
    expect(cheatHitPokes(score, 0x9999)).toEqual([{ at: SCORE, value: 0x99 }, { at: SCORE + 1, value: 0x99 }]);
    expect(cheatHitPokes(score, 0x0125)).toEqual([{ at: SCORE, value: 0x01 }, { at: SCORE + 1, value: 0x25 }]);
    // 125 more, counted in BCD: $0375 to $0500
    for (let i = 0; i < 100_000 && n.peek(SCORE) !== 0x05; i++) n.step();
    expect(t.search(asmMachineMemory(n), { how: 'upBy', value: 125 })).toBe(1);
    expect(t.list()[0].was).toBe(0x0500);
    // a number below 10 is the same in binary and in BCD, and one with both bytes alike in either order
    const u = new CheatSearch(0x1000, 0x1010, 2), mem = new Uint8Array(0x10000);
    expect(u.count).toBe(0x0f);
    mem[0x1002] = 7; mem[0x1009] = 7; mem[0x100c] = 1; mem[0x100d] = 1;
    expect(u.search(mem, { how: 'shown', value: 7 })).toBe(4);
    expect(u.list().map(h => [h.addr, h.rel, h.hiFirst ?? false, h.bcd ?? false])).toEqual([[0x1001, 'high byte first', true, false], [0x1002, 'low byte first', false, false], [0x1008, 'high byte first', true, false], [0x1009, 'low byte first', false, false]]);
    const v = new CheatSearch(0x1000, 0x1010, 2);
    expect(v.search(mem, { how: 'is', value: 0x0101 })).toBe(1);
    expect(v.list()).toEqual([{ addr: 0x100c, size: 2, was: 0x0101, first: 0x0101, rel: 'low or high byte first' }]);
    // the last byte of the range is no pair's first
    const e = new CheatSearch(0xfff0, 0x10000, 2), top = new Uint8Array(0x10000);
    top[0xffff] = 5;
    expect(e.search(top, { how: 'above', value: 0 })).toBe(1);
    expect(e.list()[0].addr).toBe(0xfffe);
  });

  it('follows two bytes past the borrow, where the low byte goes up as the value goes down', () => {
    const m = wide(), s = new CheatSearch(0, 0x10000, 2), one = new CheatSearch();
    untilWord(m, TIME, 0x0105);
    expect(s.search(asmMachineMemory(m), { how: 'any' })).toBe(0xffff);
    one.search(asmMachineMemory(m), { how: 'any' });
    untilWord(m, TIME, 0x00fe);
    s.search(asmMachineMemory(m), { how: 'down' });
    one.search(asmMachineMemory(m), { how: 'down' });
    // (a search for bytes loses it here: its low byte went from $05 to $fe)
    expect(one.has(TIME)).toBe(false);
    expect(s.has(TIME)).toBe(true);
    const near = () => s.list(0x10000).filter(h => h.addr >= 0x0a2f && h.addr <= 0x0a31).map(h => [h.addr, h.rel, h.was]);
    // the pair after it is its high byte and a 0: lower in both orders. The one before it went up
    expect(near()).toEqual([[TIME, 'low byte first', 0x00fe], [TIME + 1, 'low or high byte first', 0]]);
    untilWord(m, TIME, 0x00f0);
    s.search(asmMachineMemory(m), { how: 'downBy', value: 14 });
    expect(near()).toEqual([[TIME, 'low byte first', 0x00f0]]);
    s.search(asmMachineMemory(m), { how: 'same' });
    s.search(asmMachineMemory(m), { how: 'below', value: 0x0100 });
    expect(s.has(TIME)).toBe(true);
    s.drop(TIME);
    expect(s.has(TIME)).toBe(false);
  });

  it('holds a value of two bytes by what counts it down, and leaves what sets its high byte', () => {
    const m = wide(), peek = (a: number) => m.peek(a), poke = (a: number, v: number) => m.poke(a, v);
    untilWord(m, MONEY, 900);
    const cover = m.cover!, seeds: number[] = [];
    for (let a = 0; a < 0x10000; a++) if (cover[a]) seeds.push(a);
    const code = cheatCode(peek, seeds);
    // money: the SBC #100 of the low byte becomes #0, and the borrow's SBC #0 and the stores are left
    const SBC_LO = at([0xe9, 0x64]), DEC_HI = at([0xce, 0x31, 0x0a]), DEC_LO = at([0xce, 0x30, 0x0a]);
    const money = cheatKeep16(peek, code, MONEY, MONEY + 1)!;
    expect(money.pokes).toEqual([{ at: SBC_LO + 1, value: 0, was: 0x64 }]);
    expect(money.how).toBe(`$${SBC_LO.toString(16).padStart(4, '0')}: sbc #$00`);
    // (as a byte of its own, the high one has the store after the borrow taken away: nothing a pair needs)
    expect(cheatKeep(peek, code, MONEY + 1)!.pokes.map(p => p.value)).toEqual([0xea, 0xea, 0xea]);
    // the time: the DEC of each byte
    const time = cheatKeep16(peek, code, TIME, TIME + 1)!;
    expect(time.pokes.map(p => [p.at, p.value])).toEqual([DEC_HI, DEC_HI + 1, DEC_HI + 2, DEC_LO, DEC_LO + 1, DEC_LO + 2].map(a => [a, 0xea]));
    expect(cheatsApply([{ id: 'c1', name: 'Unlimited money', pokes: money.pokes }], peek, poke)).toBe(1);
    // (without it the money is gone when the time is $0090, and the program stops)
    untilWord(m, TIME, 0x0020);
    expect(word(m, MONEY)).toBe(900);
    // nothing known of either byte: no cheat
    expect(cheatKeep16(peek, code, 0x0b00, 0x0b01)).toBeNull();
  });
});

describe('the code that writes a byte', () => {
  it('is seen in the run, and read from the code', () => {
    const m = machine(), w = new CheatWrites(), peek = (a: number) => m.peek(a);
    w.watch([LIVES, ENERGY]);
    expect(w.watches(LIVES)).toBe(true);
    until(m, LIVES, 2, 2_000_000, () => w.note(peek, m.cpu));
    const seen = w.of(LIVES);
    expect(seen.map(x => x.pc).sort((a, b) => a - b)).toEqual([INIT_LIVES + 2, DEC_LIVES]);
    expect(seen.find(x => x.pc === DEC_LIVES)!.n).toBe(1);
    expect(w.of(ENERGY).some(x => x.pc === SBC + 2)).toBe(true);
    const code = codeOf(m);
    expect(code[DEC_LIVES]).toBe(CHEAT_OP);
    // (what did not run yet is read by following the code: the collision reads after the last life)
    expect(code[COLL]).toBe(CHEAT_OP);
    expect(code[COLL_X]).toBe(CHEAT_OP);
    const writers = cheatWriters(peek, code, LIVES, seen);
    expect(writers.map(x => [x.pc, x.kind, x.indexed])).toEqual([[INIT_LIVES + 2, 'store', false], [DEC_LIVES, 'dec', false]].sort((a, b) => (seen.find(s => s.pc === b[0])!.n - seen.find(s => s.pc === a[0])!.n) || (a[0] as number) - (b[0] as number)));
    expect(writers.find(x => x.pc === DEC_LIVES)!.text).toBe('dec $0a00');
    // watched no longer: what was seen of it goes
    w.watch([ENERGY]);
    expect(w.of(LIVES)).toEqual([]);
  });

  it('gets a recipe that keeps the flags the code after it reads', () => {
    const m = machine(), peek = (a: number) => m.peek(a);
    until(m, LIVES, 2);
    const code = codeOf(m);
    // dec lives / bne: a load, the zero flag the value's; A is loaded again on both ways on
    expect(cheatRegDead(peek, DEC_LIVES + 3, 'a')).toBe(true);
    expect(cheatRegDead(peek, MAIN + 3, 'a')).toBe(false);
    const lives = cheatOffers(peek, code, DEC_LIVES);
    expect(lives[0]).toMatchObject({ kind: 'keep', sure: 2, pokes: [{ at: DEC_LIVES, value: 0xad, was: 0xce }], text: 'lda $0a00' });
    expect(lives[lives.length - 1]).toMatchObject({ sure: 1, pokes: [{ at: DEC_LIVES, value: 0xea }, { at: DEC_LIVES + 1, value: 0xea }, { at: DEC_LIVES + 2, value: 0xea }] });
    // dec shield / bpl: BIT, the sign flag the value's
    expect(cheatOffers(peek, code, DEC_SHIELD)[0]).toMatchObject({ sure: 2, pokes: [{ at: DEC_SHIELD, value: 0x24, was: 0xc6 }], text: 'bit $fc' });
    // sbc #$21 / sta energy: #0
    const energy = cheatOffers(peek, code, SBC + 2);
    expect(energy[0]).toMatchObject({ kind: 'keep', sure: 2, at: SBC, pokes: [{ at: SBC + 1, value: 0, was: 0x21 }], text: 'sbc #$00' });
    expect(energy[1]).toMatchObject({ title: 'Never written here', sure: 1 });
    // dex / stx ammo: the DEX as a NOP
    expect(cheatOffers(peek, code, DEX + 1)[0]).toMatchObject({ kind: 'keep', at: DEX, pokes: [{ at: DEX, value: 0xea, was: 0xca }] });
    // lda #3 / sta lives: another value to start with, and the store itself
    const init = cheatOffers(peek, code, INIT_LIVES + 2);
    expect(init[0]).toMatchObject({ kind: 'start', pokes: [{ at: INIT_LIVES + 1, value: 9, was: 3 }], title: 'Starts at 9 in place of 3' });
    expect(init[1]).toMatchObject({ kind: 'keep', title: 'Never written here' });
    expect(cheatStartValue(0x63)).toBe(0x99);
    expect(cheatStartValue(0xa0)).toBe(0xff);
    // the loop's own count has nothing branching forward: a load too (bne back reads the flags)
    expect(cheatOffers(peek, code, LOOP_DEC)[0].pokes[0].value).not.toBe(0xea);
    expect(cheatOffers(peek, code, MAIN)).toEqual([]);
  });

  it('is written over, and the count stays; taken away, the game is as it was', () => {
    const m = machine(), peek = (a: number) => m.peek(a), poke = (a: number, v: number) => m.poke(a, v);
    until(m, LIVES, 2);
    const code = codeOf(m), keep = cheatKeep(peek, code, LIVES)!;
    expect(keep).toMatchObject({ sure: 2, pokes: [{ at: DEC_LIVES, value: 0xad, was: 0xce }] });
    expect(keep.how).toBe(`$${DEC_LIVES.toString(16).padStart(4, '0')}: lda $0a00`);
    const c: Cheat = { id: 'c1', name: 'Unlimited lives', pokes: keep.pokes };
    expect(cheatState(c, peek)).toBe('ready');
    expect(cheatsApply([c], peek, poke)).toBe(1);
    expect(cheatState(c, peek)).toBe('on');
    expect(cheatsApply([c], peek, poke)).toBe(0);
    // the energy runs out many times, and no life is lost
    let outs = 0, was = m.peek(ENERGY);
    for (let i = 0; i < 400_000 && !m.end; i++) { m.step(); const e = m.peek(ENERGY); if (e === 0x63 && was !== 0x63) outs++; was = e; }
    expect(outs).toBeGreaterThan(3);
    expect(m.peek(LIVES)).toBe(2);
    expect(m.end).toBeNull();
    // another part of the game loaded over the code: the cheat is not written there
    const other = (a: number) => (a === DEC_LIVES ? 0x4c : m.peek(a));
    expect(cheatState(c, other)).toBe('gone');
    expect(cheatsApply([c], other, () => { throw new Error('written'); })).toBe(0);
    expect(cheatRevert(c, peek, poke)).toBe(1);
    expect(cheatState(c, peek)).toBe('ready');
    expect(m.peek(DEC_LIVES)).toBe(0xce);
    expect(cheatsApply([{ ...c, off: true }], peek, poke)).toBe(0);
    until(m, LIVES, 1);
    // the energy held by its SBC, and a freeze
    const e = cheatKeep(peek, code, ENERGY)!;
    expect(e.pokes).toEqual([{ at: SBC + 1, value: 0, was: 0x21 }]);
    const f: Cheat = { id: 'f', name: 'Shield', pokes: [{ at: SHIELD, value: 5 }] };
    expect(cheatFreezes(f)).toBe(true);
    expect(cheatFreezes(c)).toBe(false);
    m.poke(SHIELD, 2);
    expect(cheatState(f, peek)).toBe('ready');
    expect(cheatsApply([f], peek, poke)).toBe(1);
    expect(cheatState(f, peek)).toBe('held');
    expect(cheatRevert(f, peek, poke)).toBe(0);
  });
});

describe('the scan of the code', () => {
  it('lists the counts, the ones that look like lives first, and the collision reads', () => {
    const m = machine(), peek = (a: number) => m.peek(a);
    until(m, LIVES, 2);
    const scan = cheatScan(peek, codeOf(m));
    expect(scan.instructions).toBeGreaterThan(30);
    const by = new Map(scan.counters.map(c => [c.addr, c]));
    // (the one that looks like lives first, then the counts with a start: the energy and the ammunition)
    expect(scan.counters.slice(0, 3).map(c => c.addr)).toEqual([LIVES, ENERGY, AMMO]);
    expect(by.get(LIVES)).toMatchObject({ score: 3, sites: [DEC_LIVES], inits: [{ at: INIT_LIVES, value: 3 }] });
    expect(by.get(LIVES)!.guess).toMatch(/^Lives\? Set to 3, counted down in one place/);
    expect(by.get(ENERGY)).toMatchObject({ score: 2, sites: [SBC + 2] });
    expect(by.get(ENERGY)!.guess).toMatch(/^Energy or time\? Set to 99 \(\$63\)/);
    expect(by.get(AMMO)).toMatchObject({ sites: [DEX + 1], inits: [{ value: 5 }] });
    expect(by.get(AMMO)!.guess).toBe('Set to 5, counted down');
    // (the shield is set to 5 again right where it has run out, as a delay is: last, and not taken for lives)
    expect(by.get(SHIELD)).toMatchObject({ sites: [DEC_SHIELD], score: 1, guess: 'A delay: counted down, and set to 5 again where it runs out' });
    // (the loop's count is no count of the game's)
    expect(by.has(0x0a04)).toBe(false);
    expect(by.has(0x0a03)).toBe(false);
    expect(scan.collisions.map(c => [c.at, c.reg])).toEqual([[COLL, 0xd01e], [COLL_X, 0xd01f]]);
    expect(scan.collisions[0].offer).toMatchObject({ title: 'No sprite hits a sprite', pokes: [{ at: COLL, value: 0xa9, was: 0xad }, { at: COLL + 1, value: 0, was: 0x1e }, { at: COLL + 2, value: 0xea, was: 0xd0 }], text: 'lda #$00' });
    expect(scan.collisions[1].offer!.pokes[0]).toEqual({ at: COLL_X, value: 0xa2, was: 0xae });
  });

  it('reads the listing\'s code without a run', () => {
    const A = analyze(createProject({ name: 'game', files: [GAME] })), seeds: number[] = [];
    for (let a = 0; a < 0x10000; a++) if (A.insLen[a]) seeds.push(a);
    const peek = (a: number) => A.mem[a], scan = cheatScan(peek, cheatCode(peek, seeds, a => A.owner[a] >= 0));
    expect(scan.counters.slice(0, 3).map(c => c.addr)).toEqual([LIVES, ENERGY, AMMO]);
    expect(scan.collisions).toHaveLength(2);
  });

  it('finds lives that are taken with SBC in a routine and tested elsewhere, and holds them without stopping the extra life', () => {
    // (as Commando has its lives: set to 5, sec / lda / sbc #1 / sta with an rts after it, the question asked in
    // the main loop, and an extra life added with adc #1)
    const game = fromSource('lives.prg', `${STUB}.label lives = $0a00
.label hits = $0a01
.pc = $080d
start:  lda #$05
        sta lives
main:   jsr lose
        jsr gain
        jsr hurt
        lda lives
        beq over
        jmp main
over:   jmp over
lose:   sec
        lda lives
        sbc #$01
        sta lives
        rts
gain:   clc
        lda lives
        adc #$01
        sta lives
        rts
hurt:   inc hits
        rts
`);
    const A = analyze(createProject({ name: 'lives', files: [game] })), seeds: number[] = [];
    for (let a = 0; a < 0x10000; a++) if (A.insLen[a]) seeds.push(a);
    const peek = (a: number) => A.mem[a], code = cheatCode(peek, seeds, a => A.owner[a] >= 0), scan = cheatScan(peek, code);
    const at = (bytes: number[]) => { for (let a = 0x080d; a < 0x0900; a++) if (bytes.every((v, j) => A.mem[a + j] === v)) return a; throw new Error('not there'); };
    const sbc = at([0xe9, 0x01]), adc = at([0x69, 0x01]), inc = at([0xee, 0x01, 0x0a]);
    expect(scan.counters).toHaveLength(1);
    expect(scan.counters[0]).toMatchObject({ addr: 0x0a00, score: 3, sites: [sbc + 2] });
    expect(scan.counters[0].guess).toBe('Lives? Set to 5, counted down in one place, and tested elsewhere');
    // every writer of the byte: the set, the take and the gift; the cheat is the take alone
    expect(cheatWriters(peek, code, 0x0a00, []).map(w => w.pc)).toEqual([0x080f, sbc + 2, adc + 2]);
    expect(cheatOffers(peek, code, sbc + 2)[0]).toMatchObject({ way: 'down', title: 'Nothing is taken from it' });
    expect(cheatOffers(peek, code, adc + 2)[0]).toMatchObject({ way: 'up', title: 'Nothing is added to it' });
    expect(cheatKeep(peek, code, 0x0a00)).toMatchObject({ pokes: [{ at: sbc + 1, value: 0, was: 1 }], sure: 2 });
    // a byte that is only counted up (hits taken) is held by stopping that
    expect(cheatKeep(peek, code, 0x0a01)).toMatchObject({ pokes: [{ at: inc, value: 0xea, was: 0xee }, { at: inc + 1, value: 0xea, was: 0x01 }, { at: inc + 2, value: 0xea, was: 0x0a }] });
  });
});

describe('cheats', () => {
  const c: Cheat = { id: 'a', name: 'Unlimited lives', how: '$0851: lda $0a00', pokes: [{ at: 0x0851, value: 0xad, was: 0xce }, { at: 0x0852, value: 0, was: 1 }, { at: 0x0900, value: 0xea, was: 0xca }] };
  const f: Cheat = { id: 'b', name: 'Shield', off: true, pokes: [{ at: 0xfc, value: 5 }] };

  it('are POKEs, and ranges a patch can be written over', () => {
    expect(cheatBasic(c)).toBe('POKE 2129,173: POKE 2130,0: POKE 2304,234');
    expect(cheatsText([c, f])).toBe('REM UNLIMITED LIVES\nPOKE 2129,173: POKE 2130,0: POKE 2304,234\nREM $0851: ce -> ad, $0852: 01 -> 00, $0900: ca -> ea\n\nREM SHIELD (HELD AT THE VALUE WHILE IT IS ON)\nPOKE 252,5\nREM $00fc: 05');
    expect(cheatRuns(c)).toEqual([{ start: 0x0851, bytes: [0xad, 0], was: [0xce, 1] }, { start: 0x0900, bytes: [0xea], was: [0xca] }]);
    expect(cheatRuns(f)).toEqual([]);
    expect(cheatName([c, f], 'Shield')).toBe('Shield 2');
    expect(cheatName([c, f], 'Energy')).toBe('Energy');
  });

  it('are kept in the project file', () => {
    const p = { ...createProject({ name: 'game', files: [GAME] }), cheats: [c, f] };
    const s = serializeProject(p);
    expect(s.cheats).toEqual([{ name: c.name, how: c.how, pokes: c.pokes }, { name: f.name, off: true, pokes: f.pokes }]);
    const back = deserializeProject(JSON.parse(JSON.stringify(s)));
    expect(back.cheats!.map(({ id: _, ...x }) => x)).toEqual([{ name: c.name, how: c.how, pokes: c.pokes }, { name: f.name, off: true, pokes: f.pokes }]);
    expect(back.cheats![0].id).toBeTruthy();
    expect(serializeProject(createProject({ name: 'game', files: [GAME] })).cheats).toBeUndefined();
    // what is no cheat is left out
    const bad = deserializeProject({ ...JSON.parse(JSON.stringify(s)), cheats: [{ name: 'x', pokes: [{ at: 70000, value: 1 }] }, { name: 'y', pokes: [{ at: 2, value: 256 }, { at: 3, value: 4 }] }, 7] });
    expect(bad.cheats!.map(({ id: _, ...x }) => x)).toEqual([{ name: 'y', pokes: [{ at: 3, value: 4 }] }]);
  });
});
