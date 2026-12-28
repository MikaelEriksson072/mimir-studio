/* Sprites, a charset, a bitmap and a screen moved in an Assembler's sources (spec 10.7, Flytta grafiken): the places the
 * VIC can show them from, how it is set there, the block's `* =`, and the lines that show it. */
import { describe, expect, it } from 'vitest';
import { vicState } from '../src/c64/vicscreen';
import { asmBlockLines, asmBlockMarks, asmBlockText, asmGfxBlock, asmGfxMove, asmGfxRefusal, asmGfxRooms, asmMemoryParts, asmVicBanks, asmVicCode, asmVicSetup, asmVicWrites, checkAsm, type AsmBlockLines, type AsmMemoryPart, type ScriptLang, type Vfs } from '../src';

const L = (...l: string[]) => l.join('\n');
const part = (kind: AsmMemoryPart['kind'], start: number, size: number, name = ''): AsmMemoryPart => ({ kind, start, end: start + size, name });
const linesOf = (text: string, lang: ScriptLang, kind: string) => asmBlockLines(text, asmBlockMarks([{ path: 'main.asm', text }]).marks.find(m => m.kind === kind)!, lang) as AsmBlockLines;
function move(text: string, kind: string, to: number, o: { lang?: ScriptLang; calls?: boolean; vfs?: Vfs } = {}) {
  const lang = o.lang ?? 'kickass', vfs: Vfs = { 'main.asm': text, ...o.vfs }, check = checkAsm(vfs, 'main.asm', lang);
  expect(check.problems).toEqual([]);
  const g = asmGfxBlock(vfs, check, lang, 'main.asm', asmBlockMarks([{ path: 'main.asm', text }]).marks.find(m => m.kind === kind)!.line);
  if ('problem' in g) throw new Error(g.problem);
  const r = asmGfxMove({ vfs, main: 'main.asm', lang, check, b: g.b, span: g.span, script: g.script, to, calls: o.calls ?? true }), now = { ...vfs, ...r.texts };
  return { r, before: check, after: checkAsm(now, 'main.asm', lang), text: now['main.asm'] as string };
}

describe('where the VIC can show graphics from', () => {
  it('is a multiple of their size, not where it sees the character ROM', () => {
    const no = (k: Parameters<typeof asmGfxRefusal>[0], n: number, a: number) => asmGfxRefusal(k, n, a)?.why ?? null;
    expect([no('sprite', 64, 0x2040), no('sprite', 64, 0x2020), no('sprite', 128, 0x0fc0), no('sprite', 64, 0x0fc0), no('sprite', 64, 0x5000)]).toEqual([null, 'align', 'charrom', null, null]);
    expect([no('charset', 2048, 0x2000), no('charset', 2048, 0x2400), no('charset', 2048, 0x1800), no('charset', 2048, 0x9000), no('charset', 2048, 0xd000)]).toEqual([null, 'align', 'charrom', 'charrom', null]);
    expect([no('bitmap', 8000, 0x2000), no('bitmap', 8000, 0x0000), no('bitmap', 8000, 0x8000), no('bitmap', 8000, 0x4000), no('bitmap', 8000, 0xe000)]).toEqual([null, 'low', 'charrom', null, null]);
    expect([no('screen', 1000, 0x0400), no('screen', 1000, 0x1c00), no('screen', 1000, 0xfc00), no('sprite', 256, 0xff80)]).toEqual([null, 'charrom', null, 'end']);
    // a picture's colours after its bitmap are not the VIC's
    expect(no('bitmap', 10001, 0x6000)).toBeNull();
  });
  it('is every free stretch of a bank, none over the program', () => {
    const parts = [part('code', 0x0801, 0x200), part('music', 0x4000, 0x1000)];
    expect(asmGfxRooms('bitmap', 8000, parts).map(r => [r.to, r.bank, r.under])).toEqual([[0x2000, 0, 'ram'], [0x6000, 1, 'ram'], [0xa000, 2, 'basic'], [0xc000, 3, 'io'], [0xe000, 3, 'kernal']]);
    expect(asmGfxRooms('charset', 2048, parts).map(r => [r.start, r.end, r.under])).toEqual([[0x2000, 0x4000, 'ram'], [0x5000, 0x8000, 'ram'], [0x8000, 0x9000, 'ram'], [0xa000, 0xc000, 'basic'], [0xc000, 0xd000, 'ram'], [0xd000, 0xe000, 'io'], [0xe000, 0xf800, 'kernal']]);
    const sprites = asmGfxRooms('sprite', 128, parts);
    expect(sprites[0]).toEqual({ start: 0x0a40, end: 0x1000, to: 0x0a40, bank: 0, under: 'ram' });
    // (the CPU's vectors are left alone, and nothing goes over from one bank to the next)
    expect(sprites.at(-1)!.end).toBe(0xffc0);
    for (const k of ['sprite', 'charset', 'screen'] as const) for (const r of asmGfxRooms(k, 192, parts)) {
      expect(asmGfxRefusal(k, 192, r.start)).toBeNull();
      expect((r.end - 1) >> 14).toBe(r.bank); expect(r.start >> 14).toBe(r.bank);
      expect(parts.some(p => p.start < r.end && p.end > r.start)).toBe(false);
    }
  });
});

