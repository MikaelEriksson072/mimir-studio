/* What the Scripts tab keeps while the window is open (spec 10.3): which script is shown, the last run of each
 * (its scratchpads and its changes to the program are kept in the project, the rest of a run is not), the one running
 * and the output's height; and the library of scripts, which every project can take a copy of (kept by the app). */
import { create } from 'zustand';
import { c64Speed, sidModel, sidsPick, type SidModel, type SidsPick, isBookmarkColor, readScriptFile, SCRIPT_FILE_MAX, scriptFileName, scriptFileText, b64dec, b64enc, tidyInit, SCREEN_C64, screenSize, type ScreenSize, type Patch, type ScriptCode, type ScriptInit, type ScriptLang, type ScriptPad, type ScriptPadSource, type ScriptRun, type ScriptWatchEntry, type ScriptWriteFailure, type ScriptZpInit, type UserScript } from '@mimir/core';
import type { KrApi, ScriptsListing } from '../../shared/ipc';
import { store } from '../lib/util';

/** the output's tabs (spec 10.3): what the runs start with, the watch list, what the script changed in the program,
 *  its scratchpads, how the last run ended, and what the check found */
export type OutTab = 'settings' | 'init' | 'watch' | 'program' | 'pads' | 'run' | 'problems';
/** the change In the program shows beside its list: one of the script's changes to the program (its patch's id) or one
 *  a run in safe mode would make (by index in its `would`) */
export type ChangeShown = { kind: 'patch'; id: string } | { kind: 'would'; i: number };
/** how the output shows a scratchpad or a change: as hex, code or text, or (a scratchpad) compared with another */
export type PadMode = 'hex' | 'code' | 'text' | 'compare';

/** a run kept to show; `safe`: it ran in safe mode, so nothing went into the program, and `would` holds the patches it
 *  would have written (`failed`: what could not have been) */
export interface ScriptRunKept { run: ScriptRun; source: string; at: number; failed: ScriptWriteFailure[]; safe?: boolean; would?: Patch[];
  /** what the run asked of the Assembler project (run.assembler) was handed to the Assembler (not in safe mode) */
  sourced?: boolean;
  /** what the run asked of the app's debugger (run.debug) was handed to it (not in safe mode) */
  debugged?: boolean;
  /** what the script's directives did to the program beyond its bytes (in safe mode: would do), and what they could not */
  acted?: { done: string[]; failed: { line: number; why: string }[] } }

/** a script in the library: its code and its scratchpads (without what they held), whether it runs in safe mode,
 *  what its runs start with and its watch list (what the user added and took off) */
export interface LibraryScript { name: string; lang: ScriptLang; code?: ScriptCode; source: string; pads: Omit<ScriptPad, 'bytes'>[]; saved: number; safe?: boolean; init?: ScriptInit; machine?: 'c64'; stopAt?: string; watch?: ScriptWatchEntry[]; unwatch?: string[];
  /** its table of values (Run with values…), and the names of the program its code needs (a routine the user named): where a program has them, the script fits it */
  table?: string; needs?: string[];
  /** when it runs by itself: `load`, it is added to every program opened and run there; `build`, before Build & Run */
  when?: 'build' | 'load';
  /** its file in the library's folder Scripts (missing: kept by the app, where there is no folder) */
  file?: string;
  /** the colour the library's list shows it in (a bookmark's colour or #rrggbb; in its file's mimir-script line) */
  color?: string }

/** the scripts moved from the app's own keeping into the library's folder (once) */
const MOVED_KEY = 'kr.scriptLibraryMoved';
const byName = (a: LibraryScript, b: LibraryScript): number => a.name.localeCompare(b.name);
/** The library as its folder's listing has it: each file a script, named after its file. One that is there and could not be
 *  read is as it was read last (`was`), if it has been. */
const fromListing = (l: ScriptsListing, was: readonly LibraryScript[]): LibraryScript[] => [
  ...l.files.flatMap(f => { const s = readScriptFile(f.file, f.text); return s ? [{ ...s, saved: f.mtime, file: f.file }] : []; }),
  ...was.filter(s => l.unread.some(u => u.file === s.file)),
].sort(byName);
/** a file's name as the library tells its scripts apart: whatever language one is in, and however it is capitalized */
const stemOf = (file: string): string => file.replace(/\.[^.]+$/, '').toLowerCase();
/** What has this script's name in the library already: the script it takes the place of when it is saved there, and a file
 *  that could not be read. The name is free when it is neither. */
