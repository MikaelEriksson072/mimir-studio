/* Graphics tab (spec 14.5): all 64 KB of memory as characters, sprites, bitmaps or screens, whatever the blocks are, to
 * find graphics by eye (as in ICU64). Screens are drawn with VICE's character ROM, the built-in letters or a charset in
 * memory. *Font per row* draws a picture whose character rows each have their own font (2 KB apart, passing over memory
 * where no font can be) and the same 40 screen codes. A click selects a cell, Shift+click or a drag more; the selection is the listing's and is marked as Charset,
 * Sprite data, Bitmap or Screen matrix from here, its graphics unmarked (made data), or saved: as bytes, with a load address, as a Koala or Art Studio
 * picture, as a PNG image or as .byte source. Bitmaps can take their cells' colours from memory (*Colours in memory*: the
 * screen matrix and the table that goes to colour RAM, $d800), which *Find* looks for (core findBitmapColors).
 * A cartridge's bank is picked in the head: the picture stays where it is,
 * and the cursor goes along, to the same address when the bank has it; *All banks* lays every bank's loaded memory out
 * one after the other, at bank addresses (`1:$8000`). The tab opens where the editor was in memory (the listing's or
 * Memory's top, spec 14.6b), and says where it was scrolled to for the tab opened next. Only the rows on screen and a
 * screen above and below are drawn, so a cartridge of 1 MB fits too. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { artStudioPicture, findBitmapColors, findBlock, gfxSource, h2, h4, kindInfo, koalaPicture, makePrg, picture, validLabel, writePicture, type Addr, type AnalysisResult, type BlockKind, type ColorsFound, type RenderResult } from '@mimir/core';
import { Icon } from '../lib/icons';
import { BankPick, OptGroup, ViewBox, ViewModes, type BankPickProps } from './ViewModes';
import { HelpTip } from './HelpTip';
import { parseGoto } from '../lib/goto';
import { snapshotVic } from '../lib/overview';
import { vicCellColors, vicGfxColors } from '../lib/vicgfx';
import { pixelAt, bitmapAround, BITMAP_BYTES, BITMAP_COLS, BITMAP_ROW_BYTES, BITMAP_ROWS, bitmapWindowOf, builtinFont, cellFrom, isWholeBitmap, windowBitmap, windowPieces, type BitmapWindow, byteAt, cellAt, cellBytes, cellLayout, cellOf, cellRange, charsetAround, drawMemory, fontRowsLayout, fontRowStarts, FONT_ROWS, gfxImage, LOADED, MARKED, MARKED_TINT, NO_FONT, NOT_LOADED, gfxLayout, MAX_SPRITE_COLS, memCellColors, rangeRects, rowAddr, screenPointer, spritePointer, stepCell, type CellColors, type GfxColorMem, type GfxColors, type GfxKind, type GfxLayout, type Shade } from '../lib/gfxview';
import { C64, C64_NAMES } from '../lib/palette';
import { cx, groupOfKind } from '../lib/util';
import type { Sel } from '../lib/types';
import { useUi, type GfxPrefs } from '../store/ui';
import type { CharRomResult } from '../../shared/ipc';
import { charRom } from '../lib/charrom';
import { GFX_MODES, pngOf } from '../lib/gfxmodes';

/** what the view shows, beside the mode switch (whose buttons say the size); bitmaps say their bytes */
const SHOWS: Record<Exclude<GfxKind, 'bitmap'>, string> = {
  chars: '8 bytes each', sprites: '64 bytes each', screens: '1000 screen codes each', fontrows: 'a font for each row',
};
/** sprites per row: every count from 1 to 24 */
const COLS: Record<GfxKind, number[]> = {
  chars: [16, 32, 40, 64], sprites: Array.from({ length: MAX_SPRITE_COLS }, (_, i) => i + 1), bitmap: [1], screens: [1, 2, 3], fontrows: [1],
};
/** characters per row can also be typed in, up to this many */
const MAX_CHAR_COLS = 128;
const NAMES: Record<GfxKind, string> = { chars: 'character', sprites: 'sprite', bitmap: 'bitmap', screens: 'screen', fontrows: 'row' };
/** what a selection can be marked as, per view: the view's own kind first */
const MARKS: Record<GfxKind, [string, string][]> = {
  chars: [['charset', 'Charset'], ['sprite', 'Sprite data'], ['bitmap', 'Bitmap']],
  sprites: [['sprite', 'Sprite data'], ['charset', 'Charset'], ['bitmap', 'Bitmap']],
  bitmap: [['bitmap', 'Bitmap'], ['charset', 'Charset'], ['sprite', 'Sprite data']],
  screens: [['screen', 'Screen matrix'], ['charset', 'Charset'], ['bitmap', 'Bitmap']],
  fontrows: [['charset', 'Charset'], ['bitmap', 'Bitmap'], ['sprite', 'Sprite data']],
};

/** the views where Ctrl over a cell shows it alone over the whole window */
const FOCUS_KINDS: readonly GfxKind[] = ['screens'];
/** Ctrl held this long before the screen comes, so Ctrl+Z and the like do not flash it (as the listing's peek) */
const FOCUS_MS = 150;

/** a font per row: the blocks the screen codes can be picked from, the kinds they are most likely in first, code last */
const CODE_KINDS: BlockKind[] = ['screen', 'text', 'data', 'table', 'words', 'lohi', 'fill', 'charset', 'bitmap', 'sprite', 'music', 'basic', 'code'];


export interface MemoryGfxProps {
  A: AnalysisResult; R: RenderResult; cursor: Addr | null; sel: Sel | null;
  onSelect: (start: Addr, end: Addr) => void; onClear: () => void;
  /** Mark as: `mc` is Multicolor as the bytes are drawn here (not given for screens, whose bytes are screen codes): the
   *  block draws so in the listing too. `pieces`: bitmaps drawn narrower than a bitmap mark only the bytes drawn, a
   *  stretch per character row, each a block of its own */
  onMark: (id: string, range: { start: Addr; end: Addr }, mc?: boolean, pieces?: { start: Addr; end: Addr }[]) => void;
  /** Multicolor switched with a selection: the blocks of the type this view draws that it has bytes in draw so too */
  onMulticolor?: (range: { start: Addr; end: Addr }, view: GfxKind, mc: boolean) => void;
  /** Unmark: the graphics blocks in the range, cut to it, become data */
  onUnmark: (range: { start: Addr; end: Addr }) => void;
  onShow: (a: Addr) => void;
  /** an Assembler project (spec 10.7): nothing is marked here (the sources say what the bytes are), and Show goes to the
   *  line in the sources that writes them */
  source?: boolean;
  /** an Assembler project: what is drawn in the graphics (Draw) goes to it, the bytes changed, which the sources' lines
   *  that write them take (spec 10.7); missing: no Draw */
  onDraw?: (changes: { addr: Addr; value: number }[]) => void;
  /** an Assembler project's program being debugged: what the memory shown is, said over it (null: the program as it loads) */
  live?: string | null;
  /** save a file through a save dialog (its suggested name and bytes) */
  onSave: (name: string, bytes: Uint8Array) => void;
  /** the selection as characters, sprites or a bitmap to the library (spec 10.6), drawn as here; a part of a bitmap is
   *  its 8000 bytes (`range`) with only that part's in `bitmap` */
  onLibrary?: (range: { start: Addr; end: Addr }, kind: 'chars' | 'sprites' | 'bitmap', mc: boolean, colors: GfxColors, bitmap?: Uint8Array, colorMem?: GfxColorMem) => void;
  /** the same opened in Paint, as a picture of its own (spec 10.12) */
  onPaint?: NonNullable<MemoryGfxProps['onLibrary']>;
  /** a cartridge's banks: the one shown and picking another (null without a cartridge) */
  bank?: BankPickProps | null;
  /** where the editor was in memory (14.6b): the tab opens with it at the top (null: at the cursor) */
  start?: { addr: Addr; end: Addr } | null;
  /** a file just opened from a loader's script or the tape (14.6b): its first byte in the top row, at once when the tab
   *  is open, else as it opens (before `start`); every view then keeps it at the top. A new `n` goes there again */
  goTo?: { addr: Addr; n: number } | null;
  /** scrolled: the addresses at the top and the bottom of the picture */
  onView?: (top: Addr, end: Addr) => void;
  /** every bank at once (13.9b): A and R at bank addresses, and the banks' loaded memory to lay out (null: 64 KB) */
  parts?: readonly { start: Addr; end: Addr }[] | null;
  /** an address as the tab writes it (`1:$8000` with every bank; `$8000` without) */
  fmt?: (a: Addr) => string;
  /** an address typed without a bank (or with one, `3:8000`), at its bank address */
  resolve?: (a: Addr, bank: number | null) => Addr;
}

/** a way to save the selection: the menu text, the file extension, and the bytes */
interface SaveAs { id: string; label: string; ext: string; make: () => Uint8Array | Promise<Uint8Array> }

const plainAddr = (a: Addr) => `$${h4(a)}`;

/** a part of a bitmap in words: its character rows and columns, first to last */
const winText = (w: BitmapWindow) => `character rows ${w.top}–${w.top + w.rows - 1} and columns ${w.left}–${w.left + w.cols - 1}`;
/** every bitmap drawn whole again */
const WHOLE_PREFS: Partial<GfxPrefs> = { bitmapTop: 0, bitmapRows: BITMAP_ROWS, bitmapLeft: 0, bitmapCols: BITMAP_COLS };

