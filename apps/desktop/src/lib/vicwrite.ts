/* A write to the VIC in words (spec 10.7, Registerskrivningar på bilden): the tag of a dot on the C64 screen. */
import { h2, h4, ioRegister, VIC_BANK, type VicWriteMark } from '@mimir/core';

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