export const libraryAt = (lib: Pick<ScriptsState, 'library' | 'libraryUnread'>, name: string): { script?: LibraryScript; unread?: ScriptsListing['unread'][number] } => {
  const stem = stemOf(scriptFileName({ name }));
  return { script: lib.library.find(l => stemOf(l.file ?? scriptFileName(l)) === stem), unread: lib.libraryUnread.find(u => stemOf(u.file) === stem) };
};
/** the library as its folder is listed now (what was read before is another folder's when the settings have moved it) */
const takeListing = (l: ScriptsListing): void => useScripts.setState(s => ({ library: fromListing(l, l.dir === s.libraryDir ? s.library : []), libraryUnread: l.unread, libraryDir: l.dir }));
let changing: Promise<unknown> = Promise.resolve();
/** A change of the library's files, when those asked for before it are done. It is made of what the folder has then (the
 *  store has that when `change` runs; null: there is nothing to do), and the library is what the folder has after it. One
 *  that cannot be made is the caller's to tell of, and the folder is read once more. */
const changeLibrary = (kr: KrApi, change: () => Promise<ScriptsListing | null>): Promise<void> => {
  const done = changing.then(async () => {
    try {
      takeListing(await kr.scriptsList());
      const after = await change();
      if (after) takeListing(after);
    } catch (e) { await useScripts.getState().loadLibrary(); throw e; }
  });
  changing = done.catch(() => undefined);
  return done;
};

const LIBRARY_KEY = 'kr.scriptLibrary';
const SCREEN_KEY = 'kr.scriptScreen';

/** The C64 screen beside a script's code (kept by the app): shown or not, extended mode (more columns and rows than
 *  the C64's 40×25, as many as the panel has room for), how big a C64 pixel is there (SCREEN_ZOOMS), the zoom of the
 *  40×25 screen (`mag`: 0 is Fit, as big as the panel has room for; else SCREEN_MAGS, the panel scrolling when it is
 *  bigger), the panel's width, the size extended mode last had (what a run gets), and whether a whole C64's picture
 *  shows its raster beam (`raster`: the Assembler's and the re-assembler's debugger's), and the speed a whole C64
 *  runs at when it goes on in its time (`speed`: a share of the C64's own, core's C64_SPEEDS; 0 is Turbo). The whole
 *  C64's sound (spec 13.2m): heard or not (`sound`), how loud (`volume`, 0-100), which SID makes it (`sid`), and which
 *  SIDs the C64 has (`sids`: those its program's music is for, or what was picked instead). */
export interface ScreenPrefs { open: boolean; extended: boolean; zoom: number; mag: number; width: number; size: ScreenSize; raster: boolean; speed: number; /** with Raster on: the program's writes to the VIC as dots */ writes: boolean; /** the timeline of the disk drive's and the datasette's work under the picture */ loads: boolean; /** which of the timeline's lanes show, each on its own */ lanes: TimelineLanes; /** a box round each sprite shown on a whole C64's picture, its number in a corner */ sprites: boolean; /** the whole frame with each of its cycles in the colour of what the CPU did in it (raster time), the cycle under the pointer said */ cycles: boolean; /** the whole C64's past is kept, so that a click in the timeline sets it back in time (off: on a slow computer) */ back: boolean; sound: boolean; volume: number; sid: SidModel; sids: SidsPick }
/** The lanes of the timeline under a whole C64's picture (LoadTimeline), each shown or not on its own (the KERNAL's
 *  calls and the time axis always): drive 8's (its work and what its CPU ran), the datasette's, the memory the loads
 *  wrote, the screen's history (a picture a second), and the disk map under the timeline. */