/** bitmaps: no colours taken from memory */
const NO_COLOR_MEM: GfxColorMem = { screen: null, color: null };
/** what says a bitmap's colour RAM (`color`) or screen matrix is at a place found (core ColorsFound.by) */
const foundBy = (f: ColorsFound, color: boolean, fmt: (a: Addr) => string): string => {
  switch (f.by) {
    case 'koala': return color ? "Koala Painter's place: after the bitmap and its screen" : "right after the bitmap, where Koala Painter's files have it";
    case 'ocp': return "Advanced Art Studio's place: after the bitmap, its screen and 16 bytes";
    case 'art': return "right after the bitmap, where Art Studio's files have it";
    case 'doodle': return "the 1 KB before the bitmap, where Doodle!'s files have it";
    case 'vic': return "a screen matrix the analysis knows in the bitmap's VIC bank";
    case 'copy': return 'a table the program copies to $d800';
    case 'beside': return color ? `right after the screen${f.screen != null ? ` at ${fmt(f.screen)}` : ''}, a paint program's order` : "right before the colour RAM, a paint program's order";
    default: return 'found by its bytes';
  }
};
/** how well a place found fits the bitmap */
const fitText = (f: ColorsFound) => `fit ${Math.round(f.fit * 100)} %${f.fits ? '' : ', too little to say so'}`;
const FIT_HELP = 'Fit: how much more the cells that show no pixel of a colour agree on one value there than the cells that show it (paint programs leave the colours no pixel shows at one value). 0 %: the bytes have no such tie to the bitmap, or the bitmap cannot tell (every cell shows the colour, or none does). Only the character rows the picture is in count; the address is where the top left cell would be, as $d800 is to colour RAM';

/** where each view's colours come from with Snapshot's VIC on (lib/vicgfx.ts) */
const VIC_COLOURS_OF: Record<GfxKind, string> = {
  chars: 'the background and multicolours $d021-$d023, and the colour most cells have in colour RAM',
  fontrows: 'the background and multicolours $d021-$d023, and the colour most cells have in colour RAM',
  screens: 'the background and multicolours $d021-$d023, and the colour most cells have in colour RAM',
  sprites: 'the background $d021, the colour most of its sprites have, and the sprite multicolours $d025 and $d026',
  bitmap: 'the background $d021 and the colours most cells of its screen and colour RAM give',
};

