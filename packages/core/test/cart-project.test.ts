/* A cartridge as an Assembler project's result (spec 10.7, Cartridge), run in the whole C64: what a new project begins with
 * starts and shows its lines, for every kind of cartridge, in the cartridge and in RAM, for both assemblers. */
import { describe, expect, it } from 'vitest';
import { C64, Cart, POWER_ON } from '@mimir/sindri';
import { parseCrt } from '../src/c64/crt';
import { findC64Roms } from '../src/node';
import { cartFoundation, CART_HOMES } from '../src/cart-project/foundation';
import { CART_PROFILES, type CartProfileKey } from '../src/cart-project/profiles';
import { newCart, type CartForm, type CartResource } from '../src/cart-project/project';
import { cartSettle, type CartSettled } from '../src/cart-project/work';

const roms = findC64Roms();

/** the C64 turned on with a cartridge in */
function powerOn(crt: Uint8Array): C64 {
  const m = new C64(roms!), c = parseCrt(crt, 'test.crt');
  m.ram.set(POWER_ON);
  m.attachCart(new Cart({ hw: c.hw, exrom: c.exrom, game: c.game, chips: c.chips.map(x => ({ bank: x.bank, load: x.load, bytes: x.data })) }));
  m.reset();
  return m;
}
/** run until `done`, or so many cycles */
function run(m: C64, cycles: number, done: () => boolean = () => false): boolean {
  const end = m.cycles + cycles, cpu = m.cpu;
  while (m.cycles < end) {
    if (done()) return true;
    const iWas = cpu.i;
    m.dmaWait();
    const n = cpu.step();
    m.icount++;
    if (cpu.jammed) throw new Error(`jammed at $${cpu.pc.toString(16)}`);
    m.advance(n);
    if (m.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : iWas)) m.advance(m.takeIrq());
    if (m.nmiDue()) m.advance(m.takeNmi());
  }
  return done();
}
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
/** a line of the screen at $0400 (a character that is no letter, digit or sign: ~) */
const line = (m: C64, n: number): string => Array.from(m.ram.subarray(0x400 + n * 40, 0x428 + n * 40), v => { const c = v === 0xa0 ? 0x20 : v; return c < 32 ? String.fromCharCode(c + 64) : c < 64 ? String.fromCharCode(c) : '~'; }).join('').trimEnd();

describe('a new cartridge project', () => {
  for (const lang of ['kickass', '64tass'] as const) for (const profile of CART_PROFILES) for (const home of CART_HOMES) {
    it.skipIf(!roms)(`${profile.title}, ${home.title.toLowerCase()}, ${lang}`, () => {
      const f = cartFoundation({ name: 'My game', lang, profile: profile.key, home: home.key });
      const vfs = Object.fromEntries(f.files.map(x => [x.path, x.text])), s = cartSettle(f.cart, { vfs, main: f.main, lang });
      expect([...s.checks].flatMap(([p, c]) => c.problems.map(x => `${p}: ${x.file} ${x.line}: ${x.msg}`))).toEqual([]);
      expect(s.plan.notes).toEqual([]);
      expect(s.settled).toBe(true);
      expect(s.include).toBe(vfs['cart.asm']);
      const m = powerOn(s.plan.image!);
      run(m, 3_000_000);
      expect([2, 4, 5].map(n => line(m, n))).toEqual(['  MY GAME', expect.stringContaining('STARTS HERE'), profile.key === 'standard8' && home.key === 'rom' ? '' : expect.stringContaining('THIS LINE IS FROM HERE')]);
    });
  }
});

/** a file's bytes: some of them at random, some that packing makes shorter */
const noise = (n: number, k: number): Uint8Array => { let s = k * 7919 + 1; return Uint8Array.from({ length: n }, () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s >>> 16; }); };
const mixed = (n: number, k: number): Uint8Array => { const r = noise(n, k); return r.map((v, i) => { const part = Math.floor(i / 97) % 5; return part === 0 ? v : part === 1 ? k : part === 2 ? (i >= 50 ? r[i - 50] : v) : part === 3 ? (i >= 2000 ? r[i - 2000] : i) : (i * k) & 0xff; }); };
const res = (name: string, path: string, at: number, packed: boolean, bank: number | null = null): CartResource => ({ name, path, whole: false, packed, at, bank });
const good = (s: CartSettled) => { expect([...s.checks].flatMap(([p, c]) => c.problems.map(x => `${p}: ${x.file} ${x.line}: ${x.msg}`))).toEqual([]); expect(s.plan.notes).toEqual([]); expect(s.settled).toBe(true); return s; };