export interface TimelineLanes { disk: boolean; tape: boolean; mem: boolean; shots: boolean; map: boolean }
const readLanes = (v: Partial<TimelineLanes> | undefined): TimelineLanes => {
  // (the disk map was shown or not by a button of the timeline's own before, kept on its own)
  let map = false;
  try { map = localStorage.getItem('kr.diskMap') === '1'; } catch { /* (no storage) */ }
  return { disk: v?.disk !== false, tape: v?.tape !== false, mem: v?.mem !== false, shots: v?.shots !== false, map: typeof v?.map === 'boolean' ? v.map : map };
};
/** the sizes of a C64 pixel extended mode has: CSS pixels, made whole pixels of the display (ScriptScreen.tsx) */
export const SCREEN_ZOOMS = [1, 2, 3, 4] as const;
/** the zooms of the 40×25 screen besides Fit: a C64 pixel's size in CSS pixels, made whole pixels of the display */
export const SCREEN_MAGS = [1, 2, 3, 4, 5, 6, 8] as const;
const readScreenPrefs = (): ScreenPrefs => {
  const v = store.get<Partial<ScreenPrefs> | null>(SCREEN_KEY, null) ?? {};
  const zoom = SCREEN_ZOOMS.includes(v.zoom as 1) ? v.zoom! : 1, mag = SCREEN_MAGS.includes(v.mag as 1) ? v.mag! : 0;
  return { open: v.open === true, extended: v.extended === true, zoom, mag, width: Number.isFinite(v.width) ? Math.max(240, Math.min(2000, v.width!)) : 520, size: screenSize(v.size), raster: v.raster === true, speed: c64Speed(v.speed), writes: v.writes !== false, loads: v.loads !== false, lanes: readLanes(v.lanes), sprites: v.sprites === true, cycles: v.cycles === true, back: v.back !== false, sound: v.sound !== false, volume: Number.isFinite(v.volume) ? Math.max(0, Math.min(100, Math.round(v.volume!))) : 70, sid: sidModel(v.sid), sids: sidsPick(v.sids) };
};
const GUIDE_KEY = 'kr.scriptGuide';
/** The scripting guide beside a script's code (kept by the app): shown or not, and its width (the edge dragged). */
export interface GuidePrefs { open: boolean; width: number }
/** how narrow and how wide the guide's edge can be dragged, and its width at first */
export const GUIDE_W = { min: 280, max: 1600, start: 460 } as const;
const readGuidePrefs = (): GuidePrefs => {
  const v = store.get<Partial<GuidePrefs> | null>(GUIDE_KEY, null) ?? {};
  return { open: v.open === true, width: Number.isFinite(v.width) ? Math.round(Math.max(GUIDE_W.min, Math.min(GUIDE_W.max, v.width!))) : GUIDE_W.start };
};
/** where the guide is asked to go: one of its anchors (in one of its two pages, `doc`; `quiet`: shown at the top
 *  without marking it, the place the guide was at in its other view), or a search for words (`n` makes the same ask
 *  again a new one) */
