import { describe, expect, it } from 'vitest';
import { analyze, asmPriorIns, createProject, fieldValue, ioRegister, ioRegisterMarkdown, listingStoredValue, parsePrg, render, storedValue, type ListingLine, type Token } from '../src';

describe('the VIC-II registers', () => {
  it('every register of $d000-$d02e has its name, what it is and a field for each of its eight bits', () => {
    for (let a = 0xd000; a <= 0xd02e; a++) {
      const r = ioRegister(a)!;
      expect(r.name, `$${a.toString(16)}`).toMatch(/^VIC_/);
      expect(r.mirror).toBe(false);
      expect(r.title.length).toBeGreaterThan(3);
      // the fields take in bits 7 to 0 once each, from the top
      const bits = r.bits.flatMap(b => Array.from({ length: b.hi - b.lo + 1 }, (_, i) => b.hi - i));
      expect(bits, `$${a.toString(16)}`).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
    }
  });

  it('$d011 bit by bit, its mirrors, $d02f-$d03f no register', () => {
    const r = ioRegister(0xd011)!;
    expect(r.name).toBe('VIC_SCREEN_CTRL1');
    expect(r.bits.map(b => b.name)).toEqual(['RST8', 'ECM', 'BMM', 'DEN', 'RSEL', 'YSCROLL']);
    expect(r.reset).toBe(0x1b);
    const m = ioRegister(0xd051)!;
    expect(m).toMatchObject({ reg: 0xd011, addr: 0xd051, mirror: true, name: 'VIC_SCREEN_CTRL1' });
    expect(ioRegister(0xd3e0)!.reg).toBe(0xd020);
    expect(ioRegister(0xd030)).toMatchObject({ access: 'none', bits: [] });
    expect(ioRegister(0xcfff)).toBeNull();
  });

  it('a value\'s fields: $d018 = $15 the screen at +$0400 and the characters at +$1000, a colour by its name', () => {
    const d018 = ioRegister(0xd018)!;
    expect(fieldValue(d018.bits[0], 0x15)).toEqual({ value: 1, text: 'screen at +$0400' });
    expect(fieldValue(d018.bits[1], 0x15).text).toBe('characters at +$1000, a bitmap at +$0000');
    expect(fieldValue(d018.bits[1], 0x18).text).toBe('characters at +$2000, a bitmap at +$2000');
    expect(fieldValue(ioRegister(0xd011)!.bits[5], 0x1b)).toEqual({ value: 3, text: '3' });
    expect(fieldValue(ioRegister(0xd020)!.bits[1], 0xfe).text).toBe('14 light blue');
    expect(ioRegister(0xd020)!.bits[1].name).toBe('EC');
    expect(ioRegister(0xd02b)!.bits[1].name).toBe('M4C');
    // bits that do nothing have no value
    expect(fieldValue(ioRegister(0xd020)!.bits[0], 0xfe).text).toBe('–');
  });

  it('the hover\'s Markdown: the head, a table of the bits, and with a value what each bit is', () => {
    const md = ioRegisterMarkdown(ioRegister(0xd011)!, 0x1b);
    expect(md[0].split('\n')[0]).toBe('**$d011 VIC\\_SCREEN\\_CTRL1 · VIC-II control register 1**');
    // the register, its bits, its notes
    expect(md).toHaveLength(3);
    expect(md.join('\n')).toContain('Written here: **$1b** = %00011011 (27)');
    expect(md.join('\n')).toContain('| 4 | DEN | Screen on.');
    expect(md.join('\n')).toMatch(/\| 2-0 \| YSCROLL \| .* \| 3 \|/);
    // no value: no column for it
    expect(ioRegisterMarkdown(ioRegister(0xd011)!).join('\n')).not.toContain('Here');
    expect(ioRegisterMarkdown(ioRegister(0xd051)!)[0]).toContain('A mirror of $d011');
  });
});