describe('how the VIC is set there', () => {
  it('for a charset, with the screens of its bank', () => {
    const s = asmVicSetup('charset', 2048, 0x7000, [part('screen', 0x4400, 1000, 'level'), part('screen', 0x0400, 1000, 'low'), part('screen', 0x4900, 1000, 'odd')], true);
    expect(s).toMatchObject({ bank: 1, base: 0x4000, dd00: 2, d018: { mask: 0x0e, bits: 0x0c }, pointers: null, d016: 0xd8, under: 'ram' });
    expect(s.with).toEqual([{ kind: 'screen', as: 'screen', at: 0x4400, name: 'level', d018: 0x1c, d011: 0x1b }]);
    expect(asmVicCode(s, s.with[0], 'kickass')).toBe(L('        lda $dd00           // VIC bank 1: $4000-$7fff', '        and #%11111100', '        ora #%00000010', '        sta $dd00', '        lda #$1c            // screen $4400, charset $7000', '        sta $d018', '        lda #$1b            // text mode', '        sta $d011', '        lda #$d8            // multicolour', '        sta $d016', ''));
  });
  it('for a bitmap with no screen in its bank: a place that has room', () => {
    const s = asmVicSetup('bitmap', 8000, 0xe000, [part('code', 0xc000, 0x100)], false);
    expect(s).toMatchObject({ bank: 3, dd00: 0, d018: { mask: 8, bits: 8 }, d016: 0xc8, under: 'kernal' });
    expect(s.with).toEqual([{ kind: 'free', as: 'screen', at: 0xc400, name: '', d018: 0x18, d011: 0x3b }]);
    expect(asmVicCode(s, null, '64tass')).not.toContain('ora');
    // in bank 0 it is the C64's own screen
    expect(asmVicSetup('bitmap', 8000, 0x2000, []).with).toMatchObject([{ kind: 'own', at: 0x0400, d018: 0x18 }]);
  });
  it('for a screen: the charsets and the bitmaps of its bank, and the ROM\'s characters', () => {
    const s = asmVicSetup('screen', 1000, 0x8400, [part('charset', 0xa000, 2048, 'font'), part('bitmap', 0xa000, 8000, 'title')]);
    expect(s.with.map(w => [w.kind, w.at, w.d018, w.d011])).toEqual([['charset', 0xa000, 0x18, 0x1b], ['bitmap', 0xa000, 0x18, 0x3b], ['rom', 0x9000, 0x14, 0x1b], ['rom', 0x9800, 0x16, 0x1b]]);
    expect(asmVicSetup('screen', 1000, 0x4400, []).with).toMatchObject([{ kind: 'free', as: 'charset', at: 0x4800, d018: 0x12 }]);
  });
  it('for sprites: their pointers', () => {
    const s = asmVicSetup('sprite', 24 * 64, 0x4200, [part('screen', 0x4c00, 1000, 'level')]);
    expect(s).toMatchObject({ bank: 1, d018: null, pointers: { first: 8, last: 31, count: 24 } });
    expect(asmVicCode(s, s.with[0], 'kickass')).toContain('sta $4ff8');
  });
  it('as Mimir\'s VIC has it, for every place there is', () => {
    const ram = new Uint8Array(0x10000), regs = new Uint8Array(0x40), seen = { sprite: 0, charset: 0, bitmap: 0, screen: 0 };
    for (const kind of ['sprite', 'charset', 'bitmap', 'screen'] as const) for (const r of asmGfxRooms(kind, 64, [])) for (let at = r.start; at < r.end; at += { sprite: 64, charset: 2048, bitmap: 8192, screen: 1024 }[kind]) {
      const s = asmVicSetup(kind, kind === 'sprite' ? 64 : kind === 'charset' ? 2048 : kind === 'bitmap' ? 8000 : 1000, at, [], null);
      for (const w of s.with) {
        regs[0x18] = w.d018; regs[0x11] = w.d011; regs[0x16] = 0xc8; regs[0x15] = 1;
        if (s.pointers) ram[w.at + 0x3f8] = s.pointers.first;
        const v = vicState(regs, 3 - s.dd00, ram), on = { screen: v.screen, charset: v.charset, bitmap: v.bitmap, sprite: v.sprites[0].addr };
        expect([kind, on[kind]]).toEqual([kind, at]);
        expect(on[w.as]).toBe(w.at);
        expect(v.bmm).toBe(kind === 'bitmap' || w.as === 'bitmap');
        if (kind === 'charset') expect(v.charRom).toBe(false);
        if (w.kind === 'rom') expect(v.charRom).toBe(true);
        seen[kind]++;
      }
    }
    expect(Math.min(seen.sprite - 700, seen.charset - 20, seen.bitmap - 4, seen.screen - 40)).toBeGreaterThan(0);
  });
  it('says what the CPU reads and writes there with', () => {
    expect([0x2000, 0xa000, 0xbf00, 0xc000, 0xd000, 0xe000].map(a => asmVicSetup('sprite', 0x200, a, []).under)).toEqual(['ram', 'basic', 'basic', 'ram', 'io', 'kernal']);
    expect(asmVicSetup('bitmap', 8000, 0xc000, []).under).toBe('io');
  });
});

