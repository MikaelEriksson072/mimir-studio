/* The VIC-II's registers at a place of the C64 screen's picture in words (spec 10.7, VIC-registren på en plats): the
 * cells of the box a click on the stopped picture opens, each coloured by what the register sets, and the words for
 * the one pointed at. */
import { bitsText, fieldValue, h2, h4, ioRegister, VIC_BANK, VIC_NOW_REGS, VIC_REG_COUNT, type VicRegsAt, type VicWriteMark } from '@mimir/core';
import { C64_NAMES } from './palette';
import { writeKind, writeParts, type WriteKind } from './vicwrite';

const hex2 = (v: number) => `$${h2(v).toUpperCase()}`, hex4 = (v: number) => `$${h4(v).toUpperCase()}`;

/** the kinds of register, in the order the box's key says them, and what each is */
export const REG_KINDS: readonly { kind: WriteKind; word: string; title: string }[] = [
  { kind: 'control', word: 'Control', title: '$D011 and $D016: the vertical and horizontal scroll, the mode, 24 or 25 rows and 38 or 40 columns, the screen on' },
  { kind: 'memory', word: 'Memory', title: '$D018 and the bank ($DD00): where in memory the VIC reads the screen, the characters and the bitmap' },
  { kind: 'colour', word: 'Colours', title: '$D020-$D02E: the border, the four backgrounds, the sprites\' two multicolours and each sprite\'s colour' },
  { kind: 'sprite', word: 'Sprites', title: '$D000-$D010, $D015, $D017 and $D01B-$D01D: the sprites\' positions, which are on, expanded, behind the graphics, multicolour' },
  { kind: 'irq', word: 'Raster IRQ', title: '$D012, $D019 and $D01A: the raster line, the interrupt\'s flags and which interrupts are on' },
  { kind: 'other', word: 'Light pen, collisions', title: '$D013, $D014, $D01E and $D01F: read only, the light pen\'s place and the sprites\' collisions' },
];

/** a register's short name in its cell (VIC_BANK: the bank) */
export function regShort(reg: number): string {
  if (reg === VIC_BANK) return 'Bank';
  if (reg < 0x10) return `S${reg >> 1} ${reg & 1 ? 'Y' : 'X'}`;
  if (reg >= 0x27) return `S${reg - 0x27} col`;
  if (reg >= 0x21 && reg <= 0x24) return `Back ${reg - 0x21}`;
  const names: Record<number, string> = {
    0x10: 'X bit 8', 0x11: 'Control 1', 0x12: 'Raster', 0x13: 'Pen X', 0x14: 'Pen Y', 0x15: 'Spr on', 0x16: 'Control 2',
    0x17: 'Tall', 0x18: 'Memory', 0x19: 'IRQ flags', 0x1a: 'IRQs on', 0x1b: 'Behind', 0x1c: 'Spr MC', 0x1d: 'Wide',
    0x1e: 'Spr+spr', 0x1f: 'Spr+bg', 0x20: 'Border', 0x25: 'Spr MC 0', 0x26: 'Spr MC 1',
  };
  return names[reg] ?? '';
}

/** a register's address: $D000-$D02E, the bank's $DD00 */
export const regAddr = (reg: number): string => (reg === VIC_BANK ? '$DD00' : hex4(0xd000 + reg));

/** a register's name as the I/O register's hover has it (the bank: the VIC's bank) */
export const regTitle = (reg: number): string => (reg === VIC_BANK ? 'The VIC\'s bank' : ioRegister(0xd000 + reg)?.title ?? 'VIC register');

/** a register of the box: its value (as a read gives it there; the bank's first address), what it sets, a colour
 *  register's colour, its last write before the place in the frame, and whether it is as the VIC has it now */
export interface RegCell {
  reg: number;
  addr: string;
  short: string;
  kind: WriteKind;
  /** the value in the cell, without its $: `FE`, the bank's `4000` */
  text: string;
  read: number;
  written: number;
  colour: number | null;
  last: VicWriteMark | null;
  now: boolean;
  /** the cell in words, for its label: `$D020 Border colour: $FE` and what it is besides */
  label: string;
}

