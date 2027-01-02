/* Per-user UI preferences, persisted in localStorage. */
import { create } from 'zustand';
import { asmFormatRules, commentPrefs, DEFAULT_PACK, MONITOR_PER_ROW, type AsmFormatRules, type BlockKind, type CommentPrefs, type MonitorMode, type MonitorPerRow, type PackPrefs } from '@mimir/core';
import { store } from '../lib/util';
import { bitmapWindowOf, spriteColsOf } from '../lib/gfxview';
import { codeColorsOf, type CodeColors } from '../lib/codecolors';
import { CODE_LIB_PART, SCRIPTS_PART, codeLibPartOf, scriptsPartOf } from '../lib/dockparts';
export { CODE_LIB_PART, DOCK_ROOM, SCRIPTS_PART, codeLibPartOf, dockParts, scriptsPartOf } from '../lib/dockparts';

export type Theme = 'dark' | 'light';
export type EditorTab = 'listing' | 'drive' | 'source' | 'spec' | 'gfx' | 'mem' | 'scripts' | 'git' | 'library' | 'asm' | 'guide' | 'manual' | 'cheats' | 'tracker' | 'spin' | 'cart' | 'paint';
export type BottomTab = 'log' | 'messages' | 'problems' | 'xrefs' | 'irqs' | 'relocs' | 'breaks' | 'debug' | 'spindle' | 'bitfire' | 'booze' | 'sparkle' | 'krill' | 'iffl' | 'covert' | 'dloc' | 'pirateslayer' | 'paraprotect' | 'diskspeed' | 'tape' | 'stats' | 'build' | 'mcp';
export type Activity = 'explorer' | 'blocks' | 'symbols' | 'bookmarks' | 'pack' | 'codelib';
export interface Sizes { side: number; insp: number; bottom: number }
/** the inspector (the panel on the right): always open, or folded into a strip at the right edge that opens it over the
 *  editor when it is needed and folds it in again at a click outside it */
export type InspectorMode = 'open' | 'auto';
/** how the Explorer lists the mounted disk: Mimir's own list, or the C64's screen after LOAD"$",8 and LIST (its font,
 *  PETSCII and colours) */
export type DiskLook = 'mimir' | 'c64';
/** where Build & Run and the Assembler's Run start the program (UiState.runIn) */
export type RunIn = 'mimir' | 'vice';
/** what the listing's left column shows: the memory address of the line, or its line number in the .asm file */
export type Gutter = 'addr' | 'line';
/** the Graphics tab: memory as characters, sprites or bitmaps, and how it is drawn */
export interface GfxPrefs {
  kind: 'chars' | 'sprites' | 'bitmap' | 'screens' | 'fontrows';
  charCols: number; spriteCols: number; screenCols: number; zoom: number; mc: boolean; offset: number;
  colors: { bg: number; fg: number; mc1: number; mc2: number };
  /** a project opened from a VICE snapshot is drawn in the colours its VIC-II had (lib/vicgfx.ts) instead of `colors` */
  vicColors: boolean;
  /** what screens are drawn with: VICE's character ROM ('rom', 'rom-lower'), the built-in letters ('builtin') or the
   *  2 KB of memory at an address ('$3000') */
  screenFont: string;
  /** a font per row: where the 40 screen codes are, the first row's font (the next rows' follow 2 KB apart), how many rows,
   *  and whether memory where no font can be is passed over */
  rowCodes: number; rowFonts: number; rowCount: number; rowSkip: boolean;
  /** bitmaps: the part of each that is drawn and selected (lib/gfxview BitmapWindow): character rows from `bitmapTop`
   *  (0-24), `bitmapRows` of them (1-25), and columns from `bitmapLeft` (0-39), `bitmapCols` of them (1-40). Less than
   *  the whole for a picture smaller than the screen, a logo in the middle of it */
  bitmapTop: number; bitmapRows: number; bitmapLeft: number; bitmapCols: number;
  /** bytes in a block already marked as graphics (charset, sprites, bitmap, screen matrix) are drawn tinted orange */
  marked: boolean;
  /** the version of these settings (2: 40 characters a row is the default) */
  v?: number;
}
const GFX_KINDS: readonly GfxPrefs['kind'][] = ['chars', 'sprites', 'bitmap', 'screens', 'fontrows'];
const GFX_DEFAULTS: GfxPrefs = { kind: 'chars', charCols: 40, spriteCols: 8, screenCols: 1, zoom: 2, mc: false, offset: 0, colors: { bg: 0, fg: 1, mc1: 15, mc2: 12 }, vicColors: true, screenFont: 'rom', rowCodes: 0x0400, rowFonts: 0x2000, rowCount: 25, rowSkip: true, bitmapTop: 0, bitmapRows: 25, bitmapLeft: 0, bitmapCols: 40, marked: true };
/** The saved Graphics settings over the defaults. 40 characters a row (a screen's width) became the default: the old
 *  default 32 moves to it once (`v` 2), a count picked before stays. A bitmap's part that does not fit in it fits
 *  (a first row or column outside it is 0, too many rows or columns are the rest of the bitmap), sprites a row that are
 *  not 1-24 are 8. A view that is no more (Animations, saved by an older version) is Characters. */
