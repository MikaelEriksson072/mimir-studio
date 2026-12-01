/* A cartridge in the C64's expansion port (cart.ts): what the PLA shows by the EXROM and GAME lines and $01, and what
 * each kind of cartridge does when its I/O is read or written. The cases are as VICE 3.10 (x64sc) has them: each kind
 * was measured there with a test cartridge whose checksum of what it reads is VICE's exit code (Mimir's
 * sindri-cart.integration.test.ts). */
import { describe, expect, it } from 'vitest';
import { C64, OPEN, ROMH, ROML } from '../src/c64.ts';
import { Cart, CART_TYPES, type CartImage } from '../src/cart.ts';
import { standInRoms } from '../src/standin.ts';

/** `n` bytes of ROM that all say `v` */
const rom = (v: number, n = 0x2000) => new Uint8Array(n).fill(v);

/** a C64 with the cartridge in its port, after a reset, with $01 = $37 */
function machine(image: CartImage): C64 {
  const m = new C64(standInRoms());
  m.attachCart(new Cart(image));
  m.reset();
  m.write(0, 0x2f); m.write(1, 0x37);
  return m;
}

describe('the memory map with a cartridge', () => {
  it('an 8 KB cartridge is at $8000 while LORAM and HIRAM are high; a write goes to the RAM under it', () => {
    const m = machine({ hw: 0, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: rom(0x81) }] });
    expect(m.map[0x80]).toBe(ROML);
    expect(m.read(0x8000)).toBe(0x81);
    expect(m.read(0x9fff)).toBe(0x81);
    // (BASIC and the KERNAL are where they are without it)
    expect(m.map[0xa0]).toBe(2);
    expect(m.map[0xe0]).toBe(3);
    m.write(0x8000, 0x55);
    expect(m.read(0x8000)).toBe(0x81);
    expect(m.ram[0x8000]).toBe(0x55);
    m.write(1, 0x36);
    expect(m.read(0x8000)).toBe(0x55);
    m.write(1, 0x37);
    expect(m.read(0x8000)).toBe(0x81);
  });

  it('a 16 KB cartridge has ROMH at $a000 in BASIC\'s place, for as long as HIRAM is high', () => {
    const bytes = rom(0x81, 0x4000); bytes.fill(0xa1, 0x2000);
    const m = machine({ hw: 0, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes }] });
    expect(m.read(0x8000)).toBe(0x81);
    expect(m.map[0xa0]).toBe(ROMH);
    expect(m.read(0xa000)).toBe(0xa1);
    expect(m.map[0xe0]).toBe(3);
    // LORAM low: ROML is RAM, ROMH stays
    m.ram[0x8000] = 0x11; m.ram[0xa000] = 0x22;
    m.write(1, 0x36);
    expect(m.read(0x8000)).toBe(0x11);
    expect(m.read(0xa000)).toBe(0xa1);
    // HIRAM low: both are RAM
    m.write(1, 0x35);
    expect(m.read(0x8000)).toBe(0x11);
    expect(m.read(0xa000)).toBe(0x22);
  });

  it('an Ultimax cartridge has ROMH at $e000 with the reset vector, and nothing from $1000 to $7fff, whatever $01 says', () => {
    const bytes = rom(0xe1); bytes.set([0x00, 0xe0, 0x00, 0xe0, 0x00, 0xe0], 0x1ffa);
    const m = machine({ hw: 0, exrom: 1, game: 0, chips: [{ bank: 0, load: 0xe000, bytes }] });
    expect(m.cpu.pc).toBe(0xe000);
    expect(m.map[0xe0]).toBe(ROMH);
    expect(m.read(0xe000)).toBe(0xe1);
    expect(m.map[0x10]).toBe(OPEN);
    expect(m.read(0x1000)).toBe(0xff);
    m.write(0x1000, 0x12);
    expect(m.ram[0x1000]).not.toBe(0x12);
    // (the first 4 KB are RAM)
    m.write(0x0800, 0x34);
    expect(m.read(0x0800)).toBe(0x34);
    m.write(1, 0x30);
    expect(m.read(0xe000)).toBe(0xe1);
    expect(m.map[0x10]).toBe(OPEN);
  });

  it('without a cartridge, and with it taken out again, the map is the C64\'s own', () => {
    const m = machine({ hw: 0, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: rom(0x81) }] });
    m.ram[0x8000] = 0x66;
    m.attachCart(null);
    expect(m.map[0x80]).toBe(0);
    expect(m.read(0x8000)).toBe(0x66);
  });

  it('refuses a kind of cartridge it does not have', () => {
    expect(CART_TYPES.has(19)).toBe(true);
    expect(() => new Cart({ hw: 1, exrom: 0, game: 0, chips: [] })).toThrow(/hardware type 1/);
  });
});