describe('the routines', () => {
  for (const profile of CART_PROFILES) it.skipIf(!roms)(`load files of every length to anywhere in RAM: ${profile.title}`, () => {
    const big = profile.banking != null, sizes = big ? [1, 2, 255, 256, 257, 300, 4000, 8191, 8192, 8193, 20000] : [1, 2, 255, 256, 257, 600];
    const places = [0x1003, 0x3ff0, 0x6001, 0x8000, 0x9f80, 0xa100, 0xe000, 0xc400, 0x0900];
    const vfs: Record<string, string | Uint8Array> = {}, p = newCart('loads', 'cart.asm', profile.key), want: { at: number; bytes: Uint8Array; packed: boolean }[] = [];
    sizes.forEach((n, i) => [false, true].forEach(packed => {
      const k = want.length, bytes = packed ? mixed(n, k + 3) : noise(n, k + 3);
      let at = places[(i * 4 + (packed ? 3 : 0)) % places.length];
      const end = at + n;
      if (at < 0xc000 && end > 0xc000) at = 0xc000 - n;                // (the routines are at $c000)
      if (at >= 0xe000 && end > 0xfff0) at = 0xfff0 - n;
      if (at >= 0xc400 && at < 0xe000 && end > 0xd000) at = 0x2000;
      vfs[`r${k}.bin`] = bytes;
      p.resources.push(res(`r${k}`, `r${k}.bin`, at, packed));
      want.push({ at, bytes, packed });
    }));
    vfs['main.asm'] = `#import "cart.asm"
* = $8000
        CartHeader(start)
start:  CartStart()
${want.map((_, i) => `        CartLoad(R${i}_ID)\n        inc $02\n`).join('')}
        CartLoadTo(R3_ID, $5000)
        inc $02
        jmp *
`;
    const s = good(cartSettle(p, { vfs, main: 'main.asm', lang: 'kickass' }));
    // those of any length that packing makes shorter are packed
    want.forEach((w, i) => expect(s.plan.resources[i].packed).toBe(w.packed && w.bytes.length > 200));
    const m = powerOn(s.plan.image!);
    want.forEach((w, i) => {
      expect(run(m, 12_000_000, () => m.ram[2] === i + 1)).toBe(true);
      expect(same(m.ram.subarray(w.at, w.at + w.bytes.length), w.bytes), `resource ${i}, ${w.bytes.length} bytes at $${w.at.toString(16)}`).toBe(true);
      expect([m.port & 7, m.ram[s.plan.routines!.now]]).toEqual([7, 0]);
      expect([m.ram[w.at - 1], m.ram[w.at + w.bytes.length]], 'the bytes around it').toEqual([around(m, want, i, w.at - 1), around(m, want, i, w.at + w.bytes.length)]);
    });
    expect(run(m, 2_000_000, () => m.ram[2] === want.length + 1)).toBe(true);
    expect(same(m.ram.subarray(0x5000, 0x5000 + want[3].bytes.length), want[3].bytes)).toBe(true);
    // (the KERNAL's clock has gone on)
    expect(m.ram[0xa2]).toBeGreaterThan(big ? 20 : 0);
  });
  /** what a byte of RAM was before the load: the last load's that wrote it, or the power-on's */
  function around(m: C64, want: { at: number; bytes: Uint8Array }[], i: number, a: number): number {
    for (let k = i - 1; k >= 0; k--) if (a >= want[k].at && a < want[k].at + want[k].bytes.length) return want[k].bytes[a - want[k].at];
    return a < 0x0800 || (a >= 0xc000 && a < 0xd000) ? m.ram[a] : POWER_ON[a];
  }

  for (const profile of CART_PROFILES.filter(x => x.banking != null)) it.skipIf(!roms)(`call from bank to bank, with an interrupt that does it too: ${profile.title}`, () => {
    const p = newCart('calls', 'cart.asm', profile.key);
    for (const [name, bank] of [['one', 1], ['two', null], ['tick', 3]] as const) p.placements.push({ name, path: `${name}.asm`, role: 'code', form: 'payload', window: 'auto', bank, offset: null, align: 1 });
    p.resources.push(res('data', 'data.bin', 0x3000, true), res('plain', 'plain.bin', 0x6000, false));
    const data = mixed(9000, 5), plain = noise(3000, 9), part = (code: string) => `#import "cart.asm"\n* = $8000\n${code}`;
    const vfs: Record<string, string | Uint8Array> = {
      'data.bin': data, 'plain.bin': plain,
      'main.asm': `#import "cart.asm"
* = $8000
        CartHeader(start)
start:  CartStart()
        sei
        ldx #irqEnd - irq - 1
move:   lda irqCode,x
        sta irq,x
        dex
        bpl move
        lda #<irq
        sta $0314
        lda #>irq
        sta $0315
        lda #<411                       // often: in the middle of everything
        sta $dc04
        lda #>411
        sta $dc05
        lda #$11
        sta $dc0e
        cli
loop:   CartCall(ONE_BANK, ONE_hello)
        php
        sta $0340
        stx $0341
        sty $0342
        pla
        sta $0343
        CartLoad(DATA_ID)
        CartLoad(PLAIN_ID)
        inc $0344
        jmp loop
mine:   lda #$77                        // called from bank 2
        sta $0345
        rts
irqCode:
.pseudopc $0380 {
irq:    CartCall(TICK_BANK, TICK_tick)
        lda $dc0d
        jmp $ea81
irqEnd:
}
`,
      'one.asm': part(`        .fill 3, 0
hello:  CartCall(TWO_BANK, TWO_deep)
        bcs !+
        rts
!:      lda #$11
        ldx #$22
        ldy #$33
        sec
        rts
`),
      'two.asm': part(`        .fill 300, 1
deep:   CartCall(MAIN_BANK, MAIN_mine)
        sec
        rts
`),
      'tick.asm': part(`tick:  inc $0346
        bne !+
        inc $0347
!:      rts
`),
    };
    const s = good(cartSettle(p, { vfs, main: 'main.asm', lang: 'kickass' }));
    expect(s.plan.placements.map(x => x.bank)).toEqual([0, 1, 2, 3]);
    const m = powerOn(s.plan.image!);
    for (let n = 1; n <= 12; n++) {
      expect(run(m, 4_000_000, () => m.ram[0x344] === n)).toBe(true);
      expect([...m.ram.subarray(0x340, 0x343), m.ram[0x343] & 1, m.ram[0x345]]).toEqual([0x11, 0x22, 0x33, 1, 0x77]);
      expect(same(m.ram.subarray(0x3000, 0x3000 + data.length), data) && same(m.ram.subarray(0x6000, 0x6000 + plain.length), plain)).toBe(true);
      m.ram.fill(0, 0x340, 0x344); m.ram[0x345] = 0; m.ram.fill(0, 0x3000, 0x7000);
    }
    expect(m.ram[0x346] + 256 * m.ram[0x347]).toBeGreaterThan(2000);
    expect(m.cpu.s).toBeGreaterThan(0xf0);
  });
});

