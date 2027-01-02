/* An Assembler project (spec 10.7) in the project window: what the Assembler tab and the rest of the window tell each
 * other. The tab checks the sources as they are typed and puts the program they make here (the project's views,
 * Graphics, Memory, the inspector and the Explorer, show it); the window asks it to show an address's line in the
 * sources, to run or build, and to write what is not written yet before the window closes or the project does. */
import { create } from 'zustand';
import type { ScriptAssemblerData, ScriptAssemblerRequest, ScriptDebugLive, ScriptDebugRequest, Addr, AnalysisResult, AsmBlockKind, AsmBlockCount, AsmByteChange, AsmC64Note, AsmCheck, AsmMadeKind, AsmProgram, AsmTemplateId, AsmTypeTarget, BlockKind, CodeLibBuilt, CodeLibKind, ScriptBlockState, ScriptLang, Settings, TextEncoding } from '@mimir/core';
import type { BlockChoice, McpBlockAsk, McpBlockJob, McpBlockScript, ScriptBlockPlan, ScriptBlockStatus } from '@mimir/core';
import type { LibraryRef } from './library';
import type { ScriptPick } from '../lib/scriptpick';

/** what the window asks the Assembler tab for; `block`: Insert block, of a kind or with a library item; `log`: `text`
 *  (a pack's) after the last build's, under Build; `write`: bytes drawn (the enlarged sprite or character) written into
 *  the lines that write them; `drop`: files dropped on the window copied into the folder; the bookmarks': `bmAdd` the
 *  editor for the caret's line, `bmGo` the line of bookmark `id`, `bmJump` the next (`dir` 1) or previous one,
 *  `line` a file's `line` shown (to `end`, selected) while a bookmark is edited; the macro and code libraries' (10.8):
 *  `codeLib` the dialog for a new item of the lines selected (`libKind` its library, `libInto` a collection it goes in),
 *  `insert` an item put in the source, `template` a template added to the project (its file, its init called at the
 *  caret); `script`: what a JavaScript script asked of the Assembler (files written and
 *  removed, the main file, a build or a run: `text` is the script's name) and of its debugger (`debug`: its breakpoints
 *  set, its Debug started); `format`: the lines selected in the editor, or the whole file, laid out by the rules of
 *  format assist */
/** The Inspector's Colours of the data or table block at the caret (spec 10.7, Färgtabeller → Spelaren i Inspektorn):
 *  its mark's file and line, and the script block that writes it, when one does: its script, its line, the output
 *  that writes the table (null: none of its outputs has the table's label), whether the script is the project's (the
 *  library's are not changed from here) and whether that output's type says colours already (null: it cannot be read) */
