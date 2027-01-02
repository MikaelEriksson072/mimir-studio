/* =====================================================================
 * An animation of characters that changes at once (spec 10.12, Export, Fast): every frame has its screen and its charset in
 * memory from the start, and a new one is two writes below the picture, $d018 and the VIC's bank in $dd00. Written the other way,
 * what is new in a charset is seen coming in when there is more of it than a C64 writes between two pictures.
 *
 * Here is where they go. The VIC sees the charset in ROM at $1000-$1fff of banks 0 and 2, and the program has $0801 on; a .prg
 * cannot go on past $cfff, where the I/O begins. That leaves twelve frames that have nothing in common. What is alike in two
 * frames is there once in each bank that it is used in.
 * ===================================================================== */
import type { Look, Scene } from './show';
import { ShowError } from './show-plan';

/** What the VIC does not see of bank 2 (it has the charset in ROM there): for the colours that are new, when frames lie on both sides */
export const FAST_GAP = [0x9000, 0xa000] as const;

/** where a look has its charset and its screen */
export interface FastPlace { chars: number; screen: number }
/** a charset or a screen that is put in memory, and the look it is of */
export interface FastPart { at: number; what: 'chars' | 'screen'; look: number }
export interface Fast { of: FastPlace[]; parts: FastPart[]; /** what is taken, as the comment at the top says it: from, and the byte after the last */ taken: [number, number][] }

const KB = 1024, BANK = 0x4000;
const slots = (bank: number, ...runs: [number, number][]): { bank: number; free: number[] } => ({ bank, free: runs.flatMap(([a, b]) => Array.from({ length: b - a }, (_, i) => a + i)) });
/** Where there is room, a kilobyte each, in the order it is taken: the VIC's own bank 1, then what makes the file the least longer. */
const ROOM = [slots(1, [0, 16]), slots(2, [0, 4]), slots(0, [8, 16]), slots(2, [0, 4], [8, 16]), slots(3, [0, 4])];

const keyOf = (b: Uint8Array): string => { let s = ''; for (const v of b) s += String.fromCharCode(v); return s; };

/** Each look's place. An error, in words, when there is not room for all of them. */
export function fastPlaces(looks: readonly Look[]): Fast {
  const used = new Set<number>(), had = new Map<string, number>(), parts: FastPart[] = [], of: FastPlace[] = [];
  looks.forEach((l, look) => {
    const c = `c${keyOf(l.map!)}`, s = `s${keyOf(l.screen)}`;
    for (const { bank, free } of ROOM) {
      const open = free.filter(k => !used.has(bank * 16 + k)), ck = `${bank}${c}`, sk = `${bank}${s}`;
      // (charsets from the bottom, on an even kilobyte, and screens from the top)
      const chars = had.get(ck) ?? open.filter(k => !(k & 1) && open.includes(k + 1)).map(k => bank * 16 + k)[0];
      if (chars == null) continue;
      const screen = had.get(sk) ?? open.map(k => bank * 16 + k).filter(k => k !== chars && k !== chars + 1).pop();
      if (screen == null) continue;
      if (!had.has(ck)) { had.set(ck, chars); used.add(chars).add(chars + 1); parts.push({ at: chars * KB, what: 'chars', look }); }
      if (!had.has(sk)) { had.set(sk, screen); used.add(screen); parts.push({ at: screen * KB, what: 'screen', look }); }
      of.push({ chars: chars * KB, screen: screen * KB });
      return;
    }
    throw new ShowError(`there is room for ${look} of its ${looks.length} frames with a screen and a charset each. Show fewer frames, or let what is new be written into the picture`);
  });
  const taken: [number, number][] = [];
  for (const k of [...used].sort((a, b) => a - b)) { const r = taken[taken.length - 1]; if (r && r[1] === k * KB) r[1] += KB; else taken.push([k * KB, (k + 1) * KB]); }
  return { of, parts: parts.sort((a, b) => a.at - b.at), taken };
}
/** $d018 for a place, and the VIC's bank as the two low bits of $dd00 have it */
export const fastRegs = (p: FastPlace): { d018: number; bank: number } => ({ d018: (((p.screen % BANK) / KB) << 4) | (((p.chars % BANK) / (2 * KB)) << 1), bank: 3 - Math.floor(p.chars / BANK) });

/** Colour RAM is there once, and is written as a frame comes. A cell with nothing in it has the colour the next that is seen there
 *  needs least to change: the one it had. */
function calmColours(s: Scene): Look[] {
  const mask = s.d.mode === 'ecm' ? 63 : 255, n = s.looks.length, out = s.looks.map(l => ({ ...l, color: l.color.slice() }));
  for (let q = 0; q < 1000; q++) {
    const need = s.looks.map((l) => { const at = (l.screen[q] & mask) * 8; return l.map!.subarray(at, at + 8).some(v => v) ? l.color[q] : -1; });
    let last = need.filter(v => v >= 0).pop();
    if (last == null) { for (const l of out) l.color[q] = s.looks[0].color[q]; continue; }
    for (let i = 0; i < n; i++) { if (need[i] >= 0) last = need[i]; out[i].color[q] = last; }
  }
  return out;
}

/** The scene with a place for each of its frames; an error when it is not one that can be shown so. */
export function fastScene(s: Scene): Scene {
  if (s.kind !== 'chars') throw new ShowError(`only characters can be shown fast: ${s.kind === 'bitmap' ? 'a bitmap is 9 KB for each frame, and there is no room for that' : 'sprites change at once as they are'}`);
  if (s.looks.some(l => l.seen.length)) throw new ShowError('only characters alone can be shown fast, and there are sprites over them');
  const looks = calmColours(s);
  return { ...s, looks, fast: fastPlaces(looks) };
}
