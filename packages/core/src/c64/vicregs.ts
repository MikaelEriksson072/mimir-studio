/* =====================================================================
 * The VIC-II's registers, bit by bit: what an address of $d000-$d3ff is and what each of its bits controls, for the
 * hover over one (the Assembler's and the source's editor, a script, the listing). Also what a store writes there when
 * the instructions before it load the register with a number (lda #$1b / sta $d011).
 * ===================================================================== */
import type { Addr, ListingLine } from '../types';
import { OPC } from '../cpu/opcodes';
import { TASS_ALL_MNEMONICS } from '../verify/tass-cpu';
import { SYM } from './symbols';

/** a field of a register: bits `hi` down to `lo` */
export interface HwBits {
  hi: number; lo: number;
  /** the name the VIC-II's documents give it (RST8, ECM …); '' for bits that do nothing */
  name: string;
  desc: string;
  /** what a value of the field means, when it is more than its number (an address, a colour) */
  show?: (v: number) => string;
}

export interface HwRegister {
  /** the address asked for */
  addr: Addr;
  /** the register's own address, $d000-$d03f (`addr` is a mirror of it when they differ) */
  reg: Addr;
  chip: 'VIC-II';
  /** the hardware name (VIC_SCREEN_CTRL1); '' for $d02f-$d03f */
  name: string;
  title: string;
  desc: string;
  access: 'read and write' | 'read only' | 'none';
  /** what the KERNAL sets it to at a reset, when it sets it */
  reset?: number;
  bits: HwBits[];
  notes: string[];
  mirror: boolean;
}

const COLOURS = ['black', 'white', 'red', 'cyan', 'purple', 'green', 'blue', 'yellow', 'orange', 'brown', 'light red', 'dark grey', 'grey', 'light green', 'light blue', 'light grey'];
const hx = (v: number, d = 4) => `$${v.toString(16).padStart(d, '0')}`;
const colour = (v: number) => `${v} ${COLOURS[v & 15]}`;
const UNUSED = (hi: number, lo: number): HwBits => ({ hi, lo, name: '', desc: 'Unused: read as 1' });
const colourReg = (desc: string): HwBits[] => [UNUSED(7, 4), { hi: 3, lo: 0, name: '', desc, show: colour }];
/** a register of one bit per sprite: bit n is sprite n's */
const perSprite = (what: (n: number) => string): HwBits[] => [7, 6, 5, 4, 3, 2, 1, 0].map(n => ({ hi: n, lo: n, name: `M${n}`, desc: what(n) }));
const MODES = 'The screen\'s mode is ECM, BMM ($d011 bits 6 and 5) and MCM ($d016 bit 4): 000 text, 001 multicolour text, 010 bitmap, 011 multicolour bitmap, 100 extended colour text; the others show only black';