export interface AsmBlockColours {
  file: string; markLine: number;
  made: { script: string; line: number; out: string | null; mine: boolean; colours: boolean | null } | null;
}
export interface AsmAsk {
  what: 'run' | 'build' | 'debug' | 'debugger' | 'ultimate' | 'breaks' | 'block' | 'log' | 'write' | 'drop' | 'bmAdd' | 'bmGo' | 'bmJump' | 'line' | 'codeLib' | 'insert' | 'template' | 'dropImport' | 'script' | 'disk' | 'blockType' | 'blockMc' | 'blockCount' | 'blockScript' | 'blockColours' | 'moveBlock' | 'format' | 'screen'; n: number;
  /** (blockMc) the blocks at the addresses drawn multicolour, hires, or as the VIC registers say (null): their marks say so */
  mcs?: { at: Addr; mc: boolean | null }[];
  /** (blockType) the type the lines of the block at the caret are given: a mark's kind, or code (no mark) */
  markKind?: BlockKind;
  /** (blockCount) how many sprites or chars the sprite or charset block at the caret is to have */
  count?: number;
  /** (blockScript) what the Inspector's Script asks of the block of graphics at the caret */
  scriptDo?: AsmScriptDo;
  /** (blockColours) the data or table block at the caret made one of colours (true) or not: its mark's word, or the
   *  type of the output of the script that writes it */
  colours?: boolean;
  /** (blockType) text: its encoding, which the mark says */
  markEnc?: TextEncoding;
  /** (block) `comment`: the dialog starts at the kind Comment, a comment block from a template */
  comment?: boolean;
  kind?: AsmBlockKind; lib?: LibraryRef; text?: string; changes?: AsmByteChange[]; files?: AsmDropped[]; at?: string | null;
  id?: string; dir?: 1 | -1; line?: number; end?: number | null; libKind?: CodeLibKind; libInto?: string; insert?: AsmInsert; template?: AsmTemplateAdd; script?: ScriptAssemblerRequest; debug?: ScriptDebugRequest;
  /** (debug) a snapshot of the library the Debug goes on from, in the whole C64 as it has it (its file, its name) */
  snap?: { vsf: Uint8Array; name: string };
}
/** what the Inspector's Script asks of the block of graphics at the caret (spec 10.7, Grafik ur ett skript): a script
 *  given it (`add`; another in place of its own: `switch`), a new script to start from given it (`new`, in JavaScript or
 *  Python), its script run (`run`: lines changed by hand written over), its block's dialog (`edit`), its script taken
 *  away and the graphics it made kept (`remove`), an input given another value (`input`: empty, the script's own), the
 *  script shown in the Scripts tab (`show`). With scripts in series (Skript i serie): `step` is the script meant (0
 *  or missing: the first); a script put after the last, `then` one of the project or the library and `thenTemplate`
 *  a template's copy (with `step`: in place of that one, or with `insert` before that one, between it and the script
 *  before it), and `thenRemove` one taken out of the series */
export type AsmScriptDo = { do: 'add' | 'switch'; script: string } | { do: 'new'; code: 'js' | 'py' } | { do: 'template'; name: string; code: 'js' | 'py' } | { do: 'run' | 'edit' | 'remove' } | { do: 'show'; step?: number }
  | { do: 'input'; name: string; value: string; step?: number } | { do: 'then'; script: string; step?: number; insert?: boolean } | { do: 'thenTemplate'; name: string; code: 'js' | 'py'; step?: number; insert?: boolean } | { do: 'thenRemove'; step: number };
/** an input of a script of the Inspector's Script, as the block gives it and as it reads; `takes`: it takes its value
 *  from a script before it in the series (the name it takes, and that script) */
export interface AsmScriptIn { name: string; type: string; comment: string; text: string; given: boolean; shown?: string; calc?: string; problem?: string; takes?: { from: string; script: string; input?: boolean };
  /** the values its field offers as a list, the one of them `text` is, and the script's own value as the list says it */
  choices?: BlockChoice[]; choice?: string; own?: string }
/** the Inspector's Script of the block at the caret (graphics, or music, data, a table, text, words, a fill): the
 *  block (its mark), the scripts that can make its lines, the script block it is in (how it stands, its inputs as the block gives them and as they read, the labels
 *  its outputs get), and whether a script block runs now */
export interface AsmBlockScript {
  file: string; markLine: number; gfx: AsmMadeKind;
  /** (`row`: as the window a script is chosen in lists it, with what it does and how it is sorted) */
  choices: { name: string; from: 'project' | 'library'; code: 'js' | 'py'; row: ScriptPick }[];
  /** the templates that make graphics of the block's kind (the sprite animations), to start from: added to the project */
  starters: { name: string; title: string; code: 'js' | 'py'; row: ScriptPick }[];
  /** the scripts, and the templates, that can go on with graphics of the block's kind a script before them made (they
   *  take them in and make them): the Inspector's Then */
  movers: { name: string; from: 'project' | 'library'; code: 'js' | 'py'; row: ScriptPick }[];
  moverStarters: { name: string; title: string; code: 'js' | 'py'; row: ScriptPick }[];
  sb: {
    /** its @script line, the last line of its head and its last line (the lines between are what it wrote) */
    line: number; head: number; last: number; script: string; from: 'project' | 'library' | null; state: ScriptBlockState; msg: string; edited: boolean;
    ins: AsmScriptIn[];
    /** the scripts that run after it, in series, each with its inputs (none: the block calls one script) */
    then: { script: string; from: 'project' | 'library' | null; ins: AsmScriptIn[] }[];
    outs: { name: string; label: string }[];
    /** a block that is no graphics: the input its script takes the block's own data in (null: it takes none) */
    data: string | null;
  } | null;
  busy: boolean;
}
/** a template added (Macros and code → Templates): which, its settings, the file it takes in (its key): the SID the
 *  music plays, the picture a viewer shows */
