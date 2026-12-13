/* What the VIC-II shows on a raster line (spec 10.7, Grafiken på en rad): the border, or the graphics in their mode, from
 * where in memory (the screen's 40 bytes of the row and their colours, the characters or the bitmap, in which bank) and
 * which pixel row of the character row, as the VIC that draws a running C64's picture (VicBeam) had them at the line's
 * first graphics fetch (cycle 15); a write that changed the mode or the memory later in the line, and the sprites drawn
 * on it. VicBeam keeps a record of each line of a frame (GFX_WORDS numbers), lineGfxOf reads one, lineGfxText says it. */

/** the numbers a line's record has in VicBeam's records of a frame (312 lines) */
export const GFX_WORDS = 3;
// The record's first number: $D011 (ECM and BMM as the graphics were fetched in, a cycle late), $D016, $D018 and the
// bank, the display state, the vertical border, a bad line, whether the line was drawn at all, and whether the third
// number is taken; the second: VC and RC, the cycle a write changed the mode or the memory in and which register it
// was, the sprites drawn; the third: where the line buffer's last character was read from, after the line's fetches
// (VicBeam's vmlAt: its place in colour RAM in the high half, the screen byte's address in the low; -1 not read from
// memory). The last, as the bad line that read the first ones may not have read them from memory (FLI's first three).
export const GFX_DISPLAY = 1 << 26, GFX_BORDER = 1 << 27, GFX_BAD = 1 << 28, GFX_SEEN = 1 << 29, GFX_CELL = 1 << 30;
/** where the second number has the cycle of a change (6 bits, 0: none), its register (2 bits: GFX_REGS) and the sprites */
export const GFX_CHANGED = 13, GFX_REG = 19, GFX_SPRITES = 21;
/** the registers a change in the line is told of ($D011, $D016, $D018, the bank: VicBeam's VIC_BANK), and the bits of
 *  each that change the graphics: ECM and BMM, MCM, the screen's and the characters' or bitmap's places, the bank */
export const GFX_REGS = [0x11, 0x16, 0x18, 0x40] as const;
export const GFX_MASKS = [0x60, 0x10, 0xfe, 3] as const;

/** What the VIC showed on a raster line (VicLineUse.gfx). */
export interface VicLineGfx {
  /** the vertical border was on over the line: no graphics, the border's colour only */
  border: boolean;
  /** display state: the VIC drew a row of the screen (else idle: the byte at $3FFF of its bank, $39FF with ECM) */
  display: boolean;
  /** a bad line: the screen's 40 bytes and their colours read in it */
  bad: boolean;
  /** $D011 (its ECM and BMM those the graphics were fetched in), $D016, $D018 and the VIC's bank (0-3: $0000, $4000,
   *  $8000, $C000) at the line's first graphics fetch */
  d011: number;
  d016: number;
  d018: number;
  bank: number;
  /** the video counter VC (0-1023: 40 a character row) and RC (the pixel row of the characters, 0-7) there */
  vc: number;
  rc: number;
  /** where the 40 bytes of the screen drawn on the line were read from (on the bad line that read them): the first's
   *  address in the 64 KB, and its place in colour RAM (0-1023) */
  screen: number;
  colours: number;
  /** the first cycle (15-53) in which a write changed the mode, the memory or the bank (0: none), and the register
   *  ($11, $16, $18, or $40: the bank) */
  changed: number;
  changedReg: number;
  /** the sprites with pixels drawn on the line outside the border (a bit each) */
  sprites: number;
  /** stopped: a line the raster beam has not got to yet, drawn as the C64 stands now (as the picture has it); or one
   *  of the frame before (a picture as the beam draws it) */
  ahead?: boolean;
  before?: boolean;
}

/** Line `L`'s record in `rec` (VicBeam.gfx); null where the VIC did not draw the line (a run that began after it). */
export function lineGfxOf(rec: ArrayLike<number>, L: number, when: 'ahead' | 'before' | null = null): VicLineGfx | null {
  const o = L * GFX_WORDS, a = rec[o], b = rec[o + 1], cell = rec[o + 2];
  if (!(a & GFX_SEEN)) return null;
  const d018 = (a >> 16) & 0xff, bank = (a >> 24) & 3, vc = b & 0x3ff;
  // (the first character's place from the last's: 39 before it, within the screen's 1 KB; not read, as the registers
  // and VC say)
  const read = (a & GFX_CELL) !== 0 && cell >= 0, last = cell & 0xffff;
  const changed = (b >> GFX_CHANGED) & 63;
  return {
    border: (a & GFX_BORDER) !== 0, display: (a & GFX_DISPLAY) !== 0, bad: (a & GFX_BAD) !== 0,
    d011: a & 0xff, d016: (a >> 8) & 0xff, d018, bank, vc, rc: (b >> 10) & 7,
    screen: read ? (last & ~0x3ff) | ((last - 39) & 0x3ff) : (bank << 14) | ((d018 & 0xf0) << 6) | vc,
    colours: read ? (((cell >>> 16) & 0x3ff) - 39) & 0x3ff : vc,
    changed, changedReg: changed ? GFX_REGS[(b >> GFX_REG) & 3] : 0, sprites: (b >> GFX_SPRITES) & 0xff,
    ...(when === 'ahead' ? { ahead: true } : when === 'before' ? { before: true } : {}),
  };
}