const REGS = new Map<number, Omit<HwRegister, 'addr' | 'reg' | 'chip' | 'name' | 'mirror'>>();
for (let n = 0; n < 8; n++) {
  REGS.set(n * 2, {
    title: `Sprite ${n} X position`, desc: `Bits 0-7 of the X position of sprite ${n}'s left edge; bit 8 is bit ${n} of $d010.`, access: 'read and write',
    bits: [{ hi: 7, lo: 0, name: `M${n}X`, desc: `X position bits 0-7 (with bit 8: 0-511). Sprite ${n} is wholly on a 40-column screen at X 24-320 ($018-$140)`, show: v => `${v}` }], notes: [],
  });
  REGS.set(n * 2 + 1, {
    title: `Sprite ${n} Y position`, desc: `The raster line sprite ${n}'s top line is drawn on.`, access: 'read and write',
    bits: [{ hi: 7, lo: 0, name: `M${n}Y`, desc: `Y position (0-255). Sprite ${n} is wholly on a 25-row screen at Y 50-229 ($32-$e5)`, show: v => `${v}` }], notes: [],
  });
  REGS.set(0x27 + n, { title: `Sprite ${n} colour`, desc: `The colour of sprite ${n}'s set pixels (its %10 pixels when it is multicolour).`, access: 'read and write', bits: colourReg(`Sprite ${n}'s colour (0-15)`), notes: [] });
}
REGS.set(0x10, { title: 'Sprites\' X position bit 8', desc: 'Bit 8 of each sprite\'s X position, for X 256-511.', access: 'read and write', bits: perSprite(n => `Bit 8 of sprite ${n}'s X position ($d0${(n * 2).toString(16).padStart(2, '0')})`), notes: [] });
REGS.set(0x11, {
  title: 'Control register 1', desc: 'Vertical scroll, 24 or 25 rows, screen on, bitmap and extended colour mode, and bit 8 of the raster line.', access: 'read and write', reset: 0x1b,
  bits: [
    { hi: 7, lo: 7, name: 'RST8', desc: 'Read: bit 8 of the current raster line. Write: bit 8 of the raster interrupt\'s line ($d012)' },
    { hi: 6, lo: 6, name: 'ECM', desc: 'Extended colour mode: each character\'s bits 6-7 pick its background ($d021-$d024), 64 characters' },
    { hi: 5, lo: 5, name: 'BMM', desc: 'Bitmap mode: 8000 bytes of pixels (at $0000 or $2000 in the bank, $d018 bit 3) in place of characters' },
    { hi: 4, lo: 4, name: 'DEN', desc: 'Screen on. 0: only the border\'s colour is shown, and the VIC-II takes no cycles from the CPU (no badlines); read at raster line $30' },
    { hi: 3, lo: 3, name: 'RSEL', desc: '1: 25 rows. 0: 24 rows, the border over half a row at the top and the bottom (vertical scrolling; cleared on the right line it opens the upper and lower border)' },
    { hi: 2, lo: 0, name: 'YSCROLL', desc: 'Vertical fine scroll in pixels (0-7; 3 is the normal place). A badline comes where a line\'s three low bits are this', show: v => `${v}` },
  ],
  notes: [MODES],
});
REGS.set(0x12, {
  title: 'Raster line', desc: 'Read: bits 0-7 of the line the VIC-II draws now (bit 8 is $d011 bit 7; PAL lines 0-311, NTSC 0-262). Write: bits 0-7 of the line of the raster interrupt.', access: 'read and write',
  bits: [{ hi: 7, lo: 0, name: 'RASTER', desc: 'Read: the current raster line, bits 0-7. Write: the raster interrupt\'s line, bits 0-7 ($d01a bit 0 turns it on)', show: v => `${v} (${hx(v, 2)})` }], notes: [],
});
REGS.set(0x13, { title: 'Light pen X', desc: 'Where the light pen was triggered (or the joystick port\'s fire line went low), in steps of 2 pixels.', access: 'read only', bits: [{ hi: 7, lo: 0, name: 'LPX', desc: 'X position / 2 (bits 1-8 of the X position)', show: v => `${v * 2}` }], notes: [] });
REGS.set(0x14, { title: 'Light pen Y', desc: 'The raster line the light pen was triggered on.', access: 'read only', bits: [{ hi: 7, lo: 0, name: 'LPY', desc: 'Raster line, bits 0-7', show: v => `${v}` }], notes: [] });
REGS.set(0x15, { title: 'Sprites on', desc: 'Which sprites are shown.', access: 'read and write', bits: perSprite(n => `1: sprite ${n} is shown`), notes: [] });
REGS.set(0x16, {
  title: 'Control register 2', desc: 'Horizontal scroll, 38 or 40 columns and multicolour mode.', access: 'read and write', reset: 0xc8,
  bits: [
    UNUSED(7, 6),
    { hi: 5, lo: 5, name: 'RES', desc: 'Does nothing on the C64\'s VIC-II (6567, 6569, 8562, 8565)' },
    { hi: 4, lo: 4, name: 'MCM', desc: 'Multicolour mode: pixels two wide and four colours, in text for the characters whose colour RAM has bit 3 set, in bitmap mode for all' },
    { hi: 3, lo: 3, name: 'CSEL', desc: '1: 40 columns. 0: 38 columns, the border over a column on each side (horizontal scrolling; cleared on the right cycle it opens the side border)' },
    { hi: 2, lo: 0, name: 'XSCROLL', desc: 'Horizontal fine scroll in pixels (0-7; 0 is the normal place)', show: v => `${v}` },
  ],
  notes: [MODES],
});
REGS.set(0x17, { title: 'Sprites twice as tall', desc: 'Which sprites are drawn twice as tall (42 lines).', access: 'read and write', bits: perSprite(n => `1: sprite ${n} is twice as tall`), notes: [] });
REGS.set(0x18, {
  title: 'Memory setup', desc: 'Where the screen and the character set (or the bitmap) are in the VIC-II\'s bank of 16K, which $dd00 bits 0-1 pick.', access: 'read and write', reset: 0x15,
  bits: [
    { hi: 7, lo: 4, name: 'VM13-VM10', desc: 'The screen (1000 bytes, and the sprite pointers at its +$3f8) at this × $0400 in the bank', show: v => `screen at +${hx(v * 0x400)}` },
    { hi: 3, lo: 1, name: 'CB13-CB11', desc: 'The character set at this × $0800 in the bank (banks 0 and 2 see the character ROM at +$1000-$1fff). In bitmap mode bit 3 alone: the bitmap at +$0000 or +$2000', show: v => `characters at +${hx(v * 0x800)}, a bitmap at +${hx((v & 4) * 0x800)}` },
    UNUSED(0, 0),
  ],
  notes: ['The KERNAL writes $15 (the screen at $0400, upper case and graphics) or $17 (lower and upper case)'],
});
REGS.set(0x19, {
  title: 'Interrupt status', desc: 'What has happened of the VIC-II\'s interrupts. A 1 written to a bit acknowledges it (lda #$ff / sta $d019, asl $d019 and dec $d019 all do); an interrupt that is on comes again until its bit is acknowledged.', access: 'read and write',
  bits: [
    { hi: 7, lo: 7, name: 'IRQ', desc: 'Read: 1 when one of the bits below has happened and its interrupt is on ($d01a): the VIC-II holds the IRQ line low' },
    UNUSED(6, 4),
    { hi: 3, lo: 3, name: 'ILP', desc: 'The light pen was triggered' },
    { hi: 2, lo: 2, name: 'IMMC', desc: 'Two sprites touched ($d01e)' },
    { hi: 1, lo: 1, name: 'IMBC', desc: 'A sprite touched the screen\'s graphics ($d01f)' },
    { hi: 0, lo: 0, name: 'IRST', desc: 'The raster line reached the line in $d012 (and $d011 bit 7)' },
  ],
  notes: [],
});
REGS.set(0x1a, {
  title: 'Interrupts on', desc: 'Which of the VIC-II\'s events give an interrupt (IRQ).', access: 'read and write',
  bits: [
    UNUSED(7, 4),
    { hi: 3, lo: 3, name: 'ELP', desc: '1: an interrupt when the light pen is triggered' },
    { hi: 2, lo: 2, name: 'EMMC', desc: '1: an interrupt when two sprites touch' },
    { hi: 1, lo: 1, name: 'EMBC', desc: '1: an interrupt when a sprite touches the screen\'s graphics' },
    { hi: 0, lo: 0, name: 'ERST', desc: '1: an interrupt at the raster line in $d012 (and $d011 bit 7)' },
  ],
  notes: [],
});
REGS.set(0x1b, { title: 'Sprites behind the graphics', desc: 'Which sprites are drawn behind the screen\'s foreground pixels.', access: 'read and write', bits: perSprite(n => `1: sprite ${n} is behind the foreground pixels (still in front of the background colour). 0: in front`), notes: [] });
REGS.set(0x1c, { title: 'Multicolour sprites', desc: 'Which sprites are multicolour: 12 pixels two wide, %01 $d025, %10 the sprite\'s own colour, %11 $d026.', access: 'read and write', bits: perSprite(n => `1: sprite ${n} is multicolour`), notes: [] });
REGS.set(0x1d, { title: 'Sprites twice as wide', desc: 'Which sprites are drawn twice as wide (48 pixels).', access: 'read and write', bits: perSprite(n => `1: sprite ${n} is twice as wide`), notes: [] });
REGS.set(0x1e, { title: 'Sprite-sprite collisions', desc: 'Which sprites have touched another sprite since this was last read; reading clears it.', access: 'read only', bits: perSprite(n => `1: sprite ${n} touched another sprite`), notes: [] });
REGS.set(0x1f, { title: 'Sprite-graphics collisions', desc: 'Which sprites have touched the screen\'s foreground pixels since this was last read; reading clears it.', access: 'read only', bits: perSprite(n => `1: sprite ${n} touched the graphics`), notes: [] });
REGS.set(0x20, { title: 'Border colour', desc: 'The colour of the border around the screen.', access: 'read and write', reset: 0x0e, bits: colourReg('The border\'s colour (0-15)'), notes: [] });
REGS.set(0x21, { title: 'Background colour 0', desc: 'The screen\'s background: the %00 pixels of text and of a multicolour bitmap, extended colour characters with bits 6-7 %00. A hires bitmap takes its colours from the screen instead.', access: 'read and write', reset: 0x06, bits: colourReg('Background colour (0-15)'), notes: [] });
REGS.set(0x22, { title: 'Background colour 1', desc: 'The %01 pixels of multicolour characters; the background of extended colour characters with bits 6-7 %01.', access: 'read and write', bits: colourReg('Background colour 1 (0-15)'), notes: [] });
REGS.set(0x23, { title: 'Background colour 2', desc: 'The %10 pixels of multicolour characters; the background of extended colour characters with bits 6-7 %10.', access: 'read and write', bits: colourReg('Background colour 2 (0-15)'), notes: [] });
REGS.set(0x24, { title: 'Background colour 3', desc: 'The background of extended colour characters with bits 6-7 %11.', access: 'read and write', bits: colourReg('Background colour 3 (0-15)'), notes: [] });
REGS.set(0x25, { title: 'Sprite multicolour 0', desc: 'The %01 pixels of every multicolour sprite.', access: 'read and write', bits: colourReg('Sprite multicolour 0 (0-15)'), notes: [] });
REGS.set(0x26, { title: 'Sprite multicolour 1', desc: 'The %11 pixels of every multicolour sprite.', access: 'read and write', bits: colourReg('Sprite multicolour 1 (0-15)'), notes: [] });