describe('the kinds of cartridge', () => {
  /** chips of 8 KB at $8000, bank b saying $40 + b */
  const banks = (ns: number[]) => ns.map(b => ({ bank: b, load: 0x8000, bytes: rom(0x40 + b) }));

  it('Magic Desk: a write to $de00 chooses the bank, bit 7 takes the cartridge away', () => {
    const m = machine({ hw: 19, exrom: 0, game: 1, chips: banks([0, 1, 2]) });
    m.ram[0x8000] = 0x66;
    expect(m.read(0x8000)).toBe(0x40);
    m.write(0xde00, 2);
    expect(m.read(0x8000)).toBe(0x42);
    m.write(0xde00, 0x80);
    expect(m.read(0x8000)).toBe(0x66);
    m.write(0xde00, 1);
    expect(m.read(0x8000)).toBe(0x41);
    // (a bank it has no chip for is $ff)
    m.write(0xde00, 5);
    expect(m.read(0x8000)).toBe(0xff);
  });

  it('Ocean: a write to $de00 chooses the bank, which shows as ROML and as ROMH', () => {
    const m = machine({ hw: 5, exrom: 0, game: 0, chips: banks([0, 1]) });
    expect(m.read(0x8000)).toBe(0x40);
    expect(m.read(0xa000)).toBe(0x40);
    m.write(0xde00, 0x81);
    expect(m.read(0x8000)).toBe(0x41);
    expect(m.read(0xa000)).toBe(0x41);
  });

  it('C64 Games System: a write to $de00+n chooses bank n, and so does a read; $df00 does nothing', () => {
    const m = machine({ hw: 15, exrom: 0, game: 1, chips: banks([0, 1, 2, 3]) });
    m.write(0xde03, 0);
    expect(m.read(0x8000)).toBe(0x43);
    m.read(0xde02);
    expect(m.read(0x8000)).toBe(0x42);
    m.write(0xdf01, 0);
    expect(m.read(0x8000)).toBe(0x42);
  });

  it('Dinamic: a read of $de00+n chooses bank n, a write does not', () => {
    const m = machine({ hw: 17, exrom: 0, game: 1, chips: banks([0, 1, 2]) });
    m.read(0xde02);
    expect(m.read(0x8000)).toBe(0x42);
    m.write(0xde01, 0);
    expect(m.read(0x8000)).toBe(0x42);
  });

  it('Fun Play: the file numbers a chip by the register value that chooses it; $86 takes the cartridge away', () => {
    const m = machine({ hw: 7, exrom: 0, game: 1, chips: [0x00, 0x08, 0x10, 0x01, 0x09].map(b => ({ bank: b, load: 0x8000, bytes: rom(0x40 + b) })) });
    m.ram[0x8000] = 0x66;
    expect(m.read(0x8000)).toBe(0x40);
    for (const v of [0x08, 0x10, 0x01, 0x09]) { m.write(0xde00, v); expect(m.read(0x8000)).toBe(0x40 + v); }
    m.write(0xde00, 0x86);
    expect(m.read(0x8000)).toBe(0x66);
    m.write(0xde00, 0x08);
    expect(m.read(0x8000)).toBe(0x48);
  });

  it('Super Games: a write to $df00 chooses a 16 KB bank, bit 2 takes the cartridge away, bit 3 locks it', () => {
    const chip = (b: number) => { const bytes = rom(0x40 + b, 0x4000); bytes.fill(0xa0 + b, 0x2000); return { bank: b, load: 0x8000, bytes }; };
    const m = machine({ hw: 8, exrom: 0, game: 0, chips: [chip(0), chip(1)] });
    m.ram[0x8000] = 0x66;
    expect(m.read(0x8000)).toBe(0x40);
    expect(m.read(0xa000)).toBe(0xa0);
    m.write(0xdf00, 1);
    expect(m.read(0x8000)).toBe(0x41);
    expect(m.read(0xa000)).toBe(0xa1);
    // ($de00 is not its register)
    m.write(0xde00, 0);
    expect(m.read(0x8000)).toBe(0x41);
    m.write(0xdf00, 0x0c);
    expect(m.read(0x8000)).toBe(0x66);
    m.write(0xdf00, 0);
    expect(m.read(0x8000)).toBe(0x66);
  });

  it('EasyFlash: it starts in Ultimax mode, $de00 is the bank, $de02 the mode, and it has RAM at $df00', () => {
    const m = machine({ hw: 32, exrom: 1, game: 0, chips: [
      { bank: 0, load: 0x8000, bytes: rom(0x10) }, { bank: 0, load: 0xa000, bytes: rom(0x1a) },
      { bank: 1, load: 0x8000, bytes: rom(0x20) }, { bank: 1, load: 0xa000, bytes: rom(0x2a) }] });
    m.ram[0x8000] = 0x66;
    // Ultimax: ROML at $8000, ROMH at $e000
    expect(m.read(0x8000)).toBe(0x10);
    expect(m.read(0xe000)).toBe(0x1a);
    // 16K (M, X and G): ROMH at $a000, the KERNAL back
    m.write(0xde02, 0x07);
    expect(m.read(0xa000)).toBe(0x1a);
    expect(m.map[0xe0]).toBe(3);
    m.write(0xde00, 1);
    expect(m.read(0x8000)).toBe(0x20);
    expect(m.read(0xa000)).toBe(0x2a);
    // 8K (M and X)
    m.write(0xde02, 0x06);
    expect(m.read(0x8000)).toBe(0x20);
    expect(m.map[0xa0]).toBe(2);
    // off (M alone)
    m.write(0xde02, 0x04);
    expect(m.read(0x8000)).toBe(0x66);
    m.write(0xdf10, 0x77);
    expect(m.read(0xdf10)).toBe(0x77);
    // a reset is Ultimax and bank 0 again
    m.reset();
    m.write(0, 0x2f); m.write(1, 0x37);
    expect(m.read(0xe000)).toBe(0x1a);
  });
});
