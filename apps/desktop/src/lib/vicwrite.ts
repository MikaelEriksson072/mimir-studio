/* A write to the VIC in words (spec 10.7, Registerskrivningar på bilden): the tag of a dot on the C64 screen. */
import { h2, h4, ioRegister, VIC_BANK, type VicWriteMark } from '@mimir/core';

/** what a VIC register sets, for its colour (a write's dot, the register in the box of the VIC's registers): the screen's
 *  control (scroll, mode, rows and columns: $d011, $d016), where the VIC reads its memory ($d018, the bank), a colour,
 *  a sprite, the raster interrupt, the rest (the light pen, the collisions) */
export type WriteKind = 'control' | 'memory' | 'colour' | 'sprite' | 'irq' | 'other';
export const writeKind = (reg: number): WriteKind =>
  reg === 0x11 || reg === 0x16 ? 'control' : reg === 0x18 || reg === VIC_BANK ? 'memory' : reg >= 0x20 ? 'colour'
    : reg <= 0x10 || reg === 0x15 || reg === 0x17 || (reg >= 0x1b && reg <= 0x1d) ? 'sprite' : reg === 0x12 || reg === 0x19 || reg === 0x1a ? 'irq' : 'other';
export const WRITE_RGB: Record<WriteKind, string> = { control: '#ffd84a', memory: '#7ee07e', colour: '#f48cff', sprite: '#3fd3ea', irq: '#ffb020', other: '#c8c8c8' };

const hex2 = (v: number) => `$${h2(v).toUpperCase()}`, hex4 = (v: number) => `$${h4(v).toUpperCase()}`;

/**
 * A write in words, a part each: the register and the byte written, what the register is, where the beam was, the
 * instruction (and its place: `where`), a read-modify-write's byte written back first, and (`click`) that a click shows
 * it in the code. A write to CIA 2's port A or its direction ($DD00, $DD02) is told by what it did to the VIC's bank:
 * the mark's value is the bank (0-3) and its `port` what was written there.
 */
export function writeParts(w: VicWriteMark, where: string | null, click: boolean): string[] {
  const bank = w.reg === VIC_BANK, p = bank ? w.port : undefined;
  const reg = !bank ? `${hex4(0xd000 + w.reg)} = ${hex2(w.value)}` : p ? `${hex4(0xdd00 + p.reg)} = ${hex2(p.value)}` : '$DD00';
  const what = bank ? `the VIC's bank ${w.value & 3} (${hex4((w.value & 3) * 0x4000)}-${hex4((w.value & 3) * 0x4000 + 0x3fff)})` : ioRegister(0xd000 + w.reg)?.title ?? 'VIC register';
  const parts = [reg, what, `line ${w.line}, cycle ${w.cycle}${w.before ? ' (the frame before)' : ''}`, `${w.ins} at $${h4(w.at & 0xffff)}${where ? ` (${where})` : ''}`];
  // (a read-modify-write's byte written back: the bank's, what was written to the CIA)
  const first = bank ? p?.first : w.first;
  if (first != null) parts.push(`${hex2(first)} written back a cycle before (a read-modify-write)`);
  if (click) parts.push('Click: show it in the code');
  return parts;
}
