import { describe, expect, it } from 'vitest';
import { asmPriorIns, fieldValue, listingStoredValue, storedValue, vicRegister, vicRegisterMarkdown, type ListingLine, type Token } from '../src';

describe('the VIC-II registers', () => {
  it('every register of $d000-$d02e has its name, what it is and a field for each of its eight bits', () => {
    for (let a = 0xd000; a <= 0xd02e; a++) {
      const r = vicRegister(a)!;
      expect(r.name, `$${a.toString(16)}`).toMatch(/^VIC_/);
      expect(r.mirror).toBe(false);
      expect(r.title.length).toBeGreaterThan(3);
      // the fields take in bits 7 to 0 once each, from the top
      const bits = r.bits.flatMap(b => Array.from({ length: b.hi - b.lo + 1 }, (_, i) => b.hi - i));
      expect(bits, `$${a.toString(16)}`).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
    }
  });

  it('$d011 bit by bit, its mirrors, $d02f-$d03f no register, nothing outside $d000-$d3ff', () => {
    const r = vicRegister(0xd011)!;
    expect(r.name).toBe('VIC_SCREEN_CTRL1');
    expect(r.bits.map(b => b.name)).toEqual(['RST8', 'ECM', 'BMM', 'DEN', 'RSEL', 'YSCROLL']);
    expect(r.reset).toBe(0x1b);
    const m = vicRegister(0xd051)!;
    expect(m).toMatchObject({ reg: 0xd011, addr: 0xd051, mirror: true, name: 'VIC_SCREEN_CTRL1' });
    expect(vicRegister(0xd3e0)!.reg).toBe(0xd020);
    expect(vicRegister(0xd030)).toMatchObject({ access: 'none', bits: [] });
    expect(vicRegister(0xcfff)).toBeNull();
    expect(vicRegister(0xd400)).toBeNull();
  });

  it('a value\'s fields: $d018 = $15 the screen at +$0400 and the characters at +$1000, a colour by its name', () => {
    const d018 = vicRegister(0xd018)!;
    expect(fieldValue(d018.bits[0], 0x15)).toEqual({ value: 1, text: 'screen at +$0400' });
    expect(fieldValue(d018.bits[1], 0x15).text).toBe('characters at +$1000, a bitmap at +$0000');
    expect(fieldValue(d018.bits[1], 0x18).text).toBe('characters at +$2000, a bitmap at +$2000');
    expect(fieldValue(vicRegister(0xd011)!.bits[5], 0x1b)).toEqual({ value: 3, text: '3' });
    expect(fieldValue(vicRegister(0xd020)!.bits[1], 0xfe).text).toBe('14 light blue');
  });

  it('the hover\'s Markdown: the head, a table of the bits, and with a value what each bit is', () => {
    const md = vicRegisterMarkdown(vicRegister(0xd011)!, 0x1b);
    expect(md[0].split('\n')[0]).toBe('**$d011 VIC\\_SCREEN\\_CTRL1 · VIC-II control register 1**');
    // the register, its bits, its notes
    expect(md).toHaveLength(3);
    expect(md.join('\n')).toContain('Written here: **$1b** = %00011011 (27)');
    expect(md.join('\n')).toContain('| 4 | DEN | Screen on.');
    expect(md.join('\n')).toMatch(/\| 2-0 \| YSCROLL \| .* \| 3 \|/);
    // no value: no column for it
    expect(vicRegisterMarkdown(vicRegister(0xd011)!).join('\n')).not.toContain('Here');
    expect(vicRegisterMarkdown(vicRegister(0xd051)!)[0]).toContain('A mirror of $d011');
  });
});