export function gfxPrefs(saved: Partial<GfxPrefs>): GfxPrefs {
  const p = { ...GFX_DEFAULTS, ...saved, v: 2 };
  if ((saved.v ?? 1) < 2 && saved.charCols === 32) p.charCols = 40;
  const w = bitmapWindowOf({ top: p.bitmapTop, rows: p.bitmapRows, left: p.bitmapLeft, cols: p.bitmapCols });
  p.bitmapTop = w.top; p.bitmapRows = w.rows; p.bitmapLeft = w.left; p.bitmapCols = w.cols;
  p.spriteCols = spriteColsOf(p.spriteCols);
  if (!GFX_KINDS.includes(p.kind)) p.kind = 'chars';
  for (const k of ['animCols', 'animSpeed']) delete (p as Record<string, unknown>)[k];
  return p;
}
/** the Memory tab: VICE's m, i (PETSCII) or ii (screen codes), each as hex and text with `perRow` bytes a row, which
 *  character set, block colours */
export interface MonPrefs { mode: MonitorMode; perRow: MonitorPerRow; lower: boolean; colors: boolean }
const MON_DEFAULTS: MonPrefs = { mode: 'm', perRow: 16, lower: false, colors: false };
/** The saved Memory settings over the defaults; bytes a row the tab does not offer are 16. */
export function monPrefs(saved: Partial<MonPrefs>): MonPrefs {
  const p = { ...MON_DEFAULTS, ...saved };
  if (!MONITOR_PER_ROW.includes(p.perRow)) p.perRow = MON_DEFAULTS.perRow;
  return p;
}