export function MemoryGfx({ source = false, live = null, onDraw, A, R, cursor, sel, onSelect, onClear, onMark, onMulticolor, onUnmark, onShow, onSave, onLibrary, onPaint, bank, start, goTo, onView, parts, fmt = plainAddr, resolve }: MemoryGfxProps) {
  const prefs = useUi(s => s.gfx), setUi = useUi(s => s.set);
  // a scroll just made is taken before the view changes (its event may not have come yet)
  const set = (p: Partial<GfxPrefs>) => { keepTop(); setUi({ gfx: { ...useUi.getState().gfx, ...p } }); };
  const { zoom, mc, offset, screenFont, rowCodes, rowFonts, rowCount, rowSkip, bitmapTop, bitmapRows, bitmapLeft, bitmapCols, marked, vicColors } = prefs;
  // bitmaps: the part of each drawn (character rows and columns), the whole by default
  const win = useMemo(() => bitmapWindowOf({ top: bitmapTop, rows: bitmapRows, left: bitmapLeft, cols: bitmapCols }), [bitmapTop, bitmapRows, bitmapLeft, bitmapCols]);
  const wholeWin = isWholeBitmap(win);
  const kind = prefs.kind;
  // a project opened from a VICE snapshot is drawn in its VIC-II's colours while the box is on: the view's colours from
  // its registers and colour RAM, the screen and the bitmap it showed cell by cell (lib/vicgfx.ts)
  const snapVic = useMemo(() => snapshotVic(A.files), [A.files]);
  const fromVic = !!snapVic && vicColors;
  const colors = useMemo(() => (fromVic ? vicGfxColors(snapVic!, A.mem, kind, mc) : prefs.colors), [fromVic, snapVic, A.mem, kind, mc, prefs.colors]);
  const vicCells = useMemo(() => (fromVic ? vicCellColors(snapVic!, A.mem) : undefined), [fromVic, snapVic, A.mem]);
  // how each byte is drawn: not loaded, loaded, or in a block already marked as graphics (tinted orange when `marked`)
  const shades = useMemo(() => {
    const s = new Uint8Array(A.mem.length);
    for (let a = 0; a < s.length; a++) if (A.owner[a] >= 0) s[a] = LOADED;
    if (marked) for (const b of A.blocks) if (groupOfKind(b.type) === 'gfx') s.fill(MARKED, b.start, Math.min(b.end, s.length));
    return s;
  }, [A, marked]);
  // a part of each bitmap: the mode's button says the size of a cell
  const modes = useMemo(() => GFX_MODES.map(m => (m.key === 'bitmap' && !wholeWin ? { ...m, sub: `${win.cols * 8}×${win.rows * 8}`, title: `Memory as bitmaps: ${winText(win)} of each 8 KB (${win.rows * win.cols * 8} bytes, ${win.cols * 8} × ${win.rows * 8} pixels)` } : m)), [win, wholeWin]);
  const cols = kind === 'chars' ? prefs.charCols : kind === 'sprites' ? prefs.spriteCols : kind === 'screens' ? prefs.screenCols : 1;
  // a font per row: the 40 screen codes every row shows; 0-39 when they are not loaded (a screen filled at run time)
  const codesLoaded = Array.from({ length: 40 }, (_, i) => rowCodes + i).every(a => a <= 0xffff && A.owner[a] >= 0);
  const codes = useMemo(() => (codesLoaded ? A.mem.slice(rowCodes, rowCodes + 40) : Uint8Array.from({ length: 40 }, (_, i) => i)), [codesLoaded, rowCodes, A]);
  const codeBlocks = useMemo(() => CODE_KINDS.map(k => ({ kind: k, blocks: A.blocks.filter(b => b.type === k) })).filter(g => g.blocks.length), [A]);
  const screenBlock = A.blocks.some(b => b.start === 0x0400);
  // the block menu's addresses in its order: the buttons and the mouse wheel step through them
  const codeOrder = useMemo(() => [...(screenBlock ? [] : [0x0400]), ...codeBlocks.flatMap(g => g.blocks.map(b => b.start))], [codeBlocks, screenBlock]);
  const codeAt = codeOrder.indexOf(rowCodes);
  const stepCodes = (d: number) => {
    const j = codeAt < 0 ? (d > 0 ? 0 : codeOrder.length - 1) : Math.max(0, Math.min(codeOrder.length - 1, codeAt + d));
    if (codeOrder[j] != null && codeOrder[j] !== rowCodes) set({ rowCodes: codeOrder[j] });
  };
  /** a wheel step at most every 60 ms, so a touchpad does not race through the list */
  const lastWheel = useRef(0);
  const fontRows = useMemo(() => fontRowStarts(rowFonts, rowCount, rowSkip), [rowFonts, rowCount, rowSkip]);
  // Draw (an Assembler project): what is drawn shown over the memory until the program has it
  const drawable = !!onDraw && (kind === 'chars' || kind === 'sprites' || kind === 'bitmap');
  const [drawOn, setDrawOn] = useState(false);
  const drawing = drawable && drawOn;
  const [pen, setPen] = useState(3);
  const [drawn, setDrawn] = useState<ReadonlyMap<Addr, number>>(new Map());
  useEffect(() => { setDrawn(d => { if (!d.size) return d; const n = new Map([...d].filter(([a, v]) => A.mem[a] !== v)); return n.size === d.size ? d : n; }); }, [A.mem]);
  useEffect(() => { if (!drawn.size) return; const t = setTimeout(() => setDrawn(new Map()), 8000); return () => clearTimeout(t); }, [drawn]);
  const mem = useMemo(() => { if (!drawn.size) return A.mem; const v = A.mem.slice(); for (const [a, b] of drawn) v[a] = b; return v; }, [A.mem, drawn]);
  const L = useMemo(() => (kind === 'fontrows' ? fontRowsLayout(fontRows.starts, codes) : gfxLayout(kind, cols, offset, parts ?? undefined, win)), [kind, cols, offset, fontRows, codes, parts, win]);
  // bitmaps: the cells' colours taken from memory (spec 14.5, Färgerna i minnet), the screen matrix and the table that
  // goes to colour RAM; they come before the snapshot's (you set them). Addresses of the other address space (every
  // bank at once, or one) are not this one's
  const savedMem = useUi(s => s.gfxMem);
  const colorMem: GfxColorMem = savedMem.all === !!parts ? savedMem : NO_COLOR_MEM;
  const setColorMem = (m: Partial<GfxColorMem>) => setUi({ gfxMem: { screen: colorMem.screen, color: colorMem.color, ...m, all: !!parts } });
  const memCells = useMemo(() => (kind === 'bitmap' ? memCellColors(mem, { screen: colorMem.screen, color: colorMem.color }, mc, colors) : undefined), [kind, mem, colorMem.screen, colorMem.color, mc, colors]);
  const cells = memCells ?? vicCells;
  /** what Find found last: the places for the bitmap it looked for, the likeliest first */
  const [found, setFound] = useState<{ bitmap: Addr; mc: boolean; mem: Uint8Array; screens: ColorsFound[]; colors: ColorsFound[] } | null>(null);
  // other bytes in memory (another program, a step of the debugger): what was found was that memory's. An analysis done
  // again gives the same bytes in a new array, and keeps it
  useEffect(() => { setFound(f => (!f || f.mem === A.mem || (f.mem.length === A.mem.length && f.mem.every((v, i) => v === A.mem[i])) ? f : null)); }, [A.mem]);
  const canvas = useRef<HTMLCanvasElement>(null), scroller = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<Addr | null>(null);
  /** a font per row: the row and column under the pointer */
  const [hoverAt, setHoverAt] = useState<{ row: number; col: number } | null>(null);
  const [goto, setGoto] = useState('');
  const [gotoErr, setGotoErr] = useState<string | null>(null);

  // screens: drawn with VICE's ROM (when it is found), the built-in letters or 2 KB of memory
  const [rom, setRom] = useState<CharRomResult | null>(null);
  useEffect(() => { if (kind === 'screens') void charRom().then(setRom); }, [kind]);
  const romBytes = rom?.found ? rom.bytes : null;
  const font = useMemo(() => {
    if (screenFont.startsWith('$')) { const a = parseInt(screenFont.slice(1), 16) || 0; return A.mem.slice(a, a + 0x800); }
    if (romBytes && (screenFont === 'rom' || screenFont === 'rom-lower')) return romBytes.slice(screenFont === 'rom' ? 0 : 0x800, screenFont === 'rom' ? 0x800 : 0x1000);
    return builtinFont();
  }, [screenFont, romBytes, A]);
  const charsets = A.blocks.filter(b => b.type === 'charset');

  // the rows drawn: those on screen and a screen's worth above and below, drawn again when the scrolling leaves them
  const [band, setBand] = useState(() => ({ from: 0, to: Math.min(L.rows, 64), L }));
  const fitBand = () => {
    const el = scroller.current; if (!el) return;
    const rowPx = (L.cellH + L.gapY) * zoom, first = Math.floor(el.scrollTop / rowPx), last = Math.min(L.rows, Math.ceil((el.scrollTop + el.clientHeight) / rowPx));
    const n = Math.max(1, last - first);
    setBand(b => (b.L === L && b.from <= first && b.to >= last ? b : { from: Math.max(0, first - n), to: Math.min(L.rows, last + n), L }));
  };
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const ro = new ResizeObserver(() => fitBand()); ro.observe(el);
    return () => ro.disconnect();
  }, [L, zoom]); // eslint-disable-line react-hooks/exhaustive-deps
  const stepY = L.cellH + L.gapY, bandRows = band.L === L ? band : { from: 0, to: Math.min(L.rows, 64) };
  useLayoutEffect(() => {
    const cv = canvas.current; if (!cv) return;
    const ctx = cv.getContext('2d'), h = (bandRows.to - bandRows.from) * stepY; if (!ctx || h <= 0) return;
    const img = ctx.createImageData(L.width, h);
    drawMemory(img.data, L, mem, a => shades[a] as Shade, mc, colors, kind === 'screens' ? font : undefined, undefined, bandRows.from, bandRows.to, cells);
    ctx.putImageData(img, 0, 0);
  }, [A, mem, L, mc, colors, cells, kind, font, shades, bandRows.from, bandRows.to]); // eslint-disable-line react-hooks/exhaustive-deps

  const scrollTo = (a: Addr, G: GfxLayout = L) => { const c = cellOf(G, a), el = scroller.current; if (c && el) el.scrollTop = Math.max(0, c.y * zoom - el.clientHeight / 3); };
  /** the cell of `a` is on screen */
  const onScreen = (a: Addr) => { const c = cellOf(L, a), el = scroller.current; return !!c && !!el && c.y * zoom >= el.scrollTop && (c.y + L.cellH) * zoom <= el.scrollTop + el.clientHeight; };
  // the address at the top of the picture, where you scrolled to: another view, other columns or another zoom keep it
  // at the top (a font per row has fonts for rows and leaves it). It only follows your scrolling, so going through
  // bitmaps (8 KB a row) and back finds the same row again
  const topAt = useRef<Addr | null>(null), opened = useRef(false);
  // the scroll position another view put the address at the top at: its scroll event is not where you went, so the
  // address stays. Told by the position, not by time, so a scroll of yours right after the view changed is taken
  const restored = useRef<number | null>(null);
  /** the scroll position the address at the top was last taken from */
  const seenY = useRef(0);
  // an address the tab put at the top itself (where the editor was, a file just opened) stays the one at the top while
  // its row is, so every view has it in the row at the top, not the start of the row it was in
  const pin = useRef<Addr | null>(null);
  // the scroll the tab makes itself as it opens is not where you went: the other tabs are not told of that position
  const own = useRef<number | null>(null);
  const quietly = (f: () => void) => { f(); own.current = scroller.current?.scrollTop ?? null; };
  const rowOf = (y: number) => Math.floor(y / zoom / (L.cellH + L.gapY));
  /** the address after the last row on screen */
  const viewEnd = (el: HTMLElement) => Math.min(L.size, rowAddr(L, rowOf(el.scrollTop + el.clientHeight) + 1));
  const onScroll = () => {
    const el = scroller.current;
    if (!el || kind === 'fontrows') return;
    seenY.current = el.scrollTop;
    fitBand();
    if (restored.current != null && Math.abs(el.scrollTop - restored.current) < 1) return;
    restored.current = null;
    const r = rowOf(el.scrollTop), t = Math.min(L.size - 1, rowAddr(L, r)), p = pin.current;
    if (p != null && p >= t && p < rowAddr(L, r + 1)) topAt.current = p;
    else { pin.current = null; topAt.current = t; }
    if (own.current != null && Math.abs(el.scrollTop - own.current) < 1) return;
    own.current = null;
    onView?.(topAt.current, viewEnd(el));
  };
  /** a view changed right after a scroll, before its scroll event has come: the scroll is taken first, so the address
   *  at the top is the one you scrolled to and not the one before */
  const keepTop = () => { const el = scroller.current; if (el && Math.abs(el.scrollTop - seenY.current) >= 1) onScroll(); };
  /** opening the tab where the editor was (14.6b): that address in the top row, and the cursor on screen when the view
   *  it is from had it */
  const showFrom = (v: { addr: Addr; end: Addr }) => {
    const el = scroller.current, c = cellOf(L, v.addr); if (!el || !c) return;
    el.scrollTop = c.y * zoom;
    topAt.current = pin.current = v.addr;
    if (cursor != null && cursor >= v.addr && cursor < v.end && !onScreen(cursor)) scrollTo(cursor);
  };
  /** a file just opened from a loader (`goTo`): its first byte in the top row, and the other tabs told so (a font per
   *  row stays as it is: the other views open there). It is where you went, so it is not done quietly */
  const goneTo = useRef(goTo?.n ?? null);
  const showGoTo = (g: { addr: Addr; n: number }) => {
    goneTo.current = g.n;
    topAt.current = pin.current = g.addr;
    const el = scroller.current, c = kind === 'fontrows' ? null : cellOf(L, g.addr);
    if (!el) return;
    if (c) { el.scrollTop = c.y * zoom; own.current = null; }
    onView?.(g.addr, c ? viewEnd(el) : g.addr + 1);
  };
  useLayoutEffect(() => {
    const el = scroller.current, top = topAt.current;
    restored.current = null;
    // opening the tab shows where the editor was, else the cursor (or the selection)
    if (!opened.current || top == null || kind === 'fontrows') {
      const first = !opened.current;
      opened.current = true;
      // a file just opened from a loader comes before where the editor was
      if (first && goTo) { showGoTo(goTo); return; }
      if (first && start && kind !== 'fontrows') { quietly(() => showFrom(start)); return; }
      const a = sel?.multi ? sel.start : cursor;
      if (a != null) { if (first) quietly(() => scrollTo(a)); else scrollTo(a); }
      return;
    }
    const c = cellOf(L, top);
    if (!c || !el) return;
    el.scrollTop = c.y * zoom;
    // the scroll event this sets off is not yours (read back: the browser may have stopped it at the end)
    restored.current = el.scrollTop;
  }, [kind, cols, zoom, win]); // eslint-disable-line react-hooks/exhaustive-deps
  // a file opened from a loader while the tab is open: it goes there
  useLayoutEffect(() => { if (goTo && goTo.n !== goneTo.current) showGoTo(goTo); }, [goTo?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  // another layout, or the scrolling that came with it: the rows drawn are the ones on screen
  useLayoutEffect(() => { fitBand(); }, [L, zoom]); // eslint-disable-line react-hooks/exhaustive-deps
  // another bank keeps the picture where it is, unless the cursor went off screen in it (the bank does not have its address)
  const seen = useRef({ bank: bank?.value, cursor });
  useEffect(() => {
    const was = seen.current; seen.current = { bank: bank?.value, cursor };
    if (was.bank !== bank?.value && cursor != null && cursor !== was.cursor && kind !== 'fontrows' && !onScreen(cursor)) scrollTo(cursor);
  }, [bank?.value, cursor]); // eslint-disable-line react-hooks/exhaustive-deps

  const point = (e: ReactMouseEvent) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }; };
  const anchor = useRef<Addr | null>(null), dragging = useRef(false);
  /** the cells from the anchor to `a`; with every bank, inside the anchor's bank (a block is in one bank) */
  const cellsTo = (a: Addr) => {
    const r = cellRange(L, anchor.current!, a), b = anchor.current! - (anchor.current! & 0xffff);
    return r && parts ? { start: Math.max(r.start, b), end: Math.min(r.end, b + 0x10000) } : r;
  };
  // Ctrl held over a screen: that screen alone over the whole window, as large as it fits, until Ctrl is let go. The
  // screen is the one under the pointer when Ctrl went down (or when the pointer came onto one with Ctrl held); the
  // wheel steps to the one before or after it, and a click selects the one shown
  const [focus, setFocus] = useState<Addr | null>(null);
  const focusOn = useRef({ kind, L, hover, focus });
  focusOn.current = { kind, L, hover, focus };
  /** a key pressed with Ctrl held (Ctrl+Z, Ctrl+C) is that key's: the screen goes and does not come back while Ctrl is held */
  const focusKeys = useRef({ timer: 0, quiet: false, wheel: 0 });
  useEffect(() => {
    const k = focusKeys.current;
    const off = () => { clearTimeout(k.timer); setFocus(null); };
    const under = () => { const f = focusOn.current; return FOCUS_KINDS.includes(f.kind) && f.hover != null ? cellOf(f.L, f.hover)?.start ?? null : null; };
    const keyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Control' || e.key === 'Meta') { if (!e.repeat) { k.quiet = false; clearTimeout(k.timer); k.timer = window.setTimeout(() => setFocus(under()), FOCUS_MS); } return; }
      // Esc closes the screen and is taken (the selection stays); other keys go on to what they do
      if (e.key === 'Escape' && focusOn.current.focus != null) { e.preventDefault(); e.stopPropagation(); }
      k.quiet = e.ctrlKey || e.metaKey; off();
    };
    const keyUp = (e: globalThis.KeyboardEvent) => { if (e.key === 'Control' || e.key === 'Meta') { k.quiet = false; off(); } };
    const blur = () => { k.quiet = false; off(); };
    // the wheel with the screen up: the screen before or after it (not the window's zoom), a step at most every 60 ms
    const wheel = (e: WheelEvent) => {
      const f = focusOn.current;
      if (f.focus == null || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const now = performance.now();
      if (!e.deltaY || now - k.wheel < 60) return;
      k.wheel = now;
      const a = stepCell(f.L, f.focus, e.deltaY > 0 ? 1 : -1);
      if (a != null) setFocus(a);
    };
    window.addEventListener('keydown', keyDown, true); window.addEventListener('keyup', keyUp, true); window.addEventListener('blur', blur);
    window.addEventListener('wheel', wheel, { capture: true, passive: false });
    return () => { window.removeEventListener('keydown', keyDown, true); window.removeEventListener('keyup', keyUp, true); window.removeEventListener('blur', blur); window.removeEventListener('wheel', wheel, { capture: true }); clearTimeout(k.timer); };
  }, []);
  // another view or layout: the screen shown is no longer a cell of it
  useEffect(() => { setFocus(null); }, [kind, L]);

  /** a drawing: the colour index it sets and the bytes it changed (to onDraw when the button is let go) */
  const stroke = useRef<{ v: number; bytes: Map<Addr, number> } | null>(null);
  const paint = (e: ReactMouseEvent, first: boolean) => {
    const { x, y } = point(e), p = pixelAt(L, x, y, mc);
    if (!p) return;
    const get = (a: Addr) => stroke.current?.bytes.get(a) ?? mem[a];
    const old = get(p.addr);
    // (hires: the colour the first pixel did not have; multicolour: the pen; the right button: the background)
    if (first) stroke.current = { v: e.button === 2 ? 0 : mc ? pen : (old >> p.shift) & 1 ? 0 : 1, bytes: new Map() };
    const st = stroke.current; if (!st) return;
    const value = (old & ~(p.mask << p.shift) & 0xff) | ((st.v & p.mask) << p.shift);
    if (value === old) return;
    st.bytes.set(p.addr, value);
    setDrawn(d => new Map([...d, [p.addr, value]]));
  };
  useEffect(() => {
    if (!onDraw) return;
    const up = () => { const st = stroke.current; stroke.current = null; if (st?.bytes.size) onDraw([...st.bytes].map(([addr, value]) => ({ addr, value }))); };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, [onDraw]);
  const down = (e: ReactMouseEvent) => {
    if (drawing && (e.button === 0 || e.button === 2)) { e.preventDefault(); paint(e, true); return; }
    if (e.button !== 0) return;
    e.preventDefault(); (e.currentTarget as HTMLElement).closest<HTMLElement>('.gfxv')?.focus();
    // with a screen up, a click selects that screen (the wheel may have stepped away from the one under the pointer)
    if (focus != null) { const r = cellRange(L, focus, focus); if (r) { anchor.current = r.start; onSelect(r.start, r.end); } return; }
    const { x, y } = point(e), a = cellAt(L, x, y);
    if (a == null) return;
    if (!(e.shiftKey && anchor.current != null)) anchor.current = a;
    const r = cellsTo(a); if (r) onSelect(r.start, r.end);
    dragging.current = true;
  };
  const move = (e: ReactMouseEvent) => {
    const { x, y } = point(e), at = byteAt(L, x, y);
    setHover(at);
    if (drawing) { if (stroke.current && e.buttons) paint(e, false); return; }
    if (kind === 'fontrows') setHoverAt({ row: Math.floor(y / 8), col: Math.floor(x / 8) });
    // Ctrl held as the pointer comes onto a screen: it comes at once (no button held: that is a drag)
    if ((e.ctrlKey || e.metaKey) && !e.buttons && focus == null && at != null && FOCUS_KINDS.includes(kind) && !focusKeys.current.quiet) {
      const c = cellOf(L, at); if (c) { clearTimeout(focusKeys.current.timer); setFocus(c.start); }
    }
    if (!dragging.current || !(e.buttons & 1) || anchor.current == null) { dragging.current = false; return; }
    const a = cellAt(L, x, y); if (a == null) return;
    const r = cellsTo(a); if (r && (!sel || r.start !== sel.start || r.end !== sel.end)) onSelect(r.start, r.end);
  };
  const go = () => {
    const t = parseGoto(goto, n => { for (const [a, l] of R.labels) if (l.name === n) return a; return undefined; }, resolve);
    if ('error' in t) { setGotoErr(t.error); return; }
    setGotoErr(null);
    // a screen can be stored anywhere: the grid moves so that one starts where it goes to
    const at = 'addr' in t ? t.addr : t.start;
    const G = kind === 'screens' && cellOf(L, at)?.start !== at ? gfxLayout(kind, cols, at % L.unit, parts ?? undefined) : L;
    if (G !== L) set({ offset: G.offset });
    scrollTo(at, G);
    if ('addr' in t) { const r = cellRange(G, t.addr, t.addr); if (r) { anchor.current = r.start; onSelect(r.start, r.end); } }
    else { anchor.current = t.start; onSelect(t.start, t.end); }
  };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && e.target === e.currentTarget) { e.stopPropagation(); anchor.current = null; onClear(); } };

  const range = sel?.multi || (sel && sel.end - sel.start > 1) ? { start: sel!.start, end: sel!.end } : null;
  const rects = range ? rangeRects(L, range.start, range.end) : [];
  /** the bitmap the colours are looked for: the one the selection starts in, else the one at the top of the picture */
  const colorBitmap = () => { const a = range?.start ?? topAt.current ?? cursor ?? L.offset; return cellOf(L, a)?.start ?? bitmapAround(a).start; };
  /** Find: the screen matrix and the colour RAM of that bitmap looked for in its 64 KB (a cartridge bank's own), among
   *  the bytes loaded; the likeliest of each is taken when it fits the bitmap or a known place says so (a paint
   *  program's, a table copied to $d800), with a paint program's background */
  const findColors = () => {
    const bitmap = colorBitmap(), base = bitmap - (bitmap & 0xffff), inSpace = (a: Addr) => a >= base && a < base + 0x10000;
    const r = findBitmapColors(A.mem.subarray(base, base + 0x10000), bitmap - base, mc, a => A.owner[base + a] >= 0, {
      screens: A.blocks.filter(b => b.type === 'screen' && inSpace(b.start)).map(b => b.start - base),
      copies: (A.vic?.colorRam ?? []).filter(inSpace).map(a => a - base),
    });
    const up = (f: ColorsFound): ColorsFound => ({ ...f, at: f.at + base, ...(f.screen != null ? { screen: f.screen + base } : {}) });
    const screens = r.screens.map(up), cs = r.colors.map(up);
    setFound({ bitmap, mc, mem: A.mem, screens, colors: cs });
    const c = cs[0] && (cs[0].fits || cs[0].by !== 'bytes') ? cs[0] : null;
    const scr = c?.screen ?? (screens[0]?.fits ? screens[0].at : null);
    setColorMem({ screen: scr ?? colorMem.screen, color: mc ? c?.at ?? colorMem.color : colorMem.color });
    // a paint program's background byte: the view's background, unless a snapshot's VIC gives the colours
    if (c?.bg != null && !fromVic && c.bg !== prefs.colors.bg) set({ colors: { ...prefs.colors, bg: c.bg } });
  };
  /** the place found before or after the one taken (around, from the last to the first) */
  const stepFound = (which: keyof GfxColorMem, d: number) => {
    const list = found ? (which === 'screen' ? found.screens : found.colors) : [];
    if (!list.length) return;
    const i = list.findIndex(f => f.at === colorMem[which]);
    setColorMem({ [which]: list[i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length].at });
  };
  /** what a field's address is, of what Find found: its place in the list, what says so and how well it fits */
  const foundText = (which: keyof GfxColorMem): string | null => {
    const list = found ? (which === 'screen' ? found.screens : found.colors) : null, at = colorMem[which];
    if (!list) return null;
    const i = at == null ? -1 : list.findIndex(f => f.at === at);
    if (i < 0) return list.length ? `${list.length} found for the bitmap at ${fmt(found!.bitmap)}${at == null ? ': none taken' : ''}` : `none found for the bitmap at ${fmt(found!.bitmap)}`;
    return `${i + 1} of ${list.length}: ${foundBy(list[i], which === 'color', fmt)}, ${fitText(list[i])}`;
  };
  const rowH = stepY * zoom, every = Math.max(1, Math.ceil(14 / rowH));
  const blockAt = (a: Addr) => findBlock(A.blocks, a);
  const blockText = (a: Addr) => { const b = blockAt(a); if (!b) return 'not loaded'; const l = R.labels.get(b.start); return `${kindInfo(b.type).label}${l ? ` ${l.name}` : ''} (${fmt(b.start)}–${fmt(b.end - 1)})`; };
  const hoverText = hover == null ? null : [
    `${fmt(hover)} = $${h2(mem[hover])}`,
    kind === 'chars' ? `char $${h2((hover & 0x7ff) >> 3)} of the 2 KB at ${fmt(charsetAround(hover).start)}` : kind === 'sprites' ? (p => `sprite pointer $${h2(p.pointer)} in VIC bank ${p.bank}`)(spritePointer(hover))
      : kind === 'screens' ? (c => { const i = hover - c, p = screenPointer(c); return `row ${Math.floor(i / 40)}, column ${i % 40} of the screen at ${fmt(c)}${p ? ` ($d018 = $${p.d018.toString(16)}x in VIC bank ${p.bank})` : ''}`; })(cellOf(L, hover)?.start ?? hover)
        : kind === 'fontrows' ? (hoverAt ? `row ${hoverAt.row}, column ${hoverAt.col}: char $${h2(codes[hoverAt.col])} of the font at $${h4(rowAddr(L, hoverAt.row))}` : '')
          : (c => { const i = hover - c; return `row ${Math.floor(i / BITMAP_ROW_BYTES)}, column ${(i % BITMAP_ROW_BYTES) >> 3} of the bitmap at ${fmt(c)}`; })(cellOf(L, hover)?.start ?? bitmapAround(hover).start),
    blockText(hover),
  ].join(' · ');
  const marks = MARKS[kind];
  // the graphics blocks the selection has bytes in: Unmark makes those bytes data (in every view)
  const gfxIn = useMemo(() => (range ? A.blocks.filter(b => b.start < range.end && range.start < b.end && groupOfKind(b.type) === 'gfx') : []), [A, range?.start, range?.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const unmarkTitle = gfxIn.length
    ? `Make the graphics in the selection data again (.byte): ${gfxIn.slice(0, 4).map(b => blockText(b.start)).join(', ')}${gfxIn.length > 4 ? ` and ${gfxIn.length - 4} more` : ''}. The part of a block outside the selection keeps its type, and what is not graphics stays as it is`
    : 'Nothing in the selection is marked as graphics (Charset, Sprite data, Bitmap or Screen matrix)';
  // saving the selection: the file is named after the block it starts (its label) or after the kind and address
  const [saveOpen, setSaveOpen] = useState(false);
  const saveRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!saveOpen) return;
    // a click outside or Esc (wherever the focus is) closes the menu; the first item takes the focus
    const close = (e: MouseEvent) => { if (!saveRef.current?.contains(e.target as Node)) setSaveOpen(false); };
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSaveOpen(false); } };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc, true);
    saveRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc, true); };
  }, [saveOpen]);
  const saveName = (r: { start: Addr }) => {
    const b = blockAt(r.start), l = b && b.start === r.start ? R.labels.get(b.start)?.name : undefined;
    // `1:$8000` in a file name: bank 1, `1_8000`
    return l && validLabel(l) ? l : `${kind === 'chars' ? 'charset' : kind === 'sprites' ? 'sprites' : kind === 'screens' ? 'screen' : kind === 'fontrows' ? 'fonts' : 'bitmap'}_${fmt(r.start).replace('$', '').replace(':', '_')}`;
  };
  /** the bitmap the selection starts in (its 8 KB cell's first byte) */
  const frameOf = (a: Addr) => cellOf(L, a)?.start ?? a;
  // bitmaps drawn narrower than a bitmap: Mark as marks only the bytes drawn, a stretch per character row in each bitmap
  // the selection is in (as wide as a bitmap, the rows are one stretch: the selection)
  const pieces = useMemo(() => {
    if (!range || kind !== 'bitmap' || win.cols === BITMAP_COLS) return null;
    const out: { start: Addr; end: Addr }[] = [];
    for (let f: Addr | null = cellOf(L, range.start)?.start ?? null; f != null && f < range.end; f = stepCell(L, f, 1)) out.push(...windowPieces(f, win, range));
    return out.length ? out : null;
  }, [range?.start, range?.end, kind, win, L]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveAs: SaveAs[] = !range ? [] : (() => {
    const data = () => A.mem.slice(range.start, range.end);
    // a picture of a part of a bitmap: its 8000 bytes with only that part's
    const bitmap = () => (kind === 'bitmap' && !wholeWin ? windowBitmap(A.mem, frameOf(range.start), win) : data());
    // with colours from memory the picture of the mode drawn has them: its screen matrix and colour RAM as they are
    // there (a part that is not set: the view's colours), the view's background
    const part = (at: Addr | null, flat: number) => (at == null ? new Uint8Array(1000).fill(flat) : A.mem.slice(at, at + 1000));
    const fromMem = !!memCells;
    const pictures: SaveAs[] = [
      { id: 'kla', label: `Koala Painter picture, multicolour${fromMem && mc ? ', its colours from memory' : ''} (.kla)`, ext: 'kla', make: () => (fromMem && mc
        ? writePicture('koala', picture({ mc: true, bitmap: bitmap(), screen: part(colorMem.screen, (colors.mc1 << 4) | colors.mc2), color: part(colorMem.color, colors.fg), bg: colors.bg }))
        : koalaPicture(bitmap(), colors)) },
      { id: 'art', label: `Art Studio picture, hires${fromMem && !mc ? ', its colours from memory' : ''} (.art)`, ext: 'art', make: () => (fromMem && !mc
        ? writePicture('art', picture({ mc: false, bitmap: bitmap(), screen: part(colorMem.screen, (colors.fg << 4) | colors.bg), bg: colors.bg }))
        : artStudioPicture(bitmap(), colors)) },
    ];
    return [
      { id: 'bin', label: 'Raw bytes (.bin)', ext: 'bin', make: data },
      // the load address in its bank
      kind === 'chars' ? { id: '64c', label: 'Charset with its load address (.64c)', ext: '64c', make: () => makePrg(range.start & 0xffff, data()) }
        : { id: 'prg', label: 'With its load address (.prg)', ext: 'prg', make: () => makePrg(range.start & 0xffff, data()) },
      ...(kind === 'bitmap' ? (mc ? pictures : [...pictures].reverse()) : []),
      { id: 'png', label: 'Image as shown here (.png)', ext: 'png', make: () => pngOf(gfxImage(kind, A.mem, kind === 'bitmap' ? frameOf(range.start) + cellFrom(L) : range.start, range.end, mc, colors, { font: kind === 'screens' ? font : undefined, codes, rows: L.rowStarts, bitmap: win, cells })) },
      // the fonts of a font-per-row picture are characters
      { id: 'asm', label: 'Kick Assembler source, .byte rows (.asm)', ext: 'asm', make: () => new TextEncoder().encode(gfxSource(kind === 'fontrows' ? 'chars' : kind, saveName(range), range.start & 0xffff, data())) },
    ];
  })();
  const save = async (s: SaveAs) => { setSaveOpen(false); if (range) onSave(`${saveName(range)}.${s.ext}`, await s.make()); };
  // the selection made whole: shown only when that is more (or other) than it is. A bitmap is the 8000 bytes from the
  // start of the grid's frame, and a part of a bitmap is drawn whole again, so the selection can be seen
  const whole = kind === 'chars' ? { label: 'Whole charset (2 KB)', title: 'The 2 KB charset the selection starts in, as the VIC sees it', of: charsetAround }
    : kind === 'bitmap' ? {
      label: 'Whole bitmap (8000 bytes)', title: !wholeWin ? `All of the bitmap, 40 × 25 cells, drawn whole again (${winText(win)} now)` : 'All 25 rows of the bitmap the selection starts in',
      of: (a: Addr) => { const s = cellOf(L, a)?.start ?? bitmapAround(a).start; return { start: s, end: s + BITMAP_BYTES }; },
    }
      : kind === 'screens' ? { label: 'With the sprite pointers (1 KB)', title: 'The screen and the 24 bytes after it: 16 unused and the 8 sprite pointers', of: (a: Addr) => ({ start: a, end: a + 0x400 }) }
        : kind === 'fontrows' ? { label: `All ${L.rows} rows`, title: 'The fonts of every row, from the first to the last', of: () => ({ start: L.offset, end: rowAddr(L, L.rows) }) } : null;
  const wholeOf = whole && range ? (r => ({ start: r.start, end: Math.min(L.size, r.end) }))(whole.of(range.start)) : null;
  /** the selection, in the colours it is drawn in, to the library or to Paint (a part of a bitmap: the bitmap's 8000 bytes with only that part's) */
  const give = (to: NonNullable<MemoryGfxProps['onLibrary']>) => {
    if (!range || (kind !== 'chars' && kind !== 'sprites' && kind !== 'bitmap')) return;
    const fromMem = kind === 'bitmap' && memCells ? { screen: colorMem.screen, color: colorMem.color } : undefined;
    if (kind === 'bitmap' && !wholeWin) { const f = frameOf(range.start); to({ start: f, end: f + BITMAP_BYTES }, kind, mc, colors, windowBitmap(A.mem, f, win), fromMem); }
    else to(range, kind, mc, colors, undefined, fromMem);
  };
  const takeWhole = () => {
    if (!wholeOf) return;
    if (kind === 'bitmap' && !wholeWin) {
      set(WHOLE_PREFS);
      // drawn whole: the bitmap at the top of the picture (after `set`, which takes a scroll just made first)
      topAt.current = wholeOf.start;
    }
    anchor.current = wholeOf.start; onSelect(wholeOf.start, wholeOf.end);
  };

  const now = <>
    <b>{GFX_MODES.find(m => m.key === kind)!.label}</b>
    <span>{kind === 'bitmap' ? `${win.rows * win.cols * 8} bytes each` : SHOWS[kind]}</span>
    {kind === 'chars' || kind === 'sprites' || kind === 'screens' ? <span>{cols} a row</span> : kind === 'fontrows' ? <span>{rowCount} rows</span>
      : <span>{win.rows} {win.rows === 1 ? 'row' : 'rows'}{win.cols < BITMAP_COLS ? ` × ${win.cols} ${win.cols === 1 ? 'column' : 'columns'}` : ''}</span>}
    <span>{mc ? 'multicolour' : 'hires'}</span>
    <span>{zoom}×</span>
  </>;
  return (
    <div className="gfxv" ref={root} tabIndex={-1} onKeyDown={key} aria-label="Memory as graphics">
      {live && <p className="gfxv-live small" role="status"><span className="where-tag k-live">LIVE</span>{live}</p>}
      <ViewModes label="Show memory as" modes={modes} value={kind} onChange={k => set({ kind: k })} now={now}
        aside={<>
        {drawable && <OptGroup title="Draw" className="gfxv-draw">
          <label className="check gfxv-mc" title="Draw in the graphics: a click or a drag sets pixels (hires: the colour the first pixel did not have; multicolour: the pen; the right button: the background). When the button is let go the lines of the sources that write the bytes change (.byte lines, or a file a line loads)">
            <input type="checkbox" checked={drawOn} onChange={e => setDrawOn(e.target.checked)} /><span>Draw</span></label>
          {drawOn && mc && [0, 1, 2, 3].map(v => <button key={v} type="button" className={cx('gfxv-pen', pen === v && 'on')} aria-pressed={pen === v} aria-label={`Pen ${v.toString(2).padStart(2, '0')}`}
            title={`Draw the bit pair ${v.toString(2).padStart(2, '0')}`} style={{ background: C64[[colors.bg, colors.mc1, colors.mc2, colors.fg][v]] }} onClick={() => setPen(v)} />)}
        </OptGroup>}
        {/* the settings, in a box under View (spec 14.5, Vyns inställningar) */}
        <ViewBox label="Graphics view" onClose={() => root.current?.focus()}
          title={`How the memory is drawn: ${kind === 'fontrows' ? 'the screen codes and fonts, ' : ''}the layout, the zoom${kind !== 'fontrows' ? ', the offset' : ''}${kind === 'screens' ? ', the characters' : ''} and the colours`}>
            {kind === 'fontrows' && <OptGroup title="Fonts">
              <AddrField label="Screen codes" aria="First row of the screen" value={rowCodes} labels={R.labels} onSet={a => set({ rowCodes: a })}
                title={`The 40 screen codes every row shows: the first row of the screen${codesLoaded ? '' : `. $${h4(rowCodes)} is not loaded, so the codes are 0-39`}`} />
              <span className="gfxv-field">
                <select className="gfxv-pick" aria-label="Screen codes from a block" title="Take the screen codes from the start of a block the analysis knows; the mouse wheel over it, the arrows beside it or ↑ / ↓ step through the list"
                  value={rowCodes === 0x0400 || A.blocks.some(b => b.start === rowCodes) ? String(rowCodes) : ''} onChange={e => { if (e.target.value) set({ rowCodes: +e.target.value }); }}
                  onWheel={e => { const now = performance.now(); if (!e.deltaY || now - lastWheel.current < 60) return; lastWheel.current = now; stepCodes(Math.sign(e.deltaY)); }}>
                  <option value="" disabled>Blocks…</option>
                  {!screenBlock && <option value={0x0400}>$0400 · the C64's screen</option>}
                  {codeBlocks.map(g => <optgroup key={g.kind} label={kindInfo(g.kind).label}>{g.blocks.map(b => <option key={b.start} value={b.start}>${h4(b.start)}{R.labels.get(b.start) ? ` ${R.labels.get(b.start)!.name}` : ''} · {b.end - b.start} bytes</option>)}</optgroup>)}
                </select>
                <button className="icon-btn small" aria-label="Previous block" title="The block above in the list" disabled={codeAt === 0} onClick={() => stepCodes(-1)}><Icon name="up" size={14} /></button>
                <button className="icon-btn small" aria-label="Next block" title="The block below in the list" disabled={codeAt === codeOrder.length - 1} onClick={() => stepCodes(1)}><Icon name="down" size={14} /></button>
              </span>
              {!codesLoaded && <span className="muted small" title="The screen is not in the loaded files (it is filled at run time, say): every row shows characters 0-39">not loaded: 0–39</span>}
              <AddrField label="First font" aria="Font of the first row" value={rowFonts} labels={R.labels} onSet={a => set({ rowFonts: a })}
                title="The font (256 characters, 2 KB) of the first row; each next row has the font 2 KB after it, where a font can be" />
              <label className="check gfxv-mc" title={`Pass over 2 KB where no font can be, so the row takes the next 2 KB: ${NO_FONT.map(z => `$${h4(z.start)}-$${h4(z.end - 1)} (${z.why})`).join(', ')}`}>
                <input type="checkbox" checked={rowSkip} onChange={e => set({ rowSkip: e.target.checked })} /><span>Skip where no font can be</span></label>
              {fontRows.skipped.length > 0 && <span className="muted small" title={fontRows.skipped.map(z => `$${h4(z.at)}: ${z.why}`).join('\n')}>skipped {fontRows.skipped.map(z => `$${h4(z.at)}`).join(', ')}</span>}
              <label className="gfxv-field">Rows<select aria-label="Rows" value={rowCount} onChange={e => set({ rowCount: +e.target.value })}>{Array.from({ length: FONT_ROWS }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}</select></label>
            </OptGroup>}
            <OptGroup title="Layout">
              {kind === 'chars' && <CountField value={cols} presets={COLS.chars} max={MAX_CHAR_COLS} aria="Characters per row" onSet={n => set({ charCols: n })} />}
              {kind !== 'bitmap' && kind !== 'fontrows' && kind !== 'chars' && <label className="gfxv-field">Per row<select aria-label="Cells per row" value={cols} onChange={e => set(kind === 'sprites' ? { spriteCols: +e.target.value } : { screenCols: +e.target.value })}>{COLS[kind].map(n => <option key={n} value={n}>{n}</option>)}</select></label>}
              {kind === 'bitmap' && <>
                <SpanField label="Rows" what="row" first={win.top} last={win.top + win.rows - 1} max={BITMAP_ROWS - 1} onSet={(a, b) => set({ bitmapTop: a, bitmapRows: b - a + 1 })}
                  title="The character rows of every bitmap that are drawn (8 pixel lines, 320 bytes each), the first and the last, 0-24 as the VIC counts them: fewer for a picture smaller than the screen, a logo in the middle say. A click then selects only those bytes" />
                <SpanField label="Columns" what="column" first={win.left} last={win.left + win.cols - 1} max={BITMAP_COLS - 1} onSet={(a, b) => set({ bitmapLeft: a, bitmapCols: b - a + 1 })}
                  title="The columns of every bitmap that are drawn (8 pixels, 8 bytes each), the first and the last, 0-39 as the VIC counts them. Narrower than the bitmap, Mark as marks only the bytes drawn, a block per character row, so what is beside them (code, say) keeps its type" />
                {!wholeWin && <button className="btn small ghost" title="Draw all of every bitmap again: rows 0-24, columns 0-39" onClick={() => set(WHOLE_PREFS)}>All</button>}
              </>}
              <label className="gfxv-field">Zoom<select aria-label="Zoom" value={zoom} onChange={e => set({ zoom: +e.target.value })}>{[1, 2, 3, 4].map(z => <option key={z} value={z}>{z}×</option>)}</select></label>
              {kind !== 'fontrows' && <span className="gfxv-field" title="Move the grid by bytes, for data that does not start on a cell boundary">Offset
                <button className="icon-btn" aria-label="Offset back one byte" onClick={() => set({ offset: offset - 1 })}><Icon name="left" size={13} /></button>
                <span className="mono">{L.offset}</span>
                <button className="icon-btn" aria-label="Offset forward one byte" onClick={() => set({ offset: offset + 1 })}><Icon name="right" size={13} /></button></span>}
            </OptGroup>
            {kind === 'screens' && <OptGroup title="Characters">
              <label className="gfxv-field" title={rom && !rom.found && screenFont.startsWith('rom') ? `VICE's character ROM was not found (looked for ${rom.path || 'it beside the VICE in Settings → Toolchain'}): the built-in letters are drawn` : 'The characters the screen codes are drawn with'}>Charset
                <select aria-label="Draw screens with" value={screenFont} onChange={e => set({ screenFont: e.target.value })}>
                  <option value="rom">C64 ROM, upper case{rom && !rom.found ? ' (not found)' : ''}</option>
                  <option value="rom-lower">C64 ROM, lower case{rom && !rom.found ? ' (not found)' : ''}</option>
                  <option value="builtin">Built-in letters and digits</option>
                  {charsets.length > 0 && <optgroup label="Charsets found">{charsets.map(b => <option key={b.start} value={`$${h4(b.start)}`}>{fmt(b.start)}{R.labels.get(b.start) ? ` ${R.labels.get(b.start)!.name}` : ''}</option>)}</optgroup>}
                  <optgroup label="2 KB of memory at">{Array.from({ length: 32 }, (_, i) => i * 0x800).filter(a => !charsets.some(b => b.start === a)).map(a => <option key={a} value={`$${h4(a)}`}>${h4(a)}</option>)}</optgroup>
                </select></label>
            </OptGroup>}
            <OptGroup title="Colours">
              <label className="check gfxv-mc" title={kind === 'screens' ? 'Draw the characters multicolour: pairs of bits, each two pixels wide' : `Draw multicolour: pairs of bits, each two pixels wide. ${kind === 'sprites' ? 'Sprite data' : kind === 'bitmap' ? 'A bitmap' : 'A charset'} the selection is in is drawn so ${source ? 'too: its mark in the source says multicolor or hires' : 'in the listing too, and Mark as takes it with it'}`}><input type="checkbox" checked={mc} onChange={e => { set({ mc: e.target.checked }); if (range && kind !== 'screens') onMulticolor?.(range, kind, e.target.checked); }} /><span>Multicolor</span></label>
              <label className="check gfxv-mc" title="Bytes in a block that is already graphics (Charset, Sprite data, Bitmap or Screen matrix, set by the analysis or by you) are drawn tinted orange, the graphics colour, so what is left to find stands out. Saved files keep their own colours">
                <input type="checkbox" checked={marked} onChange={e => set({ marked: e.target.checked })} /><i className="gfxv-marked" style={{ background: `rgb(${MARKED_TINT.join(',')})` }} /><span>Marked graphics</span></label>
              {snapVic && <label className="check gfxv-mc" title={`Draw in the colours the snapshot's VIC-II had when VICE saved it: ${VIC_COLOURS_OF[kind]}. The screen it showed ($${h4(snapVic.st.screen)})${snapVic.st.bmm ? ` and its bitmap ($${h4(snapVic.st.bitmap)})` : ''} are drawn cell by cell in their own colours, as on the C64. Picking a colour here draws in your colours instead`}>
                <input type="checkbox" checked={vicColors} onChange={e => set({ vicColors: e.target.checked })} /><span>Snapshot's VIC</span></label>}
              {(['bg', 'fg', ...(mc ? ['mc1', 'mc2'] : [])] as (keyof GfxPrefs['colors'])[]).map(k => (
                <label key={k} className="gfxv-field gfxv-color" title={`${k === 'bg' ? 'Background (00)' : k === 'fg' ? (mc ? 'Color 11' : 'Foreground') : k === 'mc1' ? 'Color 01' : 'Color 10'}`}>
                  {k.toUpperCase()}<i style={{ background: C64[colors[k]] }} /><select aria-label={`Color ${k}`} value={colors[k]} onChange={e => set({ colors: { ...colors, [k]: +e.target.value }, vicColors: false })}>{C64_NAMES.map((n, i) => <option key={i} value={i}>{n}</option>)}</select>
                </label>
              ))}
            </OptGroup>
            {kind === 'bitmap' && <OptGroup title="Colours in memory" className="gfxv-cmem">
              <button className="btn small" aria-label="Find the colours in memory"
                title={`Look in memory for the colours of the bitmap ${range ? 'the selection starts in' : 'at the top of the picture'}: its screen matrix${mc ? ' (the colours of 01 and 10) and the 1000 bytes that go to colour RAM, $d800 (the colour of 11)' : ' (the colours of set and clear bits)'}. Looked at: where a paint program's file has them, the screens and the tables copied to $d800 the analysis knows, and every 1000 loaded bytes that fit the bitmap's cells (cells that do not show a colour mostly have one value there). The likeliest is taken; the arrows step through the others`}
                onClick={findColors}><Icon name="search" size={13} />Find</button>
              {mc && <ColorMemField label="Colour RAM" aria="Colour RAM in memory" what="the 1000 bytes that go to colour RAM ($d800): the colour of 11 in each cell" value={colorMem.color} list={found?.colors ?? null} fmt={fmt} labels={R.labels} resolve={resolve}
                onSet={a => setColorMem({ color: a })} onStep={d => stepFound('color', d)} onShow={onShow} />}
              <ColorMemField label="Screen" aria="Screen matrix in memory" what={mc ? 'the screen matrix (1000 bytes): the colours of 01 (high nibble) and 10 (low nibble) in each cell' : 'the screen matrix (1000 bytes): the colours of set bits (high nibble) and clear bits (low nibble) in each cell'} value={colorMem.screen} list={found?.screens ?? null} fmt={fmt} labels={R.labels} resolve={resolve}
                onSet={a => setColorMem({ screen: a })} onStep={d => stepFound('screen', d)} onShow={onShow} />
              {(found || memCells) && <span className="gfxv-cmem-note muted small" aria-live="polite" title={found ? FIT_HELP : undefined}>
                {mc && foundText('color') && <span>Colour RAM · {foundText('color')}</span>}
                {foundText('screen') && <span>Screen · {foundText('screen')}</span>}
                {!found && <span>Every bitmap is drawn in these colours, cell by cell. Save… and Add to library take them</span>}
              </span>}
            </OptGroup>}
        </ViewBox>
        {bank && <BankPick {...bank} />}{kind !== 'fontrows' && <form className="gfxv-go" onSubmit={e => { e.preventDefault(); go(); }}>
          <input aria-label="Go to address, label or range" className={cx('mono', gotoErr && 'bad')} value={goto} title={gotoErr ?? 'Go to an address, a label or a range ($2000-$27ff)'} placeholder="$3000, label, range" spellCheck={false} onChange={e => { setGoto(e.target.value); setGotoErr(null); }} />
          <button className="btn small" type="submit"><Icon name="target" size={13} />Go</button>
        </form>}</>} />
      <div className="gfxv-sel" role="status">
        {drawing ? <span className="muted">Click or drag to draw{mc ? ' with the pen' : ': a pixel turns the other colour'}; the right button draws the background. The lines that write the bytes change in the sources when the button is let go.</span> : range ? <>
          <span><b className="mono">{fmt(range.start)}–{fmt(range.end - 1)}</b> <span className="muted">({range.end - range.start} bytes) · {blockText(range.start)}</span></span>
          <span className="grow" />
          {whole && wholeOf && (wholeOf.start !== range.start || wholeOf.end !== range.end || (kind === 'bitmap' && !wholeWin)) && <button className="btn small" title={whole.title} onClick={takeWhole}>{whole.label}</button>}
          {!source && marks.map(([id, label], i) => <button key={id} className={cx('btn small', i === 0 && 'primary')}
            title={pieces && pieces.length > 1 ? `Marks the bytes drawn: ${pieces.length} stretches of ${win.cols * 8} bytes, one a character row, each a block of its own. The bytes between them keep their types` : undefined}
            onClick={() => onMark(id, pieces?.length === 1 ? pieces[0] : range, kind === 'screens' ? undefined : mc, pieces ?? undefined)}>Mark as {label}</button>)}
          {!source && <button className="btn small" disabled={!gfxIn.length} title={unmarkTitle} onClick={() => onUnmark(range)}>Unmark</button>}
          {onLibrary && (kind === 'chars' || kind === 'sprites' || kind === 'bitmap') && <button className="btn small" title={kind === 'bitmap' ? 'Keep a copy of the bitmap the selection starts as a picture in the library (the Library tab), for every project: its screen and colour RAM from where they are found in memory, or in these colours'
            : `Keep a copy of the selection as ${kind === 'chars' ? 'a charset' : 'sprites'} in the library (the Library tab), in these colours, for every project`}
            onClick={() => give(onLibrary)}><Icon name="library" size={13} />Add to library</button>}
          {onPaint && (kind === 'chars' || kind === 'sprites' || kind === 'bitmap') && <button className="btn small" title={`A copy of the ${kind === 'bitmap' ? 'bitmap the selection starts' : 'selection'}, in these colours, opened in Paint to draw on: the program stays as it is`} onClick={() => give(onPaint)}><Icon name="brush" size={13} />Open in Paint</button>}
          <span className="gfxv-save" ref={saveRef}>
            <button className="btn small" aria-haspopup="menu" aria-expanded={saveOpen} onClick={() => setSaveOpen(o => !o)} title="Save the selection as a file"><Icon name="download" size={13} />Save…</button>
            {saveOpen && <div className="gfxv-menu" role="menu" aria-label="Save the selection as">
              {saveAs.map(s => <button key={s.id} role="menuitem" onClick={() => void save(s)}>{s.label}</button>)}
            </div>}
          </span>
          <button className="btn small ghost" onClick={() => onShow(range.start)}><Icon name={source ? 'code' : 'list'} size={13} />{source ? 'Show in the source' : 'Show in listing'}</button>
        </> : <>
          {/* (one line, the rest under the ?: spec 14.1, Hjälptexterna) */}
          <span className="muted gfxv-short">{kind === 'fontrows' ? 'Each row in its own font: click a row to select its font' : `Click a ${NAMES[kind]} to select it, Shift+click or drag for more`}</span>
          <HelpTip label="How to use Graphics" onClose={() => root.current?.focus()}>{kind === 'fontrows' ? <>Each row is drawn with its own font, 2 KB after the font of the row above (passing over memory where no font can be), and the same 40 screen codes. Click a row to select its font, Shift+click or drag for more. Dark rows are not loaded{marked ? ', orange ones already graphics' : ''}.</> : <>Click a {NAMES[kind]} to select it, Shift+click or drag for more{source ? '; Show in the source goes to the line that writes it, Save… and Add to library keep a copy' : ', then mark it as the graphics it is'}.{kind === 'screens' ? ' Go to an address and a screen starts there; hold Ctrl over a screen to see it alone in the whole window.' : ''} Dark cells are not loaded{marked ? ', orange ones already graphics' : ''}.</>}</HelpTip>
        </>}
      </div>
      <div className="gfxv-scroll" ref={scroller} onScroll={onScroll}>
        <div className="gfxv-inner" style={{ height: L.height * zoom }}>
          <div className={cx('gfxv-gutter', parts && 'banks')} aria-hidden="true">
            {Array.from({ length: L.rows }, (_, r) => {
              // with every bank: a bank's first row is marked, and its address always written
              const a = rowAddr(L, r), b = a < L.size ? blockAt(a) : null, first = !!parts && (r === 0 || rowAddr(L, r - 1) >> 16 !== a >> 16);
              return <div key={r} className={cx('gfxv-row', first && 'bank-top')} data-addr={a < L.size ? h4(a) : undefined} style={{ top: r * rowH, height: rowH }}>
                <i style={b ? { background: `var(--g-${groupOfKind(b.type)})` } : undefined} />{(r % every === 0 || first) && a < L.size && <span>{fmt(a)}</span>}
              </div>;
            })}
          </div>
          <div className={cx('gfxv-canvas', drawing && 'draw')} style={{ width: L.width * zoom, height: L.height * zoom }} onMouseDown={down} onMouseMove={move} onMouseLeave={() => { setHover(null); setHoverAt(null); }} onMouseUp={() => { dragging.current = false; }}
            onDoubleClick={e => { if (drawing) return; const { x, y } = point(e); const a = byteAt(L, x, y); if (a != null) onShow(a); }} onContextMenu={e => { if (drawing) e.preventDefault(); }}>
            <canvas ref={canvas} width={L.width} height={Math.max(1, (bandRows.to - bandRows.from) * stepY)} style={{ position: 'absolute', left: 0, top: bandRows.from * rowH, width: L.width * zoom, height: (bandRows.to - bandRows.from) * rowH }} aria-label={kind === 'fontrows' ? 'A font per row' : `Memory as ${kind}`} />
            {rects.map((r, i) => <div key={i} className="gfxv-selrect" style={{ left: r.x * zoom, top: r.y * zoom, width: r.w * zoom, height: r.h * zoom }} />)}
          </div>
        </div>
      </div>
      <div className="gfxv-info mono small">{hoverText ?? (cursor != null ? `cursor ${fmt(cursor)} · ${blockText(cursor)}` : ' ')}</div>
      {focus != null && (() => {
        const p = kind === 'screens' ? screenPointer(focus) : null, last = Math.min(L.size, focus + cellBytes(L)) - 1;
        return <CellFocus L={L} at={focus} mem={A.mem} shades={shades} mc={mc} colors={colors} cells={cells} font={kind === 'screens' ? font : undefined} label={`The ${NAMES[kind]} at ${fmt(focus)}`}>
          <span><b>{fmt(focus)}–{fmt(last)}</b>{p ? ` · $d018 = $${p.d018.toString(16)}x in VIC bank ${p.bank}` : ''} · {blockText(focus)}</span>
          <span className="gfx-focus-keys">Wheel: the {NAMES[kind]} before or after · click: select it · let go of Ctrl to close</span>
        </CellFocus>;
      })()}
    </div>
  );
}

/** one cell (a screen) over the whole window, as large as it fits: drawn as the tab draws it (not loaded bytes dark) but
 *  in its own colours, without the tint of marked graphics. It lets the pointer through, so Ctrl let go finds the tab as
 *  it was */
function CellFocus({ L, at, mem, shades, mc, colors, cells, font, label, children }: { L: GfxLayout; at: Addr; mem: Uint8Array; shades: Uint8Array; mc: boolean; colors: GfxColors; cells?: CellColors; font?: Uint8Array; label: string; children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d'); if (!ctx) return;
    const G = cellLayout(L, at), img = ctx.createImageData(G.width, G.height);
    drawMemory(img.data, G, mem, a => (shades[a] === NOT_LOADED ? NOT_LOADED : LOADED), mc, colors, font, undefined, 0, G.rows, cells);
    ctx.putImageData(img, 0, 0);
  }, [L, at, mem, shades, mc, colors, cells, font]);
  return createPortal(
    <figure className="gfx-focus" aria-label={label}>
      <canvas ref={canvas} width={L.cellW} height={L.cellH} />
      <figcaption className="mono">{children}</figcaption>
    </figure>,
    document.body,
  );
}

/** Where a part of the bitmaps' colours is in memory (the screen matrix or the colour RAM table): an address typed as
 *  hex or a label (Enter or leaving the field takes it; empty: none, the view's colours), stepped a byte with the arrow
 *  keys or the mouse wheel and a row of 40 with Shift (to find the byte a table starts at by eye), the arrows beside it
 *  through the places Find found (`list`), then Show in the listing and Clear */
function ColorMemField({ label, aria, what, value, list, fmt, labels, resolve, onSet, onStep, onShow }: {
  label: string; aria: string; what: string; value: Addr | null; list: readonly ColorsFound[] | null; fmt: (a: Addr) => string; labels: RenderResult['labels'];
  resolve?: (a: Addr, bank: number | null) => Addr; onSet: (a: Addr | null) => void; onStep: (d: number) => void; onShow: (a: Addr) => void;
}) {
  const shown = value == null ? '' : fmt(value);
  const [text, setText] = useState(shown);
  const [err, setErr] = useState<string | null>(null);
  const lastWheel = useRef(0), typed = useRef(false);
  useEffect(() => { setText(shown); setErr(null); typed.current = false; }, [shown]);
  const take = () => {
    if (!typed.current) return;
    typed.current = false;
    if (!text.trim()) { onSet(null); return; }
    const t = parseGoto(text, n => { for (const [a, l] of labels) if (l.name === n) return a; return undefined; }, resolve);
    if ('error' in t) { setErr(t.error); typed.current = true; return; }
    const a = 'addr' in t ? t.addr : t.start;
    if (a === value) setText(shown); else onSet(a);
  };
  /** a step inside the 64 KB the address is in (a bank's own) */
  const step = (d: number) => { if (value == null) return; const base = value - (value & 0xffff), a = (value & 0xffff) + d; if (a >= 0 && a + 1000 <= 0x10000) { typed.current = false; onSet(base + a); } };
  const n = list?.length ?? 0;
  return (
    <span className="gfxv-field gfxv-cmem-field" title={err ?? `Where ${what}. An address or a label; empty: the view's colours. ↑ / ↓ or the mouse wheel step it a byte, with Shift a row of 40`}>{label}
      <input aria-label={aria} className={cx('mono gfxv-addr', err && 'bad')} value={text} placeholder="none" spellCheck={false}
        onChange={e => { setText(e.target.value); setErr(null); typed.current = true; }} onBlur={take}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); take(); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); step((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 40 : 1)); }
        }}
        onWheel={e => { const now = performance.now(); if (!e.deltaY || now - lastWheel.current < 60) return; lastWheel.current = now; step((e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 40 : 1)); }} />
      <button className="icon-btn small" aria-label={`Previous ${label} found`} title={n ? 'The place found before this one' : 'Find first: the arrows step through the places found'} disabled={n < 1} onClick={() => onStep(-1)}><Icon name="up" size={14} /></button>
      <button className="icon-btn small" aria-label={`Next ${label} found`} title={n ? 'The next place found' : 'Find first: the arrows step through the places found'} disabled={n < 1} onClick={() => onStep(1)}><Icon name="down" size={14} /></button>
      <button className="icon-btn small" aria-label={`Show the ${label} in the listing`} title="Show these 1000 bytes in the listing" disabled={value == null} onClick={() => { if (value != null) onShow(value); }}><Icon name="list" size={14} /></button>
      <button className="icon-btn small" aria-label={`No ${label} from memory`} title="Take none from memory: the view's colours" disabled={value == null} onClick={() => onSet(null)}><Icon name="x" size={14} /></button>
    </span>
  );
}