/** The VIC-II's register at `addr` ($d000-$d3ff: the VIC-II sees only an address's six low bits, so $d040-$d3ff are
 *  mirrors of $d000-$d03f), or null for another address. $d02f-$d03f are no registers. */
export function vicRegister(addr: Addr): HwRegister | null {
  if (addr < 0xd000 || addr > 0xd3ff) return null;
  const o = addr & 0x3f, reg = 0xd000 + o, mirror = reg !== addr;
  const r = REGS.get(o);
  if (!r) return { addr, reg, chip: 'VIC-II', name: '', title: 'No register', desc: 'The VIC-II has no register here: reading gives $ff, writing does nothing (the C128\'s VIC-II uses $d02f and $d030).', access: 'none', bits: [], notes: [], mirror };
  return { ...r, addr, reg, chip: 'VIC-II', name: SYM.exact.get(reg)?.name ?? '', mirror };
}

/** the bits of a field as the table writes them: `7`, `3-0` */
export const bitsText = (b: Pick<HwBits, 'hi' | 'lo'>): string => (b.hi === b.lo ? `${b.hi}` : `${b.hi}-${b.lo}`);

/** a field's value in `v` (the whole register's byte), and what it means */
export function fieldValue(b: HwBits, v: number): { value: number; text: string } {
  const value = (v >> b.lo) & ((1 << (b.hi - b.lo + 1)) - 1);
  const w = b.hi - b.lo + 1;
  return { value, text: b.show ? b.show(value) : w === 1 ? `${value}` : `%${value.toString(2).padStart(w, '0')}` };
}