const hex = (v: number, n = 4) => `$${v.toString(16).toUpperCase().padStart(n, '0')}`;
/** the graphics modes by ECM, BMM and MCM (bits 2, 1, 0); the others are ECM with BMM or MCM, which the VIC draws black */
const MODES = ['Text', 'Multicolour text', 'Bitmap', 'Multicolour bitmap', 'Extended colour text'];
/** a line's mode: ECM, BMM and MCM as bits 2, 1 and 0 */
export const lineGfxMode = (g: Pick<VicLineGfx, 'd011' | 'd016'>): number => ((g.d011 >> 4) & 6) | ((g.d016 >> 4) & 1);

/** the first and last of 40 bytes that go on in steps of `step` from `first`, which wrap within `wrap` */
const run40 = (first: number, step: number, wrap: number): [number, number] => [first, (first & ~(wrap - 1)) | ((first + 39 * step) & (wrap - 1))];

/**
 * What the VIC showed on raster line `line`, in words, a part each: the border ("Upper border: no graphics, the border's
 * colour only", with the screen off said), or the mode ("Text", "Multicolour bitmap" …; idle state: the byte it shows),
 * the character row and the pixel row of it, the screen's 40 bytes and colour RAM's that the line is drawn from, the
 * characters (the character ROM said) or the line's 40 bytes of the bitmap; a write that changed the mode or the memory
 * later in the line, the sprites drawn on it, and a line the beam has not got to yet or of the frame before.
 */
export function lineGfxText(g: VicLineGfx, line: number): string[] {
  const parts: string[] = [];
  const rsel = (g.d011 & 8) !== 0, top = rsel ? 51 : 55, bottom = rsel ? 251 : 247, base = g.bank << 14;
  // (the character ROM at $1000-$1FFF of banks 0 and 2)
  const rom = (a: number) => !(g.bank & 1) && (a & 0x3000) === 0x1000;
  if (g.border) {
    parts.push(`${line < top ? 'Upper' : 'Lower'} border: no graphics, the border's colour only`);
    if (!(g.d011 & 0x10)) parts.push('the screen is off ($D011 bit 4 is 0)');
  } else if (!g.display) {
    const idle = base | (g.d011 & 0x40 ? 0x39ff : 0x3fff);
    parts.push(`${line < top || line >= bottom ? 'Border opened, idle state' : 'Idle state'}: no row of the screen, the byte at ${hex(idle)}${rom(idle) ? ' (the character ROM)' : ''} in black`);
  } else {
    // (the row: a bitmap's bytes are VC's, characters are those of the line buffer, which a bad line before may have
    // read: a screen kept from one row for the rows after, as the line buffer trick keeps it)
    const mode = lineGfxMode(g), v = g.d011 & 0x20 ? g.vc : g.colours;
    const row = v % 40 === 0 ? `character row ${v / 40}` : `VC ${hex(v, 3)}, not at a row's start`;
    if (line < top || line >= bottom) parts.push('Border opened');
    parts.push(mode < MODES.length ? MODES[mode] : 'Invalid mode (ECM with BMM or MCM): black', `${row}, pixel row ${g.rc}`);
    const [s0, s1] = run40(g.screen, 1, 0x400), [c0, c1] = run40(0xd800 | g.colours, 1, 0x400);
    const colourRam = `colour RAM ${hex(c0)}-${hex(c1)}`;
    if (g.d011 & 0x20) {
      // (a bitmap: the line's byte of each of its 40 cells, eight apart; the screen's bytes its colours)
      const bm = base | ((g.d018 & 8) << 10), [b0, b1] = run40(bm | (g.vc << 3) | g.rc, 8, 0x2000);
      parts.push(`bitmap ${hex(bm)}-${hex(bm + 0x1f3f)}${rom(bm | 0x1000) ? ' (its $1000-$1FFF the character ROM)' : ''}: the line's bytes ${hex(b0)}, ${hex((b0 & ~0x1fff) | ((b0 + 8) & 0x1fff))} … ${hex(b1)}`);
      parts.push(`screen ${hex(s0)}-${hex(s1)} (their colours)${g.d016 & 0x10 ? `, ${colourRam}` : ''}`);
    } else {
      const ch = base | ((g.d018 & 0x0e) << 10), end = ch + (g.d011 & 0x40 ? 0x1ff : 0x7ff);
      parts.push(`screen ${hex(s0)}-${hex(s1)}, ${colourRam}`);
      parts.push(`characters ${hex(ch)}-${hex(end)}${rom(ch) ? ` (the character ROM: ${ch & 0x800 ? 'lower' : 'upper'} case)` : ''}`);
    }
  }
  if (g.changed && !g.border) parts.push(`${g.changedReg === 0x40 ? '$DD00 (the bank)' : hex(0xd000 + g.changedReg)} written in cycle ${g.changed} changes the rest of the line`);
  const sprites = [0, 1, 2, 3, 4, 5, 6, 7].filter(n => g.sprites >> n & 1);
  if (sprites.length) parts.push(`sprite${sprites.length > 1 ? 's' : ''} ${sprites.join(', ')} drawn on it`);
  if (g.ahead) parts[parts.length - 1] += ' (the beam is not there yet: as the C64 stands now)';
  else if (g.before) parts[parts.length - 1] += ' (the frame before)';
  return parts;
}
