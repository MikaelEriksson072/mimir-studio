/* A snapshot of the debugger's whole C64 as a file (c64/vsf-mimir.ts; spec 10.6, the library's Snapshots): the file is
 * a VICE snapshot Mimir reads, a machine started from it goes on as the one it was taken of, and the library takes it
 * as one of its Snapshots. */
import { describe, expect, it } from 'vitest';
import { vsfMachine } from '@mimir/sindri';
import { AsmC64, PAL_CLOCK } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { openC64File, parseVsf } from '../src/c64/vsf';
import { packPixels, readMimirSnapshot, unpackPixels, withMimirState, withSnapshotNote, writeSnapshot } from '../src/c64/vsf-mimir';
import { libraryItems, readLibraryFile } from '../src/library';
import { findC64Roms } from '../src/node';
import { reasmC64, reasmDebugProgram } from '../src/reasm-debug';
import { analyze } from '../src/analyze';
import { createProject } from '../src/project';

const roms = findC64Roms();

/** a raster interrupt, the eight sprites on (the VIC takes the bus for them), and a loop that mixes a free running
 *  timer of CIA 1 into the zero page: what the loop leaves there depends on every cycle of the run */
const source = `* = $c000
start:
  sei
  lda #<irq
  sta $0314
  lda #>irq
  sta $0315
  lda #$7f
  sta $dc0d
  lda $dc0d
  lda #1
  sta $d01a
  lda #100
  sta $d012
  lda $d011
  and #$7f
  sta $d011
  lda #$ff
  sta $d015
  ldx #15
pos:
  lda #120
  sta $d000,x
  dex
  bpl pos
  lda #$ff
  sta $dc06
  sta $dc07
  lda #$11
  sta $dc0f
  lda #$0f
  sta $d418
  cli
loop:
  lda $dc06
  eor $fb
  sta $fb
  inc $fc
  bne loop
  inc $fd
  jmp loop
irq:
  inc $d020
  inc $fe
  lda #1
  sta $d019
  jmp $ea81
`;

const sec = (s: number) => Math.round(s * PAL_CLOCK);
const runFor = (m: AsmC64, cycles: number) => { const to = m.m.cycles + cycles; while (m.m.cycles < to) if (!m.step()) break; };
const stands = (m: AsmC64) => ({
  cpu: [m.cpu.pc, m.cpu.a, m.cpu.x, m.cpu.y, m.cpu.s, m.cpu.p], beam: [m.m.vic.line, m.m.vic.lineCycle],
  zp: [...m.m.ram.subarray(0xfb, 0xff)], border: m.m.vic.regs[0x20] & 15, timer: m.m.cia1.tb,
});

describe('packed pixels', () => {
  it('are read back as they were: runs for plain colours, two a byte for a picture with no runs', () => {
    const plain = new Uint8Array(384 * 272).fill(14);
    plain.fill(6, 5000, 60000); plain[7] = 1;
    const p = packPixels(plain);
    expect(p[0]).toBe(1);
    expect(p.length).toBeLessThan(plain.length / 8);
    expect(unpackPixels(p, plain.length)).toEqual(plain);
    const noise = Uint8Array.from({ length: 1001 }, (_, i) => (i * 7 + (i >> 3)) & 15);
    const q = packPixels(noise);
    expect(q[0]).toBe(0);
    expect(q.length).toBe(1 + 501);
    expect(unpackPixels(q, noise.length)).toEqual(noise);
    expect(unpackPixels(q.subarray(0, 100), noise.length)).toBeNull();
    expect(unpackPixels(new Uint8Array(0), 4)).toBeNull();
  });
});

