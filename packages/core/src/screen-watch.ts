/* =====================================================================
 * Squares of the C64's screen that are watched (spec 13.2g): a breakpoint on the picture. A square is 8 × 8 pixels of
 * the picture the whole C64's VIC draws (VIC_SCREEN), marked on the C64 screen, and the run stops when the picture in
 * it changes: the way to the code that draws something seen on the screen, the digit of the lives or the bar of the
 * energy, when nothing is known of where it is kept in memory.
 *
 * How the code is found. The VIC that draws the picture (VicBeam) tells, as it reads them, which bytes of memory the
 * square's pixels are drawn from: the screen's byte of the character there, its nybble of colour RAM, and the rows of
 * that character's picture (or the bitmap's bytes), where the program has them in that frame and on those raster lines,
 * a split screen and a character set of its own taken as they are. Those bytes are followed: an instruction that leaves
 * another value in one of them is the one that draws, and a square that stops at the write ('write') stops the run
 * after it, as a watchpoint on a change does (watchpoints.ts), with the program still in the routine that prints.
 *
 * The picture itself is the judge. As each frame ends the square's 64 pixels are held against those of the frame
 * before: a square that stops when drawn ('drawn') stops there, and says which of its bytes were written since and by
 * which instructions; and a square that stops at the write stops there too when the picture changed with none of its
 * bytes written (a sprite over it, a register of the VIC's, the screen scrolled), so that no change of the picture goes
 * by unseen. One that is watched only ('none'), or switched off, is followed and counted, and never stops.
 *
 * It is the machine's own (AsmC64.screens), so that it goes back in time with the machine: its counts, the pixels of
 * the frame before, the values of the bytes.
 * ===================================================================== */
import type { VicProbe } from './c64/vic-beam';
import { VIC_SCREEN, type VicSpriteShow } from './c64/vicscreen';
import { h2, h4 } from './util/hex';
import type { Addr, ScreenStop } from './types';

/** a square's side in pixels */
export const SCREEN_SQUARE = 8;
export type ScreenOn = ScreenStop['on'];
/** what of a square stops the run, in the order a list shows them */
export const SCREEN_ONS: readonly ScreenOn[] = ['write', 'drawn', 'none'];
/** the squares a project may have */
export const SCREEN_STOPS_MAX = 64;

/** the display window's first pixel in the picture, as a screen of 40 columns and 25 rows with no scroll has it */
const WIN_X = 32, WIN_Y = 51 - VIC_SCREEN.firstLine;

/** the key of a square in Project.breakInfo */
export const screenKey = (s: Pick<ScreenStop, 'x' | 'y'>): string => `s${s.x}-${s.y}`;

/** The square a pixel of the picture is in: one of the screen's characters where it is in the display window, and the
 *  same grid on into the border (kept inside the picture at its edges). */
export function screenSquareAt(px: number, py: number): { x: number; y: number } {
  const oy = WIN_Y % SCREEN_SQUARE;
  const x = Math.floor(px / SCREEN_SQUARE) * SCREEN_SQUARE, y = Math.floor((py - oy) / SCREEN_SQUARE) * SCREEN_SQUARE + oy;
  return { x: Math.max(0, Math.min(VIC_SCREEN.width - SCREEN_SQUARE, x)), y: Math.max(0, Math.min(VIC_SCREEN.height - SCREEN_SQUARE, y)) };
}

/** the character of a screen of 40 × 25 a square is (null: it is in the border, or not on the characters' grid) */
export function screenCell(s: Pick<ScreenStop, 'x' | 'y'>): { col: number; row: number } | null {
  const dx = s.x - WIN_X, dy = s.y - WIN_Y;
  if (dx < 0 || dy < 0 || dx % SCREEN_SQUARE || dy % SCREEN_SQUARE) return null;
  const col = dx / SCREEN_SQUARE, row = dy / SCREEN_SQUARE;
  return col < 40 && row < 25 ? { col, row } : null;
}

/** a square's place in words: `column 39, row 0`, or in the border `pixel 8, 3 of the picture (the border)` */
export function screenSquareText(s: Pick<ScreenStop, 'x' | 'y'>): string {
  const c = screenCell(s);
  return c ? `column ${c.col}, row ${c.row}` : `pixel ${s.x}, ${s.y} of the picture (the border)`;
}

/** what of a square stops the run, as a list's choice has it */
export const screenOnText = (on: ScreenOn): string => (on === 'write' ? 'at the write' : on === 'drawn' ? 'when drawn' : 'never (watched)');
/** the same as a sentence's end: `Mimir's Debug stops …` */
export const screenOnSentence = (on: ScreenOn): string => (on === 'write' ? 'after the instruction that writes a byte the picture in it is drawn from (its character, its colour, the character\'s picture or the bitmap), and as a frame ends when the picture changed with none of them written'
  : on === 'drawn' ? 'as the frame ends in which the picture in it changed' : 'never: it is watched only');

