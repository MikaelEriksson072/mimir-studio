import { describe, expect, it } from 'vitest';
import { AsmC64 } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { DiskEdit } from '../src/c64/diskedit';
import { loadStopChoices, loadStopText, MEDIA_SLICE, sameLoadStop, type LoadStop } from '../src/c64/media-log';
import { makeTap, readTape, tapeFileName } from '../src/c64/tap';
import { parseD64, sectorOwners } from '../src/c64/d64';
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
 * two bytes of the file and stores the rest from there with STA (ptr),Y, the KERNAL left out.
 */
const fastLoader = (track: number, sector: number) => `* = $c000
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
    expect(m.changeDisk(two)).toBe(true);
    expect(m.changeDisk(null)).toBe(true);
    const t = m.media!.timeline(m.m.cycles);
    expect(t.changes.map(x => ({ kind: x.kind, name: x.name, out: x.out }))).toEqual([{ kind: 'disk', name: 'two.d64', out: false }, { kind: 'disk', name: null, out: true }]);
    expect(t.changes[0].at).toBeGreaterThanOrEqual(1000);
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