export interface AsmTemplateAdd { id: AsmTemplateId; values: Record<string, number | string>; input: string | null }
/** a file a template can take in, a SID or a picture: of the library or of the project (its bytes, null while not
 *  read), or a picture converted in Files or picked from a folder (`other`) */
export interface AsmInputChoice { key: string; label: string; file: string; bytes: Uint8Array | null; from: 'library' | 'project' | 'other' }
/** an item of the macro or code library put in the source shown, where the caret is: `call` a macro's call (`text` a
 *  snippet: its parameters places to type in), else its lines at the caret's line (`block`: a macro's definition, an
 *  empty line before and after it where the lines beside it have text); `lang` the assembler it is written for,
 *  `macro` the name of the macro it calls or defines */
/** where macros of the project's macro file's files are defined in the project itself (left out of it): a source of
 *  its own, or a file it imports from outside the folder (`key` as the check names it, `where` where it was found,
 *  `importers` the sources that import it) */
export interface AsmMacroDefined { key: string; where: string; outside: boolean; names: string[]; importers: string[] }
export interface AsmInsert { text: string; call: boolean; block: boolean; lang: ScriptLang; name: string; macro: string | null; library: string; top?: boolean; /** a call on a line of its own, under a line that has text */ own?: boolean }
/** a file dropped on the window: copied into the project's folder (`drop`; `at`: the folder or file it was dropped on in the file list) */
export interface AsmDropped { name: string; bytes: Uint8Array }
export interface AsmLive { mem: Uint8Array; pc: Addr; where: string | null; whole: boolean; running: boolean; n: number }
/** the main file built with KickAss.jar or 64tass (Pack, Release): the PRG's bytes, where it and its labels are, and
 *  the main file (a path in the project's folder) */
export interface AsmBuilt { prg: Uint8Array; prgPath: string; vsPath: string | null; main: string }

/** a script block an AI client asked for (script_block), run and not written: its job, what the run gave and what
 *  the scripts printed; or why it was not run */
export type AsmBlockRan = { error: string } | { made: McpBlockJob; plan: ScriptBlockPlan; prints: string[] };
/** a build asked for by an AI client, as it went: the assembler, whether it built (null: it did not run), what it
 *  logged, its problems, and whether the program was started in Mimir's C64 */
export interface AsmBuildDone { tool: string; ok: boolean | null; log: string; problems: { file: string; line: number; msg: string }[]; started: boolean }