/** the box's 48 cells: $D000-$D02E in their order, and the bank in the place of $D02F */
export function regCells(r: VicRegsAt): RegCell[] {
  const out: RegCell[] = [];
  for (let reg = 0; reg < VIC_REG_COUNT; reg++) {
    const read = r.read[reg], written = r.written[reg], now = VIC_NOW_REGS.includes(reg), last = r.set.get(reg) ?? null;
    const colour = reg >= 0x20 ? read & 15 : null;
    const said = [
      `${regAddr(reg)} ${regTitle(reg)}: ${hex2(read)}`,
      ...(colour != null ? [C64_NAMES[colour]] : []),
      ...(written !== read && !now ? [`written ${hex2(written)}`] : []),
      ...(now ? ['as the VIC has it now'] : last ? [`written in the frame on line ${last.line}`] : []),
    ];
    out.push({ reg, addr: regAddr(reg), short: regShort(reg), kind: writeKind(reg), text: h2(read).toUpperCase(), read, written, colour, last, now, label: said.join(', ') });
  }
  const last = r.set.get(VIC_BANK) ?? null, from = r.bank * 0x4000;
  out.push({
    reg: VIC_BANK, addr: regAddr(VIC_BANK), short: regShort(VIC_BANK), kind: writeKind(VIC_BANK), text: h4(from).toUpperCase(), read: r.bank, written: r.bank, colour: null, last, now: false,
    label: [`$DD00 The VIC's bank: ${r.bank}, ${hex4(from)}-${hex4(from + 0x3fff)}`, ...(last ? [`written in the frame on line ${last.line}`] : [])].join(', '),
  });
  return out;
}

/** a field of the register pointed at: its bits, its name, its value there and what it controls */
export interface RegField { bits: string; name: string; value: string; desc: string }

/** the words for the register pointed at (`reg`, VIC_BANK the bank): its address and name, its value there (and as
 *  written, where a read gives another), its fields, and its last write in the frame before the place (`where`: the
 *  instruction's place, as a write's dot says it) */
export function regDetail(r: VicRegsAt, reg: number, where: ((at: number) => string | null) | null): { head: string; lines: string[]; fields: RegField[]; last: VicWriteMark | null } {
  const last = r.set.get(reg) ?? null;
  const lastText = (w: VicWriteMark | null): string => {
    if (!w) return r.when === 'last' ? 'Not written in this frame before here: as the frame began' : 'Not written in this frame before here: as the frame began (or as the run started, in its first frame)';
    const p = writeParts(w, where ? where(w.at) : null, false);
    return `Last written ${r.when === 'ahead' ? 'in this frame, before the beam' : 'before here'}: ${p[0]} on ${p[2]}, by ${p[3]}`;
  };
  if (reg === VIC_BANK) {
    const from = r.bank * 0x4000, bits = (3 - r.bank).toString(2).padStart(2, '0');
    return {
      head: '$DD00 · The VIC\'s bank', fields: [], last,
      lines: [`Bank ${r.bank}: the VIC reads ${hex4(from)}-${hex4(from + 0x3fff)} (CIA 2's port A, $DD00, bits 0-1: %${bits})`, lastText(last)],
    };
  }
  const io = ioRegister(0xd000 + reg), read = r.read[reg], written = r.written[reg], now = VIC_NOW_REGS.includes(reg);
  const value = `${hex2(read)} = %${read.toString(2).padStart(8, '0')} (${read})`;
  const lines = [
    now ? `Reads ${value}: as the VIC has it now, not kept for each place of the frame` : `Reads here ${value}${written !== read ? `, written ${hex2(written)}` : ''}`,
  ];
  if (reg === 0x12) lines.push(`The raster interrupt's line, as written: ${(written | ((r.written[0x11] & 0x80) << 1))} (${hex2(written)}, $D011 bit 7 ${r.written[0x11] >> 7})`);
  if (reg >= 0x20) lines.push(`Colour ${read & 15}: ${C64_NAMES[read & 15]}`);
  lines.push(lastText(last));
  const fields = (io?.bits ?? []).filter(b => !b.unused).map(b => ({ bits: bitsText(b), name: b.name || '–', value: fieldValue(b, read).text, desc: b.desc }));
  return { head: `${regAddr(reg)} · ${regTitle(reg)}`, lines, fields, last };
}

/** where the place is, in words: the frame and the raster beam */
export function regsWhen(r: VicRegsAt): string {
  return r.when === 'frame' ? 'This frame, as the beam drew it here'
    : r.when === 'ahead' ? 'The beam has not got here yet: the registers as they are now (as the picture shows it)'
      : 'The last frame drawn whole';
}