/** the register's first lines: its address and name, what it is, and a mirror's register */
export function vicRegisterHead(r: HwRegister): { head: string; lines: string[] } {
  const head = `${hx(r.addr)}${r.name ? ` ${r.name}` : ''} · VIC-II ${r.title.charAt(0).toLowerCase()}${r.title.slice(1)}`;
  const lines = [
    ...(r.mirror ? [`A mirror of ${hx(r.reg)}: the VIC-II sees only the address's six low bits.`] : []),
    r.desc,
    ...(r.access === 'none' ? [] : [`${r.access === 'read only' ? 'Read only' : 'Read and written'}${r.reset != null ? `; the KERNAL sets ${hx(r.reset, 2)}` : ''}.`]),
  ];
  return { head, lines };
}

/** The hover's text in Markdown, in sections: the register (and with `value`, what the instruction stores there), a
 *  table of its bits and what each controls (with `value` the value of each), and its notes. */
export function vicRegisterMarkdown(r: HwRegister, value?: number | null): string[] {
  const { head, lines } = vicRegisterHead(r);
  const esc = (s: string) => s.replace(/[|*_]/g, c => `\\${c}`);
  const top = [`**${esc(head)}**`, lines.map(esc).join('  \n'), ...(value != null ? [`Written here: **${hx(value, 2)}** = %${value.toString(2).padStart(8, '0')} (${value})`] : [])];
  const out = [top.join('\n\n')];
  if (r.bits.length) {
    const known = value != null;
    const rows = [`| Bit | Name | What it controls |${known ? ' Here |' : ''}`, `|:--|:--|:--|${known ? ':--|' : ''}`];
    for (const b of r.bits) rows.push(`| ${bitsText(b)} | ${esc(b.name) || '–'} | ${esc(b.desc)} |${known ? ` ${esc(fieldValue(b, value!).text)} |` : ''}`);
    out.push(rows.join('\n'));
  }
  if (r.notes.length) out.push(r.notes.map(n => `_${esc(n)}_`).join('\n\n'));
  return out;
}

