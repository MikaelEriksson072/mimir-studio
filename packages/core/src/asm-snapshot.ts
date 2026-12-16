/* Debug from a snapshot of the library in an Assembler project (spec 10.7, Debug från en snapshot i biblioteket): the
 * Assembler's debugger goes on from the whole C64 as a snapshot has it, with the sources' lines, names and breakpoints,
 * when the snapshot was taken of the program the sources build now. Its note says which build it was taken of (`build`,
 * buildHash of the debugged program's bytes, written since 2026-12-16); a snapshot without one (an older one of Mimir's,
 * or one of VICE's) is taken for the build's when its memory has the build's instructions where the build has them. */
import { vsfMachine, type MachineState } from '@mimir/sindri';
import type { AsmCheck } from './asm-project';
import { parseVsf } from './c64/vsf';
import { readMimirSnapshot, withMimirState } from './c64/vsf-mimir';
import { VIC_SCREEN } from './c64/vicscreen';
import type { ScriptCheck } from './script';
import type { Addr } from './types';
import { h4 } from './util/hex';

/** A program's build as a hash (FNV-1a, 8 hex digits) of its bytes and where they are (its check's memory where it
 *  writes): the same sources assembled the same way give the same hash, a byte moved or changed another. */
export function buildHash(check: Pick<ScriptCheck, 'mem' | 'written'>): string {
  let h = 0x811c9dc5;
  const n = Math.min(check.written.length, check.mem.length);
  for (let a = 0; a < n; a++) {
    if (!check.written[a]) continue;
    h = Math.imul(h ^ (a & 0xff), 0x01000193);
    h = Math.imul(h ^ ((a >> 8) & 0xff), 0x01000193);
    h = Math.imul(h ^ (a >> 16), 0x01000193);
    h = Math.imul(h ^ check.mem[a], 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** what the Assembler's debugger goes on from: the snapshot's machine (with what its MIMIR module has more), its SID's
 *  registers, the picture its screen had (snapshotPicture), where its CPU stands, and how it was found to be the
 *  build's (`by`: its note's build, or its memory) */
export interface AsmSnapshotStart { resume: MachineState; sid: Uint8Array | null; picture: Uint8Array | null; pc: Addr; by: 'build' | 'memory' }

/** The picture the screen had in a snapshot Mimir wrote, as the whole C64 draws one (VIC_SCREEN's size: AsmC64Options
 *  .picture); null: none (VICE's), or of another size. */
export function snapshotPicture(vsf: Uint8Array): Uint8Array | null {
  const p = readMimirSnapshot(vsf)?.picture;
  return p && p.width === VIC_SCREEN.width && p.height === VIC_SCREEN.height ? p.pixels : null;
}

/** of a snapshot without a build in its note: the most of the build's instructions its memory may lack (code the
 *  program writes over as it runs), as a part of them, and at least this many */
const OWN_CHANGES = 0.25, OWN_CHANGES_MIN = 2;

/**
 * Whether the Assembler's debugger can go on from snapshot `vsf` with the program the sources build now (`c`), and
 * what from: a problem when it is no C64 snapshot Mimir can go on from, when its note says it was taken of another
 * build (the sources changed since), or, with no build in its note, when its CPU stands inside the program where the
 * build has no instruction, or its memory lacks too many of the build's instructions where the build has them.
 */
export function asmSnapshotStart(c: AsmCheck, vsf: Uint8Array): AsmSnapshotStart | { problem: string } {
  if (!c.ok) return { problem: 'The sources do not assemble now, so there are no lines to debug the snapshot with' };
  let resume: MachineState, sid: Uint8Array | null, build: string | undefined, ram: Uint8Array | null;
  try {
    const s = parseVsf(vsf);
    resume = withMimirState(vsfMachine(vsf), vsf); sid = s.sid; build = s.mimir?.build; ram = s.ram;
  } catch (e) { return { problem: `The snapshot cannot be gone on from: ${e instanceof Error ? e.message : String(e)}` }; }
  const pc = resume.cpu.pc & 0xffff;
  if (build) {
    const now = buildHash(c.check);
    if (build !== now) return { problem: 'The sources changed since the snapshot was taken: it is of another build of the program, so its code is not where their lines are now' };
    return { resume, sid, picture: snapshotPicture(vsf), pc, by: 'build' };
  }
  const { mem, written, ops } = c.check, mine = ram ?? resume.ram;
  if (written[pc] && !ops[pc]) return { problem: `The snapshot's CPU stands at $${h4(pc)}, where the program the sources build has no instruction: it was not taken of this build` };
  let n = 0, lacks = 0;
  for (let a = 0; a < 0x10000; a++) if (ops[a]) { n++; if (mine[a] !== mem[a]) lacks++; }
  if (!n) return { problem: 'The program the sources build has no instructions to debug the snapshot with' };
  if (lacks > Math.max(OWN_CHANGES_MIN, n * OWN_CHANGES)) return { problem: `The snapshot's memory lacks ${lacks} of the ${n} instructions the sources build where they build them: it was not taken of this build (or the sources changed since)` };
  return { resume, sid, picture: snapshotPicture(vsf), pc, by: 'memory' };
}