describe('what a store writes', () => {
  const imm = (mn: string, imm: number | null) => ({ mn, mode: 'imm' as const, imm });
  it('the register loaded with a number before it, past instructions that keep it', () => {
    expect(storedValue('sta', [imm('lda', 0x1b)])).toBe(0x1b);
    expect(storedValue('stx', [{ mn: 'sta', mode: 'mem' }, imm('lda', 1), imm('ldx', 7)])).toBe(7);
    expect(storedValue('sta', [{ mn: 'asl', mode: 'mem' }, { mn: 'inx', mode: 'none' }, imm('lda', 3)])).toBe(3);
    // changed between, loaded from memory, a number Mimir cannot work out, a jump, a label between, a label on the store
    expect(storedValue('sta', [{ mn: 'asl', mode: 'none' }, imm('lda', 3)])).toBeNull();
    expect(storedValue('sta', [{ mn: 'lda', mode: 'mem' }])).toBeNull();
    expect(storedValue('sta', [imm('lda', null)])).toBeNull();
    expect(storedValue('sta', [{ mn: 'jsr', mode: 'mem' }, imm('lda', 3)])).toBeNull();
    expect(storedValue('sta', [{ mn: 'sta', mode: 'mem', target: true }, imm('lda', 3)])).toBeNull();
    expect(storedValue('sta', [imm('lda', 3)], true)).toBeNull();
    expect(storedValue('lda', [imm('lda', 3)])).toBeNull();
  });

  it('in a Kick Assembler and a 64tass source: numbers, constants, < and >, labels', () => {
    const names = new Map([['MODE', 0x3b], ['screen', 0x0400]]);
    const at = (src: string, lang: 'kickass' | '64tass' = 'kickass') => {
      const lines = src.split('\n'), n = lines.findIndex(l => /st[axy]\s+\$d0/.test(l)) + 1;
      const { before, storeTarget } = asmPriorIns(lines, n, lang, x => names.get(x));
      return storedValue(/st[axy]/.exec(lines[n - 1])![0], before, storeTarget);
    };
    expect(at('  lda #$1b // on\n  sta $d011')).toBe(0x1b);
    expect(at('  lda #%00010101\n\n  // the screen\n  sta $d018')).toBe(0x15);
    expect(at('  lda #MODE\n  sta $d011')).toBe(0x3b);
    expect(at('  lda #>screen\n  ldx #0\n  sta $d018')).toBe(0x04);
    expect(at('  ldx #14\n  lda #6\n  stx $d020')).toBe(14);
    expect(at('loop:\n  lda #1\n  sta $d020')).toBe(1);
    expect(at('  lda #1\nloop:\n  sta $d020')).toBeNull();
    expect(at('  lda #1\nloop: sta $d020')).toBeNull();
    expect(at('  lda #1\n!:  inc $d020\n  sta $d020')).toBeNull();
    expect(at('  lda #1\n  .byte $ea\n  sta $d020')).toBeNull();
    expect(at('  lda #MODE+1\n  sta $d011')).toBeNull();
    // 64tass: labels first on the line without a colon, `;` comments, `asl a`
    expect(at('        lda #$0b ; grey\n        sta $d020', '64tass')).toBe(0x0b);
    expect(at('        lda #$0b\nloop    sta $d020', '64tass')).toBeNull();
    expect(at('        lda #$0b\n        asl a\n        sta $d020', '64tass')).toBeNull();
    expect(at('        lda #$0b\n        asl $02\n        sta $d020', '64tass')).toBe(0x0b);
  });

  it('in the listing\'s lines, from their operands', () => {
    const ins = (a: number, mn: string, ...tok: Token[]): ListingLine => ({ k: 'ins', a, n: 2, mn, ext: '', tok, cmt: '' });
    const lines: ListingLine[] = [
      ins(0x1000, 'lda', { t: 'p', s: '#' }, { t: 'num', s: '$1b' }),
      { k: 'cmt', a: 0x1002, text: 'on' },
      ins(0x1002, 'sta', { t: 'hw', s: 'VIC_SCREEN_CTRL1', to: 0xd011 }),
      ins(0x1005, 'lda', { t: 'p', s: '#>' }, { t: 'lbl', s: 'screen', to: 0x0c00 }),
      ins(0x1007, 'sta', { t: 'hw', s: 'VIC_MEM_SETUP', to: 0xd018 }),
      ins(0x100a, 'sta', { t: 'hw', s: 'VIC_SPR0_X', to: 0xd000 }, { t: 'p', s: ',x' }),
      { k: 'lbl', a: 0x100d, name: 'loop' },
      ins(0x100d, 'sta', { t: 'hw', s: 'VIC_BORDER_COLOR', to: 0xd020 }),
    ];
    expect(listingStoredValue(lines, 2)).toBe(0x1b);
    expect(listingStoredValue(lines, 4)).toBe(0x0c);
    expect(listingStoredValue(lines, 5)).toBeNull();
    expect(listingStoredValue(lines, 7)).toBeNull();
    expect(listingStoredValue(lines, 0)).toBeNull();
  });
});
