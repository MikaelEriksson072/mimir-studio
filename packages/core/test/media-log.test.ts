import { describe, expect, it } from 'vitest';
import { AsmC64 } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { DiskEdit } from '../src/c64/diskedit';
import { MEDIA_SLICE } from '../src/c64/media-log';
import { makeTap, readTape, tapeFileName } from '../src/c64/tap';
import { sectorOwners } from '../src/c64/d64';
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
});