/** the character rows or columns of a bitmap that are drawn, the first and the last, counted from 0 as the VIC counts
 *  them. A first past the last takes the last with it, and a last before the first the first */
function SpanField({ label, what, first, last, max, title, onSet }: { label: string; what: string; first: number; last: number; max: number; title: string; onSet: (first: number, last: number) => void }) {
  return (
    <span className="gfxv-field" title={title}>{label}
      <NumField aria={`First bitmap ${what}`} value={first} max={max} onSet={n => onSet(n, Math.max(n, last))} />
      <span className="muted">–</span>
      <NumField aria={`Last bitmap ${what}`} value={last} max={max} onSet={n => onSet(Math.min(first, n), n)} />
    </span>
  );
}

/** a number from 0 to `max`, typed in (Enter or leaving the field takes it) or stepped with the arrow keys or the mouse
 *  wheel (a step at most every 60 ms, so a touchpad does not race). Only text typed is taken: leaving the field right
 *  after a step does not take the number it showed before the step came back (that undid the step) */
function NumField({ aria, value, max, onSet }: { aria: string; value: number; max: number; onSet: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const [bad, setBad] = useState(false);
  const lastWheel = useRef(0), typed = useRef(false);
  useEffect(() => { setText(String(value)); setBad(false); typed.current = false; }, [value]);
  const take = () => {
    if (!typed.current) return;
    const t = text.trim(), n = Number(t);
    if (!t || !Number.isInteger(n) || n < 0 || n > max) { setBad(true); return; }
    typed.current = false; setBad(false);
    if (n !== value) onSet(n); else setText(String(n));
  };
  const step = (d: number) => { const n = Math.min(max, Math.max(0, value + d)); typed.current = false; setBad(false); setText(String(n)); if (n !== value) onSet(n); };
  return (
    <input aria-label={aria} className={cx('mono gfxv-addr gfxv-num', bad && 'bad')} value={text} inputMode="numeric" spellCheck={false}
      title={bad ? `A whole number from 0 to ${max}` : `0 to ${max}: Enter takes it, the arrow keys or the mouse wheel step it`}
      onChange={e => { setText(e.target.value); setBad(false); typed.current = true; }} onBlur={take}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); take(); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); }
      }}
      onWheel={e => { const now = performance.now(); if (!e.deltaY || now - lastWheel.current < 60) return; lastWheel.current = now; step(e.deltaY < 0 ? 1 : -1); }} />
  );
}

