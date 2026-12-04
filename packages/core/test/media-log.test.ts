import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AsmC64 } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { DiskEdit } from '../src/c64/diskedit';
import { loadStopChoices, loadStopText, MEDIA_SLICE, sameLoadStop, type LoadStop } from '../src/c64/media-log';
import { makeTap, readTape, tapeFileName } from '../src/c64/tap';
import { parseD64, sectorOwners } from '../src/c64/d64';
import { DRIVE_CPU_PARTS, driveCodeLines, driveCodeText, driveCpuPart, type DriveCpuPart } from '../src/c64/drive-cpu';
import { MAX_SHOTS, MediaShots, packScreen, shotPixel } from '../src/c64/media-shots';

/** the raster lines the drive's PC was in each part, from slice `a` up to `b` */
const cpuIn = (t: { dCpu: Uint16Array }, a: number, b: number): Record<DriveCpuPart, number> => {
  const out = Object.fromEntries(DRIVE_CPU_PARTS.map(p => [p, 0])) as Record<DriveCpuPart, number>;
  for (let i = a; i < b; i++) DRIVE_CPU_PARTS.forEach((p, k) => { out[p] += t.dCpu[i * DRIVE_CPU_PARTS.length + k]; });
  return out;
};
import { findC64Roms } from '../src/node';

const roms = findC64Roms();

/** LOAD"<name>",<device>,1 with the KERNAL's routines, then a JMP to itself at `done` */
const loadFrom = (name: string, device: number) => `* = $c000
start:
  lda #1
  ldx #${device}
  ldy #1
  jsr $ffba
  lda #${name.length}
  ldx #<name
  ldy #>name
  jsr $ffbd
  lda #0
  jsr $ffd5
done:
  jmp done
name:
  .text "${name}"
`;

/** a D64 with the files given, each a PRG at $2000 of `size` bytes counting up */
function diskOf(files: { name: string; size: number }[], id = '01'): Uint8Array {
  const d = DiskEdit.format('d64', 'MEDIA', id);
  for (const f of files) {
    const b = new Uint8Array(2 + f.size);
    b[1] = 0x20;
    for (let i = 0; i < f.size; i++) b[2 + i] = i & 0xff;
    d.add(f.name, b);
  }
  return d.bytes;
}

const doneOf = (c: ReturnType<typeof checkAsm>) => [...c.check.labels].find(([, n]) => n === 'done')![0];

/**
 * A fast loader of its own, a bit at a time: the drive code goes into the drive's $0500 with M-W (after I0) and
 * starts with M-E; it reads the file's sectors through the job queue from `track`/`sector` on and sends each sector's
 * 256 bytes, the lowest bit first, on DATA, a bit each time the C64 turns CLK over, after pulling DATA for "ready"; a
 * last turn of CLK after the 256th byte lets it go on. The C64 keeps the links, takes the load address from the first
 * two bytes of the file and stores the rest from there with STA (ptr),Y, the KERNAL left out. `head`: where it is
 * (at $c000, or after a BASIC line that starts it).
 */