interface UiState {
  theme: Theme;
  tab: EditorTab;
  bottom: BottomTab;
  activity: Activity;
  /** the side panel (Explorer, Blocks, Symbols, Bookmarks, Pack) is shown; collapsed, the listing and the other views get its room */
  sidePanel: boolean;
  /** the bottom panel (log, problems, xrefs …) is open. It starts folded to its tab row (spec 14.1): a click on a tab,
   *  Ctrl+J, or something that has to be seen there (a build that fails, what a run showed, cross-references) opens it.
   *  Kept under a key of its own since it was open by default, so that a panel left open then starts folded once */
  panelOpen: boolean;
  inspector: InspectorMode;
  /** the same panel in SidTracker, where it has the shortcuts (spec 10.10): always open, or its strip */
  trkKeys: InspectorMode;
  welcome: boolean;
  heatFit: boolean;
  gutter: Gutter;
  /** listing only: show the blocks that are not code disassembled (not persisted: the listing then differs from the export) */
  dataAsCode: boolean;
  /** listing: the 6510 cycles of every instruction, and the cycles of the selected range or block */
  cycles: boolean;
  /** listing: the offset column, where each byte is in the file it was opened from (as in SourceGen) */
  offsets: boolean;
  /** listing: each line's bytes as PETSCII and as screen codes, in two columns at its right (V) */
  textCols: boolean;
  /** listing: sprites, charsets and bitmaps drawn as they look instead of their .byte rows (Settings → General) */
  gfxPictures: boolean;
  /** the listing and the Assembler's editor: a graph of each data block's values at its start (spec 10, Grafer av data) */
  dataGraphs: boolean;
  /** a packed file is unpacked as it is opened, when its unpacker says it is packed (Settings → General) */
  autoUnpack: boolean;
  /** a new VICE quicksave (Alt+F11 in VICE) is opened when it is written */
  followQuicksave: boolean;
  /** the start screen is shown when the app starts; off: it goes on with what was worked on last */
  startScreen: boolean;
  /** the overview of the analysis opens once the analysis of a file just opened is in (Settings → General, 14.1b) */
  overview: boolean;
  /** the mounted disk's directory as Mimir lists it or as a C64 does (Settings → General) */
  diskLook: DiskLook;
  /** the side panel was folded in for the Library tab, and comes back when another tab is shown; kept, so that it does
   *  after a restart too */
  libFolded: boolean;
  /** marking a range (C, D, W, T …) merges it with the blocks of that type right before and after it (Settings → General) */
  autoMerge: boolean;
  /** a routine the user names is kept by its fingerprint, and other projects get the name suggested (Settings → General,
   *  spec 10.5) */
  learnRoutines: boolean;
  /** the Assembler's editor suggests what most likely comes next at the caret, taken with Tab (Settings → General, spec
   *  10.7) */
  asmSuggest: boolean;
  /** format assist: a line of an Assembler source is laid out by the rules as it is left with Return (Settings →
   *  Format assist, the Assembler's Format button; spec 10.7) */
  formatAssist: boolean;
  /** the rules a source is laid out by (Settings → Format assist) */
  asmFormat: AsmFormatRules;
  /** format assist's scope trace: a line beside a source's code from each branch and JMP to where it goes (Settings →
   *  Format assist, the Format button's menu) */
  scopeTrace: boolean;
  /** the colours of the code: the listing's, the .asm source's and the editors' (Settings → Code colours, lib/codecolors.ts) */
  codeColors: CodeColors;
  /** comment blocks (spec 10.7, Kommentarsblock): the user's own templates, their name for the fields that take it, the
   *  template used last (Insert block → Comment) */
  commentBlocks: CommentPrefs;
  /** how Pack on the start screen packs a file without a project (the packer, format, kind of file …), for the next time */
  quickPack: PackPrefs;
  /** New project makes a git repository in the project's folder too (the box as it was ticked last) */
  newProjectGit: boolean;
  /** where Build & Run (F5) and the Assembler's Run start the program: in Mimir's own C64 (Debug in Mimir going on, the
   *  whole C64) or in VICE; picked on the arrow beside the button (spec 13.2, 10.7) */
  runIn: RunIn;
  /** the side panel's sections opened in this run (by id); not persisted: every section is closed when the app starts */
  sideOpen: string[];
  /** an Assembler project's macro and code libraries at the foot of the Assembler's file list (spec 10.8): open, upward
   *  over the files, or only their line at the foot; kept */
  codeLibDock: boolean;
  /** how much of the file list's height they take while open (CODE_LIB_PART at first, dragged on their edge); kept */
  codeLibPart: number;
  /** the script blocks of an Assembler project's sources at the foot of its file list, over Macros and code (spec
   *  10.7, Skriptblocken i fillistan): open, upward over the files, or only their line; kept */
  scriptsDock: boolean;
  /** how much of the file list's height they take while open (SCRIPTS_PART at first, dragged on their edge); kept */
  scriptsPart: number;
  /** the Blocks view's folders (a block type each) opened in this run; not persisted: every folder is closed when the app starts */
  blkOpen: BlockKind[];
  /** the user's own bookmark colours, for every project: eight places, each #rrggbb or empty */
  bmColors: string[];
  gfx: GfxPrefs;
  /** the Graphics tab's Bitmaps: where the cells' colours are taken from in memory (the screen matrix and the colour RAM
   *  table, spec 14.5 Färgerna i minnet), for the project open; `all`: the addresses are bank addresses (every bank of
   *  a cartridge shown at once). Not persisted, and none again when another program is opened */
  gfxMem: { screen: number | null; color: number | null; all: boolean };
  mon: MonPrefs;
  sizes: Sizes;
  set: (patch: Partial<Omit<UiState, 'set'>>) => void;
}

/** how many colours of their own the user can keep for bookmarks */
export const OWN_BM_COLORS = 8;
/** the saved own bookmark colours: always eight places, those that are not #rrggbb empty */
export const bmColorsOf = (saved: unknown): string[] =>
  Array.from({ length: OWN_BM_COLORS }, (_, i) => { const c = Array.isArray(saved) ? saved[i] : null; return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : ''; });

/** the side panel's fold for the Library tab as it was kept; none kept yet (the version that first folded it kept
 *  nothing), an app closed on the Library tab with the side panel folded in is taken as folded for it */
function libFoldedAtStart(): boolean {
  const kept = store.get<unknown>('kr.libFolded', null);
  if (typeof kept === 'boolean') return kept;
  return store.get<unknown>('kr.tab', 'listing') === 'library' && store.get<unknown>('kr.sidePanel', true) === false;
}

