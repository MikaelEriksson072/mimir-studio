// The C64 Ultimate's screen drawn from its memory (spec 13.2j): what a device reached over Wi-Fi alone can show,
// where its streams need a network cable. Against the tests' made device, whose memory read gives its memory.
import { afterEach, describe, expect, it } from 'vitest';
import { vicScreen, vicState } from '../src';
import { Ultimate, UltimateError } from '../src/node';
import { fakeUltimate, type FakeUltimate } from './helpers/fake-ultimate';

/** a character ROM whose character n has the byte n in each of its eight rows */
const chars = new Uint8Array(0x1000).map((_, i) => (i >> 3) & 0xff);
/** the reads of memory the device was asked for since `from`: `address/length` in hex */
const reads = (fake: FakeUltimate, from = 0) => fake.calls.slice(from).filter((c) => c.route === 'machine:readmem').map((c) => `${c.query.address}/${Number(c.query.length).toString(16)}`);
/** the picture of the device's memory, drawn straight from it */
const straight = (fake: FakeUltimate, bank: number, rom: Uint8Array | null = chars) => {
  const colorRam = fake.mem.slice(0xd800, 0xdc00).map((v) => v & 15);
  return vicScreen(vicState(fake.mem.subarray(0xd000, 0xd040), bank, fake.mem), fake.mem, colorRam, rom);
};
/** the C64 as it is at READY: the screen at $0400, the character ROM, light blue on blue */
function atReady(fake: FakeUltimate): void {
  const m = fake.mem;
  m[0xd011] = 0x1b; m[0xd016] = 0xc8; m[0xd018] = 0x15; m[0xd020] = 14; m[0xd021] = 6; m[0xdd00] = 0x97;
  m.fill(0x20, 0x0400, 0x07e8);
  m.fill(0xfe, 0xd800, 0xdbe8);
  // "A" reversed in the top left cell, white
  m[0x0400] = 0x81; m[0xd800] = 0xf1;
}