const fastLoader = (track: number, sector: number, head = '* = $c000') => `${head}
.label clk = $02
.label left = $03
.label linkT = $f7
.label linkS = $f8
.label cur = $f9
.label n = $fa
.label ptr = $fb
start:
  lda #15
  ldx #8
  ldy #15
  jsr $ffba
  lda #2
  ldx #<init
  ldy #>init
  jsr $ffbd
  jsr $ffc0
  lda #0
  sta n
mw:
  ldx #15
  jsr $ffc9
  ldy #0
mwhead:
  lda mwcmd,y
  jsr $ffd2
  iny
  cpy #3
  bne mwhead
  lda n
  jsr $ffd2
  lda #$05
  jsr $ffd2
  lda #32
  jsr $ffd2
  lda #32
  sta cur
mwbody:
  ldx n
  lda drive,x
  jsr $ffd2
  inc n
  dec cur
  bne mwbody
  jsr $ffcc
  lda n
  cmp #128
  bne mw
  ldx #15
  jsr $ffc9
  ldy #0
mehead:
  lda mecmd,y
  jsr $ffd2
  iny
  cpy #5
  bne mehead
  jsr $ffcc
  sei
  lda #$03
  sta clk
  sta $dd00
  lda #2
  sta left
sector:
whigh:
  lda $dd00
  bpl whigh
wlow:
  lda $dd00
  bmi wlow
  lda #0
  sta n
byte:
  ldx #8
bit:
  lda clk
  eor #$10
  sta clk
  sta $dd00
  ldy #12
wait:
  dey
  bne wait
  lda $dd00
  asl
  ror cur
  dex
  bne bit
  lda cur
  eor #$ff
  jsr put
  inc n
  bne byte
  lda clk
  eor #$10
  sta clk
  sta $dd00
  lda linkT
  bne sector
done:
  jmp done
put:
  ldx n
  bne notT
  sta linkT
  rts
notT:
  cpx #1
  bne data
  sta linkS
  rts
data:
  ldy linkT
  bne store
  cpx linkS
  beq store
  bcs skip
store:
  ldy left
  beq mem
  dec left
  cpy #2
  bne hiad
  sta ptr
  rts
hiad:
  sta ptr+1
  rts
mem:
  ldy #0
  sta (ptr),y
  inc ptr
  bne skip
  inc ptr+1
skip:
  rts
init:
  .byte $49, $30
mwcmd:
  .byte $4d, $2d, $57
mecmd:
  .byte $4d, $2d, $45, $00, $05
drive:
.pseudopc $0500 {
dstart:
  sei
  lda #0
  sta $1800
  lda #${track}
  sta $06
  lda #${sector}
  sta $07
dsector:
  lda #$80
  sta $00
  cli
dwait:
  lda $00
  bmi dwait
  sei
  lda $1800
  and #$04
  sta $70
  lda #$02
  sta $1800
  ldy #0
dbyte:
  lda $0300,y
  sta $71
  ldx #8
dbit:
  lda $1800
  and #$04
  cmp $70
  beq dbit
  sta $70
  lsr $71
  lda #0
  rol
  asl
  sta $1800
  dex
  bne dbit
  iny
  bne dbyte
dack:
  lda $1800
  and #$04
  cmp $70
  beq dack
  lda #0
  sta $1800
  lda $0300
  beq dend
  sta $06
  lda $0301
  sta $07
  jmp dsector
dend:
  jmp dend
}
  .fill 128 - (* - drive), 0
`;

