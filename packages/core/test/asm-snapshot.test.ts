import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AsmC64, PAL_CLOCK } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { asmSnapshotStart, buildHash } from '../src/asm-snapshot';
import { parseVsf } from '../src/c64/vsf';
import { writeSnapshot } from '../src/c64/vsf-mimir';
import { findC64Roms } from '../src/node';

const roms = findC64Roms();
const sec = (s: number) => Math.round(s * PAL_CLOCK);
const runFor = (m: AsmC64, cycles: number) => { const to = m.m.cycles + cycles; while (m.m.cycles < to) if (!m.step()) break; };

/** a count kept in the program's own bytes (count), and an instruction's operand it writes as it goes (patch) */
const source = (before = '', data = '0, 0') => `BasicUpstart2(start)
start:
${before}  sei
loop:
  inc count
  bne loop
  inc count+1
  lda count+1
  sta patch+1
patch:
  lda #0
  jmp loop
count: .byte ${data}
`;
const build = (before = '', data?: string) => checkAsm({ 'main.asm': source(before, data) }, 'main.asm', 'kickass');

describe('the build of an Assembler project', () => {
  it('is a hash of its bytes and where they are: the same sources the same, a byte changed or moved another', () => {
    const a = build(), b = build(), moved = build('  nop\n'), data = build('', '1, 0');
    expect(a.ok).toBe(true);
    expect(buildHash(a.check)).toMatch(/^[0-9a-f]{8}$/);
    expect(buildHash(b.check)).toBe(buildHash(a.check));
    expect(buildHash(moved.check)).not.toBe(buildHash(a.check));
    expect(buildHash(data.check)).not.toBe(buildHash(a.check));
  });
});

describe.skipIf(!roms)('the Assembler\'s debugger from a snapshot of the library', () => {
  const c = build();
  const taken = () => { const m = new AsmC64(c, { roms: roms! }); runFor(m, sec(0.5)); return m; };
  const at = (m: AsmC64) => { const count = c.names.get('count')!, patch = c.names.get('patch')!; return [m.cpu.pc, m.m.ram[count], m.m.ram[count + 1], m.m.ram[patch + 1]]; };

  it('goes on from one of this build as the run it was taken of, the program\'s bytes as the run left them', () => {
    const a = taken();
    const was = at(a);
    expect(was[2]).toBeGreaterThan(0);
    const vsf = writeSnapshot(a.fileParts(), { name: 'Half a second', project: 'counter', build: buildHash(a.check) });
    // (the build is kept in the snapshot's note: the check's and the machine's are the same)
    expect(parseVsf(vsf).mimir?.build).toBe(buildHash(c.check));
    const s = asmSnapshotStart(c, vsf);
    if ('problem' in s) throw new Error(s.problem);
    expect([s.by, s.pc]).toEqual(['build', a.cpu.pc]);
    const b = new AsmC64(c, { roms: roms!, resume: s.resume, sid: s.sid, picture: s.picture });
    // (the count and the operand the run wrote are the snapshot's, not the build's zeros)
    expect(at(b)).toEqual(was);
    // (and the screen is the one it had, above the beam too: not black until the VIC draws it again)
    expect(s.picture).not.toBeNull();
    expect(b.picture(true).pixels).toEqual(a.picture(true).pixels);
    const bare = new AsmC64(c, { roms: roms!, resume: s.resume, sid: s.sid });
    expect(bare.picture(true).pixels).not.toEqual(a.picture(true).pixels);
    for (const part of [1, sec(0.05), sec(0.4)]) { runFor(a, part); runFor(b, part); expect(at(b)).toEqual(at(a)); }
    expect(b.m.ram).toEqual(a.m.ram);
  });

  it('does not go on from one of another build: the sources changed since it was taken', () => {
    const a = taken();
    const vsf = writeSnapshot(a.fileParts(), { name: 'Old', build: buildHash(a.check) });
    for (const other of [build('  nop\n  nop\n'), build('', '7, 0')]) {
      const s = asmSnapshotStart(other, vsf);
      expect(s).toEqual({ problem: expect.stringMatching(/^The sources changed since the snapshot was taken/) });
    }
  });

  it('with no build in its note, goes by its memory: the build\'s instructions where it has them', () => {
    const a = taken();
    const vsf = writeSnapshot(a.fileParts(), { name: 'Older' });
    const s = asmSnapshotStart(c, vsf);
    expect('problem' in s ? s.problem : s.by).toBe('memory');
    // (the code moved by two bytes: the CPU stands where the build now has the middle of an instruction)
    const moved = asmSnapshotStart(build('  nop\n  nop\n'), vsf);
    expect('problem' in moved && moved.problem).toMatch(/^The snapshot's CPU stands at \$08\w\w, where the program the sources build has no instruction/);
    // (a snapshot of another program: VICE's, with none of the build's instructions in its memory)
    const vice = readFileSync(join(__dirname, '..', '..', '..', 'fixtures', 'vsf', 'raster-demo.vsf'));
    const other = asmSnapshotStart(c, new Uint8Array(vice));
    expect('problem' in other && other.problem).toMatch(/it was not taken of this build/);
  });

  it('cannot go on from what is no snapshot, nor with sources that do not assemble', () => {
    expect(asmSnapshotStart(c, new Uint8Array(100))).toEqual({ problem: expect.stringMatching(/^The snapshot cannot be gone on from/) });
    const bad = checkAsm({ 'main.asm': 'start:\n  lda (\n' }, 'main.asm', 'kickass');
    expect(asmSnapshotStart(bad, writeSnapshot(taken().fileParts()))).toEqual({ problem: expect.stringMatching(/^The sources do not assemble now/) });
  });
});