describe('the SID\'s and the CIAs\' registers', () => {
  it('every register of the SID and of both CIAs has its name and a field for each of its eight bits', () => {
    for (const [from, to, name] of [[0xd400, 0xd41c, /^SID_/], [0xdc00, 0xdc0f, /^CIA1_/], [0xdd00, 0xdd0f, /^CIA2_/]] as const) {
      for (let a = from; a <= to; a++) {
        const r = ioRegister(a)!;
        expect(r.name, `$${a.toString(16)}`).toMatch(name);
        expect(r.mirror).toBe(false);
        const bits = r.bits.flatMap(b => Array.from({ length: b.hi - b.lo + 1 }, (_, i) => b.hi - i));
        expect(bits, `$${a.toString(16)}`).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
      }
    }
    expect(ioRegister(0xd404)!.bits.map(b => b.name)).toEqual(['NOISE', 'PULSE', 'SAW', 'TRI', 'TEST', 'RING', 'SYNC', 'GATE']);
    expect(ioRegister(0xd404)).toMatchObject({ chip: 'SID', access: 'write only', title: 'Voice 1 control' });
    // voice 1 is ring modulated and synced by voice 3, voice 2 by voice 1
    expect(ioRegister(0xd404)!.desc).toContain('with voice 3');
    expect(ioRegister(0xd40b)!.desc).toContain('with voice 1');
    expect(ioRegister(0xd41b)).toMatchObject({ access: 'read only', name: 'SID_OSC3' });
    expect(ioRegister(0xdc0d)).toMatchObject({ chip: 'CIA 1', reset: 0x81 });
    expect(ioRegister(0xdd0d)!.desc).toContain('NMI');
  });

  it('their mirrors, the SID\'s three addresses with no register, nothing at the colour RAM or past $ddff', () => {
    expect(ioRegister(0xd420)).toMatchObject({ reg: 0xd400, mirror: true, name: 'SID_V1_FREQ_LO' });
    expect(ioRegisterMarkdown(ioRegister(0xd438)!)[0]).toContain('A mirror of $d418: the SID sees only the address\'s five low bits');
    expect(ioRegister(0xd41d)).toMatchObject({ access: 'none', bits: [] });
    expect(ioRegister(0xdc1d)).toMatchObject({ reg: 0xdc0d, mirror: true, chip: 'CIA 1' });
    expect(ioRegister(0xddfd)).toMatchObject({ reg: 0xdd0d, chip: 'CIA 2' });
    expect(ioRegister(0xd800)).toBeNull();
    expect(ioRegister(0xdbff)).toBeNull();
    expect(ioRegister(0xde00)).toBeNull();
  });

  it('a value\'s fields: an envelope\'s times, the VIC-II\'s bank, a timer\'s mode, the interrupt mask', () => {
    const ad = ioRegister(0xd405)!;
    expect(fieldValue(ad.bits[0], 0x09).text).toBe('0: 2 ms');
    expect(fieldValue(ad.bits[1], 0x09).text).toBe('9: 750 ms');
    expect(fieldValue(ioRegister(0xd406)!.bits[1], 0xfc).text).toBe('12: 3 s');
    expect(fieldValue(ioRegister(0xd418)!.bits[4], 0x1f).text).toBe('15');
    const pra = ioRegister(0xdd00)!;
    expect(fieldValue(pra.bits[6], 0x97).text).toBe('bank 0 at $0000');
    expect(fieldValue(pra.bits[6], 0x94).text).toBe('bank 3 at $c000');
    expect(fieldValue(ioRegister(0xdc0f)!.bits[1], 0x41).text).toBe('timer A');
    const icr = ioRegister(0xdc0d)!;
    expect(fieldValue(icr.bits[0], 0x7f).text).toBe('0: off');
    expect(fieldValue(icr.bits[icr.bits.length - 1], 0x81).text).toBe('1');
    // eight bits with no meaning of their own: the number and its hex
    expect(fieldValue(ioRegister(0xd401)!.bits[0], 0x1d).text).toBe('29 ($1d)');
  });

  it('the hover\'s Markdown for a SID register written, and a CIA register', () => {
    const md = ioRegisterMarkdown(ioRegister(0xd418)!, 0x1f).join('\n');
    expect(md).toContain('**$d418 SID\\_MODE\\_VOL · SID filter mode and volume**');
    expect(md).toContain('Write only; the KERNAL sets $00.');
    expect(md).toMatch(/\| 3-0 \| VOL \| .* \| 15 \|/);
    expect(md).toMatch(/\| 4 \| LP \| .* \| 1 \|/);
    expect(ioRegisterMarkdown(ioRegister(0xdc0e)!)[0]).toContain('**$dc0e CIA1\\_CRA · CIA 1 timer A control**');
  });
});