describe.skipIf(!roms)('a snapshot of the whole C64 as a file', () => {
  const c = checkAsm({ 'main.asm': source }, 'main.asm', 'kickass');
  const taken = () => { const m = new AsmC64(c, { roms: roms! }); runFor(m, sec(0.73)); return m; };

  it('is a VICE snapshot Mimir reads: memory, registers, the VIC, the SID, and its own note and picture', () => {
    expect(c.problems).toEqual([]);
    const m = taken();
    const vsf = writeSnapshot(m.fileParts(), { name: 'In the loop', where: '$c03a loop', seconds: 0.73, project: 'Timer', disk: 'timer.d64' });
    const s = parseVsf(vsf, 'x.vsf');
    expect(s.machine).toBe('C64SC');
    expect(s.ram).toEqual(m.m.ram);
    expect(s.cpu).toEqual({ pc: m.cpu.pc, a: m.cpu.a, x: m.cpu.x, y: m.cpu.y, sp: m.cpu.s, status: m.cpu.p });
    expect(s.port).toEqual({ data: m.m.port, dir: m.m.ddr });
    expect(s.sid?.[0x18]).toBe(0x0f);
    expect(s.vic?.regs[0x15]).toBe(0xff);
    expect([s.vic?.line, s.vic?.cycle]).toEqual([m.m.vic.line, m.m.vic.lineCycle]);
    expect(s.vic?.colorRam).toEqual(m.m.color.map(v => v & 15));
    expect(s.mimir).toEqual({ name: 'In the loop', where: '$c03a loop', seconds: 0.73, project: 'Timer', disk: 'timer.d64' });
    const mine = readMimirSnapshot(vsf)!;
    const pic = m.picture(true);
    expect([mine.picture?.width, mine.picture?.height]).toEqual([pic.width, pic.height]);
    expect(mine.picture?.pixels).toEqual(pic.pixels);
    expect(mine.cia.length).toBe(2);
    // (it opens as a snapshot of VICE's does: its RAM from $0200 as a file, the code the CPU was in an entry point)
    const o = openC64File('In the loop.vsf', vsf);
    expect(o.snapshot).toMatch(/^Mimir snapshot "In the loop" of a C64, PC \$c0/);
    expect(o.entries).toContain(m.cpu.pc);
    expect(o.vsf).toEqual(vsf);
  });

  it('starts a machine that goes on as the one it was taken of, cycle for cycle', () => {
    const a = taken();
    const vsf = writeSnapshot(a.fileParts());
    const b = new AsmC64(c, { roms: roms!, resume: withMimirState(vsfMachine(vsf), vsf), sid: parseVsf(vsf).sid, also: [] });
    expect(stands(b)).toEqual(stands(a));
    expect(b.m.sidRegs[0x18]).toBe(0x0f);
    expect(b.m.ram).toEqual(a.m.ram);
    for (const part of [1, 311, sec(0.02), sec(0.5), sec(1.3)]) {
      runFor(a, part); runFor(b, part);
      expect(stands(b)).toEqual(stands(a));
    }
    expect(b.m.ram).toEqual(a.m.ram);
    expect(b.m.color).toEqual(a.m.color);
    // (and its picture is drawn on from where the beam was: the frame after is the same)
    expect(b.picture().pixels).toEqual(a.picture().pixels);
  });

  it('has its name changed in the file, the rest left as it is', () => {
    const m = taken();
    const vsf = writeSnapshot(m.fileParts(), { name: 'One', where: '$c03a', project: 'Timer' });
    const again = withSnapshotNote(vsf, { name: 'Another name, longer than the first' });
    const s = parseVsf(again);
    expect(s.mimir).toEqual({ name: 'Another name, longer than the first', where: '$c03a', project: 'Timer' });
    expect(s.ram).toEqual(m.m.ram);
    expect(readMimirSnapshot(again)?.picture?.pixels).toEqual(readMimirSnapshot(vsf)?.picture?.pixels);
    expect(vsfMachine(again).cpu).toEqual(vsfMachine(vsf).cpu);
    // (a file with no module of Mimir's is left alone)
    const bare = vsf.slice(0, vsf.length - 30);
    expect(withSnapshotNote(new Uint8Array([1, 2, 3]), { name: 'x' })).toEqual(new Uint8Array([1, 2, 3]));
    expect(readMimirSnapshot(bare)).toBeNull();
  });

  it('is a file of the library\'s Snapshots; what is no snapshot of a C64 is not', () => {
    const vsf = writeSnapshot(taken().fileParts(), { name: 'One' });
    expect(readLibraryFile('snapshots', 'one.vsf', vsf)).toEqual({ data: vsf });
    expect(readLibraryFile('snapshots', 'one.vsf', new Uint8Array(100))).toEqual({ problem: 'not a VICE snapshot' });
    expect('problem' in readLibraryFile('snapshots', 'cut.vsf', vsf.subarray(0, 4000))).toBe(true);
    const r = libraryItems([], [{ kind: 'snapshots', file: 'By hand.vsf', bytes: vsf, mtime: 5 }, { kind: 'snapshots', file: 'no.vsf', bytes: new Uint8Array(40), mtime: 6 }]);
    expect(r.items.map(i => [i.kind, i.file, i.name, i.own])).toEqual([['snapshots', 'By hand.vsf', 'By hand', true]]);
  });

  it('is what a Debug of a project goes on from: the C64 as the snapshot has it, the project\'s files not put over it', () => {
    const a = taken();
    // (the program changed in memory since it was loaded: the snapshot has it so)
    a.m.ram[0xc100] = 0x77;
    const vsf = writeSnapshot(a.fileParts(), { name: 'Later' });
    const prg = c.asm.prg!, file = { name: 'timer.prg', load: prg[0] | (prg[1] << 8), bytes: new Uint8Array(0x200) };
    file.bytes.set(prg.subarray(2));
    const A = analyze(createProject({ name: 'timer', files: [file] }));
    const p = reasmDebugProgram(A, {}, { snapshot: vsf });
    if ('problem' in p) throw new Error(p.problem);
    expect([p.start, p.entry, p.files]).toEqual(['snapshot', a.cpu.pc, []]);
    // (the picture the screen had goes with it: the C64 screen shows it from the start)
    expect(p.picture).toEqual(a.picture(true).pixels);
    expect(p.sid?.[0x18]).toBe(0x0f);
    const b = reasmC64(p, { roms: roms! });
    expect(stands(b)).toEqual(stands(a));
    expect(b.m.ram[0xc100]).toBe(0x77);
    runFor(a, sec(0.4)); runFor(b, sec(0.4));
    expect(stands(b)).toEqual(stands(a));
    // (without a snapshot the project starts as it does: its files in memory, from its start)
    const q = reasmDebugProgram(A, {}, {});
    if ('problem' in q) throw new Error(q.problem);
    expect([q.start === 'snapshot', q.files.length, q.sid]).toEqual([false, 1, null]);
  });
});
