/* A cartridge in the C64's expansion port (cart.ts): what the PLA shows by the EXROM and GAME lines and $01, and what
 * each kind of cartridge does when its I/O is read or written. The cases are as VICE 3.10 (x64sc) has them: each kind
 * was measured there with a test cartridge whose checksum of what it reads is VICE's exit code (Mimir's
 * sindri-cart.integration.test.ts). */
import { describe, expect, it } from 'vitest';
import { C64, OPEN, ROMH, ROML } from '../src/c64.ts';
import { Cart, CART_FREEZERS, CART_TYPES, type CartImage } from '../src/cart.ts';
import { standInRoms } from '../src/standin.ts';

/** `n` bytes of ROM that all say `v` */
const rom = (v: number, n = 0x2000) => new Uint8Array(n).fill(v);
/** RAM as a test machine starts with it (the stand-ins' C64 has it all zero) */
const POWER = new Uint8Array(0x10000);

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
    expect(() => new Cart({ hw: 29, exrom: 0, game: 0, chips: [] })).toThrow(/hardware type 29/);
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

  it('Magic Desk with a second SID at $de00: both get what is written there, so music brings its ROM in again, as in VICE', () => {
    const m = machine({ hw: 19, exrom: 0, game: 1, chips: banks([0, 1, 2]) });
    m.ram[0x8000] = 0x66;
    m.setExtraSids([0xde00]);
    m.write(0xde00, 0x80);
    expect(m.read(0x8000)).toBe(0x66);
    // a voice's frequency, and any other of its registers
    m.write(0xde01, 0x02);
    expect([m.read(0x8000), m.extraSids[0].regs[1]]).toEqual([0x42, 0x02]);
    m.write(0xde04, 0x81);
    expect([m.read(0x8000), m.extraSids[0].regs[4]]).toEqual([0x66, 0x81]);
    // with BASIC's ROM out it is not seen; elsewhere it is not written to
    m.write(0xde01, 0x02); m.write(1, 0x36);
    expect(m.read(0x8000)).toBe(0x66);
    for (const a of [0xd420, 0xdf00]) { m.setExtraSids([a]); m.write(1, 0x37); m.write(0xde00, 0x80); m.write(a + 1, 0x02); expect([m.read(0x8000), m.extraSids[0].regs[1]]).toEqual([0x66, 0x02]); }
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

describe('the freezers: their registers and their RAM', () => {
  /** chips of 8 KB at $8000, bank b saying $40 + b; and of 16 KB, the second half $80 + b */
  const banks8 = (n: number) => Array.from({ length: n }, (_, b) => ({ bank: b, load: 0x8000, bytes: rom(0x40 + b) }));
  const banks16 = (n: number) => Array.from({ length: n }, (_, b) => { const bytes = rom(0x40 + b, 0x4000); bytes.fill(0x80 + b, 0x2000); return { bank: b, load: 0x8000, bytes }; });

  it('Action Replay: the bank and the lines by its register, its one chip of a bank as ROML and as ROMH, the last page in I/O 2', () => {
    const m = machine({ hw: 1, exrom: 0, game: 1, chips: banks8(4) });
    // (it starts as an 8 KB cartridge whatever the image says)
    expect([m.read(0x8000), m.read(0xdf00), m.map[0xa0]]).toEqual([0x40, 0x40, 2]);
    m.write(0xde00, 0x08);
    expect([m.read(0x8000), m.read(0xdf10)]).toEqual([0x41, 0x41]);
    // 16K: the bank at $a000 too; Ultimax: at $e000
    m.write(0xde7f, 0x19);
    expect([m.read(0x8000), m.read(0xa000), m.map[0xe0]]).toEqual([0x43, 0x43, 3]);
    m.write(0xde00, 0x13);
    expect([m.read(0x8000), m.read(0xe000), m.map[0x10]]).toEqual([0x42, 0x42, OPEN]);
    // no cartridge: EXROM high, GAME high
    m.ram[0x8000] = 0x66;
    m.write(0xde00, 0x02);
    expect(m.read(0x8000)).toBe(0x66);
    // the register taken away: the bank stays, a write does nothing more
    m.write(0xde00, 0x0c);
    expect(m.read(0x8000)).toBe(0x41);
    m.write(0xde00, 0x10);
    expect(m.read(0x8000)).toBe(0x41);
    expect(m.read(0xdf00)).toBe(0);
    m.reset();
    m.write(0, 0x2f); m.write(1, 0x37);
    expect(m.read(0x8000)).toBe(0x40);
  });

  it('Action Replay: its RAM at ROML, written in Ultimax mode alone, with the C64\'s in 8K mode, and through I/O 2', () => {
    const m = machine({ hw: 1, exrom: 0, game: 1, chips: banks8(4) });
    m.write(0x9000, 0x11);
    m.write(0xde00, 0x23);
    m.write(0x9000, 0x5a); m.write(0x9f05, 0x77);
    expect([m.read(0x9000), m.read(0xdf05), m.ram[0x9000], m.read(0xe000)]).toEqual([0x5a, 0x77, 0x11, 0x40]);
    // Ultimax without the RAM: the write is lost
    m.write(0xde00, 0x03);
    m.write(0x9000, 0x99);
    expect(m.read(0x9000)).toBe(0x40);
    // 8K with the RAM: both get the byte
    m.write(0xde00, 0x20);
    expect(m.read(0x9000)).toBe(0x5a);
    m.write(0x9000, 0x34);
    expect([m.read(0x9000), m.ram[0x9000]]).toEqual([0x34, 0x34]);
    m.write(0xdf06, 0x66);
    expect(m.read(0x9f06)).toBe(0x66);
    // the faulty mode (the RAM with EXROM high): the C64's RAM and the cartridge's together
    m.ram[0x9000] = 0x81;
    m.write(0xde00, 0x22);
    expect(m.read(0x9000)).toBe(0x81 | 0x34);
    // without the RAM, I/O 2 is the ROM again and a write there is lost
    m.write(0xde00, 0x00);
    m.write(0xdf06, 0x12);
    expect(m.read(0xdf06)).toBe(0x40);
  });

  it('Atomic Power: an Action Replay but for its own mode, 16K with the ROM at ROML and the RAM at $a000', () => {
    const m = machine({ hw: 9, exrom: 0, game: 1, chips: banks8(4) });
    m.ram[0xa000] = 0x11;
    m.write(0xde00, 0x23);
    m.write(0x9000, 0x5a);
    m.write(0xde00, 0x2a);
    expect([m.map[0xa0], m.read(0x8000), m.read(0xb000)]).toEqual([ROMH, 0x41, 0x5a]);
    m.write(0xa000, 0x3c);
    expect([m.read(0xa000), m.ram[0xa000]]).toEqual([0x3c, 0x11]);
    m.write(0xdf07, 0x44);
    expect(m.read(0xdf07)).toBe(0x44);
    // any other value: the RAM at ROML again, or none
    m.write(0xde00, 0x20);
    expect([m.read(0x9000), m.read(0x9f07), m.read(0x8000)]).toEqual([0x5a, 0x44, 0x3c]);
    m.write(0xde00, 0x19);
    expect([m.read(0x8000), m.read(0xa000)]).toEqual([0x43, 0x43]);
  });

  it('Super Snapshot V5: it starts in Ultimax mode with its RAM in; the bank, the lines and the RAM by its register', () => {
    const m = machine({ hw: 20, exrom: 0, game: 0, chips: banks16(4) });
    m.write(0x9000, 0x5a);
    expect([m.read(0x9000), m.read(0xe000), m.map[0x10]]).toEqual([0x5a, 0x80, OPEN]);
    // 16K: bit 1 pulls EXROM low and takes the RAM out; a read of I/O 1 is the bank's page at $9e00
    m.write(0xde00, 0x02);
    expect([m.read(0x9000), m.read(0xa000), m.read(0xde10), m.map[0xe0]]).toEqual([0x40, 0x80, 0x40, 3]);
    m.write(0xde01, 0x06);
    expect([m.read(0x9000), m.read(0xa000)]).toEqual([0x41, 0x81]);
    // 8K (bit 0: GAME high), bank 2 by bit 4
    m.write(0xde00, 0x13);
    expect([m.read(0x9000), m.map[0xa0]]).toEqual([0x42, 2]);
    // Ultimax with the RAM, bank 3
    m.write(0xde00, 0x14);
    expect([m.read(0x9000), m.read(0xe000)]).toEqual([0x5a, 0x83]);
    // none: the C64's RAM
    m.ram[0x9000] = 0x21;
    m.write(0xde00, 0x01);
    expect(m.read(0x9000)).toBe(0x21);
    // bit 3 takes the register away, and ROML's ROM: ROMH stays
    m.write(0xde00, 0x0a);
    expect([m.read(0xa000), m.read(0x9000)]).toEqual([0x80, 0]);
    m.write(0xde00, 0x06);
    expect(m.read(0xa000)).toBe(0x80);
  });

  it('The Final Cartridge III: $dfff alone is its register; the bank\'s pages in the I/O; bit 6 is the NMI line', () => {
    const m = machine({ hw: 3, exrom: 0, game: 0, chips: banks16(4) });
    expect([m.read(0x9000), m.read(0xa000), m.read(0xde10), m.read(0xdf10)]).toEqual([0x40, 0x80, 0x40, 0x40]);
    m.write(0xdfff, 0x41);
    expect([m.read(0x9000), m.read(0xa000), m.read(0xde10)]).toEqual([0x41, 0x81, 0x41]);
    m.write(0xdfff, 0x62);
    expect([m.read(0x9000), m.map[0xa0]]).toEqual([0x42, 2]);
    m.write(0xdfff, 0x50);
    expect([m.read(0x9000), m.read(0xe000)]).toEqual([0x40, 0x80]);
    m.write(0xdf00, 0x42);
    expect(m.read(0x9000)).toBe(0x40);
    // bit 6 clear pulls the NMI line low: the CPU takes an NMI; set, it lets go
    expect(m.nmiLine).toBe(false);
    m.write(0xdfff, 0x00);
    expect([m.nmiLine, m.nmiDue() || m.cart!.nmi]).toEqual([true, true]);
    m.write(0xdfff, 0x40);
    expect(m.nmiLine).toBe(false);
    // hidden (bit 7): bank 1 stays
    m.write(0xdfff, 0xc1);
    m.write(0xdfff, 0x42);
    expect([m.read(0x9000), m.read(0xa000)]).toEqual([0x41, 0x81]);
  });

  it('Retro Replay: eight banks, 32 KB of RAM in banks, $de01\'s first write, what its register reads', () => {
    const m = machine({ hw: 36, exrom: 0, game: 1, chips: banks8(8) });
    expect([m.read(0x9000), m.read(0xdf00), m.read(0xde00)]).toEqual([0x40, 0x40, 0x00]);
    // bank 5: bit 3 and bit 7
    m.write(0xde00, 0x88);
    expect([m.read(0x9000), m.read(0xde01)]).toEqual([0x45, 0x88]);
    // $de01, once: the RAM's bank in the I/O too (bit 1), the page at $9e00 in I/O 1 and none in I/O 2 (bit 6)
    m.write(0xde01, 0x52);
    expect([m.read(0x9000), m.read(0xde00), m.read(0xde80), m.read(0xdf80)]).toEqual([0x42, 0x52, 0x42, 0]);
    m.write(0xde01, 0x00);
    expect(m.read(0xde00)).toBe(0x42);
    // the RAM is written in Ultimax mode, each of the ROM's first four banks with a bank of its own
    m.write(0xde00, 0x23); m.write(0x9000, 0x5a);
    m.write(0xde00, 0x2b); m.write(0x9000, 0x6b);
    expect([m.read(0x9000), m.read(0xe000)]).toEqual([0x6b, 0x41]);
    m.write(0xde00, 0x20);
    expect(m.read(0x9000)).toBe(0x5a);
    // in 8K mode a write at ROML is the C64's RAM's alone; the I/O's page writes the cartridge's
    m.write(0x9000, 0x34);
    expect([m.read(0x9000), m.ram[0x9000]]).toEqual([0x5a, 0x34]);
    m.write(0xde80, 0x71);
    expect([m.read(0xde80), m.read(0x9e80)]).toEqual([0x71, 0x71]);
    // 16K: nothing at ROML, the bank at $a000
    m.write(0xde00, 0x01);
    expect([m.read(0x9000), m.read(0xa000)]).toEqual([0xff, 0x40]);
    // the register taken away
    m.write(0xde00, 0x0c);
    m.write(0xde00, 0x00);
    expect(m.read(0x9000)).toBe(0x41);
  });
});

describe('the older freezers: their registers', () => {
  const banks8 = (n: number) => Array.from({ length: n }, (_, b) => ({ bank: b, load: 0x8000, bytes: rom(0x40 + b) }));
  const banks16 = (n: number) => Array.from({ length: n }, (_, b) => { const bytes = rom(0x40 + b, 0x4000); bytes.fill(0x80 + b, 0x2000); return { bank: b, load: 0x8000, bytes }; });

  it('KCS Power: a read of I/O 1 is 8K (or none), a write 16K (or Ultimax), by bit 1 of the address; 128 bytes of RAM in I/O 2', () => {
    const m = machine({ hw: 2, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: rom(0x40) }, { bank: 0, load: 0xa000, bytes: rom(0x80) }] });
    expect([m.read(0x9000), m.read(0xa000)]).toEqual([0x40, 0x80]);
    // (a read gives the ROM's page at $9e00, and switches)
    expect([m.read(0xde10), m.map[0x80], m.map[0xa0]]).toEqual([0x40, ROML, 2]);
    m.write(0xde02, 0);
    expect([m.read(0x9000), m.read(0xe000), m.map[0x10]]).toEqual([0x40, 0x80, OPEN]);
    m.write(0xde00, 0);
    expect([m.map[0xa0], m.map[0xe0]]).toEqual([ROMH, 3]);
    m.write(0xdf10, 0x5a); m.write(0xdf90, 0x77);
    expect([m.read(0xdf10), m.read(0xdf80)]).toEqual([0x5a, 0x00]);
    m.ram[0x9000] = 0x21;
    m.read(0xde02);
    expect([m.read(0x9000), m.read(0xdf80)]).toEqual([0x21, 0xc0]);
  });

  it('Action Replay MK2: bank 1, the last page at ROML the C64\'s RAM; 162 accesses of I/O 2 take it away, 65 of I/O 1 bring it back', () => {
    const m = machine({ hw: 50, exrom: 0, game: 1, chips: banks8(2) });
    m.ram[0x9f10] = 0x33; m.ram[0x9000] = 0x21;
    expect([m.read(0x9000), m.read(0x9f10), m.read(0xdf10)]).toEqual([0x41, 0x33, 0x41]);
    // an access of I/O 1 between them starts the count of I/O 2 again
    for (let i = 0; i < 160; i++) m.read(0xdf00);
    m.write(0xde00, 0);
    for (let i = 0; i < 161; i++) m.read(0xdf00);
    expect(m.read(0x9000)).toBe(0x41);
    m.write(0xdf00, 0);
    expect(m.read(0x9000)).toBe(0x21);
    for (let i = 0; i < 64; i++) m.read(0xde00);
    expect(m.read(0x9000)).toBe(0x21);
    m.read(0xde00);
    expect(m.read(0x9000)).toBe(0x41);
  });

  it('Action Replay MK3: bit 0 the bank, bit 3 the cartridge in, bit 2 takes the register away', () => {
    const m = machine({ hw: 35, exrom: 0, game: 1, chips: banks8(2) });
    expect([m.read(0x9000), m.read(0xdf10)]).toEqual([0x41, 0x41]);
    m.write(0xde00, 0x08);
    expect([m.read(0x9000), m.read(0xdf10)]).toEqual([0x40, 0x40]);
    m.ram[0x9000] = 0x21;
    m.write(0xde00, 0x01);
    expect(m.read(0x9000)).toBe(0x21);
    m.write(0xde00, 0x0d);
    m.write(0xde00, 0x08);
    expect([m.read(0x9000), m.read(0xdf10)]).toEqual([0x41, 0]);
  });

  it('Action Replay MK4: bits 0 and 4 the bank, bit 1 GAME high, bit 3 EXROM low, bit 2 takes the register away', () => {
    const m = machine({ hw: 30, exrom: 0, game: 1, chips: banks8(4) });
    expect(m.read(0x9000)).toBe(0x41);
    m.write(0xde00, 0x0a);
    expect(m.read(0x9000)).toBe(0x40);
    m.write(0xde00, 0x1b);
    expect([m.read(0x9000), m.read(0xdf10)]).toEqual([0x43, 0x43]);
    m.write(0xde00, 0x18);
    expect([m.read(0x9000), m.read(0xa000)]).toEqual([0x42, 0x42]);
    m.write(0xde00, 0x10);
    expect([m.read(0xe000), m.map[0x10]]).toEqual([0x42, OPEN]);
    m.ram[0x9000] = 0x21;
    m.write(0xde00, 0x02);
    expect(m.read(0x9000)).toBe(0x21);
    m.write(0xde00, 0x0e);
    m.write(0xde00, 0x1b);
    expect(m.read(0x9000)).toBe(0x40);
  });

  it('The Final Cartridge: any access of I/O 1 takes it away, any of I/O 2 brings it back', () => {
    const m = machine({ hw: 13, exrom: 0, game: 0, chips: banks16(1) });
    m.ram[0x9000] = 0x21;
    expect([m.read(0x9000), m.read(0xa000)]).toEqual([0x40, 0x80]);
    expect([m.read(0xde10), m.read(0x9000)]).toEqual([0x40, 0x21]);
    expect([m.read(0xdf10), m.read(0x9000), m.read(0xa000)]).toEqual([0x40, 0x40, 0x80]);
    m.write(0xde80, 0);
    expect(m.read(0x9000)).toBe(0x21);
    m.write(0xdf80, 0);
    expect(m.read(0x9000)).toBe(0x40);
  });

  it('Freeze Frame: a read of $de00 is 16K mode, of $df00 no cartridge; nothing else switches', () => {
    const m = machine({ hw: 45, exrom: 0, game: 1, chips: banks8(1) });
    m.ram[0x9000] = 0x21;
    expect([m.read(0x9000), m.map[0xa0]]).toEqual([0x40, 2]);
    m.read(0xde00);
    expect([m.read(0x9000), m.read(0xa000)]).toEqual([0x40, 0x40]);
    m.read(0xde01); m.read(0xdf01); m.write(0xdf00, 0);
    expect(m.read(0xa000)).toBe(0x40);
    m.read(0xdf00);
    expect(m.read(0x9000)).toBe(0x21);
    m.write(0xde00, 0);
    expect(m.read(0x9000)).toBe(0x21);
  });

  it('Freeze Machine: a read of I/O 1 is 16K with the half\'s second chip at ROML too; each reset shows the other half', () => {
    const m = machine({ hw: 46, exrom: 0, game: 1, chips: banks16(2) });
    m.ram[0x9000] = 0x21;
    expect([m.read(0x9000), m.map[0xa0]]).toEqual([0x40, 2]);
    m.read(0xde10);
    expect([m.read(0x9000), m.read(0xa000)]).toEqual([0x80, 0x80]);
    m.read(0xdf00);
    expect(m.read(0x9000)).toBe(0x21);
    m.reset();
    m.write(0, 0x2f); m.write(1, 0x37);
    expect(m.read(0x9000)).toBe(0x41);
    m.reset();
    m.write(0, 0x2f); m.write(1, 0x37);
    expect(m.read(0x9000)).toBe(0x40);
  });

  it('Super Snapshot V4: $df00 the mode and the bank, $df01 the RAM in and out, the RAM\'s page at $9e00 in I/O 1', () => {
    const m = machine({ hw: 40, exrom: 0, game: 0, chips: banks16(2) });
    expect([m.read(0x9000), m.read(0xa000), m.read(0xdf10), m.read(0xdf01)]).toEqual([0x41, 0x81, 0x41, 0xff]);
    m.write(0xde10, 0x5a);
    expect(m.read(0xde10)).toBe(0x5a);
    m.write(0xdf00, 0x01);
    expect([m.read(0x9000), m.map[0xa0]]).toEqual([0x40, 2]);
    m.write(0xdf00, 0x84);
    expect([m.read(0x9000), m.read(0xa000)]).toEqual([0x41, 0x81]);
    // none of bits 0, 1 and 7: Ultimax with the RAM in
    m.write(0xdf00, 0x00);
    m.write(0x9000, 0x6b);
    expect([m.read(0x9000), m.read(0xe000), m.read(0x9e10)]).toEqual([0x6b, 0x80, 0x5a]);
    m.write(0xdf01, 0xfe);
    expect([m.read(0xdf01), m.read(0x9000)]).toEqual([0xfe, 0x6b]);
    m.write(0xdf01, 0xff);
    expect([m.read(0x9000), m.read(0xa000)]).toEqual([0x40, 0x80]);
    m.ram[0x9000] = 0x21;
    m.write(0xdf00, 0x08);
    expect(m.read(0x9000)).toBe(0x21);
  });

  it('Game Killer: its ROM at $e000 over the C64\'s own memory; the second write to its I/O takes it away', () => {
    const m = machine({ hw: 42, exrom: 1, game: 0, chips: [{ bank: 0, load: 0xe000, bytes: rom(0x80) }] });
    expect([m.read(0xe000), m.map[0x10], m.map[0xa0]]).toEqual([0x80, 0, 2]);
    m.write(0x9000, 0x21);
    expect(m.read(0x9000)).toBe(0x21);
    m.write(0xde00, 0x55);
    expect(m.read(0xe000)).toBe(0x80);
    m.write(0xdf00, 0x55);
    expect(m.map[0xe0]).toBe(3);
  });

  it('Snapshot 64: not there until its button', () => {
    const m = machine({ hw: 47, exrom: 1, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: rom(0x40, 0x1000) }] });
    expect([m.map[0x80], m.map[0xe0]]).toEqual([0, 3]);
  });

  it('Expert: the image is its RAM, at $8000 and $e000; an access of $de00 or $de01 takes it out or brings it in, and stops writes to it', () => {
    const m = machine({ hw: 6, exrom: 1, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: rom(0x33) }] });
    expect([m.read(0x9000), m.read(0xf000), m.map[0x10], m.map[0xa0]]).toEqual([0x33, 0x33, 0, 2]);
    m.write(0x9000, 0x5a);
    expect([m.read(0x9000), m.read(0xf000), m.ram[0x9000]]).toEqual([0x5a, 0x5a, POWER[0x9000]]);
    m.read(0xde00);
    expect([m.map[0x80], m.map[0xe0]]).toEqual([0, 3]);
    m.write(0x9000, 0x21);
    m.write(0xde01, 0);
    expect(m.read(0x9000)).toBe(0x5a);
    m.write(0x9000, 0x99);
    expect([m.read(0x9000), m.ram[0x9000]]).toEqual([0x5a, 0x99]);
    m.read(0xde02);
    expect(m.read(0x9000)).toBe(0x5a);
    // out again; any NMI the CPU takes brings it in, written again
    m.read(0xde00);
    m.ram.set([0xea, 0x4c, 0x00, 0x02], 0x0200);
    m.cpu.pc = 0x0200;
    m.write(0xdd04, 0x10); m.write(0xdd05, 0x00); m.write(0xdd0d, 0x81); m.write(0xdd0e, 0x11);
    for (let k = 0; k < 20; k++) { m.dmaWait(); m.advance(m.cpu.step()); if (m.nmiDue()) m.advance(m.takeNmi()); }
    expect([m.map[0x80], m.map[0xe0]]).toEqual([ROML, ROMH]);
    m.write(0x9000, 0x44);
    expect(m.read(0x9000)).toBe(0x44);
  });
});