describe('a program that is copied to RAM', () => {
  const type = (m: C64, keys: string) => { m.ram.set(Array.from(keys, c => c.charCodeAt(0)), 0x277); m.ram[0xc6] = keys.length; };
  const screen = (m: C64) => Array.from({ length: 25 }, (_, i) => line(m, i));
  const alone = (profile: CartProfileKey, form: CartForm, main: string, more: Record<string, Uint8Array> = {}, path = '') => {
    const p = newCart('ram', 'cart.asm', profile, form);
    p.placements[0].path = path;
    return cartSettle(p, { vfs: { 'main.asm': main, ...more }, main: 'main.asm', lang: 'kickass' });
  };
  const hello = `BasicUpstart2(start)
start:  lda #'!'
        jsr $ffd2
        inc $0350
        rts
`;
  for (const profile of CART_PROFILES) for (const form of ['loader', 'wrapped'] as const) it.skipIf(!roms)(`comes back to READY, or stays: ${profile.title}, ${form}`, () => {
    const s = good(alone(profile.key, form, hello)), m = powerOn(s.plan.image!);
    run(m, 1_500_000);
    const ready = profile.key !== 'standard16' && profile.key !== 'ocean';
    expect(m.ram[0x350]).toBe(1);
    expect(line(m, 0)).toBe('!');
    expect(screen(m).includes('READY.')).toBe(ready);
    if (!ready) return;
    // BASIC works, with the memory it has: the cartridge is away, or is where BASIC's strings would be
    for (const [keys, says] of [['A$="AB"\r', null], ['?A$+"C"\r', 'ABC'], ['?FRE(0)\r', profile.off ? '-26' : '30']] as const) {
      type(m, keys);
      run(m, 600_000);
      if (says) expect(screen(m).some(l => l.trim().startsWith(says)), `${keys} in ${screen(m).filter(Boolean).join(' / ')}`).toBe(true);
    }
    type(m, 'RUN\r');
    run(m, 600_000);
    expect(m.ram[0x350]).toBe(2);
    expect(m.peek(0x8000) === 0x09 && m.peek(0x8004) === 0xc3).toBe(!profile.off);
  });

  it.skipIf(!roms)('is a BASIC program, which RUN starts', () => {
    // 10 print"hi" / 20 a=7:print a*6
    const basic = Uint8Array.from([0x01, 0x08, 0x0b, 0x08, 10, 0, 0x99, 0x22, 0x48, 0x49, 0x22, 0, 0x19, 0x08, 20, 0, 0x41, 0xb2, 0x37, 0x3a, 0x99, 0x20, 0x41, 0xac, 0x36, 0, 0, 0]);
    for (const key of ['magicdesk', 'easyflash', 'standard8', 'c64gs'] as const) {
      const m = powerOn(good(alone(key, 'wrapped', 'start: rts', { 'basic.prg': basic }, 'basic.prg')).plan.image!);
      run(m, 1_500_000);
      expect(screen(m).filter(Boolean)).toEqual(['HI', ' 42', 'READY.']);
    }
    expect(alone('standard16', 'wrapped', 'start: rts', { 'basic.prg': basic }, 'basic.prg').plan.notes).toMatchObject([{ level: 'err', text: expect.stringContaining('choose Magic Desk') }]);
    // an auto-sized Ocean that grows to 512 KB has BASIC (game = 1), unlike 32 and 128 KB
    const p = newCart('ram', 'cart.asm', 'ocean', 'wrapped');
    p.placements[0].path = 'basic.prg';
    p.resources.push(res('far', 'far.bin', 0x4000, false, 16));
    const s = good(cartSettle(p, { vfs: { 'main.asm': 'start: rts', 'basic.prg': basic, 'far.bin': Uint8Array.of(1, 2, 3) }, main: 'main.asm', lang: 'kickass' }));
    expect(s.plan.kb).toBe(512);
    const m = powerOn(s.plan.image!);
    run(m, 1_500_000);
    expect(screen(m).filter(Boolean)).toEqual(['HI', ' 42', 'READY.']);
  });

  for (const key of ['magicdesk', 'easyflash', 'ocean'] as const) it.skipIf(!roms)(`can fill the memory from $0801 to $cfff: ${key}`, () => {
    const s = alone(key, 'wrapped', `BasicUpstart2(start)
start:  inc $0340
        lda #$36
        sta $01
loop:   jmp loop
.import binary "rest.bin"
* = $cff0
        .text "the end of it..."
`, { 'rest.bin': mixed(0xc700, 11) });
    expect(s.plan.notes.map(x => x.level)).toEqual(key === 'ocean' ? ['warn'] : []);
    const m = powerOn(s.plan.image!), prg = s.checks.get('main.asm')!.asm.prg!;
    expect(run(m, 12_000_000, () => m.ram[0x340] === 1)).toBe(true);
    expect(prg.length).toBe(0xd000 - 0x0801 + 2);
    expect(same(m.ram.subarray(0x0801, 0xd000), prg.subarray(2))).toBe(true);
    expect(screen(m).filter(Boolean)).toEqual([]);
    expect(m.vic.regs[0x11] & 0x10).toBe(0x10);
  });

  it.skipIf(!roms)('starts where there is no BASIC line: at its start label, and warns when entry is under a ROM', () => {
    for (const key of ['standard16', 'magicdesk'] as const) {
      const m = powerOn(good(alone(key, 'loader', `* = $c800\n        .byte 1, 2, 3\nstart:  inc $0350\n        rts\n`)).plan.image!);
      run(m, 1_500_000);
      expect(m.ram[0x350]).toBe(1);
      expect(screen(m).includes('READY.')).toBe(key === 'magicdesk');
    }
    // bytes at $e000 are unpacked into RAM under the KERNAL, and a warning says $01 is still $37 at jump time
    const s = alone('magicdesk', 'wrapped', `* = $e000\nstart:  inc $0350\n        jmp *\n.import binary "rest.bin"\n`, { 'rest.bin': mixed(6000, 7) });
    expect(s.plan.notes.map(n => [n.level, n.text])).toEqual([['warn', expect.stringContaining('under the KERNAL ROM')]]);
    const m = powerOn(s.plan.image!), prg = s.checks.get('main.asm')!.asm.prg!;
    run(m, 1_500_000);
    expect(same(m.ram.subarray(0xe000, 0xe000 + prg.length - 2), prg.subarray(2))).toBe(true);
  });
});

it.skipIf(!roms)('an EasyFlash is switched off by the keys for it, held as the C64 is turned on', () => {
  const f = cartFoundation({ name: 'keys', lang: 'kickass', profile: 'easyflash', home: 'rom' });
  const s = cartSettle(f.cart, { vfs: Object.fromEntries(f.files.map(x => [x.path, x.text])), main: f.main, lang: 'kickass' });
  const m = powerOn(s.plan.image!);
  m.input.keys[7] = 0x80; // RUN/STOP
  run(m, 300_000);
  m.input.release();
  run(m, 3_000_000);
  expect(Array.from({ length: 25 }, (_, i) => line(m, i)).join('\n')).toContain('38911 BASIC BYTES FREE');
});
