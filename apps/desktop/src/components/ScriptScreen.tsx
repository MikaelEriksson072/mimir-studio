/* The C64 screen beside a script's code (spec 10.3): what the script printed on its screen (script-screen.ts), drawn
 * as the C64 shows it, with VICE's character ROM, the C64's colours, the border round the 40×25 characters and a
 * blinking cursor. Its Zoom makes it as big as the panel has room for (Fit) or bigger (1×–8×: the panel scrolls, a drag
 * moves it, Ctrl+wheel zooms at the pointer), and Show large shows it as big as the window has room for, over the
 * window, until a click or Esc. In extended mode the screen has as many columns and rows as the panel has room for at
 * the size of a C64 pixel picked (never fewer than 40×25); a run gets the size the screen has when it starts. While a
 * script is debugged it shows the screen as the run has it now. A whole C64's picture (the Assembler's run, the
 * re-assembler's debugger) can show where the VIC's raster beam is now (Raster, a switch of Views in its head, as are
 * Writes, Cycles, Sprites, Watch, the timeline with each of its lanes, and Rewind): a line on the line $D012
 * reads, bit 7 of $D011 its ninth bit, the cycle it has got to marked on it; and a second line, the raster
 * interrupt's, on the line written to $D012 and bit 7 of $D011; bars over its left border are the cycles the VIC takes
 * of each line (a bad line's, the sprites'), and the line under the pointer says its numbers; with Writes on, a dot
 * for each write the program made to the VIC where the beam was, the one under the pointer said and a click on it its
 * instruction in the code. Debugging, a click on a line of it runs on to that raster line. With Sprites on (Raster on
 * or off), a box round each sprite the VIC drew in the frame, its number in the box's top left corner (a
 * sprite used again further down, a box each time). With Cycles on, the whole frame is shown, the blanks round the
 * picture too (312 lines of 63 cycles), each cycle in the colour of what the CPU did in it, and the cycle under the
 * pointer says what the CPU and the VIC did in it (CycleCells, CycleBox; core's vic-cycles.ts). Speed in its head is how fast a whole C64 goes when it
 * runs on in its time: slower than a C64, as a C64, or Turbo. Under the picture of a whole C64 with a disk drive or a
 * datasette, the timeline of what they did (LoadTimeline: Timeline in Views, and its lanes each on its own). The camera in its head takes a picture
 * of the screen as it is and saves it on the computer: as an image, or made a bitmap (core's screen-shot.ts) in the
 * formats the Graphics tab saves a bitmap in. The pencil in its head opens the screen editor (ScreenEdit.tsx) on the
 * screen: a debugged machine's, or in an Assembler project a screen of the source. Before anything has run, the Assembler's
 * shows the C64's screen after a reset (resetIdle), the others an empty screen. */
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { baCycles, badCycles, baRuns, beamPixel, pixelBeam, c64SpeedText, h4, lineGfxText, VIC_BANK, C64_SPEEDS, C64_TURBO, C64_BACKGROUND, C64_BORDER, C64_TEXT, h2, resetScreen, SCREEN_C64, screenRowText, screenSize, VIC_SCREEN, type RasterBeam, type MediaTimeline, type ScreenSize, type ScriptScreen, type VicLineUse, type VicScreen, type VicRegsAt, type VicSpriteShow, type VicWriteMark } from '@mimir/core';
import { CYCLE_KINDS, cycleKind, cycleLines, cycleSay, type VicCycles } from '@mimir/core';
import { SCREEN_SQUARE, screenOnText, screenSquareAt, screenSquareText, type ScreenOn } from '@mimir/core';
import { makePrg, shotOffText, shotPictures, shotSource, SHOT_LOAD, writePicture, type ScreenShot, type ShotPicture } from '@mimir/core';
import { charRom } from '../lib/charrom';
import { writeKind, writeParts, WRITE_RGB } from '../lib/vicwrite';
import { pngOf } from '../lib/gfxmodes';
import { builtinFont } from '../lib/gfxview';
import { Icon } from '../lib/icons';
import { HelpTip } from './HelpTip';
import { C64, hexRgb } from '../lib/palette';
import type { ScreenCart } from '../lib/c64cart';
import type { ToastKind } from '../lib/types';
import { cx, errorText } from '../lib/util';
import { SCREEN_MAGS, SCREEN_ZOOMS, useScripts, type TimelineLanes } from '../store/scripts';
import { c64Sound, soundNow } from '../lib/c64-sound';
import { SID_MODELS, sidsPick, type SidModel, type SidsPick } from '@mimir/core';
import { sidsSay, type ScreenSids } from '../lib/c64-sids';
import { SECOND_SIDS } from '../lib/tracker-bar';
import { builtinLower } from './C64Screen';
import { ALL_LANES, LoadTimeline, type LoadPlace } from './LoadTimeline';
import { VicRegsBox } from './VicRegsBox';

/** the C64's colours as a canvas's pixels are in memory (red in the lowest byte, opaque): a pixel of the VIC's picture
 *  is one store */
const C64_RGBA = Uint32Array.from(C64.map(hexRgb), ([r, g, b]) => (0xff000000 | (b << 16) | (g << 8) | r) >>> 0);

/** the border round the characters, in C64 pixels (VICE shows 32 at each side, 35 above and 37 below) */
const BX = 32, BY = 36;

export interface ScriptScreenProps {
  /** what the run left on its screen (or has on it now, debugging); null: nothing printed yet */
  screen: ScriptScreen | null;
  extended: boolean;
  /** a C64 pixel's size in CSS pixels, in extended mode (made whole pixels of the display: devicePixels) */
  zoom: number;
  /** the zoom of the 40×25 screen: 0 Fit (as big as the panel has room for), else a C64 pixel's size in CSS pixels
   *  (SCREEN_MAGS, made whole pixels of the display), the panel scrolling when the screen is bigger */
  mag: number;
  /** the size a run gets now */
  size: ScreenSize;
  /** the screen is the debugger's, as the run has it now */
  live: boolean;
  onExtended: (on: boolean) => void;
  onZoom: (z: number) => void;
  onMag: (m: number) => void;
  /** the size extended mode has room for, when it changes */
  onSize: (s: ScreenSize) => void;
  onCopy: (text: string, what?: string) => void;
  onClose: () => void;
  /** the whole C64's picture, as its VIC draws it (the Assembler's run in the whole C64): shown in place of the text
   *  screen, which is then only its text (to copy); `frame` tells one picture from the next */
  picture?: VicScreen | null;
  frame?: number;
  /** the keys typed with the screen in focus go to a C64 (down, then up); `hint` says so under it in a line, `more`
   *  behind its ? (spec 10.7, Debuggerns anteckningar) */
  keys?: { onKey: (e: React.KeyboardEvent, down: boolean) => void; onBlur: () => void; hint: string; more?: string } | null;
  /** more for the screen's head, before its own buttons (the re-assembler's debugger: what the PC's keys are on it) */
  tools?: React.ReactNode;
  /** a row under the head (the re-assembler's debugger: the disks and the tapes mounted, a button for each) */
  bar?: React.ReactNode;
  /** the whole C64's expansion port (spec 13.2h): the head has the Cartridge button, whose menu attaches a cartridge
   *  image (.crt) to Mimir's C64 (an Action Replay beside the program: the C64 then starts from the cartridge's
   *  reset), presses its freeze button and detaches it; in the accent's colour while one is attached */
  cart?: ScreenCart | null;
  /** where the whole C64's raster beam is now (AsmC64.beam): given with `picture` and `onRaster`, the head has the
   *  Raster switch, and with it on (`raster`) a line over the picture shows the beam's line (what $D012 and bit 7 of
   *  $D011 read) and its cycle, and a second the raster interrupt's line (`compare`: written to them) */
  beam?: RasterBeam | null;
  /** what the VIC took of each raster line (0-311) of the frame shown (AsmC64.vicLines): with Raster on, bars at the
   *  picture's left edge (a bad line's cycles red, sprites' cyan), and the line under the pointer says its numbers */
  lines?: (VicLineUse | null)[] | null;
  /** the writes to the VIC's registers of the frame shown (AsmC64.vicWrites): with Raster on and `writesOn`, a dot each
   *  where the beam was (its colour what it sets), the dot under the pointer saying the write and its instruction (the
   *  instruction's place in words: `writeWhere`) and a click on it going to that instruction (`onWrite`: its address
   *  and the write itself) */
  writes?: VicWriteMark[] | null;
  writesOn?: boolean;
  onWritesOn?: (on: boolean) => void;
  writeWhere?: ((at: number) => string | null) | null;
  onWrite?: ((at: number, w: VicWriteMark) => void) | null;
  raster?: boolean;
  onRaster?: (on: boolean) => void;
  /** where the VIC drew the sprites in the frame shown (AsmC64.vicSprites): given with `picture` and `onSpritesOn`, the
   *  head has the Sprites switch, and with it on (`spritesOn`) a box round each, its number in the box's corner */
  sprites?: VicSpriteShow[] | null;
  spritesOn?: boolean;
  onSpritesOn?: (on: boolean) => void;
  /** what the CPU and the VIC did in each cycle of the frame shown (AsmC64.vicCycles; null: none kept): given with
   *  `picture` and `onCyclesOn`, Views has the Cycles switch, and with it on (`cyclesOn`) the whole frame is shown, the
   *  blanks round the picture too, each cycle coloured by what the CPU did in it; the cycle under the pointer says
   *  what happened in it, and Ctrl+click on it goes to its instruction in the code (`onCycleCode`: the instruction's
   *  address, and the place in words) */
  cycles?: VicCycles | null;
  cyclesOn?: boolean;
  onCyclesOn?: (on: boolean) => void;
  onCycleCode?: ((at: number, where: string) => void) | null;
  /** debugging in the whole C64, stopped: with Raster on, a click on a line of the picture runs on to that raster line
   *  (the line under the pointer shown as it moves), Shift+click where `regsAt` is given. Null while it runs: a click
   *  is then the keyboard's focus only */
  onRasterLine?: ((line: number) => void) | null;
  /** debugging in the whole C64, stopped: the VIC's registers at a place of the picture (AsmC64.vicRegsAt, stopped).
   *  Given, a click on the picture opens the box of the VIC's registers there (VicRegsBox), a mark on the place; it
   *  stays as the debugger steps, its values those of each new stop, and is hidden while the C64 runs (null) */
  regsAt?: ((line: number, cycle: number) => VicRegsAt) | null;
  /** how fast a whole C64 goes when it runs on in its time (Continue): a share of the C64's own speed (C64_SPEEDS; 1
   *  is the C64's, C64_TURBO as fast as the computer manages). Given with `onSpeed`, the head has the CPU speed choice;
   *  `rate` is the speed the run goes at now, measured (null: it does not run) */
  speed?: number;
  onSpeed?: (speed: number) => void;
  rate?: number | null;
  /** the whole C64's sound (spec 13.2m): heard or not, how loud (0-100) and the SID that makes it. Given with
   *  `onSound`, the head has the Sound button and its box (the switch, the volume, the model, and what is played now) */
  sound?: ScreenSound | null;
  onSound?: (p: Partial<ScreenSound>) => void;
  /** the SIDs the C64 has besides its own (the Sound box says them, with the choice of others); null: not known */
  sids?: ScreenSids | null;
  /** what the whole C64's disk drive and datasette did since the run started (AsmC64.media): with a drive or a tape
   *  and `loadsOn`, a timeline under the picture (LoadTimeline), the head's Loads switch turning it on and off; a
   *  click on a LOAD in it goes to where it loaded (`onLoadAddr`) */
  media?: MediaTimeline | null;
  loadsOn?: boolean;
  onLoadsOn?: (on: boolean) => void;
  /** the timeline's lanes, each shown or not on its own (the drive's, the tape's, the memory's, the screen's history)
   *  and the disk map under it: switches of the head's Views with `onLanes` */
  lanes?: TimelineLanes;
  onLanes?: (lanes: TimelineLanes) => void;
  onLoadAddr?: ((a: number) => void) | null;
  /** a right-click on the timeline: what is there, for the stops on loads (none: no menu) */
  onLoadMenu?: ((x: number, y: number, at: LoadPlace) => void) | null;
  /** Going back in time: the head's Rewind switch (`backOn`, `onBackOn`) has the run's past kept, and with it kept
   *  (`media.back`) the timeline shows for every run and a click in it sets the whole C64 back to that time
   *  (`onLoadGo`, in the C64's cycles since the run started) */
  backOn?: boolean;
  onBackOn?: (on: boolean) => void;
  onLoadGo?: ((cycles: number) => void) | null;
  /** the squares of the picture that are watched (the re-assembler's debugger in the whole C64, spec 13.2g): a box
   *  round each, the one the run stopped at lit. Given with `picture` and `onSquare`, the head has the Watch switch:
   *  with it on the square under the pointer is shown, and a click on it marks it (`onSquare`: put in, or taken away
   *  when it is watched already), which turns the switch off again. `markReq` turns it on (each new number once). */
  squares?: ScreenSquare[] | null;
  onSquare?: ((at: { x: number; y: number }) => void) | null;
  markReq?: number;
  /** with no screen (nothing has run yet), the C64's after a reset (the Assembler's): the start-up's lines and READY.,
   *  the cursor under it; else an empty screen, the cursor in its top left corner */
  resetIdle?: boolean;
  /** says how saving a picture of the screen went (the head's camera) */
  toast?: (msg: string, kind: ToastKind) => void;
  /** the screen editor (spec 10.9): the head's pencil opens it (`run`), `title` says on what: debugging, the machine's
   *  screen as it stands, written as it is drawn; in an Assembler project, a screen of the source. `why`: it cannot
   *  be opened now, and why */
  edit?: { run: () => void; title: string; why?: string | null } | null;
}

/** a picture taken of the screen (the head's camera): the screen as it was then, a C64 colour a pixel and as it is
 *  shown, made the two kinds of bitmap; where its menu is */
interface TakenShot {
  at: Date;
  shot: ScreenShot;
  rgba: Uint8ClampedArray<ArrayBuffer>;
  pics: ReturnType<typeof shotPictures>;
  top: number;
  right: number;
}
/** a switch of the head's Views (and of the listing's view, ListingView): its word, a line of what it shows under it, the whole in its title; `sub` under the
 *  switch it goes with, `dim` while that one is off */