const PERSIST = ['theme', 'tab', 'sidePanel', 'panelOpen', 'inspector', 'trkKeys', 'welcome', 'heatFit', 'gutter', 'cycles', 'offsets', 'textCols', 'gfxPictures', 'dataGraphs', 'autoUnpack', 'followQuicksave', 'startScreen', 'overview', 'diskLook', 'libFolded', 'autoMerge', 'learnRoutines', 'asmSuggest', 'formatAssist', 'asmFormat', 'scopeTrace', 'codeColors', 'commentBlocks', 'quickPack', 'newProjectGit', 'runIn', 'codeLibDock', 'codeLibPart', 'scriptsDock', 'scriptsPart', 'bmColors', 'gfx', 'mon', 'sizes'] as const;

export const useUi = create<UiState>((set) => ({
  theme: store.get<Theme>('kr.theme', 'dark'),
  tab: store.get<EditorTab>('kr.tab', 'listing'),
  bottom: 'log',
  activity: 'explorer',
  sidePanel: store.get('kr.sidePanel', true),
  panelOpen: store.get('kr.bottomPanel', false),
  inspector: store.get<InspectorMode>('kr.inspector', 'open') === 'auto' ? 'auto' : 'open',
  trkKeys: store.get<InspectorMode>('kr.trkKeys', 'auto') === 'open' ? 'open' : 'auto',
  welcome: store.get('kr.welcome', true),
  heatFit: store.get('kr.fit', true),
  gutter: store.get<Gutter>('kr.gutter', 'addr'),
  dataAsCode: false,
  cycles: store.get('kr.cycles', false),
  offsets: store.get('kr.offsets', true),
  textCols: store.get('kr.textCols', false),
  gfxPictures: store.get('kr.gfxPictures', true),
  dataGraphs: store.get<unknown>('kr.dataGraphs', false) === true,
  autoUnpack: store.get('kr.autoUnpack', false),
  followQuicksave: store.get('kr.followQuicksave', true),
  startScreen: store.get('kr.startScreen', true),
  overview: store.get('kr.overview', true),
  diskLook: store.get<DiskLook>('kr.diskLook', 'mimir') === 'c64' ? 'c64' : 'mimir',
  libFolded: libFoldedAtStart(),
  autoMerge: store.get('kr.autoMerge', true),
  learnRoutines: store.get<unknown>('kr.learnRoutines', true) !== false,
  asmSuggest: store.get<unknown>('kr.asmSuggest', true) !== false,
  formatAssist: store.get<unknown>('kr.formatAssist', false) === true,
  asmFormat: asmFormatRules(store.get<unknown>('kr.asmFormat', null)),
  scopeTrace: store.get<unknown>('kr.scopeTrace', false) === true,
  codeColors: codeColorsOf(store.get<unknown>('kr.codeColors', null)),
  commentBlocks: commentPrefs(store.get<unknown>('kr.commentBlocks', null)),
  quickPack: { ...DEFAULT_PACK, ...store.get<Partial<PackPrefs>>('kr.quickPack', {}) },
  newProjectGit: store.get<unknown>('kr.newProjectGit', false) === true,
  runIn: store.get<unknown>('kr.runIn', 'mimir') === 'vice' ? 'vice' : 'mimir',
  sideOpen: [],
  codeLibDock: store.get<unknown>('kr.codeLibDock', false) === true,
  codeLibPart: codeLibPartOf(store.get<unknown>('kr.codeLibPart', CODE_LIB_PART)),
  scriptsDock: store.get<unknown>('kr.scriptsDock', false) === true,
  scriptsPart: scriptsPartOf(store.get<unknown>('kr.scriptsPart', SCRIPTS_PART)),
  blkOpen: [],
  bmColors: bmColorsOf(store.get<unknown>('kr.bmColors', [])),
  gfx: gfxPrefs(store.get<Partial<GfxPrefs>>('kr.gfx', {})),
  gfxMem: { screen: null, color: null, all: false },
  mon: monPrefs(store.get<Partial<MonPrefs>>('kr.mon', {})),
  sizes: store.get<Sizes>('kr.sizes', { side: 272, insp: 312, bottom: 230 }),
  set: patch => set(patch),
}));

useUi.subscribe((s, prev) => {
  for (const k of PERSIST) {
    if (s[k] === prev[k]) continue;
    const key = k === 'panelOpen' ? 'kr.bottomPanel' : k === 'heatFit' ? 'kr.fit' : `kr.${k}`;
    store.set(key, s[k]);
  }
});
