/* What an Assembler program has in memory, for the maps a place is chosen in (Move… and Insert at…, spec 10.7): its parts,
 * the memory its code uses as it runs, and the VIC banks it shows. */
import { asmMemoryParts, asmVicBanks, asmVicWrites, type Addr, type AsmMemoryPart, type BlockWorld, type ScriptLang } from '@mimir/core';
import { useAsmLink } from '../store/asmlink';

/** The memory of the program `w` is of (none, or none that has been read: all of it is free). `but`: a block's lines that
 *  are left out. The memory the code uses, and the banks a run of it showed, are known when the window's analysis is of
 *  this program. */
export function programMemory(w: BlockWorld | null | undefined, lang: ScriptLang, but?: { file: string; from: number; to: number }): { parts: AsmMemoryPart[]; shown: Addr[] } {
  const c = w?.check;
  if (!w || !c) return { parts: [], shown: [0] };
  const A = useAsmLink.getState().analysis, same = A && c.asm.written.every((x, a) => !x || A.mem[a] === c.asm.mem[a]) ? A : null;
  return { parts: asmMemoryParts(c, w.files, same, ...(but ? [but] : [])), shown: same?.vic.banks.size ? [...same.vic.banks].sort() : asmVicBanks(asmVicWrites(c, w.files, lang)) };
}