const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

/** Squares as a project keeps them: whole pixels inside the picture, one for each place, sorted by row then column
 *  (what is none is left out). */
export function tidyScreenStops(list: readonly ScreenStop[] | null | undefined): ScreenStop[] {
  const out = new Map<string, ScreenStop>();
  for (const s of list ?? []) {
    if (!s || !whole(s.x) || !whole(s.y) || s.x < 0 || s.y < 0 || s.x > VIC_SCREEN.width - SCREEN_SQUARE || s.y > VIC_SCREEN.height - SCREEN_SQUARE) continue;
    if (!SCREEN_ONS.includes(s.on) || out.size >= SCREEN_STOPS_MAX) continue;
    out.set(screenKey(s), { x: s.x, y: s.y, on: s.on });
  }
  return [...out.values()].sort((a, b) => a.y - b.y || a.x - b.x);
}

/** `list` with the square at `at` put in as `on`, changed to it, or (there as it is) taken away */
export function toggleScreenStop(list: readonly ScreenStop[], at: Pick<ScreenStop, 'x' | 'y'>, on: ScreenOn): ScreenStop[] {
  const key = screenKey(at), had = list.find(s => screenKey(s) === key), rest = list.filter(s => screenKey(s) !== key);
  return tidyScreenStops(had?.on === on ? rest : [...rest, { x: at.x, y: at.y, on }]);
}

/** what a byte a square is drawn from is: the screen's byte of its character, that character's colour, a row of the
 *  character's picture, a byte of the bitmap */
export type ScreenSourceKind = 'char' | 'colour' | 'glyph' | 'bitmap';
/** a byte a square is drawn from: its address (colour RAM's at $D800-$DBE7) and its value now */
export interface ScreenSource { kind: ScreenSourceKind; at: Addr; value: number }
/** a write that changed a byte a square is drawn from: by the instruction at `by` (the listing's address) */
export interface ScreenWrite { kind: ScreenSourceKind; at: Addr; by: Addr; old: number; value: number }

/** Why a square stopped the run: after the instruction that changed one of its bytes ('write'; `writes` has that
 *  one), or as a frame ended with its picture changed ('drawn'; `writes` the changes of its bytes since the frame
 *  before the last, the newest last, and `sprites` the numbers of the sprites drawn over it). */
export interface ScreenHit { key: string; stop: ScreenStop; how: 'write' | 'drawn'; writes: ScreenWrite[]; sprites: number[] }

/** What a run saw of a square: the frames its picture changed in, the writes that changed a byte it is drawn from, the
 *  times it stopped the run, and the last of those writes */
export interface ScreenSeen { changes: number; writes: number; hits: number; last: ScreenWrite | null }

const SOURCE_TEXT: Record<ScreenSourceKind, string> = { char: 'the screen\'s byte of its character', colour: 'the colour of its character', glyph: 'a row of its character\'s picture', bitmap: 'a byte of its bitmap' };
/** a kind of byte in words, as a square has it: `the screen's byte of its character` */
export const screenSourceText = (k: ScreenSourceKind): string => SOURCE_TEXT[k];

/** A stop in a sentence, `nameOf` an address in words (`sub_0840+5 ($0845)`). */
export function screenHitText(h: ScreenHit, nameOf: (a: Addr) => string): string {
  const where = `the square at ${screenSquareText(h.stop)}`;
  const one = (w: ScreenWrite) => `$${h4(w.at)} (${SOURCE_TEXT[w.kind]}) by ${nameOf(w.by)}, $${h2(w.old)} to $${h2(w.value)}`;
  if (h.how === 'write') {
    const w = h.writes[0];
    return `Stopped after ${nameOf(w.by)} wrote $${h2(w.value)} to $${h4(w.at)}, ${SOURCE_TEXT[w.kind]} in ${where}: it was $${h2(w.old)}`;
  }
  const said = h.writes.slice(-3).map(one), more = h.writes.length - said.length;
  const why = said.length ? `Written since the frame before: ${said.join('; ')}${more > 0 ? ` (and ${more} more)` : ''}`
    : `None of the bytes it is drawn from was written: ${h.sprites.length ? `sprite${h.sprites.length > 1 ? 's' : ''} ${h.sprites.join(', ')} ${h.sprites.length > 1 ? 'are' : 'is'} drawn over it` : 'a register of the VIC\'s, a sprite or the screen\'s scroll changed it'}`;
  return `Stopped as the frame ended: the picture changed in ${where}. ${why}`;
}

