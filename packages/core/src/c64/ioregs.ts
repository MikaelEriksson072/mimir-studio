/* =====================================================================
 * The C64's I/O registers bit by bit: the VIC-II ($d000-$d3ff), the SID ($d400-$d7ff) and the two CIAs ($dc00-$dcff,
 * $dd00-$ddff), what an address is and what each of its bits controls, for the hover over one (the Assembler's and the
 * source's editor, a script, the listing). Also what a store writes there when the instructions before it load the
 * register with a number (lda #$1b / sta $d011).
 * ===================================================================== */
import type { Addr, ListingLine } from '../types';
import { OPC } from '../cpu/opcodes';
import { TASS_ALL_MNEMONICS } from '../verify/tass-cpu';
import { SYM } from './symbols';
import { portText } from './memconfig';

/** a field of a register: bits `hi` down to `lo` */
export interface HwBits {
  hi: number; lo: number;
  /** the name the chip's documents give it (RST8, GATE, START …); '' for bits that do nothing */
  name: string;
  desc: string;
  /** what a value of the field means, when it is more than its number (an address, a colour, a time) */
  show?: (v: number) => string;
  /** bits that do nothing: no value is shown for them */
  unused?: boolean;
}

export type IoChip = '6510' | 'VIC-II' | 'SID' | 'CIA 1' | 'CIA 2';

export interface HwRegister {
  /** the address asked for */
  addr: Addr;
  /** the register's own address ($d000-$d03f, $d400-$d41f, $dc00-$dc0f, $dd00-$dd0f; `addr` is a mirror of it when
   *  they differ) */
  reg: Addr;
  chip: IoChip;
  /** the hardware name (VIC_SCREEN_CTRL1, SID_V1_CTRL, CIA1_ICR); '' where the chip has no register */
  name: string;
  title: string;
  desc: string;
  access: 'read and write' | 'read only' | 'write only' | 'none';
  /** what the KERNAL sets it to at a reset, when it sets it */
  reset?: number;
  bits: HwBits[];
  notes: string[];
  /** what a value of the whole register means (the 6510 port's memory), when the fields alone do not say it */
  summary?: (v: number) => string;
  mirror: boolean;
}

type Def = Omit<HwRegister, 'addr' | 'reg' | 'chip' | 'name' | 'mirror'>;

const COLOURS = ['black', 'white', 'red', 'cyan', 'purple', 'green', 'blue', 'yellow', 'orange', 'brown', 'light red', 'dark grey', 'grey', 'light green', 'light blue', 'light grey'];
const hx = (v: number, d = 4) => `$${v.toString(16).padStart(d, '0')}`;
const colour = (v: number) => `${v} ${COLOURS[v & 15]}`;
const num = (v: number) => `${v}`;
const UNUSED = (hi: number, lo: number, reads = 'Unused: read as 1'): HwBits => ({ hi, lo, name: '', desc: reads, unused: true });
const ms = (t: number) => (t >= 1000 ? `${t / 1000} s` : `${t} ms`);

/* ---------- the VIC-II ---------- */

const colourReg = (name: string, desc: string): HwBits[] => [UNUSED(7, 4), { hi: 3, lo: 0, name, desc, show: colour }];
/** a register of one bit per sprite: bit n is sprite n's */
const perSprite = (what: (n: number) => string): HwBits[] => [7, 6, 5, 4, 3, 2, 1, 0].map(n => ({ hi: n, lo: n, name: `M${n}`, desc: what(n) }));
const MODES = 'The screen\'s mode is ECM, BMM ($d011 bits 6 and 5) and MCM ($d016 bit 4): 000 text, 001 multicolour text, 010 bitmap, 011 multicolour bitmap, 100 extended colour text; the others show only black';