describe('the 6510\'s port', () => {
  it('$00 its direction and $01 its bits, eight each; $02 none', () => {
    for (const a of [0, 1]) {
      const r = ioRegister(a)!;
      expect(r).toMatchObject({ chip: '6510', mirror: false });
      const bits = r.bits.flatMap(b => Array.from({ length: b.hi - b.lo + 1 }, (_, i) => b.hi - i));
      expect(bits).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
    }
    expect(ioRegister(0)).toMatchObject({ name: 'CPU_DDR', reset: 0x2f });
    expect(ioRegister(1)!.name).toBe('CPU_PORT');
    expect(ioRegister(1)!.bits.map(b => b.name)).toEqual(['', 'MOTOR', 'SENSE', 'WRITE', 'CHAREN', 'HIRAM', 'LORAM']);
    expect(ioRegister(2)).toBeNull();
  });

  it('a value of $01 says what the CPU sees at $a000, $d000 and $e000', () => {
    const r = ioRegister(1)!;
    expect(r.summary!(0x37)).toBe('$a000 · $d000 · $e000: BASIC · I/O · KERNAL');
    expect(r.summary!(0x35)).toBe('$a000 · $d000 · $e000: RAM · I/O · RAM');
    expect(r.summary!(0x34)).toBe('$a000 · $d000 · $e000: RAM · RAM · RAM');
    expect(r.summary!(0x33)).toBe('$a000 · $d000 · $e000: BASIC · CHAR ROM · KERNAL');
    const md = ioRegisterMarkdown(r, 0x35).join('\n');
    expect(md).toContain('**$0001 CPU\\_PORT · 6510 port**');
    expect(md).toContain('Written here: **$35** = %00110101 (53), $a000 · $d000 · $e000: RAM · I/O · RAM');
    expect(md).toMatch(/\| 1 \| HIRAM \| .* \| 0 \|/);
    // in the listing a program's sta $01 is the port's (a token with its symbol) and writes $35
    const prg = Uint8Array.from([0x00, 0x10, 0x78, 0xa9, 0x35, 0x85, 0x01, 0xee, 0x20, 0xd0, 0x4c, 0x05, 0x10]);
    const proj = createProject({ files: [parsePrg('port.prg', prg)] });
    proj.entries = [0x1000];
    const R = render(analyze(proj), proj);
    const at = R.lines.findIndex(l => l.k === 'ins' && l.a === 0x1003);
    const st = R.lines[at] as Extract<ListingLine, { k: 'ins' }>;
    expect(st.mn.toLowerCase()).toBe('sta');
    const tok = st.tok.find(t => t.sym);
    expect(tok?.to ?? tok?.sym?.addr).toBe(1);
    expect(ioRegister(tok!.to ?? tok!.sym!.addr)!.name).toBe('CPU_PORT');
    expect(listingStoredValue(R.lines, at)).toBe(0x35);
    // stored by sta $01 after lda #$35
    const lines = ['  lda #$35', '  sta $01'];
    const { before, storeTarget } = asmPriorIns(lines, 2, 'kickass', () => undefined);
    expect(storedValue('sta', before, storeTarget)).toBe(0x35);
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
