// The C64 Ultimate's screen drawn from its memory (spec 13.2j): what a device reached over Wi-Fi alone can show,
// where its streams need a network cable. Against the tests' made device, whose memory read gives its memory.
import { afterEach, describe, expect, it } from 'vitest';
import { vicScreen, vicState } from '../src';
import { Ultimate, UltimateError, UltimatePictures } from '../src/node';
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

  it('a multicolour bitmap in bank 3 with sprites: the bitmap in one read, the sprites that are on, neighbours in one read', async () => {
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
    expect(reads(fake)).toEqual(['D000/1e', 'D020/f', 'DD00/1', 'CC00/400', 'D800/3e8', 'E000/1f40', 'C400/80', 'C800/40']);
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
    expect(reads(fake, n)).toEqual(['D000/1e', 'D020/f', 'DD00/1', '0400/400', '2000/1f40']);
    expect(Buffer.from(p.pixels).equals(Buffer.from(straight(fake, 0, null).pixels))).toBe(true);
  });

  it('says why when the device does not answer the read', async () => {
    fake = await fakeUltimate({ password: 'made-up' });
    const e = await new Ultimate({ host: fake.address }).picture(chars).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(UltimateError);
    expect((e as UltimateError).kind).toBe('password');
  });
});

describe('pictures one after the other: what was read is kept', () => {
  let fake: FakeUltimate | null = null;
  afterEach(async () => { await fake?.close(); fake = null; });
  /** the next picture and the reads it took */
  const next = async (p: UltimatePictures) => { const n = fake!.calls.length; const pic = await p.next(); return { pic, reads: reads(fake!, n) }; };

  it('at READY: a whole picture in five reads, then three of two reads each, then a whole one again', async () => {
    fake = await fakeUltimate();
    atReady(fake);
    const p = new UltimatePictures(new Ultimate({ host: fake.address }), chars);
    const whole = ['D000/1e', 'D020/f', 'DD00/1', '0400/400', 'D800/3e8'], fast = ['D000/1e', '0400/400'];
    const first = await next(p);
    expect(first.reads).toEqual(whole);
    expect(first.pic.calls).toBe(5);
    expect(Buffer.from(first.pic.pixels).equals(Buffer.from(straight(fake, 0).pixels))).toBe(true);
    // what is typed shows in the next picture: the screen is read every time
    fake.mem[0x0401] = 0x81;
    const second = await next(p);
    expect(second.reads).toEqual(fast);
    expect(Buffer.from(second.pic.pixels).equals(Buffer.from(straight(fake, 0).pixels))).toBe(true);
    // a colour changed shows with the next whole picture, the fourth after the first
    fake.mem[0xd020] = 2;
    expect((await next(p)).pic.pixels[0]).toBe(14);
    expect((await next(p)).reads).toEqual(fast);
    const fifth = await next(p);
    expect(fifth.reads).toEqual(whole);
    expect(fifth.pic.pixels[0]).toBe(2);
    expect(Buffer.from(fifth.pic.pixels).equals(Buffer.from(straight(fake, 0).pixels))).toBe(true);
  });

  it('reads at once what the VIC is pointed to anew: another character set, another mode, a sprite not read yet', async () => {
    fake = await fakeUltimate();
    const m = fake.mem;
    atReady(fake);
    for (let i = 0; i < 0x800; i++) m[0x2000 + i] = 0x0f;
    m.fill(0xff, 0x3000, 0x3080);
    const p = new UltimatePictures(new Ultimate({ host: fake.address }), null);
    await next(p);
    // the character set moved to $2000: the screen, the colours and the new set, not the colours' registers
    m[0xd018] = 0x18;
    let r = await next(p);
    expect(r.reads).toEqual(['D000/1e', '0400/400', 'D800/3e8', '2000/800']);
    expect(Buffer.from(r.pic.pixels).equals(Buffer.from(straight(fake, 0, null).pixels))).toBe(true);
    // the next one is cheap again: the character set is kept
    expect((await next(p)).reads).toEqual(['D000/1e', '0400/400']);
    // a sprite switched on: its data is read once and the colours' registers with it, and it moves with the registers
    // read every time
    m[0xd015] = 1; m[0x07f8] = 0xc0; m[0xd000] = 100; m[0xd001] = 100; m[0xd027] = 1;
    r = await next(p);
    expect(r.reads).toEqual(['D000/1e', 'D020/f', '0400/400', '3000/40']);
    expect(r.pic.pixels[(100 + 10 - 16) * 384 + 100 + 8 + 5]).toBe(1);
    // (the fifth picture is a whole one: everything again)
    expect((await next(p)).reads).toEqual(['D000/1e', 'D020/f', 'DD00/1', '0400/400', 'D800/3e8', '2000/800', '3000/40']);
    m[0xd000] = 140;
    r = await next(p);
    expect(r.reads).toEqual(['D000/1e', '0400/400']);
    expect(r.pic.pixels[(100 + 10 - 16) * 384 + 140 + 8 + 5]).toBe(1);
    // its pointer changed to data not read yet: read at once
    m.fill(0xff, 0x3040, 0x3080); m[0x07f8] = 0xc1;
    expect((await next(p)).reads).toEqual(['D000/1e', '0400/400', '3040/40']);
  });

  it('a bitmap: the bitmap is read every time in one read, its colours with the whole pictures', async () => {
    fake = await fakeUltimate();
    const m = fake.mem;
    atReady(fake);
    m[0xd011] = 0x3b; m[0xd018] = 0x18; m[0xd016] = 0xd8;
    for (let i = 0; i < 8000; i++) m[0x2000 + i] = (i * 5) & 0xff;
    const p = new UltimatePictures(new Ultimate({ host: fake.address }), null);
    expect((await next(p)).reads).toEqual(['D000/1e', 'D020/f', 'DD00/1', '0400/400', 'D800/3e8', '2000/1f40']);
    m[0x2000] = 0xff;
    const r = await next(p);
    expect(r.reads).toEqual(['D000/1e', '2000/1f40']);
    expect(Buffer.from(r.pic.pixels).equals(Buffer.from(straight(fake, 0, null).pixels))).toBe(true);
  });

  it('a device that gives less memory at a time gets the bitmap in parts from then on', async () => {
    fake = await fakeUltimate();
    const m = fake.mem;
    atReady(fake);
    m[0xd011] = 0x3b; m[0xd018] = 0x18;
    for (let i = 0; i < 8000; i++) m[0x2000 + i] = (i * 3) & 0xff;
    fake.readMost = 0x1000;
    const p = new UltimatePictures(new Ultimate({ host: fake.address }), null);
    const first = await next(p);
    expect(first.reads).toEqual(['D000/1e', 'D020/f', 'DD00/1', '0400/400', '2000/1f40', '2000/1000', '3000/f40']);
    expect(Buffer.from(first.pic.pixels).equals(Buffer.from(straight(fake, 0, null).pixels))).toBe(true);
    expect((await next(p)).reads).toEqual(['D000/1e', '2000/1000', '3000/f40']);
  });

  it('what lies under the I/O area is said in every picture, also one that reads little', async () => {
    fake = await fakeUltimate();
    atReady(fake);
    fake.mem[0xdd00] = 0x94; fake.mem[0xd018] = 0x14;
    const p = new UltimatePictures(new Ultimate({ host: fake.address }), chars);
    expect((await next(p)).pic.hidden).toBe(true);
    const r = await next(p);
    expect(r.reads).toEqual(['D000/1e', 'C400/400']);
    expect(r.pic.hidden).toBe(true);
  });
});