/** a byte followed for a square: what it is, its value as it was last looked at, the frame the VIC read it in last */
interface Src { kind: ScreenSourceKind; v: number; frame: number }
interface Area {
  key: string; stop: ScreenStop;
  /** it stops the run (not switched off, not watched only) */
  live: boolean;
  /** the bytes it is drawn from, by place: an address of the 64 KB, colour RAM's nybbles from COLOUR on */
  src: Map<number, Src>;
  /** its pixels in the last frame drawn whole (null: none yet) */
  pix: Uint8Array | null;
  /** the frame a write of its stopped the run in (the change of the picture that write makes is told already) */
  told: number;
  /** the changes of its bytes not yet seen in the picture, each with the frame it was made in */
  wrote: { w: ScreenWrite; frame: number }[];
}
/** a square's 64 pixels of a picture (VIC_SCREEN) */
function cut(pixels: Uint8Array, s: Pick<ScreenStop, 'x' | 'y'>): Uint8Array {
  const out = new Uint8Array(SCREEN_SQUARE * SCREEN_SQUARE);
  for (let r = 0; r < SCREEN_SQUARE; r++) { const o = (s.y + r) * VIC_SCREEN.width + s.x; out.set(pixels.subarray(o, o + SCREEN_SQUARE), r * SCREEN_SQUARE); }
  return out;
}
/** colour RAM's first nybble among the places of bytes */
const COLOUR = 0x10000;
/** the writes kept for one square between two changes of its picture */
const WROTE_MAX = 16;

/**
 * The squares of one whole C64, followed through its run. The machine tells it what happened: the VIC what it reads
 * (it is the VIC's probe: `lines`, read), the machine each instruction that wrote memory (after) and each frame drawn
 * whole (frameDone). A stop is left in `hit` for the run to find after the instruction (takeHit).
 */
export class ScreenWatch implements VicProbe {
  readonly lines = new Uint8Array(312);
  private areas: Area[] = [];
  /** the frames drawn whole so far */
  private frame = 0;
  /** the first stop met and not taken yet */
  hit: ScreenHit | null = null;
  /** what the run saw of each square, by its key */
  readonly seen = new Map<string, ScreenSeen>();

  /** `mem`: the C64's RAM (64 KB) and its colour RAM, as they are when they are looked at */
  constructor(private readonly mem: { ram: Uint8Array; color: ArrayLike<number> }) {}

  /** some square is followed, and some square stops the run */
  get armed(): boolean { return this.areas.length > 0; }
  get stopping(): boolean { return this.areas.some(a => a.live); }

  /** The squares to follow from now on (`off`: switched off, followed and never a stop). One that was followed stays
   *  as it is, with what was seen of it; what was seen of one that is gone goes with it. A new one's pixels of the
   *  frame before are those of `last`, the last frame drawn whole (null: none yet). Returns whether some square is
   *  new: the bytes it is drawn from are not known until the VIC has read them. */
  set(stops: readonly (ScreenStop & { off?: boolean })[], last: Uint8Array | null = null): boolean {
    const was = new Map(this.areas.map(a => [a.key, a]));
    let fresh = false;
    this.areas = tidyScreenStops(stops).map(s => {
      const key = screenKey(s), live = s.on !== 'none' && !stops.find(o => screenKey(o) === key)?.off, a = was.get(key);
      if (a) { a.stop = s; a.live = live; return a; }
      fresh = true;
      return { key, stop: s, live, src: new Map(), pix: last ? cut(last, s) : null, told: -9, wrote: [] };
    });
    this.lines.fill(0);
    for (const a of this.areas) for (let i = 0; i < SCREEN_SQUARE; i++) { const l = a.stop.y + VIC_SCREEN.firstLine + i; if (l >= 0 && l < this.lines.length) this.lines[l] = 1; }
    for (const k of [...this.seen.keys()]) if (!this.areas.some(a => a.key === k)) this.seen.delete(k);
    return fresh;
  }

  private value(place: number): number { return place >= COLOUR ? this.mem.color[place - COLOUR] & 15 : this.mem.ram[place]; }
  private seenOf(key: string): ScreenSeen { let s = this.seen.get(key); if (!s) this.seen.set(key, s = { changes: 0, writes: 0, hits: 0, last: null }); return s; }
  private note(a: Area, place: number, kind: ScreenSourceKind): void {
    const s = a.src.get(place);
    if (s) { s.frame = this.frame; s.kind = kind; } else a.src.set(place, { kind, v: this.value(place), frame: this.frame });
  }