/* ---------- what a store writes ---------- */

/** an instruction before a store, nearest first: its mnemonic, its operand (none, a number `#…` or memory), the
 *  number's value (null: one Mimir cannot work out), and whether other code can come to it (a label on it) */
export interface PriorIns { mn: string; mode: 'none' | 'imm' | 'mem'; imm?: number | null; target?: boolean }

/** the register each instruction sets; asl, lsr, rol and ror set A without an operand */
const WRITES: Record<string, string> = {
  lda: 'a', txa: 'a', tya: 'a', pla: 'a', adc: 'a', sbc: 'a', and: 'a', ora: 'a', eor: 'a',
  ldx: 'x', tax: 'x', tsx: 'x', inx: 'x', dex: 'x', ldy: 'y', tay: 'y', iny: 'y', dey: 'y', lax: 'ax',
};
/** instructions that set no register (a memory's asl … the same): stores, compares, flags, the stack's pushes */
const KEEPS = new Set(['sta', 'stx', 'sty', 'sax', 'cmp', 'cpx', 'cpy', 'bit', 'clc', 'sec', 'cli', 'sei', 'clv', 'cld', 'sed', 'nop', 'inc', 'dec', 'txs', 'pha', 'php', 'plp', 'asl', 'lsr', 'rol', 'ror']);
const SHIFTS = new Set(['asl', 'lsr', 'rol', 'ror']);

/**
 * The byte a store (`sta`, `stx`, `sty`) writes when the instructions before it (nearest first, at most 8) load its
 * register with a number and none between changes the register, jumps or can be come to from elsewhere; else null.
 * `storeTarget`: the store itself has a label (other code may come to it with another value).
 */
export function storedValue(store: string, before: readonly PriorIns[], storeTarget = false): number | null {
  const m = /^st([axy])$/i.exec(store);
  if (!m || storeTarget) return null;
  const reg = m[1].toLowerCase();
  for (const p of before.slice(0, 8)) {
    const mn = p.mn.toLowerCase();
    const w = SHIFTS.has(mn) && p.mode === 'none' ? 'a' : WRITES[mn];
    if (w?.includes(reg)) return mn === `ld${reg}` && p.mode === 'imm' ? p.imm ?? null : null;
    if (w == null && !KEEPS.has(mn)) return null;
    if (p.target) return null;
  }
  return null;
}

/** a number as the listing writes it: $1b, %00011011, 27 */
const numberOf = (s: string): number | null => {
  let m: RegExpExecArray | null;
  if ((m = /^\$([0-9a-f]+)$/i.exec(s))) return parseInt(m[1], 16);
  if ((m = /^%([01]+)$/.exec(s))) return parseInt(m[1], 2);
  return /^\d+$/.test(s) ? parseInt(s, 10) : null;
};

/** what the store at line `i` of the listing writes (storedValue), read from the lines' operands (a relocated block's
 *  lines are at the addresses they run at, not where their bytes are) */