export type GuideTo = { anchor: string; doc?: 'guide' | 'api'; quiet?: true } | { search: string };
export type GuideGo = { n: number } & GuideTo;
/** The size of the C64 screen a run gets now: 40×25, or in extended mode what the panel had room for. */
export const runScreenSize = (): ScreenSize => { const p = useScripts.getState().c64; return p.extended ? screenSize(p.size) : { ...SCREEN_C64 }; };
const LIST_FOLDED_KEY = 'kr.scriptListFolded';
const LIST_W_KEY = 'kr.scriptListW';
/** the Scripts tab's list: how narrow and how wide its edge can be dragged, and its width at first */
export const SCRIPT_LIST_W = { min: 120, max: 700, start: 168 } as const;
export const clampListW = (w: number) => Math.round(Math.max(SCRIPT_LIST_W.min, Math.min(SCRIPT_LIST_W.max, w)));
/** the folders of templates open (the dashboard's and the editor's list's are the same) */
const TPL_OPEN_KEY = 'kr.scriptTplOpen';
/** a folder of templates: those in assembler, in JavaScript, in Python */
export type TemplatesKind = 'asm' | 'js' | 'py';
const isTplKind = (k: unknown): k is TemplatesKind => k === 'asm' || k === 'js' || k === 'py';
const isPad = (p: unknown): p is Omit<ScriptPad, 'bytes'> => !!p && typeof (p as ScriptPad).name === 'string' && Number.isInteger((p as ScriptPad).start) && Number.isInteger((p as ScriptPad).size);
const isByte = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 0xff;
/** an init as the library keeps it, when it is one (what is not a byte, or not in the zero page, left out) */
const readInit = (v: unknown): ScriptInit | null => {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>, zp = Array.isArray(o.zp) ? o.zp : [];
  return tidyInit({
    ...(isByte(o.a) ? { a: o.a } : {}), ...(isByte(o.x) ? { x: o.x } : {}), ...(isByte(o.y) ? { y: o.y } : {}), ...(isByte(o.p) ? { p: o.p } : {}),
    zp: zp.filter((z): z is ScriptZpInit => !!z && isByte(z.at) && Number.isInteger(z.value) && z.value >= 0 && (z.word === true ? z.at <= 0xfe && z.value <= 0xffff : isByte(z.value))),
  });
};
/** how the user wrote a scratchpad's start content, when it is that */
const readSrc = (v: unknown): ScriptPadSource | null => {
  const o = v as Partial<ScriptPadSource> | null;
  return o && (o.form === 'asm' || o.form === 'hex' || o.form === 'text') && typeof o.text === 'string' ? { form: o.form, text: o.text, ...(o.screen === true ? { screen: true } : {}) } : null;
};
/** a watch list as the library keeps it (what is not an entry left out) */
const readWatch = (v: unknown): ScriptWatchEntry[] => (Array.isArray(v) ? v : [])
  .filter((w): w is ScriptWatchEntry => !!w && typeof w.expr === 'string' && w.expr.length > 0 && (w.size == null || (Number.isInteger(w.size) && w.size >= 1 && w.size <= 256)))
  .map(w => ({ expr: w.expr, ...(w.size && w.size > 1 ? { size: w.size } : {}), ...(w.ptr === true ? { ptr: true } : {}) }));
const readData = (v: unknown): Uint8Array | null => { try { return typeof v === 'string' && v ? b64dec(v) : null; } catch { return null; } };
const readLibrary = (): LibraryScript[] => {
  const v = store.get<unknown>(LIBRARY_KEY, []);
  return Array.isArray(v) ? v.filter((s): s is LibraryScript => !!s && typeof s.name === 'string' && s.name.length > 0 && typeof s.source === 'string' && Array.isArray(s.pads) && s.pads.every(isPad))
    .map(s => {
      const init = readInit(s.init), watch = readWatch(s.watch), unwatch = Array.isArray(s.unwatch) ? s.unwatch.filter((k): k is string => typeof k === 'string') : [];
      return {
        name: s.name, lang: s.lang === '64tass' ? '64tass' : 'kickass', ...(s.code === 'js' || s.code === 'py' ? { code: s.code } : {}), source: s.source, saved: Number(s.saved) || 0, ...(s.safe === true ? { safe: true } : {}), ...(init ? { init } : {}), ...(s.machine === 'c64' ? { machine: 'c64' as const } : {}), ...(typeof s.stopAt === 'string' && s.stopAt.trim() ? { stopAt: s.stopAt.slice(0, 200) } : {}),
        ...(watch.length ? { watch } : {}), ...(unwatch.length ? { unwatch } : {}), ...(typeof s.color === 'string' && isBookmarkColor(s.color) ? { color: s.color.toLowerCase() } : {}),
        pads: s.pads.map(({ name, start, size, fill, data, src, role, load }) => {
          const d = readData(data), w = readSrc(src);
          return { name, start, size, ...(fill ? { fill } : {}), ...(d ? { data: d } : {}), ...(w ? { src: w } : {}), ...(role === 'file' || role === 'result' ? { role } : {}), ...(Number.isInteger(load) && load! >= 0 && load! <= 0xffff ? { load } : {}) };
        }),
      };
    }) : [];
};
/** the library as localStorage keeps it: a scratchpad's start content as base64 */
const storeLibrary = (library: LibraryScript[]) =>
  store.set(LIBRARY_KEY, library.map(s => ({ ...s, pads: s.pads.map(({ data, ...p }) => ({ ...p, ...(data ? { data: b64enc(data) } : {}) })) })));

/** the Scratchpads window (the button beside Run): shown or not, where it is and its size (null: where it comes by
 *  itself), and which of the script's scratchpads it shows */
export interface PadsWindow { open: boolean; x: number | null; y: number | null; width: number; height: number; pad: number }