  /** (VicProbe) a graphics byte the VIC read: followed for each square some of its eight pixels are in */
  read(line: number, x: number, at: number, cell: number, colour: number, bitmap: boolean): void {
    for (const a of this.areas) {
      const y = a.stop.y + VIC_SCREEN.firstLine;
      if (line < y || line >= y + SCREEN_SQUARE || x + 7 < a.stop.x || x >= a.stop.x + SCREEN_SQUARE) continue;
      if (at >= 0) this.note(a, at, bitmap ? 'bitmap' : 'glyph');
      if (cell >= 0) this.note(a, cell, 'char');
      if (colour >= 0 && colour < 1000) this.note(a, COLOUR + colour, 'colour');
    }
  }

  /** After an instruction that wrote memory (`by`: its address as the listing has it): each byte of a square that has
   *  another value now is a write of its, counted, and a stop for a square that stops at the write. */
  after(by: Addr): void {
    for (const a of this.areas) for (const [place, s] of a.src) {
      const v = this.value(place);
      if (v === s.v) continue;
      const w: ScreenWrite = { kind: s.kind, at: place >= COLOUR ? 0xd800 + place - COLOUR : place, by, old: s.v, value: v };
      s.v = v;
      const seen = this.seenOf(a.key);
      seen.writes++; seen.last = w;
      a.wrote.push({ w, frame: this.frame });
      if (a.wrote.length > WROTE_MAX) a.wrote.shift();
      if (a.live && a.stop.on === 'write') {
        seen.hits++; a.told = this.frame;
        if (!this.hit) this.hit = { key: a.key, stop: a.stop, how: 'write', writes: [w], sprites: [] };
      }
    }
  }

  /** A frame is drawn whole (`pixels`: its picture, VIC_SCREEN; `sprites`: where its sprites were drawn): each square's
   *  pixels held against the frame before's. A change is counted, and a stop for a square that stops when drawn, and
   *  for one that stops at the write when no write of its was the reason (none stopped the run in this frame or the
   *  one before: a write made after the beam had passed the square shows a frame later). */
  frameDone(pixels: Uint8Array, sprites: readonly VicSpriteShow[] = []): void {
    const f = this.frame;
    for (const a of this.areas) {
      const now = cut(pixels, a.stop), was = a.pix;
      a.pix = now;
      // (a byte the VIC did not read for it in this frame or the one before is no longer one of its)
      for (const [place, s] of a.src) if (s.frame < f - 1) a.src.delete(place);
      a.wrote = a.wrote.filter(o => o.frame >= f - 1);
      if (!was || now.every((p, i) => p === was[i])) continue;
      const seen = this.seenOf(a.key);
      seen.changes++;
      if (a.live && (a.stop.on === 'drawn' || a.told < f - 1)) {
        seen.hits++;
        const over = [...new Set(sprites.filter(s => s.x < a.stop.x + SCREEN_SQUARE && s.x + s.w > a.stop.x && s.y < a.stop.y + SCREEN_SQUARE && s.y + s.h > a.stop.y).map(s => s.n))].sort((x, y) => x - y);
        if (!this.hit) this.hit = { key: a.key, stop: a.stop, how: 'drawn', writes: a.wrote.map(o => o.w), sprites: over };
      }
      a.wrote = [];
    }
    this.frame++;
  }

  /** The byte at `at` was set from outside the run (by hand, or a cheat's): where a square is drawn from it, its value
   *  now is what the next instruction is held against, and the change of the picture it makes is no stop of a square
   *  that stops at the write. */
  poked(at: Addr): void {
    for (const a of this.areas) for (const place of at >= 0xd800 && at < 0xdbe8 ? [at, COLOUR + at - 0xd800] : [at]) {
      const s = a.src.get(place);
      if (!s) continue;
      const v = this.value(place);
      if (v !== s.v) { s.v = v; a.told = this.frame; }
    }
  }

  /** the stop met, taken (null: none) */
  takeHit(): ScreenHit | null { const h = this.hit; this.hit = null; return h; }

  /** the bytes a square is drawn from as the VIC read them in the last frames, with their values now: the screen's
   *  bytes first, then the colours, the rows of the characters' pictures and the bitmap's bytes, each by address */
  sources(key: string): ScreenSource[] {
    const a = this.areas.find(o => o.key === key);
    if (!a) return [];
    const order: ScreenSourceKind[] = ['char', 'colour', 'glyph', 'bitmap'];
    return [...a.src].map(([place, s]): ScreenSource => ({ kind: s.kind, at: place >= COLOUR ? 0xd800 + place - COLOUR : place, value: this.value(place) }))
      .sort((p, q) => order.indexOf(p.kind) - order.indexOf(q.kind) || p.at - q.at);
  }
}
