/* =====================================================================
 * The VIC-II's registers at a place of a frame (spec 10.7, VIC-registren på en plats): what the program had written
 * to each by the time the raster beam was there, and what a read of each gives there. The whole C64 (AsmC64) keeps
 * the registers each frame began with and every write made in it, each with its cycle; played onto the first up to a
 * place, they are the registers the VIC drew that place with.
 * ===================================================================== */
import { VIC_BANK, type VicWrite } from './vic-beam';
import type { VicWriteMark } from './vicscreen';

/** the VIC's registers: $D000-$D02E (the rest of its 64 read $FF) */
export const VIC_REG_COUNT = 0x2f;

/** the registers a write does not set and whose value is not kept for each place of a frame: the light pen's latches
 *  ($D013, $D014), the interrupt flags ($D019, a write acknowledges them) and the sprites' collisions ($D01E, $D01F).
 *  VicRegsAt has them as the VIC has them now. */
export const VIC_NOW_REGS: readonly number[] = [0x13, 0x14, 0x19, 0x1e, 0x1f];

/** what VicRegsAt takes of the VIC as it is now: those of VIC_NOW_REGS, as a read gives them now (without what the
 *  read does: the collisions are not cleared) */
export type VicNow = Readonly<Record<0x13 | 0x14 | 0x19 | 0x1e | 0x1f, number>>;

/** The VIC's registers at a place of a frame (AsmC64.vicRegsAt). */
export interface VicRegsAt {
  /** the place: the raster line and the cycle of it (as RasterBeam counts them) */
  line: number;
  cycle: number;
  /** the frame the place is in: the frame the beam is drawing, before the beam ('frame'); past where the beam is
   *  now, which the picture shows as the C64 stands now, so with the registers as they are now ('ahead'); the last
   *  frame drawn whole ('last') */
  when: 'frame' | 'ahead' | 'last';
  /** $D000-$D02E as the program had written them there: $D011's bit 7 and $D012 the raster interrupt's line, the
   *  bits that do nothing as written; those of VIC_NOW_REGS as the VIC has them now */
  written: Uint8Array;
  /** $D000-$D02E as a read gives them there: $D012 and bit 7 of $D011 the place's raster line, the bits that do
   *  nothing 1 ($D016's 6-7, $D018's 0, $D01A's 4-7, the colours' 4-7); those of VIC_NOW_REGS as now */
  read: Uint8Array;
  /** the VIC's bank there (0-3: $0000, $4000, $8000, $C000), CIA 2's port A bits 0-1 the other way round */
  bank: number;
  /** the last write to each register before the place in its frame (VIC_BANK: the bank's), as the dots' marks have
   *  them; a register not in it was not written in the frame before the place */
  set: Map<number, VicWriteMark>;
}

/** a write put into registers kept as the program wrote them (`r`: VIC_REG_COUNT registers, the bank at VIC_BANK):
 *  the bank's, a register's; those of VIC_NOW_REGS are not written */
export function putWrite(r: Uint8Array, w: Pick<VicWrite, 'reg' | 'value'>): void {
  if (w.reg === VIC_BANK) r[VIC_BANK] = w.value & 3;
  else if (w.reg < VIC_REG_COUNT && !VIC_NOW_REGS.includes(w.reg)) r[w.reg] = w.value;
}

/** the registers (and the bank, at VIC_BANK) a frame that began at cycle `frameAt` with `start` had at `place` cycles
 *  into it: its writes up to that cycle, the one made in it too (the picture shows a write from its own cycle), put
 *  into a copy of `start` */
export function regsPlayed(start: Uint8Array, writes: readonly VicWrite[], frameAt: number, place: number): Uint8Array {
  const r = start.slice();
  for (const w of writes) {
    if (w.at - frameAt > place) break;
    putWrite(r, w);
  }
  return r;
}

/** the registers as a read gives them on raster line `line`, from those `written` (VIC_NOW_REGS from `now`) */
export function regsRead(written: Uint8Array, line: number, now: VicNow): Uint8Array {
  const r = new Uint8Array(VIC_REG_COUNT);
  for (let i = 0; i < VIC_REG_COUNT; i++) r[i] = i >= 0x20 ? written[i] | 0xf0 : written[i];
  r[0x11] = (written[0x11] & 0x7f) | ((line & 0x100) >> 1);
  r[0x12] = line & 0xff;
  r[0x16] = written[0x16] | 0xc0;
  r[0x18] = written[0x18] | 0x01;
  r[0x1a] = written[0x1a] | 0xf0;
  for (const k of VIC_NOW_REGS) r[k] = now[k as keyof VicNow];
  return r;
}

/** the VIC's mode, the screen, the characters or the bitmap, the bank, the rows, columns and scroll, as registers
 *  (`written`) and the bank say them, in words: `Text · screen $0400 · characters $1000 (the character ROM: upper
 *  case) · bank 0 · the screen on, 25 rows, 40 columns · scroll X 0, Y 3` */
export function regsSummary(written: Uint8Array, bank: number): string {
  const d011 = written[0x11], d016 = written[0x16], d018 = written[0x18], k = bank & 3, base = k << 14;
  const ecm = (d011 >> 6) & 1, bmm = (d011 >> 5) & 1, mcm = (d016 >> 4) & 1, mode = (ecm << 2) | (bmm << 1) | mcm;
  const MODES = ['Text', 'Multicolour text', 'Bitmap', 'Multicolour bitmap', 'Extended colour text', 'Invalid mode (ECM + MCM: black)', 'Invalid mode (ECM + bitmap: black)', 'Invalid mode (ECM + multicolour bitmap: black)'];
  const hx = (v: number) => `$${v.toString(16).toUpperCase().padStart(4, '0')}`;
  const screen = base | ((d018 >> 4) << 10);
  const parts = [MODES[mode], `screen ${hx(screen)}`];
  if (bmm) parts.push(`bitmap ${hx(base | ((d018 & 8) << 10))}`);
  else {
    const chars = base | (((d018 >> 1) & 7) << 11);
    // (the VIC sees the character ROM at $1000-$1FFF of banks 0 and 2)
    const rom = (k & 1) === 0 && (chars & 0x3fff) >= 0x1000 && (chars & 0x3fff) < 0x2000;
    parts.push(`characters ${hx(chars)}${rom ? ` (the character ROM: ${(chars & 0x800) ? 'lower case' : 'upper case'})` : ''}`);
  }
  parts.push(`bank ${k}`, `the screen ${d011 & 0x10 ? 'on' : 'off'}, ${d011 & 8 ? 25 : 24} rows, ${d016 & 8 ? 40 : 38} columns`, `scroll X ${d016 & 7}, Y ${d011 & 7}`);
  return parts.join(' · ');
}