interface ScriptsState {
  selected: string | null;
  /** the Scripts tab shows its dashboard (spec 10.3, Dashboarden): every script of the project, the library and the
   *  templates as cards, in place of one script's editor. On when the app starts; a script shown (`set` with a
   *  `selected`) takes its place, and the Dashboard button and the activity bar's Scripts button bring it back */
  dash: boolean;
  runs: Record<string, ScriptRunKept>;
  running: string | null;
  /** what the scratchpads of the run going on hold, by name, as far as the run has told (a JavaScript or Python
   *  script's: before it waits for its windows and as it prints); null before the first run */
  livePads: Record<string, Uint8Array> | null;
  padsWin: PadsWindow;
  setPadsWin: (p: Partial<PadsWindow>) => void;
  /** the output's tab shown */
  outTab: OutTab;
  /** the scratchpad the Scratchpads tab shows beside its list (by index) */
  pad: number;
  /** the change In the program shows beside its list (null: the first) */
  change: ChangeShown | null;
  mode: PadMode;
  /** the text column: PETSCII or screen codes */
  screen: boolean;
  outH: number;
  /** the output's height while debugging (lower: the code and the debugger's panel need the room) */
  dbgOutH: number;
  /** the output below the editor folded down to its bar (the editor takes the room) */
  outFolded: boolean;
  /** the script editor in full screen: it has the whole window, the rest of the window (the title bar, the activity
   *  bar, the side panel, the inspector, the tab row, the bottom panel, the status bar) is hidden until it is left
   *  (kept while the window is open: another tab shows the window as it is, and the Scripts tab is full screen again) */
  full: boolean;
  /** the Scripts tab's list of the project's scripts and the library folded in to a strip (kept by the app) */
  listFolded: boolean;
  setListFolded: (v: boolean) => void;
  /** the list's width, its edge dragged (kept by the app) */
  listW: number;
  setListW: (w: number) => void;
  /** the folders of templates open, on the dashboard and in the editor's list alike (kept by the app; a folder is
   *  closed until it is opened) */
  tplOpen: readonly TemplatesKind[];
  setTplOpen: (k: TemplatesKind, open: boolean) => void;
  /** what Compare compares the shown scratchpad with: another scratchpad (its name), or `@start`, what a run starts it
   *  with (what the last run changed in it) */
  cmpWith: string | null;
  library: LibraryScript[];
  /** the scripts that are in the library's folder and could not be read as it was listed, with why (one read before is in
   *  `library` as it was then) */
  libraryUnread: ScriptsListing['unread'];
  /** the library's folder of scripts (null: the app keeps them itself, where there is no folder) */
  libraryDir: string | null;
  /** the library read from its folder again (files added, changed or removed there by hand show); the first time, the
   *  scripts the app kept itself are moved into the folder */
  loadLibrary: () => Promise<void>;
  /** a line of the shown script to go to once its editor is there (a click on a script's mark in the listing) */
  gotoLine: number | null;
  /** each script's breakpoints, by line (the editor keeps them while it is open; this while it is not) */
  bps: Record<string, number[]>;
  /** the C64 screen beside the code (kept by the app) */
  c64: ScreenPrefs;
  setC64: (p: Partial<ScreenPrefs>) => void;
  /** the scripting guide beside the code (kept by the app) */
  guide: GuidePrefs;
  setGuide: (p: Partial<GuidePrefs>) => void;
  /** where the guide is to go next (it goes there and leaves this as it is): an anchor, or a search */
  guideGo: GuideGo | null;
  /** the guide shown, going to an anchor or searching for words (Shift+F1, the palette, a link) */
  openGuide: (to?: GuideTo) => void;
  /** the guide (beside the code or in its tab) going to an anchor or searching, shown or not */
  guideTo: (to: GuideTo) => void;
  setBps: (id: string, lines: number[]) => void;
  set: (s: Partial<Omit<ScriptsState, 'set' | 'library' | 'libraryUnread' | 'libraryDir' | 'loadLibrary' | 'saveToLibrary' | 'removeFromLibrary' | 'colorInLibrary' | 'bps' | 'setBps' | 'listFolded' | 'setListFolded' | 'listW' | 'setListW' | 'tplOpen' | 'setTplOpen' | 'c64' | 'setC64' | 'guide' | 'setGuide' | 'openGuide' | 'guideTo'>>) => void;
  /** A copy of the script in the library, in place of one of the same name. Done when its file is written: whether one was
   *  replaced, and that one's file when it is there still (`left`: it was in another language, so it is another file, and the
   *  Recycle Bin did not take it). This and the two below fail with why when the library cannot do it. */
  saveToLibrary: (s: Pick<UserScript, 'name' | 'lang' | 'code' | 'source' | 'pads' | 'safe' | 'init' | 'watch' | 'unwatch' | 'machine' | 'stopAt' | 'table' | 'when'> & { needs?: string[] }) => Promise<{ replaced: boolean; left?: string }>;
  /** a script out of the library, and its row in the list closed, when its file is in the Recycle Bin */
  removeFromLibrary: (name: string) => Promise<void>;
  /** the colour a script of the library is shown in, set (empty: none): written in its file, which keeps its time */
  colorInLibrary: (name: string, color: string) => Promise<void>;
  /** the script of the library opened in its list (its description, its code, what to do with it; the dashboard's
   *  list and the editor's are one list in two places), by name; null: none */
  libOpen: string | null;
  /** the library's list shows the scripts of this colour alone ('' all; 'none' those without a colour) */
  libColor: string;
}