export function listingStoredValue(lines: readonly ListingLine[], i: number): number | null {
  const l = lines[i];
  if (!l || l.k !== 'ins' || !/^st[axy]$/i.test(l.mn) || l.tok.some(t => t.t === 'p' && /[,(]/.test(t.s))) return null;
  const before: PriorIns[] = [];
  let storeTarget = false;
  for (let j = i - 1; j >= 0 && before.length < 8; j--) {
    const x = lines[j];
    if (x.k === 'cmt' || x.k === 'blank') continue;
    if (x.k === 'lbl') { if (before.length) before[before.length - 1].target = true; else storeTarget = true; continue; }
    if (x.k !== 'ins') break;
    const t0 = x.tok[0];
    if (!t0) { before.push({ mn: x.mn, mode: 'none' }); continue; }
    if (!(t0.t === 'p' && t0.s.startsWith('#'))) { before.push({ mn: x.mn, mode: 'mem' }); continue; }
    // #$1b; #<label, #>label (the label's address); anything else Mimir does not work out
    const rest = x.tok.slice(1), half = t0.s.slice(1);
    let v: number | null = null;
    if (!half && rest.length === 1 && rest[0].t === 'num') v = numberOf(rest[0].s);
    else if ((half === '<' || half === '>') && rest.length === 1 && rest[0].to != null) v = half === '<' ? rest[0].to & 0xff : (rest[0].to >> 8) & 0xff;
    before.push({ mn: x.mn, mode: 'imm', imm: v != null && v >= 0 && v <= 0xff ? v : null });
  }
  return storedValue(l.mn, before, storeTarget);
}

/**
 * The instructions before line `line` (1-based) of a source, nearest first, for storedValue: read as Kick Assembler or
 * 64tass writes them; a line Mimir does not read as an instruction (a directive, a macro, a scope's brace) ends them.
 * `valueOf`: a name's value (the program's constants). Also whether the store's own line has a label.
 */
export function asmPriorIns(src: readonly string[], line: number, lang: 'kickass' | '64tass', valueOf: (name: string) => number | undefined): { before: PriorIns[]; storeTarget: boolean } {
  const isMn = (w: string) => OPC.some(o => o.mn.toLowerCase() === w) || (lang === '64tass' && TASS_ALL_MNEMONICS.has(w));
  const parse = (raw: string): { label: boolean; mn: string | null; arg: string } | 'skip' | 'stop' => {
    let s = lang === '64tass' ? raw.replace(/;.*$/, '') : raw.replace(/\/\*.*?\*\//g, '').replace(/\/\/.*$/, '');
    if (!s.trim()) return 'skip';
    let label = false;
    if (lang === 'kickass') {
      const lm = /^\s*(?:![A-Za-z_]\w*|!|[A-Za-z_]\w*)\s*:/.exec(s);
      if (lm) { label = true; s = s.slice(lm[0].length); }
    } else {
      const lm = /^\s*([A-Za-z_]\w*:?|[+-]+)(?=\s|$)/.exec(s);
      if (lm && !isMn(lm[1].replace(/:$/, '').toLowerCase())) { label = true; s = s.slice(lm[0].length); }
    }
    if (!s.trim()) return { label, mn: null, arg: '' };
    const im = /^\s*([A-Za-z]{3})(?:\.[A-Za-z]+)?(?:\s+(.*?))?\s*$/.exec(s);
    if (!im || !isMn(im[1].toLowerCase())) return 'stop';
    return { label, mn: im[1].toLowerCase(), arg: (im[2] ?? '').trim() };
  };
  const value = (t: string): number | undefined => {
    const x = t.trim();
    const n = numberOf(x);
    if (n != null) return n;
    return /^[A-Za-z_][\w.]*$/.test(x) ? valueOf(x) : undefined;
  };
  const operand = (arg: string): Pick<PriorIns, 'mode' | 'imm'> => {
    // (Kick Assembler's `asl` and 64tass's `asl a`: the accumulator)
    if (!arg || /^a$/i.test(arg)) return { mode: 'none' };
    if (!arg.startsWith('#')) return { mode: 'mem' };
    const e = arg.slice(1).trim(), half = e[0] === '<' || e[0] === '>' ? e[0] : '';
    const v = value(half ? e.slice(1) : e);
    const b = v == null ? null : half === '<' ? v & 0xff : half === '>' ? (v >> 8) & 0xff : v;
    return { mode: 'imm', imm: b != null && b >= 0 && b <= 0xff ? b : null };
  };
  const own = parse(src[line - 1] ?? '');
  const storeTarget = typeof own === 'object' && own.label;
  const before: PriorIns[] = [];
  for (let j = line - 2; j >= 0 && before.length < 8; j--) {
    const p = parse(src[j]);
    if (p === 'skip') continue;
    if (p === 'stop') break;
    if (p.mn) before.push({ mn: p.mn, ...operand(p.arg) });
    if (p.label) {
      // a label alone on its line: the instruction under it can be come to (the store itself: nothing is known)
      if (before.length) before[before.length - 1].target = true;
      else return { before, storeTarget: true };
    }
  }
  return { before, storeTarget };
}