export function ViewSwitch({ cls, label, word, note, title, on, set, sub = false, dim = false }: { cls?: string; label: string; word: string; note: string; title: string; on: boolean; set: (on: boolean) => void; sub?: boolean; dim?: boolean }) {
  return (
    <label className={cx('c64s-view', cls, on && !dim && 'on', sub && 'sub', dim && 'c64s-view-dim')} title={title}>
      <input type="checkbox" role="switch" className="switch" aria-label={label} checked={on} disabled={dim} onChange={e => set(e.target.checked)} />
      <span className="c64s-view-words"><span className="lbl">{word}</span><span className="c64s-view-note">{note}</span></span>
    </label>
  );
}

/** a format the picture is saved in; `pic` the bitmap it is made of (none: the image as shown) */
interface TakeAs { id: string; label: string; ext: string; pic?: ShotPicture; make: () => Uint8Array | Promise<Uint8Array> }

/** where the 40 × 25 characters are in the VIC's picture: line 51 and pixel 24 of the VIC's (VIC_SCREEN) */
const VIC_CHARS = { x: 24 - VIC_SCREEN.firstX, y: 51 - VIC_SCREEN.firstLine };
/** "c64screen_20261209_161705": the file's name (a label too, for its source) by when the picture was taken */
const shotName = (d: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `c64screen_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
/** the C64 colour of each pixel of an image drawn in the C64's colours (the nearest, for one that is not) */
function colourIndices(rgba: Uint8ClampedArray): Uint8Array {
  const pal = C64.map(hexRgb), of = new Map(pal.map(([r, g, b], i) => [(r << 16) | (g << 8) | b, i]));
  const out = new Uint8Array(rgba.length >> 2);
  for (let i = 0; i < out.length; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2], k = of.get((r << 16) | (g << 8) | b);
    out[i] = k ?? pal.reduce((best, [R, G, B], j) => ((R - r) ** 2 + (G - g) ** 2 + (B - b) ** 2 < (pal[best][0] - r) ** 2 + (pal[best][1] - g) ** 2 + (pal[best][2] - b) ** 2 ? j : best), 0);
  }
  return out;
}
/** what a bitmap picture keeps of the screen, said after it was saved */
const takeNote = (p: ShotPicture): string => (p.off
  ? `: ${shotOffText(p.off)} (a ${p.pic.mc ? 'multicolour' : 'hires'} bitmap's cell of 8 × 8 pixels has ${p.pic.mc ? 'four colours, the background one of them, and pixels twice as wide' : 'two colours'})`
  : `: ${shotOffText(0)}`);

/** a square of the picture that is watched: its first pixel, what of it stops the run, switched off or not, the run
 *  stands at its stop, and the user's name for it */
export interface ScreenSquare { x: number; y: number; on: ScreenOn; off?: boolean; hit?: boolean; name?: string }

/** a square in words: its place, its name, what of it stops the run */
export const squareText = (s: ScreenSquare): string =>
  `Watched square at ${screenSquareText(s)}${s.name ? `, ${s.name}` : ''}: ${s.on === 'none' ? 'watched only' : s.off ? 'switched off' : `stops the run ${screenOnText(s.on)}`}${s.hit ? ' · the run stopped at it' : ''}`;

/** The squares that are watched, a box round each (dashed: it does not stop the run; lit: the run stands at its
 *  stop), and the square under the pointer while one is being marked, with what a click does. */
function Squares({ squares, mark, scale, pw }: { squares: ScreenSquare[]; mark: { x: number; y: number } | null; scale: number; pw: number }) {
  const side = SCREEN_SQUARE * scale, had = mark ? squares.find(s => s.x === mark.x && s.y === mark.y) : undefined;
  return (
    <div className="c64s-squares" role="group" aria-label={`Watched squares of the screen: ${squares.length || 'none'}`}>
      {squares.map(s => <div key={`${s.x},${s.y}`} className={cx('c64s-sq', `sq-${s.on}`, (s.off || s.on === 'none') && 'sq-idle', s.hit && 'sq-hit')} role="group" aria-label={squareText(s)}
        style={{ left: s.x * scale, top: s.y * scale, width: side, height: side }} />)}
      {mark && <div className="c64s-sq sq-aim" role="group" aria-label={`${had ? 'Click: stop watching the square at' : 'Click: watch the square at'} ${screenSquareText(mark)}`} style={{ left: mark.x * scale, top: mark.y * scale, width: side, height: side }}>
        <span className={cx('c64s-sq-tag', mark.y < 24 && 'below', mark.x > pw / 2 ? 'left' : 'right')} aria-hidden="true">{had ? 'Click: stop watching' : 'Click: watch'} {screenSquareText(mark)}</span>
      </div>}
    </div>
  );
}

/** the whole C64's sound as the head's Sound box has it (the C64 screen's settings of the same names) */
export interface ScreenSound { sound: boolean; volume: number; sid: SidModel; sids: SidsPick }

/** what each SID is, for the choice of them */
const SID_NOTE: Record<SidModel, string> = {
  6581: 'The C64\'s first SID: samples played through the volume register are loud, the filter\'s cutoff follows a bent curve',
  8580: 'The later SID (the C64C\'s, and VICE\'s own choice): a clean filter with an even cutoff, samples through the volume register faint',
};

/** What is played now, in the Sound box: a meter of how loud it is and a line that says it, or why nothing is heard
 *  (`why`). Read ten times a second while the box is open. */
function SoundMeter({ why }: { why: string | null }) {
  const [now, setNow] = useState(soundNow);
  useEffect(() => { const t = window.setInterval(() => setNow(soundNow()), 100); return () => window.clearInterval(t); }, []);
  const level = why ? 0 : Math.round(Math.min(1, now.level) * 100);
  return (
    <div className="c64s-sound-now">
      <div className="c64s-meter" role="meter" aria-label="Sound level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={level} title="How loud the C64's sound is now: the loudest sample of the last moments, of the most the output can play"><span style={{ width: `${level}%` }} /></div>
      <span className="c64s-sound-say" role="status">{why ?? (now.hushed ? (now.hushed === 'tracker' ? 'Muted while SidTracker plays' : 'Muted by the SID player while its tune plays') : now.playing ? `Playing, ${now.rate.toLocaleString('en-US').replace(/,/g, ' ')} samples a second` : 'Nothing is played yet')}</span>
    </div>
  );
}

/** a measured speed in words: '37%', '412%' */
const rateText = (r: number) => `${r < 0.1 ? Math.round(r * 1000) / 10 : Math.round(r * 100)}%`;

/** the raster beam in words, in two parts: its line as $D012 and bit 7 of $D011 read it; its cycle, and where it is
 *  when the picture does not show it */
const beamParts = (b: RasterBeam): [string, string] => {
  const { x, y } = beamPixel(b);
  const off = y < 0 ? ', above the picture' : y >= VIC_SCREEN.height ? ', below the picture' : x < 0 ? ', left of the picture' : x >= VIC_SCREEN.width ? ', right of the picture' : '';
  return [`Line ${b.line}: $D012 $${h2(b.line & 0xff).toUpperCase()}, $D011 bit 7 ${b.line >> 8}`, `cycle ${b.cycle}${off}`];
};

/** the raster interrupt's line in words, in two parts: the line written to $D012, its ninth bit written to bit 7 of
 *  $D011; whether $D01A enables the interrupt, and where the line is when the picture does not show it */
const irqParts = (compare: number, on: boolean): [string, string] => {
  const y = compare - VIC_SCREEN.firstLine;
  const off = compare >= 312 ? ', never reached (a frame has 312 lines)' : y < 0 ? ', above the picture' : y >= VIC_SCREEN.height ? ', below the picture' : '';
  return [`IRQ line ${compare}: $D012 $${h2(compare & 0xff).toUpperCase()}, $D011 bit 7 ${compare >> 8}`, `${on ? 'raster IRQ on' : 'raster IRQ off ($D01A bit 0 is 0)'}${off}`];
};

/** a row of the picture for a raster line, kept inside it (a line the picture does not show at its edge) */
const rowOf = (line: number, ph: number): { y: number; out: boolean } => {
  const y = line - VIC_SCREEN.firstLine;
  return { y: Math.max(0, Math.min(ph - 1, y)), out: y < 0 || y >= ph };
};

/** The raster beam over the picture: a line across it on the beam's line (at its edge, dashed, when the line is in a
 *  blank the picture does not show), the beam's cycle marked on it (eight pixels, the cycle's), and its words beside
 *  it, on the side away from the mark. A second line, amber, is the raster interrupt's (the line written to $D012 and
 *  bit 7 of $D011; faint while $D01A does not enable it), its words on the other side. Each line's words are above it
 *  (under it near the top); two lines close together have the upper's above and the lower's under. */
function RasterLines({ beam, scale, pw, ph }: { beam: RasterBeam; scale: number; pw: number; ph: number }) {
  const { x } = beamPixel(beam), parts = beamParts(beam);
  const { y: yy, out: vOut } = rowOf(beam.line, ph), hOut = x < 0 || x >= pw;
  const xx = Math.max(0, Math.min(pw - 8, x)), beamLeft = xx > pw / 2;
  // (a C64 pixel high, at least a CSS pixel; the mark five, at least six CSS pixels, and at least eight wide)
  const h = Math.max(1, scale), mark = Math.max(6, 5 * scale);
  const irq = beam.compare == null ? null : { ...rowOf(beam.compare, ph), parts: irqParts(beam.compare, !!beam.irq) };
  // where the words go: above the line, under it near the top; the two lines close together, the upper's above
  // (the interrupt's, when they are the same line: a handler runs on or after its line) and the lower's under
  const near = !!irq && Math.abs(irq.y - yy) < 24;
  const beamBelow = near ? yy > irq!.y : yy < 24, irqBelow = near ? !beamBelow : !!irq && irq.y < 24;
  const tag = (p: [string, string]) => <><span>{p[0]}</span> <span>· {p[1]}</span></>;
  return (
    <>
      {irq && <div className={cx('c64s-raster irq', irq.out && 'out', !beam.irq && 'irq-off')} role="group" aria-label={`Raster IRQ line. ${irq.parts.join(' · ')}`} style={{ top: irq.y * scale, height: h }}>
        <span className={cx('c64s-raster-tag', irqBelow && 'below', beamLeft ? 'right' : 'left')} aria-hidden="true">{tag(irq.parts)}</span>
      </div>}
      <div className={cx('c64s-raster', vOut && 'out')} role="group" aria-label={`Raster beam. ${parts.join(' · ')}`} style={{ top: yy * scale, height: h }}>
        <span className={cx('c64s-raster-mark', hOut && 'out')} style={{ left: xx * scale, width: Math.max(8, 8 * scale), height: mark, top: (h - mark) / 2 }} />
        <span className={cx('c64s-raster-tag', beamBelow && 'below', beamLeft ? 'left' : 'right')} aria-hidden="true">{tag(parts)}</span>
      </div>
    </>
  );
}

/** the display's pixels a C64 pixel takes at a size in CSS pixels: whole ones, so that the letters stay sharp */
const devicePixels = (zoom: number, dpr: number): number => Math.max(1, Math.round(zoom * dpr));

/** CSS pixels to a C64 pixel for a picture as big as a room has space for: in whole pixels of the display when that
 *  makes it at most a tenth smaller (the sharpest), else all of the room */
const fitScale = (w: number, h: number, pw: number, ph: number, dpr: number): number => {
  const fits = Math.min(w / pw, h / ph), whole = Math.floor(fits * dpr) / dpr;
  return whole > 0 && whole >= fits * 0.9 ? whole : fits;
};

/** How a picture is drawn at a scale: `k` canvas pixels to a C64 pixel, and whether the browser then shows the canvas
 *  pixel for pixel. In whole pixels of the display it is drawn as it is, pixel for pixel; between them it is drawn sharp
 *  at the next whole size and made smaller smoothly, which keeps the letters as sharp as they can be at that size (too
 *  big to draw larger: pixel for pixel, where the uneven pixels no longer show). */
const drawing = (scale: number, dpr: number, pw: number, ph: number): { k: number; pixelated: boolean } => {
  const d = scale * dpr;
  if (d >= 1 && Math.abs(d - Math.round(d)) < 1e-6) return { k: 1, pixelated: true };
  const k = Math.ceil(d);
  if (k <= 1) return { k: 1, pixelated: false };
  return k <= 4 && pw * ph * k * k <= 16e6 ? { k, pixelated: false } : { k: 1, pixelated: true };
};

/** the room an element gives what is in it, in CSS pixels, and the display's pixels to one of them */
type Room = { w: number; h: number; dpr: number };
export function useRoom(el: HTMLElement | null): Room {
  const [room, setRoom] = useState<Room>({ w: 0, h: 0, dpr: window.devicePixelRatio || 1 });
  useEffect(() => {
    if (!el) return;
    const fit = () => setRoom(r => {
      const w = el.clientWidth, h = el.clientHeight, dpr = window.devicePixelRatio || 1;
      return r.w === w && r.h === h && r.dpr === dpr ? r : { w, h, dpr };
    });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return room;
}

/** VICE's character ROM: 'rom' found, 'none' not found (the built-in letters then), null while it is asked for */
type FontState = { rom: Uint8Array | null; state: 'rom' | 'none' | null };

/** how often the whole C64's text screen is read for the panel while the machine runs on (ms) */
const C64_TEXT_MS = 100;
/**
 * The whole C64's text screen for its panel (what a screen reader reads of the picture, what Copy takes): read as the
 * machine stands, and at most ten times a second while it runs on (`running`). Read each animation frame, a
 * program that moves its text (a scroller, a counter) had the text in the page written again each frame, and the
 * window's layout and its layers gone through for it: some milliseconds of every frame.
 */
export function useC64Text(m: { text(): ScriptScreen } | null, running: boolean): ScriptScreen | null {
  const kept = useRef<{ m: object; at: number; v: ScriptScreen } | null>(null);
  if (!m) { kept.current = null; return null; }
  const now = performance.now(), k = kept.current;
  if (!k || k.m !== m || !running || now - k.at >= C64_TEXT_MS) kept.current = { m, at: now, v: m.text() };
  return kept.current!.v;
}

/** the screen's rows as text: what the C64 shows, `·` for a graphics character */
export const screenLines = (s: ScriptScreen, cols = s.cols, rows = s.rows): string[] => Array.from({ length: Math.min(rows, s.rows) }, (_, r) => {
  const codes = s.codes.subarray(r * s.cols, r * s.cols + Math.min(cols, s.cols));
  return screenRowText({ codes, colors: codes, part: 0 }, s.lower);
});

/** where the cursor is and its character as it blinks (8×8) */
type CursorPic = { col: number; row: number; glyph: HTMLCanvasElement };

/** what the VIC took of a raster line in words: a bad line's and the sprites' cycles of BA low, and how many the CPU
 *  waited (null: no instruction of the run ran in the line yet) */
export const lineUseText = (u: VicLineUse | null | undefined): string => {
  if (!u) return 'no instruction of the run in it yet';
  const ba = baCycles(u), was = u.before ? ' (the frame before)' : '';
  if (!ba) return `the VIC took no cycles: the CPU had all 63${was}`;
  const sprites = [0, 1, 2, 3, 4, 5, 6, 7].filter(i => u.sprites >> i & 1);
  const what = [u.bad ? 'bad line' : '', sprites.length ? `sprite${sprites.length > 1 ? 's' : ''} ${sprites.join(', ')}` : ''].filter(Boolean).join(' and ');
  const runs = baRuns(u).map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');
  return `${what ? `${what}: ` : ''}BA low in cycle${ba > 1 ? 's' : ''} ${runs}, ${ba} cycle${ba > 1 ? 's' : ''} · the CPU waited ${u.waited} of 63${was}`;
};

/** the cycle strip's width in C64 pixels (a line's 63 cycles across it) */
const STRIP = 24;
const BAD_RGB = '#ff5a6e', SPRITE_RGB = '#3fd3ea';

/** The cycles the VIC took of each line, as bars over the picture's left border: as long as the cycles BA was low in
 *  (63 across the strip), a bad line's part red and the sprites' cyan; a line of the frame before (stopped, from the
 *  beam's line on) faint. */
function CycleStrip({ lines, scale, ph }: { lines: (VicLineUse | null)[]; scale: number; ph: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = cv.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 63, ph);
    for (let y = 0; y < ph; y++) {
      const u = lines[y + VIC_SCREEN.firstLine];
      const ba = u ? baCycles(u) : 0;
      if (!u || !ba) continue;
      const bad = badCycles(u);
      ctx.globalAlpha = u.before ? 0.45 : 1;
      if (bad) { ctx.fillStyle = BAD_RGB; ctx.fillRect(0, y, bad, 1); }
      if (ba > bad) { ctx.fillStyle = SPRITE_RGB; ctx.fillRect(bad, y, ba - bad, 1); }
    }
    ctx.globalAlpha = 1;
  }, [lines, ph]);
  let bad = 0, sprites = 0, waited = 0;
  for (const u of lines) if (u) { if (u.bad) bad++; if (u.sprites) sprites++; waited += u.waited; }
  const label = `Cycles the VIC took, line by line (bars at the picture's left edge: red a bad line, cyan sprites): ${bad} bad line${bad === 1 ? '' : 's'}, sprite fetches on ${sprites} line${sprites === 1 ? '' : 's'}, the CPU waited ${waited.toLocaleString('en-US')} cycles in the frame`;
  return (
    <div className="c64s-cycles" role="group" aria-label={label} style={{ width: STRIP * scale, height: ph * scale }}>
      <canvas ref={cv} width={63} height={ph} aria-hidden="true" />
    </div>
  );
}

/** where a write's dot is in the picture (the first pixel of its cycle, as the picture shows the write from it), kept
 *  inside it (`out`: at its edge, the write made in a blank the picture does not show) */
const writePoint = (w: VicWriteMark, pw: number, ph: number): { x: number; y: number; out: boolean } => {
  const { x, y } = beamPixel(w), cx2 = Math.max(0, Math.min(pw - 1, x)), cy = Math.max(0, Math.min(ph - 1, y));
  return { x: cx2, y: cy, out: cx2 !== x || cy !== y };
};

/** The writes to the VIC's registers of the frame shown, a dot each where the beam was as it was made, coloured by
 *  what it sets (one made in a blank the picture does not show: a ring at its edge; the frame before's: faint). */
function WriteDots({ writes, scale, dpr, pw, ph }: { writes: VicWriteMark[]; scale: number; dpr: number; pw: number; ph: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const W = Math.max(1, Math.round(pw * scale * dpr)), H = Math.max(1, Math.round(ph * scale * dpr));
  useLayoutEffect(() => {
    const ctx = cv.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    const s = W / pw, r = Math.max(2, Math.min(4, 1.2 * scale)) * dpr;
    ctx.lineWidth = Math.max(1, dpr);
    for (const w of writes) {
      const p = writePoint(w, pw, ph), rgb = WRITE_RGB[writeKind(w.reg)];
      ctx.globalAlpha = w.before ? 0.4 : 1;
      ctx.beginPath();
      ctx.arc((p.x + 0.5) * s, (p.y + 0.5) * s, r, 0, 2 * Math.PI);
      if (p.out) { ctx.strokeStyle = rgb; ctx.stroke(); continue; }
      ctx.fillStyle = rgb; ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }, [writes, W, H, scale, dpr, pw, ph]);
  // (the frame's writes counted by register, the most first)
  const by = new Map<number, number>();
  for (const w of writes) if (!w.before) by.set(w.reg, (by.get(w.reg) ?? 0) + 1);
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([r, n]) => `${r === VIC_BANK ? '$DD00' : `$${h4(0xd000 + r).toUpperCase()}`} ×${n}`);
  const n = writes.filter(w => !w.before).length;
  const label = `Writes to the VIC in the frame (dots where the beam was: yellow $D011/$D016, green $D018 and the bank, pink colours, cyan sprites, amber the raster IRQ): ${n}${top.length ? `, ${top.join(', ')}` : ''}`;
  return (
    <div className="c64s-writes" role="group" aria-label={label} style={{ width: pw * scale, height: ph * scale }}>
      <canvas ref={cv} width={W} height={H} aria-hidden="true" />
    </div>
  );
}

/** the write under the pointer: a ring round its dot and its words beside it */
function WriteTag({ w, scale, pw, ph, where, click }: { w: VicWriteMark; scale: number; pw: number; ph: number; where: string | null; click: boolean }) {
  const p = writePoint(w, pw, ph), parts = writeParts(w, where, click);
  return (
    <div className="c64s-write" role="group" aria-label={`VIC write. ${parts.join(' · ')}`} style={{ left: (p.x + 0.5) * scale, top: (p.y + 0.5) * scale, ['--wr' as string]: WRITE_RGB[writeKind(w.reg)] }}>
      <span className={cx('c64s-write-tag', p.y < ph / 3 ? 'below' : 'above', p.x > pw / 2 ? 'left' : 'right')} aria-hidden="true">
        {parts.map((t, i) => <Fragment key={i}>{i ? ' ' : ''}<span>{i ? `· ${t}` : t}</span></Fragment>)}
      </span>
    </div>
  );
}

/** each sprite number's colour for its boxes (not the sprite's own, which may be the background's): bright, edged with
 *  black so that it shows on any of the C64's colours */
export const SPRITE_BOX_RGB = ['#ff5252', '#ffa630', '#ffe14d', '#5ee86a', '#3fd3ea', '#6f9bff', '#c77dff', '#ff7ad9'];

/** a sprite shown, in words: its number, its position registers, its pointer and bytes, its size and what is set */
export const spriteText = (s: VicSpriteShow): string => {
  const set = [s.mc && 'multicolour', s.wide && 'twice as wide', s.tall && 'twice as tall', s.behind && 'behind the graphics'].filter(Boolean);
  return [
    `Sprite ${s.n}`, `X ${s.sx} ($${s.sx.toString(16).toUpperCase().padStart(3, '0')}), Y ${s.sy} ($${h2(s.sy).toUpperCase()})`,
    `pointer $${h2(s.ptr).toUpperCase()}: $${h4(s.addr).toUpperCase()}-$${h4(s.addr + 62).toUpperCase()}`, `${s.w}×${s.h} pixels`,
    `colour ${s.color}${set.length ? `, ${set.join(', ')}` : ''}`, ...(s.before ? ['the frame before'] : []),
  ].join(' · ');
};

/** The sprites the VIC drew in the frame shown: a box round each where its rows were drawn (cut at the picture's edge),
 *  in its number's colour, the number in its top left corner; one from the frame before (the picture as the beam
 *  draws it) faint. Lower numbers are on top, as the VIC draws them; numbers in the same corner (sprites laid over each
 *  other) go side by side. */
function SpriteBoxes({ shows, scale, pw, ph }: { shows: VicSpriteShow[]; scale: number; pw: number; ph: number }) {
  const boxes = shows.flatMap(s => {
    const l = Math.max(0, s.x), t = Math.max(0, s.y), r = Math.min(pw, s.x + s.w), b = Math.min(ph, s.y + s.h);
    return r > l && b > t ? [{ s, l, t, r, b }] : [];
  });
  // (the numbers in one corner: the lowest first)
  const nth = new Map<typeof boxes[number], number>(), at = new Map<string, number>();
  for (const o of [...boxes].sort((a, b) => a.s.n - b.s.n)) {
    const k = `${o.l},${o.t}`, i = at.get(k) ?? 0;
    at.set(k, i + 1); nth.set(o, i);
  }
  const now = boxes.filter(o => !o.s.before);
  const by = [0, 1, 2, 3, 4, 5, 6, 7].map(n => now.filter(o => o.s.n === n).length);
  const said = by.flatMap((k, n) => (k ? [k > 1 ? `${n} ×${k}` : `${n}`] : []));
  const label = `Sprites on the picture (a box round each where the VIC drew it, its number in the corner): ${now.length ? `${now.length} shown, sprite${said.length > 1 ? 's' : ''} ${said.join(', ')}` : 'none shown'}`;
  return (
    <div className="c64s-sprites" role="group" aria-label={label} style={{ width: pw * scale, height: ph * scale }}>
      {[...boxes].sort((a, b) => b.s.n - a.s.n || Number(!!a.s.before) - Number(!!b.s.before)).map(o => (
        <div key={`${o.s.n},${o.s.x},${o.s.y},${o.s.before ? 1 : 0}`} className={cx('c64s-sbox', o.s.before && 'before')} role="group" aria-label={spriteText(o.s)}
          style={{ left: o.l * scale, top: o.t * scale, width: (o.r - o.l) * scale, height: (o.b - o.t) * scale, ['--sc' as string]: SPRITE_BOX_RGB[o.s.n] }}>
          <span className="c64s-sbox-n" aria-hidden="true" style={{ left: nth.get(o)! * 12 - 1 }}>{o.s.n}</span>
        </div>
      ))}
    </div>
  );
}

/** a tag's parts, each unbroken, the tag wrapping between them */
const tagParts = (parts: string[]) => parts.join(' · ').split(' · ').map((t, i) => <Fragment key={i}>{i ? ' ' : ''}<span>{i ? `· ${t}` : t}</span></Fragment>);

/** the raster line under the pointer (Raster on), dashed in the accent colour, its words on the side away from the
 *  pointer (`x`: the pointer's pixel): its $D012 and bit 7 of $D011, what the VIC took of it (`use`; false: not
 *  known), and debugging (`click`: 'Click' or 'Shift+click') that a click runs to it; under them, on a line of their own, what the VIC showed on
 *  it (use.gfx: the border, or the mode and where in memory the line's graphics are) */
type RasterAim = { line: number; x: number };
function AimLine({ aim, scale, pw, click, use, bare = false }: { aim: RasterAim; scale: number; pw: number; click: string; use: VicLineUse | null | undefined | false; /** the line only, its words left out (the cycle under the pointer has a box of its own) */ bare?: boolean }) {
  const y = aim.line - VIC_SCREEN.firstLine;
  const parts = [`${click ? `${click}: run to raster line` : 'Raster line'} ${aim.line} · $D012 $${h2(aim.line & 0xff).toUpperCase()}, $D011 bit 7 ${aim.line >> 8}`];
  if (use !== false) parts.push(lineUseText(use));
  const gfx = use && use.gfx ? lineGfxText(use.gfx, aim.line) : [];
  return (
    <div className="c64s-raster aim" role="group" aria-label={[...parts, ...gfx].join(' · ')} style={{ top: y * scale, height: Math.max(1, scale) }}>
      {!bare && <div className={cx('c64s-raster-tag', y < 24 && 'below', aim.x > pw / 2 ? 'left' : 'right')} aria-hidden="true">
        {tagParts(parts)}
        {gfx.length > 0 && <div className="c64s-raster-gfx">{tagParts(gfx)}</div>}
      </div>}
    </div>
  );
}

/** The whole frame round the picture, in C64 pixels: a line's 63 cycles are 504 pixels, of which the picture shows
 *  384 from the 13th cycle on, and the frame's 312 lines, of which it shows 272 from line 16 on; the blanks at the
 *  left, top, right and bottom of the picture. FRAME_RULER and FRAME_LEGEND: the room over the frame for the cycles'
 *  numbers and under it for what the colours are, in CSS pixels. */
const FRAME_W = 504, FRAME_H = 312, FRAME_L = 96, FRAME_T = VIC_SCREEN.firstLine;
const FRAME_R = FRAME_W - FRAME_L - VIC_SCREEN.width, FRAME_B = FRAME_H - FRAME_T - VIC_SCREEN.height;
const FRAME_RULER = 14, FRAME_LEGEND = 18;

/** the colour of each kind of cycle (CYCLE_KINDS: none, the main program, an IRQ's routine, an NMI's, the CPU stopped
 *  for a bad line, for the sprites, an interrupt taken), and how much of the picture it covers */
const CYCLE_RGB: Record<typeof CYCLE_KINDS[number], [number, number, number, number]> = {
  none: [0, 0, 0, 0], main: [72, 208, 124, 0.3], irq: [255, 176, 32, 0.46], nmi: [214, 112, 255, 0.46], bad: [255, 90, 110, 0.78], sprites: [63, 211, 234, 0.78], taken: [255, 255, 255, 0.85],
};
const CYCLE_WORD: Record<typeof CYCLE_KINDS[number], string> = { none: '', main: 'main program', irq: 'IRQ routine', nmi: 'NMI routine', bad: 'stopped: bad line', sprites: 'stopped: sprites', taken: 'interrupt taken' };
/** (the same in the row of colours under the frame, which is as wide as the frame and no wider) */
const CYCLE_SHORT: Record<typeof CYCLE_KINDS[number], string> = { none: '', main: 'main', irq: 'IRQ', nmi: 'NMI', bad: 'bad line', sprites: 'sprites', taken: 'taken' };
const rgbOf = (k: typeof CYCLE_KINDS[number]) => `rgb(${CYCLE_RGB[k].slice(0, 3).join(' ')})`;

/**
 * The cycles of the frame over the whole frame (Cycles on): a cell for each cycle of each line, eight pixels wide and
 * a line high where the beam was in it, in the colour of what the CPU did there (the main program, an IRQ's or an
 * NMI's routine, stopped for a bad line or for the sprites, an interrupt taken), every other instruction a little
 * stronger so that each one's cycles are seen, a write stronger still; the frame before's (stopped, from the beam on)
 * faint. Over it the cycles' numbers, under it what the colours are and how many cycles of the frame each has.
 */
function CycleCells({ cycles, scale }: { cycles: VicCycles | null; scale: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const counts = useMemo(() => {
    const n = new Array<number>(CYCLE_KINDS.length).fill(0);
    if (cycles) for (let i = 0; i < FRAME_H * 63; i++) n[cycleKind(cycles, i) & 7]++;
    return n;
  }, [cycles]);
  useLayoutEffect(() => {
    const ctx = cv.current?.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(63, FRAME_H), px = img.data;
    if (cycles) {
      const beam = cycles.beam ?? Infinity;
      let odd = false;
      for (let i = 0; i < FRAME_H * 63; i++) {
        const k = cycleKind(cycles, i), kind = CYCLE_KINDS[k & 7];
        if (kind === 'none') continue;
        if (k & 16) odd = !odd;
        const [r, g, b, a] = CYCLE_RGB[kind], run = kind === 'main' || kind === 'irq' || kind === 'nmi';
        // (an instruction's cycles: every other one stronger, a write stronger still)
        const alpha = Math.min(1, (run ? a * (odd ? 1 : 0.62) + (k & 8 ? 0.22 : 0) : a) * (i >= beam ? 0.45 : 1));
        const o = i * 4;
        px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [cycles]);
  const known = FRAME_H * 63 - counts[0], pct = (n: number) => `${Math.round(n / (FRAME_H * 63) * 1000) / 10}%`;
  const said = CYCLE_KINDS.flatMap((k, i) => (i && counts[i] ? [`${CYCLE_WORD[k]} ${counts[i].toLocaleString('en-US')} (${pct(counts[i])})`] : []));
  const label = `Cycles of the frame, 312 lines of 63 (each cycle in the colour of what the CPU did in it): ${known ? said.join(', ') : 'none kept yet'}`;
  // (a line between the cycles where they are wide enough for it)
  const grid = 8 * scale >= 14 ? `repeating-linear-gradient(to right, rgb(0 0 0 / 0.28) 0 1px, transparent 1px ${8 * scale}px)` : undefined;
  return (
    <div className="c64s-cyc" role="group" aria-label={label} style={{ left: -FRAME_L * scale, top: -FRAME_T * scale, width: FRAME_W * scale, height: FRAME_H * scale }}>
      <canvas ref={cv} width={63} height={FRAME_H} aria-hidden="true" />
      {grid && <div className="c64s-cyc-grid" aria-hidden="true" style={{ backgroundImage: grid }} />}
      <div className="c64s-cyc-ruler" aria-hidden="true" style={{ height: FRAME_RULER }}>
        {[0, 10, 20, 30, 40, 50, 60].map(c => <span key={c} style={{ left: 8 * c * scale }}>{c}</span>)}
      </div>
      <div className="c64s-cyc-legend" aria-hidden="true" style={{ height: FRAME_LEGEND }}>
        {known ? CYCLE_KINDS.flatMap((k, i) => (i && counts[i] ? [<span key={k} title={`${counts[i].toLocaleString('en-US')} cycles of the frame's 19 656`}><i style={{ background: rgbOf(k) }} />{CYCLE_SHORT[k]} {pct(counts[i])}</span>] : []))
          : <span>No cycle of the run is kept yet: step, or run on</span>}
      </div>
    </div>
  );
}

/** The cycles of the frame a whole C64 shows, for its screen's Cycles view (the C64 screen's setting): the machine
 *  keeps them while the view is on, which it is told here (a machine set back in time has it as it was then), and
 *  with the view off there are none. `now`: stopped, or the picture as the beam draws it (AsmC64.vicCycles). */
export function cyclesFor(m: { cyclesOn: boolean; vicCycles(now?: boolean): VicCycles | null }, now: boolean): VicCycles | null {
  const on = useScripts.getState().c64.cycles;
  if (m.cyclesOn !== on) m.cyclesOn = on;
  return on ? m.vicCycles(now) : null;
}

/** the cycle under the pointer: its line and cycle */
type CycleAt = { line: number; cycle: number };

/** The cycle under the pointer (Cycles on): a frame round its cell, and a box that says what happened in it, a line
 *  each: its place, the CPU, the VIC's read in the cycle's first half, the second half, what the VIC's counters and
 *  flip-flops did, and BA. `click`: Ctrl+click shows the instruction in the code. */
function CycleBox({ at, cycles, use, scale, where, click }: { at: CycleAt; cycles: VicCycles; use: VicLineUse | null; scale: number; where: ((at: number) => string | null) | null; click: boolean }) {
  const say = cycleSay(cycles, at.line, at.cycle, use, where), rows = cycleLines(say);
  const kind = CYCLE_KINDS[cycleKind(cycles, at.line * 63 + at.cycle) & 7];
  const x = 8 * at.cycle - FRAME_L, y = at.line - FRAME_T, h = Math.max(3, scale);
  if (click && say.here != null) rows.push(['', 'Ctrl+click: show the instruction in the code']);
  return (
    <div className="c64s-cyc-at" role="group" aria-label={`Cycle. ${rows.map(([k, v]) => (k ? `${k}: ${v}` : v)).join(' · ')}`}
      style={{ left: x * scale, top: y * scale + (scale - h) / 2, width: 8 * scale, height: h, ['--cyc' as string]: kind === 'none' ? '#8a8a96' : rgbOf(kind) }}>
      {/* the box starts at its cycle where there is room for it, and further left where the frame ends before it does:
          a row as wide as the frame, whose first part (up to the cycle) gives way */}
      <div className={cx('c64s-cyc-line', at.line < FRAME_H / 2 ? 'below' : 'above')} aria-hidden="true" style={{ left: -(x + FRAME_L) * scale, width: FRAME_W * scale }}>
        <i style={{ flexBasis: Math.max(0, (x + FRAME_L) * scale - 3) }} />
        <div className="c64s-cyc-box">
          {rows.map(([k, v], i) => <div key={i} className={cx('c64s-cyc-row', !k && 'hint')}>{k && <b>{k}</b>}<span>{v}</span></div>)}
        </div>
      </div>
    </div>
  );
}

/** The screen's picture (a C64 pixel a canvas pixel in `base`) at a scale, with the blinking cursor. */
function Picture({ base, n, cursor, scale, dpr, label, beam = null, lines = null, aim = null, click = '', writes = null, hot = null, hotWhere = null, hotClick = false, sprites = null, squares = null, mark = null, pin = null, frameOn = false, cycles = null, cyc = null, cycLines = null, cycWhere = null, cycClick = false }: { /** the whole frame is shown (Cycles on): the blanks round the picture, the frame's cycles (`cycles`) over it, the cycle under the pointer (`cyc`) said, with its line's BA (`cycLines`) */ frameOn?: boolean; cycles?: VicCycles | null; cyc?: CycleAt | null; cycLines?: (VicLineUse | null)[] | null; cycWhere?: ((at: number) => string | null) | null; cycClick?: boolean; squares?: ScreenSquare[] | null; mark?: { x: number; y: number } | null; pin?: { x: number; y: number } | null; base: HTMLCanvasElement; /** the paintings of `base`: it is drawn again at each */ n: number; cursor: CursorPic | null; scale: number; dpr: number; label: string; beam?: RasterBeam | null; lines?: (VicLineUse | null)[] | null; aim?: RasterAim | null; click?: string; writes?: VicWriteMark[] | null; hot?: VicWriteMark | null; hotWhere?: string | null; hotClick?: boolean; sprites?: VicSpriteShow[] | null }) {
  const pw = base.width, ph = base.height, { k, pixelated } = drawing(scale, dpr, pw, ph);
  const cv = useRef<HTMLCanvasElement>(null), cc = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = cv.current?.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, 0, 0, pw * k, ph * k);
  }, [base, n, k, pw, ph]);
  const glyph = cursor?.glyph ?? null;
  useLayoutEffect(() => {
    const ctx = cc.current?.getContext('2d');
    if (!ctx || !glyph) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(glyph, 0, 0, 8 * k, 8 * k);
  }, [glyph, k]);
  const rendering = pixelated ? 'pixelated' : 'auto';
  // (the cycle's box gives way to a write's words and to a square being marked)
  const cycShown = frameOn && cycles && cyc && !hot && !mark ? cyc : null;
  const pic = (
    <div className="c64s-pic" style={{ width: pw * scale, height: ph * scale }}>
      <canvas ref={cv} width={pw * k} height={ph * k} role="img" aria-label={label} style={{ width: pw * scale, height: ph * scale, imageRendering: rendering }} />
      {cursor && <canvas ref={cc} className="c64-cursor" width={8 * k} height={8 * k} aria-hidden="true"
        style={{ left: (BX + cursor.col * 8) * scale, top: (BY + cursor.row * 8) * scale, width: 8 * scale, height: 8 * scale, imageRendering: rendering }} />}
      {frameOn && <CycleCells cycles={cycles} scale={scale} />}
      {sprites && <SpriteBoxes shows={sprites} scale={scale} pw={pw} ph={ph} />}
      {beam && lines && <CycleStrip lines={lines} scale={scale} ph={ph} />}
      {beam && <RasterLines beam={beam} scale={scale} pw={pw} ph={ph} />}
      {writes && <WriteDots writes={writes} scale={scale} dpr={dpr} pw={pw} ph={ph} />}
      {hot && <WriteTag w={hot} scale={scale} pw={pw} ph={ph} where={hotWhere} click={hotClick} />}
      {aim && <AimLine aim={aim} scale={scale} pw={pw} click={click} use={lines ? lines[aim.line] : false} bare={!!cycShown} />}
      {squares && (squares.length > 0 || mark) && <Squares squares={squares} mark={mark} scale={scale} pw={pw} />}
      {pin && <span className="c64s-pin" aria-hidden="true" style={{ left: (pin.x + 0.5) * scale, top: (pin.y + 0.5) * scale }} />}
      {cycShown && <CycleBox at={cycShown} cycles={cycles!} use={cycLines?.[cycShown.line] ?? null} scale={scale} where={cycWhere} click={cycClick} />}
    </div>
  );
  // (the whole frame: the picture in its place in it, the blanks round it, the cycles' numbers over it and the
  // colours' words under it)
  return frameOn ? <div className="c64s-frame" style={{ padding: `${FRAME_T * scale + FRAME_RULER}px ${FRAME_R * scale}px ${FRAME_B * scale + FRAME_LEGEND}px ${FRAME_L * scale}px` }}>{pic}</div> : pic;
}

export function ScriptScreenPanel({ screen, extended: wantExtended, zoom, mag, size, live, onExtended, onZoom, onMag, onSize, onCopy, onClose, picture = null, frame = 0, keys = null, tools = null, bar = null, cart = null, beam = null, lines: vicLines = null, writes = null, writesOn = true, onWritesOn, writeWhere = null, onWrite = null, raster = false, onRaster, sprites = null, spritesOn = false, onSpritesOn, cycles = null, cyclesOn = false, onCyclesOn, onCycleCode = null, onRasterLine = null, regsAt = null, speed = 1, onSpeed, rate = null, sound = null, onSound, sids = null, media = null, loadsOn = true, onLoadsOn, lanes = ALL_LANES, onLanes, onLoadAddr = null, onLoadMenu = null, backOn = true, onBackOn, onLoadGo = null, resetIdle = false, squares = null, onSquare = null, markReq = 0, toast, edit = null }: ScriptScreenProps) {
  // (a C64's picture is the VIC's: never extended)
  const extended = wantExtended && !picture;
  // the raster beam over the VIC's picture, while the Raster switch is on; debugging, a click on a line runs to it
  const canRaster = !!picture && !!onRaster, shownBeam = canRaster && raster ? beam : null;
  // (the line under the pointer shown with Raster on; debugging, stopped, a click runs to it)
  const hoverOn = !!shownBeam, aimOn = hoverOn && !!onRasterLine, shownLines = shownBeam ? vicLines : null;
  // the VIC's registers at a place of the picture (debugging, stopped): a click opens them, the place marked; they stay
  // as the debugger steps (each stop's), hidden while the C64 runs, and go with the picture
  const regsOn = !!picture && !!regsAt, hasPic = !!picture;
  const [pin, setPin] = useState<{ x: number; y: number; cx: number; cy: number; left: number; right: number } | null>(null);
  useEffect(() => { if (!hasPic) setPin(null); }, [hasPic]);
  const pinAt = pin ? pixelBeam(pin.x, pin.y) : null;
  // (worked out again for each new picture, the debugger's stop: `regsAt` may be a new function each time)
  const regsAtRef = useRef(regsAt);
  regsAtRef.current = regsAt;
  const regs = useMemo(() => (pinAt && regsAtRef.current ? regsAtRef.current(pinAt.line, pinAt.cycle) : null), [pin, regsOn, frame]); // eslint-disable-line react-hooks/exhaustive-deps
  // the writes to the VIC as dots (Raster and Writes on); the one under the pointer said, a click on it going to its
  // instruction
  const shownWrites = shownBeam && writesOn ? writes : null;
  // a box round each sprite the VIC drew (Sprites on, with Raster on or off)
  const canSprites = !!picture && !!onSpritesOn, shownSprites = canSprites && spritesOn ? sprites : null;
  // each cycle of the frame (Cycles on): the whole frame is then shown, the blanks round the picture too, and the
  // cycle under the pointer said
  const canCycles = !!picture && !!onCyclesOn, frameOn = canCycles && cyclesOn, shownCycles = frameOn ? cycles : null;
  const [cyc, setCyc] = useState<CycleAt | null>(null);
  const cycRef = useRef<CycleAt | null>(null);
  const cycTo = (c: CycleAt | null) => { cycRef.current = c; setCyc(o => (o?.line === c?.line && o?.cycle === c?.cycle ? o : c)); };
  useEffect(() => { if (!frameOn) cycTo(null); }, [frameOn]);
  // the timeline of loads under the picture: with a drive or a tape in the run, or its past kept (the time to go back
  // to is clicked in it), and the Loads switch on
  const canLoads = !!picture && !!media && (media.drive || media.tape || media.back != null), shownMedia = canLoads && loadsOn ? media : null;
  // the squares that are watched: marking one (the head's Watch switch), the square under the pointer shown
  const canMark = !!picture && !!onSquare;
  const [marking, setMarking] = useState(false);
  const [mark, setMark] = useState<{ x: number; y: number } | null>(null);
  const markRef = useRef<{ x: number; y: number } | null>(null);
  const markTo = (s: { x: number; y: number } | null) => { markRef.current = s; setMark(o => (o?.x === s?.x && o?.y === s?.y ? o : s)); };
  const markAsked = useRef(markReq);
  useEffect(() => { if (markReq !== markAsked.current) { markAsked.current = markReq; if (canMark) setMarking(true); } }, [markReq, canMark]);
  useEffect(() => { if (!canMark && marking) setMarking(false); if (!marking) markTo(null); }, [canMark, marking]);
  const [hot, setHot] = useState<VicWriteMark | null>(null);
  const hotRef = useRef<VicWriteMark | null>(null);
  const hotTo = (w: VicWriteMark | null) => { hotRef.current = w; setHot(o => (o === w ? o : w)); };
  useEffect(() => { if (!shownWrites) hotTo(null); }, [shownWrites]);
  // (a new frame's writes, as the C64 runs on: the dot under the pointer is the new frame's write at the same place, so
  // that a pointer held still on a dot keeps it, and a click on it goes to its instruction; none there: looked for
  // again as the pointer moves)
  useEffect(() => {
    const h = hotRef.current;
    if (h && shownWrites && !shownWrites.includes(h)) hotTo(shownWrites.find(w => w.reg === h.reg && w.line === h.line && w.cycle === h.cycle && w.before === h.before) ?? null);
  }, [shownWrites]);
  const [aim, setAim] = useState<RasterAim | null>(null);
  /** the aim the pointer last showed: a click runs to that line (a click's own coordinates are whole pixels, the pointer's are not, and may be a line off) */
  const aimRef = useRef<RasterAim | null>(null);
  const aimTo = (a: RasterAim | null) => { aimRef.current = a; setAim(o => (o?.line === a?.line && o?.x === a?.x ? o : a)); };
  useEffect(() => { if (!hoverOn) aimTo(null); }, [hoverOn]);
  /** where the pointer went down (a drag that pans a zoomed screen is no click) */
  const downAt = useRef<{ x: number; y: number } | null>(null);
  /** the raster line under the pointer, and its pixel across; null off the picture */
  /** the write whose dot is under the pointer (the nearest within a few pixels), or null */
  const writeAt = (e: React.MouseEvent): VicWriteMark | null => {
    const pic = body?.querySelector<HTMLElement>('.c64s-pic');
    if (!pic || !picture || !shownWrites?.length) return null;
    const r = pic.getBoundingClientRect(), fx = (e.clientX - r.left) / scale, fy = (e.clientY - r.top) / scale, reach = Math.max(6, 2 * scale);
    let best: VicWriteMark | null = null, bestD = Infinity;
    for (const w of shownWrites) {
      const p = writePoint(w, picture.width, picture.height), dist = Math.hypot(fx - p.x - 0.5, fy - p.y - 0.5) * scale;
      // (this frame's before the frame before's at the same place)
      if (dist <= reach && (dist < bestD || (dist === bestD && best?.before && !w.before))) { best = w; bestD = dist; }
    }
    return best;
  };
  /** the square of the picture under the pointer; null off the picture */
  const squareAt = (e: React.MouseEvent): { x: number; y: number } | null => {
    const pic = body?.querySelector<HTMLElement>('.c64s-pic');
    if (!pic || !picture) return null;
    const r = pic.getBoundingClientRect(), x = (e.clientX - r.left) / scale, y = (e.clientY - r.top) / scale;
    return x < 0 || x >= picture.width || y < 0 || y >= picture.height ? null : screenSquareAt(x, y);
  };
  /** the picture's pixel under the pointer (on the line the aim shows, where it shows one); null off the picture */
  const pixelAt = (e: React.MouseEvent): { x: number; y: number } | null => {
    const pic = body?.querySelector<HTMLElement>('.c64s-pic');
    if (!pic || !picture) return null;
    const r = pic.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / scale), y = Math.floor((e.clientY - r.top) / scale), a = aimRef.current;
    return x < 0 || x >= picture.width || y < 0 || y >= picture.height ? null : { x, y: a ? a.line - VIC_SCREEN.firstLine : y };
  };
  /** the cycle of the frame under the pointer, in the blanks round the picture too; null off the frame */
  const cycleAt = (e: React.MouseEvent): CycleAt | null => {
    const pic = body?.querySelector<HTMLElement>('.c64s-pic');
    if (!pic || !picture) return null;
    const r = pic.getBoundingClientRect(), at = pixelBeam(Math.floor((e.clientX - r.left) / scale), Math.floor((e.clientY - r.top) / scale));
    return at.cycle < 0 || at.cycle > 62 || at.line < 0 || at.line >= FRAME_H ? null : at;
  };
  const aimAt = (e: React.MouseEvent): RasterAim | null => {
    const pic = body?.querySelector<HTMLElement>('.c64s-pic');
    if (!pic || !picture) return null;
    const r = pic.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / scale), y = Math.floor((e.clientY - r.top) / scale);
    return x < 0 || x >= picture.width || y < 0 || y >= picture.height ? null : { line: y + VIC_SCREEN.firstLine, x };
  };
  const [font, setFont] = useState<FontState>({ rom: null, state: null });
  useEffect(() => { let on = true; void charRom().then(r => { if (on) setFont({ rom: r?.found ? r.bytes : null, state: r?.found ? 'rom' : 'none' }); }); return () => { on = false; }; }, []);
  // the room the picture has in the panel
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const room = useRoom(body);

  // the size the screen has: the C64's, or in extended mode as many characters as there is room for (at least 40×25)
  const grid: ScreenSize = useMemo(() => {
    if (!extended || !room.w) return { ...SCREEN_C64 };
    const px = room.dpr / devicePixels(zoom, room.dpr);
    return screenSize({ cols: Math.floor((room.w * px - 2 * BX) / 8), rows: Math.floor((room.h * px - 2 * BY) / 8) });
  }, [extended, zoom, room]);
  useEffect(() => { if (extended && room.w && (grid.cols !== size.cols || grid.rows !== size.rows)) onSize(grid); }, [extended, room.w, grid, size, onSize]);

  // what is drawn: the run's screen, or with none the C64's after a reset (resetIdle), as large as the screen is
  const idle = useMemo(() => (resetIdle && !screen ? resetScreen(grid) : null), [resetIdle, screen, grid]);
  const shown = screen ?? idle;
  const lower = !!shown?.lower;
  const glyphs = useMemo(() => shown?.font ?? (font.rom ? font.rom.subarray(lower ? 0x800 : 0, lower ? 0x1000 : 0x800) : lower ? builtinLower() : builtinFont()), [font.rom, lower, shown?.font]);

  const pw = picture ? picture.width : grid.cols * 8 + 2 * BX, ph = picture ? picture.height : grid.rows * 8 + 2 * BY;
  // CSS pixels to a C64 pixel: in extended mode the size picked (smaller only when 40×25 does not fit); else the zoom
  // picked, or (Fit) as big as the panel has room for
  // (with Cycles on, what is fitted is the whole frame, with its row of numbers and its row of colours)
  const fw = frameOn ? FRAME_W : pw, fh = frameOn ? FRAME_H : ph, fx = frameOn ? FRAME_RULER + FRAME_LEGEND : 0;
  const fit = room.w ? fitScale(room.w, Math.max(1, room.h - fx), fw, fh, room.dpr) : 1;
  const zoomed = !extended && mag > 0;
  const scale = !room.w ? 1 : extended ? Math.min(devicePixels(zoom, room.dpr) / room.dpr, Math.min(room.w / pw, room.h / ph))
    : zoomed ? devicePixels(mag, room.dpr) / room.dpr : fit;

  const border = shown?.border ?? C64_BORDER, background = shown?.background ?? C64_BACKGROUND;
  // the picture, a C64 pixel a pixel: one canvas of its size, painted again as the picture changes (a running C64's:
  // fifty times a second, so nothing is made anew for a frame). `baseN` counts the paintings, for what draws it
  const base = useMemo(() => {
    const cv = document.createElement('canvas');
    cv.width = pw; cv.height = ph;
    return cv;
  }, [pw, ph]);
  const basePaint = useRef<{ of: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData; px32: Uint32Array; n: number } | null>(null);
  const baseN = useMemo(() => {
    let paint = basePaint.current;
    if (!paint || paint.of !== base) {
      // (kept in memory, not on the graphics card: it is written a pixel at a time each frame, and read for a picture
      // of the screen)
      const c = base.getContext('2d', { willReadFrequently: true });
      if (!c) return 0;
      const data = c.createImageData(pw, ph);
      paint = basePaint.current = { of: base, ctx: c, img: data, px32: new Uint32Array(data.data.buffer), n: paint?.n ?? 0 };
    }
    const { ctx, img, px32 } = paint, px = img.data;
    paint.n++;
    // the VIC's picture, a colour a pixel
    if (picture) {
      const from = picture.pixels, n = Math.min(from.length, px32.length);
      for (let i = 0; i < n; i++) px32[i] = C64_RGBA[from[i] & 15];
      ctx.putImageData(img, 0, 0);
      return paint.n;
    }
    const rgb = C64.map(hexRgb), [br, bgc, bb] = rgb[border & 15], bg = rgb[background & 15];
    for (let o = 0; o < px.length; o += 4) { px[o] = br; px[o + 1] = bgc; px[o + 2] = bb; px[o + 3] = 255; }
    for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) {
      const on = !!shown && r < shown.rows && c < shown.cols, k = on ? r * shown!.cols + c : 0;
      const code = on ? shown!.codes[k] : 0x20, fg = rgb[on ? shown!.colors[k] & 15 : C64_TEXT];
      for (let y = 0; y < 8; y++) {
        const bits = glyphs[code * 8 + y] ?? 0, row = (BY + r * 8 + y) * pw + BX + c * 8;
        for (let x = 0; x < 8; x++) {
          const [cr, cg, cb] = (bits >> (7 - x)) & 1 ? fg : bg, o = (row + x) * 4;
          px[o] = cr; px[o + 1] = cg; px[o + 2] = cb;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return paint.n;
  }, [base, shown, glyphs, grid, pw, ph, border, background, picture, frame]); // eslint-disable-line react-hooks/exhaustive-deps

  // the cursor: the character under it inverse, in the cursor's colour, blinking (none on a whole C64's screen)
  const cur = picture ? null : shown ? shown.cursor : { col: 0, row: 0, color: C64_TEXT };
  const cursorGlyph = useMemo(() => {
    if (!cur) return null;
    const cv = document.createElement('canvas');
    cv.width = 8; cv.height = 8;
    const ctx = cv.getContext('2d');
    if (!ctx) return cv;
    const img = ctx.createImageData(8, 8), px = img.data, rgb = C64.map(hexRgb), fg = rgb[cur.color & 15], bg = rgb[background & 15];
    const code = (shown && cur.row < shown.rows && cur.col < shown.cols ? shown.codes[cur.row * shown.cols + cur.col] : 0x20) ^ 0x80;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const [cr, cg, cb] = ((glyphs[code * 8 + y] ?? 0) >> (7 - x)) & 1 ? fg : bg, o = (y * 8 + x) * 4;
      px[o] = cr; px[o + 1] = cg; px[o + 2] = cb; px[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return cv;
  }, [shown, cur?.col, cur?.row, cur?.color, glyphs, background]); // eslint-disable-line react-hooks/exhaustive-deps
  const cursor: CursorPic | null = cur && cursorGlyph && cur.col < grid.cols && cur.row < grid.rows ? { col: cur.col, row: cur.row, glyph: cursorGlyph } : null;

  // zooming keeps the point of the screen under the pointer (or the panel's middle) where it was
  const anchor = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const zoomTo = (m: number, px?: number, py?: number) => {
    const pic = body?.querySelector<HTMLElement>('.c64s-pic');
    if (body && pic) {
      const ax = px ?? body.clientWidth / 2, ay = py ?? body.clientHeight / 2;
      anchor.current = { x: (body.scrollLeft + ax - pic.offsetLeft) / scale, y: (body.scrollTop + ay - pic.offsetTop) / scale, px: ax, py: ay };
    }
    onMag(m);
  };
  useLayoutEffect(() => {
    const a = anchor.current, pic = body?.querySelector<HTMLElement>('.c64s-pic');
    anchor.current = null;
    if (!a || !body || !pic) return;
    body.scrollLeft = a.x * scale + pic.offsetLeft - a.px;
    body.scrollTop = a.y * scale + pic.offsetTop - a.py;
  }, [scale, body]);
  // the zooms in order of size: Fit where it comes, and the whole sizes (in extended mode the size of a C64 pixel)
  const steps = extended ? SCREEN_ZOOMS.map(z => ({ m: z, s: devicePixels(z, room.dpr) / room.dpr }))
    : [{ m: 0, s: fit }, ...SCREEN_MAGS.map(m => ({ m, s: devicePixels(m, room.dpr) / room.dpr }))];
  /** the next zoom up (dir 1) or down (-1) from the size shown now; null at the end */
  const stepFrom = (dir: 1 | -1): number | null => {
    const now = extended ? devicePixels(zoom, room.dpr) / room.dpr : scale;
    const next = steps.filter(o => (dir > 0 ? o.s > now + 1e-6 : o.s < now - 1e-6)).sort((a, b) => dir * (a.s - b.s))[0];
    return next ? next.m : null;
  };
  // Ctrl+wheel over the screen zooms (not the window); a wheel without Ctrl scrolls a zoomed screen
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  const lastWheel = useRef(0);
  wheel.current = e => {
    if (!e.ctrlKey || !body) return;
    e.preventDefault();
    if (!e.deltaY || e.timeStamp - lastWheel.current < 80) return;
    lastWheel.current = e.timeStamp;
    const m = stepFrom(e.deltaY < 0 ? 1 : -1);
    if (m == null) return;
    if (extended) { onZoom(m); return; }
    const r = body.getBoundingClientRect();
    zoomTo(m, e.clientX - r.left, e.clientY - r.top);
  };
  useEffect(() => {
    if (!body) return;
    const f = (e: WheelEvent) => wheel.current(e);
    body.addEventListener('wheel', f, { passive: false });
    return () => body.removeEventListener('wheel', f);
  }, [body]);
  // a zoomed screen bigger than the panel moves with a drag
  const scrolls = zoomed && room.w > 0 && (fw * scale > room.w + 0.5 || fh * scale + fx > room.h + 0.5);
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  // shown large, over the window: as big as the window has room for, until a click or Esc
  const [large, setLarge] = useState(false);
  const [bigBody, setBigBody] = useState<HTMLDivElement | null>(null);
  const bigRoom = useRoom(bigBody);
  const largeBtn = useRef<HTMLButtonElement>(null), bigClose = useRef<HTMLButtonElement>(null);
  const closeLarge = () => { setLarge(false); largeBtn.current?.focus(); };
  useEffect(() => {
    if (!large) return;
    bigClose.current?.focus();
    // Esc puts it back, and only that (not leaving the editor's full screen as well)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setLarge(false); largeBtn.current?.focus(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [large]);

  // a picture of the screen (the head's camera): taken as the screen is when the camera is clicked, saved in the format
  // picked in its menu then
  const [taken, setTaken] = useState<TakenShot | null>(null);
  const takeBtn = useRef<HTMLButtonElement>(null), takeMenu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!taken) return;
    // a click outside or Esc closes the menu; the first format takes the focus
    const close = (e: MouseEvent) => { if (!takeMenu.current?.contains(e.target as Node) && !takeBtn.current?.contains(e.target as Node)) setTaken(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setTaken(null); takeBtn.current?.focus(); } };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc, true);
    takeMenu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc, true); };
  }, [taken]);
  const takeShot = () => {
    if (taken) { setTaken(null); return; }
    const img = base.getContext('2d')?.getImageData(0, 0, base.width, base.height), btn = takeBtn.current;
    if (!img || !btn) return;
    // (the VIC's picture is its colours already; the text screen's is drawn in them)
    const shot: ScreenShot = picture ? { width: picture.width, height: picture.height, pixels: picture.pixels.slice(), ...VIC_CHARS }
      : { width: img.width, height: img.height, pixels: colourIndices(img.data), x: BX, y: BY };
    const r = btn.getBoundingClientRect();
    setTaken({ at: new Date(), shot, rgba: img.data, pics: shotPictures(shot), top: r.bottom + 4, right: Math.max(4, window.innerWidth - r.right) });
  };
  const takeAs = (t: TakenShot): TakeAs[] => {
    const best = t.pics[t.pics.best], mode = t.pics.best === 'mc' ? 'multicolour' : 'hires';
    const kla: TakeAs = { id: 'kla', label: 'Koala Painter picture, multicolour (.kla)', ext: 'kla', pic: t.pics.mc, make: () => writePicture('koala', t.pics.mc.pic) };
    const art: TakeAs = { id: 'art', label: 'Art Studio picture, hires (.art)', ext: 'art', pic: t.pics.hires, make: () => writePicture('art', t.pics.hires.pic) };
    return [
      { id: 'png', label: 'Image as shown here (.png)', ext: 'png', make: () => pngOf({ width: t.shot.width, height: t.shot.height, rgba: t.rgba }) },
      ...(t.pics.best === 'mc' ? [kla, art] : [art, kla]),
      { id: 'bin', label: `Bitmap as raw bytes, ${mode} (.bin)`, ext: 'bin', pic: best, make: () => best.pic.bitmap.slice() },
      { id: 'prg', label: `Bitmap with its load address $${h4(SHOT_LOAD)}, ${mode} (.prg)`, ext: 'prg', pic: best, make: () => makePrg(SHOT_LOAD, best.pic.bitmap) },
      { id: 'asm', label: `Kick Assembler source, .byte rows, ${mode} (.asm)`, ext: 'asm', pic: best, make: () => new TextEncoder().encode(shotSource(shotName(t.at), best.pic)) },
    ];
  };
  const takeTitle = (t: TakenShot, s: TakeAs): string => !s.pic
    ? `The screen as it is shown, the border with it: ${t.shot.width} × ${t.shot.height} pixels, a C64 pixel a pixel (without the raster lines, the dots and the boxes drawn over it)`
    : `The 40 × 25 characters (320 × 200 pixels, the border left out) as a ${s.pic.pic.mc ? 'multicolour' : 'hires'} bitmap${s.id === 'bin' ? ', its 8000 bytes' : s.id === 'prg' ? `, its 8000 bytes loaded at $${h4(SHOT_LOAD)}` : s.id === 'asm' ? ' with its screen matrix' + (s.pic.pic.mc ? ', colour RAM and background' : ' and border') : ''}: ${shotOffText(s.pic.off)}`;
  const saveTaken = async (t: TakenShot, s: TakeAs) => {
    setTaken(null); takeBtn.current?.focus();
    const name = `${shotName(t.at)}.${s.ext}`;
    let bytes: Uint8Array;
    try { bytes = await s.make(); } catch (e) { toast?.(`The picture was not made: ${errorText(e)}`, 'err'); return; }
    const note = s.pic ? takeNote(s.pic) : '';
    const kr = window.kr;
    if (!kr) {
      // (no desktop: the browser's own download)
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes.slice()])); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return;
    }
    try { const r = await kr.saveFile({ name, bytes, title: 'Save the picture of the C64 screen' }); if (r) toast?.(`Saved ${r.path} (${bytes.length} bytes)${note}`, 'ok'); } catch (e) { toast?.(`Save failed: ${errorText(e)}`, 'err'); }
  };

  // the head's Cartridge (spec 13.2h): what is in the whole C64's expansion port, in a menu under its icon (fixed there,
  // as the camera's): attach an image, press its freeze button, detach it; a click outside or Esc closes it
  const [cartAt, setCartAt] = useState<{ top: number; right: number } | null>(null);
  const cartBtn = useRef<HTMLButtonElement>(null), cartMenu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!cartAt) return;
    const close = (e: MouseEvent) => { if (!cartMenu.current?.contains(e.target as Node) && !cartBtn.current?.contains(e.target as Node)) setCartAt(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setCartAt(null); cartBtn.current?.focus(); } };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc, true);
    cartMenu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc, true); };
  }, [cartAt]);
  useEffect(() => { if (!cart) setCartAt(null); }, [cart]);
  const openCart = () => {
    if (cartAt) { setCartAt(null); return; }
    const r = cartBtn.current?.getBoundingClientRect(), head = cartBtn.current?.closest('.c64s-head')?.getBoundingClientRect();
    if (r) setCartAt({ top: Math.max(r.bottom, head?.bottom ?? 0) + 4, right: Math.max(4, window.innerWidth - r.right) });
  };
  const cartDo = (run: () => void) => () => { setCartAt(null); cartBtn.current?.focus(); run(); };

  // the head's Views: the switches of what is shown over the picture and under it, in a box under its icon (fixed there:
  // the head clips what goes past it); a click outside or Esc closes it
  const canLanes = canLoads && !!onLanes, canBack = !!picture && !!media && !!onBackOn;
  const hasViews = canRaster || canSprites || canCycles || canMark || (canLoads && !!onLoadsOn) || canBack;
  const [views, setViews] = useState<{ top: number; right: number } | null>(null);
  const viewsBtn = useRef<HTMLButtonElement>(null), viewsBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!views) return;
    const close = (e: MouseEvent) => { if (!viewsBox.current?.contains(e.target as Node) && !viewsBtn.current?.contains(e.target as Node)) setViews(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setViews(null); viewsBtn.current?.focus(); } };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc, true);
    viewsBox.current?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus();
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc, true); };
  }, [views]);
  useEffect(() => { if (!hasViews) setViews(null); }, [hasViews]);
  // the head's Sound: the whole C64's sound on or off, its volume, the SID that makes it and what is played now, in a
  // box under its icon as Views is; a click outside or Esc closes it
  const hasSound = !!sound && !!onSound;
  const [soundAt, setSoundAt] = useState<{ top: number; right: number } | null>(null);
  const soundBtn = useRef<HTMLButtonElement>(null), soundBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!soundAt) return;
    const close = (e: MouseEvent) => { if (!soundBox.current?.contains(e.target as Node) && !soundBtn.current?.contains(e.target as Node)) setSoundAt(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSoundAt(null); soundBtn.current?.focus(); } };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc, true);
    soundBox.current?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus();
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc, true); };
  }, [soundAt]);
  useEffect(() => { if (!hasSound) setSoundAt(null); }, [hasSound]);
  // (the sound output is opened as the whole C64's screen comes with the sound on, a moment after it is drawn: opening
  // it takes some 65 ms the first time, which the first Continue would else wait for)
  const soundOn = hasSound && sound!.sound;
  useEffect(() => { if (!soundOn) return; const t = window.setTimeout(() => c64Sound.warm(), 300); return () => window.clearTimeout(t); }, [soundOn]);
  const openSound = () => {
    if (soundAt) { setSoundAt(null); return; }
    const r = soundBtn.current?.getBoundingClientRect(), head = soundBtn.current?.closest('.c64s-head')?.getBoundingClientRect();
    if (r) setSoundAt({ top: Math.max(r.bottom, head?.bottom ?? 0) + 4, right: Math.max(4, window.innerWidth - r.right) });
  };
  // (why nothing is heard now, where that is so)
  const soundWhy = !sound?.sound ? 'Sound is off'
    : rate == null ? 'The C64 stands still: it is heard as it runs on in its time (Continue)'
    : speed !== 1 ? `Not heard at ${c64SpeedText(speed)}: the sound is the C64's at its own speed, 100%`
    : null;
  const openViews = () => {
    if (views) { setViews(null); return; }
    // (under the whole head: one too narrow for its parts goes on on a second row, which the box would cover)
    const r = viewsBtn.current?.getBoundingClientRect(), head = viewsBtn.current?.closest('.c64s-head')?.getBoundingClientRect();
    if (r) setViews({ top: Math.max(r.bottom, head?.bottom ?? 0) + 4, right: Math.max(4, window.innerWidth - r.right) });
  };
  // (the icon in the accent's colour while something is drawn over the picture)
  const overOn = (canRaster && raster) || (canSprites && spritesOn) || frameOn || marking;
  const lane = (k: keyof TimelineLanes) => (on: boolean) => onLanes?.({ ...lanes, [k]: on });
  // the CPU speed the C64 goes at now (CPU speed now): in Turbo, and while the computer does not keep up with the speed
  // picked. It is said from 3% off and until it is back within 1.5%, so that a speed about the line does not blink
  const behindRef = useRef(false);
  const rateOff = rate != null && speed !== C64_TURBO ? Math.abs(rate - speed) / speed : 0;
  const behind = rateOff > 0.03 || (behindRef.current && rateOff > 0.015);
  behindRef.current = behind;
  const rateShown = rate != null && (speed === C64_TURBO || behind);

  const lines = useMemo(() => (shown ? screenLines(shown, grid.cols, grid.rows) : []), [shown, grid]);
  const other =!!screen && !live && (screen.cols !== grid.cols || screen.rows !== grid.rows);
  const sizeText = `${grid.cols}×${grid.rows}`;
  const label = `C64 screen, ${grid.cols} by ${grid.rows} characters`;
  return (
    <section className="c64s" aria-label="C64 screen">
      <div className="c64s-head">
        <Icon name="screen" size={14} />
        <span className="c64s-title" title="The script's C64 screen. JavaScript and Python print on it with screen.print(…) (screen.at, screen.color, screen.poke, screen.show …); assembler with JSR $FFD2 (CHROUT, the character in A), $AB1E (a text up to a zero byte at A/Y), $BDCD (the number in A/X) and $FFF0 (PLOT). It is in the memory as on a C64: STA $0400 puts a character on it, STA $D800 colours it, $D020 and $D021 are the border and the background (mem[0x0400] in JavaScript; in extended mode the top left 40×25). A script that runs in the whole C64 shows the C64's own screen">C64 screen</span>
        <span className="pill c64s-size" aria-label="Screen size" title={extended ? `Extended mode: ${sizeText} characters, as many as the panel has room for (never fewer than 40×25). A run gets the size the screen has when it starts` : 'The C64\'s 40 columns and 25 rows'}>{sizeText}</span>
        {live && <span className="pill c64s-live" title="Debugging: the screen as the run has it now">now</span>}
        <span className="grow" />
        {tools}
        {onSpeed && <span className="c64s-spdg">
          {/* (its place is kept while it is not said, so that nothing in the head moves or goes to another row as it
              comes and goes) */}
          <span className={cx('pill c64s-rate', behind && 'behind', !rateShown && 'c64s-rate-idle')} {...(rateShown ? { 'aria-label': 'CPU speed now', title: speed === C64_TURBO ? 'Turbo: the CPU speed the C64 goes at now, against a real C64 (100%)' : `The C64 goes at ${rateText(rate!)} of a real C64's CPU speed now, not the ${c64SpeedText(speed)} picked: the computer does not manage more` } : { 'aria-hidden': true })}>{rateShown ? rateText(rate!) : ''}</span>
          <label className={cx('c64s-spd', speed !== 1 && 'on', behind && 'behind')} title="CPU speed: how fast the C64 goes when it runs on in its time (Continue), the 6510 and with it the whole machine (the VIC, the SID, the CIAs and the disk drive). 100% is a real C64's speed (PAL, 985 248 cycles and 50 frames a second); less is slower, and the picture is then shown as the raster beam draws it; Turbo is as fast as the computer manages. It can be changed while the C64 runs. Step, Over, Out, To cursor and a click on a raster line always run at once, as fast as they can">
            <Icon name="gauge" size={14} />
            <span className="lbl">CPU speed</span>
            <select className={cx('c64s-zoom c64s-speed', speed !== 1 && 'on')} aria-label="CPU speed" value={speed} onChange={e => onSpeed(+e.target.value)}>
              {C64_SPEEDS.map(s => <option key={s} value={s}>{c64SpeedText(s)}</option>)}
            </select>
          </label>
        </span>}
        {marking && <button className="pill c64s-marking" aria-label="Stop marking a square to watch" title="Watch: click a square of the picture (8 × 8 pixels, a character of the screen) and the run stops when the picture in it changes; a click on a square that is watched takes it away. A click here stops marking" onClick={() => setMarking(false)}>
          <Icon name="x" size={10} />Click a square
        </button>}
        <label className={cx('c64s-ext', extended && 'on')} title="Extended mode: the screen gets more columns and rows than the C64's 40×25, as many as the panel has room for at the size of a C64 pixel picked beside it (never fewer than 40×25). Drag the panel's edge for more">
          <input type="checkbox" role="switch" className="switch" aria-label="Extended mode" checked={extended} disabled={!!picture} onChange={e => onExtended(e.target.checked)} />
          <span className="lbl">Extended</span>
        </label>
        {extended
          ? <select className="c64s-zoom" aria-label="Pixel size" value={zoom} onChange={e => onZoom(+e.target.value)} title="How big a C64 pixel is: 1× is the C64's own resolution, a pixel a pixel; a larger one gives bigger letters and fewer of them (Ctrl+wheel over the screen)">
            {SCREEN_ZOOMS.map(z => <option key={z} value={z}>{z}×</option>)}
          </select>
          : <select className="c64s-zoom" aria-label="Zoom" value={mag} onChange={e => zoomTo(+e.target.value)} title="Zoom: Fit makes the screen as big as the panel has room for; 1×–8× make a C64 pixel that many pixels, and a screen bigger than the panel scrolls (drag it, or use the wheel). Ctrl+wheel over the screen zooms at the pointer; Show large (beside) shows it as big as the window">
            <option value={0}>Fit</option>
            {SCREEN_MAGS.map(m => <option key={m} value={m}>{m}×</option>)}
          </select>}
        {cart && <button className="icon-btn c64s-reset-btn" aria-label="Reset the C64" disabled={!cart.canReset} onClick={cart.onReset}
          title={cart.canReset ? `Reset: the C64's reset button. ${cart.now ? `${cart.now} in its expansion port starts anew (its start menu, where it has one)` : 'The KERNAL starts the C64 anew, to READY'}; the 1541 is reset with it. Memory stays as it is, the program still in it, and nothing is typed. To start the program anew, start Debug or the run again`
            : 'Reset: the C64\'s reset button, while a Debug or a run is going on in the whole C64'}><Icon name="reset" size={14} /></button>}
        {cart && <button ref={cartBtn} className={cx('icon-btn c64s-cart-btn', cart.now && 'on')} aria-label="Cartridge" aria-haspopup="menu" aria-expanded={!!cartAt}
          title={cart.now ? `Cartridge: ${cart.now} is in the C64's expansion port${cart.own ? '' : `, attached to Mimir's C64: ${cart.leave ? 'the whole C64 starts from its reset, the program in memory' : 'the whole C64 is taken to READY with it, past its start menu, and the program is started there'}. Its menu detaches it`}${cart.freezer ? ', and presses its freeze button' : ''}` : 'Cartridge: attach a cartridge image (.crt) to Mimir\'s C64, an Action Replay or another freezer, a fast loader, a monitor. The whole C64 is then switched on with it in its expansion port and taken to READY, past the cartridge\'s start menu, where the program is started as before; or the start is left to the cartridge'}
          onClick={openCart}><Icon name="cartridge" size={14} /></button>}
        {edit && <button className="icon-btn c64s-edit-btn" aria-label="Edit the screen" disabled={!!edit.why} onClick={edit.run} title={edit.why ?? edit.title}><Icon name="pencil" size={14} /></button>}
        {hasSound && <button ref={soundBtn} className={cx('icon-btn c64s-sound-btn', sound!.sound && 'on')} aria-label="Sound" aria-haspopup="dialog" aria-expanded={!!soundAt}
          title={`Sound: the C64's SID heard as the whole C64 runs on in its time (Continue) at 100% CPU speed. It is ${sound!.sound ? `on, at volume ${sound!.volume}, as a ${sound!.sid} sounds` : 'off'}. The box has the switch, the volume, the SID's model, how many SIDs the C64 has and what is played now`}
          onClick={openSound}><Icon name={sound!.sound ? 'speaker' : 'speaker-off'} size={14} /></button>}
        {hasViews && <button ref={viewsBtn} className={cx('icon-btn c64s-views-btn', overOn && 'on')} aria-label="Views" aria-haspopup="dialog" aria-expanded={!!views}
          title="Views: what is shown over the picture (Raster, Writes, Cycles, Sprites), a square to watch, and the timeline under it, its lanes each on its own (Disk drive, Disk map, Tape, Memory, Screen history), and Rewind"
          onClick={openViews}><Icon name="sliders" size={14} /></button>}
        <button ref={takeBtn} className={cx('icon-btn c64s-take', taken && 'on')} aria-label="Take a picture of the screen" aria-haspopup="menu" aria-expanded={!!taken}
          title="Take a picture of the screen and save it on the computer: as an image (PNG, the border with it), as a Koala Painter or Art Studio picture, or as a bitmap's bytes or source (the 40 × 25 characters, each 8 × 8 cell in the colours a bitmap cell can have). It is taken as the screen is at the click, while the C64 runs on"
          onClick={takeShot}><Icon name="camera" size={14} /></button>
        <button ref={largeBtn} className="icon-btn" aria-label="Show the screen large" aria-pressed={large} title="Show the screen large: as big as the window has room for, over it (a click or Esc puts it back; a double-click on the screen does the same, but not while debugging stopped in the whole C64, where a click on it shows the VIC's registers there or runs to a raster line). While debugging it shows the run as it goes" onClick={() => setLarge(true)}><Icon name="zoomin" size={14} /></button>
        <button className="icon-btn" aria-label="Copy the screen as text" title="Copy what is on the screen as text" disabled={!shown}
          onClick={() => { if (!shown) return; const l = [...lines]; while (l.length && !l[l.length - 1]) l.pop(); onCopy(l.join('\n'), 'the screen\'s text'); }}><Icon name="copy" size={13} /></button>
        <button className="icon-btn" aria-label="Close the C64 screen" title="Close the C64 screen (what the run printed is kept: open it again to see it)" onClick={onClose}><Icon name="x" size={13} /></button>
      </div>
      {bar && <div className="c64s-bar">{bar}</div>}
      <div className={cx('c64s-body', zoomed && 'zoomed', scrolls && 'pan', keys && 'keys', aimOn && 'aim', regsOn && 'regs', hot && onWrite && 'on-write', marking && 'marking')} ref={setBody}
        {...(keys ? { tabIndex: 0, 'aria-label': 'The C64: keys typed here go to its keyboard', onKeyDown: (e: React.KeyboardEvent) => keys.onKey(e, true), onKeyUp: (e: React.KeyboardEvent) => keys.onKey(e, false), onBlur: keys.onBlur } : {})}
        onPointerDown={e => {
          downAt.current = { x: e.clientX, y: e.clientY };
          if (!scrolls || e.button !== 0 || !body) return;
          pan.current = { x: e.clientX, y: e.clientY, left: body.scrollLeft, top: body.scrollTop };
          body.setPointerCapture(e.pointerId);
          e.preventDefault();
        }}
        onPointerMove={e => {
          const p = pan.current;
          if (p && body) { body.scrollLeft = p.left - (e.clientX - p.x); body.scrollTop = p.top - (e.clientY - p.y); }
          if (marking) { markTo(squareAt(e)); return; }
          if (frameOn) cycTo(cycleAt(e));
          if (hoverOn) { const w = writeAt(e); hotTo(w); aimTo(w ? null : aimAt(e)); }
        }}
        onPointerLeave={() => { aimTo(null); hotTo(null); markTo(null); cycTo(null); }}
        onPointerUp={() => { pan.current = null; }} onPointerCancel={() => { pan.current = null; }}
        onClick={e => {
          // (one click, not a drag that panned: the second of a double click does nothing more)
          const d = downAt.current;
          if (e.detail > 1 || (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4)) return;
          // (a square is being marked: the one under the pointer, and the switch is off again)
          if (marking) { const s = markRef.current ?? squareAt(e); if (s && onSquare) { onSquare(s); setMarking(false); } return; }
          // (on a write's dot: its instruction in the code)
          const w = hotRef.current;
          if (w && onWrite) { onWrite(w.at, w); return; }
          // (Ctrl+click on a cycle: the instruction that ran in it, in the code)
          if (frameOn && (e.ctrlKey || e.metaKey)) {
            const c = cycRef.current ?? cycleAt(e), say = c && shownCycles ? cycleSay(shownCycles, c.line, c.cycle) : null;
            if (say?.here != null && onCycleCode) onCycleCode(say.here, `line ${say.line}, cycle ${say.cycle}${say.before ? ' of the frame before' : ''}`);
            return;
          }
          // (on to the line: a click, or Shift+click where a click shows the VIC's registers)
          if (aimOn && (e.shiftKey || !regsOn)) { const a = aimRef.current ?? aimAt(e); if (a) onRasterLine!(a.line); return; }
          // (the VIC's registers there)
          if (regsOn) { const p = pixelAt(e), r = body?.getBoundingClientRect(); if (p && r) setPin({ ...p, cx: e.clientX, cy: e.clientY, left: r.left, right: r.right }); }
        }}
        onDoubleClick={() => { if (!aimOn && !regsOn && !marking) setLarge(true); }}>
        <Picture base={base} n={baseN} cursor={cursor} scale={scale} dpr={room.dpr} label={label} beam={shownBeam} lines={shownLines} aim={hoverOn ? aim : null} click={aimOn ? (regsOn ? 'Shift+click' : 'Click') : ''} pin={regs ? pin : null}
          writes={shownWrites} hot={shownWrites ? hot : null} hotWhere={hot && writeWhere ? writeWhere(hot.at) : null} hotClick={!!onWrite} sprites={shownSprites} squares={canMark ? squares ?? [] : null} mark={marking ? mark : null}
          frameOn={frameOn} cycles={shownCycles} cyc={cyc} cycLines={frameOn ? vicLines : null} cycWhere={writeWhere} cycClick={!!onCycleCode} />
      </div>
      {regs && pin && <VicRegsBox regs={regs} anchor={{ x: pin.cx, y: pin.cy, left: pin.left, right: pin.right }} where={writeWhere} onWrite={onWrite} onRunTo={onRasterLine} onClose={() => setPin(null)} />}
      {shownMedia && <LoadTimeline t={shownMedia} lanes={lanes} onAddr={onLoadAddr} onMenu={onLoadMenu} onGo={onLoadGo} />}
      <pre className="sr-only" aria-label="Text on the C64 screen">{lines.join('\n')}</pre>
      {keys && (more => <p className="c64s-note c64s-keys"><span className="c64s-line">{keys.hint}</span>{more && <HelpTip label="How the C64 screen is used here" align="right">{more}</HelpTip>}</p>)([keys.more,
        regsOn ? 'A click on the picture shows the VIC\'s registers as they were there, as the beam drew that place.' : '',
        aimOn ? `With Raster on, ${regsOn ? 'Shift+click' : 'a click'} on a line of the picture runs on to that raster line, fast (a breakpoint stops it first).` : '',
        shownLines ? 'The bars at its left edge are the cycles the VIC takes of each line (red: a bad line, cyan: sprites); point at a line for its numbers and what the VIC shows on it.' : '',
        shownWrites ? 'The dots are the program\'s writes to the VIC, where the beam was: point at one for the write, click it for its instruction.' : '',
        frameOn ? `With Cycles on, the whole frame is shown, each cycle in the colour of what the CPU did in it (green the main program, amber an IRQ's routine, purple an NMI's, red stopped for a bad line, cyan stopped for the sprites, white an interrupt taken): point at a cycle for what the CPU and the VIC did in it${onCycleCode ? ', Ctrl+click it for its instruction in the code' : ''}.` : ''].filter(Boolean).join(' '))}
      {/* (the Assembler's, its screen after a reset: no line of how to print on it, only the letters' note) */}
      {!screen && resetIdle ? (font.state === 'none' ? <p className="c64s-note">The letters are Mimir's own: VICE's character ROM was not found (Settings → Toolchain → VICE).</p> : null)
        : !screen ? <p className="c64s-note">Nothing printed yet. In JavaScript or Python: <code>screen.print("HELLO")</code>; in assembler: <code>lda #'H'</code> <code>jsr $ffd2</code>, or a screen code into <code>$0400</code> and its colour into <code>$d800</code>, as on a C64.{font.state === 'none' ? ' The letters are Mimir\'s own: VICE\'s character ROM was not found (Settings → Toolchain → VICE).' : ''}</p>
        : other ? <p className="c64s-note">Printed on {screen.cols}×{screen.rows}{screen.c64 ? ' (the whole C64\'s screen)' : ''}: shown from its top left. The next run gets {sizeText}.</p>
        : font.state === 'none' && !screen.font ? <p className="c64s-note">The letters are Mimir's own, without the graphics: VICE's character ROM was not found (Settings → Toolchain → VICE).</p> : null}
      {large && createPortal(
        <div className="c64s-large" role="dialog" aria-modal="true" aria-label="The C64 screen, large">
          <div className="c64s-large-head">
            {/* the way back at the left: at the right it stood under the window's own close button, one slip from
                closing Mimir */}
            <button ref={bigClose} className="btn small c64s-large-back" aria-label="Close the large screen" title="Put the screen back beside the code (Esc, or a click on the screen)" onClick={closeLarge}><Icon name="left" size={13} />Back</button>
            <Icon name="screen" size={14} /><span className="c64s-title">C64 screen</span>
            <span className="pill c64s-size">{sizeText}</span>
            {live && <span className="pill c64s-live">now</span>}
            <span className="grow" />
            <span className="c64s-large-hint">A click or Esc puts it back</span>
          </div>
          <div className="c64s-large-body" ref={setBigBody} onClick={closeLarge}>
            {bigRoom.w > 0 && <Picture base={base} n={baseN} cursor={cursor} scale={fitScale(bigRoom.w, Math.max(1, bigRoom.h - fx), fw, fh, bigRoom.dpr)} dpr={bigRoom.dpr} label={`${label}, large`} beam={shownBeam} lines={shownLines} writes={shownWrites} sprites={shownSprites} squares={canMark ? squares ?? [] : null} frameOn={frameOn} cycles={shownCycles} />}
          </div>
        </div>,
        document.body,
      )}
      {taken && createPortal(
        <div ref={takeMenu} className="gfxv-menu c64s-take-menu" role="menu" aria-label="Save the picture of the screen as" style={{ top: taken.top, right: taken.right }}>
          <div className="c64s-take-head" role="presentation">Taken at {taken.at.toLocaleTimeString('sv-SE')}: save it as</div>
          {takeAs(taken).map(s => <button key={s.id} role="menuitem" title={takeTitle(taken, s)} onClick={() => void saveTaken(taken, s)}>
            {s.label}{s.pic && s.pic.off > 0 && <span className="c64s-take-off">{s.pic.off.toLocaleString('en-US')} pixels differ</span>}
          </button>)}
        </div>,
        document.body,
      )}
      {cart && cartAt && createPortal(
        <div ref={cartMenu} className="gfxv-menu c64s-take-menu c64s-cart-menu" role="menu" aria-label="Cartridge in the expansion port" style={{ top: cartAt.top, right: cartAt.right }}>
          <div className="c64s-take-head c64s-cart-head" role="presentation">Expansion port: {cart.now ? <b className="c64s-cart-now">{cart.now}</b> : 'empty'}</div>
          {cart.freezer && <button role="menuitem" disabled={!cart.canFreeze} onClick={cartDo(cart.onFreeze)}
            title={cart.canFreeze ? 'Press the cartridge\'s freeze button: the CPU takes its NMI after the instruction it is in, and the cartridge has the machine from there (its freezer\'s menu)' : 'The freeze button works while the whole C64 runs with the cartridge in it, and not while it is frozen already'}>Freeze: press its button</button>}
          {!cart.fixed && <button role="menuitem" onClick={cartDo(cart.onAttach)} title="Pick a cartridge image (.crt): the whole C64 is switched on with it in its expansion port. A Debug or a run going on in the whole C64 starts anew with it">{cart.now ? 'Attach another cartridge… (.crt)' : 'Attach a cartridge… (.crt)'}</button>}
          {!cart.fixed && !cart.now && cart.last && <button role="menuitem" onClick={cartDo(cart.onAgain)} title="The cartridge detached last, in the port again">Attach {cart.last} again</button>}
          {!cart.fixed && cart.now && <button role="menuitem" onClick={cartDo(cart.onDetach)} title="Take the cartridge out: the C64 starts the program with nothing in its expansion port. A Debug or a run going on in the whole C64 starts anew without it">Detach it</button>}
          {!cart.fixed && <button role="menuitemcheckbox" aria-checked={!cart.leave} className={cx('c64s-cart-start', !cart.leave && 'on')} onClick={cartDo(() => cart.onLeave(!cart.leave))}
            title={`Ticked: Mimir takes the C64 to READY with the cartridge, past the cartridge's start menu (it presses the key that leaves the menu: F3, Normal reset, of an Action Replay; F7, Exit, of a Super Snapshot), and starts the program there as with nothing in the port: RUN or SYS typed, or its file loaded. Not ticked: the start is left to the cartridge. The C64 starts from the cartridge's reset with the program in memory and nothing is typed, for the cartridge's own menu (its fast loader, its utilities). A Debug or a run going on in the whole C64 starts anew`}><span className="c64s-cart-tick" aria-hidden="true">{cart.leave ? '' : '✓'}</span>Start the program at READY</button>}
          {cart.fixed && <div className="c64s-take-head c64s-cart-fixed" role="note">{cart.fixed}</div>}
        </div>,
        document.body,
      )}
      {soundAt && hasSound && createPortal(
        <div ref={soundBox} className="c64s-views c64s-sound" role="dialog" aria-label="Sound" style={{ top: soundAt.top, right: soundAt.right, maxHeight: `calc(100vh - ${soundAt.top + 8}px)` }}>
          <ViewSwitch cls="c64s-snd" label="Sound" word="Sound" note="The SID heard as the whole C64 runs on in its time, at 100% CPU speed" on={sound!.sound} set={on => onSound!({ sound: on })}
            title="Sound: the program's writes to the SID ($D400-$D418) made the sound they make on a C64: the three voices with their waveforms and envelopes, the filter, and samples played through the volume register. It is heard while the whole C64 runs on in its time (Continue) at 100% CPU speed; stepped, slower, faster and in Turbo it is silent. Off, no sound is made, which takes no time at all; on, a second of sound takes some 15 ms to make" />
          <label className={cx('c64s-vol', !sound!.sound && 'c64s-view-dim')} title="Volume: how loud the C64's sound is played, 0 to 100">
            <span className="lbl">Volume</span>
            <input type="range" aria-label="Volume" min={0} max={100} step={5} value={sound!.volume} disabled={!sound!.sound} onChange={e => onSound!({ volume: +e.target.value })} />
            <span className="c64s-vol-n">{sound!.volume}</span>
          </label>
          <div className={cx('c64s-sid', !sound!.sound && 'c64s-view-dim')}>
            <span className="lbl">SID</span>
            <div className="c64s-sid-pick" role="radiogroup" aria-label="SID model">
              {SID_MODELS.map(m => <button key={m} type="button" role="radio" aria-checked={sound!.sid === m} className={cx(sound!.sid === m && 'on')} disabled={!sound!.sound} title={SID_NOTE[m]} onClick={() => onSound!({ sid: m })}>{m}</button>)}
            </div>
            <span className="c64s-view-note">{SID_NOTE[sound!.sid]}</span>
          </div>
          <div className="c64s-sid">
            <span className="lbl">SIDs</span>
            <select className="c64s-zoom" aria-label="SIDs in the C64" value={String(sound!.sids)} onChange={e => { const v = e.target.value; onSound!({ sids: sidsPick(/^\d/.test(v) ? +v : v) }); }}
              title="Which SIDs Mimir's C64 has. As its music says: a second (and a third) one where the program plays a tune for them, a .sid file whose header says so or a song of SidTracker's; else the one a C64 has. Picked here, the C64 has that whatever its music is for: One is how a tune for two sounds in most C64s, and a second one can be where a stereo cartridge or a changed C64 has it. It holds from the next start of Debug or Run">
              <option value="music">As its music says</option>
              <option value="one">One, at $D400</option>
              {SECOND_SIDS.map(s => <option key={s.at} value={s.at}>{`Two, the second at $${h4(s.at).toUpperCase()}${s.what ? ` (${s.what})` : ''}`}</option>)}
            </select>
            {sids && <span className="c64s-view-note" role="note">{sidsSay(sids, sound!.sids)}</span>}
          </div>
          <SoundMeter why={soundWhy} />
        </div>,
        document.body,
      )}
      {views && createPortal(
        <div ref={viewsBox} className="c64s-views" role="dialog" aria-label="Views" style={{ top: views.top, right: views.right, maxHeight: `calc(100vh - ${views.top + 8}px)` }}>
          {(canRaster || canSprites || canMark) && <div className="c64s-views-head" role="presentation">Over the picture</div>}
          {canRaster && <ViewSwitch cls="c64s-rast" label="Raster view" word="Raster" note="The raster beam's line, the raster IRQ's line, the cycles the VIC takes of each line" on={raster} set={onRaster!}
            title="Raster view: a line over the picture where the VIC's raster beam is now, on the line $D012 reads (its ninth bit is bit 7 of $D011), the cycle it has got to marked on it; and an amber line where the raster interrupt comes, on the line written to $D012 (and bit 7 of $D011), faint while $D01A does not enable it. The bars at the picture's left edge are the cycles the VIC takes of each line (red: a bad line's character fetches, cyan: sprites; 63 cycles across), and the line under the pointer says its numbers. Stopped, the picture above the beam's line and left of its mark is this frame's; running, it is the last frame drawn whole and the line is where the beam was as it was shown" />}
          {canRaster && onWritesOn && <ViewSwitch cls="c64s-wrt" sub dim={!raster} label="Register writes" word="Writes" note="A dot for each write to the VIC, where the beam was (with Raster)" on={writesOn} set={onWritesOn}
            title="Writes (with Raster on): a dot over the picture for each write the program made to the VIC's registers in the frame, where the raster beam was as it was made (the picture shows it from that line and cycle on): yellow $D011 and $D016, green $D018 and the VIC's bank ($DD00), pink the colours, cyan the sprites, amber the raster interrupt's ($D012, $D019, $D01A). Point at a dot for the write and the instruction that made it; a click on it shows that instruction in the code" />}
          {canCycles && <ViewSwitch cls="c64s-cycv" label="Cycle view" word="Cycles" note="Raster time: what the CPU and the VIC do in each cycle of each line" on={cyclesOn} set={onCyclesOn!}
            title="Cycles (raster time): the whole frame is shown, the blanks round the picture too, 312 raster lines of 63 cycles, and each cycle (eight pixels wide where the beam was in it) has the colour of what the CPU did in it: green the main program, amber an IRQ's routine, purple an NMI's, red the CPU stopped for a bad line's fetches, cyan stopped for the sprites', white an interrupt being taken. Every other instruction is a little stronger, so that each one's cycles are seen, and a write stronger still. Point at a cycle for what happened in it, as the VIC's timing chart has it: the instruction and which of its cycles it is, what the VIC read in the cycle's first half (a character's or the bitmap's byte, a sprite's pointer or bytes, the refresh) and in its second (the screen's byte on a bad line, a sprite's bytes, or the CPU's), what its counters and flip-flops did (VC, VCBASE, RC, the borders, the sprites' DMA), and BA. Ctrl+click goes to the instruction in the code. Stopped, the cycles before the raster beam are this frame's and the faint ones from it on the frame before's. The cycles are kept while this is on, from the next instruction on; a run in Turbo is some slower with it" />}
          {canSprites && <ViewSwitch cls="c64s-spr" label="Sprite view" word="Sprites" note="A box round each sprite drawn, its number in a corner" on={spritesOn} set={onSpritesOn!}
            title="Sprites: a box round each sprite the VIC drew in the frame, where its rows were drawn, in a colour of its own number's and the number (0-7) in its top left corner. A sprite used again further down the screen (a multiplexer) has a box each time; one moved sideways on its way down a box as wide as all of its rows; one in a border the VIC does not open is hidden there, its box shown. Stopped, the picture above the raster beam is this frame's and below it as the VIC's registers are now" />}
          {canMark && <ViewSwitch cls="c64s-mark" label="Mark a square to watch" word="Watch a square" note="Click a square of the picture: the run stops when it changes" on={marking} set={on => { setMarking(on); if (on) setViews(null); }}
            title="Watch a square of the screen: a breakpoint on the picture. Turn it on and click a square of the picture (8 × 8 pixels, a character of the screen): the run then stops when the picture in it changes, after the instruction that writes a byte it is drawn from (the screen's byte, its colour, the character's picture or the bitmap), so the code that draws it is found: the digit of the lives, the score, the energy. A click on a square that is watched takes it away. The list of breakpoints (Ctrl+Alt+B) has the squares: there one is named, switched off, or set to stop as the frame ends in which its picture changed" />}
          {((canLoads && onLoadsOn) || canBack) && <div className="c64s-views-head" role="presentation">Under the picture</div>}
          {canLoads && onLoadsOn && <ViewSwitch cls="c64s-lds" label="Timeline" word="Timeline" note={media!.drive || media!.tape ? 'What the disk drive and the datasette did, on the run\'s time' : 'The run\'s time, to go back in'} on={loadsOn} set={onLoadsOn}
            title="Timeline: under the picture, what the disk drive and the datasette did since the run started, on the C64's time: the KERNAL's LOAD, SAVE and OPEN calls, and the lanes switched on under it. Point at it for what happened then; the wheel zooms, a drag moves it, a double click shows the whole run; with Rewind on a click sets the C64 back to that time" />}
          {canLanes && media!.drive && <ViewSwitch cls="c64s-lane-disk" sub dim={!loadsOn} label="Disk drive" word="Disk drive" note="Drive 8: motor, LED, head, the sectors read, what its CPU ran" on={lanes.disk} set={lane('disk')}
            title="Disk drive: drive 8's lanes of the timeline: its motor (blue), its LED (red), the track its head is on (yellow), the sectors it read in their file's colour, the bytes read and the bus's talk; and under it what the drive's CPU ran (its own code, the DOS's disk controller, the serial bus, the rest of the DOS, its idle loop), a click on its own code showing that code" />}
          {canLanes && media!.drive && <ViewSwitch cls="c64s-lane-map" sub dim={!loadsOn} label="Disk map" word="Disk map" note="The disk's tracks and sectors: which were read, and when" on={lanes.map} set={lane('map')}
            title="Disk map: under the timeline, the disk in drive 8 as a grid of its tracks and sectors, which the drive read and in which order (by file or by order); a click on a sector shows its read in the timeline" />}
          {canLanes && media!.tape && <ViewSwitch cls="c64s-lane-tape" sub dim={!loadsOn} label="Tape" word="Tape" note="The datasette: motor, the pulses heard, the tape's files" on={lanes.tape} set={lane('tape')}
            title="Tape: the datasette's lane of the timeline: its motor, the pulses the C64 heard, the stretches of tape in the colour of the file they are in, and where the tape stands" />}
          {canLanes && (media!.drive || media!.tape) && <ViewSwitch cls="c64s-lane-mem" sub dim={!loadsOn} label="Memory" word="Memory" note="Where the bytes the loads brought were written" on={lanes.mem} set={lane('mem')}
            title="Memory: the timeline's lane of the memory written with the bytes the drive or the tape brought (a fast loader's too), in the colour of their file; a click on it shows that memory" />}
          {canLanes && <ViewSwitch cls="c64s-lane-shots" sub dim={!loadsOn} label="Screen history" word="Screen history" note="The screen a picture a second; the pointer shows it bigger" on={lanes.shots} set={lane('shots')}
            title="Screen history: the timeline's lane of the C64's screen, a picture a second of the run (fewer as the run gets long); the pointer over the timeline shows the screen as it was then, bigger" />}
          {canBack && <ViewSwitch cls="c64s-back" label="Going back in time" word="Rewind" dim={canLoads && !!onLoadsOn && !loadsOn} note="The run's past kept: a click in the timeline sets the C64 back" on={backOn} set={onBackOn!}
            title="Rewind (with the timeline on): the run's past is kept, so that a click in the timeline under the picture sets the whole C64 back to that time: its CPU, memory and screen, the disk drive in the middle of what it was loading, the tape where it stood. What was recorded after that time stays (dimmed) and can be gone forward to again, until a key is pressed or something else is done to the C64. It takes memory (128 MB at the most) and a little time twice a second of the C64's: turn it off on a slow computer" />}
        </div>,
        document.body,
      )}
    </section>
  );
}
