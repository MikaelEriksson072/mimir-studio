/* The SIDs a program's music is for (spec 13.2m): a C64 has one, at $d400, and a tune for two or three has each of the
 * others at an address of its own. In a C64 without them their registers are mirrors of the first one's, so that voices
 * 4 to 6 are written over voices 1 to 3 and nothing sounds as it should. What a program's music needs is found in two
 * ways: the header of a .sid file its sources take in (the assemblers say which, AssembleResult.sids), and SidTracker's
 * own player in its memory, which says where its second SID is however it got there (a .sid, its bytes, its source).
 * The whole C64 of the debuggers then has those SIDs, and VICE is started with them. */
import type { Addr, AssembleResult } from '../types';
import { TRK_PLAYER_NEWEST, TRK_PLAYER_VERSION, TRK_SIGNATURE } from '../tracker/export-tables';
import { splitArgs } from '../util/args';
import { isPsidAddress } from './psid';

/** the most SIDs besides the first a tune can have */
export const MORE_SIDS_MAX = 2;

/** where SidTracker's players in a memory have their second SID (`written`: the bytes that are the program's) */
function trackerSids(mem: Uint8Array, written: Uint8Array): Addr[] {
  const out: Addr[] = [], n = Math.min(mem.length, written.length, 0x10000), first = TRK_SIGNATURE.charCodeAt(0);
  // (two jumps, the signature, the version and where the list of its tables is)
  for (let at = 6; at + 7 < n; at++) {
    if (mem[at] !== first || !written[at] || mem[at - 6] !== 0x4c || mem[at - 3] !== 0x4c) continue;
    let same = true;
    for (let i = 1; i < TRK_SIGNATURE.length && same; i++) same = mem[at + i] === TRK_SIGNATURE.charCodeAt(i);
    const version = mem[at + 5];
    if (!same || version < TRK_PLAYER_VERSION || version > TRK_PLAYER_NEWEST) continue;
    // (the list: its flags, bit 0 for two SIDs, 11 bytes more, and the second one's address)
    const about = mem[at + 6] | (mem[at + 7] << 8), a = (mem[about + 12] ?? 0) | ((mem[about + 13] ?? 0) << 8);
    if (about + 13 < n && written[about] && mem[about] & 1 && isPsidAddress(a)) out.push(a);
  }
  return out;
}

/** The SIDs besides the one at $d400 that a program's music is for, the lowest address first: at most two (a program
 *  with several tunes for different ones has the first two). */
export function programSids(p: { mem: Uint8Array; written: Uint8Array; sids?: AssembleResult['sids'] }): Addr[] {
  return [...new Set([...p.sids ?? [], ...trackerSids(p.mem, p.written)])].sort((a, b) => a - b).slice(0, MORE_SIDS_MAX);
}

/** the same of files' bytes alone, each where it loads (SidTracker's players in them: they say nothing of the .sid files
 *  they were made of) */
export function filesSids(files: readonly { load: Addr; bytes: Uint8Array }[]): Addr[] {
  const mem = new Uint8Array(0x10000), written = new Uint8Array(0x10000);
  for (const f of files) { const b = f.bytes.subarray(0, 0x10000 - f.load); mem.set(b, f.load); written.fill(1, f.load, f.load + b.length); }
  return programSids({ mem, written });
}
/** the same of a PRG */
export const prgSids = (prg: Uint8Array): Addr[] => (prg.length < 3 ? [] : filesSids([{ load: prg[0] | (prg[1] << 8), bytes: prg.subarray(2) }]));

/** VICE's options for more SIDs than one: none when there are none, or when the arguments it is given already say
 *  something of them (the user's own word on it) */
export function viceSidArgs(more: readonly Addr[], args: readonly string[] = []): string[] {
  const sids = more.filter(isPsidAddress).slice(0, MORE_SIDS_MAX);
  if (!sids.length || args.some(a => /^[-+](sidextra|sidstereo|sid\d+address|sidstereoaddress|sidtripleaddress)$/i.test(a))) return [];
  return ['-sidextra', String(sids.length), ...sids.flatMap((a, i) => [`-sid${i + 2}address`, `0x${a.toString(16)}`])];
}
/** VICE's arguments as a line of text (Settings', a build script's) with those of a program's SIDs after them */
export const viceArgsWithSids = (line: string, more: readonly Addr[]): string => [line.trim(), ...viceSidArgs(more, splitArgs(line))].filter(Boolean).join(' ');

/** Which SIDs a whole C64 is given: those its program's music is for, or what the user picked instead, the one a C64
 *  has alone or a second at an address. */
export type SidsPick = 'music' | 'one' | Addr;
/** a pick as it was kept (anything else: the music's) */
export const sidsPick = (v: unknown): SidsPick => (v === 'one' || (typeof v === 'number' && isPsidAddress(v)) ? v : 'music');
/** a pick as AsmC64Options.sids has it (null: the music's) */
export const pickedSids = (p: SidsPick): readonly Addr[] | null => (p === 'music' ? null : p === 'one' ? [] : [p]);