interface AsmLinkState {
  /** the program the sources make, as the project's views take it: the last check that assembled (null: none yet) */
  program: AsmProgram | null;
  /** that check (an address's file and line), and whether the sources as they are now assemble */
  check: AsmCheck | null;
  assembles: boolean;
  /** the check of the sources as the tab has it now (null: none, or it does not assemble): `check` follows it a moment
   *  later; what is decided by the sources as they are (Debug from a snapshot of the library) asks this (the tab sets it) */
  checkNow: () => AsmCheck | null;
  /** an address whose line the Assembler tab is to show (`n` tells one request from the next) */
  show: { addr: Addr; n: number } | null;
  /** Run, Build, Debug or Insert block asked for outside the tab (the title bar, F5 on another tab, the palette, the
   *  library's menu) */
  ask: AsmAsk | null;
  /** a build is running */
  building: boolean;
  /** the main file the tab builds (a path in the project's folder; null: none yet) */
  main: string | null;
  /** the sources in the project's folder, and the main file Mimir finds among them (Settings → Assembler project) */
  sources: string[];
  found: string | null;
  /** the text files in the folder (a bookmark can be in any), how many lines one has (null: none such), the title a
   *  bookmark gets on a line (the label there, else the file and line) */
  textFiles: string[];
  linesOf: (file: string) => number | null;
  titleAt: (file: string, line: number) => string;
  /** the source that defines a macro (a pseudo command, a function, a segment) of that name (null: none does), for
   *  the macro library (spec 10.8) */
  macroDefined: (name: string) => string | null;
  /** the project's macro file as Mimir built it last (what is in it and why; where the macros of its files the project
   *  defines itself are; null: the project has none) */
  macroFile: (CodeLibBuilt & { file: string; defined: AsmMacroDefined[] }) | null;
  /** the templates (Macros and code → Templates): the SIDs the music can play and the pictures a viewer can show (the
   *  project's read while `tplWanted`), a picture picked from a folder (its key; null: none was), the templates' files the project has already (beside its main file), and how the project writes the hardware
   *  registers and KERNAL routines (Settings → Assembler project: the templates' code follows it) */
  tplSids: AsmInputChoice[];
  tplPictures: AsmInputChoice[];
  /** the animations of sprites its macro can play: those Paint has exported, the project's */
  tplAnims: AsmInputChoice[];
  tplPick: (kind: 'picture' | 'anim') => Promise<string | null>;
  tplTaken: string[];
  tplWanted: boolean;
  tplHw: Settings['hwInclude'];
  /** the caret's line in the Assembler, and the lines selected (`to` > `from`: more than one) */
  caret: { file: string; line: number } | null;
  selection: { file: string; from: number; to: number } | null;
  /** the lines the Inspector's Type gives a type where the caret is (asmTypeTarget: a mark's, the lines selected, the
   *  data around the caret; null: none, or the lines selected have a mark's line in them) */
  blockTarget: AsmTypeTarget | null;
  /** that block's sprites or chars (asmBlockCount, as the check of the text the editor has says them; null: not a
   *  sprite or charset block, or the check of that text is not done yet and none was of it), and the count asked for
   *  in the Inspector not made yet (null: none) */
  blockCount: AsmBlockCount | null;
  blockCountWant: number | null;
  /** the Inspector's Script of that block when it is of graphics (sprites, a charset, a bitmap, a screen; null: it is not,
   *  or the check of the editor's text is not done yet and none was of it) */
  blockScript: AsmBlockScript | null;
  /** the Inspector's Colours of that block when it is data or a table with a mark (null: it is not) */
  blockColours: AsmBlockColours | null;
  /** the C64 checks of the program (the window's analysis of it: asmC64Notes) */
  notes: AsmC64Note[];
  /** the window's analysis of the program (null: none yet), and its cursor and selection: the pictures in the editor
   *  (lib/asmgfx.ts) are drawn multicolour as its VIC evidence says, name its sprite pointers, and show what is picked */
  analysis: AnalysisResult | null;
  place: { cursor: Addr | null; sel: { start: Addr; end: Addr } | null };
  /** the memory of the program being debugged (Memory and Graphics show it while it is): its RAM, where it stopped (or
   *  runs: `running`), that line, whether it is the whole C64; `n` tells one from the next. Null: not debugging */
  live: AsmLive | null;
  /** the project as a JavaScript script is given it (`assembler`): the sources as the editor has them now, the data
   *  read, the caret (the tab sets it; null: no folder open) */
  scriptData: () => ScriptAssemblerData | null;
  /** the Assembler's debugger as a JavaScript script is given it (`debug.live`: the tab sets it; null: not debugging) */
  debugLive: () => ScriptDebugLive | null;
  /** what an AI client asked over MCP (spec 13.11), done and waited for (the tab sets them; a script's requests go
   *  through `request`, which nothing waits for): its debugger asked as a script asks it (breakpoints, Debug started,
   *  commands; true: it was taken), the files it wrote, and the main file built (`run`: and started in Mimir's C64),
   *  with what the build said */
  debugDo: (r: ScriptDebugRequest, by: string) => Promise<void>;
  scriptDo: (r: ScriptAssemblerRequest, by: string) => Promise<void>;
  buildDo: (run: boolean) => Promise<AsmBuildDone | null>;
  /** the script blocks of the sources as they stand now and the scripts a block can call (the project's, the
   *  library's, the templates), for an AI client's script_blocks (the tab sets it; null: no folder open); and a
   *  block a client asked for, run as Run and insert runs it, nothing written (script_block) */
  blockInfo: () => { blocks: ScriptBlockStatus[]; scripts: McpBlockScript[] } | null;
  blockRun: (ask: McpBlockAsk) => Promise<AsmBlockRan>;
  /** what is not written yet, written (the tab sets it) */
  flush: () => Promise<unknown>;
  /** the main file built (what is not written yet is written first); null: it was not (the tab said why) */
  buildPrg: () => Promise<AsmBuilt | null>;
  set: (p: Partial<Omit<AsmLinkState, 'set' | 'reset' | 'request' | 'showAddr'>>) => void;
  request: (what: AsmAsk['what'], o?: Pick<AsmAsk, 'markKind' | 'markEnc' | 'mcs' | 'count' | 'scriptDo' | 'colours' | 'kind' | 'lib' | 'comment' | 'text' | 'changes' | 'files' | 'at' | 'id' | 'dir' | 'line' | 'end' | 'libKind' | 'libInto' | 'insert' | 'template' | 'script' | 'debug' | 'snap'>) => void;
  showAddr: (addr: Addr) => void;
  /** the project closed: nothing is kept */
  reset: () => void;
}