export const useScripts = create<ScriptsState>((set, get) => ({
  selected: null, dash: true, runs: {}, running: null, livePads: null, padsWin: { open: false, x: null, y: null, width: 520, height: 300, pad: 0 },
  setPadsWin: p => set(s => ({ padsWin: { ...s.padsWin, ...p } })),
  gotoLine: null, outTab: 'watch', pad: 0, change: null, mode: 'hex', screen: false, outH: 300, dbgOutH: 170, outFolded: false, cmpWith: null, full: false,
  // (what the app kept itself, until that is in the folder)
  library: store.get<boolean>(MOVED_KEY, false) === true ? [] : readLibrary(),
  libraryUnread: [],
  libraryDir: null,
  libOpen: null,
  libColor: '',
  loadLibrary: async () => {
    const kr = window.kr;
    if (!kr) return;
    try {
      let listing = await kr.scriptsList();
      if (store.get<boolean>(MOVED_KEY, false) !== true) {
        // what the app kept itself goes into the folder, where no file has its name
        const have = new Set([...listing.files, ...listing.unread].map(f => stemOf(f.file)));
        for (const { saved: _s, file: _f, ...s } of readLibrary()) if (!have.has(stemOf(scriptFileName(s)))) listing = await kr.scriptsSave({ file: scriptFileName(s), text: scriptFileText(s) });
        store.set(MOVED_KEY, true);
      }
      takeListing(listing);
    } catch { /* the folder cannot be read: the list stays as it is */ }
  },
  bps: {},
  c64: readScreenPrefs(),
  setC64: p => {
    const next = { ...get().c64, ...p };
    if (p.size && next.size.cols === get().c64.size.cols && next.size.rows === get().c64.size.rows && Object.keys(p).length === 1) return;
    store.set(SCREEN_KEY, next); set({ c64: next });
  },
  guide: readGuidePrefs(),
  setGuide: p => { const next = { ...get().guide, ...p }; next.width = Math.round(Math.max(GUIDE_W.min, Math.min(GUIDE_W.max, next.width))); store.set(GUIDE_KEY, next); set({ guide: next }); },
  guideGo: null,
  openGuide: to => {
    if (!get().guide.open) get().setGuide({ open: true });
    if (to) get().guideTo(to);
  },
  guideTo: to => set({ guideGo: { ...to, n: (get().guideGo?.n ?? 0) + 1 } }),
  setBps: (id, lines) => set(s => ({ bps: { ...s.bps, [id]: lines } })),
  // (a script shown is shown in its editor: the dashboard gives way, unless the same call says otherwise)
  set: s => set(s.selected && s.dash === undefined ? { ...s, dash: false } : s),
  listFolded: store.get<boolean>(LIST_FOLDED_KEY, false) === true,
  setListFolded: v => { store.set(LIST_FOLDED_KEY, v); set({ listFolded: v }); },
  listW: (w => Number.isFinite(w) ? clampListW(w) : SCRIPT_LIST_W.start)(store.get<number>(LIST_W_KEY, SCRIPT_LIST_W.start)),
  setListW: w => { const v = clampListW(w); if (v === get().listW) return; store.set(LIST_W_KEY, v); set({ listW: v }); },
  tplOpen: (v => (Array.isArray(v) ? [...new Set(v.filter(isTplKind))] : []))(store.get<unknown>(TPL_OPEN_KEY, [])),
  setTplOpen: (k, open) => {
    const was = get().tplOpen;
    if (was.includes(k) === open) return;
    const v = open ? [...was, k] : was.filter(x => x !== k);
    store.set(TPL_OPEN_KEY, v); set({ tplOpen: v });
  },
  saveToLibrary: async s => {
    const kr = window.kr;
    /** the script as the library keeps it, with the colour of the one it takes the place of */
    const kept = (was: LibraryScript | undefined): LibraryScript => ({ name: s.name, lang: s.lang, ...(s.code ? { code: s.code } : {}), source: s.source, pads: s.pads.map(({ bytes: _, ...p }) => p), saved: Date.now(), ...(s.safe ? { safe: true } : {}), ...(s.init ? { init: structuredClone(s.init) } : {}), ...(s.machine ? { machine: s.machine } : {}), ...(s.stopAt ? { stopAt: s.stopAt } : {}), ...(s.watch?.length ? { watch: structuredClone(s.watch) } : {}), ...(s.unwatch?.length ? { unwatch: [...s.unwatch] } : {}),
      ...(s.table ? { table: s.table } : {}), ...(s.needs?.length ? { needs: [...s.needs] } : {}), ...(s.when ? { when: s.when } : {}), ...(was?.color ? { color: was.color } : {}) });
    if (!kr) {
      // (without a folder the app keeps it)
      const was = libraryAt(get(), s.name).script, library = [...get().library.filter(x => x !== was), kept(was)].sort(byName);
      set({ library }); storeLibrary(library);
      return { replaced: !!was };
    }
    let replaced = false, left: string | undefined;
    await changeLibrary(kr, async () => {
      const { script: was, unread } = libraryAt(get(), s.name), file = scriptFileName(s);
      if (unread) throw new Error(`${unread.file} is there already, and cannot be read (${unread.why})`);
      const { saved: _s, ...doc } = kept(was), text = scriptFileText(doc);
      // (the main process takes no request that is larger)
      if (text.length > SCRIPT_FILE_MAX) throw new Error(`it is larger than ${SCRIPT_FILE_MAX / 1024 / 1024} MB, the most a script there can be`);
      const after = await kr.scriptsSave({ file, text, ...(was?.file ? { was: was.file } : {}) });
      replaced = !!was;
      if (was?.file && was.file.toLowerCase() !== file.toLowerCase()) left = [...after.files, ...after.unread].find(f => f.file === was.file)?.file;
      return after;
    });
    return { replaced, ...(left ? { left } : {}) };
  },
  removeFromLibrary: async name => {
    const kr = window.kr;
    if (kr) await changeLibrary(kr, async () => { const file = get().library.find(x => x.name === name)?.file; return file ? kr.scriptsRemove({ file }) : null; });
    else { const library = get().library.filter(x => x.name !== name); set({ library }); storeLibrary(library); }
    if (get().libOpen === name) set({ libOpen: null });
  },
  colorInLibrary: async (name, color) => {
    const kr = window.kr;
    const inColor = ({ color: _c, ...s }: LibraryScript): LibraryScript => ({ ...s, ...(color && isBookmarkColor(color) ? { color: color.toLowerCase() } : {}) });
    if (!kr) { const library = get().library.map(x => (x.name === name ? inColor(x) : x)); set({ library }); storeLibrary(library); return; }
    await changeLibrary(kr, async () => {
      const was = get().library.find(x => x.name === name), unread = get().libraryUnread.find(u => u.file === was?.file);
      if (!was?.file) throw new Error('it is not in the library any more');
      if (unread) throw new Error(`${unread.file} cannot be read (${unread.why})`);
      if ((was.color ?? '') === color) return null;
      const { saved: _s, file: _f, ...doc } = inColor(was);
      return kr.scriptsSave({ file: was.file, text: scriptFileText(doc), keep: true });
    });
  },
}));