describe('what the 1541\'s CPU runs', () => {
  it('names the parts of the DOS ROM a run is in: its idle loop, the serial bus, the disk controller, the rest', () => {
    expect([0x0000, 0x0500, 0x07ff].map(driveCpuPart)).toEqual(['own', 'own', 'own']);
    // (the idle loop from IDLE at $ebff to its jmp back; where a run samples it most)
    expect([0xebe7, 0xebff, 0xec2b, 0xec9b].map(driveCpuPart)).toEqual(['idle', 'idle', 'idle', 'idle']);
    expect([0xe853, 0xe9a4, 0xe9c8, 0xea9f, 0xfef6].map(driveCpuPart)).toEqual(['bus', 'bus', 'bus', 'bus', 'bus']);
    expect([0xf259, 0xf2b0, 0xf55d, 0xf8e0, 0xfe67].map(driveCpuPart)).toEqual(['disk', 'disk', 'disk', 'disk', 'disk']);
    expect([0xc146, 0xd599, 0xeaa0, 0xeca0, 0xf000, 0xff01].map(driveCpuPart)).toEqual(['dos', 'dos', 'dos', 'dos', 'dos', 'dos']);
  });

  it('disassembles the drive\'s own code from where its PC was seen, with its VIA registers and the ROM it calls', () => {
    const ram = new Uint8Array(0x800), heat = new Uint32Array(0x800);
    // $0500: lda $1800 / and #$04 / beq $0500 / jsr $f556 / data, then $0510: rts
    ram.set([0xad, 0x00, 0x18, 0x29, 0x04, 0xf0, 0xf9, 0x20, 0x56, 0xf5, 0xff, 0x00, 0x18, 0xea, 0xea, 0xea, 0x60], 0x500);
    heat[0x500] = 5; heat[0x503] = 2; heat[0x507] = 1; heat[0x50b] = 1; heat[0x510] = 1;
    const lines = driveCodeLines({ at: 0, to: 0, ram, heat, pages: 1 << 5, samples: 10 });
    expect(lines.slice(0, 6).map(l => [l.addr, l.text, l.note, l.ran])).toEqual([
      [0x500, 'lda $1800', 'VIA1_PB: serial bus', true], [0x503, 'and #$04', null, true], [0x505, 'beq $0500', null, false],
      [0x507, 'jsr $f556', '1541 ROM: waits for a SYNC', true],
      // ($ff $00 $18 would go over $050b, where the PC was: $050a is a byte of its own)
      [0x50a, '.byte $ff', null, false], [0x50b, 'brk', null, true],
    ]);
    expect(lines.find(l => l.addr === 0x510)).toMatchObject({ text: 'rts', heat: 1 });
    // (to the end of the page, the zeros after the code one line)
    expect(lines[lines.length - 1]).toMatchObject({ addr: 0x511, text: '.fill 239, $00', ran: false });
    expect(lines[lines.length - 1].addr + lines[lines.length - 1].bytes.length).toBe(0x600);
    expect(driveCodeText({ at: 0, to: 0, ram, heat, pages: 1 << 5, samples: 10 }).split('\n').pop()).toBe('$0511  00 00 00 … .fill 239, $00');
    expect(driveCodeText({ at: 0, to: 0, ram, heat, pages: 1 << 5, samples: 10 }).split('\n')[0]).toBe('$0500  ad 00 18  lda $1800       ; VIA1_PB: serial bus');
  });
});

describe('pictures of the screen as a run goes on', () => {
  const FRAME = 312 * 63, SECOND = 985_248;
  it('keeps one a second, two pixels a byte, the same bytes for the same picture', () => {
    const s = new MediaShots(), a = new Uint8Array(384 * 272).fill(14), b = a.slice();
    b[384 * 100 + 33] = 1;
    // three seconds of frames: the first, then the first a second or more after the last; it changes after 1.5 s
    for (let f = 0; f * FRAME < 3.2 * SECOND; f++) s.frame(f * FRAME < 1.5 * SECOND ? a : b, f * FRAME);
    expect(s.list.map(x => Math.round(x.at / FRAME))).toEqual([0, 51, 102, 153]);
    expect(s.list[0]).toMatchObject({ width: 384, height: 272 });
    expect(s.list[0].nibbles).toHaveLength(384 * 272 / 2);
    expect(s.list[1].nibbles).toBe(s.list[0].nibbles);
    expect(s.list[2].nibbles).not.toBe(s.list[1].nibbles);
    expect(s.list[3].nibbles).toBe(s.list[2].nibbles);
    expect([shotPixel(s.list[2], 384 * 100 + 32), shotPixel(s.list[2], 384 * 100 + 33), shotPixel(s.list[1], 384 * 100 + 33)]).toEqual([14, 1, 14]);
    expect([...packScreen(Uint8Array.from([1, 2, 15]))]).toEqual([0x21, 0x0f]);
  });

  it('keeps at most MAX_SHOTS: past them every other one goes and the rest are twice as far apart', () => {
    const s = new MediaShots(), px = new Uint8Array(384 * 272);
    for (let k = 0; k <= MAX_SHOTS; k++) s.frame(px, k * SECOND);
    expect(s.list).toHaveLength(MAX_SHOTS / 2 + 1);
    expect(s.list.slice(0, 3).map(x => x.at / SECOND)).toEqual([0, 2, 4]);
    // (a second after the last: not yet)
    s.frame(px, (MAX_SHOTS + 1) * SECOND);
    expect(s.list).toHaveLength(MAX_SHOTS / 2 + 1);
    s.frame(px, (MAX_SHOTS + 2) * SECOND);
    expect(s.list[s.list.length - 1].at).toBe((MAX_SHOTS + 2) * SECOND);
  });
});