const none = () => Promise.resolve();
const noBuild = () => Promise.resolve(null);
const noData = () => null;
const noBuilt = () => Promise.resolve(null);
const noBlock = () => Promise.resolve({ error: 'The Assembler tab has no folder open: there is no source to put a script block in. Nothing was run.' });
/** no folder open: no text files, no caret */
const NO_PLACE = { cursor: null, sel: null };
const NO_TEXT = { textFiles: [], linesOf: () => null, titleAt: (file: string, line: number) => `${file}:${line}`, macroDefined: () => null, macroFile: null, tplSids: [], tplPictures: [], tplAnims: [], tplPick: () => Promise.resolve(null), tplTaken: [], tplHw: 'import' as Settings['hwInclude'], caret: null, selection: null, blockTarget: null, blockCount: null, blockCountWant: null, blockScript: null, blockColours: null };
export const useAsmLink = create<AsmLinkState>(set => ({
  program: null, check: null, assembles: false, show: null, ask: null, building: false, main: null, sources: [], found: null, ...NO_TEXT, tplWanted: false, notes: [], analysis: null, place: NO_PLACE, live: null, checkNow: noData, scriptData: noData, debugLive: noData, debugDo: none, scriptDo: none, buildDo: noBuilt, blockInfo: noData, blockRun: noBlock, flush: none, buildPrg: noBuild,
  set: p => set(p),
  request: (what, o) => set(s => ({ ask: { what, n: (s.ask?.n ?? 0) + 1, ...o } })),
  showAddr: addr => set(s => ({ show: { addr, n: (s.show?.n ?? 0) + 1 } })),
  reset: () => set({ program: null, check: null, assembles: false, show: null, ask: null, building: false, main: null, sources: [], found: null, ...NO_TEXT, notes: [], analysis: null, place: NO_PLACE, live: null, checkNow: noData, scriptData: noData, debugLive: noData, debugDo: none, scriptDo: none, buildDo: noBuilt, blockInfo: noData, blockRun: noBlock, flush: none, buildPrg: noBuild }),
}));