describe('the C64\'s screen drawn from its memory', () => {
  let fake: FakeUltimate | null = null;
  afterEach(async () => { await fake?.close(); fake = null; });

  it('reads the registers, the bank, the screen and the colours, and draws them as a snapshot\'s screen is drawn', async () => {
    fake = await fakeUltimate();
    atReady(fake);
    const p = await new Ultimate({ host: fake.address }).picture(chars);
    expect([p.width, p.height]).toEqual([384, 272]);
    expect(p.state).toMatchObject({ mode: 'text', bank: 0, screen: 0x0400, charRom: true, border: 14, den: true });
    // five reads, and $D01E/$D01F (a read empties them) in none of them
    expect(reads(fake)).toEqual(['D000/1e', 'D020/f', 'DD00/1', '0400/400', 'D800/3e8']);
    expect(p.calls).toBe(5);
    expect(p.hidden).toBe(false);
    expect(Buffer.from(p.pixels).equals(Buffer.from(straight(fake, 0).pixels))).toBe(true);
    // the border, the background, and the top left cell ($81: bits 10000001) in white
    const at = (x: number, y: number) => p.pixels[y * 384 + x];
    expect(at(2, 2)).toBe(14);
    expect(at(200, 140)).toBe(6);
    expect([at(32, 35), at(33, 35), at(39, 35), at(40, 35)]).toEqual([1, 6, 1, 6]);
    // it follows the machine
    fake.mem[0xd020] = 2;
    expect((await new Ultimate({ host: fake.address }).picture(chars)).pixels[0]).toBe(2);
  });

  it('with the screen switched off reads the registers alone', async () => {
    fake = await fakeUltimate();
    atReady(fake);
    fake.mem[0xd011] = 0x0b;
    const p = await new Ultimate({ host: fake.address }).picture(chars);
    expect(reads(fake)).toEqual(['D000/1e', 'D020/f', 'DD00/1']);
    expect(p.pixels.every((c) => c === 14)).toBe(true);
  });

  it('a multicolour bitmap in bank 3 with sprites: the bitmap in parts, the sprites that are on, neighbours in one read', async () => {
    fake = await fakeUltimate();
    const m = fake.mem;
    atReady(fake);
    // bank 3 ($DD00 bits 00), the screen at $CC00, the bitmap at $E000, multicolour
    m[0xdd00] = 0x94; m[0xd018] = 0x38; m[0xd011] = 0x3b; m[0xd016] = 0xd8;
    for (let i = 0; i < 8000; i++) m[0xe000 + i] = (i * 7) & 0xff;
    for (let i = 0; i < 1000; i++) m[0xcc00 + i] = (i * 3) & 0xff;
    // sprites 0, 1 and 4 on: pointers $10, $11 (neighbours, $C400 and $C440) and $20 ($C800)
    m[0xd015] = 0x13; m[0xcff8] = 0x10; m[0xcff9] = 0x11; m[0xcffc] = 0x20;
    m[0xd000] = 60; m[0xd001] = 80; m[0xd002] = 100; m[0xd003] = 80; m[0xd008] = 140; m[0xd009] = 120; m[0xd027] = 1; m[0xd028] = 7; m[0xd02b] = 5;
    m.fill(0xff, 0xc400, 0xc480);
    m.fill(0xaa, 0xc800, 0xc840);
    const p = await new Ultimate({ host: fake.address }).picture(chars);
    expect(p.state).toMatchObject({ mode: 'mc-bitmap', bank: 3, screen: 0xcc00, bitmap: 0xe000 });
    expect(reads(fake)).toEqual(['D000/1e', 'D020/f', 'DD00/1', 'CC00/400', 'D800/3e8', 'E000/1000', 'F000/f40', 'C400/80', 'C800/40']);
    expect(p.hidden).toBe(false);
    expect(Buffer.from(p.pixels).equals(Buffer.from(straight(fake, 3).pixels))).toBe(true);
    // a sprite's pixel: sprite 0 (white, all bits set) at x 60, y 80: its middle
    expect(p.pixels[(80 + 10 - 16) * 384 + 60 + 8 + 5]).toBe(1);
  });

  it('what lies under the I/O area is not read, and said', async () => {
    fake = await fakeUltimate();
    atReady(fake);
    // bank 3, the screen at $C400, the character set at $D000: under the VIC's own registers
    fake.mem[0xdd00] = 0x94; fake.mem[0xd018] = 0x14;
    fake.mem.fill(0x01, 0xc400, 0xc7e8);
    const p = await new Ultimate({ host: fake.address }).picture(chars);
    expect(p.state).toMatchObject({ bank: 3, screen: 0xc400, charset: 0xd000, charRom: false });
    expect(reads(fake)).toEqual(['D000/1e', 'D020/f', 'DD00/1', 'C400/400', 'D800/3e8']);
    expect(p.hidden).toBe(true);
    // the registers are not taken for characters: the cells are empty
    expect(p.pixels[140 * 384 + 200]).toBe(6);
  });

  it('a character set of the program\'s own is read, a hires bitmap needs no colour RAM', async () => {
    fake = await fakeUltimate();
    atReady(fake);
    fake.mem[0xd018] = 0x18; // the character set at $2000
    for (let i = 0; i < 0x800; i++) fake.mem[0x2000 + i] = 0x0f;
    let p = await new Ultimate({ host: fake.address }).picture(null);
    expect(reads(fake)).toEqual(['D000/1e', 'D020/f', 'DD00/1', '0400/400', 'D800/3e8', '2000/800']);
    expect(Buffer.from(p.pixels).equals(Buffer.from(straight(fake, 0, null).pixels))).toBe(true);
    expect([p.pixels[140 * 384 + 32], p.pixels[140 * 384 + 39]]).toEqual([6, 14]);
    const n = fake.calls.length;
    fake.mem[0xd011] = 0x3b; fake.mem[0xd018] = 0x18; fake.mem[0xd016] = 0xc8; // hires bitmap at $2000
    p = await new Ultimate({ host: fake.address }).picture(null);
    expect(p.state.mode).toBe('bitmap');
    expect(reads(fake, n)).toEqual(['D000/1e', 'D020/f', 'DD00/1', '0400/400', '2000/1000', '3000/f40']);
    expect(Buffer.from(p.pixels).equals(Buffer.from(straight(fake, 0, null).pixels))).toBe(true);
  });

  it('says why when the device does not answer the read', async () => {
    fake = await fakeUltimate({ password: 'made-up' });
    const e = await new Ultimate({ host: fake.address }).picture(chars).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(UltimateError);
    expect((e as UltimateError).kind).toBe('password');
  });
});