describe('the lines that set the VIC', () => {
  it('are found with the numbers they write', () => {
    const text = L('.const D018 = $18', '* = $0810', 'start:  lda $dd00', '        and #%11111100', '        ora #%00000010', '        sta $dd00', '        ldx #D018', '        lda #$80', '        stx $d018', '        sta $47f8', '        tay', '        iny', '        sty $47f9', '        sta $5bf8', '        rts');
    const c = checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), w = asmVicWrites(c, [{ path: 'main.asm', text }], 'kickass');
    expect(w.map(x => [x.line, x.reg, x.value, x.from?.line ?? null])).toEqual([[6, 'dd00', 2, 5], [9, 'd018', 0x18, 7], [10, 'pointer', 0x80, 8], [13, 'pointer', null, null]]);
    expect(asmVicBanks(w)).toEqual([1]);
    expect(asmVicBanks([])).toEqual([0]);
  });
});

const PROGRAM = L('* = $0810', 'start:  lda #$18', '        sta $d018', '        lda #$c0', '        sta $07f8', '        lda #%11000001', '        sta $07f9', '        lda $3000,x', '        rts', '', '* = $2000', '// @block charset', 'font:   .fill 2048, i', '// @end', '', '        .align $40', '// @block sprite', 'ship:   .fill 128, 1 // at $2800', '// @end');