describe('the freeze button', () => {
  /** run n instructions, taking IRQs and NMIs as the session does */
  const run = (m: C64, n: number): void => {
    const cpu = m.cpu;
    for (let k = 0; k < n; k++) {
      const iWas = cpu.i;
      m.dmaWait();
      m.advance(cpu.step());
      if (m.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : iWas)) m.advance(m.takeIrq());
      if (m.nmiDue()) m.advance(m.takeNmi());
    }
  };
  /** ROM that says `v`, with the NMI's vector to $e300 at its end, where an endless loop is */
  const frozen = (v: number, size = 0x2000) => { const b = rom(v, size); b.set([0x4c, 0x00, 0xe3], 0x300); b.set([0x00, 0xe3], size - 6); return b; };
  const mirrored = (hw: number, banks: number): CartImage => ({ hw, exrom: 0, game: 1, chips: Array.from({ length: banks }, (_, b) => ({ bank: b, load: 0x8000, bytes: frozen(0x40 + b) })) });
  const halves = (hw: number, banks: number): CartImage => ({ hw, exrom: 0, game: 0, chips: Array.from({ length: banks }, (_, b) => ({ bank: b, load: 0x8000, bytes: Uint8Array.from([...rom(0x40 + b), ...frozen(0x80 + b)]) })) });
  /**
   * Each freezer: `before`, a write that chooses a bank and takes the register away (or hides it); the bank the freeze
   * shows and whether its RAM is at ROML; `held`: the cartridge holds the NMI line low until `end`, a write of its
   * register (those that do not let the line go at once: the cartridge has the machine until its software switches
   * it away); `then`: the lines after `end` (EXROM, GAME)
   */
  const KINDS: { name: string; image: CartImage; before?: [number, number]; bank: number; ram: boolean; held: boolean; end: ['r' | 'w', number, number]; then: [number, number] }[] = [
    { name: 'Action Replay', image: mirrored(1, 4), before: [0xde00, 0x1c], bank: 0, ram: true, held: true, end: ['w', 0xde00, 0x48], then: [0, 1] },
    { name: 'Atomic Power', image: mirrored(9, 4), before: [0xde00, 0x1c], bank: 0, ram: true, held: true, end: ['w', 0xde00, 0x48], then: [0, 1] },
    { name: 'Super Snapshot V5', image: halves(20, 4), before: [0xde00, 0x1e], bank: 0, ram: true, held: true, end: ['w', 0xde00, 0x07], then: [0, 1] },
    { name: 'The Final Cartridge III', image: halves(3, 4), before: [0xdfff, 0xc1], bank: 1, ram: false, held: true, end: ['w', 0xdfff, 0x62], then: [0, 1] },
    { name: 'Retro Replay', image: mirrored(36, 8), before: [0xde00, 0x08], bank: 0, ram: false, held: true, end: ['w', 0xde00, 0x48], then: [0, 1] },
    { name: 'KCS Power', image: { hw: 2, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: rom(0x40) }, { bank: 0, load: 0xa000, bytes: frozen(0x80) }] }, bank: 0, ram: false, held: false, end: ['r', 0xde00, 0], then: [0, 1] },
    { name: 'Action Replay MK2', image: mirrored(50, 2), bank: 0, ram: false, held: false, end: ['r', 0xdf00, 0], then: [1, 0] },
    { name: 'Action Replay MK3', image: mirrored(35, 2), before: [0xde00, 0x0d], bank: 0, ram: false, held: true, end: ['w', 0xde00, 0x0c], then: [0, 1] },
    { name: 'Action Replay MK4', image: mirrored(30, 4), before: [0xde00, 0x1f], bank: 0, ram: false, held: true, end: ['w', 0xde00, 0x0e], then: [0, 1] },
    { name: 'The Final Cartridge', image: halves(13, 1), bank: 0, ram: false, held: false, end: ['r', 0xdf00, 0], then: [0, 0] },
    { name: 'Freeze Frame', image: mirrored(45, 1), bank: 0, ram: false, held: false, end: ['r', 0xdf00, 0], then: [1, 1] },
    { name: 'Freeze Machine', image: { ...halves(46, 2), game: 1 }, bank: 0, ram: false, held: false, end: ['r', 0xdf00, 0], then: [1, 1] },
    { name: 'Super Snapshot V4', image: halves(40, 2), bank: 0, ram: true, held: true, end: ['w', 0xdf00, 0x03], then: [0, 1] },
    { name: 'Game Killer', image: { hw: 42, exrom: 1, game: 0, chips: [{ bank: 0, load: 0xe000, bytes: frozen(0x80) }] }, before: [0xde00, 0], bank: 0, ram: false, held: false, end: ['w', 0xdf00, 0], then: [1, 0] },
    { name: 'Snapshot 64', image: { hw: 47, exrom: 1, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: frozen(0x40, 0x1000) }] }, bank: 0, ram: false, held: false, end: ['w', 0xdf00, 0], then: [1, 1] },
    { name: 'Expert', image: { hw: 6, exrom: 1, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: frozen(0x33) }] }, before: [0xde00, 0], bank: 0, ram: false, held: false, end: ['r', 0xde02, 0], then: [1, 0] },
  ];

  it('every freezer is in the list', () => {
    expect(KINDS.map(k => k.image.hw).sort((a, b) => a - b)).toEqual([...CART_FREEZERS].sort((a, b) => a - b));
  });

  for (const k of KINDS) {
    it(`${k.name}: the CPU takes the NMI from the cartridge in Ultimax mode${k.held ? ', and its software ends the freeze' : ''}`, () => {
      const m = machine(k.image), cart = m.cart!;
      // a program in RAM, a bank chosen and the register taken away (or hidden)
      m.ram.set([0xea, 0x4c, 0x00, 0x02], 0x0200);
      m.cpu.pc = 0x0200;
      if (k.before) m.write(k.before[0], k.before[1]);
      const was = [cart.exrom, cart.game];
      expect(cart.canFreeze).toBe(true);
      expect(m.freeze()).toBe(true);
      // (nothing changes until the CPU takes the NMI, after the instruction it is in)
      expect([cart.frozen, cart.exrom, cart.game]).toEqual([false, ...was]);
      run(m, 2);
      expect(m.cpu.pc).toBe(0xe300);
      expect([cart.frozen, cart.nmi, m.nmiLine, cart.exrom, cart.game, cart.bank, cart.ramAtLo]).toEqual([k.held, k.held, k.held, 1, 0, k.bank, k.ram]);
      // its return address is the program's, on the stack in the C64's RAM
      expect(m.ram[0x100 + ((m.cpu.s + 3) & 0xff)]).toBe(0x02);
      // frozen, the button does nothing more (one that lets the line go at once can be pressed again)
      if (k.held) expect(m.freeze()).toBe(false);
      // the register is back: the cartridge's software ends the freeze, or switches the cartridge away
      if (k.end[0] === 'w') m.write(k.end[1], k.end[2]); else m.read(k.end[1]);
      expect([cart.frozen, cart.nmi, m.nmiLine]).toEqual([false, false, false]);
      if (k.name !== 'Action Replay MK2' && k.name !== 'Game Killer' && k.name !== 'Expert') expect([cart.exrom, cart.game]).toEqual(k.then);
      expect(m.freeze()).toBe(true);
    });
  }

  it('does nothing without a freezer, with the NMI line held low by CIA 2, or on a Retro Replay told not to', () => {
    const plain = machine({ hw: 19, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: rom(0x40) }] });
    expect([plain.cart!.canFreeze, plain.freeze()]).toEqual([false, false]);
    expect(new C64(standInRoms()).freeze()).toBe(false);
    // a program that locks the NMI out: CIA 2's timer A interrupt taken and never acknowledged
    const m = machine(KINDS[0].image);
    m.ram.set([0xea, 0x4c, 0x00, 0x02], 0x0200);
    m.cpu.pc = 0x0200;
    m.write(0xdd04, 0x10); m.write(0xdd05, 0x00); m.write(0xdd0d, 0x81); m.write(0xdd0e, 0x11);
    run(m, 20);
    expect(m.nmiLine).toBe(true);
    expect(m.freeze()).toBe(false);
    // $de01's bit 2, in its first write
    const rr = machine(KINDS[4].image);
    rr.write(0xde01, 0x04);
    expect([rr.cart!.canFreeze, rr.freeze()]).toEqual([false, false]);
  });
});
