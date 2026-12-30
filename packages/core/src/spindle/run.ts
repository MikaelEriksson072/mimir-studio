/* A Spindle disk run in Mimir's whole C64 (spec 10.7): the C64 loads the disk's boot program as a user does, with
 * LOAD"*",8,1 and RUN, and the loader takes it from there: its drive code runs in the 1541, and the program is only in
 * memory when the first load has brought it. */
import type { Addr, AssembleResult } from '../types';
import type { ScriptCheck } from '../script';
import { AsmC64, type AsmC64DiskLoad, type AsmC64Options, type AsmC64Program } from '../asm-c64';
import { parseD64, readD64File } from '../c64/d64';
import { programSids } from '../c64/program-sids';

/** What starts the disk: its first program, as the KERNAL loads it, and the C64's program to start (its own bytes, no
 *  part of the user's); null: the disk starts nothing. */
export function spindleBoot(disk: Uint8Array): { load: AsmC64DiskLoad; program: AsmC64Program } | null {
  const file = parseD64(disk).files.find(f => f.type === 'PRG' && f.track);
  if (!file) return null;
  const prg = readD64File(disk, file), at = prg[0] | (prg[1] << 8);
  // the BASIC line: SYS and an address
  const m = String.fromCharCode(...prg.subarray(2, 16)).match(/\x9e\s*(\d+)/);
  if (at !== 0x0801 || !m) return null;
  const mem = new Uint8Array(0x10000), written = new Uint8Array(0x10000);
  mem.set(prg.subarray(2), at); written.fill(1, at, at + prg.length - 2);
  const zero = new Int32Array(0x10000);
  const check: ScriptCheck = {
    ok: true, problems: [], entry: Number(m[1]), code: [{ start: at, end: at + prg.length - 2 }], bytes: prg.length - 2, place: 'own', prints: [],
    mem, written, lines: zero, starts: new Uint8Array(0x10000), ops: new Uint8Array(0x10000), labels: new Map(), uses: [], access: [], actions: [],
  };
  const asm: Pick<AssembleResult, 'prg' | 'written' | 'sids'> = { prg: null, written };
  return {
    load: { disk, name: Uint8Array.of(0x2a), shown: '*', blocks: Math.max(1, file.blocks), end: at + prg.length - 2 },
    program: { ok: true, entry: Number(m[1]), entryFrom: 'basic', asm, check },
  };
}

/** The whole C64 with the disk in drive 8, its boot program loaded and about to run its first instruction, and the names
 *  and lines of the program `c` that the loader is going to bring. */
export function spindleC64(c: Pick<AsmC64Program, 'asm' | 'check'>, disk: Uint8Array, o: Pick<AsmC64Options, 'roms' | 'sids'>): AsmC64 {
  const boot = spindleBoot(disk);
  if (!boot) throw new Error('The disk has no program that starts it.');
  // (the program's more than one SID, as the boot program has none to tell of)
  const sids = programSids({ mem: c.check.mem, written: c.check.written, sids: c.asm.sids });
  const m = new AsmC64({ ...boot.program, asm: { ...boot.program.asm, sids } }, { ...o, disk, load: boot.load });
  m.isRunning(c);
  return m;
}

/** a load's time in the C64's cycles; null: it was not done within `LIMIT` */
export interface SpindleLoadTime { cycles: number | null }
/** a minute: a load is 64 KB at the most */
const LIMIT = 60 * 985248;

/**
 * How long each load of a disk takes: the loader called for one after the other in Mimir's C64 and 1541, with no
 * interrupts and nothing in between. The first is from the boot program's start until the program begins. A program
 * whose interrupts take half of the C64's time makes the loads take longer. `loads`: how many the disk has; `done` is
 * told of each, and says whether to go on.
 */
export function spindleLoadTimes(disk: Uint8Array, o: { roms: AsmC64Options['roms']; resident: number; entry: Addr; loads: number; done?: (i: number, t: SpindleLoadTime) => boolean }): SpindleLoadTime[] {
  const boot = spindleBoot(disk);
  if (!boot) return [];
  const a = new AsmC64(boot.program, { roms: o.roms, disk, load: boot.load }), m = a.m, out: SpindleLoadTime[] = [];
  const loader = o.resident << 8;
  const until = (pc: Addr, sp: number | null): number | null => {
    const t0 = m.cycles;
    while (m.cycles - t0 < LIMIT) { if (!a.step()) return null; if (m.cpu.pc === pc && (sp == null || m.cpu.s === sp)) return m.cycles - t0; }
    return null;
  };
  // (the entry may be where the boot program is too: it is the program's when the loader has been there and returned)
  const t0 = m.cycles;
  if (until(loader, null) == null) return [{ cycles: null }];
  // the loader's first call returns to the entry, with the stack as the boot program had it before it put that there
  const first = until(o.entry, (m.cpu.s + 2) & 0xff);
  for (let i = 0, t = first == null ? null : m.cycles - t0; i < o.loads; i++) {
    if (i) {
      // jsr loader, from nowhere: it returns to $0101, where nothing is that has to be there, and the time stops
      const s = m.cpu.s;
      m.ram[0x100 + s] = 0x01; m.ram[0x100 + ((s - 1) & 0xff)] = 0x00;
      m.cpu.s = (s - 2) & 0xff; m.cpu.pc = loader; m.cpu.i = 1;
      t = until(0x0101, s);
    }
    out.push({ cycles: t });
    if (t == null || o.done?.(i, { cycles: t }) === false) break;
  }
  return out;
}