describe('a block of graphics moved', () => {
  it('in its bank: its * =, $d018 and the pointers; what follows it stays', () => {
    const text = PROGRAM.replace('        .align $40', '* = $3000').replace('$2800', '$3000');
    const { r, text: now, after } = move(text, 'sprite', 0x3800);
    expect(r).toMatchObject({ problem: null, kept: null, shown: true, hand: [], left: [] });
    expect(r.calls.map(c => [c.line, c.now])).toEqual([[4, 'lda #$e0'], [6, 'lda #%11100001'], [8, 'lda $3800,x']]);
    expect(now).toContain('* = $3800\n// @block sprite\nship:   .fill 128, 1 // at $3800');
    expect(after.names.get('ship')).toBe(0x3800);
    const c = move(text, 'charset', 0x3800);
    expect(c.r).toMatchObject({ problem: null, shown: true, hand: [], kept: null });
    expect(c.text).toContain('lda #$1e');
    expect(c.after.names.get('font')).toBe(0x3800);
  });
  it('that was aligned where the code before it ended gets an address, and what follows it one too', () => {
    const { r, text: now, after } = move(`${PROGRAM}\nmore:   .byte 1`, 'sprite', 0x3c00);
    expect(r).toMatchObject({ problem: null, kept: 0x2880, shown: false });
    expect(now).toMatch(/\n {8}\* = \$3c00\n\/\/ @block sprite\n/);
    expect(now).toMatch(/\/\/ @end\n {8}\* = \$2880 \/\/ what comes after the block stays where it was\nmore:/);
    expect([after.names.get('ship'), after.names.get('more')]).toEqual([0x3c00, 0x2880]);
  });
  it('to another bank: what is not set for it is said, and what is left behind', () => {
    const { r, text: now } = move(PROGRAM, 'charset', 0x4800);
    expect(r).toMatchObject({ problem: null, shown: false, calls: [] });
    expect(r.hand).toEqual([{ file: 'main.asm', line: 2, text: 'start:  lda #$18', needs: 'bits 1-3 %001: $12' }]);
    expect(r.left).toEqual([{ kind: 'sprite', name: 'ship', at: 0x2800 }]);
    expect(now).toContain('start:  lda #$18');
    const banked = PROGRAM.replace('        rts', '        lda #$17\n        sta $dd00\n        rts');
    expect(move(banked, 'charset', 0x4800).r.hand).toContainEqual({ file: 'main.asm', line: 9, text: 'lda #$17', needs: 'bits 0-1 %10, for VIC bank 1' });
  });
  it('to the bank the program shows, where $d018 has it already', () => {
    const text = PROGRAM.replace('start:  ', 'start:  lda #2\n        sta $dd00\n        ');
    const { r } = move(text, 'charset', 0x6000);
    expect(r).toMatchObject({ problem: null, shown: true, hand: [] });
  });
  it('leaves the lines elsewhere when that is asked, and says them once', () => {
    const { r, text: now } = move(PROGRAM, 'charset', 0x3800, { calls: false });
    expect(r).toMatchObject({ problem: null, shown: false, hand: [] });
    expect(r.calls.map(c => c.line)).toEqual([2]);
    expect(now).toContain('lda #$18');
  });
  it('a screen, with its sprite pointers after it and the charset\'s bits as they were', () => {
    const text = L('* = $0810', '        lda #$1a', '        sta $d018', '        lda #1', '        sta $0400,x', '        sta $07f8', '        rts', '* = $0400', '// @block screen', 'level:  .fill 1000, 32', '// @end');
    const { r, after } = move(text, 'screen', 0x0c00);
    expect(r.calls.map(c => [c.line, c.now])).toEqual([[2, 'lda #$3a'], [5, 'sta $0c00,x'], [6, 'sta $0ff8']]);
    expect(r).toMatchObject({ problem: null, shown: true });
    expect(after.asm.mem[0x0811]).toBe(0x3a);
  });
  it('a bitmap, whose bit of $d018 is not a charset\'s', () => {
    const text = L('* = $0810', '        lda #$18', '        sta $d018', '        lda #$1e', '        sta $d018', '        lda #2', '        sta $dd00', '        rts', '* = $6000', '// @block bitmap', 'title:  .fill 8000, 0', '// @end');
    const { r } = move(text, 'bitmap', 0x4000);
    expect(r.calls.map(c => [c.line, c.now])).toEqual([[2, 'lda #$10']]);
    expect(r).toMatchObject({ problem: null, shown: true });
  });
  it('from Insert block\'s lines and the re-assembler\'s, in both assemblers', () => {
    for (const lang of ['kickass', '64tass'] as const) for (const at of [null, 0x2000]) {
      const block = asmBlockText({ kind: 'charset', lang, name: 'font', bytes: Uint8Array.from({ length: 64 }, (_, i) => i), at }).text, cm = lang === '64tass' ? ';' : '//';
      const { r, before, after } = move(L('* = $0810', '        rts', block, `after${lang === '64tass' ? '' : ':'}`, '        rts'), 'charset', 0x3000, { lang });
      expect(r.problem).toBeNull();
      expect([after.names.get('font'), after.names.get('after')]).toEqual([0x3000, before.names.get('after')]);
      const pc = L('* = $0810', '        rts', `${cm} ---- Charset · $2000-$203f ----`, `${cm} @block charset`, lang === '64tass' ? '        * = $2000' : '.pc = $2000 "font"', lang === '64tass' ? 'font' : 'font:', '        .fill 64, 3', `${cm} @end`);
      const x = move(pc, 'charset', 0x3000, { lang });
      expect(x.r.problem).toBeNull();
      expect(x.text).toContain('Charset · $3000-$303f');
    }
  });
  it('that a script writes: all of its block, its lines as the script wrote them', () => {
    const text = L('* = $0810', '        lda star_cycle', '        rts', '', '// @script anim_star', '// @in  frames = 2', '// @out sprites = star', '// @out cycle = star_cycle', '// @generated 1a2b3c4d 5e6f7a8b', '        .align $40', '// @block sprite', 'star:', '        .fill 128, 5 // at $0840', '// @end', '// @block table', 'star_cycle:', '        .byte 1, 2, 3', '// @end', '// @endscript', 'after:  rts');
    const { r, text: now, before, after } = move(text, 'sprite', 0x3000);
    expect(r).toMatchObject({ problem: null, kept: before.names.get('after') });
    expect([after.names.get('star'), after.names.get('star_cycle'), after.names.get('after')]).toEqual([0x3000, 0x3080, before.names.get('after')]);
    const was = text.split('\n'), is = now.split('\n');
    expect(is[4]).toBe('        * = $3000');
    expect(is.slice(5, 20)).toEqual(was.slice(4, 19));
    // and again from there: its * = is over its head now
    const again = move(now, 'sprite', 0x4000);
    expect(again.r).toMatchObject({ problem: null, kept: null });
    expect(again.text.match(/\* = /g)).toHaveLength(3);
    const c = checkAsm({ 'main.asm': text }, 'main.asm', 'kickass');
    expect(asmGfxBlock({ 'main.asm': text }, c, 'kickass', 'main.asm', 5)).toMatchObject({ kind: 'sprite', script: 'anim_star', span: { start: 0x0840, end: 0x08c3 } });
    expect(asmGfxBlock({ 'main.asm': text }, c, 'kickass', 'main.asm', 2)).toHaveProperty('problem');
  });
  it('is not done over something else, or where the VIC does not see it', () => {
    expect(move(PROGRAM, 'charset', 0x2800).r.problem).toMatch(/does not assemble with it at \$2800: memory at \$2800 written twice/);
    expect(move(PROGRAM, 'charset', 0x1000).r.problem).toMatch(/VIC cannot show it/);
    expect(move(PROGRAM, 'charset', 0x2000).r.problem).toMatch(/there already/);
  });
  it('to every place that is free, and has its bytes there', () => {
    const c = checkAsm({ 'main.asm': PROGRAM }, 'main.asm', 'kickass'), src = [{ path: 'main.asm', text: PROGRAM }];
    for (const [kind, size] of [['charset', 2048], ['sprite', 128]] as const) {
      const b = linesOf(PROGRAM, 'kickass', kind), rooms = asmGfxRooms(kind, size, asmMemoryParts(c, src, null, { file: 'main.asm', from: b.from, to: b.to }));
      expect(rooms.length).toBeGreaterThan(5);
      for (const room of rooms) for (const to of new Set([room.start, room.end - size])) { if (to === c.names.get(kind === 'charset' ? 'font' : 'ship')) continue; expect([to, move(PROGRAM, kind, to).r.problem]).toEqual([to, null]); }
    }
  });
});

describe('a sprite pointer worked out from the label', () => {
  const src = (lang: ScriptLang, ptr: string) => { const c = lang === 'kickass' ? '//' : ';'; return L('        * = $0801', `start:  lda #${ptr}`, '        sta $07f8', '        rts', `${c} @block sprite`, '        * = $3000', `ship:   .fill 64, 1`, `${c} @end`, ''); };
  it('goes over a byte in banks 1-3: Kick Assembler takes the low one, 64tass is told of', () => {
    expect(move(src('kickass', 'ship/64'), 'sprite', 0x5000).r.problem).toBeNull();
    expect(move(src('64tass', 'ship/64'), 'sprite', 0x3c00, { lang: '64tass' }).r.problem).toBeNull();
    expect(move(src('64tass', 'ship/64'), 'sprite', 0x5000, { lang: '64tass' }).r.problem).toMatch(/too large for a 8 bit .*line 2\)\. .*write #\(ship\/64\) & 255 there first$/);
    const ok = move(src('64tass', '(ship/64) & 255'), 'sprite', 0x5000, { lang: '64tass' });
    expect(ok.r.problem).toBeNull();
    expect(ok.after.asm.mem[0x0802]).toBe(0x40);
  });
});