/** an address typed as hex or a label, taken on Enter or when the field loses the focus */
/** "Per row" with the usual counts and Other…, where any count from 1 to `max` is typed in (Enter or leaving the
 *  field takes it, the arrow keys step it) */
function CountField({ value, presets, max, aria, onSet }: { value: number; presets: number[]; max: number; aria: string; onSet: (n: number) => void }) {
  const [other, setOther] = useState(!presets.includes(value));
  const [text, setText] = useState(String(value));
  const [bad, setBad] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => { setText(String(value)); setBad(false); if (!presets.includes(value)) setOther(true); }, [value, presets]);
  const take = (t = text) => {
    const n = Number(t.trim());
    if (!Number.isInteger(n) || n < 1 || n > max) { setBad(true); return; }
    setBad(false);
    if (n !== value) onSet(n); else setText(String(n));
  };
  return (
    <span className="gfxv-field">Per row
      <select aria-label="Cells per row" value={other ? 'other' : value} onChange={e => {
        if (e.target.value === 'other') { setOther(true); setTimeout(() => input.current?.select(), 0); } else { setOther(false); onSet(+e.target.value); }
      }}>
        {presets.map(n => <option key={n} value={n}>{n}</option>)}
        <option value="other">Other…</option>
      </select>
      {other && <input ref={input} aria-label={aria} className={cx('mono gfxv-addr gfxv-count', bad && 'bad')} value={text} inputMode="numeric" spellCheck={false}
        title={bad ? `A whole number from 1 to ${max}` : `1 to ${max}: Enter takes it, the arrow keys step it`}
        onChange={e => { setText(e.target.value); setBad(false); }} onBlur={() => take()}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); take(); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const n = Math.min(max, Math.max(1, (Number(text) || value) + (e.key === 'ArrowUp' ? 1 : -1)));
            setText(String(n)); take(String(n));
          }
        }} />}
    </span>
  );
}

function AddrField({ label, aria, value, labels, title, onSet }: { label: string; aria: string; value: Addr; labels: RenderResult['labels']; title: string; onSet: (a: Addr) => void }) {
  const [text, setText] = useState(`$${h4(value)}`);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setText(`$${h4(value)}`); setErr(null); }, [value]);
  const take = () => {
    const t = parseGoto(text, n => { for (const [a, l] of labels) if (l.name === n) return a; return undefined; });
    if ('error' in t) { setErr(t.error); return; }
    const a = 'addr' in t ? t.addr : t.start;
    if (a === value) setText(`$${h4(a)}`); else onSet(a);
  };
  return (
    <label className="gfxv-field" title={err ?? title}>{label}
      <input aria-label={aria} className={cx('mono gfxv-addr', err && 'bad')} value={text} spellCheck={false}
        onChange={e => { setText(e.target.value); setErr(null); }} onBlur={take} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); take(); } }} />
    </label>
  );
}