const VIC = new Map<number, Def>();
for (let n = 0; n < 8; n++) {
  VIC.set(n * 2, {
    title: `Sprite ${n} X position`, desc: `Bits 0-7 of the X position of sprite ${n}'s left edge; bit 8 is bit ${n} of $d010.`, access: 'read and write',
    bits: [{ hi: 7, lo: 0, name: `M${n}X`, desc: `X position bits 0-7 (with bit 8: 0-511). Sprite ${n} is wholly on a 40-column screen at X 24-320 ($018-$140)`, show: num }], notes: [],
  });
  VIC.set(n * 2 + 1, {
    title: `Sprite ${n} Y position`, desc: `The raster line sprite ${n}'s top line is drawn on.`, access: 'read and write',
    bits: [{ hi: 7, lo: 0, name: `M${n}Y`, desc: `Y position (0-255). Sprite ${n} is wholly on a 25-row screen at Y 50-229 ($32-$e5)`, show: num }], notes: [],
  });
  VIC.set(0x27 + n, { title: `Sprite ${n} colour`, desc: `The colour of sprite ${n}'s set pixels (its %10 pixels when it is multicolour).`, access: 'read and write', bits: colourReg(`M${n}C`, `Sprite ${n}'s colour (0-15)`), notes: [] });
}
VIC.set(0x10, { title: 'Sprites\' X position bit 8', desc: 'Bit 8 of each sprite\'s X position, for X 256-511.', access: 'read and write', bits: perSprite(n => `Bit 8 of sprite ${n}'s X position ($d0${(n * 2).toString(16).padStart(2, '0')})`), notes: [] });
VIC.set(0x11, {
  title: 'Control register 1', desc: 'Vertical scroll, 24 or 25 rows, screen on, bitmap and extended colour mode, and bit 8 of the raster line.', access: 'read and write', reset: 0x1b,
  bits: [
    { hi: 7, lo: 7, name: 'RST8', desc: 'Read: bit 8 of the current raster line. Write: bit 8 of the raster interrupt\'s line ($d012)' },
    { hi: 6, lo: 6, name: 'ECM', desc: 'Extended colour mode: each character\'s bits 6-7 pick its background ($d021-$d024), 64 characters' },
    { hi: 5, lo: 5, name: 'BMM', desc: 'Bitmap mode: 8000 bytes of pixels (at $0000 or $2000 in the bank, $d018 bit 3) in place of characters' },
    { hi: 4, lo: 4, name: 'DEN', desc: 'Screen on. 0: only the border\'s colour is shown, and the VIC-II takes no cycles from the CPU (no badlines); read at raster line $30' },
    { hi: 3, lo: 3, name: 'RSEL', desc: '1: 25 rows. 0: 24 rows, the border over half a row at the top and the bottom (vertical scrolling; cleared on the right line it opens the upper and lower border)' },
    { hi: 2, lo: 0, name: 'YSCROLL', desc: 'Vertical fine scroll in pixels (0-7; 3 is the normal place). A badline comes where a line\'s three low bits are this', show: num },
  ],
  notes: [MODES],
});
VIC.set(0x12, {
  title: 'Raster line', desc: 'Read: bits 0-7 of the line the VIC-II draws now (bit 8 is $d011 bit 7; PAL lines 0-311, NTSC 0-262). Write: bits 0-7 of the line of the raster interrupt.', access: 'read and write',
  bits: [{ hi: 7, lo: 0, name: 'RASTER', desc: 'Read: the current raster line, bits 0-7. Write: the raster interrupt\'s line, bits 0-7 ($d01a bit 0 turns it on)', show: v => `${v} (${hx(v, 2)})` }], notes: [],
});
VIC.set(0x13, { title: 'Light pen X', desc: 'Where the light pen was triggered (or the joystick port\'s fire line went low), in steps of 2 pixels.', access: 'read only', bits: [{ hi: 7, lo: 0, name: 'LPX', desc: 'X position / 2 (bits 1-8 of the X position)', show: v => `${v * 2}` }], notes: [] });
VIC.set(0x14, { title: 'Light pen Y', desc: 'The raster line the light pen was triggered on.', access: 'read only', bits: [{ hi: 7, lo: 0, name: 'LPY', desc: 'Raster line, bits 0-7', show: num }], notes: [] });
VIC.set(0x15, { title: 'Sprites on', desc: 'Which sprites are shown.', access: 'read and write', bits: perSprite(n => `1: sprite ${n} is shown`), notes: [] });
VIC.set(0x16, {
  title: 'Control register 2', desc: 'Horizontal scroll, 38 or 40 columns and multicolour mode.', access: 'read and write', reset: 0xc8,
  bits: [
    UNUSED(7, 6),
    { hi: 5, lo: 5, name: 'RES', desc: 'Does nothing on the C64\'s VIC-II (6567, 6569, 8562, 8565)' },
    { hi: 4, lo: 4, name: 'MCM', desc: 'Multicolour mode: pixels two wide and four colours, in text for the characters whose colour RAM has bit 3 set, in bitmap mode for all' },
    { hi: 3, lo: 3, name: 'CSEL', desc: '1: 40 columns. 0: 38 columns, the border over a column on each side (horizontal scrolling; cleared on the right cycle it opens the side border)' },
    { hi: 2, lo: 0, name: 'XSCROLL', desc: 'Horizontal fine scroll in pixels (0-7; 0 is the normal place)', show: num },
  ],
  notes: [MODES],
});
VIC.set(0x17, { title: 'Sprites twice as tall', desc: 'Which sprites are drawn twice as tall (42 lines).', access: 'read and write', bits: perSprite(n => `1: sprite ${n} is twice as tall`), notes: [] });
VIC.set(0x18, {
  title: 'Memory setup', desc: 'Where the screen and the character set (or the bitmap) are in the VIC-II\'s bank of 16K, which $dd00 bits 0-1 pick.', access: 'read and write', reset: 0x15,
  bits: [
    { hi: 7, lo: 4, name: 'VM13-VM10', desc: 'The screen (1000 bytes, and the sprite pointers at its +$3f8) at this × $0400 in the bank', show: v => `screen at +${hx(v * 0x400)}` },
    { hi: 3, lo: 1, name: 'CB13-CB11', desc: 'The character set at this × $0800 in the bank (banks 0 and 2 see the character ROM at +$1000-$1fff). In bitmap mode bit 3 alone: the bitmap at +$0000 or +$2000', show: v => `characters at +${hx(v * 0x800)}, a bitmap at +${hx((v & 4) * 0x800)}` },
    UNUSED(0, 0),
  ],
  notes: ['The KERNAL writes $15 (the screen at $0400, upper case and graphics) or $17 (lower and upper case)'],
});
VIC.set(0x19, {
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
VIC.set(0x1a, {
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
VIC.set(0x1b, { title: 'Sprites behind the graphics', desc: 'Which sprites are drawn behind the screen\'s foreground pixels.', access: 'read and write', bits: perSprite(n => `1: sprite ${n} is behind the foreground pixels (still in front of the background colour). 0: in front`), notes: [] });
VIC.set(0x1c, { title: 'Multicolour sprites', desc: 'Which sprites are multicolour: 12 pixels two wide, %01 $d025, %10 the sprite\'s own colour, %11 $d026.', access: 'read and write', bits: perSprite(n => `1: sprite ${n} is multicolour`), notes: [] });
VIC.set(0x1d, { title: 'Sprites twice as wide', desc: 'Which sprites are drawn twice as wide (48 pixels).', access: 'read and write', bits: perSprite(n => `1: sprite ${n} is twice as wide`), notes: [] });
VIC.set(0x1e, { title: 'Sprite-sprite collisions', desc: 'Which sprites have touched another sprite since this was last read; reading clears it.', access: 'read only', bits: perSprite(n => `1: sprite ${n} touched another sprite`), notes: [] });
VIC.set(0x1f, { title: 'Sprite-graphics collisions', desc: 'Which sprites have touched the screen\'s foreground pixels since this was last read; reading clears it.', access: 'read only', bits: perSprite(n => `1: sprite ${n} touched the graphics`), notes: [] });
VIC.set(0x20, { title: 'Border colour', desc: 'The colour of the border around the screen.', access: 'read and write', reset: 0x0e, bits: colourReg('EC', 'The border\'s colour (0-15)'), notes: [] });
VIC.set(0x21, { title: 'Background colour 0', desc: 'The screen\'s background: the %00 pixels of text and of a multicolour bitmap, extended colour characters with bits 6-7 %00. A hires bitmap takes its colours from the screen instead.', access: 'read and write', reset: 0x06, bits: colourReg('B0C', 'Background colour (0-15)'), notes: [] });
VIC.set(0x22, { title: 'Background colour 1', desc: 'The %01 pixels of multicolour characters; the background of extended colour characters with bits 6-7 %01.', access: 'read and write', bits: colourReg('B1C', 'Background colour 1 (0-15)'), notes: [] });
VIC.set(0x23, { title: 'Background colour 2', desc: 'The %10 pixels of multicolour characters; the background of extended colour characters with bits 6-7 %10.', access: 'read and write', bits: colourReg('B2C', 'Background colour 2 (0-15)'), notes: [] });
VIC.set(0x24, { title: 'Background colour 3', desc: 'The background of extended colour characters with bits 6-7 %11.', access: 'read and write', bits: colourReg('B3C', 'Background colour 3 (0-15)'), notes: [] });
VIC.set(0x25, { title: 'Sprite multicolour 0', desc: 'The %01 pixels of every multicolour sprite.', access: 'read and write', bits: colourReg('MM0', 'Sprite multicolour 0 (0-15)'), notes: [] });
VIC.set(0x26, { title: 'Sprite multicolour 1', desc: 'The %11 pixels of every multicolour sprite.', access: 'read and write', bits: colourReg('MM1', 'Sprite multicolour 1 (0-15)'), notes: [] });

/* ---------- the SID ---------- */

/** the attack's time for each value, and decay's and release's (the SID's data sheet) */
const ATTACK = [2, 8, 16, 24, 38, 56, 68, 80, 100, 250, 500, 800, 1000, 3000, 5000, 8000];
const DECAY = [6, 24, 48, 72, 114, 168, 204, 240, 300, 750, 1500, 2400, 3000, 9000, 15000, 24000];
const SID_WRITE = 'Reading gives the last byte written to the SID, which fades away.';

const SID = new Map<number, Def>();
for (let v = 0; v < 3; v++) {
  const n = v + 1, o = v * 7;
  /** the voice that ring modulates and syncs this one */
  const by = [3, 1, 2][v];
  SID.set(o, {
    title: `Voice ${n} frequency, low byte`, desc: `Bits 0-7 of voice ${n}'s 16-bit frequency value ($d4${(o + 1).toString(16).padStart(2, '0')} has bits 8-15). The tone is the value × 0.0587 Hz on PAL (× 0.0610 on NTSC).`, access: 'write only',
    bits: [{ hi: 7, lo: 0, name: 'FREQ LO', desc: 'Frequency bits 0-7' }], notes: [SID_WRITE],
  });
  SID.set(o + 1, {
    title: `Voice ${n} frequency, high byte`, desc: `Bits 8-15 of voice ${n}'s frequency value. The tone is the value × 0.0587 Hz on PAL (× 0.0610 on NTSC): 440 Hz (A4) is about $1d45 on PAL.`, access: 'write only',
    bits: [{ hi: 7, lo: 0, name: 'FREQ HI', desc: 'Frequency bits 8-15' }], notes: [SID_WRITE],
  });
  SID.set(o + 2, {
    title: `Voice ${n} pulse width, low byte`, desc: `Bits 0-7 of voice ${n}'s 12-bit pulse width, for the pulse waveform: the share of each period the pulse is high, value / 40.95 % ($800 is a square wave).`, access: 'write only',
    bits: [{ hi: 7, lo: 0, name: 'PW LO', desc: 'Pulse width bits 0-7' }], notes: [SID_WRITE],
  });
  SID.set(o + 3, {
    title: `Voice ${n} pulse width, high bits`, desc: `Bits 8-11 of voice ${n}'s 12-bit pulse width (value / 40.95 % of each period high; $800 is a square wave).`, access: 'write only',
    bits: [UNUSED(7, 4, 'Unused'), { hi: 3, lo: 0, name: 'PW HI', desc: 'Pulse width bits 8-11', show: num }], notes: [SID_WRITE],
  });
  SID.set(o + 4, {
    title: `Voice ${n} control`, desc: `Voice ${n}'s waveform, its gate (the note on or off), and ring modulation and sync with voice ${by}.`, access: 'write only',
    bits: [
      { hi: 7, lo: 7, name: 'NOISE', desc: 'Noise waveform' },
      { hi: 6, lo: 6, name: 'PULSE', desc: `Pulse waveform (its width in $d4${(o + 2).toString(16).padStart(2, '0')}/$d4${(o + 3).toString(16).padStart(2, '0')})` },
      { hi: 5, lo: 5, name: 'SAW', desc: 'Sawtooth waveform' },
      { hi: 4, lo: 4, name: 'TRI', desc: 'Triangle waveform' },
      { hi: 3, lo: 3, name: 'TEST', desc: 'Test: 1 holds the oscillator at 0 and silences it (it also resets a locked noise generator)' },
      { hi: 2, lo: 2, name: 'RING', desc: `Ring modulation: the triangle waveform is mixed with voice ${by}'s oscillator (the triangle bit set too)` },
      { hi: 1, lo: 1, name: 'SYNC', desc: `Hard sync: the oscillator starts over each time voice ${by}'s does` },
      { hi: 0, lo: 0, name: 'GATE', desc: '1: the note starts, attack then decay to the sustain level. 0: the release starts' },
    ],
    notes: ['Two waveforms or more at once give their bits ANDed together (quieter, and not the same on the 6581 and the 8580); noise with another waveform can lock the noise generator until TEST is set', SID_WRITE],
  });
  SID.set(o + 5, {
    title: `Voice ${n} attack and decay`, desc: `How fast voice ${n}'s volume rises when the gate is set (attack) and falls to the sustain level after it (decay).`, access: 'write only',
    bits: [
      { hi: 7, lo: 4, name: 'ATTACK', desc: 'Attack time, 2 ms (0) to 8 s (15)', show: x => `${x}: ${ms(ATTACK[x])}` },
      { hi: 3, lo: 0, name: 'DECAY', desc: 'Decay time, 6 ms (0) to 24 s (15)', show: x => `${x}: ${ms(DECAY[x])}` },
    ],
    notes: [SID_WRITE],
  });
  SID.set(o + 6, {
    title: `Voice ${n} sustain and release`, desc: `The level voice ${n} stays at while the gate is set (sustain), and how fast it falls to 0 when the gate is cleared (release).`, access: 'write only',
    bits: [
      { hi: 7, lo: 4, name: 'SUSTAIN', desc: 'Sustain level, 0 to 15 (the attack\'s peak)', show: num },
      { hi: 3, lo: 0, name: 'RELEASE', desc: 'Release time, 6 ms (0) to 24 s (15)', show: x => `${x}: ${ms(DECAY[x])}` },
    ],
    notes: [SID_WRITE],
  });
}
const CUTOFF = 'The cutoff is 11 bits: $d416 × 8 + ($d415 and 7), from about 30 Hz to 12 kHz; the 6581\'s curve is not the 8580\'s, and differs from one 6581 to the next';
SID.set(0x15, { title: 'Filter cutoff, low bits', desc: 'Bits 0-2 of the filter\'s 11-bit cutoff frequency.', access: 'write only', bits: [UNUSED(7, 3, 'Unused'), { hi: 2, lo: 0, name: 'FC LO', desc: 'Cutoff bits 0-2', show: num }], notes: [CUTOFF, SID_WRITE] });
SID.set(0x16, { title: 'Filter cutoff, high byte', desc: 'Bits 3-10 of the filter\'s 11-bit cutoff frequency.', access: 'write only', bits: [{ hi: 7, lo: 0, name: 'FC HI', desc: 'Cutoff bits 3-10' }], notes: [CUTOFF, SID_WRITE] });
SID.set(0x17, {
  title: 'Filter resonance and routing', desc: 'How strongly the filter rings at its cutoff, and which voices go through the filter.', access: 'write only',
  bits: [
    { hi: 7, lo: 4, name: 'RES', desc: 'Resonance, 0 (none) to 15', show: num },
    { hi: 3, lo: 3, name: 'FILTEX', desc: '1: the external input (the cartridge port\'s EXT IN) goes through the filter' },
    { hi: 2, lo: 2, name: 'FILT3', desc: '1: voice 3 goes through the filter' },
    { hi: 1, lo: 1, name: 'FILT2', desc: '1: voice 2 goes through the filter' },
    { hi: 0, lo: 0, name: 'FILT1', desc: '1: voice 1 goes through the filter' },
  ],
  notes: [SID_WRITE],
});
SID.set(0x18, {
  title: 'Filter mode and volume', desc: 'Which of the filter\'s outputs are heard, voice 3 off, and the master volume.', access: 'write only', reset: 0x00,
  bits: [
    { hi: 7, lo: 7, name: '3OFF', desc: '1: voice 3 is not heard when it is not filtered (it still drives ring modulation, sync, $d41b and $d41c)' },
    { hi: 6, lo: 6, name: 'HP', desc: 'High-pass: the filtered voices above the cutoff' },
    { hi: 5, lo: 5, name: 'BP', desc: 'Band-pass: the filtered voices around the cutoff' },
    { hi: 4, lo: 4, name: 'LP', desc: 'Low-pass: the filtered voices below the cutoff' },
    { hi: 3, lo: 0, name: 'VOL', desc: 'Master volume, 0 (silent) to 15', show: num },
  ],
  notes: ['Writing the volume fast plays 4-bit samples (a digi): loud on the 6581, faint on the 8580 without its tricks', SID_WRITE],
});
SID.set(0x19, { title: 'Paddle X', desc: 'The X paddle\'s position, of the control port CIA 1 port A bits 6-7 pick (%01 port 1, %10 port 2); read every 512 cycles.', access: 'read only', bits: [{ hi: 7, lo: 0, name: 'POTX', desc: 'Paddle position, 0-255', show: num }], notes: [] });
SID.set(0x1a, { title: 'Paddle Y', desc: 'The Y paddle\'s position, of the control port CIA 1 port A bits 6-7 pick (%01 port 1, %10 port 2).', access: 'read only', bits: [{ hi: 7, lo: 0, name: 'POTY', desc: 'Paddle position, 0-255', show: num }], notes: [] });
SID.set(0x1b, { title: 'Voice 3 oscillator', desc: 'The top 8 bits of voice 3\'s waveform as it is now: with noise, random numbers (often with $d418 bit 7 set, so it is not heard).', access: 'read only', bits: [{ hi: 7, lo: 0, name: 'OSC3', desc: 'Voice 3\'s waveform output, bits 4-11', show: num }], notes: [] });
SID.set(0x1c, { title: 'Voice 3 envelope', desc: 'Voice 3\'s envelope (its volume from attack, decay, sustain and release) as it is now.', access: 'read only', bits: [{ hi: 7, lo: 0, name: 'ENV3', desc: 'Envelope level, 0-255', show: num }], notes: [] });

/* ---------- the CIAs ---------- */

/** CIA 1 ($dc00, its interrupts IRQs) or CIA 2 ($dd00, NMIs) */
function ciaRegs(n: 1 | 2): Map<number, Def> {
  const R = new Map<number, Def>(), base = n === 1 ? 0xdc00 : 0xdd00, at = (o: number) => hx(base + o);
  const line = n === 1 ? 'IRQ' : 'NMI';
  if (n === 1) {
    const joy = ['up', 'down', 'left', 'right', 'fire'];
    R.set(0, {
      title: 'Port A', desc: 'Write: the keyboard matrix\'s columns to scan (0 picks a column). Read: joystick 2 (0 is pressed). Bits 6-7 also pick the control port the SID reads the paddles of.', access: 'read and write',
      bits: [7, 6, 5, 4, 3, 2, 1, 0].map(b => ({ hi: b, lo: b, name: `PA${b}`, desc: `Keyboard column ${b} (0: scanned)${b < 5 ? `; read: joystick 2 ${joy[b]} (0: pressed)` : b >= 6 ? `; the paddles of port ${b === 6 ? 1 : 2} when only this of bits 6-7 is 1` : ''}` })),
      notes: ['A key pressed in a scanned column reads as 0 in port B\'s bit of its row; joystick 2 pressed looks like keys pressed'],
    });
    R.set(1, {
      title: 'Port B', desc: 'Read: the keyboard matrix\'s rows (0: a key pressed in a scanned column) and joystick 1 (0 is pressed); bits 6-7 also the timers\' outputs.', access: 'read and write',
      bits: [7, 6, 5, 4, 3, 2, 1, 0].map(b => ({ hi: b, lo: b, name: `PB${b}`, desc: `Keyboard row ${b} (0: a key pressed)${b < 5 ? `; joystick 1 ${joy[b]} (0: pressed)${b === 4 ? ', also the VIC-II\'s light pen' : ''}` : b === 6 ? '; timer A\'s output when $dc0e bit 1 is set' : b === 7 ? '; timer B\'s output when $dc0f bit 1 is set' : ''}` })),
      notes: ['Joystick 1 moved looks like keys pressed: many games read port 2'],
    });
  } else {
    R.set(0, {
      title: 'Port A', desc: 'The VIC-II\'s bank of 16K (bits 0-1), the serial bus to the disk drive (bits 3-7) and RS-232\'s TXD on the user port (bit 2).', access: 'read and write', reset: 0x07,
      bits: [
        { hi: 7, lo: 7, name: 'DATA IN', desc: 'Read: the serial bus\'s DATA line (0: held low)' },
        { hi: 6, lo: 6, name: 'CLK IN', desc: 'Read: the serial bus\'s CLOCK line (0: held low)' },
        { hi: 5, lo: 5, name: 'DATA OUT', desc: '1: pulls the serial bus\'s DATA line low' },
        { hi: 4, lo: 4, name: 'CLK OUT', desc: '1: pulls the serial bus\'s CLOCK line low' },
        { hi: 3, lo: 3, name: 'ATN OUT', desc: '1: pulls the serial bus\'s ATN line low (the devices listen for a command)' },
        { hi: 2, lo: 2, name: 'PA2', desc: 'User port PA2 (RS-232 TXD)' },
        { hi: 1, lo: 0, name: 'VA15-VA14', desc: 'The VIC-II\'s bank, inverted: %11 $0000-$3fff, %10 $4000-$7fff, %01 $8000-$bfff, %00 $c000-$ffff', show: v => `bank ${3 - v} at ${hx((3 - v) * 0x4000)}` },
      ],
      notes: ['Only the bits $dd02 makes outputs are written (the KERNAL: $3f); change the bank with lda $dd00 / and #$fc / ora #bank / sta $dd00 to leave the serial bus as it is'],
    });
    R.set(1, {
      title: 'Port B', desc: 'The user port\'s PB0-PB7 (RS-232\'s lines when it is used); bits 6-7 also the timers\' outputs.', access: 'read and write',
      bits: [7, 6, 5, 4, 3, 2, 1, 0].map(b => ({ hi: b, lo: b, name: `PB${b}`, desc: `User port PB${b}${['; RS-232 RXD', '; RS-232 RTS', '; RS-232 DTR', '; RS-232 RI', '; RS-232 DCD', '', '; RS-232 CTS, timer A\'s output when $dd0e bit 1 is set', '; RS-232 DSR, timer B\'s output when $dd0f bit 1 is set'][b]}` })),
      notes: [],
    });
  }
  const ddr = (p: 'A' | 'B'): Def => ({
    title: `Port ${p} direction`, desc: `Which of port ${p}'s bits (${at(p === 'A' ? 0 : 1)}) are outputs.`, access: 'read and write',
    ...(n === 1 ? { reset: p === 'A' ? 0xff : 0x00 } : p === 'A' ? { reset: 0x3f } : { reset: 0x00 }),
    bits: [7, 6, 5, 4, 3, 2, 1, 0].map(b => ({ hi: b, lo: b, name: `D${p}${b}`, desc: `1: P${p}${b} is an output. 0: an input` })), notes: [],
  });
  R.set(2, ddr('A'));
  R.set(3, ddr('B'));
  const timer = (t: 'A' | 'B', hi: boolean): Def => ({
    title: `Timer ${t}, ${hi ? 'high' : 'low'} byte`,
    desc: `Read: timer ${t}'s count now, bits ${hi ? '8-15' : '0-7'}. Write: bits ${hi ? '8-15' : '0-7'} of the value it starts from and is loaded with again at each underflow (its latch)${hi ? '; written while the timer is stopped, also the count' : ''}.`,
    access: 'read and write',
    bits: [{ hi: 7, lo: 0, name: `T${t} ${hi ? 'HI' : 'LO'}`, desc: `Count (read) or latch (write), bits ${hi ? '8-15' : '0-7'}` }],
    notes: [`Timer ${t} counts down from the latch; at 0 it sets ${at(13)} bit ${t === 'A' ? 0 : 1} (an ${line} when that is on) and starts over, or stops in one-shot mode. ${t === 'A' ? 'It counts the CPU\'s cycles or the CNT pin' : 'It counts the CPU\'s cycles, the CNT pin or timer A\'s underflows'} (${at(t === 'A' ? 14 : 15)})${n === 1 && t === 'A' ? '. The KERNAL runs it from $4025 (PAL) or $4295 (NTSC) for the 60 Hz IRQ' : ''}`],
  });
  R.set(4, timer('A', false)); R.set(5, timer('A', true)); R.set(6, timer('B', false)); R.set(7, timer('B', true));
  const TOD = `Reading the hours (${at(11)}) holds all four still until the tenths (${at(8)}) are read; writing the hours stops the clock until the tenths are written. With ${at(15)} bit 7 set, writing sets the alarm instead`;
  const bcd = (v: number) => `${(v >> 4) * 10 + (v & 15)}`;
  R.set(8, { title: 'Time of day, tenths', desc: 'The time-of-day clock\'s tenths of a second, in BCD.', access: 'read and write', bits: [UNUSED(7, 4, 'Unused: read as 0'), { hi: 3, lo: 0, name: '10THS', desc: 'Tenths of a second, 0-9', show: num }], notes: [TOD] });
  R.set(9, { title: 'Time of day, seconds', desc: 'The time-of-day clock\'s seconds, in BCD.', access: 'read and write', bits: [UNUSED(7, 7, 'Unused: read as 0'), { hi: 6, lo: 4, name: 'SH', desc: 'Tens of seconds, 0-5', show: num }, { hi: 3, lo: 0, name: 'SL', desc: 'Seconds, 0-9', show: num }], notes: [TOD] });
  R.set(10, { title: 'Time of day, minutes', desc: 'The time-of-day clock\'s minutes, in BCD.', access: 'read and write', bits: [UNUSED(7, 7, 'Unused: read as 0'), { hi: 6, lo: 4, name: 'MH', desc: 'Tens of minutes, 0-5', show: num }, { hi: 3, lo: 0, name: 'ML', desc: 'Minutes, 0-9', show: num }], notes: [TOD] });
  R.set(11, { title: 'Time of day, hours', desc: 'The time-of-day clock\'s hours (1-12), in BCD, and AM or PM.', access: 'read and write', bits: [{ hi: 7, lo: 7, name: 'PM', desc: '1: PM. 0: AM' }, UNUSED(6, 5, 'Unused: read as 0'), { hi: 4, lo: 0, name: 'HR', desc: 'Hours, 1-12 in BCD (bit 4 the tens)', show: v => bcd(v) }], notes: [TOD] });
  R.set(12, {
    title: 'Serial data', desc: `The serial port's shift register: 8 bits in or out on the user port's SP${n} pin, clocked by CNT${n} (out: at half timer A's underflow rate).`, access: 'read and write',
    bits: [{ hi: 7, lo: 0, name: 'SDR', desc: `The byte shifted out (written) or in (read); ${at(13)} bit 3 says when 8 bits are done` }], notes: [],
  });
  R.set(13, {
    title: 'Interrupt control', desc: `Read: what has happened (reading clears it, which acknowledges the ${line}). Write: which events give an ${line}: bit 7 1 turns on the events whose bits are 1, bit 7 0 turns them off.`, access: 'read and write',
    reset: n === 1 ? 0x81 : 0x7f,
    bits: [
      { hi: 7, lo: 7, name: 'IR / S/C', desc: `Read: 1 when one of the events below that is on has happened (the ${line} line is held low). Write: 1 turns the events written as 1 on, 0 turns them off`, show: v => (v ? '1: on' : '0: off') },
      UNUSED(6, 5, 'Unused: read as 0'),
      { hi: 4, lo: 4, name: 'FLG', desc: n === 1 ? 'The FLAG pin went low: the datasette\'s read line, the serial bus\'s SRQ' : 'The FLAG pin went low: the user port\'s FLAG2 (RS-232 receive)' },
      { hi: 3, lo: 3, name: 'SP', desc: 'The serial port has shifted 8 bits in or out' },
      { hi: 2, lo: 2, name: 'ALRM', desc: 'The time-of-day clock reached the alarm' },
      { hi: 1, lo: 1, name: 'TB', desc: 'Timer B underflowed' },
      { hi: 0, lo: 0, name: 'TA', desc: 'Timer A underflowed' },
    ],
    notes: [n === 1 ? 'lda #$7f / sta $dc0d turns all of CIA 1\'s IRQs off (and lda $dc0d acknowledges one waiting), as a raster IRQ setup does; the KERNAL writes $81: timer A\'s IRQ for the keyboard and the clock'
      : 'CIA 2\'s interrupts are NMIs, as the RESTORE key\'s; lda #$7f / sta $dd0d turns them off, but an NMI that is not acknowledged (lda $dd0d) blocks RESTORE'],
  });
  const control = (t: 'A' | 'B'): Def => ({
    title: `Timer ${t} control`, desc: `Starts and stops timer ${t} and says what it counts${t === 'A' ? ', the serial port\'s direction and the time-of-day clock\'s mains frequency' : ' and whether writing the time of day sets the alarm'}.`, access: 'read and write',
    bits: [
      t === 'A' ? { hi: 7, lo: 7, name: 'TODIN', desc: 'The time-of-day clock\'s input: 1 50 Hz, 0 60 Hz (the KERNAL leaves it as it found it)' } : { hi: 7, lo: 7, name: 'ALARM', desc: `1: writing ${at(8)}-${at(11)} sets the alarm. 0: the clock` },
      ...(t === 'A'
        ? [{ hi: 6, lo: 6, name: 'SPMODE', desc: `The serial port (${at(12)}): 1 out, 0 in` }, { hi: 5, lo: 5, name: 'INMODE', desc: 'Timer A counts: 1 the CNT pin\'s pulses, 0 the CPU\'s cycles' }]
        : [{ hi: 6, lo: 5, name: 'INMODE', desc: 'Timer B counts: %00 the CPU\'s cycles, %01 the CNT pin\'s pulses, %10 timer A\'s underflows, %11 timer A\'s underflows while CNT is high', show: (v: number) => ['cycles', 'CNT', 'timer A', 'timer A with CNT'][v] }]),
      { hi: 4, lo: 4, name: 'LOAD', desc: `1: loads the latch into the count now (it reads back as 0)` },
      { hi: 3, lo: 3, name: 'RUNMODE', desc: '1: one-shot, the timer stops at its underflow. 0: continuous' },
      { hi: 2, lo: 2, name: 'OUTMODE', desc: `PB${t === 'A' ? 6 : 7}: 1 toggles at each underflow, 0 a pulse of one cycle` },
      { hi: 1, lo: 1, name: 'PBON', desc: `1: timer ${t}'s underflows go out on port B bit ${t === 'A' ? 6 : 7}` },
      { hi: 0, lo: 0, name: 'START', desc: `1: timer ${t} runs. 0: it stops (one-shot mode clears it at the underflow)` },
    ],
    notes: [],
  });
  R.set(14, control('A'));
  R.set(15, control('B'));
  return R;
}
const CIA1 = ciaRegs(1), CIA2 = ciaRegs(2);

/* ---------- the 6510's port ---------- */

const CPU = new Map<number, Def>();
CPU.set(0, {
  title: 'Port direction', desc: 'Which of the 6510\'s port bits ($01) are outputs.', access: 'read and write', reset: 0x2f,
  bits: [
    UNUSED(7, 6, 'No pins: the 6510\'s port has six bits'),
    { hi: 5, lo: 5, name: 'D5', desc: '1: bit 5 (the datasette\'s motor) is an output' },
    { hi: 4, lo: 4, name: 'D4', desc: '1: bit 4 (a datasette key pressed) is an output; the KERNAL leaves it an input' },
    { hi: 3, lo: 3, name: 'D3', desc: '1: bit 3 (the datasette\'s write line) is an output' },
    { hi: 2, lo: 2, name: 'D2', desc: '1: bit 2 (CHAREN) is an output' },
    { hi: 1, lo: 1, name: 'D1', desc: '1: bit 1 (HIRAM) is an output' },
    { hi: 0, lo: 0, name: 'D0', desc: '1: bit 0 (LORAM) is an output' },
  ],
  notes: ['A bit that is an input reads as 1 at $01 (pulled up): with $00 = 0 all of $01 reads as 1s, BASIC, I/O and KERNAL'],
});
CPU.set(1, {
  title: 'Port', desc: 'What the CPU sees at $a000-$bfff, $d000-$dfff and $e000-$ffff (bits 0-2), and the datasette (bits 3-5).', access: 'read and write',
  bits: [
    UNUSED(7, 6, 'No pins: the 6510\'s port has six bits'),
    { hi: 5, lo: 5, name: 'MOTOR', desc: 'The datasette\'s motor: 0 on, 1 off' },
    { hi: 4, lo: 4, name: 'SENSE', desc: 'Read: 0 when a key of the datasette is pressed (PLAY, RECORD …), 1 when none is' },
    { hi: 3, lo: 3, name: 'WRITE', desc: 'The datasette\'s write line (a tape is recorded with its pulses)' },
    { hi: 2, lo: 2, name: 'CHAREN', desc: '1: the I/O area at $d000-$dfff. 0: the character ROM there (both 0 bits below: RAM)' },
    { hi: 1, lo: 1, name: 'HIRAM', desc: '1: the KERNAL ROM at $e000-$ffff (and BASIC with LORAM). 0: RAM there' },
    { hi: 0, lo: 0, name: 'LORAM', desc: '1: the BASIC ROM at $a000-$bfff when HIRAM is 1 too. 0: RAM there' },
  ],
  notes: [
    'Bits 0-2 ($a000 · $d000 · $e000): %111 BASIC · I/O · KERNAL ($37), %110 RAM · I/O · KERNAL ($36), %101 RAM · I/O · RAM ($35), %100 all RAM ($34), %011 BASIC · CHAR ROM · KERNAL, %010 RAM · CHAR ROM · KERNAL, %001 RAM · CHAR ROM · RAM, %000 all RAM. A cartridge changes these',
    'Writes always go to the RAM under a ROM; the VIC-II never sees what these bits pick (it sees RAM, and the character ROM at $1000-$1fff of banks 0 and 2)',
    'The KERNAL writes $e7 after $00 = $2f; it reads back as $37 when no datasette key is pressed',
  ],
  summary: v => `$a000 · $d000 · $e000: ${portText(v)}`,
});

/* ---------- an address ---------- */

const CHIPS: { chip: IoChip; start: Addr; end: Addr; period: number; regs: Map<number, Def>; sees: string; none: string }[] = [
  { chip: '6510', start: 0x0000, end: 0x0001, period: 2, regs: CPU, sees: '', none: '' },
  { chip: 'VIC-II', start: 0xd000, end: 0xd3ff, period: 0x40, regs: VIC, sees: 'the VIC-II sees only the address\'s six low bits', none: 'The VIC-II has no register here: reading gives $ff, writing does nothing (the C128\'s VIC-II uses $d02f and $d030).' },
  { chip: 'SID', start: 0xd400, end: 0xd7ff, period: 0x20, regs: SID, sees: 'the SID sees only the address\'s five low bits (where no second SID is fitted, as some are at $d420 or $d500)', none: 'The SID has no register here: reading gives the last byte written to the SID (fading), writing does nothing.' },
  { chip: 'CIA 1', start: 0xdc00, end: 0xdcff, period: 0x10, regs: CIA1, sees: 'the CIA sees only the address\'s four low bits', none: '' },
  { chip: 'CIA 2', start: 0xdd00, end: 0xddff, period: 0x10, regs: CIA2, sees: 'the CIA sees only the address\'s four low bits', none: '' },
];

/** The I/O register at `addr`: the 6510's port ($00 its direction, $01 its bits), the VIC-II's ($d000-$d3ff), the SID's ($d400-$d7ff), CIA 1's ($dc00-$dcff) or CIA 2's
 *  ($dd00-$ddff), the addresses past a chip's registers mirrors of them; or null for another address. */
export function ioRegister(addr: Addr): HwRegister | null {
  const c = CHIPS.find(x => addr >= x.start && addr <= x.end);
  if (!c) return null;
  const o = (addr - c.start) % c.period, reg = c.start + o, mirror = reg !== addr;
  const r = c.regs.get(o);
  if (!r) return { addr, reg, chip: c.chip, name: '', title: 'No register', desc: c.none, access: 'none', bits: [], notes: [], mirror };
  return { ...r, addr, reg, chip: c.chip, name: SYM.exact.get(reg)?.name ?? '', mirror };
}

/** the bits of a field as the table writes them: `7`, `3-0` */
export const bitsText = (b: Pick<HwBits, 'hi' | 'lo'>): string => (b.hi === b.lo ? `${b.hi}` : `${b.hi}-${b.lo}`);

/** a field's value in `v` (the whole register's byte), and what it means: a bit 0 or 1, eight bits as a number and in
 *  hex, others as a number and in binary, unless the field says (show) */
export function fieldValue(b: HwBits, v: number): { value: number; text: string } {
  const w = b.hi - b.lo + 1, value = (v >> b.lo) & ((1 << w) - 1);
  if (b.unused) return { value, text: '–' };
  return { value, text: b.show ? b.show(value) : w === 1 ? `${value}` : w === 8 ? `${value} (${hx(value, 2)})` : `${value} (%${value.toString(2).padStart(w, '0')})` };
}

/** the register's first lines: its address and name, what it is, and a mirror's register */
export function ioRegisterHead(r: HwRegister): { head: string; lines: string[] } {
  const head = `${hx(r.addr)}${r.name ? ` ${r.name}` : ''} · ${r.chip} ${r.title.charAt(0).toLowerCase()}${r.title.slice(1)}`;
  const sees = CHIPS.find(c => c.chip === r.chip)!.sees;
  const lines = [
    ...(r.mirror ? [`A mirror of ${hx(r.reg)}: ${sees}.`] : []),
    r.desc,
    ...(r.access === 'none' ? [] : [`${r.access === 'read only' ? 'Read only' : r.access === 'write only' ? 'Write only' : 'Read and written'}${r.reset != null ? `; the KERNAL sets ${hx(r.reset, 2)}` : ''}.`]),
  ];
  return { head, lines };
}

/** The hover's text in Markdown, in sections: the register (and with `value`, what the instruction stores there), a
 *  table of its bits and what each controls (with `value` the value of each), and its notes. */
export function ioRegisterMarkdown(r: HwRegister, value?: number | null): string[] {
  const { head, lines } = ioRegisterHead(r);
  const esc = (s: string) => s.replace(/[|*_]/g, c => `\\${c}`);
  const top = [`**${esc(head)}**`, lines.map(esc).join('  \n'), ...(value != null ? [`Written here: **${hx(value, 2)}** = %${value.toString(2).padStart(8, '0')} (${value})${r.summary ? `, ${esc(r.summary(value))}` : ''}`] : [])];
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
export interface PriorIns { mn: string; mode: 'none' | 'imm' | 'mem'; imm?: number | null; target?: boolean; /** the operand as written (`#<irq`) */ text?: string }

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
  return storedLoad(store, before, storeTarget)?.imm ?? null;
}

/** the instruction that loads the register a store writes with a number (storedValue), with its operand as written */
export function storedLoad(store: string, before: readonly PriorIns[], storeTarget = false): PriorIns | null {
  const m = /^st([axy])$/i.exec(store);
  return m && !storeTarget ? loadOf(m[1].toLowerCase() as 'a' | 'x' | 'y', before) : null;
}

/** the `ld?` with a number that gives register `reg` its value before an instruction (nothing between changing it) */
function loadOf(reg: 'a' | 'x' | 'y', before: readonly PriorIns[]): PriorIns | null {
  for (const p of before.slice(0, 8)) {
    const mn = p.mn.toLowerCase();
    const w = SHIFTS.has(mn) && p.mode === 'none' ? 'a' : WRITES[mn];
    if (w?.includes(reg)) return mn === `ld${reg}` && p.mode === 'imm' && p.imm != null ? p : null;
    if (w == null && !KEEPS.has(mn)) return null;
    if (p.target) return null;
  }
  return null;
}

/** instructions that leave the carry as it is */
const KEEPS_C = new Set(['lda', 'ldx', 'ldy', 'sta', 'stx', 'sty', 'sax', 'tax', 'tay', 'txa', 'tya', 'tsx', 'txs', 'inx', 'iny', 'dex', 'dey', 'inc', 'dec', 'and', 'ora', 'eor', 'bit', 'nop', 'pha', 'php', 'pla', 'sei', 'cli', 'cld', 'sed', 'clv']);

/** A, X, Y and the carry as the instructions before a call set them (nearest first; null: not known), as a ROM
 *  routine is called with them. `target`: the call itself has a label (other code may come to it). */
export interface CallRegs { a: number | null; x: number | null; y: number | null; c: number | null }
export function callRegs(before: readonly PriorIns[], target = false): CallRegs {
  if (target) return { a: null, x: null, y: null, c: null };
  let c: number | null = null;
  for (const p of before.slice(0, 8)) {
    const mn = p.mn.toLowerCase();
    if (mn === 'sec' || mn === 'clc') { c = mn === 'sec' ? 1 : 0; break; }
    if (!KEEPS_C.has(mn) || p.target) break;
  }
  const v = (r: 'a' | 'x' | 'y') => loadOf(r, before)?.imm ?? null;
  return { a: v('a'), x: v('x'), y: v('y'), c };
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
  const p = listingPrior(lines, i);
  return p ? storedValue(p.mn, p.before, p.target) : null;
}

/** The instruction at line `i` of the listing (its operand not indexed or indirect) and those before it, nearest first,
 *  for storedValue, storedLoad and callRegs; `target`: the instruction has a label. Null for another line. */
export function listingPrior(lines: readonly ListingLine[], i: number): { mn: string; before: PriorIns[]; target: boolean } | null {
  const l = lines[i];
  if (!l || l.k !== 'ins' || l.tok.some(t => t.t === 'p' && /[,(]/.test(t.s))) return null;
  const before: PriorIns[] = [];
  let target = false;
  for (let j = i - 1; j >= 0 && before.length < 8; j--) {
    const x = lines[j];
    if (x.k === 'cmt' || x.k === 'blank') continue;
    if (x.k === 'lbl') { if (before.length) before[before.length - 1].target = true; else target = true; continue; }
    if (x.k !== 'ins') break;
    const t0 = x.tok[0];
    if (!t0) { before.push({ mn: x.mn, mode: 'none' }); continue; }
    if (!(t0.t === 'p' && t0.s.startsWith('#'))) { before.push({ mn: x.mn, mode: 'mem' }); continue; }
    // #$1b; #<label, #>label (the label's address); anything else Mimir does not work out
    const rest = x.tok.slice(1), half = t0.s.slice(1);
    let v: number | null = null;
    if (!half && rest.length === 1 && rest[0].t === 'num') v = numberOf(rest[0].s);
    else if ((half === '<' || half === '>') && rest.length === 1 && rest[0].to != null) v = half === '<' ? rest[0].to & 0xff : (rest[0].to >> 8) & 0xff;
    before.push({ mn: x.mn, mode: 'imm', imm: v != null && v >= 0 && v <= 0xff ? v : null, text: x.tok.map(t => t.s).join('') });
  }
  return { mn: l.mn.toLowerCase(), before, target };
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
  const operand = (arg: string): Pick<PriorIns, 'mode' | 'imm' | 'text'> => {
    // (Kick Assembler's `asl` and 64tass's `asl a`: the accumulator)
    if (!arg || /^a$/i.test(arg)) return { mode: 'none' };
    if (!arg.startsWith('#')) return { mode: 'mem' };
    const e = arg.slice(1).trim(), half = e[0] === '<' || e[0] === '>' ? e[0] : '';
    const v = value(half ? e.slice(1) : e);
    const b = v == null ? null : half === '<' ? v & 0xff : half === '>' ? (v >> 8) & 0xff : v;
    return { mode: 'imm', imm: b != null && b >= 0 && b <= 0xff ? b : null, text: arg };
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