describe('whose each sector of a disk is', () => {
  it('names the BAM, the directory and each file\'s blocks in chain order', () => {
    const disk = diskOf([{ name: 'ONE', size: 600 }, { name: 'TWO', size: 10 }]);
    const owners = sectorOwners(disk);
    expect(owners.get(18 * 256)).toMatchObject({ kind: 'bam' });
    expect(owners.get(18 * 256 + 1)).toMatchObject({ kind: 'directory', block: 1 });
    const one = [...owners.values()].filter(o => o.kind === 'file' && o.name === 'ONE');
    // (602 bytes: three blocks of 254)
    expect(one.map(o => o.block).sort()).toEqual([1, 2, 3]);
    expect(one.every(o => o.blocks === 3)).toBe(true);
    expect([...owners.values()].filter(o => o.name === 'TWO')).toHaveLength(1);
    expect(sectorOwners(new Uint8Array(10)).size).toBe(0);
  });
});

describe.skipIf(!roms?.drive)('the log of the whole C64\'s drive and datasette', () => {
  it('logs a LOAD from drive 8: the call, the drive\'s motor, head and bus, and each sector read with its file', () => {
    const disk = diskOf([{ name: 'FIRST', size: 100 }, { name: 'BIG', size: 3000 }]);
    const c = checkAsm({ 'main.asm': loadFrom('BIG', 8) }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms!, disk });
    m.media!.name(disk, 'media.d64');
    expect(m.runUntil(x => x.cpu.pc === doneOf(c), 40_000_000)).toBe('stopped');
    const t = m.media!.timeline(m.m.cycles);
    expect(t.drive).toBe(true);
    expect(t.tape).toBe(false);
    expect(t.slice).toBe(MEDIA_SLICE);
    expect(t.n).toBe(Math.floor(t.now / MEDIA_SLICE) + 1);
    // the motor ran, the LED was lit, the head went to the directory track (half track 36) and the bus was busy
    expect(t.dState.some(s => (s & 1) !== 0)).toBe(true);
    expect(t.dState.some(s => (s & 2) !== 0)).toBe(true);
    expect(t.dState.every(s => (s & 12) === 12)).toBe(true);
    expect(t.dHi.some(h => h === 36)).toBe(true);
    expect(t.dBus.reduce((a, b) => a + b, 0)).toBeGreaterThan(1000);
    expect(t.dRead.reduce((a, b) => a + b, 0)).toBeGreaterThan(12 * 325);
    // the LOAD: its name, device, secondary address, where it went and when it returned
    expect(t.calls).toHaveLength(1);
    const call = t.calls[0];
    expect(call).toMatchObject({ kind: 'load', name: 'BIG', device: 8, secondary: 1, start: 0x2000, end: 0x2000 + 3000, error: null });
    expect(call.to).toBeGreaterThan(call.at);
    expect(call.to!).toBeLessThanOrEqual(t.now);
    // its twelve blocks read in order, each named, after the directory was read
    const big = t.sectors.filter(s => s.owner?.name === 'BIG');
    expect(big.map(s => s.owner!.block)).toEqual([...Array(12)].map((_, i) => i + 1));
    expect(big.every(s => s.owner!.blocks === 12 && s.reads >= 325 && s.disk === 'media.d64')).toBe(true);
    const dir = t.sectors.findIndex(s => s.owner?.kind === 'directory');
    expect(dir).toBeGreaterThanOrEqual(0);
    expect(dir).toBeLessThan(t.sectors.indexOf(big[0]));
    for (let i = 1; i < big.length; i++) expect(big[i].at).toBeGreaterThan(big[i - 1].to);
    expect(big[0].at).toBeGreaterThan(call.at);
    expect(big[big.length - 1].to).toBeLessThan(call.to!);
    // (FIRST was never read)
    expect(t.sectors.some(s => s.owner?.name === 'FIRST')).toBe(false);
    // the drive's CPU: in the ROM only, the serial bus and the disk controller while the LOAD went on
    expect(t.driveCode).toEqual([]);
    const during = cpuIn(t, Math.floor(call.at / t.slice) + 1, Math.floor(call.to! / t.slice));
    expect(during.own).toBe(0);
    expect(during.bus).toBeGreaterThan(during.idle);
    expect(during.disk).toBeGreaterThan(0);
    expect(during.bus + during.disk + during.dos + during.idle).toBe((Math.floor(call.to! / t.slice) - Math.floor(call.at / t.slice) - 1) * 312);
  });

  it("finds where the bytes of a LOAD went: the KERNAL's from the drive, as it stored them", () => {
    const disk = diskOf([{ name: 'BIG', size: 3000 }]);
    const c = checkAsm({ 'main.asm': loadFrom('BIG', 8) }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms!, disk });
    expect(m.runUntil(x => x.cpu.pc === doneOf(c), 40_000_000)).toBe('stopped');
    const t = m.media!.timeline(m.m.cycles), call = t.calls[0];
    expect(t.mems).toEqual([{ at: expect.any(Number), to: expect.any(Number), from: 0x2000, upto: 0x2000 + 3000, writes: 3000, source: 'disk', file: 'BIG' }]);
    expect(t.mems[0].at).toBeGreaterThan(call.at);
    expect(t.mems[0].to).toBeLessThan(call.to!);
  });

  it('finds where the bytes of a fast loader went: read off $DD00 a bit at a time, shifted into a byte, stored with STA (ptr),Y', () => {
    const disk = diskOf([{ name: 'FIRST', size: 100 }, { name: 'FAST', size: 1000 }]);
    // (FAST at $4000, its bytes not as the others count)
    const f = parseD64(disk).files.find(x => x.name === 'FAST')!;
    const bytes = Uint8Array.from({ length: 1002 }, (_, i) => (i === 0 ? 0x00 : i === 1 ? 0x40 : ((i - 2) * 7 + 3) & 0xff));
    const d = DiskEdit.format('d64', 'MEDIA', '01');
    d.add('FIRST', Uint8Array.from({ length: 102 }, (_, i) => (i === 1 ? 0x20 : i)));
    d.add('FAST', bytes);
    const fast = parseD64(d.bytes).files.find(x => x.name === 'FAST')!;
    expect([fast.track, fast.sector]).toEqual([f.track, f.sector]);
    const c = checkAsm({ 'main.asm': fastLoader(fast.track, fast.sector) }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    const m = new AsmC64(c, { roms: roms!, disk: d.bytes });
    m.media!.name(d.bytes, 'fast.d64');
    expect(m.runUntil(x => x.cpu.pc === doneOf(c), 60_000_000)).toBe('stopped');
    // the file is in memory, as the loader put it there
    expect([...m.m.ram.subarray(0x4000, 0x4000 + 1000)]).toEqual([...bytes.subarray(2)]);
    const t = m.media!.timeline(m.m.cycles);
    // no KERNAL LOAD: the drive's sectors of FAST, and the memory they went to
    expect(t.calls.filter(x => x.kind === 'load')).toEqual([]);
    expect(t.sectors.filter(s => s.owner?.name === 'FAST').map(s => s.owner!.block)).toEqual([1, 2, 3, 4]);
    expect(t.mems).toEqual([{ at: expect.any(Number), to: expect.any(Number), from: 0x4000, upto: 0x4000 + 1000, writes: 1000, source: 'disk', file: 'FAST' }]);
    // (the loader's own variables in the zero page are not memory a load went to)
    // the drive's CPU in its own code at $0500 while it sent the file: kept once, its lines from $0500 on
    expect(t.driveCode).toHaveLength(1);
    const own = t.driveCode[0];
    expect(own.pages).toBe(1 << 5);
    expect(own.at).toBeLessThan(t.mems[0].at);
    expect(own.to).toBeGreaterThanOrEqual(t.mems[0].to);
    const lines = driveCodeLines(own);
    expect(lines[0]).toMatchObject({ addr: 0x500, text: 'sei' });
    // (most of its time waiting for CLK to turn over: the loop that reads VIA 1's port B)
    const hot = lines.reduce((a, b) => (b.heat > a.heat ? b : a));
    expect(hot.note).toBe('VIA1_PB: serial bus');
    // (its stores to the bus: the first, letting the lines go as it starts, too brief to be seen; the bit loop's seen)
    const stores = lines.filter(l => l.text === 'sta $1800');
    expect(stores.length).toBeGreaterThanOrEqual(3);
    expect(stores.every(l => l.note === 'VIA1_PB: serial bus')).toBe(true);
    expect(stores.some(l => l.ran)).toBe(true);
    const sending = cpuIn(t, Math.floor(t.mems[0].at / t.slice) + 1, Math.floor(t.mems[0].to / t.slice));
    expect(sending.own).toBeGreaterThan(sending.disk + sending.bus + sending.dos + sending.idle);
    expect(t.dPages.some(p => p === 1 << 5)).toBe(true);
    // pictures of the screen: one a second from the first frame, as the whole C64 drew it (the blue screen in its
    // light blue border)
    expect(t.shots.length).toBe(Math.floor(t.now / 985_248) + 1);
    expect(t.shots[0].at).toBeLessThan(312 * 63 * 2);
    const last = t.shots[t.shots.length - 1];
    expect([shotPixel(last, 384 * 4 + 4), shotPixel(last, 384 * 150 + 200)]).toEqual([14, 6]);
  });

  it('is fixtures/d64/fast-load.d64, which the e2e tests mount: FAST at $4000, and BOOT, a BASIC line and the fast loader that loads it', () => {
    const d = DiskEdit.format('d64', 'FAST LOAD', '01');
    const bytes = Uint8Array.from({ length: 1002 }, (_, i) => (i === 0 ? 0x00 : i === 1 ? 0x40 : ((i - 2) * 7 + 3) & 0xff));
    d.add('FAST', bytes);
    const fast = parseD64(d.bytes).files.find(x => x.name === 'FAST')!;
    const c = checkAsm({ 'main.asm': fastLoader(fast.track, fast.sector, 'BasicUpstart2(start)') }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    expect(c.entryFrom).toBe('basic');
    let hi = 0xffff;
    while (!c.asm.written[hi]) hi--;
    d.add('BOOT', Uint8Array.from([0x01, 0x08, ...c.asm.mem.slice(0x0801, hi + 1)]));
    const path = join(__dirname, '../../../fixtures/d64/fast-load.d64');
    if (process.env.WRITE_FIXTURES) writeFileSync(path, d.bytes);
    expect(new Uint8Array(readFileSync(path))).toEqual(d.bytes);
    expect(parseD64(d.bytes).files.map(f => f.name)).toEqual(['FAST', 'BOOT']);
    // it loads FAST, started with RUN
    const m = new AsmC64(c, { roms: roms!, disk: d.bytes });
    expect(m.runUntil(x => x.cpu.pc === doneOf(c), 80_000_000)).toBe('stopped');
    expect([...m.m.ram.subarray(0x4000, 0x4000 + 1000)]).toEqual([...bytes.subarray(2)]);
  });

  it("stops on loads: the LOAD called, the directory's sector, the file's first block and its last, the LOAD returned", () => {
    const disk = diskOf([{ name: 'BIG', size: 3000 }]);
    const c = checkAsm({ 'main.asm': loadFrom('BIG', 8) }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms!, disk }), ml = m.media!;
    ml.setStops([
      { kind: 'call', name: 'BIG', at: 'call' }, { kind: 'call', name: 'OTHER', at: 'call' }, { kind: 'sector', track: 18, sector: 1 },
      { kind: 'file', name: 'BIG', at: 'start' }, { kind: 'file', name: 'BIG', at: 'end' }, { kind: 'call', name: null, at: 'return' },
    ]);
    expect(ml.stopping).toBe(true);
    const next = () => { expect(m.runUntil(x => x.media!.hit != null, 40_000_000)).toBe('stopped'); return ml.takeHit()!; };
    // the call: the CPU at $FFD5, the KERNAL's code not run yet
    expect(next()).toBe(`the program calls the KERNAL's LOAD of "BIG" (device 8, secondary address 1)`);
    expect(m.cpu.pc).toBe(0xffd5);
    expect(ml.hit).toBeNull();
    expect(next()).toBe('the drive reads track 18, sector 1 (the directory, block 1 of 1)');
    const first = next();
    expect(first).toMatch(/^the drive reads "BIG", block 1 of 12 \(track \d+, sector \d+\)$/);
    expect(next()).toMatch(/^the drive has read all 12 blocks of "BIG" \(the last: track \d+, sector \d+\); the C64 may still be being sent it$/);
    // (the last block is not all in the C64 yet)
    expect(m.m.ram[0x2000 + 2999]).not.toBe(2999 & 0xff);
    expect(next()).toBe(`the KERNAL's LOAD of "BIG" returned: $2000–$2bb7 loaded`);
    expect(m.cpu.pc).toBe(doneOf(c));
    expect(m.m.ram[0x2000 + 2999]).toBe(2999 & 0xff);
    // (no stop is met again: the program loops at done)
    expect(m.runUntil(x => x.media!.hit != null, 200_000)).toBe('more');
  });

  it('offers the stops that fit a place of the timeline, in words', () => {
    const owner = { kind: 'file' as const, name: 'PART2', block: 2, blocks: 3 };
    const choices = loadStopChoices({
      call: { kind: 'load', at: 0, to: 10, name: 'PART2', device: 8, secondary: 1, start: 0xc000, end: 0xc260, error: null },
      sector: { at: 0, to: 5, track: 1, sector: 10, reads: 325, owner, disk: null },
      tape: { at: 0, to: 5, from: 0, upto: 9, file: 'GAME', tape: null },
    });
    expect(choices.map(loadStopText)).toEqual([
      'at the next KERNAL LOAD', 'at the next KERNAL LOAD of "PART2"', `when the KERNAL's LOAD of "PART2" returns`,
      'when the drive reads "PART2"', 'when the drive has read all of "PART2"', 'when the drive reads track 1, sector 10',
      'when the tape plays "GAME"', 'at the end of "GAME" on the tape',
    ]);
    const a: LoadStop = { kind: 'file', name: 'PART2', at: 'end' };
    expect(sameLoadStop(a, { kind: 'file', name: 'PART2', at: 'end' })).toBe(true);
    expect(sameLoadStop(a, { kind: 'file', name: 'PART2', at: 'start' })).toBe(false);
    expect(loadStopChoices({}).map(loadStopText)).toEqual(['at the next KERNAL LOAD']);
  });

  it('logs the disk taken out and another put in, by name', () => {
    const one = diskOf([{ name: 'ONE', size: 10 }]), two = diskOf([{ name: 'TWO', size: 10 }], '02');
    const c = checkAsm({ 'main.asm': loadFrom('TWO', 8) }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms!, disk: one });
    m.media!.name(two, 'two.d64');
    m.runFor(1000, null);
    expect(m.media!.timeline(m.m.cycles).diskNow).toBe(0);
    expect(m.changeDisk(two)).toBe(true);
    expect(m.media!.timeline(m.m.cycles).diskNow).toBe(1);
    expect(m.changeDisk(null)).toBe(true);
    const t = m.media!.timeline(m.m.cycles);
    // the disks the drive had, in the order they went in, with their files' sectors; none in it now
    expect(t.disks.map(d => [d.name, d.tracks, [...new Set([...d.owners.values()].filter(o => o.kind === 'file').map(o => o.name))]])).toEqual([[null, 35, ['ONE']], ['two.d64', 35, ['TWO']]]);
    expect(t.disks[0].owners.get(18 * 256)).toMatchObject({ kind: 'bam' });
    expect(t.diskNow).toBe(-1);
    expect(t.changes.map(x => ({ kind: x.kind, name: x.name, out: x.out }))).toEqual([{ kind: 'disk', name: 'two.d64', out: false }, { kind: 'disk', name: null, out: true }]);
    expect(t.changes[0].at).toBeGreaterThanOrEqual(1000);
    // (a copy of the first disk put in again is that disk)
    expect(m.changeDisk(one.slice())).toBe(true);
    const again = m.media!.timeline(m.m.cycles);
    expect(again.disks).toHaveLength(2);
    expect(again.diskNow).toBe(0);
  });

  it('logs a LOAD from the tape: the motor, the pulses heard, each stretch in the file it is in, and where it loaded', () => {
    const data = Uint8Array.from({ length: 64 }, (_, i) => i);
    const tap = makeTap({ files: [{ name: 'TAPED', data, load: 0x3000 }] });
    const c = checkAsm({ 'main.asm': loadFrom('TAPED', 1) }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms!, tape: { tap } });
    m.media!.name(tap, 'game.tap');
    expect(m.runUntil(x => x.cpu.pc === doneOf(c), 400_000_000)).toBe('stopped');
    expect(m.m.ram[0x3000 + 63]).toBe(63);
    const t = m.media!.timeline(m.m.cycles);
    expect(t.tape).toBe(true);
    expect(t.drive).toBe(false);
    expect(t.tState.some(s => (s & 3) === 3)).toBe(true);
    const heard = t.tEdges.reduce((a, b) => a + b, 0);
    expect(heard).toBeGreaterThan(1000);
    const name = tapeFileName(readTape(tap).files[0]);
    const inFile = t.tapeSpans.filter(s => s.file === name);
    expect(inFile.length).toBeGreaterThan(0);
    expect(inFile.every(s => s.tape === 'game.tap' && s.upto >= s.from && s.to >= s.at)).toBe(true);
    // the tape moved on as it was heard
    expect(t.tPos[t.n - 1]).toBeGreaterThan(0);
    expect(t.tLen[t.n - 1]).toBe(readTape(tap).pulses);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]).toMatchObject({ kind: 'load', name: 'TAPED', device: 1, start: 0x3000, end: 0x3040, error: null });
  });

  it('stops when the tape plays a file and at its end', () => {
    const data = Uint8Array.from({ length: 64 }, (_, i) => i);
    const tap = makeTap({ files: [{ name: 'TAPED', data, load: 0x3000 }] });
    const c = checkAsm({ 'main.asm': loadFrom('TAPED', 1) }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms!, tape: { tap } }), ml = m.media!;
    const name = tapeFileName(readTape(tap).files[0]);
    ml.setStops([{ kind: 'tape', file: name, at: 'start' }, { kind: 'tape', file: name, at: 'end' }]);
    expect(m.runUntil(x => x.media!.hit != null, 400_000_000)).toBe('stopped');
    expect(ml.takeHit()).toBe(`the tape plays "${name}"`);
    expect(m.runUntil(x => x.media!.hit != null, 400_000_000)).toBe('stopped');
    expect(ml.takeHit()).toBe(`the tape has played "${name}" to its end`);
    expect(m.tapeAt!.pos).toBe(readTape(tap).files[0].to);
  });
});
