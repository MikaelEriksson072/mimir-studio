/* The Assembler (spec 10.7): the script editor (10.3) as an assembler, in the project window. An Assembler project is a
 * folder of Kick Assembler or 64tass sources with its project file: its files are listed beside the code in place of
 * the script editor's library and templates. A file opened there is written in the same editor (highlighting,
 * suggestions and hovers of the program's names, go to a definition in any of the folder's files), checked as it is
 * typed with Mimir's own assembler, and written to its file a moment after the last key, as everything in Mimir is kept
 * as it is made. What the check assembles is the program the project's other views show (Graphics, Memory, the
 * inspector, the Explorer: store/asmlink.ts). Run builds the main file with KickAss.jar or 64tass and starts it in VICE;
 * Debug runs it in Mimir's 6510 (or the whole C64) an instruction at a time, with breakpoints, the registers, the stack
 * and the C64 screen; under the code the problems, the last build and the last run. The start screen's Assembler page
 * (AssemblerHome) makes a new Assembler project, or makes one of a folder of sources. */
import { Fragment, useEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { create } from 'zustand';
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { attachFormatAssist, formatLinesNow, moveLoopsNow, type FormatAssist } from '../monaco/format-assist';
import { attachScopeTrace, type ScopeTrace } from '../monaco/scope-trace';
import { type ScriptBlockRemoval, asmGfxBlock, asmPictureMove, asmPictureOf, type AsmPicture, isAsmGfxKind, type AsmGfxBlock, asmMusicMove, asmMusicSource, type AsmMemoryPart, type AsmMusicMove, asmBlockCopy, asmBlockCopyName, asmStartCall, readSpriteAnim, isPictureFile, PICTURE_INFO, pictureFileFormat, pictureFileMode, pictureFromData, writePicture, asmBlockLines, asmBlockRemoval, asmLoneMarks, type AsmBlockLines, attachedCartFor, type AttachedCart, AsmC64, asmBlockMarks, asmCallLines, asmKernalHeader, asmKernalLabel, type HwRoutine, asmMarkMcEdit, asmTypeEdits, asmTypeTarget, type AsmLineEdit, asmC64Text, asmCode, asmDebugSources, asmMachineMemory, asmLineCycles, asmLineSpans, asmLinesRange, asmProfile, asmProgram, asmRoutineAt, asmTestLines, asmLoopAt, asmLoopClosedAt, asmLoopLeft, debugLiveData, profileRows, RunTrace, type ScriptDebugLive, runAsmTests, asmZeroPage, type ZpMap, asmLint, type AsmLint, ASM_TEMPLATES, asmTemplateFile, type AsmTemplateFile, hardwareInclude, type AsmTemplateId, instructionCycles, Profile, profileShare, type ProfileSummary, asmWriteBytes, cyclePath, cycleText, kindInfo, c64Held, c64Key, C64Pace, C64_TURBO, FRAME_CYCLES, LINE_CYCLES, PAL_CLOCK, DebugNames, type AsmBlockMark, type BlockKind, type AsmProgram, type AsmProjectInfo, type C64Key, type RasterBeam, type VicLineUse, type VicWriteMark, type VicSpriteShow, type Roms, type VicScreen } from '@mimir/core';
import { asmBlockCount, asmBlockCountEdits, asmEncodingAt, asmNames, asmTypeChoiceOf, CART_KEYS_TRIED, commentLabelAt, debugCommandText, ultimateDiskType, type AsmBlockCount, type TextEncoding } from '@mimir/core';
import { asmColoursEdits, asmScriptBlockAt, asmScriptBlocks, scriptBlockCopy, scriptBlockCopyName, scriptBlockRemoval, blockRunKey, blockWorld, checkScript, scriptBlockEdited, scriptBlockJob, scriptBlockRun, blockChainRetake, blockTypeBase, scriptBlockSpec, scriptBlockStates, scriptOutColours, type AsmScriptBlock, type BlockScript, type BlockWorld, type ScriptBlockPlan, type ScriptBlockStatus, type ScriptTemplate, type UserScript, type Vfs } from '@mimir/core';
import { ASM_MADE_KINDS, ASM_MADE_OF, asmDataShape, asmDataSwitch, asmDataWrap, asmGfxSeries, asmGfxSwitch, asmGfxWrap, asmScriptBlockUnwrap, blockTakesFrom, dataScriptStarter, dataSource, gfxScriptStarter, isBlockGfx, madeSpecFits, madeSpecMoves, madeWords, JS_TEMPLATES, PY_TEMPLATES, scriptBlockHeadEdits, scriptBlockHeadLines, scriptBlockPrepare, scriptBlockScripts, type AsmDataKept, type AsmDataKind, type AsmGfxStep, type AsmMadeKind, type BlockInputInfo, type ScriptBlockJob, type ScriptBlockSpec } from '@mimir/core';
import type { AsmBlockColours, AsmBlockScript, AsmScriptDo, AsmScriptIn } from '../store/asmlink';
import { runScriptInWorker, stopScript } from '../lib/scriptrun';
import type { BlockRan, BlockScriptChoice } from './AsmScriptBlock';
import { mcpBlockFind, mcpBlockJob, type McpBlockAsk, type McpBlockScript } from '@mimir/core';
import { cartNamesIn, cartOfProgram, cartRenamed, cartStems, spindleCheck, spindleRenamed, type CartProject, type SpindleProject } from '@mimir/core';
import { useCartWork } from './useCartWork';
import { useSpindleWork } from './useSpindleWork';
import type { PartsBuilt, PartsDebug, PartsWork } from './useParts';
import { AsmTypePicker, ASM_PROGRAM, typeFiles, typeMakes, type AsmProjectType } from './AsmProjectType';
import { useCart } from '../lib/cart-project';
import type { SpindleThen } from '../lib/spindle';
import { AsmCopyBlock } from './AsmCopyBlock';
import { AsmDeleteBlock } from './AsmDeleteBlock';
import { AsmMoveMusic } from './AsmMoveMusic';
import { AsmMoveGfx } from './AsmMoveGfx';
import { GFX_THE } from '../lib/gfx-place';
import { programMemory } from '../lib/program-memory';
import { newWatchState, RunBack, VIC_SCREEN, type BackEnd, type BackFrame, type BackStops, type FilmMarks } from '@mimir/core';
import { asmSnapshotStart, buildHash, pickedSids, programSids, viceArgsWithSids, type AsmSnapshotStart } from '@mimir/core';
import { sidsNamed } from '../lib/c64-sids';
import { asmFlowProgram, paintTakes } from '@mimir/core';
import { asmOnProjectDisk, asmProjectDisk, loadStopChoices, loadStopText, sameLoadStop, type LoadStop } from '@mimir/core';
import { asmDriveCode, asmLineStatement, asmRunLineAt, asmRunOf, assembleIn, drivePeek, DRIVE_RAM_END, MODE_LEN, OPC, tidyDriveBreaks, type AsmDriveBlock, type AsmDriveRow } from '@mimir/core';
import type { MediaTimeline, ScriptAssemblerData, ScriptAssemblerRequest, ScriptDebugRequest, Settings } from '@mimir/core';
import { secondsText, type LoadPlace } from './LoadTimeline';
import { ASM_SOURCE, ASM_TEXT, asmFileKind, asmMakeProblems, asmNewFileName, asmNewFilePath, asmNewFileText, type AsmFileKind, type AsmMakeProblem, type AsmNewKind, type AsmTools, asmAddrOf, asmDiskImage, asmImportInMain, asmArgLibdirs, asmDropPath, asmCallSite, type AsmKeptAt, asmEndText, asmLineAt, asmMacroAt, asmMacroAddrs, asmMachine, checkAsm, dataFiles, endedWell, h4, LANG_TITLE, mainFile, splitArgs, splitLabel, type Addr, type AsmCheck, type ScriptLang, type ScriptMachine } from '@mimir/core';
import type { AsmChangeRequest, AsmEntry, AsmFolder, AsmStartInfo, BuildResult, GitVersion } from '../../shared/ipc';
import { projectFileName, projectNameProblem } from '../../shared/projects';
import type { MenuItem, Message } from '../lib/types';
import { Icon } from '../lib/icons';
import { HelpTip } from './HelpTip';
import { LINT_SOURCE, MAKE_SOURCE } from '../lib/assembler';
import { buildSeen, problemsNow, withChanged } from '../lib/asmbuild';
import { cx, errorText, fmtBytes, store } from '../lib/util';
import { ownPick, scriptPickInfo, templatePick } from '../lib/scriptpick';
import { DirSwitch, backKey, unseen, useAltHeld, useDebugDir } from './DebugDir';
import { SNAPS_MOST, SnapshotsButton, debugSnaps, dropDebugSnaps, findDebugSnap, removeDebugSnap, renameDebugSnap, takeDebugSnap, type DebugSnap } from './DebugSnapshots';
import { asmMachineOf, NO_TABS, useAssembler, type AsmBreakInfo, type AsmMachineKind, type AsmSplit, type AsmTabs } from '../store/assembler';
import { runDebugCommands } from '../lib/scriptdebug';
import { useAsmLink, type AsmBlockRan, type AsmBuildDone, type AsmBuilt, type AsmDropped, type AsmInsert, type AsmInputChoice } from '../store/asmlink';
import { runScreenSize, useScripts } from '../store/scripts';
import { CODE_LIB_PART, DOCK_ROOM, SCRIPTS_PART, codeLibPartOf, dockParts, scriptsPartOf, useUi, type RunIn } from '../store/ui';
import { AsmScriptsDock, SCRIPTS_DOCK } from './AsmScriptsDock';
import { ultimateDo, ultimateName, ultimateWindow, useUltimate } from '../lib/ultimate';
import { Splitter } from './Splitter';
import { DebugPanel, regsOf, type DebugRegs } from './ScriptDebug';
import { BreakpointsPanel, type BreakAddKind } from './Breakpoints';
import { BreakCondModal, LoadStopList, namesOnScreens } from './ReasmDebug';
import { MediaSwitch } from './MediaSwitch';
import { DriveBuiltCode, DriveCode, type DriveSourceLine } from './ReasmDrive';
import { asmBreakKey, asmBreakPlace, asmBreakRows, asmWatchSpan, parseAsmBreakPlace, type AsmLineBreak } from '../lib/asmbreaks';
import { initValue } from '../lib/scriptinit';
import { ASM_WATCH_MAX, SCREEN_STOPS_MAX, compileCond, h2, screenKey, tidyAsmBreakpoints, asmDebugNames, type AsmLineBreakpoint, type AsmWatchRow, asmWatchRows, asmWatchedStops, asmWatchText, condStops, condText, keepWatchSeen, parseAsmWatch, readyConds, screenHitText, screenSquareText, tidyAsmScreenStops, tidyAsmWatchpoints, tidyBreakName, tidyCond, watchAfter, watchBefore, watchNext, watchOnSentence, watchSet, type AsmScreenStop, type AsmWatchpoint, type BreakCond, type BreakRow, type CondContext, type ReadyCond, type ScreenHit, type ScreenOn, type WatchHit, type WatchOn, type WatchSet, type WatchState } from '@mimir/core';
import { cyclesFor, ScriptScreenPanel, useC64Text } from './ScriptScreen';
import type { VicCycles } from '@mimir/core';
import { ScreenEditWindow } from './ScreenEdit';
import { asmConstEdit, asmScreenAt, machineScreen, machineScreenWrite, screenDoc, screenDocChanges, screenDocOf, screenDocSource, type AsmScreen, type MachineScreen, type ScreenDoc, type ScreenDocWrite } from '@mimir/core';
import { resetC64, screenCart, useC64Cart } from '../lib/c64cart';
import { soundRun } from '../lib/c64-sound';
import { AsmDeleteFiles, pickedText } from './AsmDeleteFiles';
import { pickOf, pickTops } from '../lib/treepick';
import { AsmTabs as TabRow, AsmTree, baseName, fileIcon, isOutsidePath, parentOf, type TreeEdit } from './AsmTree';
import { AsmOutput, type AsmBuild, type AsmBuildProblem, type AsmCycles, type AsmRunKept, type AsmRunOf } from './AsmOutput';
import { AsmBlockDialog, type AsmBlockInsert, type AsmGfxPick, type AsmPreviewRan } from './AsmBlockDialog';
import { scriptInRow } from './AsmGfxScript';
import { AsmExportModal, type AsmExportWhat } from './AsmExport';
import { AsmImport, type AsmImportResult } from './AsmImport';
import type { AsmCallInsert } from './AsmKernal';
import type { AsmRasterView } from './AsmRaster';
import { HEAT_COLOURS, HIDE_HEAT_CMD, type AsmProfileView } from './AsmProfile';
import type { AsmTestsView } from './AsmTests';
import { AsmDiskExport, type AsmDiskChoice } from './AsmDiskExport';
import { Modal } from './Modal';
import { useLibrary, type LibraryRef } from '../store/library';
import { choosePicture, offerAnim, useAnims, usePictures } from '../store/pictures';
import { codeLibAllMacros, codeLibCall, codeLibMacroAt, codeLibMacros, codeLibProjectFile, codeLibSignature, codeLibTake, definesMacro, isBookmarkColor, kickToTass, type AsmBlockKind, type AsmBookmark, type CodeLibKind } from '@mimir/core';
import { useCodeLib } from '../store/codelib';
import { AsmMacroPanel } from './AsmMacroList';
import type { AsmLibMacro } from '../monaco/providers';
import type { AsmMacroDefined } from '../store/asmlink';
import { asmBookmarkSpan } from './AsmBookmarks';
import { asmLineBytes, linesSelCount, selCountText } from '../lib/selcount';
import { usePcFlash } from '../lib/pcflash';
import { foldScriptTables, tablesIn, type TablePick } from '../lib/asmfold';
import { useGraphZones, useMacroZones, usePictureZones } from './AsmEditorZones';

const kr = window.kr;
type MonacoNs = typeof Monaco;
type ToastKind = 'ok' | 'info' | 'warn' | 'err';
type ToastFn = (msg: string, kind?: ToastKind) => void;
/** `owner`: the button that opened the menu, which closes it again (ContextMenuState.owner) */
type OnMenu = (x: number, y: number, items: MenuItem[], owner?: string) => void;
/** where a file opens: at a line (and column); `soft`: the debugger's line, scrolled to only when out of view, the
 *  cursor put on it (its line's highlight is then the debugger's line too) and the focus left where it is; `keep`: in
 *  a tab that stays (else in the preview tab, when it is not open yet) */
type OpenAt = { line?: number; col?: number; soft?: boolean; keep?: boolean };

/** a template as the Inspector's Script offers it: its row in the window a script is chosen in has the key the
 *  Inspector asks for it by (+tpl:js:anim_star) */
const starterRow = (t: ScriptTemplate): AsmBlockScript['starters'][number] => ({ name: t.name, title: t.title, code: t.code as 'js' | 'py', row: templatePick(t, `+tpl:${t.code}:${t.name}`, scriptPickInfo(t)) });
/** a list for each kind of block a script can make */
const eachMade = <T,>(of: (k: AsmMadeKind) => T): Record<AsmMadeKind, T> => Object.fromEntries(ASM_MADE_KINDS.map(k => [k, of(k)])) as Record<AsmMadeKind, T>;
/** the templates with what each declares (read once) */
const TPL_SPECS = [...JS_TEMPLATES, ...PY_TEMPLATES].filter(t => t.code === 'js' || t.code === 'py').map(t => ({ t, spec: scriptBlockSpec(t.source, t.code) }));
/** the templates that make each kind of block (the sprite animations, a sine), the Inspector's Script's to start from */
const GFX_STARTERS = eachMade(k => TPL_SPECS.filter(x => madeSpecFits(x.spec, k)).map(x => starterRow(x.t)));
/** and those that go on with what a script before them made (they take it in), with what they declare: the Inspector's
 *  Then's */
const GFX_MOVERS = eachMade(k => TPL_SPECS.filter(x => madeSpecMoves(x.spec, k)).map(x => ({ spec: x.spec, row: starterRow(x.t) })));
/** the templates a script block can call: those that declare an output (an AI client is told them, and a copy of one
 *  is added to the project when a block it asked for calls it) */
const BLOCK_TEMPLATES = [...JS_TEMPLATES, ...PY_TEMPLATES].filter(t => (t.code === 'js' || t.code === 'py') && scriptBlockSpec(t.source, t.code).outputs.length > 0);
/** a script block as it is called in what is said: its script, or its scripts in the order they run */
const blockName = (b: Pick<AsmScriptBlock, 'script' | 'then'>): string => scriptBlockScripts(b).join(' → ');
/** an input of a block's script as the Inspector's Script shows it */
/** files bigger than this are not read as text (no source is this big) */
const TEXT_MAX = 4 * 1024 * 1024;
/** an animation of sprites that Paint exported */
const ANIM_FILE = /\.msan$/i;
/** at most this many of the folder's text files are read */
const TEXT_FILES = 800;
/** instructions the debugger runs before it lets the window draw (Continue, Over and Out go on in parts) */
const DEBUG_SLICE = 400_000;
/** the bytes a D64 holds (664 blocks of 254): a file of the folder bigger than the room left on the project's disk is
 *  not read for it */
const DISK_ROOM = 664 * 254;
/** the drive's code beside the code: live while the whole C64 is debugged, as built when nothing is (kept for the next
 *  Debug and the next time too) */
const ASM_FOLLOW_KEY = 'kr.asmFollow';
const NO_DRIVE_BREAKS: readonly number[] = [];
/** a sentence's first letter in capitals */
const upFirst = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
/** how long after the last key a file is written */
const WRITE_MS = 500;

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** how long a script block's script may run before it is stopped (Python is loaded in that time, the first time) */
const BLOCK_RUN_MS = 30000;
/** the first line a block's script printed (none: undefined) */
const firstPrint = (r: { prints?: string[] }): string | undefined => r.prints?.find(l => l.trim())?.trim();
/** the editors' options (the first and the split's are alike) */
const editorOptions = (): Monaco.editor.IStandaloneEditorConstructionOptions => ({
  model: null, theme: 'mimir', automaticLayout: true, fontFamily: "'JetBrains Mono', ui-monospace, Consolas, monospace",
  fontSize: 13, lineHeight: 20, minimap: { enabled: false }, scrollBeyondLastLine: false, renderLineHighlight: 'all',
  smoothScrolling: true, padding: { top: 8 }, guides: { indentation: false }, stickyScroll: { enabled: false }, mouseWheelZoom: true,
  tabSize: 8, insertSpaces: true, quickSuggestions: { other: true, comments: false, strings: false }, wordBasedSuggestions: 'off', acceptSuggestionOnEnter: 'off', tabCompletion: 'off', suggestOnTriggerCharacters: true,
  glyphMargin: true,
  // (what comes next at the caret, asmSuggest: its grey text alone, without the bar of buttons over it)
  inlineSuggest: { enabled: true, showToolbar: 'never' },
});
/** Ctrl+\ splits the editor: the key Windows calls VK_OEM_5, as Monaco and VS Code take it (on a Swedish keyboard that is
 *  §, top left; the key right of Ä is Monaco's Ctrl+/, a line commented) */
const isSplitKey = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.keyCode === 220;
/** the key's name as the keyboard has it, read once (§ on a Nordic keyboard) */
let splitKeyName = 'Ctrl+\\';
void (navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard?.getLayoutMap?.()
  .then(m => { if (m.get('Backquote') === '§') splitKeyName = 'Ctrl+§'; }, () => null);
/** the split's share of the room, as it may be dragged */
const splitSize = (v: number) => Math.max(0.15, Math.min(0.85, v));
/** a file's name in a path of the computer's (\ or /), as baseName is of a path in the folder */
const fileName = (path: string) => path.replace(/^.*[\\/]/, '');
/** how the PRG Mimir assembled differs from the one the build made, as words after "and …" (null: they are the same) */
const prgDiff = (own: Uint8Array, built: Uint8Array): string | null => {
  const at = (p: Uint8Array) => (p.length >= 2 ? p[0] | (p[1] << 8) : 0);
  if (at(own) !== at(built)) return `its load address $${h4(at(own))} is not that of`;
  if (own.length !== built.length) return `its ${own.length - 2} bytes are not the ${built.length - 2} of`;
  let n = 0;
  for (let i = 2; i < own.length; i++) if (own[i] !== built[i]) n++;
  return n ? `${n} of its ${own.length - 2} bytes are not as in` : null;
};
/** `fn` on each of `items`, `n` at a time */
async function inParallel<T>(items: readonly T[], n: number, fn: (t: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}
/** a path of the folder with `..` and `.` taken out (the assembler's problems name files from the main file's folder) */
const tidyPath = (p: string) => p.split('/').reduce<string[]>((o, s) => { if (s === '..') o.pop(); else if (s && s !== '.') o.push(s); return o; }, []).join('/');
/** the editor's language for each kind of text file but the sources (monaco/setup.ts has them; make-language.ts the
 *  makefiles') */
const TEXT_LANG: Record<Exclude<AsmFileKind, 'source'>, string> = {
  make: 'makefile', bat: 'bat', shell: 'shell', powershell: 'powershell', markdown: 'markdown', javascript: 'javascript', python: 'python', ini: 'ini', text: 'plaintext', data: 'plaintext',
};
/** the editor's language for a file of the folder */
const editorLang = (path: string, lang: ScriptLang) => { const k = asmFileKind(path); return k === 'source' ? (lang === '64tass' ? 'tass64' : 'kickass') : TEXT_LANG[k]; };
/** what a new batch file, shell script or makefile does, said when it is made */
const newFileNote = (file: string, main: string) => (asmFileKind(file) === 'make'
  ? `Made ${file}: make builds ${fileName(main)} as Run does, make run starts it in VICE, make clean deletes what the build wrote (a rule's commands start with a tab)`
  : `Made ${file}: it builds ${fileName(main)} as Run does and starts it in VICE`);
/** a model's indentation for its file: a makefile's commands start with a tab, so Tab puts one there; the rest as
 *  their text has it (spaces for a new one) */
const setIndent = (m: Monaco.editor.ITextModel, path: string) => {
  if (asmFileKind(path) === 'make') m.updateOptions({ insertSpaces: false, tabSize: 8 });
  else m.detectIndentation(true, 8);
};
const uriOf = (monaco: MonacoNs, path: string) => monaco.Uri.from({ scheme: 'asm', path: `/${path}` });
/** a file the sources import from outside the folder, read only (`asmx:`, by the name the sources give it) */
const outsideUriOf = (monaco: MonacoNs, key: string) => monaco.Uri.from({ scheme: 'asmx', path: `/${encodeURIComponent(key)}` });
const pathOfUri = (uri: Monaco.Uri) => (uri.scheme === 'asm' ? uri.path.replace(/^\//, '') : uri.scheme === 'asmx' ? decodeURIComponent(uri.path.replace(/^\//, '')) : null);
/** whether `full` is the folder `dir` or in it */
const inside = (dir: string, full: string) => { const d = dir.replace(/[\\/]+$/, '').toLowerCase(), f = full.toLowerCase(); return f === d || f.startsWith(`${d}\\`) || f.startsWith(`${d}/`); };
const joinDir = (dir: string, sub: string) => `${dir.replace(/[\\/]+$/, '')}${dir.includes('\\') ? '\\' : '/'}${dir.includes('\\') ? sub.replace(/\//g, '\\') : sub}`;
/** the folder's listing without the project's own project file (Mimir writes it as the project changes: not a file to
 *  open in the editor) */
const withoutProjectFile = (f: AsmFolder, name: string): AsmFolder => {
  const own = projectFileName(name).toLowerCase();
  // (`.mimir.json`: an older Mimir's)
  return { ...f, entries: f.entries.filter(e => e.dir || ![own, `${own}.json`].includes(e.path.toLowerCase())) };
};

/** Continue in the Assembler (spec 10.7): an Assembler project made of the re-assembled program, its blocks marked. */
export interface AsmContinueInfo { name: string; parent: string; lang: ScriptLang; main: string; blocks: number; sources: number }
export function ContinueInAssemblerModal({ info, onCreate, onClose }: { info: AsmContinueInfo; onCreate: (name: string, parent: string, lang: ScriptLang, git: boolean) => Promise<void>; onClose: () => void }) {
  return (
    <Modal title="Continue in the Assembler" onClose={onClose} className="asm-continue">
      <div className="modal-body">
        <p className="small">A new Assembler project of this program: its re-assembled source, which builds the program byte for byte, in a folder of its own, to go on writing as your own. Each block the analysis found that is not code (sprites, charsets, music, tables, text…) is marked in the source (<span className="mono">{info.lang === '64tass' ? ';' : '//'} @block sprite</span> … <span className="mono">@end</span>), so Graphics, Memory and the inspector show it as what it is; the rest is code. This project stays as it is; the new one opens in its place.</p>
        <NewFolderForm parent={info.parent} name={info.name} lang={info.lang} label="Continue in the Assembler" submit="Create and open" onCreate={onCreate} onCancel={onClose}
          makes={where => <>Creates <span className="mono">{where}</span> with its project file and {info.sources === 1 ? 'the source' : `${info.sources} sources`} (<span className="mono">{info.main}</span> the main file, which Run builds), {info.blocks === 1 ? 'a block' : `${info.blocks} blocks`} marked in {info.sources === 1 ? 'it' : 'them'}, and the files they load.</>} />
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------------------------------------------------------- */

/** The start screen's Assembler page: a new Assembler project (a folder with a first source), or a folder of sources
 *  opened as one (a dialog, or one opened before): `onCreate` and `onOpen` make the project and open it in the window. */
export function AssemblerHome({ onBack, onCreate, onOpen }: {
  onBack: () => void;
  onCreate: (name: string, parent: string, lang: ScriptLang, git: boolean, type: AsmProjectType) => Promise<void>;
  onOpen: (path?: string) => Promise<void>;
}) {
  const [info, setInfo] = useState<AsmStartInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  useEffect(() => { kr?.assemblerStart().then(setInfo, (e: unknown) => setError(errorText(e))); }, []);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const open = (path?: string) => run(() => onOpen(path));
  const forget = (dir: string) => run(async () => { const recent = await kr!.assemblerForget({ dir }); setInfo(i => i && { ...i, recent }); });
  const recent = info?.recent ?? [];
  return (
    <div className="start asm-home">
      <div className="start-box">
        <div className="qp-head">
          <button className="btn ghost" onClick={onBack} title="Back to the start screen"><Icon name="left" size={14} />Start</button>
          <h1>Assembler</h1>
          <span className="muted">Kick Assembler or 64tass sources, as in the script editor</span>
        </div>
        <p className="asm-home-lead">An Assembler project is a folder of sources with its project file, opened in Mimir's window as any project is: the <b>Assembler</b> tab lists its files beside the code, checks what you type as you type it and writes it to its file at once; <b>Run</b> builds the main file with KickAss.jar or 64tass and starts it in VICE, <b>Debug</b> goes through it a step at a time. Graphics, Memory, the inspector and the Explorer show the program the sources make, and the Git tab its folder. <b>Open folder…</b> makes a folder of sources an Assembler project (its project file is written into it), or opens the project in it.</p>
        {creating && info
          ? <NewFolderForm parent={info.parent} types onCreate={onCreate} onCancel={() => setCreating(false)} />
          : <div className="start-actions">
            <button className="btn primary" autoFocus disabled={busy} onClick={() => void open()}><Icon name="folder" size={14} />Open folder…</button>
            <button className="btn" disabled={busy || !info} onClick={() => setCreating(true)}><Icon name="plus" size={14} />New…</button>
          </div>}
        {recent.length > 0 && <section className="start-recent" aria-label="Folders opened before">
          <h2>Opened before</h2>
          <ul>
            {recent.map(r => <li key={r.dir} className={cx('start-row', !r.exists && 'gone')}>
              <button className="sr-open" disabled={busy || !r.exists} onClick={() => void open(r.dir)} title={r.exists ? r.dir : `${r.dir} is not there any more`}>
                <Icon name="folder" size={15} /><span className="sr-name">{r.name}</span><span className="sr-dir mono">{r.exists ? r.dir : 'not found'}</span><span className="sr-when">{new Date(r.opened).toLocaleDateString()}</span>
              </button>
              <button className="icon-btn" aria-label={`Take ${r.name} off the list`} title="Take it off the list (the folder stays as it is)" onClick={() => void forget(r.dir)}><Icon name="x" size={13} /></button>
            </li>)}
          </ul>
        </section>}
        {error && <div className="np-error" role="alert">{error}</div>}
      </div>
    </div>
  );
}

/** A new Assembler project: its name, where its folder goes, the assembler its first source is written for, what it is
 *  to be built as (`types`: a program or a cartridge, AsmProjectType.tsx), and a git repository or none (the box as it
 *  was ticked last, as in New project). Continue in the Assembler asks the same but for the type, with the name and
 *  language it starts with, its own label, what it makes and its button; the start screen's New project shows it with a
 *  way back to the kind of project (`onBack`). */
export function NewFolderForm({ parent: parent0, types, onCreate, onCancel, onBack, name: name0 = '', lang: lang0 = 'kickass', label = 'New Assembler project', makes, submit: submitText = 'Create' }: {
  parent: string; types?: boolean; onCreate: (name: string, parent: string, lang: ScriptLang, git: boolean, type: AsmProjectType) => Promise<void>; onCancel: () => void; onBack?: () => void;
  name?: string; lang?: ScriptLang; label?: string; makes?: (where: string) => ReactNode; submit?: string;
}) {
  const [name, setName] = useState(name0);
  const [parent, setParent] = useState(parent0);
  const [lang, setLang] = useState<ScriptLang>(lang0);
  const [type, setType] = useState<AsmProjectType>(ASM_PROGRAM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const git = useUi(s => s.newProjectGit);
  const [gitFound, setGitFound] = useState<GitVersion | null | undefined>(kr ? undefined : null);
  useEffect(() => { let gone = false; kr?.gitVersion().then(v => { if (!gone) setGitFound(v); }, () => { if (!gone) setGitFound(null); }); return () => { gone = true; }; }, []);
  const withGit = git && !!gitFound;
  const n = name.trim(), problem = projectNameProblem(name);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (problem || busy) return;
    setBusy(true); setError(null);
    try { await onCreate(n, parent, lang, withGit, type); } catch (err) { setError(errorText(err)); setBusy(false); }
  };
  const has = typeFiles(type);
  const where = `${parent.replace(/[\\/]+$/, '')}${parent.includes('/') && !parent.includes('\\') ? '/' : '\\'}${n}`;
  return (
    <form className="new-project" onSubmit={submit} aria-label={label}>
      <label className="field"><span>Name</span>
        <input autoFocus value={name} onChange={e => { setName(e.target.value); setError(null); }} placeholder="my-intro" spellCheck={false} className={cx(!!n && problem && 'bad')} aria-invalid={!!n && !!problem} />
      </label>
      <div className="field"><span>Folder it goes in</span>
        <div className="np-parent"><span className="mono" title={parent}>{parent}</span>
          <button type="button" className="btn small" onClick={() => void kr?.projectParent().then(r => { if (r) setParent(r.dir); }, (e: unknown) => setError(errorText(e)))}><Icon name="folder" size={13} />Change…</button></div>
      </div>
      <label className="field"><span>Written for</span>
        <select value={lang} onChange={e => setLang(e.target.value === '64tass' ? '64tass' : 'kickass')} aria-label="Assembler">
          <option value="kickass">Kick Assembler (KickAss.jar)</option><option value="64tass">64tass</option>
        </select>
      </label>
      {types && <AsmTypePicker value={type} onChange={setType} />}
      <label className={cx('check np-git', gitFound === null && 'off')} title={gitFound ? `${gitFound.path} (git ${gitFound.version})` : undefined}>
        <input type="checkbox" checked={withGit} disabled={!gitFound} onChange={e => useUi.getState().set({ newProjectGit: e.target.checked })} />
        <span>Create a git repository (.git) in the folder
          <small className="muted">{gitFound === null
            ? ' — git is not installed: Mimir found no git.exe on PATH or in Program Files (Git for Windows, git-scm.com)'
            : <> — with a <span className="mono">.gitignore</span> that leaves out what the builds and Pack write (<span className="mono">out</span>, <span className="mono">packed</span>, <span className="mono">build</span>). The Git tab stages, commits and pushes.</>}</small>
        </span>
      </label>
      <div className="np-where">{n && !problem
        ? makes ? makes(where) : <>Creates <span className="mono">{where}</span> with its project file{has.length > 1 ? ', ' : ' and '}{has.map((f, i) => <Fragment key={f}>{i ? (i === has.length - 1 ? ' and ' : ', ') : ''}<span className="mono">{f}</span></Fragment>)} in it: {typeMakes(type)}.</>
        : <span className={cx(n && 'bad')}>{problem}</span>}</div>
      {error && <div className="np-error" role="alert">{error}</div>}
      <div className="np-foot">{onBack && <button type="button" className="btn ghost" onClick={onBack}><Icon name="left" size={14} />Back</button>}<span className="grow" /><button type="button" className="btn" onClick={onCancel}>Cancel</button><button type="submit" className="btn primary" disabled={!!problem || busy}>{busy ? 'Creating…' : submitText}</button></div>
    </form>
  );
}

/* ---------------------------------------------------------------------------------------------------------------- */

/** a run of the program going an instruction at a time, in Mimir's 6510 (memory only) or in the whole C64 (AsmC64):
 *  its machine and check, the registers before the last step (what it changed is marked) */
/** (`attach`: the cartridge attached to Mimir's C64 that the whole C64 was started with, spec 13.2h) */
/** (`hits`: the times the run was at each breakpoint, by its address; `watch`: what the run saw of the watchpoints;
 *  `watchHit`, `screenHit`: the watchpoint or the watched square that stopped it where it stands; `watched`: the
 *  watchpoints' first bytes before the last step) */
const NO_WATCHPOINTS: readonly AsmWatchpoint[] = [], NO_SQUARES: readonly AsmScreenStop[] = [], NO_NAMES: ReadonlyMap<string, number> = new Map();
/** the bytes of a watchpoint whose values are kept from before a step */
const WATCH_SHOWN = 8;
/** a Debug: its machine, the check it runs, … (`snap`: the name of the library's snapshot it went on from) */
/** (`spin`: started from Spindle's disk or from the project's cartridge, which bring the program. `c` has the lines of the
 *  part that is there where several share memory; `fronts`: those made so far) */
/** a line a run goes on to, at its address */
interface AsmGoal { addr: Addr; file: string; line: number }
interface Debugging { spin?: PartsDebug & { fronts: Map<AsmCheck, AsmCheck> }; m: ScriptMachine | AsmC64; c: AsmCheck; prev: DebugRegs | null; attach?: AttachedCart | null; snap?: string; hits: Map<Addr, number>; watch: WatchState; watchHit: WatchHit | null; screenHit: ScreenHit | null; watched: Map<Addr, number> | null }

const NO_BOOKMARKS: Record<string, AsmBookmark> = {};
/** how long after the last key the bookmarks' new lines are kept in the project */
const BM_SYNC_MS = 400;
/** the class that gives a bookmark's decorations its colour (--bm): a preset's, or one made for a colour of the user's own */
function bmColorClass(color?: string): string {
  if (!color || !isBookmarkColor(color)) return 'asm-bmc-amber';
  if (!color.startsWith('#')) return `asm-bmc-${color}`;
  const k = `asm-bmc-x${color.slice(1).toLowerCase()}`;
  let st = document.getElementById('asm-bm-colors') as HTMLStyleElement | null;
  if (!st) { st = document.createElement('style'); st.id = 'asm-bm-colors'; document.head.appendChild(st); }
  if (!st.textContent?.includes(`.${k}{`)) st.textContent = `${st.textContent ?? ''}.${k}{--bm:${color}}\n`;
  return k;
}
/** a bookmark's colour as #rrggbb (the overview ruler takes no CSS variable) */
function bmHex(color?: string): string {
  if (color?.startsWith('#')) return color;
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--bm-${color && isBookmarkColor(color) ? color : 'amber'}`).trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : '#e5a83b';
}

export interface AssemblerTabProps {
  /** the project's folder, its name */
  dir: string; name: string;
  /** what the project is written for and builds (Project.asm), and a change to it (an undoable step of the project) */
  info: AsmProjectInfo;
  onInfo: (label: string, change: Partial<AsmProjectInfo>) => void;
  /** the tab is shown: its keys work only then (it stays open behind the other tabs, its debugger running) */
  active: boolean;
  toast: ToastFn;
  onMenu: OnMenu;
  /** Release…: the window's dialog of what the build is made into */
  onRelease: () => void;
  /** the project closed (what is not written yet is written first): the start screen */
  onClose: () => void;
  /** the arguments in Settings → Toolchain → Assemblers (Mimir's check takes their defines, as it does the project's) */
  toolArgs: { kick: string; tass: string };
  /** the toolchain (Settings → Toolchain): what a new batch file, shell script or makefile builds and starts the program
   *  with */
  tools: AsmTools;
  /** Settings at the Assembler project page (the project's language, main file, arguments, where Debug runs) */
  onSettings: () => void;
  /** Settings at the rules of format assist (Settings → Format assist) */
  onFormatRules: () => void;
  /** the button whose menu is open (ContextMenuState.owner): the toolbar's arrows say so and close it again */
  menuOwner?: string | null;
  /** the window's Messages, a tab of the output panel (spec 10.7, En panel under) */
  messages?: Message[];
  onClearMessages?: () => void;
  /** the MCP tab's terminal (spec 13.11), a tab of the output panel too */
  mcp?: ReactNode;
  /** how Import writes a disassembled program's hardware registers and KERNAL routines (Settings → Assembler project):
   *  names from include/c64-hardware.asm, names defined in its sources, or their addresses */
  hw: Settings['hwInclude'];
  /** the bookmarks (info.bookmarks): Ctrl+F2 on a line asks for the editor of the bookmark there (`id`) or of a new one
   *  (`end`: the last line selected); a click on a bookmark's mark shows its note in the list; the bookmarks that moved
   *  with their lines as the code was edited; a file or folder renamed (its bookmarks follow it) */
  onBookmark: (at: { file: string; line: number; end: number | null; id: string | null }) => void;
  onBookmarkSelect: (id: string) => void;
  onBookmarkLines: (moved: Record<string, { line: number; end?: number }>) => void;
  /** the breakpoints on lines as they are now (set, taken away, said something of, or moved with their lines): kept in
   *  the project (info.breakpoints), from where they are read as the project opens */
  onBreakLines: (list: AsmLineBreakpoint[]) => void;
  onBookmarksRenamed: (from: string, to: string) => void;
  /** an item of a picture in the editor clicked (lib/asmgfx.ts): its bytes picked, as a click on one in the listing picks
   *  them (`extend`: with Shift, the selection up to them) */
  onPick: (c: { a: Addr; n: number }, extend: boolean) => void;
  /** the project's scripts (a script block of the source calls one by its name; the script library's are read from
   *  their store), a template's copy added to the project for a block (gives the name it got), and a script shown in
   *  the Scripts tab */
  scripts: readonly UserScript[];
  onAddBlockScript: (t: ScriptTemplate) => string;
  onOpenScript: (name: string) => void;
  /** the table at the caret (the lines selected, or the block or data the caret is in) added to the library */
  onLibraryTable: () => void;
  /** what a script block has written (its graphics, its tables) added to the library; `name`: what the block is called */
  onLibraryBlock: (block: AsmScriptBlock, name: string) => void;
  /** a project's script given a new source (`what`: the step to undo, as it is named); false: there is no such script */
  onScriptSource: (name: string, source: string, what: string) => boolean;
  /** the macro and code libraries (spec 10.8), App's view in its form for the foot of the file list: a line there that
   *  opens them upward over the files, as an editor's Outline is in VS Code */
  libDock?: ReactNode;
  /** the disks mounted in Mimir (spec 13.5r): the whole C64 Debug runs in has the one in drive 8 in its drive (spec
   *  10.7, Disken i station 8), and one put in while it is debugged goes in */
  media?: AsmDiskMedia | null;
  /** the debugged machine's memory at `a` in the Memory tab (where a load went that is no line of the sources) */
  onMemory?: (a: Addr) => void;
  /** a disk image of the folder mounted in Mimir, in drive 8 (its file's menu, Mount in drive 8) */
  onMount?: (name: string, path: string, bytes: Uint8Array) => void;
  /** a picture of the folder's opened in Paint, and saved here again (its file's menu, spec 10.12) */
  onPaint?: (file: { name: string; path: string; bytes: Uint8Array }) => void;
}

/** The disks mounted in Mimir by their file names, the one in drive 8 (-1: none) and its bytes (null: none); one of
 *  them put in, the next (after the last, the first), and the one a whole C64 set back in time has in its drive (none of
 *  them: nothing) */
export interface AsmDiskMedia {
  disks: readonly string[]; diskAt: number; disk: Uint8Array | null;
  onDisk: (i: number) => void; onNextDisk: () => void; onDiskIs: (bytes: Uint8Array) => void;
}

/** The Assembler tab of an Assembler project: its folder opened (listed, watched), then the files and the code. */
export function AssemblerTab(p: AssemblerTabProps) {
  const [folder, setFolder] = useState<AsmFolder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { dir, toast } = p;
  useEffect(() => {
    let gone = false;
    // (the breakpoints on lines the project keeps are the Assembler's from here on: before any file has an editor)
    useAssembler.getState().seedBps(dir, p.info.breakpoints ?? []);
    kr?.assemblerOpen({ path: dir }).then(f => { if (!gone && f) setFolder(withoutProjectFile(f, p.name)); }, (e: unknown) => { if (!gone) { setError(errorText(e)); toast(`The project's folder could not be opened: ${errorText(e)}`, 'err'); } });
    return () => { gone = true; void kr?.assemblerClose({ dir }).catch(() => null); useAsmLink.getState().reset(); };
  }, [dir]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!folder) return <div className={cx('scripts asm-ws', !p.active && 'asm-hidden')}><p className={cx('muted small asm-out-p', error && 'err-text')}>{error ?? 'Reading the project\'s folder…'}</p></div>;
  return <AsmWorkspace {...p} folder={folder} onFolder={setFolder} />;
}

/** the whole C64's picture shown, and a count that tells one from the next */
interface RunPicture { p: VicScreen; n: number; beam: RasterBeam | null; lines: (VicLineUse | null)[]; writes: VicWriteMark[]; sprites: VicSpriteShow[]; cycles: VicCycles | null; media: MediaTimeline | null }
/** how often what shows the machine as it runs on is drawn again (the debugger's panel, the drive's code), and how
 *  often the Assembler's whole view is, for the rest (ms). The picture is drawn each animation frame. */
const LIVE_TICK_MS = 100, VIEW_TICK_MS = 500;
/** how long one of them that is due waits for an animation frame with no new picture of the C64's to be drawn in (ms):
 *  a display of 60 or 120 Hz has such frames between the C64's 50 pictures a second, one of 50 Hz has none */
const TICK_WAIT_MS = 24;
/**
 * What a run in the C64's time changes each animation frame: the picture (with its raster lines, marks, sprites and
 * the timeline), the speed reached, and `live`, a count for what shows the machine as it runs (at most one every
 * LIVE_TICK_MS). Kept apart from the view's own state, as the re-assembler's is (ReasmDebug's useRun): a frame draws
 * the C64 screen's panel, and not the Assembler's whole view with its file list, its problems and its editors, which
 * took as long as the emulation did in a large project (spec 10.7, Fönstrets tid medan C64:an kör). `going`: the
 * picture is a frame of a run that goes on (else the machine stands). `live` is the drive's code's count and
 * `panel` the debugger's panel's: each is drawn every LIVE_TICK_MS, half that time apart, so that the two are not
 * laid out and painted in the same animation frame.
 */
const useAsmRun = create<{ pic: RunPicture | null; rate: number | null; live: number; panel: number; going: boolean }>(() => ({ pic: null, rate: null, live: 0, panel: 0, going: false }));

type ScreenPanelProps = ComponentProps<typeof ScriptScreenPanel>;
/** the last run's picture, kept after it ended */
type KeptPicture = Pick<ScreenPanelProps, 'picture' | 'beam' | 'lines' | 'writes' | 'sprites' | 'cycles'>;
/**
 * The Assembler's C64 screen. `of`: the whole C64 that is debugged (the run's picture from useAsmRun, drawn each
 * frame, and its text screen read as it is now), the picture kept of the last run, or null (a run in memory only: the
 * text screen the view gives).
 */
function AsmScreenPanel({ of, ...p }: Omit<ScreenPanelProps, keyof KeptPicture | 'frame' | 'media' | 'rate'> & { of: AsmC64 | KeptPicture | null }) {
  const pic = useAsmRun(x => x.pic), rate = useAsmRun(x => x.rate), going = useAsmRun(x => x.going);
  const run = of instanceof AsmC64, text = useC64Text(run ? of : null, going);
  const shown: KeptPicture = run ? { picture: pic?.p ?? null, beam: pic?.beam ?? null, lines: pic?.lines ?? null, writes: pic?.writes ?? null, sprites: pic?.sprites ?? null, cycles: pic?.cycles ?? null }
    : { picture: of?.picture ?? null, beam: of?.beam ?? null, lines: of?.lines ?? null, writes: of?.writes ?? null, sprites: of?.sprites ?? null, cycles: of?.cycles ?? null };
  return <ScriptScreenPanel {...p} {...shown} {...(run ? { screen: text } : {})} frame={pic?.n ?? 0} media={run ? pic?.media ?? null : null} rate={rate} />;
}
/** the debugger's panel and the drive's code, drawn again as a run goes on (useAsmRun's `live`) with what the view
 *  last gave them: both read the machine as it is */
function LiveDebugPanel(p: ComponentProps<typeof DebugPanel>) { useAsmRun(x => x.panel); return <DebugPanel {...p} names={namesOnScreens(p.names, p.m)} />; }
function LiveDriveCode(p: ComponentProps<typeof DriveCode>) { useAsmRun(x => x.live); return <DriveCode {...p} />; }

interface WorkspaceProps extends AssemblerTabProps {
  folder: AsmFolder;
  onFolder: (f: AsmFolder) => void;
}

function AsmWorkspace({ folder, onFolder, name, info, onInfo, active, toast, onMenu, menuOwner, messages, onClearMessages, mcp, onRelease, onClose, toolArgs, tools, onSettings, onFormatRules, hw, onBookmark, onBookmarkSelect, onBookmarkLines, onBreakLines, onBookmarksRenamed, onPick, scripts, onAddBlockScript, onOpenScript, onLibraryTable, onLibraryBlock, onScriptSource, libDock, media = null, onMemory, onMount, onPaint }: WorkspaceProps) {
  const dir = folder.dir;
  const ui = useAssembler();
  const activeRef = useRef(active); activeRef.current = active;
  const { c64, setC64 } = useScripts();
  const files = useMemo(() => folder.entries.filter(e => !e.dir), [folder.entries]);
  const paths = useMemo(() => new Set(files.map(f => f.path)), [files]);
  const entryOf = useMemo(() => new Map(folder.entries.map(e => [e.path, e])), [folder.entries]);
  // the text files' texts as they are in the editor; what each holds in its file (as read or written last)
  const [texts, setTexts] = useState<Record<string, string>>({});
  const textsRef = useRef(texts); textsRef.current = texts;
  const [bins, setBins] = useState<Record<string, Uint8Array>>({});
  const [loaded, setLoaded] = useState(false);
  const disk = useRef<Record<string, { text: string; mtime: number }>>({});
  // a file's text written a moment after the last key: the timers, and the files waiting
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const [dirty, setDirty] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShownState] = useState<string | null>(ui.shown[dir] ?? null);
  const shownRef = useRef(shown); shownRef.current = shown;
  const [edit, setEdit] = useState<TreeEdit | null>(null);
  // the files and folders chosen together in the list (Ctrl+click, Shift+click), and those a delete is asked for; what
  // is no longer in the folder is not chosen
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [delFiles, setDelFiles] = useState<AsmEntry[] | null>(null);
  useEffect(() => { setPicked(s => ([...s].every(p => entryOf.has(p)) ? s : new Set([...s].filter(p => entryOf.has(p))))); }, [entryOf]);
  useEffect(() => { setPicked(new Set()); setDelFiles(null); }, [dir]);
  const expanded = useMemo(() => new Set(ui.expanded[dir] ?? []), [ui.expanded, dir]);
  const setShown = (p: string | null) => { setShownState(p); useAssembler.getState().setShown(dir, p); };
  // the tabs over the code (AsmTabs): the files open, and the preview among them
  const tabs = ui.tabs[dir] ?? NO_TABS;
  const tabsNow = () => useAssembler.getState().tabs[dir] ?? NO_TABS;
  const setTabs = (t: AsmTabs) => useAssembler.getState().setTabs(dir, t);
  /** a rename going on: where a path of the list goes now (the tabs and the file shown follow it) */
  const moves = useRef<((p: string) => string | null) | null>(null);
  /** the tabs as the listing `now` has the files: one gone is closed (one renamed follows its file), and the file shown
   *  gone, the tab beside it is shown */
  const fixTabs = (listed: { has: (p: string) => boolean }) => {
    // (a file from outside the folder is not in the listing: its tab stays)
    const now = { has: (p: string) => listed.has(p) || isOutsidePath(p) };
    const t = tabsNow(), mv = moves.current, s = shownRef.current;
    const at = (p: string) => (now.has(p) ? p : (q => (q && now.has(q) ? q : null))(mv?.(p) ?? null));
    const open: string[] = [];
    let preview: string | null = null;
    for (const p of t.open) { const q = at(p); if (q && !open.includes(q)) { open.push(q); if (p === t.preview) preview = q; } }
    if (open.length !== t.open.length || open.some((p, i) => p !== t.open[i]) || preview !== t.preview) setTabs({ open, preview });
    if (s && !now.has(s)) { const q = at(s); setShown(q ?? open[Math.min(Math.max(0, t.open.indexOf(s)), open.length - 1)] ?? null); }
    // (the split's file renamed: it follows it; gone: the split is closed)
    const sp = splitRef.current;
    if (sp && !now.has(sp.path)) { const q = at(sp.path); if (q) setSplit({ ...sp, path: q }); else closeSplit(); }
  };

  /* ---- the files: read when the folder opens, written as they are typed, read again when they change outside ---- */
  useEffect(() => {
    let gone = false;
    void (async () => {
      const want = files.filter(f => ASM_TEXT.test(f.path) && f.size <= TEXT_MAX).slice(0, TEXT_FILES);
      const out: Record<string, string> = {};
      await inParallel(want, 8, async f => {
        try { const r = await kr!.assemblerRead({ dir, path: f.path }); out[f.path] = r.text ?? ''; disk.current[f.path] = { text: r.text ?? '', mtime: r.mtime }; }
        catch (e) { toast(`${f.path} could not be read: ${errorText(e)}`, 'warn'); }
      });
      if (gone) return;
      setTexts(out); setLoaded(true);
    })();
    return () => { gone = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const write = async (path: string): Promise<void> => {
    clearTimeout(timers.current[path]); delete timers.current[path];
    // (the text taken now: the editor may be gone by the time the write is done)
    const m = models.current[path], text = m && !m.isDisposed() ? m.getValue() : textsRef.current[path];
    const done = () => { if (!timers.current[path]) setDirty(d => { if (!d.has(path)) return d; const n = new Set(d); n.delete(path); return n; }); };
    if (text == null || disk.current[path]?.text === text) { done(); return; }
    try { const r = await kr!.assemblerWrite({ dir, path, text }); disk.current[path] = { text, mtime: r.mtime }; }
    catch (e) { toast(`${path} was not written: ${errorText(e)}`, 'err'); return; }
    done();
  };
  const writeAll = () => Promise.all(Object.keys(timers.current).map(write));
  // the window or the project closing: what is not written yet is written first
  const flushRef = useRef(writeAll); flushRef.current = writeAll;
  useEffect(() => { useAsmLink.getState().set({ flush: () => flushRef.current(), buildPrg: () => buildRef.current() }); }, []);
  const buildRef = useRef<() => Promise<AsmBuilt | null>>(() => Promise.resolve(null));
  const thenRef = useRef<{ run: () => Promise<unknown>; build: () => Promise<unknown>; debug: (go: boolean, until?: Addr | AsmGoal | null) => Promise<unknown> }>({ run: () => Promise.resolve(), build: () => Promise.resolve(), debug: () => Promise.resolve() });
  const schedule = (path: string) => {
    clearTimeout(timers.current[path]);
    timers.current[path] = setTimeout(() => void write(path), WRITE_MS);
    setDirty(d => (d.has(path) ? d : new Set([...d, path])));
  };

  /** what the listing says is new, changed or gone: text files read (a file with changes of its own not written yet
   *  keeps them), data files read again, and those gone dropped */
  const takeListing = async (f: AsmFolder) => {
    const now = new Map(f.entries.filter(e => !e.dir).map(e => [e.path, e]));
    const gone = Object.keys(textsRef.current).filter(p => !now.has(p));
    const read: Record<string, string> = {};
    const todo = [...now.values()].filter(e => ASM_TEXT.test(e.path) && e.size <= TEXT_MAX && !timers.current[e.path]
      && (!(e.path in textsRef.current) || Math.abs((disk.current[e.path]?.mtime ?? 0) - e.mtime) > 1));
    await inParallel(todo, 8, async e => {
      try {
        const r = await kr!.assemblerRead({ dir, path: e.path }), text = r.text ?? '';
        const was = disk.current[e.path];
        disk.current[e.path] = { text, mtime: r.mtime };
        if (!was || was.text !== text || !(e.path in textsRef.current)) read[e.path] = text;
      } catch { /* gone again, or not readable: the next listing says */ }
    });
    for (const p of gone) delete disk.current[p];
    // the data the sources load, read again when it changed
    setBins(b => { let n: Record<string, Uint8Array> | null = null; for (const p of Object.keys(b)) if (!now.has(p) || (now.get(p)!.mtime !== binTimes.current[p])) { n ??= { ...b }; delete n[p]; tried.current.delete(p); } return n ?? b; });
    // the tabs of files gone are closed, those renamed follow them
    fixTabs(now);
    if (!Object.keys(read).length && !gone.length) return;
    // a file changed outside the app: the editor takes its text (undo goes back to what it had)
    for (const [p, text] of Object.entries(read)) {
      const m = models.current[p];
      // (a file changed outside: its bookmarks go back to the lines kept, as nothing says where its lines went)
      // (its breakpoints too: on the lines they were on, as far as the new text has them)
      if (m && !m.isDisposed() && m.getValue() !== text) {
        const had = bpList(p);
        applying.current = true; m.pushEditOperations([], [{ range: m.getFullModelRange(), text }], () => null); m.pushStackElement(); applying.current = false; dropBmDecos(p);
        // (its script tables folded, as when it opens)
        foldTables(p, true);
        if (had.length) setBps(p, had.map(b => b.line), undefined, new Map(had.map(b => [b.line, b.info])));
      }
    }
    setTexts(t => { const n = { ...t }; for (const p of gone) delete n[p]; for (const [p, text] of Object.entries(read)) n[p] = text; return n; });
  };
  const relistTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const relist = async () => {
    let f: AsmFolder;
    try { f = withoutProjectFile(await kr!.assemblerList({ dir }), name); } catch { return; }
    onFolder(f);
    await takeListing(f);
  };
  // changes made outside the app (another editor, the build writing out\): the list and the files read again
  useEffect(() => kr?.onFsChanged(e => { if (!inside(dir, e.path)) return; clearTimeout(relistTimer.current); relistTimer.current = setTimeout(() => void relist(), 300); }), [dir]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(relistTimer.current), []);

  /* ---- the main file, the language, the data the sources load, the check ---- */
  // the texts as they stood a moment after the last key: what the check takes
  const [quiet, setQuiet] = useState(texts);
  useEffect(() => { const t = setTimeout(() => setQuiet(texts), 180); return () => clearTimeout(t); }, [texts]);
  const guessed = useMemo(() => mainFile(Object.entries(quiet).map(([path, text]) => ({ path, text }))), [quiet]);
  const chosen = info.main ?? null;
  const main = chosen && paths.has(chosen) ? chosen : guessed;
  const lang: ScriptLang = info.lang;
  const binTimes = useRef<Record<string, number>>({});
  const tried = useRef(new Set<string>());
  const wanted = useMemo(() => dataFiles(Object.entries(quiet).filter(([p]) => ASM_SOURCE.test(p)).map(([path, text]) => ({ path, text })), paths), [quiet, paths]);
  useEffect(() => {
    const need = wanted.filter(p => !bins[p] && !tried.current.has(p));
    if (!need.length) return;
    for (const p of need) tried.current.add(p);
    void Promise.all(need.map(p => kr!.assemblerRead({ dir, path: p, as: 'bytes' }).then(r => [p, r] as const, () => null))).then(rs => {
      setBins(b => { const n = { ...b }; for (const r of rs) if (r?.[1].bytes) { n[r[0]] = r[1].bytes; binTimes.current[r[0]] = entryOf.get(r[0])?.mtime ?? r[1].mtime; } return n; });
    });
  }, [wanted, bins]); // eslint-disable-line react-hooks/exhaustive-deps
  // the blocks marked in the sources (// @block sprite … // @end): the project's views show their bytes as what they are
  const blocks = useMemo(() => asmBlockMarks(Object.entries(quiet).filter(([p]) => ASM_SOURCE.test(p)).map(([path, text]) => ({ path, text }))), [quiet]);
  // the arguments the build gives the assembler: the toolchain's, then the project's (the check takes their defines)
  const own = info.args ?? '', theirs = lang === '64tass' ? toolArgs.tass : toolArgs.kick;
  const args = useMemo(() => [...splitArgs(theirs), ...splitArgs(own)], [theirs, own]);
  // what the sources import from outside the folder (`#import "C:\lib\irq.asm"`, `../lib`, a library folder of the
  // arguments: -libdir, -I), read as the build reads it, by the names the sources give them; read again when the window
  // comes back (they may have been changed in another editor)
  const [imported, setImported] = useState<Record<string, string | Uint8Array>>({});
  const importedRef = useRef(imported); importedRef.current = imported;
  /** the files of the macro library the project's macro file is built from, read as they are on disk (by their paths):
   *  shown read only where a line of the macro file is from, the original and not what Mimir built of it */
  const [libRead, setLibRead] = useState<Record<string, string>>({});
  /** what the editor shows from outside the folder: what the sources import, and those files of the library (which the
   *  check and the build do not read: they read the macro file) */
  const outside = useMemo<Record<string, string | Uint8Array>>(() => (Object.keys(libRead).length ? { ...libRead, ...imported } : imported), [libRead, imported]);
  const outsideRef = useRef(outside); outsideRef.current = outside;
  /** a line of the macro file → the line of the library's file it is from (`to`), and back (`back`); null: none */
  const libLines = useRef<{ to: (path: string, line: number) => { file: string; line: number } | null; back: (path: string, line: number) => { file: string; line: number } | null }>({ to: () => null, back: () => null });
  /** the names asked for already (found or not), and where each was found */
  const askedOut = useRef(new Set<string>()), foundOut = useRef<Record<string, string>>({});
  const libdirs = useMemo(() => asmArgLibdirs(lang, args), [lang, args]);
  // (in a cartridge other sources have the same addresses: their names are of no place in this one)
  const cartNamed = info.cart ? quiet[info.cart.file] : undefined, others = useMemo(() => (cartNamed ? cartNamesIn(cartNamed) : undefined), [cartNamed]);
  const check = useMemo<AsmCheck | null>(() => {
    if (!loaded || !main || !(main in quiet)) return null;
    try { return checkAsm({ ...quiet, ...bins, ...imported }, main, lang, { args, others }); } catch { return null; }
  }, [quiet, bins, imported, main, lang, loaded, args, others]);
  // the script blocks of the sources (spec 10.7, asm-script-blocks.ts): the blocks that call a script and hold the
  // tables it gave, the scripts they can call (the project's JavaScript and Python scripts, then the library's of
  // other names), and how each block stands (not run, as its script and inputs make it, stale, changed by hand, broken)
  const libScripts = useScripts(s => s.library);
  const blockScripts = useMemo<BlockScriptChoice[]>(() => {
    const mine = scripts.filter(s => s.code === 'js' || s.code === 'py').map(s => ({ name: s.name, source: s.source, code: s.code, from: 'project' as const }));
    const has = new Set(mine.map(s => s.name));
    return [...mine, ...libScripts.filter(l => (l.code === 'js' || l.code === 'py') && !has.has(l.name)).map(l => ({ name: l.name, source: l.source, code: l.code, from: 'library' as const }))];
  }, [scripts, libScripts]);
  const findScript = (name: string): BlockScriptChoice | null => blockScripts.find(s => s.name === name) ?? null;
  const scriptBlocks = useMemo(() => asmScriptBlocks(Object.entries(quiet).filter(([p]) => ASM_SOURCE.test(p)).map(([path, text]) => ({ path, text }))), [quiet]);
  const blockStates = useMemo(() => {
    if (!scriptBlocks.blocks.length) return [];
    const files = Object.entries(quiet).filter(([p]) => ASM_SOURCE.test(p)).map(([path, text]) => ({ path, text }));
    try { return scriptBlockStates(blockWorld(check, files, lang), scriptBlocks.blocks, n => blockScripts.find(s => s.name === n) ?? null); } catch { return []; }
  }, [scriptBlocks, check, blockScripts, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  // (the rows of Scripts in the code at the list's foot: every block, as it stands when that can be told)
  const scriptRows = useMemo<ScriptBlockStatus[]>(() => scriptBlocks.blocks.map(b => blockStates.find(x => x.block === b)
    ?? { block: b, state: 'unknown', msg: 'how it stands cannot be told yet', script: blockScripts.find(s => s.name === b.script) ?? null }), [scriptBlocks, blockStates, blockScripts]);
  // the likely mistakes (spec 10.7, asm-lint.ts): of the last check that assembled, in the project's own sources
  const lintLast = useRef<AsmLint[] | null>(null), romParts = useCart(s => s.rom);
  const lint = useMemo(() => {
    if (!check?.ok) return lintLast.current;
    const files = Object.entries(quiet).filter(([p, t]) => ASM_SOURCE.test(p) && typeof t === 'string').map(([path, text]) => ({ path, text: text as string }));
    // (in a cartridge the program is in ROM, and the sources beside it are: what they write to themselves is lost)
    const at = info.cart ? cartOfProgram(info.cart) : null, s = info.cart ? cartStems(info.cart) : null;
    try {
      const own = asmLint(check, files, lang, { rom: !!at?.rom, ...(s ? { stems: [...s.placements, ...s.resources] } : {}) });
      return (lintLast.current = info.cart ? [...own, ...romParts.flatMap(c => asmLint(c, files, lang, { rom: true, only: ['rom-write'] }))] : own);
    } catch { return lintLast.current; }
  }, [check, info.cart, romParts]); // eslint-disable-line react-hooks/exhaustive-deps
  // the program's use of the zero page (spec 10.7, asm-zp.ts): the last check that assembled; the bytes free for it to
  // the editor, which suggests them where a name is given an address
  const zpLast = useRef<ZpMap | null>(null);
  const zpMap = useMemo(() => (check?.ok ? (zpLast.current = asmZeroPage(check)) : zpLast.current), [check]);
  // (the SIDs the program's music is for besides the C64's own: the whole C64's, and VICE's as Run starts it)
  const musicSids = useMemo(() => (check?.ok ? programSids(check.asm) : []), [check]);
  useEffect(() => { void import('../monaco/providers').then(({ asmContext }) => { asmContext.zpFree = zpMap?.free ?? []; }); }, [zpMap]);
  // what comes next at the caret is suggested or not (Settings → General)
  const suggestNext = useUi(s => s.asmSuggest);
  useEffect(() => { void import('../monaco/providers').then(({ asmContext }) => { asmContext.suggestNext = suggestNext; }); }, [suggestNext]);
  // format assist (spec 10.7, asm-format.ts): on or off (the toolbar's Format button, Settings → Format assist), and
  // the rules a source's lines are laid out by
  const formatAssist = useUi(s => s.formatAssist), formatRules = useUi(s => s.asmFormat);
  const fmt = useRef({ on: formatAssist, rules: formatRules, lang });
  fmt.current = { on: formatAssist, rules: formatRules, lang };
  // its scope trace (monaco/scope-trace.ts): on or off, and what it asks where a jump goes that the text does not say:
  // the last program that assembled, with the texts it was made of
  const scopeTrace = useUi(s => s.scopeTrace), traceAsk = useRef<{ on: boolean; c: AsmCheck | null; texts: Record<string, string> }>({ on: scopeTrace, c: null, texts: {} });
  traceAsk.current = { on: scopeTrace, ...(check?.ok ? { c: check, texts: quiet } : { c: traceAsk.current.c, texts: traceAsk.current.texts }) };
  /** a text the last check read, in lines (the one asked for last kept) */
  const traceLines = useRef<{ text: string; lines: string[] }>({ text: '', lines: [''] });
  const linesOf = (text: string) => { if (traceLines.current.text !== text) traceLines.current = { text, lines: text.split(/\r\n|\r|\n/) }; return traceLines.current.lines; };
  const traces = useRef<{ main?: ScopeTrace; side?: ScopeTrace }>({}), assists = useRef<{ main?: FormatAssist; side?: FormatAssist }>({});
  useEffect(() => { traces.current.main?.refresh(); traces.current.side?.refresh(); }, [scopeTrace, check, lang]);
  // the tests of routines in the sources' comments (spec 10.7, asm-tests.ts): run in Mimir's 6510 a moment after each
  // check that assembles; while it does not, the last ones stand (stale)
  const [tests, setTests] = useState<AsmTestsView | null>(null);
  useEffect(() => {
    if (!check) return;
    if (!check.ok) { setTests(t => (t && !t.stale ? { ...t, stale: true } : t)); return; }
    const c = check, files = Object.entries(quiet).filter(([p, t]) => ASM_SOURCE.test(p) && typeof t === 'string').map(([path, text]) => ({ path, text: text as string }));
    const h = setTimeout(() => {
      try { setTests({ results: runAsmTests(c, files, lang, limit => asmMachine(c, lang, undefined, limit)), stale: false }); } catch { /* the tests' own problems are in their results */ }
    }, 80);
    return () => clearTimeout(h);
  }, [check]); // eslint-disable-line react-hooks/exhaustive-deps
  const readOutside = (names: string[]) => {
    if (!kr || !names.length) return;
    for (const k of names) askedOut.current.add(k);
    void Promise.all(names.map(k => kr!.assemblerReadOutside({ dir, path: k, libdirs }).then(r => [k, r] as const, () => null))).then(rs => {
      const got: Record<string, string | Uint8Array> = {};
      for (const r of rs) { const d = r?.[1]; if (!r || !d?.found) continue; foundOut.current[r[0]] = d.found; const v = d.text ?? d.bytes; if (v != null) got[r[0]] = v; }
      if (Object.keys(got).length) setImported(o => {
        // (only what changed: the same texts take no new check)
        const n = { ...o }; let changed = false;
        for (const [k, v] of Object.entries(got)) if (typeof v === 'string' ? n[k] !== v : !(n[k] instanceof Uint8Array && n[k].length === v.length && n[k].every((b, i) => b === v[i]))) { n[k] = v; changed = true; }
        return changed ? n : o;
      });
    });
  };
  useEffect(() => {
    // (another library folder: what was not found is looked for again; before the check's files are asked for, below)
    askedOut.current = new Set(Object.keys(imported));
  }, [libdirs.join('\n')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { readOutside((check?.missing ?? []).filter(k => !askedOut.current.has(k) && !paths.has(k))); }, [check]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const again = () => { askedOut.current = new Set(); readOutside([...new Set([...Object.keys(imported), ...(check?.missing ?? []).filter(k => !paths.has(k))])]); };
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  });
  // the instructions each line assembled to, for the hover on an instruction (its opcode, mode and cycles, spec 7.2): the
  // last check that assembled; a line that writes no instruction gives its first byte (a `.byte` of an undocumented one)
  useEffect(() => {
    if (!check || !check.files.length) return;
    const spans = asmLineSpans(check), { mem, ops, lines } = check.asm;
    const opsAt = (file: string, line: number) => {
      const s = spans.get(file)?.get(line), f = check.files.indexOf(file) + 1;
      if (!s || !f) return [];
      const out: { op: number; cycles: ReturnType<typeof instructionCycles> }[] = [];
      for (let a = s.start; a < s.end; a++) if (ops[a] && check.fileOf[a] === f && lines[a] === line) out.push({ op: mem[a], cycles: instructionCycles(mem, a) });
      return out.length ? out : [{ op: mem[s.start], cycles: instructionCycles(mem, s.start) }];
    };
    void import('../monaco/providers').then(({ asmContext }) => { asmContext.opsAt = opsAt; });
  }, [check]);
  useEffect(() => () => { void import('../monaco/providers').then(({ asmContext }) => { asmContext.opsAt = () => []; }); }, []);
  // the names the editor suggests and the hover says: the program's labels and constants, and Kick Assembler's .vars
  // of the top level with the value each has as the assembly ends (the last check that had any). A .var is said with
  // the line that declares it, as the sources have it now (the assembler keeps no line of a .var)
  // (a cartridge's too: also those that its file has not, for nobody uses them yet)
  const cartWords = useCart(s => s.names);
  useEffect(() => {
    const own = asmDebugNames(check);
    if (!check || !own.size) return;
    const kinds = new Map<string, string>(), all = cartWords.size ? new Map([...[...cartWords].map(([n, x]) => [n, x.value] as const), ...own]) : own;
    for (const [n, v] of check.names) {
      const l = v >= 0 && v < 0x10000 && check.asm.written[v] ? asmLineAt(check, v) : null;
      kinds.set(n, l ? `a label · ${l.file} line ${l.line}` : 'a constant');
    }
    if (check.vars?.size) {
      const at = new Map<string, string>();
      for (const f of check.files) {
        const m = models.current[f], t = m && !m.isDisposed() ? m.getValue() : textsRef.current[f];
        if (t == null || !/\.var\b/.test(t)) continue;
        for (const n of asmNames(t, lang)) if (n.def && n.how === 'value' && check.vars.has(n.name) && !at.has(n.name)) at.set(n.name, `${f} line ${n.line}`);
      }
      for (const n of check.vars.keys()) kinds.set(n, `a .var${at.has(n) ? ` · ${at.get(n)}` : ''}`);
    }
    for (const [n, x] of cartWords) kinds.set(n, x.text);
    void import('../monaco/providers').then(({ asmContext }) => { asmContext.names = all; asmContext.kinds = kinds; asmContext.notify = msg => toast(msg, 'warn'); });
  }, [check, cartWords]); // eslint-disable-line react-hooks/exhaustive-deps
  // the program the sources make, to the project's views (Graphics, Memory, the inspector, the Explorer): the last check
  // that assembled, a moment after it (the analysis of it runs in its worker), and only when it is another program
  const sent = useRef<{ key: string; prog: AsmProgram } | null>(null);
  // (the check as it is now, for what is decided by the sources as they are: App's Debug from a library snapshot)
  const checkRef = useRef(check);
  checkRef.current = check;
  useEffect(() => { useAsmLink.getState().set({ checkNow: () => (checkRef.current?.ok ? checkRef.current : null) }); return () => useAsmLink.getState().set({ checkNow: () => null }); }, []);
  useEffect(() => {
    const link = useAsmLink.getState();
    link.set({ assembles: !!check?.ok });
    if (!check?.ok || !main) return;
    const t = setTimeout(() => {
      const prog = asmProgram(check, main, blocks.marks), f = prog.files[0];
      const key = `${f ? `${f.load}:${f.bytes.join(',')}` : ''}|${JSON.stringify(prog.overrides)}|${JSON.stringify(prog.labels)}|${prog.entryPoint}`;
      if (sent.current?.key === key) { useAsmLink.getState().set({ check }); return; }
      sent.current = { key, prog };
      useAsmLink.getState().set({ program: prog, check });
    }, 350);
    return () => clearTimeout(t);
  }, [check, main, blocks]);

  /* ---- the editor ---- */
  const host = useRef<HTMLDivElement>(null);
  const editRow = useRef<HTMLDivElement>(null);
  const monacoRef = useRef<MonacoNs | null>(null);
  const ed = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const models = useRef<Record<string, Monaco.editor.ITextModel>>({});
  const views = useRef<Record<string, Monaco.editor.ICodeEditorViewState | null>>({});
  const [state, setState] = useState<'loading' | 'ready' | 'fallback'>('loading');
  // the editor follows the light/dark switch, as the Scripts tab's and the source's do
  const theme = useUi(s => s.theme);
  useEffect(() => {
    const monaco = monacoRef.current;
    if (state === 'ready' && monaco) void import('../monaco/theme').then(({ applyMonacoTheme }) => applyMonacoTheme(monaco, theme !== 'light'));
  }, [theme, state]);
  const applying = useRef(false);
  /** the byte count beside a selection: the check it counts by (the debugged one while debugging), and what places it
   *  in each editor (once it is made) */
  const selCheck = useRef<AsmCheck | null>(null);
  const placeCounts = useRef<{ main: () => void; side: () => void }>({ main: () => { }, side: () => { } });
  /** a line to show once its file is in the editor */
  /** (`soft`: the debugger's line, scrolled to only when it is out of view, the focus left where it is) */
  const reveal = useRef<{ path: string; line: number; col?: number; soft?: boolean } | null>(null);
  /** what the editor's keys and the gutter do (the editor is made once; these change every render) */
  const keys = useRef({ ultimate: () => { }, blockRun: () => { }, blockEdit: () => { }, debugger: () => { }, block: () => { }, comment: () => { }, run: () => { }, build: () => { }, step: () => { }, over: () => { }, out: () => { }, back: () => { }, backOver: () => { }, backOut: () => { }, runBack: () => { }, snap: () => { }, lastSnap: () => { }, cont: () => { }, driveStep: () => { }, toggleBp: (_p: string, _line: number) => { }, write: () => { }, open: (_p: string, _o?: OpenAt) => { }, tab: (_step: number) => { }, closeTab: () => { },
    bookmark: () => { }, bmJump: (_dir: 1 | -1) => { }, bmClick: (_p: string, _line: number) => { }, bmSync: () => { }, bmFlush: () => { }, bpSync: () => { }, bpFlush: () => { }, codeLib: (_kind: CodeLibKind) => { }, libTable: () => { },
    split: () => { }, side: (_p: string, _o?: OpenAt) => { } });

  /* ---- the split: a second editor beside the first (or under it), on the same file or another, to write in two places
     at once. The files' models are the two editors' own: what is typed in one is in the other at once (its undo too),
     and the problems, the breakpoints and the bookmarks are on the lines in both ---- */
  const split = ui.splits[dir] ?? null;
  const splitRef = useRef(split); splitRef.current = split;
  const setSplit = (sp: AsmSplit | null) => useAssembler.getState().setSplit(dir, sp);
  const host2 = useRef<HTMLDivElement>(null);
  const panes = useRef<HTMLDivElement>(null);
  const ed2 = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const views2 = useRef<Record<string, Monaco.editor.ICodeEditorViewState | null>>({});
  const reveal2 = useRef<{ path: string; line?: number; col?: number; soft?: boolean; focus?: boolean } | null>(null);
  /* ---- the script tables folded (spec 10.7, Tabellerna hopfällda, lib/asmfold.ts): when Mimir writes a block, when a
     file is first shown in an editor, and when its text comes anew from outside the editor ---- */
  /** per editor and file, the tables written while the editor showed another file (its place in the file kept): folded
   *  when it shows the file again */
  const foldWait = useRef<Record<'main' | 'side', Map<string, TablePick>>>({ main: new Map(), side: new Map() });
  /** an editor's script tables folded (not those of colours, when they are pictures) */
  const foldIn = (e: Monaco.editor.ICodeEditor, pick?: TablePick) => foldScriptTables(e, pick, useUi.getState().gfxPictures);
  /** a file's script tables folded: now in the editors that show it, the next time in one that keeps its place in it */
  const foldTables = (p: string, pick: TablePick) => {
    const m = models.current[p];
    if (!m || (pick !== true && !pick.size)) return;
    for (const [w, e, kept] of [['main', ed.current, views.current], ['side', ed2.current, views2.current]] as const) {
      if (e && e.getModel() === m) { void foldIn(e, pick); continue; }
      // (an editor that has not shown the file yet folds all of its tables when it does)
      if (!kept[p]) continue;
      const was = foldWait.current[w].get(p);
      foldWait.current[w].set(p, pick === true || was === true ? true : new Set([...(was ?? []), ...pick]));
    }
  };
  /** a file just put in an editor: all of its tables folded when the editor has no place kept in it, else those
   *  written while it showed another file */
  const foldOnShow = (e: Monaco.editor.ICodeEditor, w: 'main' | 'side', p: string, fresh: boolean) => {
    const wait = foldWait.current[w].get(p);
    foldWait.current[w].delete(p);
    if (fresh) void foldIn(e); else if (wait) void foldIn(e, wait);
  };
  /** the split's editors made (each a new one when the split opens: what is drawn in it is drawn again) */
  const [ed2Gen, setEd2Gen] = useState(0);
  /** the editor typed in last (the split's or the first): its keys, its menu, Insert block and the libraries act there,
   *  and a line asked for in the file the split shows goes there */
  const pane = useRef<'main' | 'side'>('main');
  const [paneOn, setPaneOn] = useState<'main' | 'side'>('main');
  const toPane = (w: 'main' | 'side') => { pane.current = w; setPaneOn(w); };
  /** the editor acted in and its file: the split's when it was used last, else the first (and the file it shows) */
  const act = (): { e: Monaco.editor.IStandaloneCodeEditor | null; path: string | null; side: boolean } => {
    const e2 = ed2.current, m2 = e2?.getModel();
    if (pane.current === 'side' && e2 && m2) return { e: e2, path: pathOfUri(m2.uri), side: true };
    return { e: ed.current, path: shownRef.current, side: false };
  };
  /** the file the split shows, when it is one the editor opens (a text of the folder, a source read from outside it) */
  const side = split && state !== 'fallback' && (split.path in texts || typeof outside[split.path] === 'string') ? split.path : null;

  /** a source's model in `editor` that format assist lays out (a file of the folder, not one read from outside it) */
  const formatTarget = (editor: Monaco.editor.IStandaloneCodeEditor | null) => {
    const model = editor?.getModel(), p = model ? pathOfUri(model.uri) : null;
    return editor && model && p && model.uri.scheme === 'asm' && ASM_SOURCE.test(p) ? { editor, model, path: p, rules: { ...fmt.current.rules, tabSize: model.getOptions().tabSize } } : null;
  };
  /** The lines selected, or with none the whole file, laid out by the rules (the Format button's menu, Shift+Alt+F,
   *  the editor's menu, the palette): whether format assist is on or not. */
  const formatNow = (ed0: Monaco.editor.IStandaloneCodeEditor | null) => {
    const t = formatTarget(ed0), monaco = monacoRef.current;
    if (!ed0 || !monaco) return;
    if (!t) { toast(ed0.getModel()?.uri.scheme === 'asmx' ? 'A file from outside the project is read only: it is not laid out here' : 'Only a source (.asm) is laid out by the rules', 'warn'); return; }
    if (ed0.getOption(monaco.editor.EditorOption.readOnly)) { toast('The code cannot be changed while it is debugged: stop the Debug first', 'warn'); return; }
    const r = formatLinesNow(monaco, ed0, t.rules, fmt.current.lang);
    if (!r) return;
    const what = r.whole ? baseName(t.path) : r.to > r.from ? `Lines ${r.from}–${r.to}` : `Line ${r.from}`;
    if (!r.changed) { toast(`${what} ${r.whole || r.to === r.from ? 'is' : 'are'} laid out by the rules already`, 'info'); return; }
    toast(`${what}: ${plural(r.changed, 'line')} laid out by the rules (Ctrl+Z takes it back)`, 'ok');
  };
  /** format assist's side of an editor (monaco/format-assist.ts): on or off, and the rules a source is laid out by */
  const fmtActs = useRef({ now: formatNow, target: formatTarget });
  fmtActs.current = { now: formatNow, target: formatTarget };

  /** what both editors have: the keys, the menu's items, the gutter's clicks, the lines chosen (which Cycles counts and
   *  the bookmarks take) and the byte count beside them; returns what places that count */
  const setUpEditor = (monaco: MonacoNs, editor: Monaco.editor.IStandaloneCodeEditor, which: 'main' | 'side') => {
    // Ctrl+Enter runs (debugging: goes on), Ctrl+Shift+B builds, Ctrl+S writes now; F8 steps (and starts debugging),
    // F6 steps over a JSR or a loop's branch, Shift+F6 out of a routine (Monaco's key commands are the window's, the last
    // editor's run: each acts in the editor used last)
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => { act().e?.trigger('run', 'hideSuggestWidget', null); if (dbgRef.current) keys.current.cont(); else keys.current.run(); });
    editor.addCommand(monaco.KeyCode.F5, () => keys.current.run());
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.F5, () => keys.current.debugger());
    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.F5, () => keys.current.ultimate());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyB, () => keys.current.build());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => keys.current.write());
    editor.addCommand(monaco.KeyCode.F8, () => keys.current.step());
    editor.addCommand(monaco.KeyCode.F6, () => keys.current.over());
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.F6, () => keys.current.out());
    // (the steps back in the whole C64, the same keys with Alt: Back, Back over, Back out and Run back; spec 10.7,
    // Framåt och bakåt)
    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.F8, () => keys.current.back());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | monaco.KeyCode.F8, () => keys.current.driveStep());
    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.F6, () => keys.current.backOver());
    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyMod.Shift | monaco.KeyCode.F6, () => keys.current.backOut());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | monaco.KeyCode.Enter, () => { if (dbgRef.current) keys.current.runBack(); });
    // the tabs: Ctrl+Tab and Ctrl+PageDown the next, with Shift and Ctrl+PageUp the one before, Ctrl+F4 closes it (in
    // the split: the next open file in it, Ctrl+F4 closes the split)
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Tab, () => keys.current.tab(1));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Tab, () => keys.current.tab(-1));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.PageDown, () => keys.current.tab(1));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.PageUp, () => keys.current.tab(-1));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.F4, () => keys.current.closeTab());
    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.F2, () => keys.current.bmJump(1));
    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyMod.Shift | monaco.KeyCode.F2, () => keys.current.bmJump(-1));
    // Ctrl+\ (Ctrl+§ on a Swedish keyboard) splits the editor or closes the split
    editor.onKeyDown(ev => { if (isSplitKey(ev.browserEvent)) { ev.preventDefault(); ev.stopPropagation(); toPane(which); keys.current.split(); } });
    // the lines chosen in the editor used last (Cycles counts them; the caret's line and the lines selected: the
    // bookmark editor can take them)
    const tellSel = () => {
      const m = editor.getModel(), p = m ? pathOfUri(m.uri) : null, s = editor.getSelection();
      if (!s) return;
      const sel = p ? { file: p, from: s.startLineNumber, to: s.endColumn === 1 && s.endLineNumber > s.startLineNumber ? s.endLineNumber - 1 : s.endLineNumber } : null;
      setSelLines(sel);
      // (and the lines the Inspector's Type gives a type here: a mark's, the lines selected, the data at the caret)
      const text = p && m && ASM_SOURCE.test(p) ? m.getValue() : null;
      const blockTarget = p && text != null ? asmTypeTarget(text, p, s.positionLineNumber, sel && sel.to > sel.from ? { from: sel.from, to: sel.to } : null, asmBlockMarks([{ path: p, text }]).marks) : null;
      useAsmLink.getState().set({ caret: p ? { file: p, line: s.positionLineNumber } : null, selection: sel, blockTarget });
    };
    editor.onDidChangeCursorSelection(() => { if (pane.current === which) tellSel(); });
    // (and as a file is shown, before the caret moves: the status bar says the file and line, spec 10.7 Statusraden)
    editor.onDidChangeModel(() => { if (pane.current === which) tellSel(); });
    if (pane.current === which) tellSel();
    editor.onDidFocusEditorText(() => { if (pane.current !== which) { toPane(which); tellSel(); } });
    // how many bytes the lines selected write, in the right margin beside them, as in the re-assembler's source tab
    // (lib/selcount.ts): at the first line selected, kept in view while part of the selection is (by the check: a
    // macro's call has the bytes the macro writes)
    const countNode = document.createElement('div');
    countNode.className = 'sel-count mon-sel-count'; countNode.dataset.testid = which === 'main' ? 'asm-sel-count' : 'asm-sel-count-split'; countNode.style.display = 'none';
    editor.addOverlayWidget({ getId: () => 'mimir.sel-count', getDomNode: () => countNode, getPosition: () => null });
    let counted: { c: AsmCheck; p: string; m: Map<number, number> } | null = null;
    const placeCount = () => {
      const m = editor.getModel(), p = m ? pathOfUri(m.uri) : null, sels = editor.getSelections(), ck = selCheck.current;
      let bytes: Map<number, number> | null = null;
      if (p && ck) {
        bytes = counted && counted.c === ck && counted.p === p ? counted.m : asmLineBytes(ck, p);
        counted = { c: ck, p, m: bytes };
      }
      const c = bytes?.size && sels ? linesSelCount(n => bytes!.get(n) ?? 0, sels) : null;
      const li = editor.getLayoutInfo(), st = editor.getScrollTop(), lh = editor.getOption(monaco.editor.EditorOption.lineHeight);
      const y0 = c ? editor.getTopForLineNumber(c.first) - st : 0, y1 = c ? editor.getTopForLineNumber(c.last) + lh - st : 0;
      if (!c || y1 <= 0 || y0 >= li.height) { countNode.style.display = 'none'; return; }
      countNode.textContent = selCountText(c.bytes);
      countNode.style.display = '';
      countNode.style.top = `${Math.min(Math.max(y0 + 1, 4), y1 - lh + 1)}px`;
      countNode.style.right = `${li.width - li.contentLeft - li.contentWidth + 12}px`;
    };
    editor.onDidChangeCursorSelection(placeCount);
    editor.onDidScrollChange(placeCount);
    editor.onDidLayoutChange(placeCount);
    editor.onDidChangeModel(placeCount);
    // the editor's menu (each item acts in this editor): a block of sprites, a charset, a bitmap, music … put in where
    // the caret is
    const here = (f: () => void) => () => { toPane(which); f(); };
    editor.addAction({ id: 'mimir.insertBlock', label: 'Insert block…', contextMenuGroupId: '1_modification', contextMenuOrder: 0, run: here(() => keys.current.block()) });
    // (a comment block above the caret's line: Insert block at the kind Comment)
    editor.addAction({ id: 'mimir.insertComment', label: 'Insert comment block…', contextMenuGroupId: '1_modification', contextMenuOrder: 0.05, run: here(() => keys.current.comment()) });
    // (the script block the caret is in: run again, or its dialog; the lens over its first line does the same)
    editor.addAction({ id: 'mimir.scriptBlockRun', label: 'Script block: run again', run: here(() => keys.current.blockRun()) });
    editor.addAction({ id: 'mimir.scriptBlockEdit', label: 'Script block: edit…', run: here(() => keys.current.blockEdit()) });
    // format assist (spec 10.7): while it is on a line typed in is laid out by the rules as the caret leaves it (Return,
    // the arrow keys, a click …) and lines pasted in as they come; Shift+Alt+F the lines selected or the whole file, on
    // or off
    assists.current[which] = attachFormatAssist(monaco, editor, { on: () => fmt.current.on, target: e => { const t = fmtActs.current.target(e); return t ? { rules: t.rules, lang: fmt.current.lang } : null; } });
    editor.addAction({ id: 'mimir.format', label: 'Format by the rules', keybindings: [monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF], contextMenuGroupId: '1_modification', contextMenuOrder: 0.4, run: here(() => fmtActs.current.now(editor)) });
    // its scope trace: a line from each branch and JMP to its label, in every source (one from outside the folder too)
    traces.current[which] = attachScopeTrace(monaco, editor, {
      on: () => traceAsk.current.on,
      lang: e => { const m = e.getModel(), p = m ? pathOfUri(m.uri) : null; return p && ASM_SOURCE.test(p) ? fmt.current.lang : null; },
      program: (e, now) => {
        const m = e.getModel(), p = m ? pathOfUri(m.uri) : null, { c, texts: read } = traceAsk.current;
        return c && p && c.files.includes(p) ? { file: p, program: asmFlowProgram(c, p, p in read ? { was: linesOf(read[p]), now } : undefined) } : null;
      },
      open: (_e, file, line) => { if (which === 'side') keys.current.side(file, { line }); else keys.current.open(file, { line }); },
    });
    // bookmarks, as the re-assembler's on its lines: Ctrl+F2 adds or edits the one on the caret's line (a selection: an
    // area), Alt+F2 / Alt+Shift+F2 go to the next / previous one (F2 renames here)
    editor.addAction({ id: 'mimir.bookmark', label: 'Bookmark this line…', keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.F2], contextMenuGroupId: '1_modification', contextMenuOrder: 0.5, run: here(() => keys.current.bookmark()) });
    // the macro and code libraries (10.8): the lines selected (none: the macro the caret is in) made an item of one
    editor.addAction({ id: 'mimir.codeLibMacro', label: 'Add to the macro library…', contextMenuGroupId: '1_modification', contextMenuOrder: 0.6, run: here(() => keys.current.codeLib('macro')) });
    editor.addAction({ id: 'mimir.codeLibCode', label: 'Add to the code library…', contextMenuGroupId: '1_modification', contextMenuOrder: 0.7, run: here(() => keys.current.codeLib('code')) });
    // the library (10.6): the bytes the lines selected write (none: the block's or the data's around the caret) as a table
    editor.addAction({ id: 'mimir.libTable', label: 'Add table to the library…', contextMenuGroupId: '1_modification', contextMenuOrder: 0.8, run: here(() => keys.current.libTable()) });
    // the split: this file in it (beside the first editor), or the split closed
    editor.addAction(which === 'main'
      ? { id: 'mimir.split', label: 'Open in the split', contextMenuGroupId: 'navigation', contextMenuOrder: 100, run: () => { const m = editor.getModel(), p = m ? pathOfUri(m.uri) : null; if (p) keys.current.side(p); } }
      : { id: 'mimir.split', label: 'Close the split', contextMenuGroupId: 'navigation', contextMenuOrder: 100, run: () => { if (splitRef.current) keys.current.split(); } });
    // a click in the gutter left of the line numbers sets or clears a breakpoint
    editor.onMouseDown(ev => {
      const m = editor.getModel(), p = m ? pathOfUri(m.uri) : null;
      if (!p || !ev.target.position) return;
      if (ev.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) keys.current.toggleBp(p, ev.target.position.lineNumber);
      // (a bookmark's mark, right of the line numbers: its note in the list)
      else if (ev.target.type === monaco.editor.MouseTargetType.GUTTER_LINE_DECORATIONS) keys.current.bmClick(p, ev.target.position.lineNumber);
    });
    return placeCount;
  };

  useEffect(() => {
    if (!loaded) return;
    let alive = true, opener: Monaco.IDisposable | null = null;
    import('../monaco/setup').then(async ({ monaco }) => {
      if (!alive || !host.current) return;
      const { applyMonacoTheme } = await import('../monaco/theme');
      monacoRef.current = monaco;
      applyMonacoTheme(monaco, document.documentElement.dataset.theme !== 'light');
      const editor = monaco.editor.create(host.current, editorOptions());
      ed.current = editor;
      placeCounts.current.main = setUpEditor(monaco, editor, 'main');
      // a definition in another of the folder's files (F12, Ctrl+click): that file in the editor asked from, at it
      opener = monaco.editor.registerEditorOpener({
        openCodeEditor(from, resource, at) {
          const p = pathOfUri(resource); if (!p) return false;
          const pos = at && 'startLineNumber' in at ? { line: at.startLineNumber, col: at.startColumn } : at ? { line: at.lineNumber, col: at.column } : { line: 1, col: 1 };
          if (ed2.current && from === ed2.current) keys.current.side(p, { line: pos.line, col: pos.col });
          else keys.current.open(p, { line: pos.line, col: pos.col });
          return true;
        },
      });
      if (document.fonts?.ready) void document.fonts.ready.then(() => monaco.editor.remeasureFonts());
      setState('ready');
    }).catch(() => { if (alive) setState('fallback'); });
    return () => {
      alive = false; opener?.dispose();
      void writeAll();
      keys.current.bmFlush();
      keys.current.bpFlush();
      for (const [p, m] of Object.entries(models.current)) if (!m.isDisposed()) { const l = bpList(p); useAssembler.getState().setBps(dir, p, l.map(b => b.line), Object.fromEntries(l.filter(b => b.info).map(b => [b.line, b.info!]))); }
      placeCounts.current.main = () => { };
      ed.current?.dispose(); ed.current = null; pcDeco.current = null;
      Object.values(models.current).forEach(m => m.dispose()); models.current = {};
    };
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // a model for each text file (the definitions are looked for in all of them), in its language
  useEffect(() => {
    const monaco = monacoRef.current;
    if (state !== 'ready' || !monaco) return;
    for (const [p, text] of Object.entries(texts)) if (!models.current[p]) {
      const m = models.current[p] = monaco.editor.createModel(text, editorLang(p, lang), uriOf(monaco, p));
      if (asmFileKind(p) === 'make') setIndent(m, p);
      // what is typed in either editor, and a change in a file neither shows (a rename, F2, in all the files): written
      // a moment after the last key
      m.onDidChangeContent(() => {
        if (applying.current || m.isDisposed()) return;
        // (the code is no longer what the last run's profile counted: its heat goes)
        setHeatHidden(true);
        setTexts(t => ({ ...t, [p]: m.getValue() }));
        schedule(p);
        keys.current.bmSync();
        if ((bpIds.current[p] ?? []).length) keys.current.bpSync();
        // a preview typed in is kept open
        const t = tabsNow();
        if (t.preview === p && (ed.current?.getModel() === m || ed2.current?.getModel() === m)) setTabs({ ...t, preview: null });
      });
      bpIds.current[p] = []; setBps(p, useAssembler.getState().bps[`${dir}|${p}`] ?? [], m);
    }
    // the sources imported from outside the folder: read only (`asmx:`), their texts as read again
    for (const [p, text] of Object.entries(outside)) {
      if (typeof text !== 'string') continue;
      const m = models.current[p];
      if (!m) { models.current[p] = monaco.editor.createModel(text, editorLang(p, lang), outsideUriOf(monaco, p)); bpIds.current[p] = []; setBps(p, useAssembler.getState().bps[`${dir}|${p}`] ?? [], models.current[p]); }
      else if (m.getValue() !== text) { applying.current = true; m.setValue(text); applying.current = false; }
    }
    for (const p of Object.keys(models.current)) if (!(p in texts) && typeof outside[p] !== 'string') { models.current[p].dispose(); delete models.current[p]; delete views.current[p]; }
    // (a file renamed to another kind: its language, and a makefile's tabs, or no longer)
    for (const [p, m] of Object.entries(models.current)) { const l = editorLang(p, lang); if (m.getLanguageId() !== l) { const was = m.getLanguageId(); monaco.editor.setModelLanguage(m, l); if (was === 'makefile' || l === 'makefile') setIndent(m, p); } }
  }, [state, texts, lang, outside]); // eslint-disable-line react-hooks/exhaustive-deps

  // the files open when the folder opens: the tabs it had (those still there) and the file shown last, else the main
  // file (or the first source)
  useEffect(() => {
    if (!loaded || opened.current) return;
    opened.current = true;
    // (a file from outside the folder keeps its tab: it is read once the check asks for it)
    const t = tabsNow(), open = t.open.filter(p => paths.has(p) || isOutsidePath(p));
    // (the main file found from the texts as they are: the check's lag a moment behind)
    const first = () => (chosen && paths.has(chosen) ? chosen : mainFile(Object.entries(texts).map(([path, text]) => ({ path, text })))) ?? Object.keys(texts)[0] ?? null;
    const p = shown && paths.has(shown) ? shown : open[0] ?? first();
    setTabs({ open: p && !open.includes(p) ? [...open, p] : open, preview: t.preview && open.includes(t.preview) ? t.preview : null });
    if (p) openFile(p, { keep: true }); else setShown(null);
    // (the split kept for the folder, while its file is there)
    const sp = splitRef.current;
    if (sp && !paths.has(sp.path) && !isOutsidePath(sp.path)) setSplit(null);
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const opened = useRef(false);
  // the shown file's model in the editor (where it was in it kept for each file), and a line asked for shown
  useEffect(() => {
    const e = ed.current;
    if (state !== 'ready' || !e) return;
    const m = shown ? models.current[shown] ?? null : null, cur = e.getModel();
    if (cur !== m) {
      const was = cur ? pathOfUri(cur.uri) : null;
      if (was && cur && !cur.isDisposed()) views.current[was] = e.saveViewState();
      e.setModel(m);
      const kept = m && shown ? views.current[shown] : null;
      if (kept) e.restoreViewState(kept);
      if (m && shown) foldOnShow(e, 'main', shown, !kept);
    }
    const r = reveal.current;
    if (m && r && r.path === shown) {
      reveal.current = null;
      const n = Math.min(r.line, m.getLineCount());
      // (the debugger's line: the cursor on it too, or the cursor's line, highlighted as well, looks like a second one)
      requestAnimationFrame(() => { if (r.soft) { e.revealLineInCenterIfOutsideViewport(n); e.setPosition({ lineNumber: n, column: r.col ?? 1 }); return; } e.revealLineInCenter(n); e.setPosition({ lineNumber: n, column: r.col ?? 1 }); e.focus(); });
    }
  });
  // the split's editor, made when the split opens (the same options, keys and menu as the first) and gone when it closes
  // (where it was in its file kept)
  useEffect(() => {
    const monaco = monacoRef.current;
    if (state !== 'ready' || !monaco || !split || !host2.current) return;
    const editor = monaco.editor.create(host2.current, editorOptions());
    ed2.current = editor;
    placeCounts.current.side = setUpEditor(monaco, editor, 'side');
    setEd2Gen(g => g + 1);
    return () => {
      const m = editor.getModel(), p = m ? pathOfUri(m.uri) : null;
      if (p && m && !m.isDisposed()) views2.current[p] = editor.saveViewState();
      placeCounts.current.side = () => { };
      pcDeco2.current = null;
      editor.dispose(); ed2.current = null;
      if (pane.current === 'side') toPane('main');
    };
  }, [state, !!split]); // eslint-disable-line react-hooks/exhaustive-deps
  // the split's file in its editor (where it was in each file kept: its own, the first editor's when it opens), a line
  // asked for shown
  useEffect(() => {
    const e = ed2.current;
    if (state !== 'ready' || !e) return;
    const m = side ? models.current[side] ?? null : null, cur = e.getModel();
    if (cur !== m) {
      const was = cur ? pathOfUri(cur.uri) : null;
      if (was && cur && !cur.isDisposed()) views2.current[was] = e.saveViewState();
      e.setModel(m);
      const kept = m && side ? views2.current[side] : null;
      if (kept) e.restoreViewState(kept);
      if (m && side) foldOnShow(e, 'side', side, !kept);
    }
    const r = reveal2.current;
    if (m && r && r.path === side) {
      reveal2.current = null;
      const n = r.line ? Math.min(r.line, m.getLineCount()) : 0;
      requestAnimationFrame(() => {
        if (n && r.soft) { e.revealLineInCenterIfOutsideViewport(n); e.setPosition({ lineNumber: n, column: r.col ?? 1 }); return; }
        if (n) { e.revealLineInCenter(n); e.setPosition({ lineNumber: n, column: r.col ?? 1 }); }
        if (r.focus !== false) e.focus();
      });
    }
  });
  /** a file in the split (the split opened when it is not: beside the first editor, at the place the first shows it
   *  when it is that file), at a line; the split is the editor used then */
  const showSide = (path: string, o: OpenAt & { focus?: boolean } = {}) => {
    // (a line of the macro file Mimir builds: the line of the library's file it is from)
    const from = o.line ? libLines.current.to(path, o.line) : null;
    if (from) { path = from.file; o = { ...o, line: from.line }; }
    if (!(path in textsRef.current) && typeof outsideRef.current[path] !== 'string') { toast(`${baseName(path)} is not a text file the editor opens: the split shows the folder's sources and text files`, 'info'); return; }
    const sp = splitRef.current;
    // (the first editor's place in the file: the split starts as a second view of it)
    if (ed.current && shownRef.current === path && (!sp || !views2.current[path])) views2.current[path] = ed.current.saveViewState();
    // (a new split beside or under the editor as the last one was)
    if (!sp || sp.path !== path) setSplit({ side: sp?.side ?? useAssembler.getState().splitSide, size: sp?.size ?? useAssembler.getState().splitSize, path });
    reveal2.current = { path, line: o.line, col: o.col, soft: o.soft, focus: o.soft ? false : o.focus };
    toPane('side');
    setTick(t => t + 1);
  };
  /** the split closed: the first editor is the one used */
  const closeSplit = () => {
    if (!splitRef.current) return;
    setSplit(null);
    toPane('main');
    requestAnimationFrame(() => ed.current?.focus());
  };
  /** Ctrl+\ and the toolbar's Split: the split opened on the file of the editor used (the first's file: a second view of
   *  it), or closed */
  const toggleSplit = () => {
    if (splitRef.current) { closeSplit(); return; }
    const p = act().path, text = (q: string | null): q is string => !!q && (q in textsRef.current || typeof outsideRef.current[q] === 'string');
    const to = text(p) ? p : tabsNow().open.find(text) ?? (main && text(main) ? main : null);
    if (!to) { toast('Open a source first: the split shows it beside the editor, to write in two places at once', 'info'); return; }
    showSide(to);
  };
  /** Ctrl+Tab in the split: the next file of the tabs in it */
  const stepSide = (step: number) => {
    const sp = splitRef.current; if (!sp) return;
    const list = tabsNow().open.filter(q => q in textsRef.current || typeof outsideRef.current[q] === 'string');
    if (!list.length) return;
    const i = list.indexOf(sp.path);
    showSide(list[((i < 0 ? 0 : i + step) % list.length + list.length) % list.length]);
  };

  /** a file opened in the editor (its folders opened in the list), in its tab: one open already, else the preview tab
   *  (a file put in its place) or, `keep`, a new tab after the one shown; at a line (OpenAt) */
  const openFile = (path: string, o: OpenAt = {}) => {
    // (a problem in the arguments: they are in Settings)
    if (path === '<command line>') { onSettings(); return; }
    // (a line of the macro file Mimir builds: the line of the library's file it is from, the original, read only in a
    // tab of its own)
    const from = o.line ? libLines.current.to(path, o.line) : null;
    if (from) { path = from.file; o = { ...o, line: from.line }; }
    // (a line of the file the split shows, while the split is the editor used: shown there)
    if (o.line && pane.current === 'side' && ed2.current && splitRef.current?.path === path) { showSide(path, o); return; }
    // (a file the sources import from outside the folder: a source is shown read only in a tab of its own; data, or one
    // not read, is said where it is)
    if (!paths.has(path) && (path in outside || isOutsidePath(path))) {
      if (typeof outside[path] !== 'string') { toast(`${foundOut.current[path] ?? path} is outside the project's folder${path in outside ? '' : ' and was not found'}: Mimir's check reads it as the build does`, 'info'); return; }
      placeTab(path, !!o.keep);
      if (o.line) reveal.current = { path, line: o.line, col: o.col, soft: o.soft };
      if (path !== shownRef.current) setShown(path); else if (o.line) setTick(t => t + 1);
      return;
    }
    const ups: string[] = [];
    for (let p = parentOf(path); p; p = parentOf(p)) ups.push(p);
    if (ups.some(p => !expanded.has(p))) ui.setExpanded(dir, [...new Set([...expanded, ...ups])]);
    placeTab(path, !!o.keep);
    if (o.line) reveal.current = { path, line: o.line, col: o.col, soft: o.soft };
    if (path !== shownRef.current) setShown(path);
    else if (o.line) setTick(t => t + 1);
    // (the first editor is the one used now, but for the debugger's line, which leaves the focus where it is)
    if (!o.soft) toPane('main');
  };
  /** `path` given a tab (see openFile) */
  const placeTab = (path: string, keep: boolean) => {
    const t = tabsNow();
    if (t.open.includes(path)) { if (keep && t.preview === path) setTabs({ ...t, preview: null }); return; }
    // the preview's place, unless it has changes not written yet (it is kept then)
    if (!keep && t.preview && t.open.includes(t.preview) && !timers.current[t.preview]) { setTabs({ open: t.open.map(p => (p === t.preview ? path : p)), preview: path }); return; }
    const at = shownRef.current ? t.open.indexOf(shownRef.current) : -1;
    setTabs({ open: at >= 0 ? [...t.open.slice(0, at + 1), path, ...t.open.slice(at + 1)] : [...t.open, path], preview: keep ? (t.preview && timers.current[t.preview] ? null : t.preview) : path });
  };
  /** tabs closed (what is not written yet is written first); the tab shown closed, the one after it (or before it) is shown */
  const closeTabs = (closing: readonly string[]) => {
    for (const p of closing) if (timers.current[p]) void write(p);
    const t = tabsNow(), open = t.open.filter(p => !closing.includes(p)), s = shownRef.current;
    setTabs({ open, preview: t.preview && !closing.includes(t.preview) ? t.preview : null });
    for (const p of closing) delete views.current[p];
    if (s && closing.includes(s)) { const i = t.open.indexOf(s); setShown(open[Math.min(i, open.length - 1)] ?? null); }
  };
  /** the tab `step` places on from the one shown (round the row) */
  const stepTab = (step: number) => {
    const t = tabsNow(); if (!t.open.length) return;
    const i = shownRef.current ? t.open.indexOf(shownRef.current) : -1;
    setShown(t.open[((i < 0 ? 0 : i + step) % t.open.length + t.open.length) % t.open.length]);
  };
  /** a tab dragged to before another (null: to the end) */
  const moveTab = (path: string, before: string | null) => {
    if (path === before) return;
    const t = tabsNow(), rest = t.open.filter(p => p !== path), i = before ? rest.indexOf(before) : rest.length;
    setTabs({ ...t, open: [...rest.slice(0, i < 0 ? rest.length : i), path, ...rest.slice(i < 0 ? rest.length : i)] });
  };
  /** Rename… in a tab's menu (the toolbar's name field did it till 2026-12-10: spec 10.7, Assemblerns verktygsrad): the
   *  list unfolds, the file's folders open, and its row is a name to type, as the list's own Rename… (F2) */
  const renameInList = (path: string) => {
    if (ui.listFolded) ui.set({ listFolded: false });
    const ups: string[] = [];
    for (let p = parentOf(path); p; p = parentOf(p)) ups.push(p);
    if (ups.some(p => !expanded.has(p))) ui.setExpanded(dir, [...new Set([...expanded, ...ups])]);
    setEdit({ kind: 'rename', path });
  };
  const tabMenu = (x: number, y: number, path: string) => {
    const t = tabsNow(), i = t.open.indexOf(path), source = ASM_SOURCE.test(path);
    onMenu(x, y, [
      { label: 'Close', key: 'Ctrl+F4', icon: 'x', run: () => closeTabs([path]) },
      { label: 'Close the others', run: () => closeTabs(t.open.filter(p => p !== path)) },
      { label: 'Close those to the right', run: () => closeTabs(t.open.slice(i + 1)) },
      { label: 'Close all', run: () => closeTabs(t.open) },
      ...(t.preview === path ? [{ label: 'Keep it open', icon: 'pin' as const, run: () => setTabs({ ...t, preview: null }) }] : []),
      ...(state !== 'fallback' && (path in textsRef.current || typeof outside[path] === 'string') ? [{ label: 'Open in the split', icon: 'split' as const, run: () => showSide(path) }] : []),
      { sep: true },
      ...(source ? [{ label: 'Main file: Run and Build build it', checked: path === main, run: () => { onInfo('Main file', { main: path }); toast(`${path} is the main file: Run and Build build it`, 'ok'); } }] : []),
      ...(!isOutsidePath(path) && typeof outside[path] !== 'string' ? [{ label: 'Rename…', icon: 'pencil' as const, run: () => renameInList(path) }] : []),
      { label: 'Show in the list', icon: 'files', run: () => { openFile(path); requestAnimationFrame(() => document.querySelector<HTMLElement>(`.asm-tree [data-path="${CSS.escape(path)}"]`)?.focus()); } },
      { label: 'Show in folder', icon: 'folder', run: () => void kr?.assemblerReveal({ dir, path }).catch((err: unknown) => toast(errorText(err), 'err')) },
      { label: 'Copy path', icon: 'copy', run: () => { const full = joinDir(dir, path); void navigator.clipboard.writeText(full).then(() => toast(`Copied ${full}`, 'ok')); } },
    ]);
  };

  // the problems as markers on their lines: what Mimir's check finds, and what the last build found
  const [build, setBuild] = useState<AsmBuild | null>(null);
  // (the last build as it is now, for what waits for one: an AI client's build_run, spec 13.11)
  const buildState = useRef(build); buildState.current = build;
  /** a file's text as the window has it now, a file from outside the folder too: its editor's (as a build reads it
   *  once written), else as read */
  const sourceNow = (f: string): string | undefined => {
    const m = models.current[f];
    if (m && !m.isDisposed()) return m.getValue();
    const o = outsideRef.current[f];
    return textsRef.current[f] ?? (typeof o === 'string' ? o : undefined);
  };
  // (the last build with the files changed since named: what it found in them is not shown, asmbuild.ts)
  const buildNow = useMemo(() => withChanged(build, sourceNow), [build, texts, outside]); // eslint-disable-line react-hooks/exhaustive-deps
  // the C64 checks (the window's analysis of the program) at the lines that write their bytes
  const c64Notes = useAsmLink(s => s.notes);
  const notes = useMemo(() => c64Notes.map(n => { const l = check ? asmLineAt(check, n.addr) : null; return { file: l?.file ?? '', line: l?.line ?? 0, level: n.level, msg: n.msg }; }), [c64Notes, check]);
  // the makefiles' lines make stops at: a rule's command after spaces, not a tab (asm-files.ts)
  const makeProblems = useMemo(() => {
    const out: Record<string, AsmMakeProblem[]> = {};
    for (const [p, t] of Object.entries(quiet)) if (typeof t === 'string' && asmFileKind(p) === 'make') { const r = asmMakeProblems(t); if (r.length) out[p] = r; }
    return out;
  }, [quiet]);
  const makeLines = useMemo(() => Object.entries(makeProblems).sort(([a], [b]) => a.localeCompare(b)).flatMap(([file, l]) => l.map(x => ({ file, ...x }))), [makeProblems]);
  useEffect(() => {
    const monaco = monacoRef.current;
    if (state !== 'ready' || !monaco) return;
    for (const [p, m] of Object.entries(models.current)) {
      if (m.isDisposed()) continue;
      const on = (line: number) => line > 0 && line <= m.getLineCount();
      monaco.editor.setModelMarkers(m, 'asm-check', [...(check?.problems ?? []).map(x => ({ ...x, warn: false })), ...(check?.warnings ?? []).map(x => ({ ...x, warn: true }))].filter(x => x.file === p && on(x.line)).map(x => ({
        severity: x.warn ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Error, message: x.msg, source: 'Mimir\'s check', startLineNumber: x.line, startColumn: 1, endLineNumber: x.line, endColumn: m.getLineMaxColumn(x.line),
      })));
      monaco.editor.setModelMarkers(m, 'asm-c64', notes.filter(x => x.file === p && on(x.line)).map(x => ({
        severity: x.level === 'warning' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info, message: x.msg, source: 'Mimir\'s C64 check', startLineNumber: x.line, startColumn: 1, endLineNumber: x.line, endColumn: m.getLineMaxColumn(x.line),
      })));
      // the likely mistakes (asm-lint.ts): a quick fix puts the # in or marks the line @ok (providers.ts)
      monaco.editor.setModelMarkers(m, 'asm-lint', (lint ?? []).filter(x => x.file === p && on(x.line)).map(x => ({
        severity: x.level === 'warning' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info, message: x.msg, source: LINT_SOURCE, code: x.kind,
        startLineNumber: x.line, startColumn: x.col ?? 1, endLineNumber: x.line, endColumn: m.getLineMaxColumn(x.line),
      })));
      monaco.editor.setModelMarkers(m, 'asm-blocks', blocks.warnings.filter(x => x.file === p && on(x.line)).map(x => ({
        severity: monaco.MarkerSeverity.Warning, message: x.msg, source: 'Mimir', startLineNumber: x.line, startColumn: 1, endLineNumber: x.line, endColumn: m.getLineMaxColumn(x.line),
      })));
      // (a makefile's: a quick fix puts a tab in place of the spaces, make-language.ts)
      monaco.editor.setModelMarkers(m, 'asm-make', (makeProblems[p] ?? []).filter(x => on(x.line)).map(x => ({
        severity: monaco.MarkerSeverity.Error, message: x.msg, source: MAKE_SOURCE, startLineNumber: x.line, startColumn: 1, endLineNumber: x.line, endColumn: m.getLineMaxColumn(x.line),
      })));
      // a block's lines: a bar in its kind's colour beside them, what it is on its mark
      const lines = m.getLineCount();
      // (what the block is said on its @block line only: a hover over each of its lines would come with every name's)
      blockDecos.current[p] = m.deltaDecorations(blockDecos.current[p] ?? [], blocks.marks.filter(x => x.file === p && x.line <= lines).flatMap(x => [{
        range: new monaco.Range(x.line, 1, Math.min(x.end, lines), 1),
        options: { isWholeLine: true, linesDecorationsClassName: `asm-blk g-${kindInfo(x.kind).group}` },
      }, {
        range: new monaco.Range(x.line, 1, x.line, m.getLineMaxColumn(x.line)),
        options: { hoverMessage: { value: `A block of ${kindInfo(x.kind).label.toLowerCase()}, lines ${x.line}-${Math.min(x.end, lines)}: Graphics, Memory, the inspector and the Explorer show its bytes as that. The rest of the program is code.` } },
      }]));
      monaco.editor.setModelMarkers(m, 'asm-build', problemsNow(buildNow).filter(x => x.file === p && on(x.line)).map(x => ({
        severity: x.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning, message: x.msg, source: buildNow!.tool,
        startLineNumber: x.line, startColumn: Math.max(1, x.column || 1), endLineNumber: x.line, endColumn: m.getLineMaxColumn(x.line),
      })));
    }
  }, [check, buildNow, state, texts, blocks, notes, lint, makeProblems]);
  const blockDecos = useRef<Record<string, string[]>>({});
  // the script blocks: what is not understood in their lines, and how each stands, said on its @script line; the lenses
  // over those lines (Run again, Edit…: providers.ts) are told
  useEffect(() => {
    const monaco = monacoRef.current;
    if (state !== 'ready' || !monaco) return;
    for (const [p, m] of Object.entries(models.current)) {
      if (m.isDisposed()) continue;
      const on = (line: number) => line > 0 && line <= m.getLineCount();
      const at = (line: number, severity: Monaco.MarkerSeverity, message: string) => ({ severity, message, source: 'Mimir\'s script blocks', startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: m.getLineMaxColumn(line) });
      monaco.editor.setModelMarkers(m, 'asm-scriptblocks', [
        ...scriptBlocks.warnings.filter(x => x.file === p && on(x.line)).map(x => at(x.line, monaco.MarkerSeverity.Warning, x.msg)),
        ...blockStates.filter(x => x.block.file === p && on(x.block.line) && x.state !== 'ok' && x.state !== 'unknown')
          .map(x => at(x.block.line, x.state === 'stale' || x.state === 'broken' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info, `The script block ${blockName(x.block)}: ${x.msg}`)),
      ]);
    }
    void import('../monaco/providers').then(({ asmContext }) => {
      asmContext.scriptBlocks = file => blockStates.filter(x => x.block.file === file).map(x => ({ line: x.block.line, state: x.state, msg: x.msg, series: x.block.then.length > 0 }));
      const lone = asmLoneMarks(blocks.marks, scriptBlocks.blocks);
      asmContext.markedBlocks = file => lone.filter(x => x.file === file).map(x => x.line);
      // (of a script block: when graphics are the first it writes)
      const made = scriptBlocks.blocks.filter(s => isAsmGfxKind(blocks.marks.find(m => m.file === s.file && m.line > s.line && m.line <= s.last)?.kind));
      asmContext.movableBlocks = file => [...lone.filter(x => x.kind === 'music' || isAsmGfxKind(x.kind)), ...made].filter(x => x.file === file).map(x => x.line);
      asmContext.scriptBlocksChanged();
    });
  }, [scriptBlocks, blockStates, blocks, state, texts]);
  // the Profile's heat (spec 10.7): the lines that ran coloured in the margin, the hottest the hottest, what each took in
  // its hover (Heat in the code; the last run's profile until another run, or until the code is changed: the lines are
  // then no longer the ones that ran; the link in the hover hides it at once)
  const heatDecos = useRef<Record<string, string[]>>({});
  /** where the time of the last run went (running: a few times a second), the program it was of, the C64's time */
  const [prof, setProf] = useState<{ s: ProfileSummary; c: AsmCheck; live: boolean; seconds: number | null } | null>(null);
  /** the heat of this profile is hidden: the code was changed after its run, or the hover's link hid it (a new run
   *  shows the heat again, and Heat in the code ticked again) */
  const [heatHidden, setHeatHidden] = useState(false);
  /** the profile is on the screen: its tab is the one shown under the code, or the heat is in the editor. As a run
   *  goes on it is taken only then (publishLive): working it out for every line of the program and drawing the view
   *  with it, three times a second, took the running C64's time in a large project. A stop takes it always. */
  const profShown = useRef(false);
  profShown.current = (ui.outTab === 'profile' && !ui.outFolded) || (ui.heat && !heatHidden);
  /** (the Profile tab is the one shown: the view is drawn with each profile taken) */
  const profTab = useRef(false);
  profTab.current = ui.outTab === 'profile' && !ui.outFolded;
  useEffect(() => {
    void import('../monaco/providers').then(({ asmContext }) => { asmContext.hideHeat = () => setHeatHidden(true); });
    return () => { void import('../monaco/providers').then(({ asmContext }) => { asmContext.hideHeat = () => { }; }); };
  }, []);
  /** the profile taken last, also one that was not put in the view's state (takeProfile, as a run goes on) */
  const profNow = useRef<typeof prof>(null);
  /** what the heat is drawn by: Heat in the code on and not hidden, and the files the editors show */
  const heatAt = useRef<{ on: boolean; files: (string | null)[] }>({ on: false, files: [] });
  heatAt.current = { on: ui.heat && !heatHidden, files: [shown, side] };
  /** the lines and heats the heat of each file was drawn with last (a run going on: drawn again when they change) */
  const heatSig = useRef<Record<string, string>>({});
  /** The heat of the profile `pf` in the editors: the marks of the files they show (a file shown later gets its own
   *  then: the effect below). As a run goes on the marks are made again when a line's heat is another, not for the
   *  counts in a line's hover, which stay as they were when the marks were made until a stop makes them all again:
   *  the marks of every file of a large project made again three times a second, with the view drawn for it, were
   *  long frames of the running C64. */
  const paintHeat = (pf: typeof prof) => {
    const monaco = monacoRef.current;
    if (!monaco) return;
    const at = heatAt.current, by = at.on && pf ? pf.s.byFile : null, total = pf?.s.total ?? 0;
    for (const [p, m] of Object.entries(models.current)) {
      if (m.isDisposed()) continue;
      const n = m.getLineCount(), lines = at.files.includes(p) ? [...by?.get(p)?.values() ?? []].filter(l => l.line <= n) : [];
      const sig = lines.map(l => `${l.line}:${l.heat}`).join(' ');
      if (!lines.length ? !heatDecos.current[p]?.length : !!pf?.live && heatSig.current[p] === sig) continue;
      heatSig.current[p] = sig;
      heatDecos.current[p] = m.deltaDecorations(heatDecos.current[p] ?? [], lines.map(l => ({
        range: new monaco.Range(l.line, 1, l.line, m.getLineMaxColumn(l.line)),
        options: {
          isWholeLine: true, className: `asm-heat-line h${l.heat}`, linesDecorationsClassName: `asm-heat h${l.heat}`,
          ...(l.heat >= 5 ? { overviewRuler: { color: HEAT_COLOURS[l.heat - 1], position: monaco.editor.OverviewRulerLane.Left } } : {}),
          // (the link: a command, which Monaco runs only from a trusted text)
hoverMessage: { isTrusted: true, value: `**${profileShare(l.cycles, total)}** of the run's cycles on this line: ${Math.round(l.cycles).toLocaleString('en-US')} cycles, run ${l.runs.toLocaleString('en-US')} time${l.runs === 1 ? '' : 's'}${l.runs > 1 ? ` (${(l.cycles / l.runs).toFixed(1)} cycles a time)` : ''} · [Hide the heat](command:${HIDE_HEAT_CMD} "Take the colours of the last run's profile away (they go when the code is changed too); the next run shows them again")` },
        },
      })));
    }
  };
  useEffect(() => {
    if (state === 'ready') paintHeat(profNow.current ?? prof);
  }, [prof, ui.heat, heatHidden, state, shown, side]); // eslint-disable-line react-hooks/exhaustive-deps
  // the tests at their lines: a failed one's errors on the lines that say what failed, and on each @test line whether
  // it passed (its cycles) or failed, after the comment
  const testDecos = useRef<Record<string, string[]>>({});
  useEffect(() => {
    const monaco = monacoRef.current;
    if (state !== 'ready' || !monaco) return;
    const rs = tests?.results ?? [];
    for (const [p, m] of Object.entries(models.current)) {
      if (m.isDisposed()) continue;
      const n = m.getLineCount(), mine = rs.filter(r => r.test.file === p && r.test.line <= n);
      monaco.editor.setModelMarkers(m, 'asm-tests', mine.flatMap(r => r.fails.filter(f => f.line <= n).map(f => ({
        severity: monaco.MarkerSeverity.Error, message: f.msg, source: `Test ${r.test.name}`, startLineNumber: f.line, startColumn: 1, endLineNumber: f.line, endColumn: m.getLineMaxColumn(f.line),
      }))));
      // (Monaco draws no text injected at an empty range: the range is the line's text)
      testDecos.current[p] = m.deltaDecorations(testDecos.current[p] ?? [], mine.map(r => ({
        range: new monaco.Range(r.test.line, 1, r.test.line, m.getLineMaxColumn(r.test.line)),
        options: { after: { content: r.ok ? `  ✓ passed · ${r.cycles} cycles` : `  ✗ failed${tests?.stale ? '' : ` (${r.fails.length})`}`, inlineClassName: r.ok ? 'asm-test-ok' : 'asm-test-bad', cursorStops: monaco.editor.InjectedTextCursorStops.None } },
      })));
    }
  }, [tests, state, shown, side]); // eslint-disable-line react-hooks/exhaustive-deps
  const problemsOf = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of check?.problems ?? []) if (p.file) n.set(p.file, (n.get(p.file) ?? 0) + 1);
    for (const p of problemsNow(buildNow)) if (p.file && p.severity === 'error') n.set(p.file, (n.get(p.file) ?? 0) + 1);
    for (const [p, l] of Object.entries(makeProblems)) n.set(p, (n.get(p) ?? 0) + l.length);
    return n;
  }, [check, buildNow, makeProblems]);

  /* ---- the files' changes from the list: new, renamed, deleted ---- */
  const change = async (req: AsmChangeRequest, done?: string): Promise<boolean> => {
    try { const f = withoutProjectFile(await kr!.assemblerChange(req), name); onFolder(f); await takeListing(f); if (done) toast(done, 'ok'); return true; }
    catch (e) { toast(errorText(e), 'err'); return false; }
  };
  /** what a menu's New goes into: a folder's own path, a file's folder */
  const folderOf = (e: AsmEntry | null) => (e ? (e.dir ? e.path : parentOf(e.path)) : '');
  const newIn = (parent: string, kind: 'file' | 'folder') => {
    if (parent && !expanded.has(parent)) ui.setExpanded(dir, [...expanded, parent]);
    setEdit({ kind, parent });
  };
  /** the name typed in the list for what `e` makes or renames */
  const named = async (name: string | null, e: TreeEdit | null = edit) => {
    setEdit(null);
    if (!e || !name) return;
    if (/^[\\/]|\.\.|[<>:"|?*]/.test(name)) { toast(`"${name}" cannot be a name here: no < > : " | ? * or ..`, 'warn'); return; }
    const clean = name.replace(/\\/g, '/');
    if (e.kind === 'rename') {
      const to = tidyPath(parentOf(e.path) ? `${parentOf(e.path)}/${clean}` : clean);
      if (to === e.path) return;
      await renameTo(e.path, to);
      return;
    }
    const path = tidyPath(e.parent ? `${e.parent}/${clean}` : clean);
    // a file without an extension is a source (a makefile's and a README's own names are text); a batch file, shell
    // script or makefile starts as one that builds the main file as Run does, the rest empty (asm-files.ts)
    const file = e.kind === 'file' ? asmNewFilePath(path) : path;
    const text = e.kind === 'file' ? asmNewFileText(file, { lang, main, project: name, tools: { ...tools, viceArgs: viceArgsWithSids(tools.viceArgs, musicSids) }, args: info.args }) : '';
    if (await change(e.kind === 'file' ? { dir, op: 'file', path: file, text } : { dir, op: 'folder', path })) {
      if (e.kind === 'file') openFile(file, { keep: true });
      else ui.setExpanded(dir, [...expanded, path]);
      if (text) toast(newFileNote(file, main ?? 'main.asm'), 'ok');
    }
  };
  /** a file or folder renamed: what is not written yet is first; the editor, the main file and the list follow it */
  const renameTo = async (from: string, to: string) => {
    const under = (p: string) => p === from || p.startsWith(`${from}/`);
    // (where the bookmarks are now kept first: they follow the files)
    keys.current.bmFlush();
    await Promise.all(Object.keys(timers.current).filter(under).map(write));
    const moved = (p: string) => `${to}${p.slice(from.length)}`;
    // (the tabs, the file shown and where it was shown follow the files: fixTabs asks where each went)
    moves.current = p => (under(p) ? moved(p) : null);
    for (const v of [views.current, views2.current]) for (const p of Object.keys(v)) if (under(p)) v[moved(p)] = v[p];
    // (the breakpoints follow their files: kept for the new names before the files have them, where their editors
    // are made with them; the old names' go when the files have gone)
    const bpsMoved = bpFiles().filter(under).map(p => ({ p, list: bpList(p) })).filter(x => x.list.length);
    const bpsTo = (path: (p: string) => string, list: (l: { line: number; info: AsmBreakInfo | undefined }[]) => typeof l) => { for (const x of bpsMoved) { const l = list(x.list); useAssembler.getState().setBps(dir, path(x.p), l.map(b => b.line), Object.fromEntries(l.filter(b => b.info).map(b => [b.line, b.info!]))); } };
    bpsTo(moved, l => l);
    let renamed = false;
    try { renamed = !!(await change({ dir, op: 'rename', path: from, to }, `${from} is ${to} now`)); if (!renamed) return; } finally { moves.current = null; bpsTo(renamed ? p => p : moved, () => []); if (bpsMoved.length) bpChanged(); }
    if (chosen && under(chosen)) onInfo('Main file', { main: moved(chosen) });
    const spin = spindle && spindleRenamed(spindle, from, to);
    if (spin && spin !== spindle) onInfo(`${from} is ${to} on Spindle's disk`, { spindle: spin });
    const crt = cart && cartRenamed(cart, from, to);
    if (crt && crt !== cart) onInfo(`${from} is ${to} in the cartridge`, { cart: crt });
    if (Object.values(bookmarks).some(b => under(b.file))) onBookmarksRenamed(from, to);
    ui.setExpanded(dir, [...expanded].map(p => (under(p) ? moved(p) : p)));
  };
  const remove = async (e: AsmEntry) => {
    const under = (p: string) => p === e.path || p.startsWith(`${e.path}/`);
    for (const p of Object.keys(timers.current).filter(under)) { clearTimeout(timers.current[p]); delete timers.current[p]; }
    // (its tabs are closed as the listing no longer has it: fixTabs)
    if (!await change({ dir, op: 'remove', path: e.path }, `${e.path} is in the Recycle Bin`)) return;
    if (chosen && under(chosen)) onInfo('Main file', { main: null });
  };
  /** those chosen in the list, in its order, each folder with all in it */
  const pickedEntries = (): AsmEntry[] => { const tops = new Set(pickTops(picked)); return folder.entries.filter(e => tops.has(e.path)); };
  const askDeleteFiles = () => { const l = pickedEntries(); if (l.length) setDelFiles(l); };
  /** several moved to the Recycle Bin: one that cannot be is said and stays chosen, the others go all the same */
  const removeFiles = async (items: readonly AsmEntry[]) => {
    setDelFiles(null);
    const all = new Set(items.map(e => e.path));
    // (what is not written yet is first: the Recycle Bin has the files as they were in the editor)
    await Promise.all(Object.keys(timers.current).filter(p => pickOf(all, p) != null).map(write));
    const gone = new Set<string>(), failed: string[] = [];
    let last: AsmFolder | null = null;
    for (const e of items) {
      try { last = await kr!.assemblerChange({ dir, op: 'remove', path: e.path }); gone.add(e.path); }
      catch (err) { failed.push(`${e.path}: ${errorText(err)}`); }
    }
    // (the list is taken once, when all have gone: no tab is shown that the next one closes)
    if (last) { const f = withoutProjectFile(last, name); onFolder(f); await takeListing(f); }
    if (chosen && pickOf(gone, chosen) != null) onInfo('Main file', { main: null });
    if (gone.size) toast(`${pickedText(items.filter(e => gone.has(e.path)))} ${gone.size === 1 ? 'is' : 'are'} in the Recycle Bin`, 'ok');
    if (failed.length) toast(`Not deleted: ${failed.slice(0, 3).join('; ')}${failed.length > 3 ? ` and ${failed.length - 3} more` : ''}`, 'err');
  };
  /** a disk image of the folder mounted in Mimir (the Explorer's Disk, drive 8: the disk Debug's whole C64 has) */
  const mountFile = async (path: string) => {
    if (!kr || !onMount) return;
    let bytes: Uint8Array | null = null;
    try { bytes = (await kr.assemblerRead({ dir, path, as: 'bytes' })).bytes ?? null; } catch (err) { toast(`${path} was not read: ${errorText(err)}`, 'err'); return; }
    if (!bytes) { toast(`${path} was not read`, 'err'); return; }
    onMount(baseName(path), joinDir(dir, path), bytes);
  };
  const paintFile = async (path: string) => {
    try { const { bytes } = await kr!.assemblerRead({ dir, path, as: 'bytes' }); if (bytes) onPaint?.({ name: baseName(path), path: joinDir(dir, path), bytes }); } catch (err) { toast(`${path} was not read: ${errorText(err)}`, 'err'); }
  };
  const rowMenu = (x: number, y: number, e: AsmEntry | null) => {
    // (on one of several chosen: what is done with them all; on another row it is that row's, and they are left)
    if (e && picked.size && pickOf(picked, e.path) != null) {
      const l = pickedEntries();
      if (l.length > 1) {
        onMenu(x, y, [{ header: pickedText(l) }, { label: `Delete ${pickedText(l)}…`, key: 'Del', icon: 'trash', run: () => setDelFiles(l) }, { label: 'Select none', key: 'Esc', icon: 'x', run: () => setPicked(new Set()) }]);
        return;
      }
    }
    if (e && picked.size) setPicked(new Set());
    const source = !!e && !e.dir && ASM_SOURCE.test(e.path);
    const full = e ? joinDir(dir, e.path) : dir;
    const items: MenuItem[] = [
      ...(e && !e.dir ? [{ label: 'Open', icon: 'doc' as const, run: () => openFile(e.path, { keep: true }) }] : []),
      ...(e && !e.dir && state !== 'fallback' && e.path in textsRef.current ? [{ label: 'Open in the split', key: 'Alt+click', icon: 'split' as const, run: () => showSide(e.path) }] : []),
      ...(source ? [{ label: 'Main file: Run and Build build it', checked: e!.path === main, run: () => { onInfo('Main file', { main: e!.path }); toast(`${e!.path} is the main file: Run and Build build it`, 'ok'); } }] : []),
      // (a disk image of the folder: mounted in Mimir, in drive 8, where Debug's whole C64 has it: spec 10.7)
      ...(e && !e.dir && onMount && /\.[dg]64$/i.test(e.path) ? [{ label: 'Mount in drive 8', icon: 'disk' as const, run: () => void mountFile(e.path) }] : []),
      ...(e && !e.dir && onPaint && paintTakes(e.path) ? [{ label: paintTakes(e.path) === 'convert' ? 'Convert in Paint…' : 'Open in Paint', icon: 'brush' as const, run: () => void paintFile(e.path) }] : []),
      ...(e ? [{ sep: true } as const] : []),
      { label: 'New file…', icon: 'plus', run: () => newIn(folderOf(e), 'file') },
      { label: 'New folder…', icon: 'folder', run: () => newIn(folderOf(e), 'folder') },
      { label: e ? 'Import here…' : 'Import…', icon: 'import', run: () => openImport(e ? folderOf(e) : null) },
      ...(e && !e.dir ? [{ label: 'Export…', icon: 'download' as const, run: () => openExport(e.path, 'file') }] : []),
      { label: e && !e.dir ? 'Put on a disk image…' : 'Export to a disk image…', icon: 'disk', run: () => openDisk(e && !e.dir ? e.path : null) },
      ...(e ? [{ sep: true } as const, { label: 'Rename…', key: 'F2', icon: 'pencil' as const, run: () => setEdit({ kind: 'rename', path: e.path }) },
        { label: 'Delete', key: 'Del', icon: 'trash' as const, run: () => void remove(e) }] : []),
      { sep: true },
      { label: 'Show in folder', icon: 'folder', run: () => void kr?.assemblerReveal({ dir, ...(e ? { path: e.path } : {}) }).catch((err: unknown) => toast(errorText(err), 'err')) },
      { label: 'Copy path', icon: 'copy', run: () => void navigator.clipboard.writeText(full).then(() => toast(`Copied ${full}`, 'ok')) },
    ];
    onMenu(x, y, items);
  };
  const folderMenu = (x: number, y: number) => onMenu(x, y, [
    { header: folder.name },
    { label: 'Import…', icon: 'import', run: () => openImport(null) },
    { label: 'Export to a disk image…', icon: 'disk', run: () => openDisk(null) },
    { label: 'Show in folder', icon: 'folder', run: () => void kr?.assemblerReveal({ dir }) },
    { label: 'Read the files again', icon: 'refresh', run: () => void relist() },
  ]);

  /* ---- Build and Run: the main file with KickAss.jar or 64tass, then Mimir's C64 or VICE ---- */
  const tool = lang === '64tass' ? '64tass' : 'KickAss.jar';
  /** where Run starts the program (its arrow's menu picks it; spec 10.7) */
  const runWhere = useUi(st => st.runIn);
  const building = useRef(false);
  /** the project's Spindle, or its cartridge (spec 10.7), and the work with it (useSpindleWork and useCartWork, below): the
   *  program is made a disk or a cartridge with the other sources, and that is what is started */
  const spindle: SpindleProject | null = info.spindle ?? null, cart: CartProject | null = spindle ? null : info.cart ?? null;
  const spinRef = useRef<PartsWork | null>(null), cartRef = useRef<PartsWork | null>(null), bundle = spindle ? spinRef : cart ? cartRef : null;
  /** the main file built (what is not written yet is first): its PRG and labels, or null (said why) */
  const doBuild = async (forRun: boolean): Promise<{ prgPath: string; vsPath: string | null; prg: Uint8Array; main: string } | null> => {
    if (!kr || building.current) return null;
    if (!main) { toast('There is no source to build: + makes one', 'warn'); return null; }
    if (!/\.asm$/i.test(main)) { toast(`${main} is the main file, but ${tool} builds a .asm file here: rename it, or make another the main file`, 'warn'); return null; }
    // (the build takes the script blocks' tables as the sources have them: said when a block's script or inputs have changed since)
    const old = blockStates.filter(x => x.state === 'stale' || x.state === 'new');
    if (old.length) toast(`${old.length === 1 ? 'A script block is' : `${old.length} script blocks are`} not as ${old.length === 1 ? 'its script and inputs make it' : 'their scripts and inputs make them'} now (${old.slice(0, 3).map(x => `${blockName(x.block)}, ${x.block.file} line ${x.block.line}`).join('; ')}${old.length > 3 ? ' …' : ''}): the build takes the tables as they are; Run again over a block writes them anew`, 'warn');
    building.current = true;
    try {
      await writeAll();
      // (the texts the build reads: what it finds in a file goes when the file has changed since, asmbuild.ts)
      const read: Record<string, string> = {};
      for (const p of new Set([...Object.keys(textsRef.current), ...Object.keys(models.current)])) { const t = sourceNow(p); if (t !== undefined) read[p] = t; }
      const sub = parentOf(main), at = Date.now();
      const base: AsmBuild = { running: true, tool, main, ok: null, log: '', commands: [], problems: [], ms: 0, prg: null, at };
      setBuild(base);
      let r: BuildResult;
      try { r = await kr.build({ dir: sub ? joinDir(dir, sub) : dir, entries: [baseName(main)], assembler: lang === '64tass' ? '64tass' : 'kick', ...(own.trim() ? { args: splitArgs(own) } : {}) }); }
      catch (e) { setBuild({ ...base, running: false, log: errorText(e) }); ui.set({ outTab: 'build', outFolded: false }); toast(`${tool} did not run: ${errorText(e)}`, 'err'); return null; }
      const o = r.outputs[0];
      const problems: AsmBuildProblem[] = r.problems.map(p => ({ file: p.file ? tidyPath(sub ? `${sub}/${p.file}` : p.file) : '', line: p.line, column: p.column, msg: p.message, severity: p.severity }));
      const prg = o?.ok && o.prg && o.prg.length > 2 ? { path: o.prgPath, load: o.prg[0] | (o.prg[1] << 8), size: o.prg.length - 2 } : null;
      const ok = !!o && r.ok && !!prg;
      setBuild({ ...base, running: false, ok: o ? ok : null, log: r.stdout || problems.map(p => p.msg).join('\n'), commands: r.commands, problems, ms: r.ms, prg, seen: buildSeen(problems, f => read[f]) });
      if (!ok) {
        ui.set({ outTab: problems.some(p => p.file) ? 'problems' : 'build', outFolded: false });
        const p = problems.find(x => x.severity === 'error');
        toast(!o ? `${p?.msg ?? `${tool} is not set`}${/not set|not found|missing/i.test(p?.msg ?? '') ? ' (Settings → Toolchain)' : ''}` : `${tool} could not build ${main}${p ? `: ${p.file}${p.line ? `:${p.line}` : ''} ${p.msg}` : ''}`, 'err');
        if (p?.file && (paths.has(p.file) || typeof outside[p.file] === 'string')) openFile(p.file, { line: p.line, col: p.column || 1 });
        return null;
      }
      if (!forRun) toast(`Built ${fileName(o.prgPath)}: ${fmtBytes(prg!.size)} at $${h4(prg!.load)}`, 'ok');
      return { prgPath: o.prgPath, vsPath: o.vsPath, prg: o.prg!, main };
    } finally { building.current = false; }
  };
  buildRef.current = () => doBuild(true);
  /** another source of the project built by itself, one that Spindle loads or that is in the cartridge (spec 10.7): its
   *  program, or null (said why) */
  const buildPart = async (path: string): Promise<Uint8Array | null> => {
    if (!kr) return null;
    const sub = parentOf(path);
    try {
      const r = await kr.build({ dir: sub ? joinDir(dir, sub) : dir, entries: [baseName(path)], assembler: lang === '64tass' ? '64tass' : 'kick', ...(own.trim() ? { args: splitArgs(own) } : {}) });
      const out = r.outputs[0];
      setBuild(b => b && { ...b, log: `${b.log}\n\n${r.stdout}`.trim(), commands: [...b.commands, ...r.commands], ms: b.ms + r.ms });
      if (r.ok && out?.ok && out.prg && out.prg.length > 2 && /\.prg$/i.test(out.prgPath)) return out.prg;
      const problems: AsmBuildProblem[] = r.problems.map(p => ({ file: p.file ? tidyPath(sub ? `${sub}/${p.file}` : p.file) : '', line: p.line, column: p.column, msg: p.message, severity: p.severity }));
      const p = problems.find(x => x.severity === 'error');
      setBuild(b => b && { ...b, ok: false, problems });
      ui.set({ outTab: p?.file ? 'problems' : 'build', outFolded: false });
      toast(`${tool} could not build ${path}${p ? `: ${p.file}${p.line ? `:${p.line}` : ''} ${p.msg}` : ': it makes no program'}`, 'err');
      if (p?.file && paths.has(p.file)) openFile(p.file, { line: p.line, col: p.column || 1 });
    } catch (e) { toast(`${tool} did not run: ${errorText(e)}`, 'err'); }
    return null;
  };
  const spinDebug = useRef<(go: boolean) => Promise<void>>(() => Promise.resolve()), madeStart = useRef<(then: SpindleThen, made: PartsBuilt | null) => Promise<void>>(() => Promise.resolve());
  /** Spindle's disk or the cartridge started, as it was built (the buttons of the tabs Spindle and Cartridge, and Run in a
   *  project that has one) */
  const startMade = async (then: SpindleThen, made: PartsBuilt | null) => {
    if (dbgRef.current) { stopDbg(true); await new Promise(ok => setTimeout(ok, 60)); }
    if (then === 'mimir' || then === 'debug') {
      useUi.getState().set({ tab: 'asm' });
      // (as the tab is now: the build took a while, and the sources may have been checked again meanwhile)
      await spinDebug.current(then === 'mimir');
      if (then === 'mimir' && made && dbgRef.current) {
        const crt = /\.crt$/i.test(made.name);
        setBuild(x => x && { ...x, vice: `Mimir's C64 runs it (${crt ? 'turned on with the cartridge in' : 'LOAD"*",8,1 and RUN'})` });
        // (the cartridge that runs is of what Mimir assembles, as every Debug is: said when the build's has other bytes)
        const own = crt ? useCart.getState().plan?.image : null;
        if (own && (own.length !== made.bytes.length || own.some((b, i) => b !== made.bytes[i]))) toast(`Mimir's C64 runs the cartridge as Mimir assembles it, and ${tool} built one with other bytes: VICE starts ${tool}'s`, 'warn');
        else toast(crt ? `Mimir's C64 is turned on with ${made.name} in: Pause, Step and Stop are in the debugger's bar` : `Mimir's C64 loads ${made.name} with LOAD"*",8,1 and RUN: Pause, Step and Stop are in the debugger's bar`, 'ok');
      }
      return;
    }
    if (!made) return;
    const crt = /\.crt$/i.test(made.name);
    if (then === 'ultimate') {
      if (!useUltimate.getState().host) { ultimateWindow(); toast('No C64 Ultimate is set yet: give its address here (or find it on the network), then run on it', 'info'); return; }
      const r = await ultimateDo(`Sending ${made.name}`, { op: 'start', start: crt ? { crt: made.bytes } : { disk: { bytes: made.bytes, type: 'd64', name: made.name }, type: 'load"*",8,1\n' } });
      const to = ultimateName(r.ok ? r.at ?? '' : '');
      setBuild(x => x && { ...x, vice: r.ok ? `${to[0].toUpperCase()}${to.slice(1)} runs it` : `The C64 Ultimate did not get it: ${r.error}` });
      toast(r.ok ? `${to[0].toUpperCase()}${to.slice(1)} runs ${made.name}: ${(r.did ?? []).join('; ')}` : r.error, r.ok ? 'ok' : 'err');
      return;
    }
    if (then !== 'vice' || !kr) return;
    // (the parts' tunes too)
    const more = [...new Set([...musicSids, ...(bundle?.current?.parts() ?? []).flatMap(p => programSids(p.asm))])].sort((a, b) => a - b);
    try {
      const res = await kr.run({ prgPath: made.full, ...(crt ? { cart: true } : {}), ...(made.vsPath ? { labelsPath: made.vsPath } : {}), ...(more.length ? { sids: more } : {}) });
      const sids = res.sids?.length ? `, its SIDs ${sidsNamed(res.sids)}` : '';
      setBuild(x => x && { ...x, vice: `VICE started ${made.name}${sids}` });
      toast(`VICE started ${made.name}${crt ? ' as a cartridge' : ''}${made.vsPath ? ', the program\'s labels in the monitor' : ''}${sids}`, 'ok');
    } catch (e) {
      setBuild(x => x && { ...x, vice: `VICE did not start: ${errorText(e)}` });
      toast(`VICE did not start: ${errorText(e)} (Settings → Toolchain)`, 'err');
    }
  };
  madeStart.current = startMade;
  /** Run, in a project that uses Spindle or is a cartridge: that is built and started (true: it was) */
  const runMade = async (then: SpindleThen): Promise<boolean> => {
    if (!bundle) return false;
    const made = await bundle.current!.build(true);
    if (made) await madeStart.current(then, made);
    return true;
  };
  /** Build: the program, and Spindle's disk or the cartridge with it */
  const buildOnly = async (): Promise<void> => { if (!bundle) { await doBuild(false); return; } const d = await bundle.current!.build(); if (d) toast(`Built ${d.path}${spindle && spindle.sides.length > 1 ? ' and the other sides\' disks' : ''}`, 'ok'); };
  // (a script's run of the Assembler starts VICE, as its API says, whatever Run's arrow picked)
  thenRef.current = { run: () => run('vice'), build: () => buildOnly(), debug: (go, until) => startDebugRef.current(go, until) };
  /** the build in Retro Debugger or C64 Debugger (Settings → Toolchain), as Build & Run's Shift+F5 (spec 13.2b): with
   *  the sources (their lines and the bytes each made), the labels and the breakpoints */
  const runInDebugger = async () => {
    if (spindle) { toast('The external debugger starts a PRG, and this program is loaded by Spindle from its disk: Debug runs the disk in Mimir\'s C64', 'warn'); return; }
    const made = cart ? await cartRef.current!.build(true) : null, b = cart ? made && { ...made, prgPath: made.full } : await doBuild(true);
    if (!b || !kr) return;
    // (a cartridge with the labels alone: the lines and the breakpoints are of a program in RAM)
    const c = cart ? null : check ?? useAsmLink.getState().check;
    const now: Record<string, string> = { ...textsRef.current };
    for (const [p, m] of Object.entries(models.current)) if (!m.isDisposed()) now[p] = m.getValue();
    const debug = c ? { sources: asmDebugSources(c, now), breakpoints: [...bpAddrs(c)] } : undefined;
    try {
      const res = await kr.run({ prgPath: b.prgPath, ...(cart ? { cart: true } : {}), ...(b.vsPath ? { labelsPath: b.vsPath } : {}), debugger: true, ...(debug ? { debug } : {}) });
      const name = res.debugger ?? 'The debugger';
      setBuild(x => x && { ...x, vice: `${name} started it` });
      toast(`${name} started ${fileName(b.prgPath)}${debug?.breakpoints.length ? ` with ${plural(debug.breakpoints.length, 'breakpoint')}` : ''}${debug ? ', the sources beside its code' : b.vsPath ? ', with the labels' : ''}${res.notes?.length ? ` (${res.notes[0]})` : ''}`, 'ok');
    } catch (e) {
      setBuild(x => x && { ...x, vice: `The debugger did not start: ${errorText(e)}` });
      toast(`The debugger did not start: ${errorText(e)} (Settings → Toolchain)`, 'err');
    }
  };
  /** Run in Mimir's C64 (spec 10.7): the main file built with KickAss.jar or 64tass as for VICE, then Debug in the whole
   *  C64 from its start as Debug starts it (what Mimir assembles of the source, with its lines and breakpoints), going on
   *  at once in the C64's time with the screen beside the code. What Debug is set to run in stays as it was picked. */
  const runInMimir = async () => {
    if (await runMade('mimir')) return;
    const b = await doBuild(true);
    if (!b) return;
    const own = check?.ok ? check.asm.prg : null;
    await startDebug(true, null, 'c64');
    const d = dbgRef.current;
    if (!d) {
      setBuild(x => x && { ...x, vice: 'Mimir\'s C64 did not start it' });
      toast(`Run in VICE (the menu on Run's arrow) starts the PRG ${tool} built`, 'info');
      return;
    }
    const how = d.m instanceof AsmC64 ? (d.m.cartStart === 'ready' ? `${d.m.typed} typed at READY, ${d.m.cartHow()}` : d.m.cartHow() ?? `${d.m.typed} typed at READY`) : 'in memory only';
    setBuild(x => x && { ...x, vice: `Mimir's C64 runs it (${how})` });
    // (the run is of what Mimir assembles, as Debug's is: said when the PRG the build made has other bytes; a build that
    // makes a disk or tape image is not compared)
    const diff = own && /\.prg$/i.test(b.prgPath) ? prgDiff(own, b.prg) : null;
    if (diff) toast(`Mimir's C64 runs what Mimir assembles of the source, and ${diff} the PRG ${tool} built: Run in VICE (the menu on Run's arrow) starts ${tool}'s`, 'warn');
    else toast(`Mimir's C64 runs ${fileName(b.prgPath)} (${how}): Pause, Step and Stop are in the debugger's bar. VICE is in the menu on Run's arrow`, 'ok');
  };
  /** Run on the C64 Ultimate (spec 13.2i, Alt+F5): the main file built as for VICE, then the PRG sent to the device at
   *  the address in the settings, which resets the C64, puts the program in memory and starts it with RUN (a build
   *  that makes a cartridge image is started as one, a disk image put in drive A and loaded from) */
  const runOnUltimate = async () => {
    if (!useUltimate.getState().host) { ultimateWindow(); toast('No C64 Ultimate is set yet: give its address here (or find it on the network), then run on it', 'info'); return; }
    if (await runMade('ultimate')) return;
    const b = await doBuild(true);
    if (!b || !kr) return;
    const name = fileName(b.prgPath), disk = ultimateDiskType(name);
    const start = /\.crt$/i.test(name) ? { crt: b.prg } : disk ? { disk: { bytes: b.prg, type: disk, name }, type: 'load"*",8,1\n' } : { prg: b.prg, run: true };
    const r = await ultimateDo(`Sending ${name}`, { op: 'start', start });
    if (!r.ok) {
      setBuild(x => x && { ...x, vice: `The C64 Ultimate did not get it: ${r.error}` });
      toast(r.error, 'err');
      return;
    }
    const to = ultimateName(r.at ?? '');
    setBuild(x => x && { ...x, vice: `${to[0].toUpperCase()}${to.slice(1)} runs it`, log: `${x.log}\n\n> ${to} runs ${name}:\n${(r.did ?? []).map(d => `  ${d}`).join('\n')}` });
    toast(`${to[0].toUpperCase()}${to.slice(1)} runs ${name}: ${(r.did ?? []).join('; ')}`, 'ok');
  };
  /** Run (Ctrl+Enter, F5): built and started where Run starts it (`where`; missing: the one picked on its arrow,
   *  UiState.runIn), Mimir's C64 or VICE; while debugging, Continue */
  const run = async (where: RunIn = useUi.getState().runIn) => {
    if (dbgRef.current) { contDbg(); return; }
    if (where === 'mimir') { await runInMimir(); return; }
    if (await runMade('vice')) return;
    const b = await doBuild(true);
    if (!b || !kr) return;
    try {
      const res = await kr.run({ prgPath: b.prgPath, ...(b.vsPath ? { labelsPath: b.vsPath } : {}), ...(musicSids.length ? { sids: musicSids } : {}) });
      const how = res.via === 'run' ? 'with RUN' : res.via === 'sys' ? 'with SYS' : res.via === 'monitor' ? 'from the monitor' : '';
      const sids = res.sids?.length ? `, its SIDs ${sidsNamed(res.sids)}` : '';
      setBuild(x => x && { ...x, vice: `VICE started it ${how}${sids}`.trim() });
      toast(`VICE started ${fileName(b.prgPath)} ${how}${b.vsPath ? ', its labels in the monitor' : ''}${sids}`.trim(), 'ok');
    } catch (e) {
      setBuild(x => x && { ...x, vice: `VICE did not start: ${errorText(e)}` });
      toast(`VICE did not start: ${errorText(e)} (Settings → Toolchain)`, 'err');
    }
  };

  /* ---- the debugger: the program in Mimir's 6510 (memory only) or in the whole C64 (Sindri), an instruction at a time ---- */
  const machineKind: AsmMachineKind = asmMachineOf(ui.machines, dir);
  const [dbg, setDbg] = useState<Debugging | null>(null);
  // (set only where dbg is set, never from a render: a render of a store's update before React has taken setDbg's,
  // as setC64's when the whole C64 starts, would put the old value back and a run started at once would stop there)
  const dbgRef = useRef<Debugging | null>(null);
  const [, setTick] = useState(0);
  const [dbgBusy, setDbgBusy] = useState(false);
  /** a run backwards goes on (runBackDbg): the search through the run's past, and that it is to end where the machine
   *  stands (something else was done to it) */
  const [backward, setBackward] = useState(false);
  const backRun = useRef<RunBack | null>(null), backCut = useRef(false);
  // the direction the debugger's row shows (spec 10.7, Framåt och bakåt): in the whole C64, backwards when Backward is
  // picked and while Alt is held
  const asmWhole = dbg?.m instanceof AsmC64;
  const altHeld = useAltHeld(asmWhole);
  const { back: dirPicked, setBack: setDirPicked } = useDebugDir();
  // (and while a run backwards goes on: its Pause in Run back's place)
  const asmBack = asmWhole && (dirPicked || altHeld || backward);
  const asmNeeds = dbg?.m instanceof AsmC64 && !dbg.m.past ? 'It needs the run\'s past kept: Rewind in the C64 screen\'s Views (the icon in its head), with the Timeline on' : '';
  const busyRef = useRef(false), pauseReq = useRef(false), starting = useRef(false);
  // (a Pause, not a breakpoint or the end, stopped the run going on: the line it stands at is lit for a moment)
  const byPause = useRef(false), flashes = usePcFlash();
  const pauseDbg = () => { if (busyRef.current) byPause.current = true; pauseReq.current = true; };
  const [kept, setKept] = useState<AsmRunKept | null>(null);
  useEffect(() => () => { pauseReq.current = true; dropDebugSnaps('asm'); }, []);
  /** VICE's ROMs for the whole C64 (asked for until found; null: there are none), and whether Debug has said that it
   *  runs in memory only without them */
  const roms = useRef<Roms | null | undefined>(undefined), toldNoRoms = useRef(false);
  // Drive 8 (spec 10.7, Disken i station 8, as the re-assembler's debugger has it): the whole C64 has a 1541 with a disk
  // in it when VICE's ROMs have its DOS, so the timeline under its screen has the drive's lanes, the disk map and where
  // the loads went (the Memory lane), and the right-click on it stops on loads
  const mediaRef = useRef(media); mediaRef.current = media;
  /** what was said of the project's disk last (its files and those left out): said again when it changes */
  const toldOwnDisk = useRef('');
  /** the disk drive 8 has as the whole C64 starts: the one mounted in Mimir (the Explorer's Disk, a disk image dropped
   *  on the window or mounted from the file list), else the project's disk, made as Debug starts and written nowhere:
   *  the program as Mimir assembles it and the folder's data files, as Export to a disk image puts them on at first.
   *  A cartridge has all of it: its drive is empty when no disk is mounted */
  const diskForRun = async (c: AsmCheck): Promise<{ bytes: Uint8Array; name: string } | null> => {
    const md = mediaRef.current;
    if (md?.disk) return { bytes: md.disk, name: md.disks[md.diskAt] ?? 'the disk mounted' };
    if (cart) return null;
    // (the files in the order of their paths, read while the disk has room for them: one bigger than its room is not read)
    let room = DISK_ROOM;
    const read: { path: string; bytes: Uint8Array }[] = [], big: { path: string; why: string }[] = [];
    for (const e of [...files].filter(x => asmOnProjectDisk(x.path)).sort((a, b) => a.path.localeCompare(b.path))) {
      if (e.size > room) { big.push({ path: e.path, why: `is ${e.size.toLocaleString('en-US')} bytes, more than the disk has room for` }); continue; }
      const bytes = await diskRead(e.path);
      if (bytes) { read.push({ path: e.path, bytes }); room -= bytes.length; }
    }
    const stem = (main ?? '').replace(/^.*\//, '').replace(/\.[^.]*$/, '') || 'program';
    const r = asmProjectDisk(name, stem, c.asm.prg, read, c), left = [...r.left, ...big];
    const said = `${r.names.join(',')}|${left.map(x => x.path).join(',')}`;
    if (said !== toldOwnDisk.current) {
      toldOwnDisk.current = said;
      const on = `${r.names.slice(0, 6).join(', ')}${r.names.length > 6 ? ', …' : ''}`;
      toast(`Drive 8 has the project's disk: ${r.names.length === 1 ? `${on}, the program` : `${on} (${r.names.length} files): the program and the folder's data files`}, as Export to a disk image puts them on. A disk mounted in Mimir goes in instead (Mount in drive 8 in a disk image's menu in the file list)${left.length ? `. Left out: ${left.slice(0, 3).map(x => `${x.path} (${x.why})`).join(', ')}${left.length > 3 ? `, and ${left.length - 3} more` : ''}` : ''}`, left.length ? 'warn' : 'info');
    }
    return { bytes: r.bytes, name: `${name} (the project's disk)` };
  };
  // the stops on loads (the timeline's right-click): the run's MediaLog has them as they change (a run going on reads
  // them at its next instruction); kept while the project is open, not in it, as the re-assembler's debugger keeps them
  const [loadStops, setLoadStopsState] = useState<readonly LoadStop[]>([]);
  const loadStopsRef = useRef<readonly LoadStop[]>([]);
  const setLoadStops = (next: readonly LoadStop[]) => {
    loadStopsRef.current = next; setLoadStopsState(next);
    const m = dbgRef.current?.m;
    if (m instanceof AsmC64) m.media?.setStops(next);
  };
  const switchLoadStop = (s: LoadStop) => {
    const cur = loadStopsRef.current, on = cur.some(x => sameLoadStop(x, s));
    setLoadStops(on ? cur.filter(x => !sameLoadStop(x, s)) : [...cur, s]);
    toast(on ? `The run no longer stops ${loadStopText(s)}` : `The run stops ${loadStopText(s)}`, 'info');
  };
  const clearLoadStops = () => setLoadStops([]);
  /** the machine set back in time (or to a snapshot, or reset): its stops on loads as they are now, none met; the
   *  disk mounted in Mimir that it has in its drive goes into the Explorer's too */
  const going = useRef(false);
  const mediaIs = (m: AsmC64) => { m.media?.setStops(loadStopsRef.current); m.media?.takeHit(); diskFollows(m); };
  /** the Explorer's disk follows the machine's, when it is one of those mounted */
  const diskFollows = (m: AsmC64) => { const md = mediaRef.current; if (md && m.diskIn && m.diskIn !== md.disk) md.onDiskIs(m.diskIn); };
  // another disk put in while the whole C64 is debugged (the buttons over its screen, the Explorer's, Alt+N, one
  // mounted from the file list) goes into its drive as a hand changes it: the old one out, the drive empty half a
  // second, the new one in; taken out of Mimir, it is taken out of the drive
  useEffect(() => {
    const d = dbgRef.current, m = d?.m, md = mediaRef.current;
    if (!d || !(m instanceof AsmC64) || !md || m.diskIn === md.disk) return;
    m.media?.name(md.disk, md.disks[md.diskAt] ?? null);
    if (!m.changeDisk(md.disk)) { toast('The ROMs have no 1541 DOS ROM, so no disk can go into the C64\'s drive: it is with VICE (Settings → Toolchain)', 'warn'); return; }
    if (!busyRef.current) showPic(m, true);
    setTick(t => t + 1);
  }, [media?.disk]); // eslint-disable-line react-hooks/exhaustive-deps
  // (the picture and the speed of a run are useAsmRun's: nothing of a run before this view is shown in it)
  useEffect(() => { useAsmRun.setState({ pic: null, rate: null, going: false }); }, []);
  /** A frame of a run going on is shown: what shows the machine as it runs is drawn again at most every LIVE_TICK_MS,
   *  the whole view every VIEW_TICK_MS (the picture itself when the VIC has drawn a new one). A stop
   *  draws the view at once, as it changes the view's own state. */
  const runAt = useRef({ live: 0, panel: 0, view: 0 });
  /** (`drew`: this animation frame has a new picture of the C64's. One of the three is drawn in a frame, and what is
   *  due waits up to TICK_WAIT_MS for a frame without a picture: the picture, the debugger's panel and the drive's
   *  code laid out and painted in one frame made it twice as long as a picture's time, and the picture came late) */
  const runShown = (drew: boolean) => {
    const now = performance.now(), at = runAt.current;
    const due = (t: number, every: number) => now - t >= every + (drew ? TICK_WAIT_MS : 0);
    // (the whole view has the panel and the drive's code in it: they start anew from it, half their time apart)
    if (due(at.view, VIEW_TICK_MS)) { at.view = at.live = now; at.panel = now - LIVE_TICK_MS / 2; setTick(t => t + 1); }
    else if (due(at.live, LIVE_TICK_MS)) { at.live = now; if (now - at.panel > LIVE_TICK_MS / 2) at.panel = now - LIVE_TICK_MS / 2; useAsmRun.setState(x => ({ live: x.live + 1 })); }
    else if (due(at.panel, LIVE_TICK_MS)) { at.panel = now; useAsmRun.setState(x => ({ panel: x.panel + 1 })); }
  };
  /** (stopped, `now`: this frame as far as the beam has got; running, the last frame drawn whole, or slower than the
   *  C64, `slow`: the picture as the beam draws it, the frame before after the beam) */
  const showPic = (m: AsmC64, now: boolean, slow = false, frame = false) => { useAsmRun.setState(({ pic: x }) => ({ pic: { p: slow ? m.pictureSoFar() : m.picture(now), n: (x?.n ?? 0) + 1, beam: m.beam(), lines: slow ? m.vicLinesSoFar() : m.vicLines(now), writes: m.vicWrites(now || slow), sprites: slow ? m.vicSpritesSoFar() : m.vicSprites(now), cycles: cyclesFor(m, now || slow), media: m.timeline() }, going: frame })); if (frame) runShown(true); else setTick(t => t + 1); };
  /** a frame of a run backwards' film (RunBack.picture): the picture the run had drawn then, with its raster lines, the
   *  marks of its writes to the VIC and its sprites' boxes, the raster beam at the film's time in it (RunBack.marks), and
   *  the timeline at its time */
  const showFilm = (m: AsmC64, f: BackFrame, k: FilmMarks | null) => { useAsmRun.setState(({ pic: x }) => { const t = m.timeline(); return { pic: { p: { width: VIC_SCREEN.width, height: VIC_SCREEN.height, pixels: f.pixels }, n: (x?.n ?? 0) + 1, beam: k?.beam ?? null, lines: k?.lines ?? [], writes: k?.writes ?? [], sprites: k?.sprites ?? [], cycles: null, media: t ? { ...t, at: f.at } : null }, going: true }; }); runShown(true); };
  /** the speed a run in the C64's time goes at, measured (null: none goes on) */
  const setRate = (rate: number | null) => { if (useAsmRun.getState().rate !== rate) useAsmRun.setState({ rate }); };
  /** an address's file and line, in words (a macro's code: the line of its body, the macro and the line that calls it) */
  const lineText = (c: AsmCheck, a: Addr): string | null => {
    const mc = asmMacroAt(c, a);
    // (a macro of the macro file: its line in the library's file it is from)
    if (mc) { const g = libLines.current.to(mc.file, mc.line); return `${g ? baseName(g.file) : mc.file} line ${g ? g.line : mc.line}, in ${mc.name} (called on ${mc.call.file === mc.file ? '' : `${mc.call.file} `}line ${mc.call.line})`; }
    const l = asmLineAt(c, a); return l ? `${l.file} line ${l.line}` : null;
  };
  /** an address in words, for what the debugger says: its label (else the name a watchpoint that starts there is typed
   *  with: a constant or a .var, as `.var test = $fb`), else its file and line, with the address */
  const placeName = (c: AsmCheck, a: Addr): string => {
    const n = c.check.labels.get(a) ?? watching.current.rows.find(r => r.start === a && /^[A-Za-z_][\w.]*$/.test(r.w.at))?.w.at, l = n ? null : lineText(c, a);
    return n ? `${n} ($${h4(a)})` : l ? `$${h4(a)} (${l})` : `$${h4(a)}`;
  };
  // the breakpoints of each file, as decorations (they move with the lines as the code is edited)
  // (what is said of each, the list of breakpoints' (spec 13.2e): its name, that it is off, its condition; `bpMeta` has
  // it beside each decoration, so that it moves with its line too)
  const bpIds = useRef<Record<string, string[]>>({});
  const bpMeta = useRef<Record<string, (AsmBreakInfo | undefined)[]>>({});
  /** a file's breakpoints as the store keeps them (a file not open in an editor, or one whose model is being made) */
  const bpStored = (p: string): { line: number; info: AsmBreakInfo | undefined }[] => {
    const st = useAssembler.getState(), k = `${dir}|${p}`;
    return (st.bps[k] ?? []).map(line => ({ line, info: st.bpInfo[k]?.[line] }));
  };
  const bpList = (p: string): { line: number; info: AsmBreakInfo | undefined }[] => {
    const m = models.current[p];
    if (!m || m.isDisposed()) return bpStored(p);
    return (bpIds.current[p] ?? []).map((d, i) => ({ line: m.getDecorationRange(d)?.startLineNumber ?? 0, info: bpMeta.current[p]?.[i] })).filter(b => b.line > 0);
  };
  const bpLines = (p: string): number[] => bpList(p).map(b => b.line);
  /** what the margin says of a breakpoint */
  const bpHover = (i: AsmBreakInfo | undefined) => {
    const c = tidyCond({ when: i?.when, every: i?.every });
    return `Breakpoint${i?.name ? ` “${i.name}”` : ''}: ${i?.off ? 'switched off, debugging runs past this line' : `debugging stops before this line runs${c ? `, ${condText(c)}` : ''}`} (a click takes it away; the Breakpoints tab under the code names it, switches it off and gives it a condition)`;
  };
  /** (`infos`: what is said of the lines; missing: as it is said now, or for a model that is being made as the store keeps it) */
  function setBps(p: string, lines: number[], model?: Monaco.editor.ITextModel, infos?: ReadonlyMap<number, AsmBreakInfo | undefined>) {
    const monaco = monacoRef.current, m = model ?? models.current[p];
    if (!monaco || !m) return;
    const said = infos ?? new Map((model ? bpStored(p) : bpList(p)).map(b => [b.line, b.info]));
    const at = [...new Set(lines)].filter(l => l >= 1 && l <= m.getLineCount()).sort((a, b) => a - b);
    bpIds.current[p] = m.deltaDecorations(bpIds.current[p] ?? [], at.map(l => ({
      range: new monaco.Range(l, 1, l, 1),
      options: { glyphMarginClassName: cx('scr-bp', said.get(l)?.off && 'scr-bp-off', (said.get(l)?.when || (said.get(l)?.every ?? 0) > 1) && 'scr-bp-cond'), glyphMarginHoverMessage: { value: bpHover(said.get(l)) }, stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges },
    })));
    bpMeta.current[p] = at.map(l => said.get(l));
    bpChanged();
    useAssembler.getState().setBps(dir, p, at, Object.fromEntries(at.filter(l => said.get(l)).map(l => [l, said.get(l)!])));
  }
  const toggleBp = (p: string, line: number) => {
    const now = bpLines(p);
    setBps(p, now.includes(line) ? now.filter(l => l !== line) : [...now, line]);
    setTick(t => t + 1);
  };
  /** what is said of the breakpoint on a line changed (`change` null: all of it gone) */
  const bpSay = (p: string, line: number, change: Partial<AsmBreakInfo> | null) => {
    const list = bpList(p), said = new Map(list.map(b => [b.line, b.info]));
    if (!said.has(line)) return;
    said.set(line, change ? { ...said.get(line), ...change } : undefined);
    if (models.current[p] && !models.current[p].isDisposed()) setBps(p, list.map(b => b.line), undefined, said);
    else useAssembler.getState().setBps(dir, p, list.map(b => b.line), Object.fromEntries([...said].filter(([, i]) => i).map(([l, i]) => [l, i!])));
    bpChanged();
    setTick(t => t + 1);
  };
  /** every file that has a breakpoint: the ones open in an editor, and the ones the store keeps for when they are (a
   *  file of the folder that is there, or a source outside it that is read when the check asks for it) */
  const pathsNow = useRef(paths); pathsNow.current = paths;
  const bpFiles = (): string[] => [...new Set([...Object.keys(models.current), ...Object.keys(useAssembler.getState().bps).filter(k => k.startsWith(`${dir}|`)).map(k => k.slice(dir.length + 1)).filter(p => pathsNow.current.has(p) || isOutsidePath(p))])];
  /** the breakpoints on lines as the project keeps them: every file's, where they are now with what is said of each */
  const bpKept = (): AsmLineBreakpoint[] => tidyAsmBreakpoints(bpFiles().flatMap(p => bpList(p).map(b => ({ file: p, line: b.line, ...b.info }))));
  /** kept in the project when they are not as it has them (a moment after the last change, or now): not before the
   *  folder's texts are read and have their editors, where the breakpoints are on their lines */
  const bpTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const bpReady = useRef(false); bpReady.current = loaded && state === 'ready';
  const bpFlush = () => {
    clearTimeout(bpTimer.current);
    if (!bpReady.current) return;
    const now = bpKept();
    if (JSON.stringify(now) !== JSON.stringify(infoNow.current.breakpoints ?? [])) onBreakLines(now);
  };
  keys.current.bpFlush = bpFlush;
  keys.current.bpSync = () => { clearTimeout(bpTimer.current); bpTimer.current = setTimeout(() => keys.current.bpFlush(), BM_SYNC_MS); };
  useEffect(() => () => clearTimeout(bpTimer.current), []);
  // (the project's list set back by an undo of something else, or the editors just made: as the breakpoints are)
  useEffect(() => { if (loaded && state === 'ready') keys.current.bpSync(); }, [loaded, state, info.breakpoints]); // eslint-disable-line react-hooks/exhaustive-deps
  /** a breakpoint was set, taken away or said something of: the runs read their stops again, and the project keeps it */
  const bpChanged = () => { bpVer.current++; keys.current.bpSync(); };
  /** the breakpoints of the project: each on its line, with the address of the line in a checked program (null: none) */
  const bpAll = (c: AsmCheck | null): AsmLineBreak[] => bpFiles().flatMap(p => bpList(p).map(b => {
    const at = libLines.current.back(p, b.line) ?? { file: p, line: b.line };
    // (a line of a source that Spindle loads or that is in the cartridge is in the program made of it)
    const addr = (x: AsmCheck) => asmAddrOf(x, at.file, at.line) ?? asmMacroAddrs(x, at.file, at.line)[0] ?? null;
    let a = c ? addr(c) : null;
    if (c && a == null && bundle) for (const x of bundle.current?.parts() ?? []) if ((a = addr(x)) != null) break;
    return { file: p, line: b.line, info: b.info, addr: a };
  }));
  /** the breakpoints' lines in a checked program by address: the line each is on and what is said of it */
  const bpAt = (c: AsmCheck): Map<Addr, { file: string; line: number; info: AsmBreakInfo | undefined }> => {
    const out = new Map<Addr, { file: string; line: number; info: AsmBreakInfo | undefined }>();
    // (a line of a macro's body: in every call of it)
    // (a line of a file of the macro library: the line of the macro file that is built from it)
    // (a file not opened in an editor yet has the ones the store keeps for it)
    for (const p of bpFiles()) for (const bp of bpList(p)) { const b = libLines.current.back(p, bp.line) ?? { file: p, line: bp.line }, here = { file: p, line: bp.line, info: bp.info }; const a = asmAddrOf(c, b.file, b.line); if (a != null) out.set(a, here); for (const m of asmMacroAddrs(c, b.file, b.line)) out.set(m, here); }
    return out;
  };
  /** the addresses a run stops at: the breakpoints' lines in a checked program, without those switched off */
  const bpAddrs = (c: AsmCheck): Set<Addr> => new Set([...bpAt(c)].filter(([, b]) => !b.info?.off).map(([a]) => a));
  /** the breakpoints' conditions ready for a run, by address (the names: the program's own) */
  const bpConds = (c: AsmCheck): Map<Addr, ReadyCond> => {
    const conds: Record<number, BreakCond> = {};
    for (const [a, b] of bpAt(c)) { const k = tidyCond({ when: b.info?.when, every: b.info?.every }); if (k) conds[a] = k; }
    return readyConds(conds, asmDebugNames(c));
  };

  /* ---- bookmarks (as the re-assembler's, on lines): each a decoration that moves with its lines (its area) and its
     mark; where they are now is kept in the project a moment after the code is edited ---- */
  const bookmarks = info.bookmarks ?? NO_BOOKMARKS;
  const bmRef = useRef(bookmarks); bmRef.current = bookmarks;
  /** each bookmark's decorations (the one its lines are, its mark) and the bookmark they were made from */
  const bmDecos = useRef<Record<string, { file: string; ids: string[]; b: AsmBookmark }>>({});
  /** where a bookmark is now: its decoration's lines, else as kept */
  const bmPlace = (id: string): { file: string; line: number; end?: number } | null => {
    const b = bmRef.current[id]; if (!b) return null;
    const d = bmDecos.current[id], m = d ? models.current[d.file] : undefined;
    const r = d && m && !m.isDisposed() && d.file === b.file ? m.getDecorationRange(d.ids[0]) : null;
    if (!r) return { file: b.file, line: b.line, ...(b.end != null ? { end: b.end } : {}) };
    return { file: b.file, line: r.startLineNumber, ...(b.end != null && r.endLineNumber > r.startLineNumber ? { end: r.endLineNumber } : {}) };
  };
  /** a file's bookmark decorations taken away (made again from the lines kept) */
  const dropBmDecos = (p: string) => {
    for (const [id, d] of Object.entries(bmDecos.current)) if (d.file === p) { const m = models.current[p]; if (m && !m.isDisposed()) m.deltaDecorations(d.ids, []); delete bmDecos.current[id]; }
    setTick(t => t + 1);
  };
  useEffect(() => {
    const monaco = monacoRef.current;
    if (state !== 'ready' || !monaco) return;
    for (const [id, d] of Object.entries(bmDecos.current)) {
      const b = bookmarks[id], m = models.current[d.file];
      if (b === d.b && m && !m.isDisposed()) continue;
      if (m && !m.isDisposed()) m.deltaDecorations(d.ids, []);
      delete bmDecos.current[id];
    }
    const never = monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges;
    for (const [id, b] of Object.entries(bookmarks)) {
      const m = models.current[b.file];
      if (bmDecos.current[id] || !m || m.isDisposed()) continue;
      const n = m.getLineCount(), line = Math.min(b.line, n), end = Math.min(Math.max(b.end ?? line, line), n), c = bmColorClass(b.color);
      const tip = `${b.title || asmBookmarkSpan(b)}${b.text ? `\n${b.text.length > 300 ? `${b.text.slice(0, 300)}…` : b.text}` : ''}\n(a click shows it in Bookmarks)`;
      bmDecos.current[id] = { file: b.file, b, ids: m.deltaDecorations([], [
        { range: new monaco.Range(line, 1, end, m.getLineMaxColumn(end)), options: { stickiness: never, isWholeLine: true, ...(end > line ? { className: `asm-bm-area ${c}`, linesDecorationsClassName: `asm-bm-stripe ${c}` } : {}) } },
        { range: new monaco.Range(line, 1, line, m.getLineMaxColumn(line)), options: { stickiness: never, isWholeLine: true, className: `asm-bm-line ${c}`, linesDecorationsClassName: `asm-bm-mark ${c}`, linesDecorationsTooltip: tip,
          overviewRuler: { color: bmHex(b.color), position: monaco.editor.OverviewRulerLane.Left } } },
      ]) };
    }
  }, [state, bookmarks, texts]); // eslint-disable-line react-hooks/exhaustive-deps
  /** the bookmarks that moved with their lines, kept in the project (a moment after the edit, or now) */
  const bmTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const bmFlush = () => {
    clearTimeout(bmTimer.current);
    const moved: Record<string, { line: number; end?: number }> = {};
    for (const [id, b] of Object.entries(bmRef.current)) {
      const p = bmPlace(id);
      if (p && (p.line !== b.line || p.end !== b.end)) moved[id] = { line: p.line, ...(p.end != null ? { end: p.end } : {}) };
    }
    if (Object.keys(moved).length) onBookmarkLines(moved);
  };
  useEffect(() => () => clearTimeout(bmTimer.current), []);
  /** the bookmark whose first line is `line` of `file` now */
  const bookmarkOn = (file: string, line: number): string | null => Object.keys(bmRef.current).find(id => { const p = bmPlace(id); return p?.file === file && p.line === line; }) ?? null;
  /** Ctrl+F2: the editor for the bookmark on the caret's line, else a new one there (a selection of lines: on them) */
  const bookmarkHere = () => {
    const e = act().e, m = e?.getModel(), p = m ? pathOfUri(m.uri) : null, s = e?.getSelection();
    if (!e || !p || !s) { toast('Open a source to bookmark a line in it', 'warn'); return; }
    if (typeof outside[p] === 'string') { toast(`${baseName(p)} is outside the project's folder: bookmarks are on the project's own files`, 'info'); return; }
    const from = s.startLineNumber, to = s.endColumn === 1 && s.endLineNumber > from ? s.endLineNumber - 1 : s.endLineNumber;
    bmFlush();
    onBookmark({ file: p, line: from, end: to > from ? to : null, id: bookmarkOn(p, from) });
  };
  /** a bookmark's line in the editor (`select`: its area's lines selected) */
  const goBookmark = (id: string) => {
    const p = bmPlace(id); if (!p) return;
    if (!paths.has(p.file)) { toast(`${p.file} is not in the project's folder: the bookmark ${asmBookmarkSpan(p)} has no line to go to`, 'warn'); return; }
    openFile(p.file, { line: p.line, keep: true });
  };
  /** Alt+F2 / Alt+Shift+F2: the next / previous bookmark after the caret's line, round to the first / last */
  const jumpBookmark = (dir: 1 | -1) => {
    const all = Object.keys(bmRef.current).map(id => ({ id, p: bmPlace(id)! })).filter(x => x.p && paths.has(x.p.file))
      .sort((a, b) => a.p.file.localeCompare(b.p.file) || a.p.line - b.p.line);
    if (!all.length) { toast('No bookmarks yet: Ctrl+F2 on a line adds one', 'info'); return; }
    const a = act(), e = a.e, m = e?.getModel(), here = m ? pathOfUri(m.uri) : null, line = e?.getPosition()?.lineNumber ?? 0;
    const cmp = (x: { file: string; line: number }) => (here == null ? 1 : x.file.localeCompare(here) || x.line - line);
    const next = dir > 0 ? all.find(x => cmp(x.p) > 0) ?? all[0] : [...all].reverse().find(x => cmp(x.p) < 0) ?? all[all.length - 1];
    // (in the editor used: the split goes to it in its own view)
    if (a.side) showSide(next.p.file, { line: next.p.line }); else openFile(next.p.file, { line: next.p.line, keep: true });
    // (in the file shown, the caret there at once: the next Alt+F2 goes on from it, also before the editor has shown it)
    if (e && m && here === next.p.file) e.setPosition({ lineNumber: Math.min(next.p.line, m.getLineCount()), column: 1 });
    toast(`Bookmark ${asmBookmarkSpan(next.p)}: ${bmRef.current[next.id].title}`, 'info');
  };
  /** a click on a bookmark's mark: its note in the list */
  const bookmarkClicked = (p: string, line: number) => {
    const id = Object.keys(bmRef.current).find(k => { const q = bmPlace(k); return q?.file === p && q.line <= line && line <= (q.end ?? q.line); });
    if (id) onBookmarkSelect(id);
  };
  keys.current.bookmark = bookmarkHere; keys.current.bmJump = jumpBookmark; keys.current.bmClick = bookmarkClicked; keys.current.bmFlush = bmFlush;
  keys.current.bmSync = () => { clearTimeout(bmTimer.current); bmTimer.current = setTimeout(() => keys.current.bmFlush(), BM_SYNC_MS); };
  /** the debugger stopped somewhere: its line shown (in its file; at no line of the sources, the line it is running
   *  for), the C64's picture as it stands; at the end of the run (memory only: the program returned; the whole C64: a
   *  JAM), it is the last run */
  const liveAt = useRef(0);
  /** The machine's memory to the window's Memory and Graphics (each stop; running, a few times a second). As a run
   *  goes on it is given only while one of them can be the tab shown, that is while the Assembler is not: the whole
   *  window is drawn again with it (App reads it), which took two long frames three times a second in a large
   *  project. The tab left for another gives it at once (the effect below). */
  const publishLive = (d: Debugging, running: boolean) => {
    const now = performance.now();
    if (running && now - liveAt.current < 300) return;
    liveAt.current = now;
    if (!running || profShown.current) takeProfile(d, running);
    // (the Assembler is the tab shown: Memory and Graphics, which show the memory, are then not)
    if (running && activeRef.current) return;
    const whole = d.m instanceof AsmC64, mem = d.m instanceof AsmC64 ? d.m.m.ram.slice() : asmMachineMemory(d.m);
    const l = asmLineAt(d.c, d.m.cpu.pc);
    useAsmLink.getState().set({ live: { mem, pc: d.m.cpu.pc, where: l ? `${l.file} line ${l.line}` : null, whole, running, n: (useAsmLink.getState().live?.n ?? 0) + 1 } });
  };
  useEffect(() => { if (!dbg) useAsmLink.getState().set({ live: null }); }, [dbg]);
  useEffect(() => { const d = dbgRef.current; if (!active && d && busyRef.current) { liveAt.current = 0; publishLive(d, true); } }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  /** (`first`: a Debug that begins: the line of the sources' own that the program starts with is shown, also when that is
   *  a macro of a cartridge's, whose code is in the file that Mimir writes) */
  const stopped = (d: Debugging, first = false) => {
    if (dbgRef.current !== d) return;
    frontTo(d);
    // (a watched square of the screen that stopped the run: said where it stands)
    if (d.m instanceof AsmC64) { const sh = d.m.screens.takeHit(); if (sh) d.screenHit = sh; }
    // (a stop on loads met: said, as the re-assembler's debugger says it)
    const loadHit = d.m instanceof AsmC64 ? d.m.media?.takeHit() : null;
    if (loadHit) toast(`Stopped: ${loadHit}`, 'info');
    flashes.clear();
    if (d.m.end) { driveTo.current = null; finishDbg(d); return; }
    // (the drive runs behind the C64: caught up, its CPU stands where it is at the C64's cycle, to be read beside it; at
    // a breakpoint of its own, or after a step of its own, it stands there, and its line of the sources is shown)
    let driveLine: { file: string; line: number } | null = null;
    if (d.m instanceof AsmC64) {
      const dv = d.m.driveCaughtUp(), dh = d.m.driveHit, to = driveTo.current;
      if (to != null) { driveTo.current = null; driveStopsTo(d.m, d.c); }
      if (dv && dh && dh !== driveTold.current) {
        driveTold.current = dh;
        if (!followRef.current) setFollow(true);
        const onLine = lineDrive(d.c).get(dh.pc), mine = (driveAddrsRef.current.includes(dh.pc) || (!!onLine && !onLine.info?.off));
        const where = onLine ? `the breakpoint on ${onLine.file} line ${onLine.line} ($${h4(dh.pc)})` : `its breakpoint at $${h4(dh.pc)}`;
        if (dh.late && dh.step) toast(`The drive ran ${dh.late} cycle${dh.late === 1 ? '' : 's'} more than the one instruction: the C64 was reading or writing the serial bus then, and the past is not kept to set it back before that. With Rewind on (the C64 screen's Views) a step of the drive's is one instruction`, 'warn');
        else if (dh.step) { /* (a step of the drive's: where it stands is seen) */ }
        else if (dh.late) toast(`Stopped: drive 8 passed ${mine ? where : `$${h4(dh.pc)}`} ${dh.late} cycle${dh.late === 1 ? '' : 's'} ago. The C64 was reading or writing the serial bus then, and the past is not kept to set it back before that: with Rewind on (the C64 screen's Views) the drive stops at the instruction itself`, 'warn');
        else if (mine || to !== dh.pc) toast(`Stopped: drive 8 is at ${where}, before the instruction there runs`, 'info');
        if (!dh.late) driveLine = driveLineAt(d.c, dv.cpu.pc, driveBytesAt(d.m, dv.cpu.pc));
      }
    }
    publishLive(d, false);
    setTick(t => t + 1);
    if (d.m instanceof AsmC64) showPic(d.m, true);
    // (stopped by the drive, or a step of its own, at a line of the program's own drive code: that line is shown)
    if (driveLine) { openFile(driveLine.file, { line: driveLine.line, col: 1, soft: true }); return; }
    // (a macro's code: the line of its body; the line that calls it is marked)
    const inMacro = asmMacroAt(d.c, d.m.cpu.pc);
    const l = (first && cart && inMacro?.file === cart.file ? inMacro.call : inMacro) ?? asmLineAt(d.c, d.m.cpu.pc) ?? asmCallSite(d.c, d.m, d.spin?.keptAt);
    // (a line of the macro file Mimir builds goes to the library's file it is from, openFile; one that is from none:
    // the macro file's code, not the list of its macros)
    if (l && info.macros && l.file === info.macros.file && !libLines.current.to(l.file, l.line)) setMacroCode(true);
    if (l) openFile(l.file, { line: l.line, col: 1, soft: true });
  };
  /** the run kept as the last run: how it ended (or where it was stopped), its registers, its screen */
  const keepRun = (d: Debugging) => {
    takeProfile(d, false);
    const r = d.m.result();
    if (d.m instanceof AsmC64) {
      const text = asmC64Text(d.m, a => lineText(d.c, a));
      setKept({ run: r, text, ok: !d.m.end, at: Date.now(), picture: d.m.picture(true), beam: d.m.beam(), lines: d.m.vicLines(true), writes: d.m.vicWrites(true), sprites: d.m.vicSprites(true), cycles: cyclesFor(d.m, true), raster: d.m.rasterTime(a => keptName(runOf(d), a)), rasterOf: runOf(d) });
      return { text, ok: !d.m.end };
    }
    const ok = endedWell(r.end), text = asmEndText(r, a => lineText(d.c, a), a => !!d.c.asm.written[a]);
    setKept({ run: r, text, ok, at: Date.now() });
    return { text, ok };
  };
  /** the profile of the run `d` as it stands (Profile, spec 10.7): by line and routine, for the tab and the heat */
  const takeProfile = (d: Debugging, running: boolean) => {
    const p = d.m.profile;
    if (!p) return;
    const v = { s: asmProfile(d.spin?.program?.(d.c) ?? d.c, p), c: d.c, live: running, seconds: d.m instanceof AsmC64 ? d.m.seconds : null };
    profNow.current = v;
    // (as a run goes on with only the heat on the screen: the heat is drawn in the editors, and not the view with it)
    if (running && !profTab.current) paintHeat(v); else setProf(v);
  };
  /** the Profile tab: the last run's profile, Reset while it is debugged; a line's code from its model (or its text) */
  const profileView = (): AsmProfileView | null => prof && {
    summary: prof.s, live: prof.live, seconds: prof.seconds,
    code: (f, l) => { const m = models.current[f]; return m && !m.isDisposed() && l <= m.getLineCount() ? m.getLineContent(l) : (texts[f] ?? '').split('\n')[l - 1] ?? ''; },
    onReset: dbg ? () => { const d = dbgRef.current; if (!d?.m.profile) return; d.m.profile.reset(); takeProfile(d, busyRef.current); } : null,
  };
  /** the source that has an address of what a run keeps (where its time went, its interrupts, the calls on the stack,
   *  what wrote to the VIC): in a cartridge another bank may be at that address by now */
  const runOf = (d: Debugging): AsmRunOf => ({ c: d.c, ...(d.spin?.keptAt ? { keptAt: d.spin.keptAt } : {}) });
  const keptAt = (r: AsmRunOf, a: Addr): AsmKeptAt => r.keptAt?.(a) ?? { c: r.c, a: a & 0xffff };
  const keptLine = (r: AsmRunOf, a: Addr) => { const k = keptAt(r, a); return k.c ? asmLineAt(k.c, k.a) : null; };
  const keptText = (r: AsmRunOf, a: Addr) => { const k = keptAt(r, a); return k.c ? lineText(k.c, k.a) : null; };
  const keptName = (r: AsmRunOf, a: Addr) => { const k = keptAt(r, a); return k.c?.check.labels.get(k.a) ?? null; };
  /** the raster time for its tab (spec 10.7): the run in the whole C64 as it goes (live while it runs), else the last
   *  one as it was stopped */
  /** a write to the VIC on the C64 screen (spec 10.7): its instruction's place in the sources, and going there */
  const writeLine = (a: Addr) => { const r = dbg?.m instanceof AsmC64 ? runOf(dbg) : kept?.rasterOf; return r ? keptLine(r, a) : null; };
  const writeWhere = (a: Addr) => { const l = writeLine(a); return l ? `${l.file} line ${l.line}` : null; };
  const writeGo = (a: Addr) => {
    const l = writeLine(a);
    if (l && (paths.has(l.file) || l.file in outside || isOutsidePath(l.file))) { openFile(l.file, { line: l.line || 1 }); return; }
    // (the KERNAL's own writes as the C64 starts, code the program copied or made: said, so that the click is answered)
    toast(`The instruction at $${h4(a & 0xffff)} is at no line of the sources${l ? ` (${l.file} is not a file of the project)` : ''}: there is no line to show`, 'info');
  };
  const rasterView = (): AsmRasterView | null => {
    const d = dbg?.m instanceof AsmC64 ? dbg : null;
    const c = d ? runOf(d) : kept?.rasterOf, name = (a: Addr) => (c ? keptName(c, a) : null);
    const summary = d ? (d.m as AsmC64).rasterTime(name) : kept?.raster;
    if (!c || !summary) return null;
    return { summary, live: !!d && dbgBusy, lineOf: a => keptLine(c, a), name };
  };
  const finishDbg = (d: Debugging) => {
    setDbg(null); dbgRef.current = null;
    dropDebugSnaps('asm', d);
    const { text, ok } = keepRun(d);
    ui.set({ outTab: 'run', outFolded: false });
    toast(text, ok ? 'ok' : 'warn');
  };
  // ---- the watchpoints and the watched squares (spec 13.2f and 13.2g, as the re-assembler's debugger has them): the
  // project's (info.watchpoints, info.screenStops), a watchpoint read with the names of the program that is debugged ----
  const infoNow = useRef(info); infoNow.current = info;
  const checkNow = useRef(check); checkNow.current = check;
  const watching = useRef<{ list: readonly AsmWatchpoint[] | null; names: ReadonlyMap<string, number> | null; rows: AsmWatchRow[]; set: WatchSet | null }>({ list: null, names: null, rows: [], set: null });
  /** the watchpoints as they are now: their rows, and ready for a run (made again when the project's change or the
   *  program's names do; what a run saw of one that is gone goes with it) */
  const watchNow = (d: Debugging | null = dbgRef.current) => {
    const list = infoNow.current.watchpoints ?? NO_WATCHPOINTS, names = asmDebugNames(d?.c ?? checkNow.current), w = watching.current;
    if (w.list !== list || w.names !== names) {
      const rows = asmWatchRows(list, names);
      watching.current = { list, names, rows, set: watchSet(asmWatchedStops(rows), names) };
      if (d) keepWatchSeen(d.watch, watching.current.set);
    }
    return watching.current;
  };
  const watchOf = (d: Debugging | null = dbgRef.current): WatchSet | null => watchNow(d).set;
  /** what a condition reads of the machine as it stands */
  const condCtx = (m: ScriptMachine | AsmC64): CondContext => { const c = m.cpu; return { a: c.a, x: c.x, y: c.y, s: c.s, p: c.p, pc: c.pc, peek: a => m.peek(a), raster: m instanceof AsmC64 ? m.m.vic.line : 0, cycle: m instanceof AsmC64 ? m.m.vic.lineCycle : 0 }; };
  /** the first bytes of each watchpoint, as they are now */
  const watchedNow = (d: Debugging) => {
    const out = new Map<Addr, number>();
    for (const r of watchNow(d).rows) if (r.start != null) for (let a = r.start; a < Math.min(r.end, r.start + WATCH_SHOWN); a++) out.set(a, d.m.peek(a));
    return out;
  };
  /** before the run goes on: the registers and the watched bytes as they are, for what changed; no stop is said */
  const before = (d: Debugging) => { d.prev = regsOf(d.m); d.watched = watchedNow(d); d.watchHit = null; d.screenHit = null; };
  /** the access the instruction at the PC makes is kept for the watchpoints (it runs next, without being asked about) */
  const watchArm = (d: Debugging) => {
    const ws = watchOf(d), m = d.m;
    if (ws) watchBefore(ws, d.watch, a => m.peek(a), m.cpu, () => m.cpu.pc, () => condCtx(m), false); else d.watch.pending = null;
  };
  /** one instruction, the watchpoints following it (a change it made is said where the run stands) */
  const stepOne = (d: Debugging) => {
    watchArm(d);
    const m = d.m; m.step();
    const ws = watchOf(d);
    if (ws) { const hit = watchAfter(ws, d.watch, a => m.peek(a), m.at, () => condCtx(m)); if (hit) d.watchHit = hit; }
  };
  /** the squares of the screen the whole C64 watches: the project's. They are the machine's own, put back with it when
   *  it is set back in time: set again then */
  const screensTo = (m: Debugging['m']) => { if (m instanceof AsmC64) m.setScreenStops(infoNow.current.screenStops ?? NO_SQUARES); };
  useEffect(() => { const d = dbgRef.current; if (d) { screensTo(d.m); if (!busyRef.current) setTick(t => t + 1); } }, [dbg, info.screenStops]); // eslint-disable-line react-hooks/exhaustive-deps
  /** counted up when a breakpoint is set, taken away or said something of: a run reads its stops again */
  const bpVer = useRef(0);
  // ---- the drive's code beside the code (spec 10.7, Stationens kod bredvid koden; as the re-assembler's C64 + drive):
  // the 1541's code in a column of its own (ReasmDrive's DriveCode), its breakpoints (on a line of the program's own
  // drive code the line's, else at an address of its memory, the project's driveBreaks), a step of the drive's alone,
  // a run on to one of its instructions, and its RAM written over by hand while the run stands still ----
  const [follow, setFollowNow] = useState<boolean>(() => store.get<boolean>(ASM_FOLLOW_KEY, false) === true);
  const followRef = useRef(follow); followRef.current = follow;
  const setFollow = (on: boolean) => { store.set(ASM_FOLLOW_KEY, on); setFollowNow(on); };
  const driveAddrs = info.driveBreaks ?? NO_DRIVE_BREAKS;
  const driveAddrsRef = useRef(driveAddrs); driveAddrsRef.current = driveAddrs;
  /** the drive's instruction a run goes on to (driveRunTo; null: none), and the stop met that was said */
  const driveTo = useRef<number | null>(null), driveTold = useRef<object | null>(null);
  /** the breakpoints on lines of the program's own drive code, by the address the drive runs each at: a line of a
   *  .pseudopc (.logical) block that runs in the 1541's RAM (made again when a breakpoint or the program changes) */
  const lineDriveMemo = useRef<{ ver: number; c: AsmCheck | null; map: Map<number, { file: string; line: number; info: AsmBreakInfo | undefined }> }>({ ver: -1, c: null, map: new Map() });
  const lineDrive = (c: AsmCheck) => {
    const k = lineDriveMemo.current;
    if (k.ver === bpVer.current && k.c === c) return k.map;
    const map = new Map<number, { file: string; line: number; info: AsmBreakInfo | undefined }>();
    if (c.asm.moved) for (const [a, b] of bpAt(c)) { const r = asmRunOf(c, a); if (r != null && r < DRIVE_RAM_END) map.set(r, b); }
    lineDriveMemo.current = { ver: bpVer.current, c, map };
    return map;
  };
  /** the machine's stops in the drive's code: the breakpoints there that are on, and where a run goes on to */
  const driveStopsTo = (m: Debugging['m'], c: AsmCheck | null = dbgRef.current?.c ?? null) => {
    if (!(m instanceof AsmC64)) return;
    const t = driveTo.current, lines = c ? [...lineDrive(c)].filter(([, b]) => !b.info?.off).map(([r]) => r) : [];
    m.setDriveStops([...driveAddrsRef.current, ...lines, ...(t == null ? [] : [t])]);
  };
  // (one set or taken away while it is debugged is the machine's at once)
  useEffect(() => { const d = dbgRef.current; if (d) driveStopsTo(d.m, d.c); }, [dbg, driveAddrs]); // eslint-disable-line react-hooks/exhaustive-deps
  /** the line of the sources the drive's instruction at `a` is, with these bytes (as the drive's memory has them):
   *  the program's own drive code, on the line of its library file where the macro file has it from */
  const driveLineAt = (c: AsmCheck, a: number, bytes: readonly number[]) => original(asmRunLineAt(c, a, bytes));
  /** the drive's instruction at `a` as its memory has it now: its bytes */
  const driveBytesAt = (m: AsmC64, a: number): number[] => {
    const d = m.m.drive;
    if (!d) return [];
    const op = drivePeek(d, a);
    return Array.from({ length: MODE_LEN[OPC[op].mode] }, (_, i) => drivePeek(d, (a + i) & 0xffff));
  };
  /** a line of the sources as the editor has it now (else as read), for the drive's column */
  const lineNow = (file: string, line: number): string => {
    const m = models.current[file];
    const t = m && !m.isDisposed() && line <= m.getLineCount() ? m.getLineContent(line) : (texts[file] ?? '').split('\n')[line - 1] ?? '';
    return t.replace(/\s+$/, '').replace(/^\s+/, '');
  };
  const driveSource = (a: number, bytes: readonly number[]): DriveSourceLine | null => {
    const c = dbgRef.current?.c, l = c ? driveLineAt(c, a, bytes) : null;
    return l ? { file: l.file, line: l.line, text: lineNow(l.file, l.line) } : null;
  };
  /** a breakpoint in the drive's code at `a` set or taken away: on a line of the program's own drive code the line's
   *  breakpoint (in the editor's margin and the list of breakpoints too), else the project's at the address */
  const driveBreak = (a: number) => {
    // (when nothing is debugged: the program as built, a row of its drive code at the address the line's)
    const d = dbgRef.current, c = d ? d.c : builtRef.current, m = d?.m;
    const onLine = c ? lineDrive(c).get(a & 0xffff) : undefined;
    const src = onLine ?? (c && m instanceof AsmC64 ? driveLineAt(c, a, driveBytesAt(m, a)) : !d ? builtRowAt(a) : null);
    if (src && !driveAddrs.includes(a & 0xffff)) toggleBp(src.file, src.line);
    else {
      const on = driveAddrs.includes(a & 0xffff);
      onInfo(`${on ? 'Remove' : 'Set'} drive breakpoint $${h4(a)}`, { driveBreaks: tidyDriveBreaks(on ? driveAddrs.filter(x => x !== (a & 0xffff)) : [...driveAddrs, a & 0xffff]) });
    }
    if (d) driveStopsTo(d.m, d.c);
  };
  /** what is said of a breakpoint in the drive's code beside its address: the line it is on */
  const driveBreakSaid = (a: number): string | null => {
    const c = dbgRef.current ? dbgRef.current.c : builtRef.current, l = c ? lineDrive(c).get(a) : undefined;
    return l ? `${l.file} line ${l.line}` : null;
  };
  /** on until the drive's CPU gets to the instruction at `a` of its memory (a breakpoint, the C64's or the drive's,
   *  stops it first; Pause too) */
  const driveRunTo = (a: number) => {
    const d = dbgRef.current; if (!d || busyRef.current || !(d.m instanceof AsmC64) || !d.m.m.drive) return;
    driveTo.current = a & 0xffff; driveStopsTo(d.m, d.c);
    go(null, false, false);
  };
  /** a step of the drive's alone: one instruction of the 1541's CPU, the C64 following in time (it runs only as far as
   *  the drive's instruction needs it to) */
  const driveStepDbg = () => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    if (!(d.m instanceof AsmC64) || !d.m.driveStep()) { toast('A step of the drive\'s needs the whole C64 with a 1541 on its bus: Debug in the whole C64, with VICE\'s ROMs and its 1541 DOS ROM (Settings → Toolchain)', 'info'); return; }
    if (!followRef.current) setFollow(true);
    before(d); driveStopsTo(d.m, d.c);
    d.m.runUntil(null, 512);
    stopped(d);
  };
  /** an instruction or bytes typed over the drive's line at `a`, written into its RAM there while the run stands still
   *  (kept for going back in time): null when done, else why not */
  const driveWrite = (a: number, text: string): string | null => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !(m instanceof AsmC64) || !m.m.drive) return 'No 1541 is on the C64\'s serial bus in this run';
    if (busyRef.current) return 'Pause the run first: the drive\'s RAM is written while the run stands still';
    if ((a & 0xffff) >= 0x1800) return `$${h4(a)} is not the drive's RAM ($0000-$07ff): its DOS ROM and its VIAs cannot be written over`;
    const t = text.trim();
    if (!t) return 'Type an instruction (inc $0300) or bytes (ee 00 03)';
    let bytes: number[];
    if (/^(\$?[0-9a-f]{2}([\s,]+|$))+$/i.test(t)) bytes = t.split(/[\s,]+/).filter(Boolean).map(x => parseInt(x.replace(/^\$/, ''), 16));
    else {
      let r;
      try { r = assembleIn(lang, { 'drive.asm': `  ${t}\n` }, 'drive.asm', { names: asmDebugNames(d.c), pc: a & 0xffff }); } catch (e) { return errorText(e); }
      if (r.errors.length) return r.errors[0].msg;
      if (r.min !== (a & 0xffff) || r.max < r.min) return `"${t}" writes no bytes at $${h4(a)}: an instruction (inc $0300) or bytes (ee 00 03)`;
      bytes = Array.from(r.mem.subarray(r.min, r.max + 1));
    }
    if ((a & 0x7ff) + bytes.length > 0x800) return `${bytes.length} bytes from $${h4(a)} go past the end of the drive's RAM ($07ff)`;
    bytes.forEach((b, i) => m.drivePoke(a + i, b));
    toast(`Wrote ${bytes.map(b => h2(b)).join(' ')} at $${h4(a)} in drive 8's RAM: its CPU runs it when it gets there`, 'ok');
    setTick(n => n + 1);
    return null;
  };
  // ---- the drive's code when nothing is debugged (spec 10.7, Stationens kod utan körning): the program's own drive
  // code as it is built, beside the code in the same column, its lines written over in the sources ----
  /** the program as it was checked last when it assembled: while it does not, its drive code is shown as it was then */
  const builtOk = useRef<AsmCheck | null>(null);
  if (check?.ok) builtOk.current = check;
  const builtC = check ? (check.ok ? check : builtOk.current) : null;
  const builtRef = useRef(builtC); builtRef.current = builtC;
  /** its drive code: the .pseudopc blocks that run in the 1541's RAM, a row per statement, on the lines of the sources
   *  they are from (a line of the macro file: the library's) */
  const driveBuilt = useMemo<AsmDriveBlock[]>(() => (builtC ? asmDriveCode(builtC).map(b => ({ ...b, rows: b.rows.map(r => { const g = libLines.current.to(r.file, r.line); return g ? { ...r, file: g.file, line: g.line } : r; }) })) : []), [builtC]);
  const driveBuiltRef = useRef(driveBuilt); driveBuiltRef.current = driveBuilt;
  /** a row of its code at `a` in the drive (the first, when two blocks run there) */
  const builtRowAt = (a: number): AsmDriveRow | null => driveBuiltRef.current.flatMap(b => b.rows).find(r => r.code && r.run === (a & 0xffff)) ?? null;
  /** the dot before a row: on when its line has a breakpoint (or its address one of the project's), switched off */
  const builtBreak = (r: AsmDriveRow) => {
    if (driveAddrs.includes(r.run)) return { on: true, off: false };
    const b = bpList(r.file).find(x => x.line === r.line);
    return { on: !!b, off: !!b?.info?.off };
  };
  const builtRowBreak = (r: AsmDriveRow) => {
    if (driveAddrs.includes(r.run)) onInfo(`Remove drive breakpoint $${h4(r.run)}`, { driveBreaks: tidyDriveBreaks(driveAddrs.filter(x => x !== r.run)) });
    else toggleBp(r.file, r.line);
  };
  /** a line of the sources as the editor has it now, as it is */
  const lineRaw = (file: string, line: number): string => {
    const m = models.current[file];
    return m && !m.isDisposed() && line <= m.getLineCount() ? m.getLineContent(line) : ((texts[file] ?? '').split('\n')[line - 1] ?? '').replace(/\r$/, '');
  };
  /** the statement of a row's line, what its field starts with; null: not written over here (a source outside the
   *  folder or of the library, a line with a block comment in it) */
  const builtStatement = (r: AsmDriveRow): string | null => {
    if (!(r.file in textsRef.current) || !ASM_SOURCE.test(r.file)) return null;
    const s = asmLineStatement(lineRaw(r.file, r.line), lang);
    return s?.stmt ? s.stmt : null;
  };
  /** a statement typed over a row of the program's drive code: its line in the source written so, its label and
   *  comment kept, one step of the editor's undo, when the program assembles with it (bytes typed are written as
   *  .byte). Null when done, else why not (said under the field) */
  const driveEditLine = (r: AsmDriveRow, text: string): string | null => {
    if (dbgRef.current) return 'Stop debugging first: the code cannot change while it is debugged';
    const monaco = monacoRef.current, m = models.current[r.file];
    if (!monaco || !m || m.isDisposed() || !(r.file in textsRef.current)) return `${r.file} is not one of the folder's sources open in the editor`;
    if (r.line > m.getLineCount()) return `${r.file} has no line ${r.line} now`;
    const raw = m.getLineContent(r.line), parts = asmLineStatement(raw, lang);
    if (!parts?.stmt) return `${r.file} line ${r.line} is not a statement to write over here: change it in the editor`;
    let t = text.trim();
    if (!t) return 'Type a statement (inc $0300), data (.byte 1, 2) or bytes (ee 00 03)';
    if (/^(\$?[0-9a-f]{2}([\s,]+|$))+$/i.test(t)) t = `.byte ${t.split(/[\s,]+/).filter(Boolean).map(x => `$${x.replace(/^\$/, '').toLowerCase()}`).join(', ')}`;
    const now = `${parts.lead}${t}${parts.tail}`;
    if (now === raw) return null;
    // (the program assembled with the line so first: what does not assemble is said, and nothing is written)
    const n = blockNow(), all = (n.texts[r.file] ?? '').split('\n');
    if (!main || r.line > all.length) return 'There is no main file to assemble the program from';
    all[r.line - 1] = now + (all[r.line - 1].endsWith('\r') ? '\r' : '');
    let c: AsmCheck;
    try { c = checkAsm({ ...n.vfs, [r.file]: all.join('\n') }, main, lang, { args }); } catch (e) { return errorText(e); }
    if (!c.ok) {
      const p = c.problems.find(x => x.file === r.file && x.line === r.line) ?? c.problems[0];
      return !p ? 'The program does not assemble with it' : p.file === r.file && p.line === r.line ? p.msg : `The program does not assemble with it: ${p.file}${p.line ? ` line ${p.line}` : ''}: ${p.msg}`;
    }
    m.pushStackElement(); m.pushEditOperations([], [{ range: new monaco.Range(r.line, 1, r.line, m.getLineMaxColumn(r.line)), text: now }], () => null); m.pushStackElement();
    const row = asmDriveCode(c).flatMap(b => b.rows).find(x => x.file === r.file && x.line === r.line);
    toast(`Wrote ${r.file} line ${r.line}: ${t}${row ? ` (${row.bytes.slice(0, 8).map(b => h2(b)).join(' ')}${row.bytes.length > 8 ? ' …' : ''} at $${h4(row.run)} in the drive)` : ''}`, 'ok');
    return null;
  };
  /** the list of breakpoints: the row whose condition is asked for (its key), and the times the list was asked for with
   *  its key (Ctrl+Alt+B: its rows take the keyboard) */
  const [condAsk, setCondAsk] = useState<string | null>(null);
  const [breaksAsk, setBreaksAsk] = useState(0);
  const startDebugRef = useRef<(go: boolean, until?: Addr | AsmGoal | null) => Promise<unknown>>(() => Promise.resolve());
  /** (`as`: the machine for this run only, Run in Mimir's C64's; missing: the one Debug is set to run in; `byCart`: it
   *  is started anew because a cartridge was attached to Mimir's C64 or detached, which was said then; `snap`: a
   *  snapshot of the library it goes on from, found to be of this build (debugFromSnap): the whole C64 as it has it) */
  const startDebug = async (andGo = false, goal: Addr | AsmGoal | null = null, as?: AsmMachineKind, byCart = false, snap?: { name: string; fit: AsmSnapshotStart; spin?: PartsDebug }) => {
    if (dbgRef.current || building.current || starting.current) return;
    // (a new run goes forwards: it has no past to go back in yet)
    useDebugDir.getState().setBack(false);
    const until = goal != null && typeof goal === 'object' ? goal.addr : goal;
    if (!check) { toast('There is no main file to debug: + makes a source', 'warn'); return; }
    if (!check.ok) { const p = check.problems[0]; toast(`The program does not assemble in Mimir${p ? `: ${p.file}${p.line ? ` line ${p.line}` : ''}: ${p.msg}` : ''}`, 'warn'); if (p?.file && p.line) openFile(p.file, { line: p.line }); return; }
    if (check.cpus.length) { toast(`The program is written for the ${check.cpus.join(' and ')} (.cpu): Mimir's debugger runs a 6510, as the C64 has`, 'warn'); return; }
    let m: ScriptMachine | AsmC64;
    let c = check;
    // (a program that Spindle loads runs from its disk, and one in a cartridge from that: in the whole C64)
    const spun = !!bundle && !snap;
    let spin: PartsDebug | null = snap?.spin ?? null;
    if (spin) c = spin.check;
    let kind = spun ? 'c64' : as ?? machineKind;
    // (a cartridge attached to Mimir's C64, spec 13.2h: the whole C64 is switched on with it in its port and the
    // program in memory, and starts from the cartridge's reset; nothing is typed)
    let attach: AttachedCart | null = null;
    if (kind === 'c64') {
      starting.current = true;
      // (asked again while there are none: VICE may have been set in Settings since; main keeps them per VICE path)
      try { if (!roms.current) roms.current = (await kr?.c64Roms().catch(() => null)) ?? null; } finally { starting.current = false; }
      // no VICE: memory only, said once (the note under the toolbar says it while it runs)
      if (spun && cart && !roms.current) { toast('VICE\'s ROMs were not found, and a cartridge is run in the whole C64: set VICE in Settings → Toolchain to run it in Mimir\'s C64', 'warn'); return; }
      if (spun && !cart && !roms.current?.drive) { toast(`${roms.current ? 'The ROMs have no 1541 DOS ROM' : 'VICE\'s ROMs were not found'}, and Spindle loads the program from a disk: set VICE in Settings → Toolchain to run it in Mimir's C64`, 'warn'); return; }
      if (!roms.current) {
        kind = 'memory';
        if (!toldNoRoms.current) { toldNoRoms.current = true; toast('VICE\'s ROMs were not found, so Debug runs in Mimir\'s 6510, memory only: set VICE in Settings → Toolchain for the whole C64', 'warn'); }
      }
    }
    // (drive 8's disk, when the ROMs have the 1541's DOS: the one mounted in Mimir, else the project's)
    let inDrive: { bytes: Uint8Array; name: string } | null = null;
    if (spun) {
      starting.current = true;
      try {
        spin = await bundle!.current!.forDebug();
        if (!spin) return;
        c = spin.check;
      } catch (e) { toast(`${cart ? 'The cartridge' : 'The Spindle disk'} is not made: ${errorText(e)}`, 'err'); return; } finally { starting.current = false; }
      if (dbgRef.current) return;
    }
    if (spin?.disk) inDrive = { bytes: spin.disk, name: `${name} (Spindle)` };
    else if (kind === 'c64' && roms.current?.drive) {
      starting.current = true;
      try { inDrive = await diskForRun(c); } catch (e) { toast(`Drive 8 is left empty: the project's disk was not made (${errorText(e)})`, 'warn'); } finally { starting.current = false; }
      if (dbgRef.current) return;
    }
    if (kind === 'c64') {
      try {
        // started as from READY (RUN or SYS typed), stopped at its first instruction; the screen beside the code shows it
        // (a snapshot has no cartridge in it to go on in: one attached is left out of its C64)
        attach = snap || spun ? null : useC64Cart.getState().cart;
        if (spun && useC64Cart.getState().cart) toast(`${useC64Cart.getState().cart!.text} is not in this C64: ${cart ? 'the project\'s own cartridge is' : 'Spindle\'s disk is started from READY without it'}`, 'info');
        const whole = m = spun ? spin!.machine(c, { roms: roms.current!, sids: pickedSids(useScripts.getState().c64.sids), disk: inDrive?.bytes ?? null }) : new AsmC64(c, { roms: roms.current!, disk: inDrive?.bytes ?? null, sids: pickedSids(useScripts.getState().c64.sids), ...(snap ? { resume: snap.fit.resume, sid: snap.fit.sid, picture: snap.fit.picture } : attach ? { cart: attachedCartFor(attach, c.asm.written) } : {}) });
        // (the disk's name, for the timeline and the disk map; the stops on loads; a run set back in time that goes on
        // puts in the disks that were put in, and the Explorer follows)
        whole.media?.name(inDrive?.bytes ?? null, inDrive?.name ?? null);
        whole.media?.setStops(loadStopsRef.current);
        whole.onRedo = i => { if (!going.current && i.kind === 'disk') diskFollows(whole); };
        if (whole.cartStart === 'stuck') toast(`${whole.attached} did not get to READY (Mimir tried ${CART_KEYS_TRIED.join(', ')} in its start): the C64 runs from the cartridge's reset with the program in memory, and nothing is typed. The program is started from the cartridge, or from READY with SYS${c.entry}`, 'warn');
        else if (whole.cartStart === 'own' && !byCart) toast(`${whole.attached} is attached with the start left to it: the C64 ${whole.atReady ? 'started with it in its expansion port and stands at READY (the cartridge does not take the reset)' : 'starts from the cartridge\'s reset'}, the program in memory and nothing typed. The program is started from the cartridge, or from READY with SYS${c.entry}; Start the program at READY and Detach are in the cartridge's menu in the C64 screen's head`, 'info');
        // the run's past kept (Rewind and the Timeline on in the screen's Views), for the steps back and a click in the timeline;
        // a run that is a new one from where it was set back ends the timeline there at once
        // (while a run backwards goes on: it ends where the machine stands)
        whole.onNewRun = () => { if (backRun.current) backCut.current = true; queueMicrotask(() => { if (dbgRef.current?.m === whole) showPic(whole, !busyRef.current); }); };
        whole.keepPast(useScripts.getState().c64.back && useScripts.getState().c64.loads);
        if (snap) {
          const l = asmLineAt(c, snap.fit.pc), held = useC64Cart.getState().cart;
          toast(`Debugging from ${snap.name}: the C64 as the snapshot has it, at $${h4(snap.fit.pc)}${l ? `, ${l.file} line ${l.line}` : ''}${inDrive ? `, the disk in a drive just switched on${spin ? ' (a snapshot has no drive in it, so Spindle\'s loader cannot bring the next load from here)' : ''}` : ''}${held ? `; ${held.text} is not in its C64 (a snapshot has no cartridge in it)` : ''}`, 'info');
        }
        setC64({ open: true });
      } catch (e) { toast(errorText(e), 'err'); return; }
    } else {
      // (its screen as the C64's when the program is started from READY, as in the whole C64)
      try { m = asmMachine(c, lang, runScreenSize(), undefined, true); } catch (e) { toast(errorText(e), 'err'); return; }
      // (where the time goes: counted at each address, the Profile tab's)
      m.profile = new Profile();
    }
    // (the trace of the last instructions and what ran: a script reads them, debug.live)
    m.cover ??= new Uint16Array(c.asm.written.length);
    m.trace ??= new RunTrace();
    const d: Debugging = { m, c, prev: null, attach, ...(spin ? { spin: { ...spin, fronts: new Map() } } : {}), ...(snap ? { snap: snap.name } : {}), hits: new Map(), watch: newWatchState(), watchHit: null, screenHit: null, watched: null };
    screensTo(m);
    driveTo.current = null; driveTold.current = null; driveStopsTo(m, c);
    setDbg(d); dbgRef.current = d;
    setHeatHidden(false);
    stopped(d, true);
    // (Spindle's disk, a cartridge: on to the program's start, or the line asked for, when what brings it has brought it)
    if (spun && !andGo) {
      const of = partOf(d, goal), there = until != null ? () => m.cpu.pc === until && here(d, until, of) : () => spin!.atStart(m as AsmC64);
      if (!there()) go(there);
    }
    else if (until != null && m.cpu.pc !== until) go(x => x.cpu.pc === until);
    else if (andGo) go(null, false, m instanceof AsmC64);
  };
  /** Debug from a snapshot of the library (spec 10.7, Debug från en snapshot i biblioteket): the whole C64 as the
   *  snapshot has it, with the sources' lines, names and breakpoints, when it was taken of the program they build now
   *  (asmSnapshotStart: its note's build, else its memory); it takes the place of the Debug going on (App asked about
   *  that Debug's snapshots first). Nothing changes when it cannot: the toast says why. */
  const debugFromSnap = async (s: { vsf: Uint8Array; name: string }) => {
    if (building.current || starting.current) return;
    if (!check?.ok) { toast(`${s.name} cannot be debugged now: the program does not assemble in Mimir`, 'warn'); return; }
    if (check.cpus.length) { toast(`The program is written for the ${check.cpus.join(' and ')} (.cpu): Mimir's debugger runs a 6510, as the C64 has`, 'warn'); return; }
    if (cart) { toast(`${s.name} is a snapshot, and one has no cartridge in it: a project that is a cartridge is debugged from the cartridge's start (Snapshots, beside Stop, sets a Debug that is on back)`, 'warn'); return; }
    let spin: PartsDebug | null = null;
    if (spindle) { starting.current = true; try { spin = await spinRef.current!.forDebug(); } catch (e) { toast(`The Spindle disk is not made: ${errorText(e)}`, 'err'); } finally { starting.current = false; } if (!spin) return; }
    const fit = asmSnapshotStart(spin?.check ?? check, s.vsf);
    if ('problem' in fit) { toast(`${s.name} cannot be debugged in the Assembler: ${fit.problem.replace(/^./, x => x.toLowerCase())}`, 'warn'); return; }
    starting.current = true;
    try { if (!roms.current) roms.current = (await kr?.c64Roms().catch(() => null)) ?? null; } finally { starting.current = false; }
    if (!roms.current) { toast(`${s.name} is a snapshot of the whole C64: Debug from it needs VICE's ROMs (set VICE in Settings → Toolchain)`, 'warn'); return; }
    if (dbgRef.current) stopDbg(true);
    await startDebug(false, null, 'c64', false, { name: s.name, fit, ...(spin ? { spin } : {}) });
  };
  /** the program's code at `pc` is there: always, but for Spindle's and a cartridge's, whose parts are at the same
   *  addresses before and after it (the loader wrote there, and the bytes around are those the sources make) */
  const here = (d: Debugging, pc: Addr, c: AsmCheck = d.c): boolean => !d.spin || !(d.m instanceof AsmC64) || d.spin.isHere(c, d.m, pc, !!d.snap);
  /** the program the line asked for is in: of several sources at one address the one that has it */
  const partOf = (d: Debugging, g: Addr | AsmGoal | null): AsmCheck => {
    if (!d.spin || g == null || typeof g !== 'object') return d.c;
    const at = libLines.current.back(g.file, g.line) ?? g;
    return d.spin.all.find(x => asmAddrOf(x, at.file, at.line) === g.addr || asmMacroAddrs(x, at.file, at.line).includes(g.addr)) ?? d.c;
  };
  /** the lines and names of the part that is in memory where the CPU stands, when several share the memory (Spindle, a cartridge) */
  const frontTo = (d: Debugging) => {
    const s = d.spin; if (!s || s.all.length < 2 || !(d.m instanceof AsmC64)) return;
    const f = s.front(d.m); if (!f) return;
    let c = s.fronts.get(f);
    if (!c) s.fronts.set(f, c = spindleCheck(s.all[0], s.all.slice(1), f));
    // (the machine of a cartridge knows each bank's bytes by themselves)
    if (c !== d.c) { d.c = c; if (!s.keptAt) d.m.isRunning(c); }
  };
  /** the breakpoint that stops a run where the CPU stands, with its condition: of any of its sources, when it is the
   *  one that is there */
  const breaksOf = (d: Debugging) => {
    const all = (d.spin?.all ?? [d.c]).map(c => ({ c, bps: bpAddrs(c), conds: bpConds(c) })).filter(x => x.bps.size);
    return (): { at: Addr; cond: ReadyCond | undefined } | null => { const at = d.m.cpu.pc; for (const x of all) if (x.bps.has(at) && here(d, at, x.c)) return { at, cond: x.conds.get(at) }; return null; };
  };
  /** on until `stop` holds, a breakpoint's line is next, or the run ends; in parts, so the window keeps drawing (the
   *  whole C64 with `live`: in the C64's time at the CPU speed picked in its screen's head, slower than it, its own or
   *  Turbo, which can be changed as it goes; its picture drawn each animation frame) */
  const go = (stop: ((m: Pick<ScriptMachine, 'cpu'>) => boolean) | null, keepPrev = false, live = false) => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    const mach = d.m, peek = (a: Addr) => mach.peek(a), ctx = () => condCtx(mach), by = () => mach.cpu.pc;
    // (a square's stop met before, by a Step: not this run's; nor a stop on loads)
    if (mach instanceof AsmC64) { mach.screens.takeHit(); mach.media?.takeHit(); }
    /** the run's stops as they are now, asked for as each part starts: a breakpoint or a watchpoint set, switched off
     *  or taken away while it runs is the next part's. A breakpoint stops when its condition holds, every n-th time
     *  (the times are counted); a watchpoint after the instruction that changed it (or wrote it, with a condition),
     *  else before the one that is about to read or write it; a watched square after the instruction that met it */
    let made: { ver: number; ws: WatchSet | null; sw: unknown; ml: unknown; fn: (m: Pick<ScriptMachine, 'cpu'>) => boolean } | null = null;
    const stops = () => {
      const ws = watchOf(d), sw = mach instanceof AsmC64 && mach.screens.stopping ? mach.screens : null;
      // (the stops on loads, the timeline's: one met stops the run after the instruction that met it)
      const ml = mach instanceof AsmC64 && mach.media?.stopping ? mach.media : null;
      if (made && made.ver === bpVer.current && made.ws === ws && made.sw === sw && made.ml === ml) return made.fn;
      // (the breakpoints on lines of the drive's code are the drive's stops: set again with them)
      if (made?.ver !== bpVer.current) driveStopsTo(mach, d.c);
      const breakAt = breaksOf(d);
      const atBreak = () => { const b = breakAt(); return !!b && condStops(b.cond, ctx(), d.hits, b.at); };
      const fn = !ws && !sw && !ml ? (m: Pick<ScriptMachine, 'cpu'>) => (stop ? stop(m) : false) || atBreak() : (m: Pick<ScriptMachine, 'cpu'>) => {
        if (ws) { const post = watchAfter(ws, d.watch, peek, mach.at, ctx); if (post) { d.watchHit = post; return true; } }
        if ((stop ? stop(m) : false) || atBreak()) return true;
        if (ws) { const pre = watchBefore(ws, d.watch, peek, m.cpu, by, ctx); if (pre) { d.watchHit = pre; return true; } }
        return (sw != null && sw.hit != null) || (ml != null && ml.hit != null);
      };
      made = { ver: bpVer.current, ws, sw, ml, fn };
      return fn;
    };
    if (!keepPrev) before(d);
    // (the instruction the run stands at runs first, without being asked about: the watchpoints are told of it)
    watchArm(d);
    pauseReq.current = false; byPause.current = false; busyRef.current = true; setDbgBusy(true);
    const c64m = d.m instanceof AsmC64 ? d.m : null;
    // (the whole C64's sound, heard as it runs on in its time)
    const snd = c64m && live ? soundRun(c64m) : null;
    const done = () => {
      snd?.end();
      busyRef.current = false; setDbgBusy(false); setRate(null); stopped(d);
      if (byPause.current) { byPause.current = false; if (dbgRef.current === d && !d.m.end) flashes.flash(d.m.cpu.pc); }
    };
    if (c64m && live) {
      const pace = new C64Pace(performance.now());
      // (the VIC's frames drawn when the picture was shown last: the C64 makes 50 pictures a second, and a display of
      // 120 Hz has an animation frame more than twice as often. The picture is shown when there is a new one)
      let shownAt = -1;
      const frame = (t: number) => {
        if (dbgRef.current !== d) { snd?.end(); setRate(null); return; }
        if (pauseReq.current) { done(); return; }
        // the C64's time since the last frame at the speed picked (C64Pace: at most three of its frames' time is made
        // up for, so a window that was busy does not race on; Turbo: as many frames as the animation frame has time for)
        const speed = useScripts.getState().c64.speed;
        const r = pace.frame(c64m, t, speed, stops(), () => performance.now());
        snd?.frame(speed);
        // (slower than the C64: the picture as the beam makes it, each animation frame)
        const slow = speed !== C64_TURBO && speed < 1;
        if (slow || c64m.framesDrawn !== shownAt) { shownAt = c64m.framesDrawn; showPic(c64m, false, slow, true); } else runShown(false);
        setRate(pace.rate); publishLive(d, true);
        if (r === 'more') { requestAnimationFrame(frame); return; }
        done();
      };
      requestAnimationFrame(frame);
      return;
    }
    const part = () => {
      if (dbgRef.current !== d) return;
      const r = pauseReq.current ? 'stopped' : d.m.runUntil(stops(), DEBUG_SLICE);
      if (r === 'more') { if (c64m) showPic(c64m, false); setTick(t => t + 1); publishLive(d, true); setTimeout(part, 0); return; }
      done();
    };
    setTimeout(part, 0);
  };
  const stepDbg = () => {
    const d = dbgRef.current; if (!d) { void startDebug(); return; }
    if (busyRef.current) return;
    before(d); stepOne(d);
    if (!through(d)) stopped(d);
  };
  /** in the code between two sources (a cartridge's other bank is called through it): on until it is through it, as part
   *  of the step that went in (an interrupt that comes meanwhile runs by itself); false: it is not in any */
  const through = (d: Debugging): boolean => {
    const m = d.m, t = d.spin?.between;
    if (!t || !(m instanceof AsmC64) || m.end || !t(m.cpu.pc) || d.watchHit || m.screens.hit != null || m.driveHit) return false;
    const n = m.serving;
    go(() => !t(m.cpu.pc) && m.serving <= n, true);
    return true;
  };
  const overDbg = () => {
    const d = dbgRef.current; if (!d) { void startDebug(); return; }
    if (busyRef.current) return;
    const m = d.m;
    if (m.peek(m.cpu.pc) !== 0x20) {
      // in a macro's code: on to the end of the call (back after the line that calls it), routines it calls run in it
      const mc = asmMacroAt(d.c, m.cpu.pc);
      if (!mc) {
        // at the branch or JMP that closes a loop (back to it or before it): the loop run to its end as a JSR's routine
        // is, on until the PC has left it (asmLoopClosedAt); the routines it calls and interrupts run as they are, a
        // breakpoint stops it. Anything else is a step
        const loop = asmLoopClosedAt(a => m.peek(a), m.cpu.pc);
        if (loop) go(asmLoopLeft(loop, m.cpu.s)); else stepDbg();
        return;
      }
      const s0 = m.cpu.s, inCall = (a: Addr) => { const l = asmLineAt(d.c, a); return !!l && l.file === mc.call.file && l.line === mc.call.line && !!asmMacroAt(d.c, a); };
      go(x => !inCall(x.cpu.pc) && x.cpu.s >= s0);
      return;
    }
    const s0 = m.cpu.s, back = (m.cpu.pc + 3) & 0xffff;
    before(d); stepOne(d);
    // (ended, back already, or a watchpoint or a watched square stopped it in the JSR itself)
    if (m.end || (m.cpu.s === s0 && m.cpu.pc === back) || d.watchHit || (m instanceof AsmC64 && (m.screens.hit != null || m.driveHit))) { stopped(d); return; }
    go(x => x.cpu.s === s0 && x.cpu.pc === back, true);
  };
  const outDbg = () => { const d = dbgRef.current; if (!d || busyRef.current) return; const s0 = d.m.cpu.s, m = d.m, t = d.spin?.between;
    if (!t || !(m instanceof AsmC64)) { go(x => x.cpu.lastOp === 0x60 && x.cpu.s > s0); return; }
    // (it returns to the code between the sources: on, to the one that called)
    const n = m.serving; let back = false;
    go(x => (back ||= x.cpu.lastOp === 0x60 && x.cpu.s > s0) && !t(x.cpu.pc) && m.serving <= n);
  };
  // Going back in time (spec 10.7, as the re-assembler's debugger): the whole C64's past is kept while the C64 screen's
  // Rewind and Loads are on; a click in the timeline under the screen sets the machine back to that time, and Back,
  // Back over and Back out step back in it.
  const backOn = c64.back && c64.loads;
  useEffect(() => {
    const m = dbgRef.current?.m;
    if (!(m instanceof AsmC64) || !!m.past === backOn) return;
    m.keepPast(backOn);
    showPic(m, !busyRef.current);
  }, [backOn, dbg]); // eslint-disable-line react-hooks/exhaustive-deps
  // The C64 screen's Cycles view turned on or off: the machine keeps each cycle of the run while it is on (showPic
  // tells it), from the next instruction on, and the picture is shown anew with them or without.
  useEffect(() => {
    const m = dbgRef.current?.m;
    if (m instanceof AsmC64 && m.cyclesOn !== c64.cycles) showPic(m, !busyRef.current);
  }, [c64.cycles, dbg]); // eslint-disable-line react-hooks/exhaustive-deps
  const goToTime = (cycles: number) => {
    const d = dbgRef.current, m = d?.m;
    // (not while a run backwards looks through the past: Pause first)
    if (!d || !(m instanceof AsmC64) || !m.past || backRun.current) return;
    const running = busyRef.current;
    if (!running) before(d);
    let at: number | null;
    going.current = true;
    try { at = m.goTo(cycles); } finally { going.current = false; }
    screensTo(m); m.screens.takeHit(); mediaIs(m);
    if (at != null && at > cycles + PAL_CLOCK / 4) toast(`The C64 is back at ${secondsText(at)}, the earliest time kept: the older ones were let go for the memory they took`, 'info');
    if (running) { showPic(m, false); return; }
    stopped(d);
  };
  /** a step back (so many instructions), back over or back out: done, or why it was not */
  const goBack = (how: 'step' | 'over' | 'out', steps = 1): string | void => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !m || busyRef.current) return;
    if (!(m instanceof AsmC64)) return 'Going back needs the whole C64 (Runs in: Whole C64): this run is in memory only';
    if (!m.past) return 'Going back needs the run\'s past kept: Rewind in the C64 screen\'s Views (the icon in its head) or in the right-click menu of the timeline under it, with the Timeline on';
    if (how === 'out' && m.calledAt == null) return 'Nothing to go back out of: the run is in no routine that a JSR called or an interrupt started';
    if (how === 'out' ? !m.canOutBack : !m.canStepBack) return how === 'out' ? 'The routine was called before the earliest time the run\'s past is kept from' : 'No further back: this is the earliest the run\'s past is kept from';
    before(d);
    going.current = true;
    try { if (how === 'step') m.stepBack(steps); else if (how === 'over') m.overBack(); else m.outBack(); } finally { going.current = false; }
    screensTo(m); m.screens.takeHit(); mediaIs(m);
    stopped(d);
  };
  const sayBack = (how: 'step' | 'over' | 'out') => { const why = goBack(how); if (why) toast(why, 'info'); };
  /** Back (Alt+F8): the whole C64 as it was before the instruction it ran last; Back over (Alt+F6): a step back, and
   *  over the whole routine or interrupt whose RTS or RTI it goes back over; Back out (Alt+Shift+F6): to before the
   *  call of the routine the PC is in. With Backward picked in the row F8, F6 and Shift+F6 are these (spec 10.7,
   *  Framåt och bakåt) */
  const backDbg = () => sayBack('step'), backOverDbg = () => sayBack('over'), backOutDbg = () => sayBack('out');
  // Run back (spec 10.7, Körning baklänges, as the re-assembler's debugger has it): Continue with the time going the
  // other way. The search through the run's past (core run-back.ts) puts the machine back a part at a time and runs
  // each part again, the breakpoints asked after each instruction as Continue asks them (the addresses of the lines
  // that have one: the Assembler's breakpoints have no conditions), and stops at the last one before where the run
  // stood; with none on the way, at the earliest time the run's past is kept from. It goes on a part at a time, the
  // window drawing between them; the C64's screen shows the run's pictures the last first, at the CPU speed picked in
  // its head, and Pause stops it where the picture stands.
  /** the keys held in the C64 are let go where the run stands, before the machine is set back from there (Ctrl and
   *  Alt of Ctrl+Alt+Enter typed with its screen in focus): their release is not given to a machine set back, which
   *  would let go of what is recorded after where it stands */
  const keysUp = (m: AsmC64) => { if (m.past && !m.past.back) m.setKeys([]); };
  const runBackDbg = () => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !m || busyRef.current) return;
    const why = !(m instanceof AsmC64) ? 'Running backwards needs the whole C64 (Runs in: Whole C64): this run is in memory only'
      : !m.past ? 'Running backwards needs the run\'s past kept: Rewind in the C64 screen\'s Views (the icon in its head) or in the right-click menu of the timeline under it, with the Timeline on'
        : !m.canStepBack ? 'No further back: this is the earliest the run\'s past is kept from' : null;
    if (why || !(m instanceof AsmC64)) { if (why) toast(why, 'info'); return; }
    before(d);
    keysUp(m);
    // (the debugger's own counts and what it saw of the watchpoints go back with the run)
    const search = new RunBack(m, d);
    /** the stops as they are now: a breakpoint or a watchpoint set, switched off or taken away while it runs is the
     *  next part's */
    let made: { ver: number; at: ReturnType<typeof breaksOf> } | null = null;
    const stops = (): BackStops => {
      if (!made || made.ver !== bpVer.current) made = { ver: bpVer.current, at: breaksOf(d) };
      return {
        breakAt: made.at,
        watch: watchOf(d), by: () => m.cpu.pc, ctx: () => condCtx(m),
        drive: m.m.drive ? [...driveAddrsRef.current, ...[...lineDrive(d.c)].filter(([, b]) => !b.info?.off).map(([r]) => r)] : [],
        // (the watched squares are the machine's own, put back with it; so are the stops on loads)
        ready: () => { m.media?.setStops(loadStopsRef.current); screensTo(m); },
      };
    };
    pauseReq.current = false; busyRef.current = true; setDbgBusy(true); setBackward(true);
    backRun.current = search; backCut.current = false;
    const ended = (e: BackEnd) => {
      backRun.current = null; busyRef.current = false; setDbgBusy(false); setBackward(false);
      screensTo(m); m.screens.takeHit(); mediaIs(m);
      const now = secondsText(m.cycles), by = `${e.steps.toLocaleString('en-US')} instruction${e.steps === 1 ? '' : 's'}`;
      if (e.why === 'watch') { d.watchHit = e.hit; toast(`Ran back ${by} to ${now}: the watchpoint on ${placeName(d.c, e.hit.addr)}, ${e.hit.after ? 'after' : 'before'} the instruction that ${e.hit.how === 'read' ? 'reads' : e.hit.after ? 'wrote' : 'writes'} it`, 'info'); }
      else if (e.why === 'screen') { d.screenHit = e.hit; toast(`Ran back ${by} to ${now}: ${screenHitText(e.hit, a => placeName(d.c, a))}`, 'info'); }
      if (e.why === 'break') toast(`Ran back ${by} to ${now}: the breakpoint on ${lineText(d.c, e.at) ?? `$${h4(e.at)}`}`, 'info');
      else if (e.why === 'drive' && !e.held) toast(`Ran back ${by} to ${now}: drive 8 came to its breakpoint at $${h4(e.pc)}${driveBreakSaid(e.pc) ? ` (${driveBreakSaid(e.pc)})` : ''} in the C64's next instruction`, 'info');
      else if (e.why === 'start') toast(e.steps ? `Ran back to ${now}, the earliest time the run's past is kept from: no breakpoint stopped it on the way` : 'No further back: this is the earliest the run\'s past is kept from', 'info');
      else if (e.why === 'paused') toast(`Paused at ${now}, ${by} back: no breakpoint stopped the run backwards on the way`, 'info');
      else if (e.why === 'cut') toast(`Run back stopped at ${now}, ${by} back: something else was done to the C64`, 'info');
      stopped(d);
      if (e.why === 'paused' && dbgRef.current === d) flashes.flash(m.cpu.pc);
    };
    // What the screen shows meanwhile is the search's film (RunBack.picture): the frames the run drew, the last first.
    // It goes at the CPU speed picked in the screen's head, as Continue does: the search is let on only as far as the
    // film has the C64's time to show (Turbo, and while there is no film yet: as fast as it can).
    let last = performance.now(), owed = 0, pausing = false;
    const part = (t: number) => {
      if (dbgRef.current !== d) { backRun.current = null; setBackward(false); return; }
      let e: BackEnd | null = null;
      try {
        const speed = useScripts.getState().c64.speed, dt = Math.max(0, Math.min(60, t - last)), until = performance.now() + 12;
        last = t;
        const at0 = search.showing, paced = speed !== C64_TURBO && at0 != null && !pausing;
        owed = paced ? Math.min(owed + dt * speed * PAL_CLOCK / 1000, PAL_CLOCK / 10) : 0;
        if (backCut.current) e = search.cut();
        // (a Pause: the machine is run to the frame shown, in parts as the search)
        else if (pauseReq.current && !pausing) { pausing = true; e = search.pause(false); }
        // (a film that begins in this part is not run on in it: the search went on as fast as it could for the rest of the
        // animation frame's time, and the film's first frames were passed unseen. The next one goes on at the speed picked)
        else if (!paced || owed > 0) e = search.step(stops(), () => performance.now() < until && (paced ? at0 - (search.showing ?? at0) < owed : speed === C64_TURBO || pausing || search.showing == null));
        if (paced && !e) owed -= Math.max(0, at0 - (search.showing ?? at0));
      } catch (err) {
        backRun.current = null; busyRef.current = false; setDbgBusy(false); setBackward(false);
        toast(errorText(err), 'err'); stopped(d);
        return;
      }
      if (e) { ended(e); return; }
      const f = search.picture();
      if (f) showFilm(m, f, search.marks());
      requestAnimationFrame(part);
    };
    requestAnimationFrame(part);
  };
  /** the keys of the steps go backwards: Backward is picked in the debugger's row, in the whole C64 */
  const dirBack = () => dbgRef.current?.m instanceof AsmC64 && useDebugDir.getState().back;
  /** a right-click on the timeline under the C64 screen: the C64 set back to that time, the stops on loads it offers
   *  there (the next LOAD, one of that file, the drive's motor, a sector of the disk …, as the re-assembler's debugger
   *  offers them), and Rewind on or off */
  const loadMenu = (x: number, y: number, at: LoadPlace) => {
    const m = dbgRef.current?.m, time = at.time, cur = loadStopsRef.current;
    const items: MenuItem[] = [{ header: 'Stop the run' }, ...loadStopChoices(at).map(s => ({ label: upFirst(loadStopText(s)), checked: cur.some(x => sameLoadStop(x, s)), run: () => switchLoadStop(s) }))];
    if (m instanceof AsmC64 && m.past && time != null) items.unshift({ label: `Set the C64 ${time > m.cycles ? 'on' : 'back'} to ${secondsText(time)}`, run: () => goToTime(time) }, { sep: true });
    if (cur.length) items.push({ sep: true }, { label: `Take away all ${cur.length} stop${cur.length === 1 ? '' : 's'} on loads`, run: clearLoadStops });
    const st = useScripts.getState();
    items.push({ sep: true }, { label: 'Going back in time (Rewind)', checked: st.c64.back, run: () => st.setC64({ back: !st.c64.back }) });
    onMenu(x, y, items);
  };
  /** a click on a LOAD in the timeline, or on where a load went (its Memory lane): the address's line in the sources,
   *  else the debugged machine's memory there in the Memory tab */
  const loadAddr = (a: Addr) => {
    const c = dbgRef.current?.c, l = c ? asmLineAt(c, a) : null;
    if (l && (paths.has(l.file) || l.file in outside || isOutsidePath(l.file))) { openFile(l.file, { line: l.line || 1 }); return; }
    if (onMemory) onMemory(a); else toast(`$${h4(a)} is at no line of the sources`, 'info');
  };
  /** a script's debugger.loop() (the window has no button of it: Over at the loop's branch runs it to its end): on
   *  until the PC has left the loop it is in (the innermost: from the branch or JMP after it that goes back to it or
   *  before it, asmLoopAt), the routines it calls and interrupts run as they are; a breakpoint stops it, and a loop
   *  with no way out runs on until Pause */
  const loopDbg = () => {
    const d = dbgRef.current; if (!d) { void startDebug(); return; }
    if (busyRef.current) return;
    const m = d.m, pc = m.cpu.pc, loop = asmLoopAt(a => m.peek(a), pc);
    if (!loop) { toast(`$${h4(pc)} is in no loop: no branch or JMP after it goes back to it or before it, before the code ends`, 'info'); return; }
    go(asmLoopLeft(loop, m.cpu.s), false, false);
  };
  /** stopped in the whole C64: on, fast, to the first instruction on raster `line` (on it now: its next time round),
   *  a click on the C64 screen's line with Raster on; a breakpoint stops it first */
  const runToLine = (line: number) => {
    const d = dbgRef.current; if (!d || !(d.m instanceof AsmC64) || busyRef.current) return;
    go(d.m.untilLine(line), false, false);
  };
  /** stopped in the whole C64: the VIC's registers at a place of the C64 screen's picture, for the box a click on it opens */
  const regsM = dbg?.m instanceof AsmC64 && !dbgBusy ? dbg.m : null;
  /** Continue: on to a breakpoint (the whole C64: in its own time, the screen live); not debugging, Debug and on */
  startDebugRef.current = (go, until) => startDebug(go, until);
  spinDebug.current = go => startDebug(go, null, 'c64');
  const contDbg = () => { const d = dbgRef.current; if (!d) void startDebug(true); else go(null, false, d.m instanceof AsmC64); };
  /** stop debugging where it is (`quiet`: leaving; the whole C64's run is kept as the last run, with its screen, and
   *  the output stays at its tab: Last run is a click away, its mark says how the run stood) */
  const stopDbg = (quiet = false) => {
    pauseReq.current = true;
    const d = dbgRef.current;
    if (!d) return;
    setDbg(null); dbgRef.current = null; busyRef.current = false; setDbgBusy(false); heldKeys.current.clear();
    // (its snapshots go with it: the sources can change now, and a snapshot is of the program as it was assembled)
    dropDebugSnaps('asm', d);
    if (quiet) return;
    if (d.m instanceof AsmC64) { const { text } = keepRun(d); toast(text, 'info'); return; }
    toast('Debugging stopped', 'info');
  };
  // A cartridge attached to Mimir's C64 or detached (spec 13.2h) while the whole C64 runs: the run starts anew, from
  // the cartridge's reset or as the program starts without one, and goes on in the C64's time
  const cartState = useC64Cart();
  useEffect(() => {
    const d = dbgRef.current;
    if (!d || !(d.m instanceof AsmC64) || (d.attach ?? null) === cartState.cart) return;
    stopDbg(true);
    void startDebug(true, null, 'c64', true);
  }, [cartState.cart]); // eslint-disable-line react-hooks/exhaustive-deps
  /** the attached cartridge's freeze button: the CPU takes its NMI after the instruction it is in */
  const freezeDbg = () => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !(m instanceof AsmC64)) return;
    if (!m.freeze()) {
      toast(!m.canFreeze ? 'The cartridge has no freeze button that works now' : m.cart?.frozen ? 'The cartridge is frozen already: its own software ends the freeze'
        : 'The freeze button does nothing now: the NMI line is held low already (a program that locks the NMI out)', 'warn');
      return;
    }
    if (!busyRef.current) { toast('The freeze button is pressed: the CPU takes its NMI after the next instruction (Step, or Continue), and the cartridge has the machine from there', 'info'); setTick(t => t + 1); }
  };
  /** the whole C64's reset button: the C64, its 1541 and the cartridge in its port start anew, memory as it is */
  const resetDbg = () => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !(m instanceof AsmC64)) return;
    const running = busyRef.current;
    resetC64(m, running, toast);
    if (!running) { publishLive(d, false); setTick(t => t + 1); showPic(m, true); }
  };
  // the keys typed on the C64's screen go into its keyboard matrix (the PC's held, each where it is on the C64)
  const heldKeys = useRef(new Map<string, C64Key>());
  const c64Keys = (e: React.KeyboardEvent, down: boolean) => {
    const m = dbgRef.current?.m;
    // (a run backwards plays the keys that were pressed then: one pressed now would make the run a new one from there.
    // One let go meanwhile is let go here all the same, or it would be held when the next key is pressed)
    if (backRun.current) { if (!down) heldKeys.current.delete(e.code); return; }
    if (!(m instanceof AsmC64) || e.ctrlKey && e.code !== 'ControlLeft' && e.code !== 'ControlRight' && !/^Key|^Digit/.test(e.code)) return;
    const k = c64Key(e.code, e.key);
    if (!k) return;
    e.preventDefault(); e.stopPropagation();
    if (down) heldKeys.current.set(e.code, k); else heldKeys.current.delete(e.code);
    // (the machine set back in time: Ctrl, Shift or Alt alone is not given to it, which would let go of all that is
    // recorded after where it stands. They are the keys of the debugger's own commands, Ctrl+Enter for one; held with
    // another key they go to the C64 with it)
    if (m.past?.back && /^(Control|Shift|Alt)/.test(e.code)) return;
    m.setKeys(c64Held([...heldKeys.current].map(([code, key]) => ({ code, key }))));
  };
  // (set back in time, the keys held are the ones recorded: let go when a key is pressed there, not by the focus)
  const c64Release = () => { heldKeys.current.clear(); const m = dbgRef.current?.m; if (m instanceof AsmC64 && !m.past?.back) m.setKeys([]); };
  // Snapshots (spec 10.7, Snapshots; as the re-assembler's debugger has them): the whole C64 as it stands kept with a
  // name (AsmC64.snapshot), running or stopped, and set back to it later to go on from that moment again (restore):
  // within the run recorded as a click on its time in the timeline, else as a new run from it. They are of the Debug
  // they were taken in, and go when it stops.
  const snapWhy = !(dbg?.m instanceof AsmC64) ? 'A snapshot needs the whole C64 (Runs in: Whole C64): this run is in memory only' : backward ? 'Pause the run backwards first' : null;
  /** a snapshot taken (`name`: the name a script gave it, debug.live.takeSnapshot): the snapshot, or why none was */
  const snapTake = (name?: string): DebugSnap | string => {
    const d = dbgRef.current, m = d?.m;
    if (!d) return 'Start Debug first';
    if (!(m instanceof AsmC64)) return 'A snapshot needs the whole C64 (Runs in: Whole C64): this run is in memory only';
    if (backRun.current) return 'Pause the run backwards first';
    // (Ctrl, Shift and Alt of the snapshot's own key, held with the C64's screen in focus, are not held in it)
    const mod = /^(Control|Shift|Alt)/, held = [...heldKeys.current];
    if (!m.past?.back && held.some(([code]) => mod.test(code))) m.setKeys(c64Held(held.filter(([code]) => !mod.test(code)).map(([code, key]) => ({ code, key }))));
    const l = asmLineAt(d.c, m.cpu.pc), where = `$${h4(m.cpu.pc)}${l ? `, ${l.file} line ${l.line}` : ''}`;
    // (the build it is of, kept in its file: a Debug from it in the library goes on only while the sources build the same)
    const snap = takeDebugSnap('asm', d, m, null, secondsText(m.cycles), where, name, buildHash((d.spin ?? { check: d.c }).check.check));
    if (!snap) return `There are ${SNAPS_MOST} snapshots, as many as are kept: remove one first (Snapshots, beside Stop)`;
    toast(`${snap.name} taken at ${snap.time}, ${where}: Snapshots beside Stop sets the C64 back to it`, 'ok');
    return snap;
  };
  const takeSnapDbg = () => { const r = snapTake(); if (typeof r === 'string' && dbgRef.current) toast(r, r.startsWith('There are') ? 'warn' : 'info'); };
  /** the C64 set back to a snapshot of the Debug going on; why it was not (null: it was) */
  const snapGo = (snap: DebugSnap): string | null => {
    const d = dbgRef.current, m = d?.m;
    if (!d || snap.run !== d || !(m instanceof AsmC64)) return 'The snapshot is of a Debug that was stopped';
    if (backRun.current) return 'Pause the run backwards first';
    const running = busyRef.current;
    if (!running) { before(d); keysUp(m); }
    let how: 'line' | 'new';
    try { how = m.restore(snap.s); } catch (e) { return errorText(e); }
    screensTo(m); m.screens.takeHit(); mediaIs(m); driveTo.current = null; driveStopsTo(m, d.c);
    m.keepPast(backOn);
    toast(how === 'line' ? `The C64 is back at ${snap.name}, ${snap.time}. What the run recorded after it stays until something else is done to the C64` : `The C64 is back at ${snap.name}, ${snap.time}: the run starts again from it`, 'info');
    if (running) { showPic(m, false); return null; }
    stopped(d);
    return null;
  };
  const goSnapDbg = (snap: DebugSnap) => { const why = snapGo(snap); if (why && dbgRef.current && snap.run === dbgRef.current) toast(why, 'info'); };
  const lastSnapDbg = () => { const d = dbgRef.current, s = d ? debugSnaps('asm').find(x => x.run === d) : null; if (s) goSnapDbg(s); else if (d) toast('No snapshot is taken yet: Snapshots beside Stop, or Ctrl+F9', 'info'); };
  keys.current = { ...keys.current, ultimate: () => void runOnUltimate(), snap: takeSnapDbg, lastSnap: lastSnapDbg, debugger: () => void runInDebugger(), block: () => askBlock(), comment: () => askBlock(undefined, undefined, true), blockRun: () => blockAtCaret(true), blockEdit: () => blockAtCaret(false), run: () => void run(), build: () => void buildOnly(), step: () => (dirBack() ? backDbg() : stepDbg()), over: () => (dirBack() ? backOverDbg() : overDbg()), out: () => (dirBack() ? backOutDbg() : outDbg()), back: backDbg, backOver: backOverDbg, backOut: backOutDbg, runBack: runBackDbg, cont: () => (dirBack() ? runBackDbg() : contDbg()), driveStep: driveStepDbg, toggleBp,
    // (Ctrl+S writes the file of the editor used; in the split Ctrl+Tab is its next file and Ctrl+F4 closes it)
    write: () => { const p = act().path; if (p) void write(p); }, open: openFile, tab: step => { if (act().side) stepSide(step); else stepTab(step); },
    closeTab: () => { if (act().side) closeSplit(); else if (shownRef.current) closeTabs([shownRef.current]); }, codeLib: (k: CodeLibKind, into?: string) => codeLibAdd(k, into), libTable: onLibraryTable,
    split: toggleSplit, side: (p: string, o?: OpenAt) => showSide(p, o ?? {}) };
  // what the rest of the window asks for: an address's line in the sources shown (Graphics, Memory, the inspector, the
  // Explorer), Run, Build or Debug (the title bar, F5 on another tab)
  const show = useAsmLink(s => s.show), ask = useAsmLink(s => s.ask);
  const seenAsk = useRef({ show: show?.n ?? 0, ask: ask?.n ?? 0 });
  useEffect(() => {
    if (!show || show.n === seenAsk.current.show || !loaded) return;
    seenAsk.current.show = show.n;
    const c = dbgRef.current?.c ?? check ?? useAsmLink.getState().check;
    const l = c ? asmLineAt(c, show.addr) : null;
    if (l && (paths.has(l.file) || typeof outside[l.file] === 'string')) openFile(l.file, { line: l.line, col: 1 });
    else toast(`$${h4(show.addr)} has no line in the sources: ${c?.asm.written[show.addr & 0xffff] ? 'its bytes are written by a directive of an import Mimir does not follow' : 'the program does not write it'}`, 'info');
  }, [show, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ask || ask.n === seenAsk.current.ask) return;
    seenAsk.current.ask = ask.n;
    // the bookmarks': the editor for the caret's line, a bookmark's line, the next or previous one, a line shown while one is edited
    if (ask.what === 'script') { void (async () => { if (ask.script) await scriptAsked(ask.script, ask.text ?? 'script'); if (ask.debug) void debugAsked(ask.debug, ask.text ?? 'script'); })(); return; }
    if (ask.what === 'bmAdd') { bookmarkHere(); return; }
    if (ask.what === 'bmGo') { if (ask.id) goBookmark(ask.id); return; }
    if (ask.what === 'bmJump') { jumpBookmark(ask.dir ?? 1); return; }
    if (ask.what === 'format') { formatNow(act().e); return; }
    // the macro and code libraries': a new item of the lines selected, an item put in the source
    if (ask.what === 'codeLib') { codeLibAdd(ask.libKind ?? 'macro', ask.libInto); return; }
    if (ask.what === 'insert') { if (ask.insert) insertLib(ask.insert); return; }
    if (ask.what === 'template') { const a = ask.template; if (a) void addTemplate(a.id, a.values, a.input ? [...sidChoices, ...pictureChoices, ...animChoices].find(x => x.key === a.input) ?? null : null); return; }
    // (the project's macro file in place of a file imported from outside)
    if (ask.what === 'dropImport') { if (ask.at) dropImportRef.current(ask.at); return; }
    if (ask.what === 'line') {
      if (!ask.at || !ask.line || !paths.has(ask.at)) return;
      openFile(ask.at, { line: ask.line, soft: true });
      // (in the split, when the line went there)
      const e = pane.current === 'side' && splitRef.current?.path === ask.at ? ed2.current : ed.current, monaco = monacoRef.current, end = ask.end;
      // (after the line is shown, which puts the caret on it)
      if (end && e && monaco) requestAnimationFrame(() => requestAnimationFrame(() => { const m = e.getModel(); if (m && pathOfUri(m.uri) === ask.at) e.setSelection(new monaco.Range(ask.line!, 1, Math.min(end, m.getLineCount()), m.getLineMaxColumn(Math.min(end, m.getLineCount())))); }));
      return;
    }
    if (ask.what === 'ultimate') { void runOnUltimate(); return; }
    // (the list of breakpoints asked for with its key: its tab under the code, its rows taking the keyboard)
    if (ask.what === 'breaks') { ui.set({ outTab: 'breaks', outFolded: false, outOpen: true }); setBreaksAsk(n => n + 1); return; }
    if (ask.what === 'screen') { openScreenEd(false); return; }
    if (ask.what === 'debug' && ask.snap) { void debugFromSnap(ask.snap); return; }
    if (ask.what === 'run') void run(); else if (ask.what === 'moveBlock') { const t = useAsmLink.getState().blockTarget; if (t?.markLine != null) blockCmds.current.move(t.file, t.markLine); } else if (ask.what === 'build') void buildOnly(); else if (ask.what === 'block') askBlock(ask.kind, ask.lib, ask.comment); else if (ask.what === 'debugger') void runInDebugger(); else if (ask.what === 'write') { if (ask.changes) void writeBytes(ask.changes); } else if (ask.what === 'drop') { if (ask.files) void dropFiles(ask.files, ask.at ?? null); } else if (ask.what === 'log') { if (ask.text) setBuild(b => (b ? { ...b, log: `${b.log}\n\n${ask.text}` } : b)); ui.set({ outTab: 'build', outFolded: false }); } else if (ask.what === 'disk') openDisk(null); else if (ask.what === 'blockType') { if (ask.markKind) setBlockType(ask.markKind, ask.markEnc ?? null); } else if (ask.what === 'blockMc') { if (ask.mcs?.length) setBlockMc(ask.mcs); } else if (ask.what === 'blockCount') { if (ask.count) setBlockCount(ask.count); } else if (ask.what === 'blockScript') { if (ask.scriptDo) void gfxScriptDo(ask.scriptDo); } else if (ask.what === 'blockColours') { if (ask.colours != null) void setBlockColours(ask.colours); } else void startDebug();
  }, [ask]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { useAsmLink.getState().set({ building: !!build?.running }); }, [build?.running]);
  useEffect(() => { useAsmLink.getState().set({ main }); }, [main]);
  // the folder's text files, their lines and the label on a line, for the bookmarks
  const textKeys = useMemo(() => Object.keys(texts).sort().join('\n'), [texts]);
  useEffect(() => { useAsmLink.getState().set({ textFiles: textKeys ? textKeys.split('\n') : [] }); }, [textKeys]);
  const langRef = useRef(lang); langRef.current = lang;
  useEffect(() => {
    const textOf = (f: string): string | null => { const m = models.current[f]; return m && !m.isDisposed() ? m.getValue() : textsRef.current[f] ?? null; };
    const lineOf = (f: string, l: number) => (textOf(f)?.split('\n')[l - 1] ?? '').replace(/\r$/, '');
    useAsmLink.getState().set({
      linesOf: f => { const t = textOf(f); return t == null ? null : t.split('\n').length; },
      titleAt: (f, l) => { const label = splitLabel(lineOf(f, l), langRef.current).label; return label && !/^[!+-]/.test(label) ? label : `${f}:${l}`; },
      // (the folder's sources and those imported from outside it)
      macroDefined: n => {
        for (const f of [...Object.keys(textsRef.current), ...Object.keys(importedRef.current)]) { const t = textOf(f) ?? (typeof importedRef.current[f] === 'string' ? importedRef.current[f] as string : null); if (t != null && ASM_SOURCE.test(f) && definesMacro(t, langRef.current, n)) return f; }
        return null;
      },
    });
  }, []);
  // the sources and the main file Mimir finds, for Settings → Assembler project
  const sourceList = useMemo(() => files.map(f => f.path).filter(p => ASM_SOURCE.test(p)).sort(), [files]);
  useEffect(() => { useAsmLink.getState().set({ sources: sourceList, found: guessed ?? null }); }, [sourceList, guessed]);

  /* ---- a JavaScript script's `assembler` (spec 10.3): the project as it is given one, and what one asked for done ---- */
  const scriptData = (): ScriptAssemblerData => {
    const now: Record<string, string> = { ...textsRef.current };
    for (const [p, m] of Object.entries(models.current)) if (!m.isDisposed() && p in now) now[p] = m.getValue();
    const link = useAsmLink.getState();
    return { name, lang, main: main ?? null, args, files: { ...now, ...bins }, paths: files.map(f => ({ path: f.path, size: f.size })), outside: { ...imported }, caret: link.caret, selection: link.selection };
  };
  const scriptDataRef = useRef(scriptData); scriptDataRef.current = scriptData;
  useEffect(() => { useAsmLink.getState().set({ scriptData: () => scriptDataRef.current() }); return () => useAsmLink.getState().set({ scriptData: () => null }); }, []);
  /** the files a script wrote and removed, the main file and the assembler it set, the line it asked to see, then its
   *  build or run */
  /** the debugger as a JavaScript script is given it (debug.live): the machine as it stands, the line it is on */
  const debugLive = (): ScriptDebugLive | null => {
    const d = dbgRef.current; if (!d) return null;
    const pc = d.m.cpu.pc, l = asmLineAt(d.c, pc), name = (a: Addr) => d.c.check.labels.get(a) ?? null;
    const rows = d.m.profile ? profileRows(d.m.profile, (d.spin?.program?.(d.c) ?? d.c).check.labels, a => keptLine(runOf(d), a), d.c.entry != null ? [d.c.entry] : []) : null;
    // (a cartridge's are of its banks: a script is given the CPU's addresses)
    if (rows && d.spin?.keptAt) for (const r of [...rows.routines, ...rows.spots]) r.address &= 0xffff;
    const kind = d.c.asm.written[pc] ? 'listing' as const : d.m instanceof AsmC64 && d.m.m.map[pc >> 8] > 1 ? 'rom' as const : 'live' as const;
    return debugLiveData(d.m, {
      in: 'assembler', running: busyRef.current, place: { kind, address: pc, at: pc }, line: l,
      where: `$${h4(pc)}${name(pc) ? ` ${name(pc)}` : ''}${l ? ` (${l.file} line ${l.line})` : ''}`,
      profile: rows, name,
    });
  };
  const debugLiveRef = useRef(debugLive); debugLiveRef.current = debugLive;
  useEffect(() => { useAsmLink.getState().set({ debugLive: () => debugLiveRef.current() }); return () => useAsmLink.getState().set({ debugLive: () => null }); }, []);
  /** what a script told the debugger that is on to do (debug.live's step, over, runTo …), in order */
  const debugAsk = useRef(0);
  const debugCommands = (r: ScriptDebugRequest, by: string) => {
    const n = ++debugAsk.current;
    const low = (s: string) => s[0].toLowerCase() + s.slice(1);
    return runDebugCommands(by, r.commands ?? [], {
      on: () => !!dbgRef.current, busy: () => busyRef.current || starting.current, pause: pauseDbg, started: !!r.open,
      run: c => {
        const d = dbgRef.current!, m = d.m, whole = m instanceof AsmC64;
        const changed = () => { publishLive(d, false); setTick(t => t + 1); if (m instanceof AsmC64) showPic(m, true); };
        switch (c.do) {
          // the snapshots: of the Debug going on (they go when it stops)
          case 'snapshot': { const s = snapTake(c.name); return typeof s === 'string' ? `the debugger took no snapshot: ${low(s)}` : undefined; }
          case 'toSnapshot': case 'nameSnapshot': case 'dropSnapshot': {
            const s = findDebugSnap('asm', c, d);
            if (!s) return c.name ? `the debugger has no snapshot named "${c.name}"${c.id != null ? ' any more' : ''}, so it did not ${debugCommandText(c)}` : 'the debugger has no snapshot to set the C64 back to: debug.live.takeSnapshot() takes one';
            if (c.do === 'nameSnapshot') { renameDebugSnap(s.id, c.to); return; }
            if (c.do === 'dropSnapshot') { removeDebugSnap(s.id); return; }
            const why = snapGo(s);
            return why ? `the debugger did not ${debugCommandText(c)}: ${low(why)}` : undefined;
          }
          case 'clearSnapshots': dropDebugSnaps('asm', d); return;
          case 'step': if (c.n <= 1) stepDbg(); else { let left = c.n; go(() => --left <= 0); } return;
          case 'over': overDbg(); return;
          case 'out': outDbg(); return;
          case 'loop': if (!asmLoopAt(a => m.peek(a), m.cpu.pc)) return `$${h4(m.cpu.pc)} is in no loop, so the debugger did not run one to its end`; loopDbg(); return;
          case 'back': case 'backOver': case 'backOut': {
            const why = goBack(c.do === 'back' ? 'step' : c.do === 'backOver' ? 'over' : 'out', c.do === 'back' ? c.n : 1);
            return why ? `the debugger did not ${debugCommandText(c)}: ${why[0].toLowerCase()}${why.slice(1)}` : undefined;
          }
          case 'continue': contDbg(); return;
          case 'stop': stopDbg(); return;
          case 'runTo': if (m.cpu.pc !== c.at) go(x => x.cpu.pc === c.at); return;
          case 'runToLine': { const of = [d.c, ...(d.spin?.all ?? [])].find(x => asmAddrOf(x, c.file, c.line) != null) ?? d.c, a = asmAddrOf(of, c.file, c.line); if (a == null) return `${c.file} line ${c.line} writes no byte of the program, so it was not run to`; if (m.cpu.pc !== a) go(x => x.cpu.pc === a && here(d, a, of)); return; }
          case 'runToRaster': if (!whole) return `a raster line is the whole C64's: Debug runs in memory only, so raster line ${c.line} was not run to`; runToLine(c.line); return;
          case 'set': d.prev = regsOf(m); if (c.reg === 'p') m.cpu.p = (c.value & 0xff) | 0x20; else if (c.reg === 'pc') m.cpu.pc = c.value & 0xffff; else m.cpu[c.reg] = c.value & 0xff; if (c.reg === 'pc') stopped(d); else changed(); return;
          case 'poke': c.bytes.forEach((b, i) => m.poke((c.at + i) & 0xffff, b & 0xff)); changed(); return;
          case 'freeze':
            if (!(m instanceof AsmC64) || !m.cart) return 'no cartridge is attached to Mimir\'s C64, so there is no freeze button to press (the C64 screen\'s head attaches one)';
            if (!m.freeze()) return 'the cartridge\'s freeze button does nothing now (it has none, it is frozen already, or the NMI line is held low)';
            changed(); return;
          case 'resetProfile': if (m.profile) { m.profile.reset(); takeProfile(d, false); } return;
        }
      },
    }, msg => toast(msg, 'warn'), () => debugAsk.current === n);
  };
  /** what a script asked of the debugger: the breakpoints as they are to be (every file's), then Debug started, and
   *  then what the debugger is to do */
  /** (the promise is done when what was asked is: an AI client's call waits for it, a script's run does not) */
  const debugAsked = (r: ScriptDebugRequest, by: string, live = false): Promise<void> => {
    if (r.breakpoints) {
      // (a Debug that is on is started anew when that is asked too; else its breakpoints are left as they are: a
      // script's are for the next Debug. `live`, an AI client's: set in the Debug that is on, as a click in the margin)
      if (dbgRef.current && r.open) stopDbg(true);
      if (dbgRef.current && !live) { toast(`"${by}": stop debugging first: the breakpoints a script sets are for the next Debug`, 'warn'); return Promise.resolve(); }
      const want = new Map<string, number[]>();
      for (const b of r.breakpoints) want.set(b.file, [...(want.get(b.file) ?? []), b.line]);
      const had = Object.keys(useAssembler.getState().bps).filter(k => k.startsWith(`${dir}|`)).map(k => k.slice(dir.length + 1));
      let unknown = 0;
      for (const p of new Set([...had, ...want.keys()])) {
        const lines = want.get(p) ?? [];
        if (lines.length && !(p in textsRef.current)) { unknown++; continue; }
        // (a file open in the editor shows them in its margin; another keeps them for when it is opened)
        if (models.current[p] && !models.current[p].isDisposed()) setBps(p, lines); else { useAssembler.getState().setBps(dir, p, [...new Set(lines)].sort((a, b) => a - b)); bpChanged(); }
      }
      setTick(t => t + 1);
      toast(`"${by}" set ${r.breakpoints.length - unknown === 1 ? 'a breakpoint' : `${r.breakpoints.length - unknown} breakpoints`} in the Assembler${unknown ? ` (${unknown} in files the project does not have were left out)` : ''}`, unknown ? 'warn' : 'ok');
    }
    if (r.open) {
      const o = r.open;
      if (o.machine) useAssembler.getState().setMachine(dir, o.machine);
      const to = o.to != null && typeof o.to === 'object' ? o.to : null;
      // (the machine and the breakpoints are the tab's a moment later; a Debug that is on is started anew)
      return new Promise<void>(done => setTimeout(() => void (async () => {
        if (dbgRef.current) { stopDbg(true); await new Promise(ok => setTimeout(ok, 60)); }
        const cs = [useAsmLink.getState().check, ...(bundle?.current?.parts() ?? [])], until = to ? cs.map(c => (c ? asmAddrOf(c, to.file, to.line) : null)).find(a => a != null) ?? null : null;
        if (to && until == null) toast(`"${by}": ${to.file} line ${to.line} writes no byte of the program: Debug is started and not run to it`, 'warn');
        await thenRef.current.debug(o.go && !to, to && until != null ? { addr: until, file: to.file, line: to.line } : until);
        await new Promise(ok => setTimeout(ok, 60));
        if (r.commands?.length && dbgRef.current) await cmdRef.current(r, by);
      })().catch(() => undefined).then(done), 150));
    }
    if (r.commands?.length) return debugCommands(r, by).then(() => undefined, () => undefined);
    return Promise.resolve();
  };
  const debugAskedRef = useRef(debugAsked); debugAskedRef.current = debugAsked;
  const cmdRef = useRef(debugCommands); cmdRef.current = debugCommands;
  const scriptAsked = async (r: ScriptAssemblerRequest, by: string) => {
    if (dbgRef.current) { toast(`"${by}": stop debugging first: the sources cannot change while the program is debugged`, 'warn'); return; }
    const monaco = monacoRef.current, done: string[] = [];
    let listed = false;
    for (const w of r.writes) {
      try {
        if (w.text != null) {
          const m = models.current[w.path];
          if (m && !m.isDisposed() && monaco && w.path in textsRef.current) {
            // one step to undo in the file
            if (m.getValue() !== w.text) { applying.current = true; m.pushStackElement(); m.pushEditOperations([], [{ range: m.getFullModelRange(), text: w.text }], () => null); m.pushStackElement(); applying.current = false; foldTables(w.path, true); }
            const text = w.text;
            setTexts(t => ({ ...t, [w.path]: text }));
            schedule(w.path);
          } else {
            clearTimeout(timers.current[w.path]); delete timers.current[w.path];
            const res = await kr!.assemblerWrite({ dir, path: w.path, text: w.text });
            disk.current[w.path] = { text: w.text, mtime: res.mtime };
            const text = w.text;
            setTexts(t => ({ ...t, [w.path]: text }));
            listed = true;
          }
        } else if (w.bytes) {
          const res = await kr!.assemblerWrite({ dir, path: w.path, bytes: w.bytes });
          const bytes = w.bytes;
          binTimes.current[w.path] = res.mtime; tried.current.add(w.path); setBins(b => ({ ...b, [w.path]: bytes }));
          listed = true;
        }
        done.push(w.path);
      } catch (e) { toast(`"${by}": ${w.path} was not written: ${errorText(e)}`, 'err'); }
    }
    let gone = 0;
    for (const p of r.removes) {
      clearTimeout(timers.current[p]); delete timers.current[p];
      try { await kr!.assemblerChange({ dir, op: 'remove', path: p }); gone++; listed = true; } catch (e) { toast(`"${by}": ${p} was not removed: ${errorText(e)}`, 'err'); }
    }
    if (listed) await relist();
    if (r.main != null || r.lang) onInfo(`Script "${by}"`, { ...(r.main != null ? { main: r.main } : {}), ...(r.lang ? { lang: r.lang } : {}) });
    else if (r.removes.includes(chosen ?? '')) onInfo('Main file', { main: null });
    if (r.show) openFile(r.show.file, { line: r.show.line, col: 1, keep: true });
    const said = [done.length ? `wrote ${done.length === 1 ? done[0] : `${done.length} files (${done.slice(0, 3).join(', ')}${done.length > 3 ? ', …' : ''})`}` : '', gone ? `put ${gone === 1 ? r.removes[0] : `${gone} files`} in the Recycle Bin` : '',
      r.main != null ? `made ${r.main} the main file` : '', r.lang ? `set the assembler to ${LANG_TITLE[r.lang]}` : ''].filter(Boolean);
    if (said.length) toast(`"${by}" ${said.join(', ')}${r.then ? `; ${r.then === 'run' ? 'building and starting it' : 'building it'}` : ''}`, 'ok');
    // (the build takes the main file and the texts as they are after this: a moment for them to be the tab's)
    if (r.then) setTimeout(() => { if (r.then === 'run') void thenRef.current.run(); else void thenRef.current.build(); }, 120);
  };
  /* ---- what an AI client asks over MCP (spec 13.11), waited for: the debugger asked as a script asks it, files
     written as a script writes them, and the main file built (and started in Mimir's C64) ---- */
  const scriptAskedRef = useRef(scriptAsked); scriptAskedRef.current = scriptAsked;
  const clientBuild = async (andRun: boolean): Promise<AsmBuildDone | null> => {
    // (a Debug going on is of the program as it was: the build's run starts anew)
    if (andRun && dbgRef.current) { stopDbg(true); await new Promise(ok => setTimeout(ok, 60)); }
    const at = Date.now();
    if (andRun) await runInMimir(); else await buildOnly();
    await new Promise(ok => setTimeout(ok, 30));
    const b = buildState.current;
    // (no build of this call: it did not get as far as the assembler, and a notice said why)
    if (!b || b.at < at) return { tool, ok: null, log: '', problems: [], started: false };
    return { tool: b.tool, ok: b.ok, log: b.log, problems: b.problems.filter(p => p.severity === 'error').map(p => ({ file: p.file, line: p.line, msg: p.msg })), started: andRun && !!dbgRef.current };
  };
  const clientBuildRef = useRef(clientBuild); clientBuildRef.current = clientBuild;
  useEffect(() => {
    useAsmLink.getState().set({ debugDo: (r, by) => debugAskedRef.current(r, by, true), scriptDo: (r, by) => scriptAskedRef.current(r, by), buildDo: run => clientBuildRef.current(run) });
    return () => useAsmLink.getState().set({ debugDo: () => Promise.resolve(), scriptDo: () => Promise.resolve(), buildDo: () => Promise.resolve(null) });
  }, []);

  /* ---- bytes drawn in the window (the enlarged sprite or character) written into the lines that write them ---- */
  /** (`c0`: the program the addresses are of, when it is not the check's; true: every byte was written) */
  const writeBytes = async (changes: { addr: Addr; value: number }[], c0?: AsmCheck): Promise<boolean> => {
    const c = c0 ?? check ?? useAsmLink.getState().check;
    if (!c) { toast('The sources do not assemble now: the bytes drawn were not written', 'warn'); return false; }
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return false; }
    // (the texts as the editor has them now)
    const now: Record<string, string> = { ...textsRef.current };
    for (const [p, m] of Object.entries(models.current)) if (!m.isDisposed()) now[p] = m.getValue();
    const w = asmWriteBytes(c, { ...now, ...bins }, lang, changes);
    for (const [p, text] of Object.entries(w.texts)) {
      const m = models.current[p], monaco = monacoRef.current;
      if (m && !m.isDisposed() && monaco) {
        // only the lines that changed, one step to undo in the file
        const want = text.split('\n'), ops: Monaco.editor.IIdentifiedSingleEditOperation[] = [];
        for (const { file, line } of w.lines) if (file === p) {
          const t = (want[line - 1] ?? '').replace(/\r$/, '');
          if (line <= m.getLineCount() && m.getLineContent(line) !== t) ops.push({ range: new monaco.Range(line, 1, line, m.getLineMaxColumn(line)), text: t });
        }
        applying.current = true;
        m.pushStackElement(); m.pushEditOperations([], ops, () => null); m.pushStackElement();
        applying.current = false;
        setTexts(t => ({ ...t, [p]: m.getValue() }));
      } else setTexts(t => ({ ...t, [p]: text }));
      schedule(p);
    }
    for (const [p, bytes] of Object.entries(w.bins)) {
      try { const r = await kr!.assemblerWrite({ dir, path: p, bytes }); binTimes.current[p] = r.mtime; setBins(b => ({ ...b, [p]: bytes })); }
      catch (e) { toast(`${p} was not written: ${errorText(e)}`, 'err'); }
    }
    const where = [...new Set(w.lines.map(l => `${l.file} line ${l.line}`))];
    if (w.problems.length) toast(`${w.problems[0]}${w.problems.length > 1 ? ` (and ${w.problems.length - 1} more)` : ''}`, 'warn');
    else if (where.length) toast(`Drawn into ${where.slice(0, 3).join(', ')}${where.length > 3 ? ` and ${where.length - 3} more` : ''}${Object.keys(w.bins).length ? ` (${Object.keys(w.bins).join(', ')})` : ''}`, 'ok');
    return !w.problems.length;
  };

  /* ---- the screen editor (spec 10.9): debugging, the machine's screen written as it is drawn; else a screen of the
   * source (the block marked @block screen the caret is in, and the block of its colours), or a new one put in ---- */
  const [screenEd, setScreenEd] = useState<{ kind: 'live'; s: MachineScreen } | { kind: 'block'; at: AsmScreen; check: AsmCheck; file: string } | { kind: 'new'; doc: ScreenDoc; into: { path: string; side: boolean } | null } | null>(null);
  /** `fromScreen`: asked for in the C64 screen's head: a new screen starts as that screen shows the last run's */
  const openScreenEd = (fromScreen: boolean) => {
    const d = dbgRef.current;
    if (d) {
      if (busyRef.current) { toast('Pause the run first: the screen editor writes into the machine while it stands still', 'warn'); return; }
      setScreenEd({ kind: 'live', s: machineScreen(d.m) });
      return;
    }
    const a = act(), p = a.path, source = !!p && p in textsRef.current && ASM_SOURCE.test(p);
    if (source && !fromScreen) {
      const m = models.current[p!], line = Math.min(a.e?.getPosition()?.lineNumber ?? 1, m?.getLineCount() ?? 1), n = blockNow();
      const at = n.check ? asmScreenAt(n.check, asmBlockMarks(n.files).marks, p!, line) : null;
      if (at && n.check) { setScreenEd({ kind: 'block', at, check: n.check, file: p! }); return; }
    }
    const last = fromScreen ? kept?.run.screen ?? null : null;
    setScreenEd({ kind: 'new', doc: last ? screenDocOf(last) : screenDoc(), into: source ? { path: p!, side: a.side } : null });
  };
  /** a name's number changed in the source that defines it (a screen's border or background); false: no source does */
  const setNameValue = (name: string, value: number): boolean => {
    const monaco = monacoRef.current;
    for (const [p, t0] of Object.entries(textsRef.current)) {
      if (!ASM_SOURCE.test(p)) continue;
      const m = models.current[p], live = m && !m.isDisposed() ? m : null, r = asmConstEdit(live ? live.getValue() : t0, name, value, lang);
      if (!r) continue;
      if (live && monaco) {
        const t = (r.text.split('\n')[r.line - 1] ?? '').replace(/\r$/, '');
        applying.current = true;
        live.pushStackElement(); live.pushEditOperations([], [{ range: new monaco.Range(r.line, 1, r.line, live.getLineMaxColumn(r.line)), text: t }], () => null); live.pushStackElement();
        applying.current = false;
        setTexts(x => ({ ...x, [p]: live.getValue() }));
      } else setTexts(x => ({ ...x, [p]: r.text }));
      schedule(p);
      return true;
    }
    return false;
  };
  const applyScreen = async (ed: { at: AsmScreen; check: AsmCheck }, was: ScreenDoc, now: ScreenDoc): Promise<boolean> => {
    const changes = screenDocChanges(was, now, ed.at);
    let ok = true;
    if (changes.length) ok = await writeBytes(changes, ed.check);
    const lost: string[] = [];
    for (const [k, c] of [['border', ed.at.border], ['background', ed.at.background]] as const) {
      if (now[k] === was[k]) continue;
      if (!c || !setNameValue(c.name, now[k])) lost.push(k);
    }
    // (the backgrounds the mode adds, $d022-$d024: the names _bg1, _bg2, _bg3)
    for (let n = 0; n < 3; n++) {
      if (now.bg[n] === was.bg[n]) continue;
      const c = ed.at.bg[n];
      if (!c || !setNameValue(c.name, now.bg[n])) lost.push(`bg${n + 1}`);
    }
    if (lost.length) toast(`The ${lost.join(' and the ')} colour ${lost.length > 1 ? 'are' : 'is'} not in the source: ${ed.at.codes.label ? `no line gives ${lost.map(k => `${ed.at.codes.label}_${k}`).join(' or ')} a number` : 'the screen\'s block has no label to name it after'}`, 'warn');
    else if (ok && !changes.length) toast('Written into the source', 'ok');
    return ok;
  };

  /* ---- Cycles: each instruction's beside its line number, the lines chosen counted along a path (spec 10.7) ---- */
  const cycOn = ui.cycles;
  const [selLines, setSelLines] = useState<{ file: string; from: number; to: number } | null>(null);
  const [taken, setTaken] = useState<ReadonlySet<Addr>>(new Set());
  const cycCheck = dbg?.c ?? check;
  // (the selection's byte count goes by the same check: placed again when it or the file shown changes)
  selCheck.current = cycCheck;
  useEffect(() => { placeCounts.current.main(); placeCounts.current.side(); }, [cycCheck, shown, side, state, ed2Gen]);
  // format assist's rule *loops* switched (the Format menu, Settings, the palette): the sources shown follow at once, each
  // as a step of its own to undo; the others as they are changed (while a program is debugged: once that is over)
  const loopsWere = useRef(formatRules.loops);
  useEffect(() => {
    const monaco = monacoRef.current, on = formatRules.loops;
    if (dbg || state !== 'ready' || !monaco) return;
    if (loopsWere.current !== on) {
      loopsWere.current = on;
      const moved: string[] = [], seen = new Set<Monaco.editor.ITextModel>();
      for (const e of [ed.current, ed2.current]) {
        const t = formatTarget(e);
        if (!t || seen.has(t.model)) continue;
        seen.add(t.model);
        const n = moveLoopsNow(monaco, t.editor, t.rules, lang, on);
        if (n) moved.push(`${baseName(t.path)}: ${plural(n, 'line')}`);
      }
      if (moved.length) toast(`${moved.join(', ')} in loops moved a step ${on ? 'in' : 'out'} (Ctrl+Z takes it back). Other files follow with Shift+Alt+F`, 'ok');
    }
    assists.current.main?.refresh(); assists.current.side?.refresh();
  }, [formatRules, formatAssist, lang, dbg, state, ed2Gen]); // eslint-disable-line react-hooks/exhaustive-deps
  const lineCyc = useMemo(() => (cycOn && cycCheck && shown ? asmLineCycles(cycCheck, shown) : null), [cycOn, cycCheck, shown]);
  const lineCyc2 = useMemo(() => (cycOn && cycCheck && side ? asmLineCycles(cycCheck, side) : null), [cycOn, cycCheck, side]);
  const cycCode = useMemo(() => (cycOn && cycCheck ? asmCode(cycCheck) : null), [cycOn, cycCheck]);
  const cycPath = useMemo(() => {
    if (!cycOn || !cycCheck || !cycCode || !selLines || selLines.to <= selLines.from) return null;
    const r = asmLinesRange(cycCheck, selLines.file, selLines.from, selLines.to);
    return r ? cyclePath(cycCode, r.start, r.end, taken) : null;
  }, [cycOn, cycCheck, cycCode, selLines, taken]);
  // the line numbers with the cycles after them (Monaco draws only what the option's function gives: a new one each time)
  useEffect(() => {
    if (state !== 'ready') return;
    const pad = (t: string) => t + '\u00a0'.repeat(Math.max(0, 5 - t.length));
    const put = (e: Monaco.editor.IStandaloneCodeEditor | null, lc: typeof lineCyc) => {
      if (!e) return;
      if (!lc) { e.updateOptions({ lineNumbers: 'on', lineNumbersMinChars: 5 }); return; }
      e.updateOptions({ lineNumbersMinChars: 10, lineNumbers: n => { const x = lc.get(n); return `${n}\u00a0${pad(x ? `${cycleText(x.cycles)}${x.cycles.taken != null && taken.has(x.addr) ? '✓' : ''}` : '')}`; } });
    };
    put(ed.current, lineCyc); put(ed2.current, lineCyc2);
  }, [lineCyc, lineCyc2, taken, state, ed2Gen]);
  /** the menu on Run's arrow: where Run starts the program (Mimir's C64 or VICE: the one clicked runs it now and is Run's
   *  from then on, spec 13.2), Build, Release… and the external debugger (spec 10.7, Assemblerns verktygsrad) */
  const runMenu = (e: ReactMouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const runIn = (w: RunIn) => { useUi.getState().set({ runIn: w }); void run(w); };
    onMenu(r.right - 300, r.bottom + 2, [
      { header: 'Run (Ctrl+Enter, F5) starts it in' },
      { label: `Mimir's C64: build ${main} with ${tool} and run it there, Debug going on`, key: runWhere === 'mimir' ? 'Ctrl+Enter' : undefined, checked: runWhere === 'mimir', run: () => runIn('mimir') },
      { label: `VICE (x64sc): build ${main} with ${tool} and start it there`, key: runWhere === 'vice' ? 'Ctrl+Enter' : undefined, checked: runWhere === 'vice', run: () => runIn('vice') },
      { label: `C64 Ultimate, a real C64 on the network: build ${main} with ${tool} and run it there`, key: 'Alt+F5', icon: 'ultimate', run: () => void runOnUltimate() },
      { label: 'C64 Ultimate…: its window (reset, its drives, its memory, its keyboard, the address)', icon: 'ultimate', run: () => ultimateWindow() },
      { sep: true },
      { label: `Build ${main} with ${tool}${spindle ? ' and make Spindle\'s disk' : cart ? ' and make the cartridge' : ''}, without starting it`, key: 'Ctrl+Shift+B', run: () => void buildOnly() },
      { label: 'Release… (a disk, tape or cartridge image of it, or a PRG)', run: onRelease },
      { sep: true },
      { label: 'Start it in Retro Debugger or C64 Debugger', key: 'Shift+F5', run: () => void runInDebugger() },
    ], 'asm-run');
  };
  /** the menu on Format's arrow: format assist, its scope trace and its loops on or off, the source laid out now, and the
   *  rules */
  const formatMenu = (e: ReactMouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), s = act().e?.getSelection(), lines = !!s && !s.isEmpty();
    onMenu(r.right - 300, r.bottom + 2, [
      { label: 'Format assist: a line is laid out by the rules as you leave it', checked: formatAssist, run: () => useUi.getState().set({ formatAssist: !formatAssist }) },
      { label: 'Scope trace: a line from each branch and jmp to its label', checked: scopeTrace, run: () => useUi.getState().set({ scopeTrace: !scopeTrace }) },
      { label: 'Loops: the code between a label and the branch back to it a step further in', checked: formatRules.loops, run: () => useUi.getState().set({ asmFormat: { ...formatRules, loops: !formatRules.loops } }) },
      { sep: true },
      { label: lines ? 'Format the lines selected now' : 'Format the whole file now', key: 'Shift+Alt+F', run: () => formatNow(act().e) },
      { label: 'The rules… (the columns, labels, directives, case)', icon: 'sliders', run: onFormatRules },
    ], 'asm-format');
  };
  /** the menu on Debug's arrow: what Debug runs the program in (the select that stood beside it) */
  const debugMenu = (e: ReactMouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onMenu(r.right - 260, r.bottom + 2, [
      { header: 'Debug runs in' },
      { label: 'The whole C64 (Sindri, VICE\'s ROMs)', checked: machineKind === 'c64', run: () => ui.setMachine(dir, 'c64') },
      { label: 'Mimir\'s 6510, memory only', checked: machineKind === 'memory', run: () => ui.setMachine(dir, 'memory') },
    ], 'asm-debug');
  };
  const toggleCycles = () => { const on = !cycOn; ui.set({ cycles: on, ...(on ? { outTab: 'cycles' as const, outFolded: false } : useAssembler.getState().outTab === 'cycles' ? { outTab: 'problems' as const } : {}) }); };
  const cycles: AsmCycles | null = cycOn ? {
    path: cycPath,
    label: selLines && selLines.to > selLines.from ? `${selLines.file} lines ${selLines.from}-${selLines.to}` : null,
    lineOf: a => (cycCheck ? asmLineAt(cycCheck, a) : null),
    code: a => { const l = cycCheck ? asmLineAt(cycCheck, a) : null, m = l ? models.current[l.file] : null; return m && !m.isDisposed() && l!.line <= m.getLineCount() ? m.getLineContent(l!.line).replace(/\s*(\/\/|;).*$/, '').trim() : `$${h4(a)}`; },
    onToggle: pc => setTaken(t => { const n = new Set(t); if (n.has(pc)) n.delete(pc); else n.add(pc); return n; }),
  } : null;

  /* ---- files dropped on the window: copied into the folder (asmDropPath: the folder dropped on, else by kind) ---- */
  const dropFiles = async (dropped: AsmDropped[], at: string | null) => {
    const dirs = new Set(folder.entries.filter(e => e.dir).map(e => e.path)), taken = new Set(folder.entries.map(e => e.path));
    const made: string[] = [];
    for (const f of dropped) {
      const path = asmDropPath(f.name, { at, dirs, taken, main });
      try {
        const r = await kr!.assemblerWrite({ dir, path, bytes: f.bytes });
        taken.add(path); made.push(path);
        // (a file a source may load: the check reads it from here)
        if (!ASM_TEXT.test(path)) { binTimes.current[path] = r.mtime; setBins(b => ({ ...b, [path]: f.bytes })); }
      } catch (e) { toast(`${f.name} was not copied: ${errorText(e)}`, 'err'); }
    }
    if (!made.length) return;
    await relist();
    // the first shown where it went (a source in a tab of its own)
    const src = made.find(p => ASM_SOURCE.test(p));
    openFile(src ?? made[0], { keep: !!src });
    const data = made.some(p => !ASM_TEXT.test(p));
    toast(`Copied ${made.length === 1 ? made[0] : `${made.length} files (${made.join(', ')})`} into the project's folder${data ? `: a source loads ${made.length === 1 ? 'it' : 'them'} from there (Insert block… writes the lines)` : ''}`, 'ok');
  };

  /* ---- Export: the program, an address range or a file of the list, as .bin, .prg, .asm, VICE labels … ---- */
  const [exporting, setExporting] = useState<{ file: string | null; start: AsmExportWhat; bytes?: Uint8Array | null } | null>(null);
  const exportVfs = useMemo(() => ({ ...quiet, ...bins, ...imported }), [quiet, bins, imported]);
  /** the dialog, with `file` the one chosen (a data file's bytes read when the check has not) */
  const openExport = (file: string | null, start: AsmExportWhat) => {
    const data = !!file && !ASM_SOURCE.test(file) && !(file in textsRef.current);
    const have = file ? exportVfs[file] : undefined;
    setExporting({ file, start, ...(data ? { bytes: have instanceof Uint8Array ? have : undefined } : {}) });
    if (data && !(have instanceof Uint8Array)) {
      void kr!.assemblerRead({ dir, path: file!, as: 'bytes' }).then(r => r.bytes ?? null, () => null)
        .then(bytes => setExporting(x => (x && x.file === file ? { ...x, bytes } : x)));
    }
  };
  const saveExport = async (name: string, bytes: Uint8Array) => {
    try {
      const r = await kr!.saveFile({ name, bytes, title: 'Export' });
      if (r) { setExporting(null); toast(`Exported ${r.path} (${fmtBytes(bytes.length)})`, 'ok'); }
    } catch (e) { toast(`The export was not saved: ${errorText(e)}`, 'err'); }
  };

  /** sources put in the program: an #import (64tass: .include) line for each the main file does not import yet, at its
   *  end, in its editor as one step to undo, written as typing is; the lines added */
  const addToMain = (sources: readonly string[]): string[] => {
    if (!main || !sources.length) return [];
    const m = models.current[main], monaco = monacoRef.current;
    const now = m && !m.isDisposed() ? m.getValue() : textsRef.current[main];
    if (now == null) return [];
    const w = asmImportInMain(now, main, sources, lang);
    if (!w.lines.length) return [];
    if (m && !m.isDisposed() && monaco) {
      const at = m.getPositionAt(w.offset);
      applying.current = true;
      m.pushStackElement(); m.pushEditOperations([], [{ range: new monaco.Range(at.lineNumber, at.column, at.lineNumber, at.column), text: w.insert }], () => null); m.pushStackElement();
      applying.current = false;
      setTexts(t => ({ ...t, [main]: m.getValue() }));
    } else setTexts(t => ({ ...t, [main]: w.out }));
    schedule(main);
    return w.lines;
  };

  /* ---- the KERNAL tab: a call put in the code at the caret; by its name, kernal.asm beside the main file names it
   * (written as calls are put in) and the main file imports that ---- */
  // the SIDs the music template can play (Macros and code → Templates): the project's (read while the Templates show)
  // and the library's
  const libListing = useLibrary(s => s.listing);
  const tplWanted = useAsmLink(s => s.tplWanted);
  const [projSids, setProjSids] = useState<Record<string, Uint8Array>>({});
  // (a viewer's pictures: the project's, those converted in Files and picked from a folder, the library's)
  const [projPics, setProjPics] = useState<Record<string, { mtime: number; bytes: Uint8Array }>>({});
  const recentPics = usePictures(s => s.list);
  useEffect(() => {
    if (!tplWanted) return;
    const lib = useLibrary.getState();
    if (!lib.listing && !lib.loading) void lib.load();
    for (const f of files) if (/\.sid$/i.test(f.path) && !projSids[f.path] && kr) void kr.assemblerRead({ dir, path: f.path, as: 'bytes' }).then(r => { if (r.bytes) setProjSids(s => ({ ...s, [f.path]: r.bytes! })); }, () => undefined);
      else if ((isPictureFile(f.path) || ANIM_FILE.test(f.path)) && projPics[f.path]?.mtime !== f.mtime && kr) void kr.assemblerRead({ dir, path: f.path, as: 'bytes' }).then(r => { if (r.bytes) setProjPics(s => ({ ...s, [f.path]: { mtime: f.mtime, bytes: r.bytes! } })); }, () => undefined);
  }, [tplWanted, files]); // eslint-disable-line react-hooks/exhaustive-deps
  const sidChoices = useMemo<AsmInputChoice[]>(() => [
    ...files.filter(f => /\.sid$/i.test(f.path)).map(f => ({ key: `p:${f.path}`, label: `${f.path} (the project's)`, file: f.path, bytes: projSids[f.path] ?? null, from: 'project' as const })),
    ...(libListing?.items ?? []).filter(i => i.kind === 'sid').map(i => ({ key: `l:${i.file}`, label: `${i.name} (the library's)`, file: i.file, bytes: i.data, from: 'library' as const })),
  ], [files, projSids, libListing]);
  const pictureChoices = useMemo<AsmInputChoice[]>(() => {
    const own = files.filter(f => isPictureFile(f.path)).map(f => ({ key: `p:${f.path}`, label: `${f.path} (the project's)`, file: f.path, bytes: projPics[f.path]?.bytes ?? null, from: 'project' as const }));
    const same = (a: Uint8Array, b: Uint8Array | null) => !!b && a.length === b.length && a.every((v, i) => v === b[i]);
    return [
      // (one the project has now is the project's)
      ...recentPics.filter(r => !own.some(o => o.file.split('/').pop() === r.file && same(r.bytes, o.bytes))).map(r => ({ key: `r:${r.id}`, label: `${r.file} (${r.from === 'converted' ? 'converted in Files' : 'picked'}${r.where ? `: ${r.where}` : ''})`, file: r.file, bytes: r.bytes, from: 'other' as const })),
      ...own,
      ...(libListing?.items ?? []).filter(i => i.kind === 'bitmaps').map(i => {
        if (i.conv) return { key: `l:${i.file}`, label: `${i.name} (the library's)`, file: i.file, bytes: i.data, from: 'library' as const };
        const f = i.mc ? 'koala' as const : 'art' as const;
        return { key: `l:${i.file}`, label: `${i.name} (the library's)`, file: `${i.file.replace(/\.[^.]*$/, '')}.${PICTURE_INFO[f].ext}`, bytes: writePicture(f, pictureFromData(i.data, !!i.mc)), from: 'library' as const };
      }),
    ];
  }, [files, projPics, recentPics, libListing]);
  // (the animations of sprites for the macro that plays one: those Paint has exported and those picked from a folder, the last
  // first - the project's own file where it has that one - and the project's others)
  const recentAnims = useAnims(s => s.list);
  const animChoices = useMemo<AsmInputChoice[]>(() => {
    const own = files.filter(f => ANIM_FILE.test(f.path)).map(f => ({ key: `p:${f.path}`, label: `${f.path} (the project's)`, file: f.path, bytes: projPics[f.path]?.bytes ?? null, from: 'project' as const }));
    const same = (a: Uint8Array, b: Uint8Array | null) => !!b && a.length === b.length && a.every((v, i) => v === b[i]);
    const first = recentAnims.map(r => own.find(o => o.file.split('/').pop() === r.file && same(r.bytes, o.bytes)) ?? { key: `r:${r.id}`, label: `${r.file} (${r.from === 'exported' ? 'exported from Paint' : 'picked'}${r.where ? `: ${r.where}` : ''})`, file: r.file, bytes: r.bytes, from: 'other' as const });
    return [...new Set([...first, ...own])];
  }, [files, projPics, recentAnims]);
  const pickAnim = async (): Promise<string | null> => {
    try {
      const r = await kr!.assemblerPickData({ dir, kind: 'anim' });
      if (!r) return null;
      if (r.inside && ANIM_FILE.test(r.inside) && files.some(f => f.path === r.inside)) return `p:${r.inside}`;
      if (!readSpriteAnim(r.bytes)) { toast(`${r.name} is no sprite animation: Paint makes one with Export… → Sprite animation`, 'warn'); return null; }
      return offerAnim({ file: r.name, bytes: r.bytes, from: 'picked', where: r.path.split(/[\\/]/).slice(-2)[0] });
    } catch (e) { toast(`The file was not read: ${errorText(e)}`, 'err'); return null; }
  };
  /** a picture for a viewer picked from any folder: its key among the choices */
  const pickPicture = async (kind: 'picture' | 'anim'): Promise<string | null> => {
    if (kind === 'anim') return pickAnim();
    try {
      const r = await kr!.assemblerPickData({ dir, kind: 'picture' });
      if (!r) return null;
      if (r.inside && isPictureFile(r.inside) && files.some(f => f.path === r.inside)) return `p:${r.inside}`;
      if (!pictureFileMode(r.name, r.bytes)) { const why = pictureFileFormat(r.name, r.bytes); toast('problem' in why ? why.problem : `${r.name} is no picture`, 'warn'); return null; }
      return `r:${usePictures.getState().add({ file: r.name, bytes: r.bytes, from: 'picked', where: r.path.split(/[\\/]/).slice(-2)[0] })}`;
    } catch (e) { toast(`The file was not read: ${errorText(e)}`, 'err'); return null; }
  };
  const pickPictureRef = useRef(pickPicture);
  pickPictureRef.current = pickPicture;
  /** the folder of the main file, as paths in the project start with it ('' at the top) */
  const mainDir = () => ((main ?? '').includes('/') ? main!.slice(0, main!.lastIndexOf('/') + 1) : '');
  // (what the Templates are shown with: the SIDs, the templates' files the project has already)
  const tplTaken = useMemo(() => ASM_TEMPLATES.filter(t => paths.has(`${mainDir()}${t.file}`)).map(t => t.file), [paths, main]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { useAsmLink.getState().set({ tplSids: sidChoices }); }, [sidChoices]);
  useEffect(() => { useAsmLink.getState().set({ tplPictures: pictureChoices, tplPick: kind => pickPictureRef.current(kind) }); }, [pictureChoices]);
  useEffect(() => { useAsmLink.getState().set({ tplAnims: animChoices }); }, [animChoices]);
  useEffect(() => { useAsmLink.getState().set({ tplHw: hw }); }, [hw]);
  useEffect(() => { const was = useAsmLink.getState().tplTaken; if (was.join('/') !== tplTaken.join('/')) useAsmLink.getState().set({ tplTaken }); }, [tplTaken]);
  /** Add to the project (Macros and code → Templates): the template's file beside the main file (music: and its SID; a
   *  viewer: and its picture, whose template already there is written anew), imported there, the call of its init at the
   *  caret (on an empty line in its place, else after the caret's line, as far in as the code; with the caret above all
   *  code, first in the program). Its hardware registers and KERNAL routines as the project writes them (`hw`): by name, from
   *  include/c64-hardware.asm (written beside the main file when it is not there, and imported) or defined in the file,
   *  none the program defines already defined again */
  const addTemplate = async (id: AsmTemplateId, values: Record<string, number | string>, sid: AsmInputChoice | null) => {
    const t = ASM_TEMPLATES.find(x => x.id === id)!, path = `${mainDir()}${t.file}`, incPath = `${mainDir()}include/c64-hardware.asm`;
    if (!main || !kr) { toast('The project needs a main file first: + makes a source', 'warn'); return; }
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    const again = paths.has(path);
    if (again && !t.picture) { toast(`${path} is in the project already`, 'warn'); return; }
    let f: AsmTemplateFile;
    // (the SID beside the template's file, under its own name when the project has none of it yet)
    let sidPath = sid ? (sid.from === 'project' ? sid.file : `${mainDir()}${sid.file}`) : null;
    // (a picture goes in bitmaps/ and an animation in sprites/, or beside a main file in a folder; under a name of its own when
    // the project has another of that name)
    if (sid?.bytes && (t.picture || id === 'spriteanim') && sid.from !== 'project') {
      const at = mainDir().replace(/\/$/, ''), dirs = new Set(folder.entries.filter(e => e.dir).map(e => e.path)), o = { at: at || null, dirs, main };
      sidPath = asmDropPath(sid.file, { ...o, taken: new Set() });
      const there = files.find(f => f.path.toLowerCase() === sidPath!.toLowerCase());
      if (there) {
        const was = await kr.assemblerRead({ dir, path: there.path, as: 'bytes' }).then(r => r.bytes ?? null, () => null);
        sidPath = was && was.length === sid.bytes.length && was.every((v, i) => v === sid.bytes![i]) ? there.path : asmDropPath(sid.file, { ...o, taken: new Set(folder.entries.map(e => e.path)) });
      }
    }
    // (its name as the template's file reads it: beside it, or in a folder under it)
    const sidRel = sidPath && sidPath.startsWith(mainDir()) ? sidPath.slice(mainDir().length) : sidPath;
    const names = (check ?? useAsmLink.getState().check)?.names;
    try { f = asmTemplateFile(id, lang, values, sid?.bytes ? { file: sidRel!, bytes: sid.bytes } : null, { hw, have: n => names?.get(n) != null }); } catch (e) { toast(errorText(e), 'err'); return; }
    const newInc = f.include && !paths.has(incPath);
    try {
      if (sid?.bytes && sidPath && !paths.has(sidPath)) await kr.assemblerWrite({ dir, path: sidPath, bytes: sid.bytes });
      // (a viewer's file already there: its text in its editor, as one step to undo, written as typing is)
      const m = models.current[path], monaco = monacoRef.current;
      if (again && path in textsRef.current) {
        if (m && !m.isDisposed() && monaco) {
          applying.current = true;
          m.pushStackElement(); m.pushEditOperations([], [{ range: m.getFullModelRange(), text: f.text }], () => null); m.pushStackElement();
          applying.current = false;
        }
        setTexts(x => ({ ...x, [path]: f.text }));
        schedule(path);
      } else await kr.assemblerWrite({ dir, path, text: f.text });
      if (newInc) await kr.assemblerWrite({ dir, path: incPath, text: hardwareInclude({ hexCase: 'lower', assembler: lang === '64tass' ? '64tass' : 'kick' }) });
      await relist();
    } catch (e) { toast(`${path} was not written: ${errorText(e)}`, 'err'); return; }
    const imported = addToMain(f.include ? [path, incPath] : [path]);
    // the call at the caret, in a source of the project
    const a = act(), p = a.path, e = a.side ? ed2.current : ed.current, monaco = monacoRef.current, m = p ? models.current[p] : null;
    let called = false, atStart = false;
    if (!again && p && e && monaco && m && !m.isDisposed() && e.getModel() === m && ASM_SOURCE.test(p) && p !== path) {
      const pos = e.getPosition() ?? { lineNumber: m.getLineCount(), column: 1 };
      const L = pos.lineNumber, now = m.getLineContent(L), blank = !now.trim();
      const indentOf = (s: string) => /^\s*/.exec(s)![0];
      let indent = blank ? '' : indentOf(now);
      if (!indent) for (let l = blank ? L - 1 : L; l >= 1; l--) { const s = m.getLineContent(l); if (s.trim() && !/^\s*(\/\/|;)/.test(s) && indentOf(s)) { indent = indentOf(s); break; } }
      const line = `${indent || '        '}jsr ${t.init}`;
      // (the caret above all code, as in a program just opened: first in the program, where it runs)
      const c = check ?? useAsmLink.getState().check, start = c?.entry != null ? asmLineAt(c, c.entry) : null;
      const first = start && start.file === p && start.line <= m.getLineCount() ? asmStartCall(m.getLinesContent(), L, start.line, t.init) : null;
      const range = first ? new monaco.Range(start!.line, 1, start!.line, m.getLineMaxColumn(start!.line)) : blank ? new monaco.Range(L, 1, L, m.getLineMaxColumn(L)) : new monaco.Range(L, m.getLineMaxColumn(L), L, m.getLineMaxColumn(L));
      e.pushUndoStop();
      e.executeEdits('template', [{ range, text: first ? first.join('\n') : blank ? line : `\n${line}`, forceMoveMarkers: true }]);
      atStart = !!first;
      e.pushUndoStop();
      called = true;
    }
    // (where its names come from: the include, or the file itself and why)
    const named = f.include ? `; its registers and KERNAL routines by name from ${incPath}${newInc ? ', written' : ''}${imported.some(l => l.includes('c64-hardware.asm')) ? `, which ${main} imports now` : ''}`
      : f.defined.length ? `; the ${f.defined.length} register and routine name${f.defined.length === 1 ? '' : 's'} it uses defined in it${f.clash ? ` (not from include/c64-hardware.asm: the program defines ${f.clash} itself)` : ''}` : '';
    // (the picture is the project's now: it stays the one chosen)
    if (t.picture && sid?.bytes && sidPath) choosePicture(sid.file, sid.bytes, `p:${sidPath}`);
    if (again) { toast(`${t.title}: ${path} shows ${sidRel} now${sid && sidPath && !paths.has(sidPath) ? `, copied to ${sidPath}` : ''}${imported.some(l => l.includes(t.file)) ? `; ${main} imports it` : ''}`, 'ok'); return; }
    toast(`${t.title}: ${path} added${sid && sidPath && !paths.has(sidPath) ? ` with ${sidPath}` : ''}${imported.some(l => l.includes(t.file)) ? `, ${main} imports it` : ''}${called ? `, jsr ${t.init} put in ${atStart ? 'first in the program' : 'at the caret'}` : `: call ${t.init} from your code`}${t.frame ? `; your code goes in ${t.frame}` : ''}${t.each ? `; jsr ${t.each} once a frame plays it` : ''}${named}`, 'ok');
  };
  /** Add a test (the Tests tab): its @test and @expect lines above the routine at the caret (its label, or the nearest
   *  one above), as far in as that line, one step to undo; the caret on the value to fill in */
  const addTest = () => {
    const a = act(), p = a.path, e = a.side ? ed2.current : ed.current, monaco = monacoRef.current, m = p ? models.current[p] : null;
    if (!p || !e || !monaco || !m || m.isDisposed() || e.getModel() !== m || !ASM_SOURCE.test(p)) { toast('Open a source of the project and put the caret on a routine: the test goes above it', 'warn'); return; }
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    const pos = e.getPosition() ?? { lineNumber: 1, column: 1 };
    const r = asmRoutineAt(m.getLinesContent(), pos.lineNumber, check?.names ?? new Map());
    const at = r?.line ?? pos.lineNumber, indent = /^\s*/.exec(m.getLineContent(at))![0];
    const lines = asmTestLines(r?.name ?? 'routine', lang).map(l => indent + l);
    e.pushUndoStop();
    e.executeEdits('add-test', [{ range: new monaco.Range(at, 1, at, 1), text: `${lines.join('\n')}\n`, forceMoveMarkers: true }]);
    e.pushUndoStop();
    // (the caret after A= on the @test line: what to set first)
    const col = lines[0].lastIndexOf('A=') + 3;
    e.setSelection(new monaco.Selection(at, col, at, lines[0].length + 1)); e.revealLineInCenterIfOutsideViewport(at); e.focus();
    if (!r) toast('No routine above the caret: the test calls "routine", put its name in', 'info');
  };
  const insertCall = async (r: HwRoutine, o: AsmCallInsert) => {
    const a = act(), p = a.path, e = a.side ? ed2.current : ed.current, monaco = monacoRef.current, m = p ? models.current[p] : null;
    if (!p || !e || !monaco || !m || m.isDisposed() || e.getModel() !== m || !ASM_SOURCE.test(p) || !(p in textsRef.current)) { toast('Open a source of the project to put the call in: it goes at the caret', 'warn'); return; }
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    const pos = e.getPosition() ?? { lineNumber: m.getLineCount(), column: 1 };
    const L = pos.lineNumber, now = m.getLineContent(L), blank = !now.trim();
    // as far in as the code: the caret's line's, or (an empty line, a label's) the nearest line of code above it
    const indentOf = (t: string) => /^\s*/.exec(t)![0];
    let indent = blank ? '' : indentOf(now);
    if (!indent) for (let l = blank ? L - 1 : L; l >= 1; l--) { const t = m.getLineContent(l); if (t.trim() && !/^\s*(\/\/|;)/.test(t) && indentOf(t)) { indent = indentOf(t); break; } }
    if (!indent) indent = '        ';
    const lines = asmCallLines(r, lang, { ...o, indent });
    // on an empty line in its place, else after the caret's line
    const range = blank ? new monaco.Range(L, 1, L, m.getLineMaxColumn(L)) : new monaco.Range(L, m.getLineMaxColumn(L), L, m.getLineMaxColumn(L));
    e.pushUndoStop();
    e.executeEdits('kernal-call', [{ range, text: blank ? lines.join('\n') : `\n${lines.join('\n')}`, forceMoveMarkers: true }]);
    e.pushUndoStop();
    const first = blank ? L : L + 1, last = first + lines.length - 1;
    e.setPosition({ lineNumber: last, column: m.getLineMaxColumn(last) }); e.revealLineInCenterIfOutsideViewport(last); e.focus();
    // its name: kernal.asm names it (unless the program does already), the main file imports kernal.asm
    let named = '';
    if (o.name && (check ?? useAsmLink.getState().check)?.names.get(r.name) == null) {
      const dir0 = (main ?? p).includes('/') ? (main ?? p).slice(0, (main ?? p).lastIndexOf('/') + 1) : '', path = `${dir0}kernal.asm`;
      const label = asmKernalLabel(r, lang), km = models.current[path];
      const has = (t: string) => new RegExp(`^\\s*(\\.label\\s+)?${r.name}\\s*=`, 'm').test(t);
      if (km && !km.isDisposed()) {
        if (!has(km.getValue())) { const n = km.getLineCount(); editLines(path, km, [{ at: km.getLineContent(n) === '' ? n : n + 1, text: label }]); }
      } else if (paths.has(path)) { toast(`${path} is not read yet: ${r.name} is not named in it`, 'warn'); }
      else {
        try { await kr!.assemblerWrite({ dir, path, text: `${asmKernalHeader(lang)}${label}\n` }); await relist(); }
        catch (err) { toast(`${path} was not written: ${errorText(err)}`, 'err'); }
      }
      const imp = path === main ? [] : addToMain([path]);
      named = `; ${r.name} is named in ${path}${imp.length ? `, which ${main} imports now` : ''}`;
    }
    toast(`${lines.length === 1 ? `${r.name}'s call` : `${r.name}'s call and its registers`} put in ${p} line ${first}${lines.length > 1 ? `-${last}` : ''}${named}`, 'ok');
  };

  /* ---- Import: files of the PC's and of disk and tape images, as they are or made what a source uses (AsmImport) ---- */
  /** the dialog, opened on a folder of the list (Import here…) or for each file by its kind (null) */
  const [importAsk, setImportAsk] = useState<{ folder: string | null } | null>(null);
  const openImport = (into: string | null) => {
    if (!kr) return;
    setImportAsk({ folder: into || null });
  };
  const importFiles = async (r: AsmImportResult) => {
    setImportAsk(null);
    const made: string[] = [];
    for (const f of r.files) {
      try {
        const res = await kr!.assemblerWrite({ dir, path: f.path, ...(f.text != null ? { text: f.text } : { bytes: f.bytes! }) });
        made.push(f.path);
        // (a file a source may load: the check reads it from here)
        if (f.bytes && !ASM_TEXT.test(f.path)) { binTimes.current[f.path] = res.mtime; setBins(b => ({ ...b, [f.path]: f.bytes! })); }
      } catch (e) { toast(`${f.path} was not written: ${errorText(e)}`, 'err'); }
    }
    if (!made.length) return;
    await relist();
    if (r.main && made.includes(r.main)) onInfo('Main file', { main: r.main });
    // the sources made put in the program: an #import (64tass: .include) line each at the main file's end, in its
    // editor as one step to undo, written as typing is
    const include = r.main ? [] : r.include.filter(p => made.includes(p));
    const added = addToMain(include);
    if (r.open && made.includes(r.open)) openFile(r.open, { keep: ASM_SOURCE.test(r.open) });
    // a source made that the main file does not import: how the program takes it in
    const src = made.find(p => ASM_SOURCE.test(p) && p !== r.main && p !== main && !include.includes(p));
    const from = (main ?? '').includes('/') ? main!.slice(0, main!.lastIndexOf('/') + 1) : '';
    const rel = src && (!from || src.startsWith(from)) ? src.slice(from.length) : src;
    const how = added.length ? `; ${main} imports ${added.length === 1 ? 'it' : 'them'} at its end: ${added.join(', ')}`
      : src && !r.main ? `; ${lang === '64tass' ? `.include "${rel}"` : `#import "${rel}"`} in ${main ?? 'the main file'} puts ${rel} in the program` : '';
    toast(`Imported ${made.length === 1 ? made[0] : `${made.length} files`} into the project${r.main && made.includes(r.main) ? `, ${r.main} the main file` : ''}${how}${r.notes.length ? `. ${r.notes.slice(0, 2).join('. ')}` : ''}`, r.notes.some(n => /does not assemble|unpacked nothing/.test(n)) ? 'warn' : 'ok');
  };

  /** lines of a source changed (AsmLineEdits, each by the line it was on before any of them) in its editor's model: one
   *  step to undo, written as typing is */
  const editLines = (file: string, m: Monaco.editor.ITextModel, edits: readonly AsmLineEdit[]) => {
    const monaco = monacoRef.current;
    if (!monaco || !edits.length) return;
    const n = m.getLineCount(), end = (l: number) => m.getLineMaxColumn(l);
    const ops = edits.map((x): Monaco.editor.IIdentifiedSingleEditOperation => {
      if ('at' in x) return x.at <= n ? { range: new monaco.Range(x.at, 1, x.at, 1), text: `${x.text}\n` } : { range: new monaco.Range(n, end(n), n, end(n)), text: `\n${x.text}` };
      if ('remove' in x) return x.line < n ? { range: new monaco.Range(x.line, 1, x.line + 1, 1), text: '' } : { range: new monaco.Range(Math.max(1, x.line - 1), x.line > 1 ? end(x.line - 1) : 1, x.line, end(x.line)), text: '' };
      return { range: new monaco.Range(x.line, 1, x.line, end(x.line)), text: x.text };
    });
    applying.current = true;
    m.pushStackElement(); m.pushEditOperations([], ops, () => null); m.pushStackElement();
    applying.current = false;
    setTexts(x => ({ ...x, [file]: m.getValue() }));
    schedule(file);
  };
  /* ---- the Inspector's Multicolor: the block at an address drawn multicolour, hires or as the VIC registers say,
   * which its mark in the source says ---- */
  /** (the blocks at `mcs`' addresses: one in the Inspector, those a selection in the Graphics tab is in; each file's
   *  marks changed in one step to undo) */
  const setBlockMc = (mcs: readonly { at: Addr; mc: boolean | null }[]) => {
    const c = check ?? useAsmLink.getState().check;
    if (!c) return;
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    const byFile = new Map<string, Map<number, AsmLineEdit & { text: string }>>(), none: string[] = [];
    for (const { at, mc } of mcs) {
      const l = asmLineAt(c, at), m = l ? models.current[l.file] : null;
      if (!l || !m || m.isDisposed()) continue;
      const mark = asmBlockMarks([{ path: l.file, text: m.getValue() }]).marks.find(k => l.line > k.line && l.line < k.end);
      if (!mark) { none.push(`${l.file} line ${l.line}`); continue; }
      const e = asmMarkMcEdit(m.getLineContent(mark.line), mark.line, mc);
      if (!e || !('text' in e)) continue;
      if (!byFile.has(l.file)) byFile.set(l.file, new Map());
      byFile.get(l.file)!.set(mark.line, e);
    }
    if (none.length) toast(`${none.join(', ')} ${none.length === 1 ? 'has' : 'have'} no block mark: give ${none.length === 1 ? 'it' : 'them'} a type first (the Inspector's Type)`, 'warn');
    const done: string[] = [];
    for (const [file, edits] of byFile) {
      const m = models.current[file];
      if (!m || m.isDisposed()) continue;
      editLines(file, m, [...edits.values()]);
      for (const [line, e] of edits) done.push(`${file} line ${line} (${e.text.trim()})`);
    }
    if (done.length) {
      const mc = mcs[0].mc;
      toast(`${done.length === 1 ? 'The block is' : `${done.length} blocks are`} drawn ${mc == null ? 'as the VIC registers say' : mc ? 'multicolour' : 'hires'}: ${done.slice(0, 3).join(', ')}${done.length > 3 ? ', …' : ''}`, 'ok');
    }
  };

  /** the lines the Inspector's Type and count are of, after the editor's file changed (they moved, or their mark did) */
  const retarget = (file: string, m: Monaco.editor.ITextModel) => {
    const a = act(), e = a.side ? ed2.current : ed.current, s = e?.getSelection();
    if (!e || !s || e.getModel() !== m) return;
    const text = m.getValue();
    useAsmLink.getState().set({ blockTarget: asmTypeTarget(text, file, s.positionLineNumber, s.endLineNumber > s.startLineNumber ? { from: s.startLineNumber, to: s.endColumn === 1 ? s.endLineNumber - 1 : s.endLineNumber } : null, asmBlockMarks([{ path: file, text }]).marks) });
  };

  /* ---- the Inspector's Sprites and Chars: a sprite or charset block given another count, its last ones taken away or
   * empty ones put after them (asmBlockCountEdits), one step to undo. The edits are worked out from the check of the
   * text the editor has: a count asked for while that check is not done yet (a second click on + right after the
   * first) waits for it, and the last one asked for is made ---- */
  const countAsk = useRef<{ file: string; markLine: number; want: number; made: boolean } | null>(null);
  const setBlockCount = (want: number) => {
    const t = useAsmLink.getState().blockTarget;
    if (!t || t.markLine == null) return;
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    countAsk.current = { file: t.file, markLine: t.markLine, want, made: false };
    countNow();
  };
  /** the count of the block at the caret, as the check says it once it is of the editor's text, and a count asked for
   *  made then */
  const countNow = () => {
    const link = useAsmLink.getState(), t = link.blockTarget, m = t ? models.current[t.file] : null;
    const fresh = !!t && !!check && !!m && !m.isDisposed() && quiet[t.file]?.replace(/\r\n/g, '\n') === m.getValue(monacoRef.current?.editor.EndOfLinePreference.LF);
    // (the mark's lines as the text has them now: the target is set as the caret moves, and an undo may not move it)
    const text = fresh ? m!.getValue() : '', now = fresh && t!.markLine != null ? asmTypeTarget(text, t!.file, t!.markLine, null, asmBlockMarks([{ path: t!.file, text }]).marks) : null;
    const c = now && now.markLine === t!.markLine ? asmBlockCount(now, asmLineSpans(check!).get(t!.file)) : null;
    let ask = countAsk.current;
    // (the caret went to another block: what was asked of this one is dropped)
    if (ask && (!t || ask.file !== t.file || ask.markLine !== t.markLine)) ask = countAsk.current = null;
    if (ask && fresh) {
      if (ask.made || !c) ask = countAsk.current = null;
      else {
        ask.made = true;
        if (c.count !== ask.want) madeCount(c, ask.want, m!);
        if (countAsk.current?.made && c.count === ask.want) ask = countAsk.current = null;
      }
    }
    // (while the check is not done: the count it had of the same block, else none)
    const had = link.blockCount, keep = had && t && had.file === t.file && had.markLine === t.markLine ? had : null;
    useAsmLink.getState().set({ blockCount: fresh ? c : keep, blockCountWant: countAsk.current?.want ?? null });
  };
  /** the block given `want` sprites or chars in the editor (`c`: its count as the check of the editor's text says it) */
  const madeCount = (c: AsmBlockCount, want: number, m: Monaco.editor.ITextModel) => {
    const r = asmBlockCountEdits(m.getValue(), c, asmLineSpans(check!).get(c.file) ?? new Map(), want, lang);
    if ('problem' in r) { countAsk.current = null; toast(r.problem, 'warn'); return; }
    if (!r.edits.length) return;
    editLines(c.file, m, r.edits);
    retarget(c.file, m);
    const one = c.kind === 'sprite' ? 'sprite' : 'char', n = (k: number) => `${k} ${one}${k === 1 ? '' : 's'}`, k = Math.abs(want - c.count);
    const end = c.start + want * c.unit - 1;
    toast(want > c.count
      ? `${c.file}: ${n(want)} in the block now ($${h4(c.start)}–$${h4(end)}), ${k === 1 ? `an empty ${one}` : `${k} empty ${one}s`} after the last`
      : `${c.file}: ${n(want)} in the block now ($${h4(c.start)}–$${h4(end)}), the last ${k === 1 ? one : `${k} ${one}s`} taken away${r.gone.length ? ` with ${r.gone.length === 1 ? 'the label' : 'the labels'} ${r.gone.join(', ')}` : ''}`, 'ok');
  };
  // (again as the caret goes to other lines, and as the check is done: not a render of the view for each move of the caret)
  const countRef = useRef(countNow); countRef.current = countNow;
  useEffect(() => useAsmLink.subscribe((n, o) => { if (n.blockTarget !== o.blockTarget) countRef.current(); }), []);
  useEffect(() => { countNow(); }, [check, quiet]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- the Inspector's Type: the lines of the block at the caret given a type (their mark's word changed, the mark
   * taken away for code, or one put around them), one step to undo in the editor, written as typing is ---- */
  const setBlockType = (kind: BlockKind, enc: TextEncoding | null = null) => {
    const t = useAsmLink.getState().blockTarget, monaco = monacoRef.current;
    if (!t || !monaco) return;
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    const m = models.current[t.file];
    if (!m || m.isDisposed()) return;
    const edits = asmTypeEdits(m.getValue(), t, kind, lang, enc);
    if (!edits.length) return;
    editLines(t.file, m, edits);
    retarget(t.file, m);
    const lines = t.from === t.to ? `line ${t.from}` : `lines ${t.from}–${t.to}`, cm = lang === '64tass' ? ';' : '//';
    const said = `${kind}${kind === 'text' && enc ? ` ${enc}` : ''}`, name = kind === 'text' ? asmTypeChoiceOf(kind, enc).label : kindInfo(kind).label, what = name[0].toLowerCase() + name.slice(1);
    toast(kind === 'code' ? `${t.file} ${lines} are code now: their mark (${cm} @block ${t.kind} … ${cm} @end) is taken away`
      : t.markLine != null ? `${t.file} ${lines} are ${what} now: their mark on line ${t.markLine} says ${cm} @block ${said}`
        : `${t.file} ${lines} are ${what} now: ${cm} @block ${said} … ${cm} @end around them`, 'ok');
  };

  /* ---- Export to a disk image: the program and the project's files on a D64 or D81 (AsmDiskExport) ---- */
  const [diskAsk, setDiskAsk] = useState<{ start: string | null } | null>(null);
  const [diskBusy, setDiskBusy] = useState<string | null>(null);
  const openDisk = (start: string | null) => { if (kr && main) setDiskAsk({ start }); else if (!main) toast('There is no source to build: + makes one', 'warn'); };
  /** a file's bytes for the disk: a source's as the editor has it, data as the check read it, else from the folder */
  const diskRead = async (path: string): Promise<Uint8Array | null> => {
    if (path in textsRef.current) return new TextEncoder().encode(textsRef.current[path]);
    const b = bins[path];
    if (b instanceof Uint8Array) return b;
    try { return (await kr!.assemblerRead({ dir, path, as: 'bytes' })).bytes ?? null; } catch { return null; }
  };
  const makeDisk = async (c: AsmDiskChoice) => {
    if (!kr || !main) return;
    let files = c.files;
    // the program as the project's assembler builds it (what Run builds)
    if (files.some(f => !f.path)) {
      setDiskBusy(`Building ${main} with ${tool}…`);
      let b: Awaited<ReturnType<typeof doBuild>> = null;
      try { b = await doBuild(true); } finally { setDiskBusy(null); }
      if (!b) return;
      files = files.map(f => (f.path ? f : { ...f, bytes: b!.prg }));
    }
    const img = asmDiskImage(c.kind, c.name, c.id, files.map(f => ({ name: f.name, type: f.type, bytes: f.bytes! })));
    if ('problem' in img) { toast(`The disk was not made: ${img.problem}`, 'err'); return; }
    const stem = main.replace(/^.*\//, '').replace(/\.[^.]*$/, '') || 'program';
    const what = `${files.length} file${files.length === 1 ? '' : 's'} (${files.map(f => f.name).slice(0, 4).join(', ')}${files.length > 4 ? ', …' : ''}), ${img.used} block${img.used === 1 ? '' : 's'}, ${img.free} free`;
    let full: string;
    if (c.where === 'out') {
      const path = `${main.includes('/') ? `${main.slice(0, main.lastIndexOf('/'))}/` : ''}out/${stem}.${c.kind}`;
      try { await kr.assemblerWrite({ dir, path, bytes: img.bytes }); } catch (e) { toast(`The disk was not written: ${errorText(e)}`, 'err'); return; }
      await relist();
      full = `${dir.replace(/[\\/]+$/, '')}\\${path.replace(/\//g, '\\')}`;
      toast(`Made ${path}: ${what}`, 'ok');
    } else {
      let r: { path: string } | null = null;
      try { r = await kr.saveFile({ name: `${stem}.${c.kind}`, bytes: img.bytes, title: 'Export to a disk image' }); } catch (e) { toast(`The disk was not saved: ${errorText(e)}`, 'err'); return; }
      if (!r) return;
      full = r.path;
      toast(`Exported ${r.path}: ${what}`, 'ok');
    }
    setDiskAsk(null);
    if (!c.run) return;
    try { const r = await kr.run({ prgPath: full, ...(c.sids.length ? { sids: c.sids } : {}) }); toast(`VICE started ${fileName(full)}: it autostarts ${files[0].name}${r.sids?.length ? `, its SIDs ${sidsNamed(r.sids)}` : ''}`, 'ok'); }
    catch (e) { toast(`VICE did not start: ${errorText(e)} (Settings → Toolchain)`, 'err'); }
  };

  /* ---- Insert block: sprites, a charset, a bitmap, a screen, music or data, in the source where the caret is ---- */
  /** (`path`, `side`: the source and the editor it goes in, the one used when it was asked for) */
  /** (`sb`: what a script block's dialog works on, read when it was asked for: the source's text, the line a new block
   *  goes before or the block to change, the program as the sources made it then; `startScript`: the kind is Script) */
  /** (`label`: the name a comment block is for, the label of the caret's line or the next one below; `startComment`: the kind is Comment) */
  const [blockAsk, setBlockAsk] = useState<{ kind?: AsmBlockKind; lib?: LibraryRef | null; path: string; side: boolean; enc: string; startScript?: boolean; label: string; startComment?: boolean;
    sb?: { text: string; at: number; block: AsmScriptBlock | null; world: BlockWorld; vfs: Vfs; check: AsmCheck | null } | null } | null>(null);
  const askBlock = (kind?: AsmBlockKind, lib?: LibraryRef, comment?: boolean, script?: boolean) => {
    const a = act(), p = a.path;
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    if (!p || !(p in textsRef.current) || !ASM_SOURCE.test(p)) { toast('Open a source to put the block in: it goes where the caret is', 'warn'); return; }
    // (the text encoding the source has where the block goes: a text block puts it back after its lines)
    const m = models.current[p], line = Math.min(a.e?.getPosition()?.lineNumber ?? m?.getLineCount() ?? 1, m?.getLineCount() ?? 1);
    // (a script block: the sources as they are now; a new one goes before the script block the caret is in, not into it)
    const n = main ? blockNow() : null, inside = n ? asmScriptBlockAt(asmScriptBlocks(n.files).blocks, p, line) : null;
    const text = m?.getValue() ?? textsRef.current[p] ?? '';
    setBlockAsk({ kind, lib: lib ?? null, path: p, side: a.side, enc: asmEncodingAt(text, line, lang), label: commentLabelAt(text, line, lang), ...(comment ? { startComment: true } : {}), ...(script ? { startScript: true } : {}),
      sb: n ? { text: n.texts[p] ?? '', at: inside ? inside.line : line, block: null, world: n.world, vfs: n.vfs, check: n.check } : null });
  };
  /* ---- script blocks (spec 10.7): a block of the source that calls a script and holds the tables it gave ---- */
  /** the sources as the editors have them now, and the program they make (the check is a moment behind the keys);
   *  `more`: a file the Assembler has not read yet (one a block just put in imports) */
  const blockNow = (more: Vfs = {}) => {
    const now: Record<string, string> = { ...textsRef.current };
    for (const [p, m] of Object.entries(models.current)) if (p in now && !m.isDisposed()) now[p] = m.getValue();
    const vfs: Vfs = { ...now, ...bins, ...more, ...importedRef.current };
    const files = Object.entries(now).filter(([p]) => ASM_SOURCE.test(p)).map(([path, text]) => ({ path, text }));
    let c: AsmCheck | null = null;
    if (main && main in now) { try { c = checkAsm(vfs, main, lang, { args }); } catch { c = null; } }
    return { texts: now, vfs, files, check: c, world: blockWorld(c, files, lang, fmt.current.rules) };
  };
  /** A block's script run with the block's inputs, in the scripts' worker: it is given the program as the check has it
   *  (its bytes and names) and the inputs, and what it gives with block.output comes back. Nothing else it asks for is
   *  done (said in `notes`); a run that goes on for more than half a minute is stopped. */
  const runBlockScript = async (s: BlockScript, inputs: Record<string, unknown>, c: AsmCheck | null, outputs?: readonly string[], room: number | null = null): Promise<BlockRan> => {
    if (useScripts.getState().running) return { problem: 'another script is running: wait for it, or stop it in the Scripts tab' };
    const files: { load: number; bytes: Uint8Array }[] = [];
    if (c) { const w = c.asm.written; for (let a = 0; a < 0x10000; a++) if (w[a]) { let e = a; while (e < 0x10000 && w[e]) e++; files.push({ load: a, bytes: c.asm.mem.slice(a, e) }); a = e; } }
    const env = { files, names: new Map(c?.names ?? []) };
    const script = { source: s.source, lang, ...(s.code ? { code: s.code } : {}), pads: [] };
    const ok = checkScript(env, script);
    if (!ok.ok) { const e = ok.problems.find(x => x.level === 'error'); return { problem: `the script "${s.name}" does not check out${e?.line ? ` (line ${e.line})` : ''}: ${e?.msg ?? 'it cannot run'}` }; }
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; stopScript(); }, BLOCK_RUN_MS);
    useScripts.getState().set({ running: `block:${s.name}` });
    try {
      const r = await runScriptInWorker(env, script, { block: { inputs, assembler: lang === '64tass' ? '64tass' : 'kickass', ...(outputs ? { outputs: [...outputs] } : {}), room }, ...(/\bassembler\b/.test(s.source) ? { assembler: scriptDataRef.current() } : {}) });
      const prints = r.prints ?? [];
      if (r.error) return { problem: `the script stopped${r.error.line ? ` on its line ${r.error.line}` : ''}: ${r.error.msg}`, prints };
      const asked = [r.made?.length && 'files saved', r.exports && 'an export', r.builds?.length && 'a build', r.plays?.length && 'music played', r.library?.length && 'items for the library', r.snapshot && 'a snapshot kept', r.scripts?.length && 'changes to the scripts',
        r.disk && 'a disk mounted', r.tape && 'a tape inserted', r.cartridge && 'a cartridge started', r.assembler && 'changes to the Assembler project', r.debug && 'the debugger', (r.changes.length || r.actions?.length) && 'changes to the program'].filter((x): x is string => !!x);
      return { block: r.block ?? null, prints, notes: asked.length ? [`The script also asked for ${asked.join(', ')}: a block's run writes its own lines and nothing else, so that was left undone.`] : [] };
    } catch (e) {
      const msg = errorText(e);
      return { problem: msg === 'stopped' ? (timedOut ? `the script ran for more than ${BLOCK_RUN_MS / 1000} seconds and was stopped` : 'the script was stopped') : `the script did not run: ${msg}` };
    } finally { clearTimeout(timer); useScripts.getState().set({ running: null }); }
  };
  /** A block's lines put in the source, one step of its undo: in place of the block as it was, or before the line a
   *  new one goes at. `text0`: the source as it was when the block's inputs were read (changed since: nothing is written).
   *  `swap`: the lines of the source the block goes in place of (a block of graphics given a script: its own lines, which
   *  the plan has with the script block's head around them). */
  /** (`extra`: lines put in with it, before a line of the source as it was: the copy of a block's own data its script
   *  is given, in the same undo step) */
  /** (`said`: what the script printed first, put after what was written: a template says what it made and why, as
   *  that a colour RAM for each frame had no room; `join`: the edit is in the undo step of the one just before it, a
   *  block Insert block put in; `inserted`: the block went in just now, so it is said to be inserted, not updated) */
  const applyScriptBlock = (plan: ScriptBlockPlan, p: string, text0: string, what: string, swap?: { from: number; to: number; before?: string[] }, stay = false, said?: string, opts: { join?: boolean; inserted?: boolean; extra?: { at: number; lines: readonly string[] } | null } = {}): boolean => {
    const monaco = monacoRef.current, m = models.current[p];
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return false; }
    if (!plan.ok || !monaco || !m || m.isDisposed()) { toast('The source is not open any more', 'warn'); return false; }
    if (m.getValue() !== text0) { toast('The source was changed while the script ran: nothing was written. Run the block again', 'warn'); return false; }
    const body = plan.text.replace(/\n$/, '');
    let range: Monaco.Range, text: string, at: number;
    if (swap) { range = new monaco.Range(swap.from, 1, swap.to, m.getLineMaxColumn(swap.to)); text = swap.before?.length ? [...swap.before, body].join('\n') : body; at = swap.from; }
    else if (plan.edit) { range = new monaco.Range(plan.edit.from, 1, plan.edit.to, m.getLineMaxColumn(plan.edit.to)); text = body; at = plan.edit.from; }
    else {
      const n = m.getLineCount();
      // (after the last line, when that has text: a new line first)
      const past = plan.at > n && !!m.getLineContent(n).trim(), line = Math.max(1, Math.min(plan.at, n));
      // an empty line before it and after it, where the lines next to it have text
      const before = line > 1 && m.getLineContent(line - 1).trim() ? '\n' : '', after = m.getLineContent(line).trim() ? '\n' : '';
      if (past) { const c = m.getLineMaxColumn(n); range = new monaco.Range(n, c, n, c); text = `\n\n${body}\n`; at = n + 2; }
      else { range = new monaco.Range(line, 1, line, 1); text = `${before}${body}\n${after}`; at = line + (before ? 1 : 0); }
    }
    const edits: { range: Monaco.Range; text: string; forceMoveMarkers: boolean }[] = [], extra = opts.extra;
    if (extra?.lines.length) {
      // (right after the block: with its lines; else an edit of its own)
      const n = m.getLineCount(), more = extra.lines.join('\n');
      if (extra.at === range.endLineNumber + 1) text = `${text}\n${more}`;
      else if (extra.at <= n) edits.push({ range: new monaco.Range(extra.at, 1, extra.at, 1), text: `${more}\n`, forceMoveMarkers: true });
      else edits.push({ range: new monaco.Range(n, m.getLineMaxColumn(n), n, m.getLineMaxColumn(n)), text: `\n${more}`, forceMoveMarkers: true });
    }
    edits.unshift({ range, text, forceMoveMarkers: true });
    // (`stay`: the caret on the block's first mark of graphics, so that the Inspector still shows the block; the editor
    //  not focused, which would fold the Inspector's drawer in a narrow window)
    if (stay) { const ls = text.split('\n'), head = Math.max(0, ls.findIndex(l => /^\s*(?:\/\/|;)\s*@script\b/.test(l))), k = ls.findIndex((l, i) => i >= head && /^\s*(?:\/\/|;)\s*@block\b/.test(l)); if (k >= 0) at += k; }
    const e = [ed.current, ed2.current].find(x => x?.getModel() === m) ?? null;
    if (e) { if (!opts.join) e.pushUndoStop(); e.executeEdits('script-block', edits); e.pushUndoStop(); e.setPosition({ lineNumber: at, column: 1 }); e.revealLineInCenterIfOutsideViewport(at); if (!stay) e.focus(); }
    else { if (!opts.join) m.pushStackElement(); m.pushEditOperations([], edits, () => null); m.pushStackElement(); }
    // (its tables folded: the lines just written, from the line the edit starts at)
    foldTables(p, tablesIn(m.getValue(), range.startLineNumber, range.startLineNumber + text.split('\n').length - 1));
    const printed = said ? `. The script printed: ${said.length > 240 ? `${said.slice(0, 239)}…` : said}` : '';
    toast(`${(plan.edit || swap) && !opts.inserted ? 'Updated' : 'Inserted'} the ${what}: ${plan.outputs.map(o => `${o.label} (${o.what})`).join(', ')}${plan.warnings.length ? `. ${plan.warnings[0]}` : ''}${printed}`, plan.warnings.length ? 'warn' : 'ok');
    return true;
  };
  /** the dialog of the script block on a line of a file */
  const editScriptBlock = (file: string, line: number) => {
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    const n = blockNow(), b = asmScriptBlockAt(asmScriptBlocks(n.files).blocks, file, line), m = models.current[file];
    if (!b || !m) { toast('There is no script block on that line any more', 'info'); return; }
    setBlockAsk({ path: file, side: ed2.current?.getModel() === m && ed.current?.getModel() !== m, enc: '', label: '', lib: null, sb: { text: n.texts[file] ?? '', at: b.line, block: b, world: n.world, vfs: n.vfs, check: n.check } });
  };
  /** Run again: the script block on a line of a file run as the source has it, and its lines written anew. Lines changed
   *  by hand are not written over from here: the block's dialog asks (`inspector`: they are, the Inspector's Run says so,
   *  and the caret stays on the block's graphics). */
  const blockRunning = useRef(false);
  /** the block whose script runs now (`file:line` of its @script): its row in Scripts in the code shows it */
  const [blockBusy, setBlockBusy] = useState<string | null>(null);
  const rerunScriptBlock = async (file: string, line: number, inspector = false, script?: BlockScriptChoice) => {
    const over = inspector;
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    if (blockRunning.current) { toast('A script block is running: wait for it', 'info'); return; }
    if (!main) { toast('There is no main file yet: the block\'s tables cannot be checked in the program', 'warn'); return; }
    const n = blockNow(), b = asmScriptBlockAt(asmScriptBlocks(n.files).blocks, file, line), text0 = n.texts[file] ?? '';
    if (!b) { toast('There is no script block on that line any more', 'info'); return; }
    // (a script given: the one changed this moment, before the project's scripts here have it)
    const find = (name: string) => (script && script.name === name ? script : findScript(name));
    const s = find(b.script);
    if (!s) { toast(`No script is called "${b.script}" (JavaScript or Python, in the project or the library): Edit… over the block chooses another`, 'warn'); return; }
    const name = blockName(b);
    if (!over && scriptBlockEdited(text0, b)) { toast(`The lines of the script block ${name} were changed by hand since the script wrote them: its dialog asks before they are written over`, 'info'); editScriptBlock(file, line); return; }
    blockRunning.current = true;
    setBlockBusy(`${file}:${b.line}`);
    try {
      let said: string | undefined;
      // (scripts in series: each runs in its turn, the last one's first line is what is said)
      const { plan } = await scriptBlockRun(scriptBlockJob(n.world, b, s, find), { vfs: n.vfs, main, args }, async (inputs, prep, step) => { const x = await runBlockScript(step.script, inputs, n.check, step.outputs, prep.room?.bytes ?? null); said = firstPrint(x); return x; });
      if (!plan.ok) { toast(`The script block ${name} was not written: ${plan.problems[0] ?? 'it could not be run'}${plan.problems.length > 1 ? ` (and ${plan.problems.length - 1} more: Edit… over the block shows them)` : ''}`, 'warn'); return; }
      if (plan.newText === text0) { toast(`The script block ${name} is as its ${b.then.length ? 'scripts' : 'script'} and inputs make it: nothing changed`, 'ok'); return; }
      applyScriptBlock(plan, file, text0, `script block ${name}`, undefined, inspector, inspector ? said : undefined);
    } catch (e) { toast(`The script block ${name} could not be run: ${errorText(e)}`, 'err'); }
    finally { blockRunning.current = false; setBlockBusy(null); }
  };
  /* ---- script blocks for an AI client (MCP, spec 13.11: script_blocks, script_block) ---- */
  /** the scripts a block can call as a client is told them: the project's and the library's, and the templates that
   *  declare an output (a copy is added to the project when a block that calls one is written) */
  const clientScripts = (): McpBlockScript[] => [
    ...blockScripts.filter((s): s is BlockScriptChoice & { code: 'js' | 'py' } => s.code === 'js' || s.code === 'py').map(s => ({ name: s.name, source: s.source, code: s.code, from: s.from })),
    ...BLOCK_TEMPLATES.map(t => ({ name: t.name, source: t.source, code: t.code as 'js' | 'py', from: 'template' as const, title: t.title })),
  ];
  /** the blocks of the sources as the editors have them now, each with how it stands, and those scripts */
  const clientBlockInfo = () => {
    const n = blockNow(), scripts = clientScripts();
    let blocks: ScriptBlockStatus[] = [];
    try { blocks = scriptBlockStates(n.world, asmScriptBlocks(n.files).blocks, name => mcpBlockFind(scripts, name)); } catch { /* the scripts are listed without them */ }
    return { blocks, scripts };
  };
  /** A block a client asked for, run as Run and insert and Run and update run one: its job made of what was asked
   *  (core mcpBlockJob), its scripts run in turn in the scripts' worker, and what they gave made the block's lines and
   *  checked in the sources. Nothing is written here: the app shows the user the lines first. */
  const clientBlockRun = async (ask: McpBlockAsk): Promise<AsmBlockRan> => {
    if (dbgRef.current) return { error: 'The Assembler is debugging the program, and its sources cannot change meanwhile. Stop it first (debug with the action stop), then ask again. Nothing was run.' };
    if (blockRunning.current) return { error: 'A script block is running in Mimir now: ask again in a moment. Nothing was run.' };
    if (!main) return { error: 'The project has no main file yet, so a block\'s lines cannot be checked in the program: asm_write makes a source first. Nothing was run.' };
    const n = blockNow(), made = mcpBlockJob(n.world, ask, clientScripts());
    if ('error' in made) return made;
    blockRunning.current = true;
    setBlockBusy(`${made.job.file}:${made.line}`);
    try {
      const prints: string[] = [];
      const { plan } = await scriptBlockRun(made.job, { vfs: n.vfs, main, args }, async (inputs, prep, step) => {
        const x = await runBlockScript(step.script, inputs, n.check, step.outputs, prep.room?.bytes ?? null);
        for (const p of x.prints ?? []) prints.push(made.job.then?.length ? `${step.script.name}: ${p}` : p);
        return x;
      });
      return { made, plan, prints };
    } catch (e) { return { error: `The script block ${made.name} could not be run: ${errorText(e)}. Nothing was written.` }; }
    finally { blockRunning.current = false; setBlockBusy(null); }
  };
  const clientBlockInfoRef = useRef(clientBlockInfo); clientBlockInfoRef.current = clientBlockInfo;
  const clientBlockRunRef = useRef(clientBlockRun); clientBlockRunRef.current = clientBlockRun;
  useEffect(() => {
    useAsmLink.getState().set({ blockInfo: () => clientBlockInfoRef.current(), blockRun: ask => clientBlockRunRef.current(ask) });
    return () => useAsmLink.getState().set({ blockInfo: () => null, blockRun: () => Promise.resolve({ error: 'The Assembler tab has no folder open: there is no source to put a script block in. Nothing was run.' }) });
  }, []);
  /* ---- a script block deleted (spec 10.7, Skriptblock → Ta bort): from its lens (✕ Delete…) or its row in Scripts in
   * the code; what refers to the names its lines define is shown first (AsmDeleteBlock, core scriptBlockRemoval), and
   * Delete takes its lines out of the editor, one step to undo ---- */
  const [delAsk, setDelAsk] = useState<{ file: string; line: number } | null>(null);
  /** the sources as the editors have them now */
  const filesNow = () => {
    const now: Record<string, string> = { ...textsRef.current };
    for (const [p, m] of Object.entries(models.current)) if (p in now && !m.isDisposed()) now[p] = m.getValue();
    return Object.entries(now).filter(([p]) => ASM_SOURCE.test(p)).map(([path, text]) => ({ path, text }));
  };
  const askDeleteBlock = (file: string, line: number) => {
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    if (blockRunning.current) { toast('A script block is running: wait for it', 'info'); return; }
    // (the block shown, the focus left for the dialog: its Cancel)
    openFile(file, { line, soft: true });
    setDelAsk({ file, line });
  };
  // (what the block is and who names it, as the sources are when it is asked)
  const delInfo = useMemo(() => {
    if (!delAsk) return null;
    const files = filesNow(), b = asmScriptBlockAt(asmScriptBlocks(files).blocks, delAsk.file, delAsk.line);
    return b ? { b, r: scriptBlockRemoval(files, lang, b) } : null;
  }, [delAsk]); // eslint-disable-line react-hooks/exhaustive-deps
  const deleteBlock = () => {
    const ask = delAsk, monaco = monacoRef.current;
    setDelAsk(null);
    if (!ask || !monaco) return;
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    const m = models.current[ask.file];
    if (!m || m.isDisposed()) { toast('The source is not open any more', 'warn'); return; }
    const files = filesNow(), b = asmScriptBlockAt(asmScriptBlocks(files).blocks, ask.file, ask.line);
    if (!b) { toast('There is no script block on that line any more', 'info'); return; }
    takeOut(m, ask.file, scriptBlockRemoval(files, lang, b), `script block ${blockName(b)}`);
  };
  /** a deleted block's lines taken out of the editor, one step to undo, and who still names it said */
  const takeOut = (m: Monaco.editor.ITextModel, file: string, r: ScriptBlockRemoval & { keep?: string | null }, what: string) => {
    const monaco = monacoRef.current!, n = m.getLineCount(), end = (l: number) => m.getLineMaxColumn(l);
    // (its lines and the line break after them; at the file's end the one before them)
    const range = r.to < n ? new monaco.Range(r.from, 1, r.to + 1, 1) : r.from > 1 ? new monaco.Range(r.from - 1, end(r.from - 1), n, end(n)) : new monaco.Range(1, 1, n, end(n));
    // (a line that stays, its `* =`, is left in their place)
    const text = r.keep == null ? '' : r.to < n ? `${r.keep}\n` : r.from > 1 ? `\n${r.keep}` : r.keep;
    applying.current = true;
    m.pushStackElement(); m.pushEditOperations([], [{ range, text }], () => null); m.pushStackElement();
    applying.current = false;
    setTexts(x => ({ ...x, [file]: m.getValue() }));
    schedule(file);
    const k = r.refs.length, places = [...new Set(r.refs.map(x => `${x.file} line ${x.line}`))];
    toast(`The ${what} is deleted (${file} lines ${r.from}–${r.to})${k ? `: ${places.slice(0, 3).join(', ')}${places.length > 3 ? ` and ${places.length - 3} more` : ''} still name${places.length === 1 ? 's' : ''} ${[...new Set(r.refs.map(x => x.name))].join(', ')}` : ''}. Ctrl+Z puts it back`, k ? 'warn' : 'ok');
  };

  /* ---- a script block copied (spec 10.7, Skriptblock → Kopiera): from its lens (⧉ Copy…) or its row in Scripts in the
   * code; the name of the copy is asked (AsmCopyBlock, core scriptBlockCopy), and the block's scripts are run with the
   * same inputs for a new block right after it, one step to undo ---- */
  const [copyAsk, setCopyAsk] = useState<{ job: ScriptBlockJob; block: AsmScriptBlock; name: string; edited: boolean } | null>(null);
  /** the job of the block on a line, as the sources are now (or why it cannot be copied) */
  const copyJob = (file: string, line: number) => {
    const n = blockNow(), b = asmScriptBlockAt(asmScriptBlocks(n.files).blocks, file, line);
    if (!b) return 'There is no script block on that line any more';
    const s = findScript(b.script);
    if (!s) return `No script is called "${b.script}" (JavaScript or Python, in the project or the library): Edit… over the block chooses another`;
    return { n, b, job: scriptBlockJob(n.world, b, s, findScript) };
  };
  const askCopyBlock = (file: string, line: number) => {
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    if (blockRunning.current) { toast('A script block is running: wait for it', 'info'); return; }
    if (!main) { toast('There is no main file yet: the block\'s tables cannot be checked in the program', 'warn'); return; }
    const c = copyJob(file, line);
    if (typeof c === 'string') { toast(c, 'warn'); return; }
    // (the block shown, the focus left for the dialog: its name)
    openFile(file, { line: c.b.line, soft: true });
    setCopyAsk({ job: c.job, block: c.b, name: c.b.outs.length ? scriptBlockCopyName(c.n.world, c.b) : '', edited: scriptBlockEdited(c.job.text, c.b) });
  };
  const copyBlock = async (name: string): Promise<string | null> => {
    const ask = copyAsk;
    if (!ask || !main) return 'There is no script block to copy any more';
    if (dbgRef.current) return 'Stop debugging first: the code cannot change while it is debugged';
    if (blockRunning.current) return 'A script block is running: wait for it';
    const c = copyJob(ask.block.file, ask.block.line);
    if (typeof c === 'string') return c;
    const made = scriptBlockCopy(c.job, name);
    if (made.problem) return made.problem;
    blockRunning.current = true;
    setBlockBusy(`${c.b.file}:${c.b.line}`);
    try {
      const { plan } = await scriptBlockRun(made.job, { vfs: c.n.vfs, main, args }, (inputs, prep, step) => runBlockScript(step.script, inputs, c.n.check, step.outputs, prep.room?.bytes ?? null));
      if (!plan.ok) return `The copy was not written: ${plan.problems[0] ?? 'the script could not be run'}${plan.problems.length > 1 ? ` (and ${plan.problems.length - 1} more)` : ''}`;
      if (!applyScriptBlock(plan, c.b.file, c.job.text, `copy of the script block ${blockName(c.b)}`)) return 'The copy was not written: the source changed while the script ran, or is not open any more';
      setCopyAsk(null);
      return null;
    } catch (e) { return `The copy could not be made: ${errorText(e)}`; }
    finally { blockRunning.current = false; setBlockBusy(null); }
  };

  /* ---- a marked block with no script copied or deleted (spec 10.7, Kopiera och ta bort block utan skript): the line
   * over its @block has ⧉ Copy… and ✕ Delete… too, with the same two dialogs (core asm-block-edit) ---- */
  const [markAsk, setMarkAsk] = useState<{ op: 'copy' | 'delete'; world: BlockWorld; vfs: Vfs; b: AsmBlockLines } | null>(null);
  const askMark = (op: 'copy' | 'delete', file: string, line: number) => {
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    if (blockRunning.current) { toast('A script block is running: wait for it', 'info'); return; }
    const { world, vfs, texts: now } = blockNow(), mark = asmBlockMarks(world.files).marks.find(m => m.file === file && m.line === line);
    if (!mark) { toast('There is no marked block on that line any more', 'info'); return; }
    const b = asmBlockLines(now[file], mark, lang);
    // (the block shown, the focus left for the dialog)
    openFile(file, { line, soft: true });
    if ('problem' in b) { toast(b.problem, 'warn'); return; }
    setMarkAsk({ op, world, vfs, b });
  };
  const askCopyMark = (file: string, line: number) => askMark('copy', file, line), askDeleteMark = (file: string, line: number) => askMark('delete', file, line);
  const markInfo = useMemo(() => {
    if (!markAsk) return null;
    const { world, b } = markAsk, removal = asmBlockRemoval(world.files, lang, b), name = asmBlockCopyName(world, b), copy = asmBlockCopy(world, b, name);
    const called = copy.names[0].from ? copy.names.map(n => n.from).find(n => copy.names.every(x => x.from.startsWith(n))) ?? copy.names[0].from : '';
    return { removal, name, org: copy.org, what: `${b.mark.kind} block${called ? ` ${called}` : ''}` };
  }, [markAsk]); // eslint-disable-line react-hooks/exhaustive-deps
  /** the source's model while it is as it was when it was asked (null, and said, when it is not) */
  const markModel = (): Monaco.editor.ITextModel | null => {
    const file = markAsk?.b.mark.file, m = file ? models.current[file] : null;
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return null; }
    if (!m || m.isDisposed() || m.getValue() !== markAsk!.world.files.find(f => f.path === file)?.text) { toast('The source has changed since, or is not open any more: nothing was written. Try again', 'warn'); return null; }
    return m;
  };
  const deleteMark = () => {
    const m = markModel();
    setMarkAsk(null);
    if (m && markAsk && markInfo) takeOut(m, markAsk.b.mark.file, markInfo.removal, markInfo.what);
  };
  const copyMark = (name: string): string | null => {
    const m = markModel(), monaco = monacoRef.current;
    if (!m || !monaco || !markAsk || !markInfo) return 'The copy was not written: the source has changed since, or is not open any more';
    const c = asmBlockCopy(markAsk.world, markAsk.b, name), col = m.getLineMaxColumn(c.after);
    if (c.problem) return c.problem;
    const edits = [{ range: new monaco.Range(c.after, col, c.after, col), text: `\n${c.lines.join('\n')}`, forceMoveMarkers: true }];
    const e = [ed.current, ed2.current].find(x => x?.getModel() === m) ?? null;
    setMarkAsk(null);
    if (e) { e.pushUndoStop(); e.executeEdits('marked-block', edits); e.pushUndoStop(); e.setPosition({ lineNumber: c.at, column: 1 }); e.revealLineInCenterIfOutsideViewport(c.at); e.focus(); }
    else { m.pushStackElement(); m.pushEditOperations([], edits, () => null); m.pushStackElement(); }
    // (among blocks at addresses of their own there may be no room for it: said at once)
    let wrong: string | null = null;
    if (main && markAsk.world.check?.ok) { try { wrong = checkAsm({ ...markAsk.vfs, [markAsk.b.mark.file]: m.getValue() }, main, lang, { args }).problems[0]?.msg ?? null; } catch { /* the check says it */ } }
    toast(`The ${markInfo.what} is copied: ${c.names.map(n => n.to).join(', ')} (${markAsk.b.mark.file} line ${c.at}).${wrong ? ` The program does not assemble with it there: ${wrong}. Move the copy to where there is room, or` : ''} Ctrl+Z takes it out`, wrong ? 'warn' : 'ok');
    return null;
  };

  /* ---- a marked block of music or graphics moved in memory (spec 10.7, Flytta musiken, Flytta grafiken): the line over it
   * has ⇄ Move…, and the Inspector's Type a button (AsmMoveMusic, core asm-music-move; AsmMoveGfx, core asm-gfx-move) ---- */
  const [gfxMoveAsk, setGfxMoveAsk] = useState<{ world: BlockWorld; vfs: Vfs; check: AsmCheck; g: AsmGfxBlock; pic: AsmPicture | null; name: string; parts: AsmMemoryPart[]; shown: number[] } | null>(null);
  const [moveAsk, setMoveAsk] = useState<{ world: BlockWorld; vfs: Vfs; check: AsmCheck; b: AsmBlockLines; name: string; parts: AsmMemoryPart[] } | null>(null);
  const askMove = (file: string, line: number) => {
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    if (blockRunning.current) { toast('A script block is running: wait for it', 'info'); return; }
    const { world, vfs, texts: now, check: c } = blockNow(), mark = asmBlockMarks(world.files).marks.find(m => m.file === file && m.line === line && (m.kind === 'music' || isAsmGfxKind(m.kind)));
    const byScript = asmScriptBlockAt(asmScriptBlocks(world.files).blocks, file, line);
    if (!mark && !byScript) { toast('There is no block to move on that line any more', 'info'); return; }
    if (mark?.kind === 'music' && asmScriptBlockAt(asmScriptBlocks(world.files).blocks, file, line)) { toast('A script writes this music: take the script away (the Inspector\'s Script → No script) to move it', 'warn'); return; }
    if (!c?.ok) { const p = c?.problems[0]; toast(`The program has to assemble for its memory to be known${p ? `: ${p.msg} (${p.file} line ${p.line})` : ''}`, 'warn'); return; }
    if (mark?.kind !== 'music') {
      const g = asmGfxBlock(vfs, c, lang, file, line);
      openFile(file, { line, soft: true });
      if ('problem' in g) { toast(`The block cannot be moved: ${g.problem[0].toLowerCase()}${g.problem.slice(1)}`, 'warn'); return; }
      let label = '';
      for (const [n, a] of c.names) if (a === g.span.start && (!label || n.length < label.length)) label = n;
      setGfxMoveAsk({ world, vfs, check: c, g, pic: asmPictureOf(vfs, c, lang, g), name: `${GFX_THE[g.kind].slice(4)}${label ? ` ${label}` : ''}`, ...programMemory(world, lang, { file, from: g.b.from, to: g.b.to }) });
      return;
    }
    const b = asmBlockLines(now[file], mark, lang);
    openFile(file, { line, soft: true });
    if ('problem' in b) { toast(b.problem, 'warn'); return; }
    const called = asmBlockCopy(world, b, asmBlockCopyName(world, b)).names[0]?.from;
    setMoveAsk({ world, vfs, check: c, b, name: `music${called ? ` ${called.replace(/_(?:init|play)$/, '')}` : ''}`, parts: programMemory(world, lang, { file, from: b.from, to: b.to }).parts });
  };
  const moveBlock = async (r: { texts: Record<string, string>; file?: AsmMusicMove['file']; screen?: { name: string; to: Addr } | null }, to: Addr) => {
    const k = moveAsk ? { world: moveAsk.world, name: moveAsk.name, own: moveAsk.b.mark.file, many: false } : gfxMoveAsk ? { world: gfxMoveAsk.world, name: gfxMoveAsk.name, own: gfxMoveAsk.g.b.mark.file, many: gfxMoveAsk.g.kind === 'sprite', stays: to === gfxMoveAsk.g.span.start } : null, monaco = monacoRef.current;
    setMoveAsk(null); setGfxMoveAsk(null);
    if (!k || !monaco) return;
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    const was = (p: string) => k.world.files.find(f => f.path === p)?.text, ms = Object.keys(r.texts).map(p => ({ p, m: models.current[p] }));
    const gone = ms.find(({ p, m }) => !m || m.isDisposed() || m.getValue() !== was(p));
    if (gone) { toast(`${gone.p} has changed since, or is not open any more: nothing was moved. Try again`, 'warn'); return; }
    // its file first (the check reads it), then the lines
    if (r.file) {
      const f = r.file;
      try { const w = await kr!.assemblerWrite({ dir, path: f.path, bytes: f.bytes }); binTimes.current[f.path] = w.mtime; tried.current.add(f.path); setBins(x => ({ ...x, [f.path]: f.bytes })); }
      catch (e) { toast(`${f.path} was not written, and nothing was moved: ${errorText(e)}`, 'err'); return; }
      await relist();
    }
    for (const { p, m } of ms) {
      if (m.isDisposed()) continue;
      // (only the lines that change, from the last up: the caret and the folds stay where they are)
      const a = was(p)!.split(/\r?\n/), b = r.texts[p].split(/\r?\n/), edits: Monaco.editor.IIdentifiedSingleEditOperation[] = [];
      let top = 0, end = 0;
      while (top < Math.min(a.length, b.length) && a[top] === b[top]) top++;
      while (end < Math.min(a.length, b.length) - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
      if (a.length === b.length) a.forEach((t, i) => { if (t !== b[i]) edits.push({ range: new monaco.Range(i + 1, 1, i + 1, t.length + 1), text: b[i] }); });
      else edits.push(a.length === top + end
        ? { range: new monaco.Range(top + 1, 1, top + 1, 1), text: b.slice(top, b.length - end).map(t => `${t}\n`).join('') }
        : { range: new monaco.Range(top + 1, 1, a.length - end, a[a.length - end - 1].length + 1), text: b.slice(top, b.length - end).join('\n') });
      m.pushStackElement(); m.pushEditOperations([], edits, () => null); m.pushStackElement();
    }
    const others = ms.filter(x => x.p !== k.own).map(x => x.p);
    const both = !!r.screen && !('stays' in k && k.stays), what = r.screen && !both ? `The screen ${r.screen.name} is at $${h4(r.screen.to)} now` : `The ${k.name} ${k.many ? 'are' : 'is'} at $${h4(to)} now${r.screen ? `, and its screen ${r.screen.name} at $${h4(r.screen.to)}` : ''}`;
    toast(`${what}${r.file ? `, in ${r.file.path}` : ''}. Ctrl+Z moves ${k.many || both ? 'them' : 'it'} back${others.length ? ` (${others.join(' and ')} changed too, and ${others.length > 1 ? 'have' : 'has'} an undo of ${others.length > 1 ? 'their' : 'its'} own)` : ''}`, 'ok');
    requestAnimationFrame(() => act().e?.focus());
  };

  /** what a script block has written, to the library (spec 10.7, Skriptblock → Till biblioteket): from its lens (+ Add to
   *  library…). The source is only read: it can be done while debugging too */
  const libraryBlock = (file: string, line: number) => {
    if (blockRunning.current) { toast('A script block is running: wait for it', 'info'); return; }
    const b = asmScriptBlockAt(asmScriptBlocks(filesNow()).blocks, file, line);
    if (!b) { toast('There is no script block on that line any more', 'info'); return; }
    if (!b.made) { toast(`The script block ${blockName(b)} has not been run yet: Run writes its lines, and then they can go in the library`, 'warn'); return; }
    openFile(file, { line: b.line, soft: true });
    onLibraryBlock(b, blockName(b));
  };

  /* ---- Scripts in the code (spec 10.7, Skriptblocken i fillistan): the blocks at the foot of the file list ---- */
  /** a block's row clicked: its source opened at its first line, the caret there */
  const goScriptBlock = (file: string, line: number) => openFile(file, { line });
  /** a block's ▶: shown in its source, and its script run as Run again runs it */
  const runListedBlock = (file: string, line: number) => { openFile(file, { line }); void rerunScriptBlock(file, line); };
  const scriptRowMenu = (x: number, y: number, r: ScriptBlockStatus) => {
    const b = r.block, mine = [...new Set(scriptBlockScripts(b))].filter(n => findScript(n)?.from === 'project');
    onMenu(x, y, [
      // (while another block runs, Run says to wait for it)
      { label: 'Run', icon: 'play', run: () => runListedBlock(b.file, b.line) },
      { label: 'Go to the block', icon: 'doc', run: () => goScriptBlock(b.file, b.line) },
      { label: 'Edit…', icon: 'pencil', run: () => { goScriptBlock(b.file, b.line); editScriptBlock(b.file, b.line); } },
      { label: 'Copy…', icon: 'copy', run: () => askCopyBlock(b.file, b.line) },
      { label: 'Delete…', icon: 'trash', run: () => askDeleteBlock(b.file, b.line) },
      ...(mine.length ? [{ sep: true } as MenuItem, ...mine.map(n => ({ label: `Show the script ${n}`, icon: 'script' as const, run: () => onOpenScript(n) }))] : []),
    ]);
  };
  /** the script block the caret is in: run again, or its dialog */
  const blockAtCaret = (runIt: boolean) => {
    const a = act(), line = a.e?.getPosition()?.lineNumber ?? 0;
    const b = a.path ? asmScriptBlockAt(asmScriptBlocks([{ path: a.path, text: a.e?.getModel()?.getValue() ?? '' }]).blocks, a.path, line) : null;
    if (!a.path || !b) { toast('The caret is in no script block (Insert block → Script makes one)', 'info'); return; }
    if (runIt) void rerunScriptBlock(a.path, b.line); else editScriptBlock(a.path, b.line);
  };
  // (the lenses over a block's first line: providers.ts calls these)
  const blockCmds = useRef({ run: (_f: string, _l: number) => { }, edit: (_f: string, _l: number) => { }, copy: (_f: string, _l: number) => { }, lib: (_f: string, _l: number) => { }, del: (_f: string, _l: number) => { }, move: (_f: string, _l: number) => { }, copyMark: (_f: string, _l: number) => { }, delMark: (_f: string, _l: number) => { } });
  blockCmds.current = { run: (f, l) => void rerunScriptBlock(f, l), edit: editScriptBlock, copy: askCopyBlock, lib: libraryBlock, del: askDeleteBlock, move: askMove, copyMark: askCopyMark, delMark: askDeleteMark };
  useEffect(() => {
    void import('../monaco/providers').then(({ asmContext }) => { asmContext.moveBlock = (f, l) => blockCmds.current.move(f, l); asmContext.runScriptBlock = (f, l) => blockCmds.current.run(f, l); asmContext.editScriptBlock = (f, l) => blockCmds.current.edit(f, l); asmContext.copyScriptBlock = (f, l) => blockCmds.current.copy(f, l); asmContext.libraryScriptBlock = (f, l) => blockCmds.current.lib(f, l); asmContext.deleteScriptBlock = (f, l) => blockCmds.current.del(f, l); asmContext.copyMarkedBlock = (f, l) => blockCmds.current.copyMark(f, l); asmContext.deleteMarkedBlock = (f, l) => blockCmds.current.delMark(f, l); });
    return () => { void import('../monaco/providers').then(({ asmContext }) => { asmContext.scriptBlocks = () => []; asmContext.markedBlocks = () => []; asmContext.movableBlocks = () => []; asmContext.moveBlock = () => { }; asmContext.copyMarkedBlock = () => { }; asmContext.deleteMarkedBlock = () => { }; asmContext.runScriptBlock = () => { }; asmContext.editScriptBlock = () => { }; asmContext.copyScriptBlock = () => { }; asmContext.libraryScriptBlock = () => { }; asmContext.deleteScriptBlock = () => { }; asmContext.scriptBlocksChanged(); }); };
  }, []);

  /* ---- the Inspector's Script (spec 10.7, Grafik ur ett skript, Skript för alla blocktyper): a marked block (sprites, a
   * charset, a bitmap, a screen; music, data, a table, text, words, a fill) given a script that makes it. The block
   * becomes a script block whose output is its bytes under its own label (asmGfxWrap, asmDataWrap): its lines are what
   * the script makes, as many as it makes, each time it runs ---- */
  /** the scripts of the project and the library, as the window a script is chosen in lists them, with what they declare */
  const madeScripts = useMemo(() => blockScripts.map(s => ({ spec: scriptBlockSpec(s.source, s.code), row: { name: s.name, from: s.from, code: s.code === 'py' ? 'py' as const : 'js' as const, row: ownPick(s, scriptPickInfo(s)) } })), [blockScripts]);
  /** those that can make each kind of block */
  const gfxChoices = useMemo(() => eachMade(k => madeScripts.filter(x => madeSpecFits(x.spec, k)).map(x => x.row)), [madeScripts]);
  /** and those that can go on with what a script before them made (the Inspector's Then) */
  const gfxMovers = useMemo(() => eachMade(k => madeScripts.filter(x => madeSpecMoves(x.spec, k))), [madeScripts]);
  /** the program the blocks read as the last check has it (made once for each check) */
  const gfxWorld = useRef<{ check: AsmCheck | null; quiet: Record<string, string>; world: BlockWorld } | null>(null);
  const worldNow = (): BlockWorld => {
    const w = gfxWorld.current;
    if (w && w.check === check && w.quiet === quiet) return w.world;
    const files = Object.entries(quiet).filter(([p]) => ASM_SOURCE.test(p)).map(([path, text]) => ({ path, text }));
    const world = blockWorld(check, files, lang);
    gfxWorld.current = { check, quiet, world };
    return world;
  };
  /** the Inspector's Script of the block at the caret, as the check of the editor's text says it (while that check is
   *  not done: what it said of the block before, the block's lines moved or not) */
  const scriptNow = () => {
    const link = useAsmLink.getState(), t = link.blockTarget, gfx = t?.kind ? ASM_MADE_OF[t.kind] : undefined;
    if (!t || t.markLine == null || !gfx) { if (link.blockScript) link.set({ blockScript: null }); return; }
    const m = models.current[t.file];
    const fresh = !!m && !m.isDisposed() && quiet[t.file]?.replace(/\r\n/g, '\n') === m.getValue(monacoRef.current?.editor.EndOfLinePreference.LF);
    if (!fresh) {
      const had = link.blockScript;
      link.set({ blockScript: had && had.file === t.file && had.gfx === gfx ? { ...had, markLine: t.markLine, busy: blockBusy != null } : null });
      return;
    }
    const b = asmScriptBlockAt(scriptBlocks.blocks, t.file, t.markLine);
    let sb: AsmBlockScript['sb'] = null;
    // (a mark among the lines the block wrote, not in its head)
    if (b && t.markLine > b.head) {
      const st = blockStates.find(x => x.block === b), s = blockScripts.find(x => x.name === b.script) ?? null;
      let ins: NonNullable<AsmBlockScript['sb']>['ins'] = b.ins.map(i => ({ name: i.name, type: '', comment: '', text: i.value, given: true }));
      // (the scripts after it, in series: what the block writes for each, and what each takes from the ones before it)
      let then: NonNullable<AsmBlockScript['sb']>['then'] = b.then.map(x => ({ script: x.script, from: findScript(x.script)?.from ?? null,
        ins: [...x.takes.map(i => ({ name: i.name, type: '', comment: '', text: i.from, given: true, takes: { from: i.from, script: '' } })), ...x.ins.map(i => ({ name: i.name, type: '', comment: '', text: i.value, given: true }))] }));
      if (s) {
        try {
          const prep = scriptBlockPrepare(scriptBlockJob(worldNow(), b, s, findScript));
          ins = prep.info.map(scriptInRow);
          then = then.map((x, k) => (prep.then?.[k] && x.from ? { ...x, ins: prep.then[k].info.map(scriptInRow) } : x));
        } catch { /* (how the block stands says it) */ }
      }
      sb = { line: b.line, head: b.head, last: b.last, script: b.script, from: s?.from ?? null, state: st?.state ?? 'unknown', msg: st?.msg ?? 'how it stands cannot be told yet', edited: scriptBlockEdited(quiet[t.file] ?? '', b), ins, then, outs: b.outs.map(o => ({ name: o.name, label: o.label })),
        data: s && !isBlockGfx(gfx) ? dataSource(scriptBlockSpec(s.source, s.code))?.name ?? null : null };
    }
    // (graphics of a kind all go on from one script to the next; data of a kind is numbers, words or texts, and only
    //  the scripts that take what this block's scripts give are offered)
    const chain = sb && !isBlockGfx(gfx) ? [sb.script, ...sb.then.map(x => x.script)].map(findScript).flatMap(s => (s ? [scriptBlockSpec(s.source, s.code)] : [])) : null;
    const goOn = <T,>(list: readonly { spec: ScriptBlockSpec; row: T }[]): T[] => list.filter(x => !chain || blockTakesFrom(chain, x.spec)).map(x => x.row);
    link.set({ blockScript: { file: t.file, markLine: t.markLine, gfx, choices: gfxChoices[gfx], starters: GFX_STARTERS[gfx], movers: goOn(gfxMovers[gfx]), moverStarters: goOn(GFX_MOVERS[gfx]), sb, busy: blockBusy != null } });
  };
  const scriptRef = useRef(scriptNow); scriptRef.current = scriptNow;
  useEffect(() => useAsmLink.subscribe((n, o) => { if (n.blockTarget !== o.blockTarget) scriptRef.current(); }), []);
  useEffect(() => { scriptNow(); }, [check, quiet, blockStates, gfxChoices, gfxMovers, blockBusy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => useAsmLink.getState().set({ blockScript: null }), []);

  /* ---- the Inspector's Colours (spec 10.7, Färgtabeller → Spelaren i Inspektorn): a data or table block made one of
   * colours or not: by its mark's word, or, when a script block writes it, by the type of the output of the project's
   * script that writes it, and the script's blocks run again with it (a copy of colortable put in a project before
   * colours were drawn has `byte[] table`) ---- */
  const colourNow = () => {
    const link = useAsmLink.getState(), t = link.blockTarget;
    if (!t || t.markLine == null || (t.kind !== 'data' && t.kind !== 'table')) { if (link.blockColours) link.set({ blockColours: null }); return; }
    const m = models.current[t.file], text = m && !m.isDisposed() ? m.getValue() : (quiet[t.file] ?? '').replace(/\r\n/g, '\n');
    const b = asmScriptBlockAt(asmScriptBlocks([{ path: t.file, text }]).blocks, t.file, t.markLine);
    let made: AsmBlockColours['made'] = null;
    if (b && t.markLine > b.head) {
      // (the output that writes the table: the one with the first label alone on a line under the mark)
      const label = text.split('\n').slice(t.markLine, t.to).map(l => /^([A-Za-z_][\w.]*):?[ \t]*(?:(?:\/\/|;).*)?$/.exec(l)?.[1]).find(Boolean) ?? null;
      // (scripts in series: the block writes what the last one gives)
      const writer = b.then.length ? b.then[b.then.length - 1].script : b.script;
      const o = label ? b.outs.find(x => x.label === label) ?? null : null, s = findScript(writer);
      let colours: boolean | null = null;
      if (o && s) { const p = scriptBlockSpec(s.source, s.code).outputs.find(x => x.name === o.name); colours = p ? p.type.kind === 'list' && !!p.type.colours : null; }
      made = { script: writer, line: b.line, out: o?.name ?? null, mine: s?.from === 'project', colours };
    }
    const had = link.blockColours;
    if (had && had.file === t.file && had.markLine === t.markLine && JSON.stringify(had.made) === JSON.stringify(made)) return;
    link.set({ blockColours: { file: t.file, markLine: t.markLine, made } });
  };
  const colourRef = useRef(colourNow); colourRef.current = colourNow;
  useEffect(() => useAsmLink.subscribe((n, o) => { if (n.blockTarget !== o.blockTarget) colourRef.current(); }), []);
  useEffect(() => { colourNow(); }, [quiet, blockScripts]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => useAsmLink.getState().set({ blockColours: null }), []);
  /** the block at the caret made one of colours (`on`) or not, as the Inspector's Colours asked */
  const setBlockColours = async (on: boolean) => {
    const link = useAsmLink.getState(), t = link.blockTarget, c = link.blockColours;
    if (!t || t.markLine == null || !c || c.file !== t.file || c.markLine !== t.markLine) return;
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    const m = models.current[t.file];
    if (!m || m.isDisposed()) return;
    // (a mark of the source's own: its word)
    if (!c.made) {
      const edits = asmColoursEdits(m.getValue(), t, on);
      if (!edits.length) return;
      editLines(t.file, m, edits);
      retarget(t.file, m);
      toast(on ? `${t.file} line ${t.markLine}: the block's bytes are colours now, its mark says so: drawn as colours in the editor and played in the Inspector` : `${t.file} line ${t.markLine}: the block's bytes are no colours now, the word colours is taken off its mark`, 'ok');
      return;
    }
    // (a block a script writes: the type of its output in the script, and the script's blocks run again)
    const made = c.made, s = blockScripts.find(x => x.name === made.script);
    if (!s) { toast(`No script is called "${made.script}" (JavaScript or Python, in the project or the library)`, 'warn'); return; }
    if (!made.out) { toast(`The script block ${made.script} has no output with this table's label: Edit… over the block`, 'warn'); return; }
    if (s.from !== 'project') { toast(`The script ${made.script} is the library's: give its output ${made.out} the type byte[] colours there, or in a copy of it in the project`, 'info'); return; }
    const source = scriptOutColours(s.source, s.code, made.out, on);
    if (source == null) { toast(`The output ${made.out} of the script ${made.script} is no series of bytes: it cannot be colours`, 'warn'); return; }
    if (source !== s.source && !onScriptSource(s.name, source, `The script ${s.name}: its output ${made.out} ${on ? 'colours' : 'a table'}`)) return;
    const script = { ...s, source };
    // (every block of the script that has been run, run again with it, the last first: the lines a block writes move
    // the blocks after it; those changed by hand are left as they are)
    const n = blockNow(), blocks = asmScriptBlocks(n.files).blocks.filter(b => scriptBlockScripts(b).includes(made.script) && b.made);
    const hand = blocks.filter(b => scriptBlockEdited(n.texts[b.file] ?? '', b));
    toast(`${source !== s.source ? `The script ${s.name} gives ${made.out} as ${on ? 'byte[] colours' : 'a table'} now` : `The script ${s.name} gives ${made.out} as ${on ? 'colours' : 'a table'}`}: ${blocks.length - hand.length === 1 ? 'its block runs' : `its ${blocks.length - hand.length} blocks run`} again with it${hand.length ? ` (not ${hand.map(b => `${b.file} line ${b.line}`).join(', ')}, changed by hand: Run again over it)` : ''}`, 'ok');
    for (const b of [...blocks].reverse()) if (!hand.includes(b)) await rerunScriptBlock(b.file, b.line, false, script);
  };

  /** what the Inspector's Script asked of the block at the caret */
  const gfxScriptDo = async (d: AsmScriptDo) => {
    const link = useAsmLink.getState(), info = link.blockScript, t = link.blockTarget;
    if (!info || !t || t.file !== info.file || t.markLine !== info.markLine) { toast('Put the caret on the block in the Assembler first', 'info'); return; }
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    const { file, markLine, gfx, sb } = info;
    if (d.do === 'show') { const name = sb && d.step ? sb.then[d.step - 1]?.script : sb?.script; if (name) onOpenScript(name); return; }
    if (d.do === 'edit') { if (sb) editScriptBlock(file, sb.line); return; }
    if (d.do === 'run') { if (sb) await rerunScriptBlock(file, sb.line, true); return; }
    if (d.do === 'remove') {
      const m = models.current[file], text = m && !m.isDisposed() ? m.getValue() : '';
      const b = m ? asmScriptBlockAt(asmScriptBlocks([{ path: file, text }]).blocks, file, markLine) : null;
      if (!m || !b) return;
      editLines(file, m, asmScriptBlockUnwrap(b));
      retarget(file, m);
      const cm = lang === '64tass' ? ';' : '//';
      toast(`${file}: the block's ${madeWords(gfx).many} are no longer made by the script${b.then.length ? 's' : ''} ${blockName(b)}: they stay in the source as ${b.then.length ? 'they' : 'it'} made them last, and the ${cm} @script … ${cm} @endscript lines around them are taken away`, 'ok');
      return;
    }
    // (scripts in series: one put after the last, one given another script, one taken out)
    if (d.do === 'then' || d.do === 'thenTemplate') {
      const g = gfxScriptOf(gfx, d.do === 'then' ? { kind: 'script', name: d.script } : { kind: 'template', name: d.name, code: d.code });
      if (!g) return;
      const at = d.step;
      const names = sb ? [sb.script, ...sb.then.map(x => x.script)] : [];
      await gfxSeriesDo(file, markLine, gfx, steps => {
        if (at == null) return [...steps, { script: g.script, ins: {} }];
        const old = steps[at];
        if (!old || at < 1) return null;
        if (d.insert) {
          // (put between two: it is wired as one put last there, and the script after it goes on with what it gives)
          const specOf = (x: AsmGfxStep) => scriptBlockSpec(x.script.source, x.script.code);
          const retake = blockChainRetake([...steps.slice(0, at).map(specOf), scriptBlockSpec(g.script.source, g.script.code)], specOf(old), old.takes ?? {});
          return [...steps.slice(0, at), { script: g.script, ins: {} }, { ...old, takes: retake }, ...steps.slice(at + 1)];
        }
        // (the inputs of the same name and type keep what the block gave them, and what they took)
        const was = scriptBlockSpec(old.script.source, old.script.code), now = scriptBlockSpec(g.script.source, g.script.code);
        const same = (k: string) => { const p = now.inputs.find(x => x.name === k), q = was.inputs.find(x => x.name === k); return !!p && !!q && blockTypeBase(q.type) === blockTypeBase(p.type); };
        const keep = (r: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(r).filter(([k]) => same(k)));
        return steps.map((x, k) => (k === at ? { script: g.script, ins: keep(x.ins), takes: keep(x.takes ?? {}) } : x));
      }, at == null ? `${g.what} after ${sb ? blockName({ script: sb.script, then: sb.then.map(x => ({ script: x.script })) as AsmScriptBlock['then'] }) : 'it'}` : d.insert ? `${g.what} between ${names[at - 1] ?? 'the script before it'} and ${names[at] ?? 'the next'}` : `${g.what} in place of ${sb?.then[at - 1]?.script ?? 'it'}`);
      return;
    }
    if (d.do === 'thenRemove') {
      const at = d.step, gone = sb?.then[at - 1]?.script ?? 'the script';
      await gfxSeriesDo(file, markLine, gfx, steps => (at >= 1 && at < steps.length ? steps.filter((_, k) => k !== at) : null), `${gone} taken out of the block's scripts`);
      return;
    }
    const pick: AsmGfxPick | null = d.do === 'new' ? { kind: 'new', code: d.code } : d.do === 'template' ? { kind: 'template', name: d.name, code: d.code } : d.do === 'add' || d.do === 'switch' ? { kind: 'script', name: d.script } : null;
    if (pick) { const g = gfxScriptOf(gfx, pick); if (g) await attachGfxScript(file, markLine, gfx, g.script, g.what); return; }
    if (d.do === 'input') await gfxScriptInput(file, markLine, d.name, d.value, d.step ?? 0);
  };
  /** The script a block is given (the Inspector's Script, Insert block's Animations and scripts…), and what
   *  it is called in what is said: a new one to start from, added to the project
   *  (for a block that is no graphics: one that has the block's data, by the type it reads as); a template's copy added to the project
   *  (the project's copy of it, as it was added, used again: another block of the same animation); or a script of the
   *  project or the library by its name. Null: there is none (said). */
  const gfxScriptOf = (gfx: AsmMadeKind, d: AsmGfxPick, shape?: string): { script: BlockScript; what: string } | null => {
    if (d.kind === 'new') {
      const tpl = isBlockGfx(gfx) ? gfxScriptStarter(gfx, d.code) : dataScriptStarter(gfx, d.code, shape ?? shapeNow(gfx)), name = onAddBlockScript(tpl);
      return { script: { name, source: tpl.source, code: d.code }, what: `the new script ${name}` };
    }
    if (d.kind === 'template') {
      const tpl = (d.code === 'py' ? PY_TEMPLATES : JS_TEMPLATES).find(x => x.name === d.name);
      if (!tpl) { toast(`There is no template ${d.name} any more`, 'warn'); return null; }
      const had = blockScripts.find(x => x.from === 'project' && x.name === tpl.name && x.code === d.code && x.source.trim() === tpl.source.trim());
      const name = had ? had.name : onAddBlockScript(tpl);
      return { script: { name, source: tpl.source, code: d.code }, what: `the script ${name} (${tpl.title})` };
    }
    const s = blockScripts.find(x => x.name === d.name);
    if (!s) { toast(`No script is called "${d.name}" (JavaScript or Python, in the project or the library)`, 'warn'); return null; }
    return { script: s, what: `the script ${s.name}` };
  };
  /** the type the block at the caret's data is given to a new script as (asmDataShape), from what its lines write */
  const shapeNow = (kind: AsmDataKind): string => {
    const t = useAsmLink.getState().blockTarget, c = blockNow().check, spans = t && c ? asmLineSpans(c).get(t.file) : null;
    let start = Infinity, end = -1;
    if (t && spans) for (let l = t.from; l <= t.to; l++) { const s = spans.get(l); if (s) { start = Math.min(start, s.start); end = Math.max(end, s.end); } }
    return asmDataShape(kind, t?.enc ?? null, c && end > start ? c.asm.mem.slice(start, end) : null);
  };
  /** The block on a line given a script (another in place of its own, when it has one) and run: its lines
   *  are then what the script makes, one step to undo. When the script makes nothing that can be written (an input
   *  wants a value, the script stops), a block that had none still calls it: its lines are its own until it runs.
   *  `inserted`: the block went in just now (Insert block), and its lines with the script's are one step to undo;
   *  `given`: the inputs typed for it there, which its head writes; `ran`: the run of its preview there, which is the
   *  block's run when its key (blockRunKey: the script, the inputs as the block reads them, block.room) is the same;
   *  `more`: the scripts that go on with what it made, in series, each with the inputs typed for it there (Insert
   *  block's Then): the block goes in calling them all, wired as the Inspector's Then wires them (asmGfxSeries).
   *  `reads`: the file it imports, not read yet maybe; `placed`: it was put at an address just now (Insert at…).
   *  A block that is no graphics: what it has goes to the script, and is kept after it as <label>_base (asmDataWrap),
   *  also when the script it had took nothing in and this one does (asmDataSwitch). */
  const attachGfxScript = async (file: string, markLine: number, gfx: AsmMadeKind, s: BlockScript, what: string, inserted = false, given: Readonly<Record<string, string>> = {}, ran: AsmPreviewRan | null = null, more: readonly AsmGfxStep[] = [], reads: Vfs = {}, placed = false) => {
    if (blockRunning.current) { toast('A script block is running: wait for it', 'info'); return; }
    if (!main) { toast('There is no main file yet: what the script makes cannot be checked in the program', 'warn'); return; }
    const n = blockNow(reads), text0 = n.texts[file] ?? '', m = models.current[file], cm = lang === '64tass' ? ';' : '//', many = madeWords(gfx).many;
    const sources = { vfs: n.vfs, main, args };
    /** the program with a file's text changed: what a block's script reads and is checked in */
    const withText = (text: string) => {
      vfs = { ...n.vfs, [file]: text };
      try { made = checkAsm(vfs, main, lang, { args }); } catch { made = null; }
      const files = n.files.map(f => (f.path === file ? { path: f.path, text } : f));
      return { files, world: blockWorld(made, files, lang, fmt.current.rules) };
    };
    if (!m || m.isDisposed()) return;
    const inside = asmScriptBlockAt(asmScriptBlocks(n.files).blocks, file, markLine);
    let job: ScriptBlockJob, vfs = n.vfs, made = n.check, label: string, swap: { from: number; to: number; before?: string[] } | undefined, wrap: AsmLineEdit[] | null = null, kept: string | null = null, data: Pick<AsmDataKept, 'at' | 'lines'> & Partial<AsmDataKept> | null = null;
    if (inside) {
      const r = isBlockGfx(gfx) ? { data: null, text: text0, ...asmGfxSwitch(inside, n.world, s, gfx, findScript(inside.script)) } : asmDataSwitch(text0, inside, markLine, gfx, s, findScript(inside.script), n.world, sources);
      if ('problem' in r) { toast(upFirst(r.problem), 'warn'); return; }
      let world = n.world, block = inside;
      if (r.data) {
        data = r.data;
        // (the copy is after the block, which is where it was)
        if (data.lines.length) { const w = withText(r.text); world = w.world; block = asmScriptBlockAt(asmScriptBlocks(w.files).blocks, file, markLine) ?? inside; }
      }
      job = { ...scriptBlockJob(world, block, s), ins: r.ins, outs: r.outs };
      label = r.label;
      if (inside.then.length) {
        // (the scripts after it stay: each takes from the new one what it took, where it gives that)
        const rest = inside.then.map(x => ({ x, script: findScript(x.script) })), none = rest.find(y => !y.script);
        if (none) { toast(`No script is called "${none.x.script}" (JavaScript or Python, in the project or the library): take it out of the block's scripts first`, 'warn'); return; }
        const c = asmGfxSeries(block, world, gfx, [{ script: s, ins: r.ins }, ...rest.map(y => ({ script: y.script!, ins: Object.fromEntries(y.x.ins.map(i => [i.name, i.value])), takes: Object.fromEntries(y.x.takes.map(i => [i.name, i.from])) }))], rest[rest.length - 1].script);
        if ('problem' in c) { toast(upFirst(c.problem), 'warn'); return; }
        job = { ...job, ins: c.ins, outs: c.outs, then: c.then };
        label = c.label;
      }
    } else {
      const w = isBlockGfx(gfx) ? { data: null, ...asmGfxWrap(text0, file, markLine, s, n.world, given, placed) } : asmDataWrap(text0, file, markLine, s, n.world, sources, given);
      if ('problem' in w) { toast(`The block was not given ${what}: ${w.problem}`, 'warn'); return; }
      // (the program as it is with the script block's comments around the block: its lines are where they will be)
      job = scriptBlockJob(withText(w.text).world, w.block, s);
      // (the graphics it moves, of a block at an address of its own: after it, as data is)
      data = w.data ?? w.after;
      label = w.label; swap = { from: w.from, to: w.to, before: w.base }; kept = w.kept;
      let head = w.text.split(/\r?\n/).slice(w.from - 1, w.block.head);
      if (more.length) {
        const c = asmGfxSeries(w.block, job.world, gfx, [{ script: s, ins: job.ins }, ...more], s);
        if ('problem' in c) { toast(`The block was not given ${what}: ${c.problem}`, 'warn'); return; }
        job = { ...job, ins: c.ins, outs: c.outs, then: c.then };
        // (its head with the scripts after it, should the run give nothing: the lines kept before it stay)
        head = [...head.slice(0, w.block.line - w.from), ...scriptBlockHeadLines(job)];
      }
      // (the copy of the block's data right after it: with the line that ends the script block)
      const next = !!data?.lines.length && data.at === w.to + 1;
      wrap = [{ at: w.from, text: head.join('\n') }, { at: w.to + 1, text: [`${cm} @endscript`, ...(next ? data!.lines : [])].join('\n') }, ...(data?.lines.length && !next ? [{ at: data.at, text: data.lines.join('\n') }] : [])];
    }
    blockRunning.current = true;
    setBlockBusy(`${file}:${swap ? swap.from : inside!.line}`);
    try {
      let said: string | undefined;
      // (Insert block's preview ran it with these inputs and this room: that run is this one, once)
      let reuse = ran;
      const { plan } = await scriptBlockRun(job, { vfs, main, args }, async (inputs, prep, step) => {
        const room = prep.room?.bytes ?? null;
        const x = reuse && step.of === 1 && blockRunKey(s, inputs, room) === reuse.key ? reuse.result : await runBlockScript(step.script, inputs, made, step.outputs, room);
        reuse = null; said = firstPrint(x); return x;
      });
      const from = isBlockGfx(gfx) ? (kept ? ` from the ${many} drawn in it, kept as ${kept} (draw in them and Run)` : '')
        : !data ? '' : data.label ? ` from the ${many} it had, kept as ${data.label} (${data.bytes} byte${data.bytes === 1 ? '' : 's'}: change them there and Run)` : ` from the ${many} it had, written in the block's @in line`;
      if (plan.ok) { applyScriptBlock(plan, file, text0, `block ${label}, made by ${what}${from}`, swap, true, said, { join: inserted, inserted, extra: data }); return; }
      const why = plan.problems[0] ?? 'it could not be run';
      if (wrap && m.getValue() === text0) {
        editLines(file, m, wrap);
        retarget(file, m);
        toast(`${label} calls ${what} now, but its lines are still its own ${many}: ${why}. Give its inputs in the Inspector (or Edit…), then Run`, 'warn');
      } else toast(`${what[0].toUpperCase()}${what.slice(1)} did not make ${label}'s ${many}: ${why}${plan.problems.length > 1 ? ` (and ${plan.problems.length - 1} more: Edit… shows them)` : ''}`, 'warn');
    } catch (e) { toast(`${what[0].toUpperCase()}${what.slice(1)} could not be run: ${errorText(e)}`, 'err'); }
    finally { blockRunning.current = false; setBlockBusy(null); }
  };
  /** An input of the script block the block of graphics on a line is in given another value (empty: the script's own),
   *  and the block run with it: one step to undo. A block whose lines are not the script's (changed by hand, or still
   *  its own) gets the value in its head only: Run writes its lines. */
  /** (`step`: which of the block's scripts in series the input is of, 0 the first) */
  const gfxScriptInput = async (file: string, markLine: number, name: string, value: string, step = 0) => {
    if (blockRunning.current) { toast('A script block is running: wait for it', 'info'); return; }
    if (!main) { toast('There is no main file yet: what the script makes cannot be checked in the program', 'warn'); return; }
    const n = blockNow(), m = models.current[file];
    const b = asmScriptBlockAt(asmScriptBlocks(n.files).blocks, file, markLine);
    if (!m || m.isDisposed() || !b) return;
    const s = findScript(b.script);
    if (!s) { toast(`No script is called "${b.script}": choose another in the Inspector's Script`, 'warn'); return; }
    const job = scriptBlockJob(n.world, b, s, findScript), v = value.trim(), whose = step ? job.then?.[step - 1] : null;
    if (step && !whose) return;
    const ins: Record<string, string> = { ...(whose ? whose.ins : job.ins) };
    if (v) ins[name] = v; else delete ins[name];
    const said = v ? `${name} = ${v}` : `${name} as the script has it`;
    await runBlockJob(file, b, whose ? { ...job, then: job.then!.map((x, k) => (k === step - 1 ? { ...x, ins } : x)) } : { ...job, ins }, n, said, false);
  };
  /** A script block of graphics run as a job has it (its scripts, their inputs, the outputs' labels), its lines written
   *  anew, one step to undo, the caret left on its graphics. A block whose lines are not the script's (changed by hand,
   *  or still its own) gets its head only: Run writes its lines. `head`: when the scripts do not make the block's lines
   *  (an input wants a value, one of them stops), the head is written all the same, so that the Inspector shows the
   *  scripts and their inputs and what is wrong can be put right there. */
  const runBlockJob = async (file: string, b: AsmScriptBlock, job: ScriptBlockJob, n: ReturnType<typeof blockNow>, said: string, head: boolean) => {
    const text0 = n.texts[file] ?? '', m = models.current[file], name = blockName({ script: job.script.name, then: (job.then ?? []).map(x => ({ script: x.script.name })) as AsmScriptBlock['then'] });
    if (!m || m.isDisposed()) return;
    const headOnly = (why: string, kind: 'info' | 'warn') => { editLines(file, m, scriptBlockHeadEdits(b, job)); retarget(file, m); toast(`${upFirst(said)}, in the block's head: ${why}`, kind); };
    if (scriptBlockEdited(text0, b)) { headOnly('its lines are not the script\'s (changed by hand, or still the block\'s own), so they stay until you Run it', 'info'); return; }
    blockRunning.current = true;
    setBlockBusy(`${file}:${b.line}`);
    try {
      let printed: string | undefined;
      const { plan } = await scriptBlockRun(job, { vfs: n.vfs, main: main!, args }, async (inputs, prep, step) => { const x = await runBlockScript(step.script, inputs, n.check, step.outputs, prep.room?.bytes ?? null); printed = firstPrint(x); return x; });
      if (plan.ok) { applyScriptBlock(plan, file, text0, `script block ${name}`, undefined, true, printed); return; }
      const why = plan.problems[0] ?? 'the script could not be run';
      if (head && m.getValue() === text0) headOnly(`its lines stay as they were until it runs. ${upFirst(why)}`, 'warn');
      else toast(`${upFirst(said)} was not written: ${why}`, 'warn');
    } catch (e) { toast(`The script block ${name} could not be run: ${errorText(e)}`, 'err'); }
    finally { blockRunning.current = false; setBlockBusy(null); }
  };
  /** The scripts in series of the script block the block of graphics on a line is in changed (the Inspector's Then: one
   *  put after the last, one given another script, one taken out), and the block run with them. `change`: the scripts
   *  as they are to be, from those it has (null: nothing to do); core asmGfxSeries gives each what it takes from the
   *  ones before it and the block's outputs their labels. */
  const gfxSeriesDo = async (file: string, markLine: number, gfx: AsmMadeKind, change: (steps: AsmGfxStep[]) => AsmGfxStep[] | null, said: string) => {
    if (blockRunning.current) { toast('A script block is running: wait for it', 'info'); return; }
    if (!main) { toast('There is no main file yet: what the scripts make cannot be checked in the program', 'warn'); return; }
    const n = blockNow(), b = asmScriptBlockAt(asmScriptBlocks(n.files).blocks, file, markLine);
    if (!b) return;
    const names = scriptBlockScripts(b), scripts = names.map(findScript), none = names.find((_, k) => !scripts[k]);
    if (none != null) { toast(`No script is called "${none}" (JavaScript or Python, in the project or the library): Edit… over the block chooses another`, 'warn'); return; }
    const now: AsmGfxStep[] = [{ script: scripts[0]!, ins: Object.fromEntries(b.ins.map(i => [i.name, i.value])) },
      ...b.then.map((x, k) => ({ script: scripts[k + 1]!, ins: Object.fromEntries(x.ins.map(i => [i.name, i.value])), takes: Object.fromEntries(x.takes.map(i => [i.name, i.from])) }))];
    const next = change(now);
    if (!next?.length) return;
    const r = asmGfxSeries(b, n.world, gfx, next, scripts[scripts.length - 1]);
    if ('problem' in r) { toast(upFirst(r.problem), 'warn'); return; }
    const { then: _was, ...job } = scriptBlockJob(n.world, b, next[0].script);
    await runBlockJob(file, b, { ...job, ins: r.ins, outs: r.outs, ...(r.then.length ? { then: r.then } : {}) }, n, said, true);
  };
  /** A block Insert block made put in above the caret's line, its file (of the project) written first. A block
   *  a script makes (`b.script`) goes above the script block the caret is in, when it is in one (`into.sb.at`),
   *  as one Insert at… has a place for does (`placed`: the program was assembled with it there),
   *  and is given the script and run as the Inspector's Script does it: the block and the script's lines one step to
   *  undo, the caret on its graphics (the Inspector shows its inputs and frames). */
  const insertBlock = async (b: AsmBlockInsert, into: { path: string; side: boolean; sb?: { at: number; text: string } | null }): Promise<boolean> => {
    const p = into.path, e = into.side ? ed2.current : ed.current, monaco = monacoRef.current, m = p ? models.current[p] : null;
    if (!p || !e || !monaco || !m || e.getModel() !== m) { toast('The source is not open any more', 'warn'); return false; }
    if (b.script && dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return false; }
    if (b.script && blockRunning.current) { toast('A script block is running: wait for it', 'info'); return false; }
    if (b.placed && into.sb && m.getValue() !== into.sb.text) { toast('The source has changed since: nothing was put in. Try again', 'warn'); return false; }
    setBlockAsk(null);
    // its file first (the check reads it), then the lines
    if (b.file) {
      const f = b.file;
      try { const r = await kr!.assemblerWrite({ dir, path: f.path, bytes: f.bytes }); binTimes.current[f.path] = r.mtime; tried.current.add(f.path); setBins(x => ({ ...x, [f.path]: f.bytes })); }
      catch (err) { toast(`${f.path} was not written: ${errorText(err)}`, 'err'); return false; }
      await relist();
    }
    const line = Math.min((b.script || b.placed) && into.sb ? into.sb.at : e.getPosition()?.lineNumber ?? m.getLineCount(), m.getLineCount());
    // an empty line before it and after it, where the lines next to it have text
    const before = line > 1 && m.getLineContent(line - 1).trim() ? '\n' : '', after = m.getLineContent(line).trim() ? '\n' : '';
    e.pushUndoStop();
    e.executeEdits('insert-block', [{ range: new monaco.Range(line, 1, line, 1), text: before + b.text + after, forceMoveMarkers: true }]);
    // (a block a script makes: the script's lines go in the same undo step, which its run closes)
    if (!b.script) e.pushUndoStop();
    const at = line + (before ? 1 : 0) + b.labelLine;
    e.setPosition({ lineNumber: at, column: 1 }); e.revealLineInCenter(at); e.focus();
    if (b.script) {
      const k = b.text.split('\n').findIndex(l => /^\s*(?:\/\/|;)\s*@block\b/.test(l));
      // (a template chosen twice is one copy in the project)
      const got = new Map<string, ReturnType<typeof gfxScriptOf>>(), sgfx = b.script.gfx;
      const of = (d: AsmGfxPick) => { const key = JSON.stringify(d); if (!got.has(key)) got.set(key, gfxScriptOf(sgfx, d, b.script?.shape)); return got.get(key) ?? null; };
      const g = of(b.script.pick), then = (b.script.then ?? []).map(x => ({ g: of(x.pick), ins: x.ins }));
      const all = g && then.every(x => x.g);
      const what = g ? (then.length ? `the scripts ${[g.script.name, ...then.map(x => x.g?.script.name ?? '')].join(' → ')}` : g.what) : '';
      try { if (g && all && k >= 0) await attachGfxScript(p, line + (before ? 1 : 0) + k, sgfx, g.script, what, true, b.script.ins, then.length ? null : b.script.ran ?? null, then.map(x => ({ script: x.g!.script, ins: x.ins })), b.script.reads, b.placed); }
      finally { if (!m.isDisposed()) m.pushStackElement(); }
      return true;
    }
    toast(`Inserted the ${b.what}${b.file ? `, its bytes in ${b.file.path}` : ''}: Graphics and Memory show it once the program assembles`, 'ok');
    return true;
  };
  /** A comment block (Insert block → Comment) put in above the caret's line, at its start: an empty line before it where
   *  the line above has text, none after it (it is the comment of what follows); on an empty line, in its place. One
   *  undo step; the caret goes to the line after it. */
  const insertComment = (text: string, what: string, into: { path: string; side: boolean }) => {
    const p = into.path, e = into.side ? ed2.current : ed.current, monaco = monacoRef.current, m = p ? models.current[p] : null;
    if (!p || !e || !monaco || !m || e.getModel() !== m) { toast('The source is not open any more', 'warn'); return; }
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    setBlockAsk(null);
    const line = Math.min(e.getPosition()?.lineNumber ?? m.getLineCount(), m.getLineCount());
    const empty = !m.getLineContent(line).trim(), before = line > 1 && m.getLineContent(line - 1).trim() ? '\n' : '';
    const n = text.split('\n').length - 1;
    e.pushUndoStop();
    e.executeEdits('insert-comment', [empty
      ? { range: new monaco.Range(line, 1, line, m.getLineMaxColumn(line)), text: before + text.slice(0, -1), forceMoveMarkers: true }
      : { range: new monaco.Range(line, 1, line, 1), text: before + text, forceMoveMarkers: true }]);
    e.pushUndoStop();
    const at = Math.min(line + (before ? 1 : 0) + n, m.getLineCount());
    e.setPosition({ lineNumber: at, column: 1 }); e.revealLineInCenterIfOutsideViewport(at);
    // (after the dialog has gone, which gives the focus back to where it was)
    requestAnimationFrame(() => e.focus());
    toast(`Inserted the ${what}`, 'ok');
  };
  /* ---- the macro and code libraries (spec 10.8): lines of a source made an item, an item put in the source ---- */
  /** the dialog for a new item of `kind`'s library: the lines selected (a selection ending at a line's start leaves
   *  that line out), none: the macro (…) the caret is in, else nothing to start with */
  const codeLibAdd = (kind: CodeLibKind, collection?: string) => {
    const e = act().e, m = e?.getModel(), p = m ? pathOfUri(m.uri) : null, s = e?.getSelection();
    // (`collection`: the macro goes in that file of the macro library)
    const into = kind === 'macro' && collection ? { into: { file: collection } } : {};
    if (!e || !m || !p || !s) { useCodeLib.getState().set({ editing: { kind, lang, code: '', ...into } }); return; }
    const text = m.getValue();
    let from = s.startLineNumber, to = s.endColumn === 1 && s.endLineNumber > from ? s.endLineNumber - 1 : s.endLineNumber;
    if (s.isEmpty()) {
      const d = codeLibMacroAt(text, lang, from);
      if (!d) { toast('Nothing is selected: select the lines to keep (or click in a macro to take all of it)', 'info'); useCodeLib.getState().set({ editing: { kind, lang, code: '', ...into } }); return; }
      from = d.line; to = d.end;
    }
    const where = typeof outside[p] === 'string' ? foundOut.current[p] ?? p : p;
    useCodeLib.getState().set({ editing: { kind, lang, code: codeLibTake(text, from, to), from: `${name} · ${where}:${from}${to > from ? `–${to}` : ''}`, ...into } });
  };
  /** an item put in the source shown: a macro's call where the caret is (its parameters places to type in, Tab goes
   *  on), else its lines at the caret's line (on an empty line in its place, after the line when the caret is at its
   *  end, else before it), indented as the code there when it has no layout of its own, selected. Code written for Kick
   *  Assembler is made 64tass for a 64tass project where it can be. */
  const insertLib = (ins: AsmInsert) => {
    const a = act(), p = a.path, e = a.e, monaco = monacoRef.current, m = p ? models.current[p] : null;
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    if (!p || !e || !monaco || !m || e.getModel() !== m || !(p in textsRef.current) || !ASM_SOURCE.test(p) || p === spindle?.file || p === cart?.file) { toast(`Open a source of the project to put ${ins.name} in: it goes where the caret is`, 'warn'); return; }
    let text = ins.text.replace(/\r\n/g, '\n'), note = '', warn = '';
    // a file's import: at the top of the source, after the imports it has (once)
    if (ins.top) {
      const lc = m.getLineCount();
      for (let n = 1; n <= lc; n++) if (m.getLineContent(n).trim() === text.trim()) { e.focus(); e.setSelection(new monaco.Range(n, 1, n, m.getLineMaxColumn(n))); e.revealLineInCenterIfOutsideViewport(n); toast(`${p} imports ${ins.name} already (line ${n})`, 'info'); return; }
      let last = 0;
      for (let n = 1; n <= lc; n++) if (/^\s*(?:#import(?:once)?|\.include|\.import\s+source)\b/.test(m.getLineContent(n))) last = n;
      const at = last + 1, edit = last || !m.getLineContent(1).trim() ? `${text}\n` : `${text}\n\n`;
      e.focus();
      e.pushUndoStop();
      e.executeEdits('code-library', [{ range: new monaco.Range(at, 1, at, 1), text: edit, forceMoveMarkers: true }]);
      e.pushUndoStop();
      e.setSelection(new monaco.Range(at, 1, at, m.getLineMaxColumn(at)));
      e.revealLineInCenterIfOutsideViewport(at);
      toast(ins.lang !== lang ? `${ins.name} is written for ${LANG_TITLE[ins.lang]}, the project for ${LANG_TITLE[lang]}: its import (line ${at}) will not assemble` : `Put in the import of ${ins.name} (line ${at}): its macros are the project's now`, ins.lang !== lang ? 'warn' : 'ok');
      return;
    }
    if (ins.lang !== lang) {
      const c = !ins.call && !ins.macro && ins.lang === 'kickass' && lang === '64tass' ? kickToTass(text) : null;
      if (c && 'source' in c) { text = c.source.replace(/\n+$/, ''); note = ` (made ${LANG_TITLE[lang]})`; }
      else warn = `${ins.name} is written for ${LANG_TITLE[ins.lang]}, the project for ${LANG_TITLE[lang]}${c && 'error' in c ? ` (${c.error} on its line ${c.line})` : ''}: check the lines put in`;
    }
    e.focus();
    if (ins.call) {
      const sc = e.getContribution('snippetController2') as { insert: (template: string) => void } | null;
      e.pushUndoStop();
      if (ins.own) {
        // (a line of its own: the caret's when it is empty, else the one under it)
        const at = e.getPosition()?.lineNumber ?? 1, empty = !m.getLineContent(at).trim();
        if (!empty) e.executeEdits('code-library', [{ range: new monaco.Range(at, m.getLineMaxColumn(at), at, m.getLineMaxColumn(at)), text: '\n', forceMoveMarkers: true }]);
        const to = empty ? at : at + 1;
        e.setSelection(new monaco.Range(to, 1, to, m.getLineMaxColumn(to)));
        text = `        ${text}`;
      }
      if (sc) sc.insert(text); else e.executeEdits('code-library', [{ range: e.getSelection() ?? new monaco.Range(1, 1, 1, 1), text, forceMoveMarkers: true }]);
      e.pushUndoStop();
      const there = ins.macro ? useAsmLink.getState().macroDefined(ins.macro) : 'yes';
      toast(warn || (there ? `Put in the call of ${ins.macro ?? ins.name}${/\$\{\d/.test(text) ? ': Tab goes to the next parameter' : ''}` : `Put in the call of ${ins.macro}, which the project does not define: Insert definition puts it in a source (or import its file)`), warn || !there ? 'warn' : 'ok');
      return;
    }
    const pos = e.getPosition() ?? { lineNumber: m.getLineCount(), column: 1 };
    const line = Math.min(pos.lineNumber, m.getLineCount()), lc = m.getLineCount(), cur = m.getLineContent(line);
    const blank = !cur.trim(), after = !blank && pos.column > cur.replace(/\s+$/, '').length;
    const lineAt = (n: number) => (n >= 1 && n <= lc ? m.getLineContent(n) : '');
    // (the code there: the line's indent, or where its code starts after a label; an empty line's: the line above it,
    // else the one below)
    const indentOf = (l: string) => { const w = /^[ \t]*/.exec(l)![0]; if (w || !l.trim()) return w; const s = splitLabel(l, lang); return s.label && s.rest.trim() ? ' '.repeat(s.lead.length) : ''; };
    let near = cur;
    if (blank) { for (let n = line - 1; n >= 1; n--) if (lineAt(n).trim()) { near = lineAt(n); break; } if (!near.trim()) for (let n = line + 1; n <= lc; n++) if (lineAt(n).trim()) { near = lineAt(n); break; } }
    const lines = text.split('\n');
    // code with a layout of its own (a line at its start that is a label), and a macro's definition, stay as they are
    const own = ins.block || lines.some(l => /^\S/.test(l) && !!splitLabel(l, lang).label);
    const ind = own ? '' : indentOf(near);
    const body = lines.map(l => (l.trim() && ind ? ind + l : l)).join('\n');
    const prev = blank || !after ? lineAt(line - 1) : cur, next = blank || after ? lineAt(line + 1) : cur;
    const pre = ins.block && prev.trim() ? '\n' : '', post = ins.block && next.trim() ? '\n' : '';
    let range: Monaco.Range, edit: string, first: number;
    if (blank) { range = new monaco.Range(line, 1, line, m.getLineMaxColumn(line)); edit = pre + body + post; first = line + (pre ? 1 : 0); }
    else if (after) { range = new monaco.Range(line, m.getLineMaxColumn(line), line, m.getLineMaxColumn(line)); edit = `\n${pre}${body}${post}`; first = line + 1 + (pre ? 1 : 0); }
    else { range = new monaco.Range(line, 1, line, 1); edit = `${pre}${body}\n${post}`; first = line + (pre ? 1 : 0); }
    e.pushUndoStop();
    e.executeEdits('code-library', [{ range, text: edit, forceMoveMarkers: true }]);
    e.pushUndoStop();
    const last = first + lines.length - 1;
    e.setSelection(new monaco.Range(first, 1, last, m.getLineMaxColumn(Math.min(last, m.getLineCount()))));
    e.revealRangeInCenterIfOutsideViewport(new monaco.Range(first, 1, last, 1));
    toast(warn || `Put in ${ins.name} from the ${ins.library}${note}, lines ${first}–${last}`, warn ? 'warn' : 'ok');
  };
  // the code cannot change while it is being debugged
  // read only while debugging, and a file from outside the folder always (it is edited where it is)
  const shownOutside = !!shown && typeof outside[shown] === 'string';
  /** the tabs of files from outside the folder, and where each was found (the tab row marks them read only) */
  // the tabs of files from outside the folder: a lock, and in the tab's tip what the file is and where it is from (the
  // toolbar said it till 2026-12-10: spec 10.7, Assemblerns verktygsrad)
  const outsideTabs = useMemo(() => new Map(tabs.open.filter(p => isOutsidePath(p) || typeof outside[p] === 'string').map(p => [p,
    typeof libRead[p] === 'string' && !(p in imported) ? `${p}: a file of the macro library, read only (${info.macros?.file ?? 'the macro file'} is built from it: change its macros in Macros and code)`
      : `${foundOut.current[p] ?? p}: outside the project's folder, read only (Mimir's check and the build read it from there)`] as const)), [tabs.open, outside, libRead, imported, info.macros]);
  /* ---- the project's macro file (spec 10.8): Mimir builds it from the macro library as the code calls the library's
   * macros and as they are added, writes it when it changes (read only in the editor), and the main source imports it
   * once in place of the library's files ---- */
  const mf = info.macros ?? null;
  const shownMacros = !!mf && shown === mf.file;
  const codeLib = useCodeLib(s => s.listing);
  useEffect(() => { if (mf && !useCodeLib.getState().listing) void useCodeLib.getState().load(); }, [mf]);
  const makingMacros = useRef(false);
  /** a file's text as the editor has it now */
  const textNow = (p: string): string | undefined => { const m = models.current[p]; return m && !m.isDisposed() ? m.getValue() : textsRef.current[p]; };
  /** a file's text put in (one step to undo), written a moment later: only what changed, so the caret, a selection and
   *  a call's places being typed in stay where they are */
  const putText = (p: string, text: string) => {
    const m = models.current[p], monaco = monacoRef.current;
    if (m && !m.isDisposed() && monaco) {
      const old = m.getValue();
      let a = 0, b = 0;
      while (a < old.length && a < text.length && old[a] === text[a]) a++;
      while (b < old.length - a && b < text.length - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
      const s = m.getPositionAt(a), e = m.getPositionAt(old.length - b);
      applying.current = true;
      m.pushStackElement();
      m.pushEditOperations([], [{ range: new monaco.Range(s.lineNumber, s.column, e.lineNumber, e.column), text: text.slice(a, text.length - b) }], () => null);
      m.pushStackElement();
      applying.current = false;
    }
    setTexts(t => ({ ...t, [p]: text }));
    schedule(p);
  };
  /** the line that imports the macro file at the top of the main source, after the imports it has (when it has none
   *  of it): its path from the main source's folder */
  const importMacros = (file: string, into?: string) => {
    const at = into ?? main, text = at ? textNow(at) : undefined;
    if (!at || text == null || at === file) return;
    const from = at.includes('/') ? at.slice(0, at.lastIndexOf('/') + 1) : '';
    const rel = file.startsWith(from) ? file.slice(from.length) : `${'../'.repeat(from.split('/').length - 1)}${file}`;
    const lines = text.split('\n');
    const has = new RegExp(`^\\s*(?:#import(?:once)?|\\.include)\\s+"(?:\\./)?${rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`);
    if (lines.some(l => has.test(l))) return;
    let last = 0;
    lines.forEach((l, i) => { if (/^\s*(?:#import(?:once)?|\.include|\.import\s+source)\b/.test(l)) last = i + 1; });
    const line = lang === '64tass' ? `.include "${rel}"` : `#import "${rel}"`;
    lines.splice(last, 0, ...(last || !lines[0]?.trim() ? [line] : [line, '']));
    putText(at, lines.join('\n'));
    toast(`${at} imports ${rel} (line ${last + 1}): the macros Mimir puts in it are the project's`, 'ok');
  };
  /** the lines of a source (`src`, its path in the folder) that import the file `key` (as the check names it: as written,
   *  or from the source's folder) */
  const importsOf = (src: string, text: string, key: string): number[] => {
    const norm = (s: string) => s.replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
    const from = src.includes('/') ? src.slice(0, src.lastIndexOf('/') + 1) : '';
    const fromSrc = (p: string) => { const parts: string[] = []; for (const s of `${from}${p.replace(/\\/g, '/')}`.split('/')) { if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s); } return parts.join('/').toLowerCase(); };
    const k = norm(key), out: number[] = [];
    text.split('\n').forEach((l, i) => { const m = /^\s*(?:#import(?:once)?|\.include)\s+"([^"]+)"/.exec(l); if (m && (norm(m[1]) === k || fromSrc(m[1]) === k)) out.push(i + 1); });
    return out;
  };
  /** a file imported from outside the folder whose macros the macro file has too: its import lines taken out of the
   *  sources, the macro file imported in their place (the macros come from the library then) */
  const dropImport = (key: string) => {
    if (!mf) return;
    if (dbgRef.current) { toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
    const gone: string[] = [];
    for (const p of Object.keys(textsRef.current)) {
      if (p === mf.file || !ASM_SOURCE.test(p)) continue;
      const text = textNow(p) ?? '', at = importsOf(p, text, key);
      if (!at.length) continue;
      putText(p, text.split('\n').filter((_, i) => !at.includes(i + 1)).join('\n'));
      gone.push(p);
    }
    if (!gone.length) { toast(`No source imports ${foundOut.current[key] ?? key} itself: it comes in through another file`, 'warn'); return; }
    importMacros(mf.file);
    toast(`${gone.join(', ')} import${gone.length === 1 ? 's' : ''} ${mf.file} in place of ${foundOut.current[key] ?? key}: its macros come from the library now`, 'ok');
  };
  // Spindle and a cartridge (spec 10.7): what the project's loads or its cartridge come to, for the tabs Spindle and
  // Cartridge, the file with their names and macros, the disks and the .crt
  const partsWork = {
    dir, name, onInfo, files, texts, quiet, bins, imported, loaded, main: main ?? null, lang, args, others, check, debugging: !!dbg, stopDebug: () => stopDbg(true), textNow, putText, change, relist, importInto: importMacros,
    doBuild: () => doBuild(true), buildPart, start: startMade, toast,
    failed: (text: string) => { setBuild(b => b && { ...b, ok: false, log: `${b.log}\n\n${text}`.trim(), problems: [...b.problems, { file: '', line: 0, column: 0, msg: text, severity: 'error' }] }); ui.set({ outTab: 'build', outFolded: false }); },
  };
  cartRef.current = useCartWork({ ...partsWork, cart });
  spinRef.current = useSpindleWork({
    ...partsWork, spindle,
    putIn: (image, what) => {
      const m = dbgRef.current?.m;
      if (!(m instanceof AsmC64)) { toast('No C64 is being debugged: Run or Debug starts it', 'info'); return; }
      m.media?.name(image, `${name} (Spindle, ${what})`);
      if (m.changeDisk(image)) { toast(`${what[0].toUpperCase()}${what.slice(1)} is in the drive`, 'ok'); setTick(t => t + 1); }
    },
  });
  const dropImportRef = useRef(dropImport); dropImportRef.current = dropImport;
  /** the files from outside the folder the sources (`own`: path and text) import now, or one of those imports (read once
   *  are kept: one no source imports any more does not count) */
  const importedOutside = (own: [string, string][]): [string, string][] => {
    const out = Object.entries(imported).filter((e): e is [string, string] => typeof e[1] === 'string');
    const live = out.filter(([k]) => own.some(([q, s]) => importsOf(q, s, k).length));
    for (let grew = true; grew;) {
      grew = false;
      for (const e of out) if (!live.includes(e) && live.some(([k2, s2]) => importsOf(k2.replace(/\\/g, '/'), s2, e[0]).length)) { live.push(e); grew = true; }
    }
    return live;
  };
  const macrosImported = useRef(new Set<string>());
  useEffect(() => {
    if (!mf || !loaded || !main || dbg) return;
    const k = `${main}\n${mf.file}`;
    if (macrosImported.current.has(k) || !(main in textsRef.current)) return;
    macrosImported.current.add(k);
    importMacros(mf.file);
  }, [mf?.file, loaded, main, dbg]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!mf || !loaded || !codeLib) { if (!mf) useAsmLink.getState().set({ macroFile: null }); return; }
    // (what the project's sources are, the file itself not among them, and what they import from outside the folder)
    const own = Object.entries(quiet).filter(([p]) => p !== mf.file && ASM_SOURCE.test(p));
    const out = importedOutside(own);
    const built = codeLibProjectFile(codeLib.items, mf, [...own, ...out].map(([, t]) => t), lang, mf.file.split('/').pop()!);
    // where the macros the project defines itself are: a source of its own, or a file it imports from outside the folder
    // (the sources that import it: that import can give way to the macro file)
    const defined: AsmMacroDefined[] = [];
    if (built.own.length) for (const [p, t] of [...own, ...out]) {
      const names = codeLibMacros(t, lang).map(d => d.name).filter(n => built.own.includes(n));
      if (!names.length) continue;
      const outsider = !own.some(([q]) => q === p);
      defined.push({ key: p, where: outsider ? foundOut.current[p] ?? p : p, outside: outsider, names, importers: outsider ? own.filter(([q, s]) => importsOf(q, s, p).length).map(([q]) => q) : [] });
    }
    useAsmLink.getState().set({ macroFile: { ...built, file: mf.file, defined } });
    if (dbg || makingMacros.current || textNow(mf.file) === built.text) return;
    if (paths.has(mf.file) || mf.file in textsRef.current) { putText(mf.file, built.text); return; }
    makingMacros.current = true;
    void change({ dir, op: 'file', path: mf.file, text: built.text }).finally(() => { makingMacros.current = false; });
  }, [quiet, codeLib, mf, lang, imported, loaded, dbg, paths]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => useAsmLink.getState().set({ macroFile: null }), []);
  // what the editor shows of it: the file opened is a folded list of its macros (its code on request), and a source
  // that imports it has the list under the import line, one line that unfolds (a view zone: what the user sees is not
  // what the assembler reads)
  const macroBuilt = useAsmLink(s => s.macroFile);
  const [macroCode, setMacroCode] = useState(false);
  const macroList = shownMacros && !macroCode && !!macroBuilt;
  /* ---- a line of the macro file is a line of a file of the macro library (CodeLibBuilt.from): the debugger's line in a
   * macro's code, a definition (F12), a problem's line go to the library's file, the original, read only in a tab of its
   * own, and not to what Mimir built of it. The library's files are read as they are on disk (again when the library
   * changes and when the window comes back); a line counts only while both files have the same text on it ---- */
  const libDir = codeLib?.folders.macro ?? null;
  const libKey = (file: string) => `${libDir}${libDir?.includes('\\') ? '\\' : '/'}${file}`;
  const libFiles = mf && macroBuilt ? [...new Set(macroBuilt.from.flatMap(f => (f ? [f.file] : [])))].sort().join('\n') : '';
  useEffect(() => {
    if (!kr || !libDir || !libFiles) { setLibRead(o => (Object.keys(o).length ? {} : o)); return; }
    let alive = true;
    const keys = libFiles.split('\n').map(libKey);
    const read = () => void Promise.all(keys.map(k => kr.assemblerReadOutside({ dir, path: k, libdirs: [] }).then(r => [k, r.found ? r.text : undefined] as const, () => [k, undefined] as const))).then(rs => {
      if (!alive) return;
      const n: Record<string, string> = {};
      for (const [k, t] of rs) if (typeof t === 'string') n[k] = t;
      setLibRead(o => (Object.keys(o).length === Object.keys(n).length && Object.entries(n).every(([k, t]) => o[k] === t) ? o : n));
    });
    read();
    window.addEventListener('focus', read);
    return () => { alive = false; window.removeEventListener('focus', read); };
  }, [libFiles, libDir, codeLib, dir]); // eslint-disable-line react-hooks/exhaustive-deps
  const macroText = mf ? texts[mf.file] : undefined;
  const libMap = useMemo(() => {
    const to = new Map<number, { file: string; line: number }>(), back = new Map<string, number>();
    if (!macroBuilt || macroText == null || !libDir) return { to, back };
    const mine = macroText.split('\n'), theirs = new Map<string, string[] | null>();
    macroBuilt.from.forEach((f, i) => {
      if (!f || mine[i] == null) return;
      const key = libKey(f.file);
      if (!theirs.has(key)) { const t = libRead[key]; theirs.set(key, typeof t === 'string' ? t.split('\n') : null); }
      const their = theirs.get(key)?.[f.line - 1];
      if (their == null || their.replace(/\r$/, '').trim() !== mine[i].replace(/\r$/, '').trim()) return;
      to.set(i + 1, { file: key, line: f.line }); back.set(`${key}\n${f.line}`, i + 1);
    });
    return { to, back };
  }, [macroBuilt, macroText, libRead, libDir]); // eslint-disable-line react-hooks/exhaustive-deps
  libLines.current = {
    to: (p, l) => (mf && p === mf.file ? libMap.to.get(l) ?? null : null),
    back: (p, l) => { const n = mf ? libMap.back.get(`${p}\n${l}`) : undefined; return n ? { file: mf!.file, line: n } : null; },
  };
  /** whether a file shown from outside the folder is one of the macro library's (the macro file is built from it) */
  const ofLibrary = (p: string | null) => !!p && typeof libRead[p] === 'string' && !(p in imported);
  const [zoneOpen, setZoneOpen] = useState<Record<string, boolean>>({});
  // (in each editor: the first's file, and the split's; components/AsmEditorZones.tsx)
  const zoneAt = { monaco: monacoRef.current, ready: state === 'ready', file: mf?.file ?? null, built: macroBuilt };
  useMacroZones({ ...zoneAt, ed, gen: 0, path: shown, text: shown ? quiet[shown] : undefined, open: !!shown && !!zoneOpen[shown],
    onToggle: () => { if (shown) setZoneOpen(z => ({ ...z, [shown]: !z[shown] })); }, onOpenFile: () => { if (mf) openFile(mf.file); } });
  useMacroZones({ ...zoneAt, ed: ed2, gen: ed2Gen, path: side, text: side ? quiet[side] : undefined, open: !!side && !!zoneOpen[side],
    onToggle: () => { if (side) setZoneOpen(z => ({ ...z, [side]: !z[side] })); }, onOpenFile: () => { if (mf) showSide(mf.file); } });

  /* ---- pictures: the .byte lines of a block of sprites, a charset or a bitmap drawn as they look (lib/asmgfx.ts), as
     the re-assembler's listing draws them when Settings → General → Show graphics as pictures is on. A picture is a
     view zone above the lines it stands for, which are hidden while the caret is not on one of them (in each editor) ---- */
  const gfxOn = useUi(s => s.gfxPictures);
  const analysis = useAsmLink(s => s.analysis);
  // (what is drawn in a picture goes to the lines that write it, as what is drawn in the inspector or Graphics does)
  const picAt = { monaco: monacoRef.current, ready: state === 'ready', on: gfxOn, check: cycCheck, marks: blocks.marks, lang, analysis,
    onPick: onPick, onDraw: (changes: { addr: Addr; value: number }[]) => void writeBytes(changes) };
  usePictureZones({ ...picAt, ed, gen: 0, path: shown, text: shown ? quiet[shown] : undefined });
  usePictureZones({ ...picAt, ed: ed2, gen: ed2Gen, path: side, text: side ? quiet[side] : undefined });
  // the graphs of data (lib/datagraph, spec 10.7): with Data graphs on (the Graphs button), a curve of the values each
  // run of data lines writes, above its lines (a marked block's under its @block line)
  const graphsOn = useUi(s => s.dataGraphs);
  const graphAt = { monaco: monacoRef.current, ready: state === 'ready', on: graphsOn, check: cycCheck, marks: blocks.marks, lang, analysis, onPick };
  useGraphZones({ ...graphAt, ed, gen: 0, path: shown, text: shown ? quiet[shown] : undefined });
  useGraphZones({ ...graphAt, ed: ed2, gen: ed2Gen, path: side, text: side ? quiet[side] : undefined });

  // the macro library's macros in the editor's suggestions (those the project's sources define themselves left out);
  // one chosen goes in the macro file: it is made with it when the project has none, added when the calls are off
  const macroFileOf = () => `${main?.includes('/') ? main.slice(0, main.lastIndexOf('/') + 1) : ''}macros.asm`;
  const useMacroRef = useRef<(name: string) => void>(() => { });
  // (a macro's file is what goes in: its macros belong together)
  useMacroRef.current = (name: string) => {
    const f = codeLib ? codeLibAllMacros(codeLib.items, lang).find(e => e.name === name)?.item : undefined;
    if (!f) return;
    if (!mf) {
      const file = macroFileOf();
      onInfo(`Build ${file}`, { macros: { file, macros: [], collections: [f.name] } });
      toast(`${f.file} goes in ${file}, all its macros: Mimir builds it from the macro library, and ${main ?? 'the main source'} imports it`, 'ok');
    } else if (mf.called === false && !mf.collections.includes(f.name)) {
      onInfo(`Use ${f.file} in ${mf.file}`, { macros: { ...mf, collections: [...mf.collections, f.name] } });
      toast(`${f.file} goes in ${mf.file}, all its macros`, 'ok');
    }
  };
  useEffect(() => {
    const own = new Set<string>();
    const mine = Object.entries(quiet).filter(([p]) => p !== mf?.file && ASM_SOURCE.test(p));
    for (const [, t] of [...mine, ...importedOutside(mine)]) for (const d of codeLibMacros(t, lang)) own.add(d.name);
    const inFile = new Set(macroBuilt?.macros.map(m => m.name) ?? []), file = mf?.file ?? macroFileOf();
    const macros: AsmLibMacro[] = (codeLib ? codeLibAllMacros(codeLib.items, lang) : []).filter(e => !own.has(e.name)).map(e => ({
      name: e.name, how: e.how, sig: codeLibSignature(e, lang), snippet: codeLibCall(e, lang, true), description: e.description, in: e.item.name,
      note: inFile.has(e.name) ? `In ${file} already (with its file, ${e.item.file}).` : mf ? (mf.called !== false ? `Called, its file (${e.item.file}, all its macros) goes in ${file}.` : `Chosen, its file (${e.item.file}, all its macros) is added to ${file}.`) : `Chosen, Mimir builds ${file} with its file (${e.item.file}, all its macros), and the main source imports it once.`,
    }));
    void import('../monaco/providers').then(({ asmContext }) => { asmContext.macros = macros; asmContext.useMacro = n => useMacroRef.current(n); });
  }, [codeLib, lang, mf, macroBuilt, quiet, imported]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { void import('../monaco/providers').then(({ asmContext }) => { asmContext.macros = []; }); }, []);
  // (the library read when the Assembler opens: its macros are suggested)
  useEffect(() => { if (!useCodeLib.getState().listing) void useCodeLib.getState().load(); }, []);
  // read only while debugging, a file from outside the folder always (it is edited where it is), the macro file Mimir builds
  useEffect(() => {
    const ro = (e: Monaco.editor.IStandaloneCodeEditor | null, p: string | null) => {
      if (!e) return;
      const out = !!p && typeof outside[p] === 'string', macros = !!mf && p === mf.file, spin = !!p && p === (spindle ?? cart)?.file;
      e.updateOptions({ readOnly: !!dbg || out || macros || spin, readOnlyMessage: { value: spin ? `${p} is written by Mimir from the tab ${spindle ? 'Spindle: the loads\'' : 'Cartridge: the'} names and the macros follow what is set there` : ofLibrary(p) ? `${baseName(p!)} is a file of the macro library (${p}): ${mf?.file ?? 'the macro file'} is built from it. Change its macros in Macros and code` : out ? `${foundOut.current[p!] ?? p} is outside the project's folder: Mimir's check and the build read it from there, edit it where it is (or copy it into the folder)` : macros ? `${p} is built by Mimir from the macro library: change the macros there (Macros and code), or add one to it` : 'The program is being debugged: Stop to edit' } });
    };
    ro(ed.current, shown); ro(ed2.current, side);
  }, [dbg, state, shownOutside, shownMacros, shown, side, ed2Gen, mf?.file, spindle?.file, cart?.file, libRead]); // eslint-disable-line react-hooks/exhaustive-deps
  // the debugger's line, in each editor's file; at no line of the sources (the KERNAL's CHROUT, an interrupt, code copied
  // elsewhere), the line it is running for: the JSR's, or the line an interrupt came before
  const pcDeco = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const pcDeco2 = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  // ---- the list of breakpoints (spec 13.2e, in an Assembler project): its rows and what is done to them. The
  // breakpoints on lines are the Assembler's own (its store, with what is said of each); the watchpoints and the
  // watched squares are the project's (info), changed with onInfo ----
  const listC = dbg?.c ?? check ?? null;
  const watchList = info.watchpoints ?? NO_WATCHPOINTS, screenList = info.screenStops ?? NO_SQUARES;
  const watchRows = watchNow(dbg).rows;
  const breakLines = bpAll(listC);
  const breakList = asmBreakRows({ breaks: breakLines, watch: watchRows, screens: screenList });
  const rowSrc = (r: BreakRow) => breakList.src.get(r.key);
  const watchOfRow = (r: BreakRow) => { const s = rowSrc(r); return s?.t === 'watch' ? watchRows[s.i] ?? null : null; };
  const srcText = (f: string, l: number) => { const m = models.current[f]; return (m && !m.isDisposed() ? (l <= m.getLineCount() ? m.getLineContent(l) : '') : (texts[f] ?? '').split('\n')[l - 1] ?? '').trim(); };
  const setWatchpoints = (label: string, list: AsmWatchpoint[]) => onInfo(label, { watchpoints: tidyAsmWatchpoints(list) });
  const setSquares = (label: string, list: AsmScreenStop[]) => onInfo(label, { screenStops: tidyAsmScreenStops(list) });
  const bpHere = dbg && !dbgBusy ? bpAt(dbg.c).get(dbg.m.cpu.pc) : undefined;
  const bpHereCond = bpHere ? tidyCond({ when: bpHere.info?.when, every: bpHere.info?.every }) : null;
  const bpHereHolds = (() => { if (!dbg || !bpHereCond?.when) return true; const k = bpConds(dbg.c).get(dbg.m.cpu.pc); return !k?.fn || !!k.fn(condCtx(dbg.m)); })();
  const goBreakRow = (r: BreakRow) => {
    const s = rowSrc(r);
    if (s?.t === 'line') { openFile(s.file, { line: s.line }); return; }
    if (s?.t === 'screen') {
      const what = `The square at ${screenSquareText(s)}`;
      if (dbg?.m instanceof AsmC64) { setC64({ open: true }); toast(`${what} has a box round it on the C64 screen beside the code`, 'info'); }
      else toast(`${what} is a part of the C64's picture: it is shown, and watched, while the whole C64 is debugged (Debug with Runs in: Whole C64)`, 'info');
      return;
    }
    const w = watchOfRow(r);
    if (!w) return;
    if (w.start == null || !listC) { toast(w.start == null ? `${asmWatchText(w.w)}: ${w.error ?? 'it is nowhere now'}` : 'The program does not assemble now: where the watchpoint is is not known', 'info'); return; }
    const l = asmLineAt(listC, w.start);
    if (l && (paths.has(l.file) || l.file in outside || isOutsidePath(l.file))) openFile(l.file, { line: l.line || 1 });
    else toast(`${asmWatchText(w.w)} is $${h4(w.start)}, memory that no line of the sources writes: there is no line to show`, 'info');
  };
  const nameBreakRow = (r: BreakRow, name: string) => {
    const s = rowSrc(r), n = tidyBreakName(name);
    if (s?.t === 'line') bpSay(s.file, s.line, { name: n || undefined });
    else if (s?.t === 'watch') setWatchpoints('Name a watchpoint', watchList.map((w, i) => (i === s.i ? { ...w, name: n } : w)));
    else if (s?.t === 'screen') setSquares('Name a watched square', screenList.map(q => (q.x === s.x && q.y === s.y ? { ...q, name: n } : q)));
  };
  const switchBreakRows = (rows: BreakRow[], on: boolean) => {
    let ws = [...watchList], sq = [...screenList], wc = false, sc = false;
    for (const r of rows) {
      const s = rowSrc(r);
      if (s?.t === 'line') bpSay(s.file, s.line, { off: on ? undefined : true });
      else if (s?.t === 'watch') { if (ws[s.i] && ws[s.i].on !== 'none') { ws = ws.map((w, i) => (i === s.i ? { ...w, off: !on } : w)); wc = true; } }
      else if (s?.t === 'screen') { sq = sq.map(q => (q.x === s.x && q.y === s.y && q.on !== 'none' ? { ...q, off: !on } : q)); sc = true; }
    }
    if (wc) setWatchpoints(on ? 'Switch watchpoints on' : 'Switch watchpoints off', ws);
    if (sc) setSquares(on ? 'Switch watched squares on' : 'Switch watched squares off', sq);
  };
  const removeBreakRows = (rows: BreakRow[]) => {
    const gone = rows.map(rowSrc), lines = new Map<string, number[]>();
    for (const s of gone) if (s?.t === 'line') lines.set(s.file, [...(lines.get(s.file) ?? []), s.line]);
    for (const [p, ls] of lines) {
      const left = bpList(p).filter(b => !ls.includes(b.line));
      if (models.current[p] && !models.current[p].isDisposed()) setBps(p, left.map(b => b.line));
      else { useAssembler.getState().setBps(dir, p, left.map(b => b.line)); bpChanged(); }
    }
    const wi = new Set(gone.flatMap(s => (s?.t === 'watch' ? [s.i] : []))), sk = new Set(gone.flatMap(s => (s?.t === 'screen' ? [`${s.x},${s.y}`] : [])));
    if (wi.size) setWatchpoints(wi.size === 1 ? 'Remove a watchpoint' : `Remove ${wi.size} watchpoints`, watchList.filter((_, i) => !wi.has(i)));
    if (sk.size) setSquares(sk.size === 1 ? 'Remove a watched square' : `Remove ${sk.size} watched squares`, screenList.filter(q => !sk.has(`${q.x},${q.y}`)));
    if (lines.size) setTick(t => t + 1);
  };
  const setWatchOnRow = (r: BreakRow, on: WatchOn) => { const s = rowSrc(r); if (s?.t === 'watch') setWatchpoints('Watchpoint', watchList.map((w, i) => (i === s.i ? { ...w, on } : w))); };
  const setScreenOnRow = (r: BreakRow, on: ScreenOn) => { const s = rowSrc(r); if (s?.t === 'screen') setSquares('Watched square', screenList.map(q => (q.x === s.x && q.y === s.y ? { ...q, on } : q))); };
  /** a square of the picture clicked with the screen's Watch switch on: put in (it stops at the write), or taken away */
  const markSquare = (at: { x: number; y: number }) => {
    const had = screenList.find(q => q.x === at.x && q.y === at.y);
    if (!had && screenList.length >= SCREEN_STOPS_MAX) { toast(`${SCREEN_STOPS_MAX} squares are watched already: take one away first (the Breakpoints tab under the code)`, 'warn'); return; }
    setSquares(had ? 'Remove a watched square' : 'Watch a square of the screen', had ? screenList.filter(q => q !== had) : [...screenList, { x: at.x, y: at.y, on: 'write' }]);
    toast(had ? `The square at ${screenSquareText(at)} is no longer watched` : `The square at ${screenSquareText(at)} is watched: the run stops after the instruction that writes a byte its picture is drawn from (the Breakpoints tab under the code has it)`, 'info');
  };
  /** a stop typed into the list: a breakpoint on a line, or a watchpoint; the answer is why it cannot be set, or null */
  const addBreakRow = (kind: BreakAddKind, text: string): string | null => {
    if (kind === 'drive') return 'An Assembler project has no breakpoints in the 1541\'s code';
    if (kind === 'code') {
      const at = parseAsmBreakPlace(text, [...paths].filter(p => ASM_SOURCE.test(p)), name => {
        const a = listC?.names.get(name);
        if (a == null) return undefined;
        const l = listC ? asmLineAt(listC, a) : null;
        return l && paths.has(l.file) ? { file: l.file, line: l.line } : null;
      });
      if ('error' in at) return at.error;
      const lines = at.file in textsRef.current ? textsRef.current[at.file].split('\n').length : models.current[at.file]?.getLineCount() ?? 0;
      if (at.line > lines) return `${at.file} has ${lines} line${lines === 1 ? '' : 's'}`;
      if (bpLines(at.file).includes(at.line)) return `There is already a breakpoint on ${asmBreakPlace(at)}`;
      if (models.current[at.file] && !models.current[at.file].isDisposed()) setBps(at.file, [...bpLines(at.file), at.line]);
      else { useAssembler.getState().setBps(dir, at.file, [...bpLines(at.file), at.line].sort((a, b) => a - b)); bpChanged(); }
      setTick(t => t + 1);
      return null;
    }
    if (!listC) return 'The program does not assemble yet: a watchpoint is on a label of the program or an address, read with the program\'s names';
    const w = parseAsmWatch(text, asmDebugNames(listC));
    if ('error' in w) return w.error;
    const on: WatchOn = kind === 'watch' ? 'none' : kind, len = w.len > 1 ? w.len : undefined;
    const same = watchRows.find(r => r.start === w.start && r.end === w.start + w.len);
    if (same && same.w.on === on) return on === 'none' ? `${asmWatchText(same.w)} is watched already` : `Mimir's Debug stops on ${asmWatchText(same.w)} ${watchOnSentence(on)} already`;
    if (!same && watchList.length >= ASM_WATCH_MAX) return `The project has ${ASM_WATCH_MAX} watchpoints already: remove one first`;
    setWatchpoints('Watchpoint', same ? watchList.map((x, i) => (i === same.i ? { ...x, on } : x)) : [...watchList, { at: w.at, ...(len ? { len } : {}), on }]);
    return null;
  };
  /** the condition asked for: of a line's breakpoint or of a watchpoint (BreakCondModal) */
  const condRow = condAsk ? breakList.rows.find(r => r.key === condAsk) ?? null : null;
  const saveCond = (c: BreakCond | null) => {
    const s = condRow ? rowSrc(condRow) : null;
    if (s?.t === 'line') bpSay(s.file, s.line, { when: c?.when, every: c?.every });
    else if (s?.t === 'watch') setWatchpoints('Watchpoint condition', watchList.map((w, i) => (i === s.i ? { at: w.at, len: w.len, on: w.on, name: w.name, off: w.off, ...(c?.when ? { when: c.when } : {}), ...(c?.every ? { every: c.every } : {}) } : w)));
    setCondAsk(null);
  };
  /** the times the run was at each line's breakpoint (a line of a macro's body: in every call of it) */
  const hitsByRow = (() => { const out = new Map<string, number>(); if (dbg) for (const [a, b] of bpAt(dbg.c)) { const k = asmBreakKey(b.file, b.line); out.set(k, (out.get(k) ?? 0) + (dbg.hits.get(a) ?? 0)); } return out; })();
  const condsNow = dbg ? bpConds(dbg.c) : null;
  /** stopped: what the screen editor drew, written into the debugged machine's screen (spec 10.9) */
  const writeScreenDbg = (w: readonly ScreenDocWrite[]) => { const d = dbgRef.current; if (!d || busyRef.current || !w.length) return; machineScreenWrite(d.m, w); stopped(d); };
  /** a name no name of the program is, for a new screen: screen, screen2 … */
  const freeScreenName = (): string => { const has = (n: string) => !!check?.names.has(n); for (let i = 1; ; i++) { const n = i === 1 ? 'screen' : `screen${i}`; if (!has(n) && !has(`${n}_colors`)) return n; } };
  const pokeDbg = (a: Addr, v: number) => { const d = dbgRef.current; if (!d || busyRef.current) return; if (d.m instanceof AsmC64) d.m.pokeRam(a, v); else d.m.poke(a, v); stopped(d); };
  const breaksPanel = (
    <BreakpointsPanel asm rows={breakList.rows} focusReq={breaksAsk}
      addrText={r => { const s = rowSrc(r); return s?.t === 'line' ? asmBreakPlace(s) : `$${h4(r.addr & 0xffff)}`; }}
      spanOf={r => asmWatchSpan(watchRows, r.key) ?? `$${h4(r.addr & 0xffff)}`}
      whereOf={r => {
        const s = rowSrc(r);
        if (s?.t === 'line') return r.addr < 0 ? '' : listC?.check.labels.get(r.addr) ? `${listC.check.labels.get(r.addr)} · $${h4(r.addr)}` : `$${h4(r.addr)}`;
        const w = watchOfRow(r);
        if (w) return w.start == null ? w.error ?? 'nowhere now' : `$${h4(w.start)}${w.end - w.start > 1 ? `-$${h4(w.end - 1)}` : ''}${w.error ? ` · ${w.error}` : ''}`;
        return r.kind === 'screen' ? screenSquareText({ x: r.x ?? 0, y: r.y ?? 0 }) : '';
      }}
      codeOf={r => { const s = rowSrc(r); if (s?.t === 'line') return r.addr < 0 ? null : srcText(s.file, s.line); const w = watchOfRow(r); if (!w || w.start == null || !listC) return ''; const l = asmLineAt(listC, w.start); return l && paths.has(l.file) ? `${l.file}:${l.line}` : ''; }}
      atCursor={r => { const s = rowSrc(r); return s?.t === 'line' && s.file === shown && ed.current?.getPosition()?.lineNumber === s.line; }}
      bytesOf={r => {
        const w = watchOfRow(r);
        if (!w || w.start == null) return null;
        const n = Math.min(w.end - w.start, WATCH_SHOWN), start = w.start;
        if (dbg) return Array.from({ length: n }, (_, i) => dbg.m.peek((start + i) & 0xffff) & 0xff);
        // (not debugging: the bytes the program has there as it is assembled; memory it does not write is known in a run)
        const a = listC?.asm;
        if (!a) return null;
        for (let i = 0; i < n; i++) if (!a.written[start + i]) return null;
        return Array.from({ length: n }, (_, i) => a.mem[start + i]);
      }}
      condError={r => { const w = watchOfRow(r); if (!w?.w.when || !listC) return null; const k = compileCond(w.w.when, asmDebugNames(listC), true); return 'error' in k ? k.error : null; }}
      nameOf={a => (listC ? placeName(listC, a) : `$${h4(a)}`)}
      dbg={dbg ? {
        busy: dbgBusy,
        at: r => { if (dbgBusy) return false; const s = rowSrc(r); return s?.t === 'line' ? !!bpHere && bpHere.file === s.file && bpHere.line === s.line : r.kind === 'access' ? dbg.watchHit?.key === r.key : r.kind === 'screen' && dbg.screenHit?.key === r.key; },
        hits: r => (r.kind === 'code' ? hitsByRow.get(r.key) ?? 0 : 0),
        condNow: r => { const k = r.kind === 'code' && r.addr >= 0 ? condsNow?.get(r.addr) : undefined; return k ? { holds: !k.fn || !!k.fn(condCtx(dbg.m)), ...(k.error ? { error: k.error } : {}) } : null; },
        was: a => dbg.watched?.get(a), seen: r => dbg.watch.seen.get(r.key),
        shot: r => { const m = dbg.m; return r.kind === 'screen' && m instanceof AsmC64 ? { seen: m.screens.seen.get(r.key), src: m.screens.sources(r.key) } : null; },
      } : null}
      onGo={goBreakRow} onName={nameBreakRow} onSwitch={switchBreakRows} onRemove={removeBreakRows} onCond={r => setCondAsk(r.key)} onWatchOn={setWatchOnRow} onScreenOn={setScreenOnRow} onListed={null}
      valueOf={t => initValue(t, asmDebugNames(listC))} onPoke={dbg && !dbgBusy ? (r, v) => { if (r.addr >= 0) pokeDbg(r.addr, v); } : null}
      onWriter={writeGo}
      onRunTo={dbgBusy ? null : r => { if (r.addr < 0) { toast('The line has no code now: there is nothing to run to', 'info'); return; } const d = dbgRef.current, s = rowSrc(r), goal: AsmGoal | Addr = s?.t === 'line' ? { addr: r.addr, file: s.file, line: s.line } : r.addr; if (!d) void startDebug(false, goal); else { const of = partOf(d, goal); go(x => x.cpu.pc === r.addr && here(d, r.addr, of)); } }}
      onAdd={addBreakRow} onCopy={(t, what) => void navigator.clipboard.writeText(t).then(() => toast(what, 'ok'))} onMenu={onMenu} />
  );
  const breaksOn = breakList.rows.filter(r => !r.off && !(r.kind === 'access' && r.on === 'none') && !(r.kind === 'screen' && r.shot === 'none')).length;
  /** why the run stands where it does when it is not at a breakpoint: a watchpoint or a watched square stopped it, or
   *  the next instruction makes an access a watchpoint stops at; at a breakpoint whose condition does not hold now
   *  (stepped onto it), that */
  const dbgNote = (() => {
    if (!dbg || dbgBusy) return null;
    const c = dbg.c, m = dbg.m, named = (a: Addr) => placeName(c, a), wh = dbg.watchHit, sh = dbg.screenHit;
    const spanOf = (s: { start: number; end: number }) => { const r = watchRows.find(w => w.start === s.start && w.end === s.end); return r ? `${asmWatchText(r.w)}${r.w.name ? ` (“${r.w.name}”)` : ''}` : `$${h4(s.start)}`; };
    const condOf = (s: { when?: string; every?: number }) => { const k = tidyCond({ when: s.when, every: s.every }); return k ? `, ${condText(k)}` : ''; };
    if (bpHere && !bpHere.info?.off && bpHereCond && !bpHereHolds) return `At the breakpoint on ${lineText(c, m.cpu.pc) ?? `$${h4(m.cpu.pc)}`}, which does not stop the run now: its condition (${condText(bpHereCond)}) does not hold`;
    if (wh?.after) return `Stopped after ${named(wh.by)} ${wh.how === 'rmw' ? 'changed' : 'wrote'} ${named(wh.addr)}: it was $${h2(wh.old)} and is $${h2(wh.value)} now. The watchpoint on ${spanOf(wh.stop)} stops the run ${watchOnSentence(wh.stop.on)}${condOf(wh.stop)}`;
    if (sh) return `${screenHitText(sh, named)}. It stops the run ${sh.stop.on === 'drawn' ? 'when the picture in it is drawn changed' : 'at a write to a byte it is drawn from'} (the Breakpoints tab under the code)`;
    const ws = watchOf(dbg), acc = ws ? watchNext(ws, a => m.peek(a), m.cpu, () => condCtx(m)) : null;
    return acc ? `Stopped before it ${acc.how === 'read' ? 'reads' : acc.how === 'write' ? 'writes' : 'reads and writes'} ${named(acc.addr)}: the watchpoint on ${spanOf(acc.stop)} stops the run ${watchOnSentence(acc.stop.on)}${condOf(acc.stop)}` : null;
  })();
  const atBp = dbg && bpHere && !bpHere.info?.off && bpHereHolds && lineText(dbg.c, dbg.m.cpu.pc) ? `${bpHere.info?.name ? `“${bpHere.info.name}”, ` : ''}${lineText(dbg.c, dbg.m.cpu.pc)}${bpHereCond ? ` (${condText(bpHereCond)})` : ''}` : null;
  // (a macro's code: the line of its body is the debugger's, the line that calls it marked as the JSR's is)
  // (a line of the macro file: the line of the library's file it is from; `pcBuilt`: the line as the program has it,
  // marked too when the macro file's code is shown)
  const original = <T extends { file: string; line: number }>(l: T | null): T | null => { const g = l ? libLines.current.to(l.file, l.line) : null; return g ? { ...l!, file: g.file, line: g.line } : l; };
  const pcBuilt = dbg && !dbgBusy ? asmMacroAt(dbg.c, dbg.m.cpu.pc) ?? asmLineAt(dbg.c, dbg.m.cpu.pc) : null;
  const pcMacro = dbg && !dbgBusy ? original(asmMacroAt(dbg.c, dbg.m.cpu.pc)) : null;
  const pcLine = original(pcBuilt);
  const site = dbg && !dbgBusy && !pcLine ? asmCallSite(dbg.c, dbg.m, dbg.spin?.keptAt) : null;
  const via = site ? `inside ${site.by === 'jsr' ? 'the JSR on' : 'an interrupt that came before'} ${site.file} line ${site.line}` : null;
  // the drive's breakpoints for its column (every one, and those that are on), and the line of the program's own drive
  // code its CPU stands at, marked in the editor while its code is followed
  // (when nothing is debugged, the program's drive code as built in the column: its breakpoints by the program built)
  const builtShown = !dbg && follow && driveBuilt.length > 0;
  /** Drive code in the toolbar: the column on or off; with no drive code in the program, why the column has nothing */
  const driveCodeBtn = () => {
    if (driveBuilt.length) { setFollow(!builtShown); return; }
    toast(builtC ? `The program${main ? ` (${baseName(main)})` : ''} has no drive code: Drive code shows a .pseudopc block (64tass: .logical) that runs in the 1541's RAM ($0000-$07ff), as a fast loader sends to the drive with M-W, a line for each statement at the address it runs at`
      : 'The program does not assemble yet: once it does, Drive code shows its .pseudopc blocks (64tass: .logical) that run in the 1541\'s RAM', 'info');
  };
  const lineDriveNow = dbg?.m instanceof AsmC64 && follow ? lineDrive(dbg.c) : builtShown && builtC ? lineDrive(builtC) : null;
  const driveShown = new Set<number>([...driveAddrs, ...(lineDriveNow ? lineDriveNow.keys() : [])]);
  const driveOn = new Set<number>([...driveAddrs, ...[...(lineDriveNow ?? [])].filter(([, b]) => !b.info?.off).map(([r]) => r)]);
  const driveM = dbg?.m instanceof AsmC64 && follow && !dbgBusy ? dbg.m : null, drivePcAt = driveM?.m.drive ? driveM.m.drive.cpu.pc : null;
  const drivePc = driveM && drivePcAt != null ? (() => { const l = driveLineAt(dbg!.c, drivePcAt, driveBytesAt(driveM, drivePcAt)); return l ? { file: l.file, line: l.line, pc: drivePcAt } : null; })() : null;
  // (a Pause stopped the run: its line lit for a moment, a band over the PC's mark)
  const flashOn = !!dbg && !dbgBusy && flashes.lit(dbg.m.cpu.pc);
  useEffect(() => {
    const monaco = monacoRef.current;
    if (state !== 'ready' || !monaco) return;
    /** the line of the program's own drive code the drive's CPU stands at (C64 + drive) */
    const driveDeco = (file: string | null): Monaco.editor.IModelDeltaDecoration[] => (drivePc && drivePc.file === file ? [{ range: new monaco.Range(drivePc.line, 1, drivePc.line, 1), options: { isWholeLine: true, className: 'asm-drive-pc-line', glyphMarginClassName: 'asm-drive-pc-glyph',
      glyphMarginHoverMessage: { value: `Drive 8's CPU runs this line next ($${h4(drivePc.pc)} in the 1541): the program's own drive code, where the drive stands at the C64's cycle (C64 + drive)` } } }] : []);
    const paint = (e: Monaco.editor.IStandaloneCodeEditor | null, held: typeof pcDeco, file: string | null) => {
      if (!e) return;
      if (!held.current) held.current = e.createDecorationsCollection();
      const deco = held.current;
      if (!pcLine && site && site.file === file) {
        const pc = dbg!.m.cpu.pc, at = `${names.get(pc) ?? ''}${names.has(pc) ? ' ' : ''}($${h4(pc)})`;
        deco.set([{ range: new monaco.Range(site.line, 1, site.line, 1), options: { isWholeLine: true, className: 'scr-call-line', glyphMarginClassName: 'scr-call-glyph',
          glyphMarginHoverMessage: { value: site.by === 'jsr' ? `The debugger is at ${at}, inside this line's JSR: the run comes back after this line once the routine returns (Out, Shift+F6, runs until the routine it is in returns)` : `The debugger is at ${at}, in an interrupt that came before this line ran: its RTI comes back here` } } },
          ...(flashOn ? [{ range: new monaco.Range(site.line, 1, site.line, 1), options: { isWholeLine: true, className: 'pc-flash' } }] : []), ...driveDeco(file)]);
        return;
      }
      const l = pcLine && pcLine.file !== file && pcBuilt?.file === file ? pcBuilt : pcLine, out: Monaco.editor.IModelDeltaDecoration[] = [];
      if (pcMacro && pcMacro.call.file === file && !(pcMacro.file === file && pcMacro.line === pcMacro.call.line)) {
        out.push({ range: new monaco.Range(pcMacro.call.line, 1, pcMacro.call.line, 1), options: { isWholeLine: true, className: 'scr-call-line', glyphMarginClassName: 'scr-call-glyph',
          glyphMarginHoverMessage: { value: `The debugger is in the code of ${pcMacro.name}, which this line calls: ${baseName(pcMacro.file)} line ${pcMacro.line}. Over (F6) runs the rest of it, back after this line` } } });
      }
      if (l && l.file === file) out.push({ range: new monaco.Range(l.line, 1, l.line, 1), options: atBp
        ? { isWholeLine: true, className: 'scr-pc-line scr-pc-bp', linesDecorationsClassName: 'scr-pc-bp-bar', glyphMarginClassName: 'scr-pc-bp-glyph', overviewRuler: { color: '#ff5a6e', position: monaco.editor.OverviewRulerLane.Full } }
        : { isWholeLine: true, className: 'scr-pc-line', glyphMarginClassName: 'scr-pc-glyph' } });
      if (l && l.file === file && flashOn) out.push({ range: new monaco.Range(l.line, 1, l.line, 1), options: { isWholeLine: true, className: 'pc-flash' } });
      out.push(...driveDeco(file));
      if (out.length) deco.set(out); else deco.clear();
    };
    paint(ed.current, pcDeco, shown); paint(ed2.current, pcDeco2, side);
  });
  // starting and stopping change the editors' size: laid out again once drawn (or the line numbers stay a line off)
  useEffect(() => {
    const id = requestAnimationFrame(() => { ed.current?.layout(); ed2.current?.layout(); });
    return () => cancelAnimationFrame(id);
  }, [!!dbg, state, ui.outFolded, c64.open, active, split?.side, ed2Gen]); // eslint-disable-line react-hooks/exhaustive-deps
  // the keys outside the editor: F5 runs, Ctrl+Shift+B builds, F8 / F6 / Shift+F6 step, Ctrl+S writes; the tabs'
  // Ctrl+Tab (Ctrl+PageDown), Ctrl+Shift+Tab (Ctrl+PageUp) and Ctrl+F4 also in the list and the output
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!activeRef.current || document.querySelector('[role="dialog"]')) return;
      const ctrl = e.ctrlKey || e.metaKey;
      // Ctrl+F9: a snapshot of the whole C64 that is debugged; Ctrl+Shift+F9: back to the one taken last. In the code
      // and with the C64's screen in focus too (a game played there), where the other keys are the editor's and the C64's
      if (ctrl && !e.altKey && e.key === 'F9' && dbgRef.current) { e.preventDefault(); if (e.shiftKey) keys.current.lastSnap(); else keys.current.snap(); return; }
      if ((e.target as HTMLElement | null)?.closest?.('.monaco-editor, textarea, .c64s-body.keys')) return;
      if (ctrl && !e.altKey && (e.key === 'Tab' || e.key === 'PageDown' || e.key === 'PageUp')) { e.preventDefault(); keys.current.tab(e.key === 'PageUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1); return; }
      if (ctrl && !e.altKey && !e.shiftKey && e.key === 'F4') { e.preventDefault(); keys.current.closeTab(); return; }
      // (Ctrl+\, Ctrl+§ on a Swedish keyboard: the split opened or closed)
      if (isSplitKey(e)) { e.preventDefault(); keys.current.split(); return; }
      // (a switch or a check box is not typed in: F8 steps with Raster view just turned on)
      if ((e.target as HTMLElement | null)?.closest?.('input:not([type=checkbox]):not([type=radio]), select')) return;
      if (e.key === 'F5' && !e.ctrlKey && !e.altKey) { e.preventDefault(); if (e.shiftKey) keys.current.debugger(); else keys.current.run(); }
      // Alt+F5: Run on the C64 Ultimate (13.2i)
      if (e.key === 'F5' && e.altKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); keys.current.ultimate(); }
      else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'b') { e.preventDefault(); keys.current.build(); }
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); void writeAll(); }
      // (Ctrl+Alt+F8: a step of the drive's alone, its code beside the code)
      else if (ctrl && e.altKey && !e.shiftKey && dbgRef.current && e.key === 'F8') { e.preventDefault(); keys.current.driveStep(); }
      // (the steps back: the same keys with Alt, while it debugs)
      else if (e.altKey && !ctrl && dbgRef.current && e.key === 'F8' && !e.shiftKey) { e.preventDefault(); keys.current.back(); }
      else if (e.altKey && !ctrl && dbgRef.current && e.key === 'F6') { e.preventDefault(); if (e.shiftKey) keys.current.backOut(); else keys.current.backOver(); }
      else if (e.ctrlKey || e.altKey || e.metaKey) return;
      else if (e.key === 'F8') { e.preventDefault(); keys.current.step(); }
      else if (e.key === 'F6') { e.preventDefault(); if (e.shiftKey) keys.current.out(); else keys.current.over(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- the window ---- */
  // (a source from outside the folder is a text too: read only)
  const shownText = !!shown && (shown in texts || shownOutside);
  const shownEntry = shown ? entryOf.get(shown) : undefined;
  const errors = check?.problems ?? [];
  const first = errors[0];
  const chip = !check ? (main ? 'Checking…' : 'No source') : check.ok
    ? `Ready · ${plural(check.bytes, 'byte')}${check.entry != null ? `, starts at $${h4(check.entry)}` : ''}`
    : `${errors.length > 1 ? `${plural(errors.length, 'problem')} · ` : ''}${first.file !== shown ? `${first.file} ` : ''}${first.line ? `line ${first.line}: ` : ''}${first.msg}`;
  const names = useMemo(() => {
    const c = dbg ? dbg.c.check : check?.check, own = c?.labels ?? new Map<Addr, string>();
    return dbg?.m instanceof AsmC64 ? new DebugNames(own, a => !!c?.written[a]) : own;
  // (dbg.c: the source in front of several, which changes as the run goes on)
  }, [dbg, dbg?.c, check]); // eslint-disable-line react-hooks/exhaustive-deps
  // the files the split can show: the files of the tabs (and the one it shows), then the folder's other sources
  const sideChoices = useMemo(() => {
    const text = (q: string) => q in texts || typeof outside[q] === 'string';
    const open = tabs.open.filter(text), sources = (textKeys ? textKeys.split('\n') : []).filter(q => ASM_SOURCE.test(q) && !open.includes(q));
    if (split && text(split.path) && !open.includes(split.path) && !sources.includes(split.path)) open.unshift(split.path);
    return { open, sources };
  }, [tabs.open, textKeys, outside, split?.path]); // eslint-disable-line react-hooks/exhaustive-deps
  const sideOutside = !!side && typeof outside[side] === 'string';
  /** the split's edge dragged: its share of the room the two editors have */
  const dragSplit = (d: number) => {
    const sp = splitRef.current, el = panes.current;
    if (!sp || !el) return;
    const room = sp.side === 'right' ? el.offsetWidth : el.offsetHeight;
    if (room > 0) setSplit({ ...sp, size: splitSize(sp.size - d / room) });
  };
  const listW = ui.listW;
  // the macro and code libraries at the list's foot: open, and how much of its height they take (spec 10.8)
  const libOpen = useUi(s => s.codeLibDock), libPart = useUi(s => s.codeLibPart);
  // the script blocks of the sources over them (spec 10.7, Skriptblocken i fillistan): open, and their part; the two
  // open together are made smaller alike when they would leave the files too little (dockParts)
  const sdockOpen = useUi(s => s.scriptsDock), sdockPart = useUi(s => s.scriptsPart);
  const parts = dockParts(sdockOpen ? sdockPart : null, libDock != null && libOpen ? libPart : null);
  const listRef = useRef<HTMLDivElement | null>(null);
  /** an edge at the list's foot dragged (`d`: pixels down since the last move): the part under it grows as the edge
   *  goes up, as far as the other one open leaves the files room; both are kept as they show, so the edge follows the
   *  pointer */
  const dragDock = (d: number, which: 'scripts' | 'lib') => {
    const h = listRef.current?.clientHeight, u = useUi.getState();
    if (!h) return;
    const lib = libDock != null && u.codeLibDock, both = lib && u.scriptsDock, now = dockParts(u.scriptsDock ? u.scriptsPart : null, lib ? u.codeLibPart : null);
    if (which === 'scripts') u.set({ scriptsPart: scriptsPartOf(Math.min(both ? DOCK_ROOM - now.lib : 1, now.scripts - d / h)), ...(both ? { codeLibPart: codeLibPartOf(now.lib) } : {}) });
    else u.set({ codeLibPart: codeLibPartOf(Math.min(both ? DOCK_ROOM - now.scripts : 1, now.lib - d / h)), ...(both ? { scriptsPart: scriptsPartOf(now.scripts) } : {}) });
  };
  return (
    <div className={cx('scripts asm-ws', !active && 'asm-hidden')}>
      {ui.listFolded
        ? <div className="scr-list folded" role="navigation" aria-label="Files, folded in">
          <button className="icon-btn" onClick={() => ui.set({ listFolded: false })} aria-label="Unfold the file list" title="Unfold the list of the folder's files"><Icon name="side-show" size={16} /></button>
          <button className="icon-btn" onClick={() => newIn(shown ? parentOf(shown) : '', 'file')} aria-label="New file" title="New file"><Icon name="plus" size={15} /></button>
        </div>
        : <div ref={listRef} className={cx('scr-list asm-list has-lib', ((libDock != null && libOpen) || sdockOpen) && 'lib-open')} style={{ width: listW, '--dock-part': parts.lib, '--sdock-part': parts.scripts } as CSSProperties}>
          <div className="asm-top">
            <span className="asm-folder" title={dir}><Icon name="folder" size={13} />{folder.name}</span>
            <button className="icon-btn" aria-label="The folder" title="The project's folder: show it in the file manager, read its files again" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); folderMenu(r.left, r.bottom + 2); }}><Icon name="more" size={15} /></button>
            <button className="icon-btn" aria-label="Close the project" title="Close the project: it is saved, and the start screen comes back" onClick={onClose}><Icon name="x" size={14} /></button>
          </div>
          {picked.size > 0
            ? <div className="scr-list-head asm-picked" role="group" aria-label="The files selected"><span role="status">{pickTops(picked).length} selected</span><span className="grow" />
              <button className="icon-btn" onClick={askDeleteFiles} aria-label="Delete the selected files…" title="Delete those selected (Del): they are listed first, and go to the Recycle Bin"><Icon name="trash" size={14} /></button>
              <button className="icon-btn" onClick={() => setPicked(new Set())} aria-label="Select none" title="Select none (Esc)"><Icon name="x" size={14} /></button>
            </div>
            : <div className="scr-list-head"><span>Files</span><span className="grow" />
            <button className="icon-btn" onClick={() => newIn(shown && entryOf.get(shown)?.dir ? shown : shown ? parentOf(shown) : '', 'file')} aria-label="New file" title="New file: a source, a text file, a batch file, a makefile or a shell script (the kinds under the name; a name without an extension is a .asm source)"><Icon name="plus" size={15} /></button>
            <button className="icon-btn" onClick={() => newIn(shown ? parentOf(shown) : '', 'folder')} aria-label="New folder" title="New folder"><Icon name="folder" size={14} /></button>
            <button className="icon-btn" onClick={() => openImport(null)} aria-label="Import…"
              title="Import files: programs (as they are, raw, .byte lines or disassembled), pictures (PNG, Koala …) made bitmaps, sprites or charsets, SIDs, labels as constants, bytes as text; the files on a D64, G64, D81, TAP or T64"><Icon name="import" size={14} /></button>
            <button className="icon-btn" onClick={() => openDisk(null)} aria-label="Export to a disk image…"
              title="Export to a disk image: the program and any of the project's files on a D64 or D81, in the order you choose, each with its name and type (PRG, SEQ, USR)"><Icon name="disk" size={14} /></button>
            <button className="icon-btn" onClick={() => openExport(shown, 'program')} aria-label="Export…"
              title="Export the program, an address range or the chosen file: raw bytes (.bin), a PRG, .byte lines or one source (.asm), VICE labels, symbols, a C array, BASIC DATA lines, a hex dump or a listing"><Icon name="download" size={14} /></button>
            <button className="icon-btn" onClick={() => ui.set({ listFolded: true })} aria-label="Fold the file list" title="Fold the list in to a strip: the editor gets its room"><Icon name="side-hide" size={15} /></button>
          </div>}
          {!loaded ? <p className="muted small asm-tree-empty">Reading the files…</p>
            : <AsmTree entries={folder.entries} expanded={expanded} shown={shown} main={main} dirty={dirty} problems={problemsOf} edit={edit} picked={picked} onPick={setPicked} onDeletePicked={askDeleteFiles}
              onOpen={(p, keep, inSplit) => { if (inSplit && state !== 'fallback' && p in textsRef.current) showSide(p); else openFile(p, { keep }); }} onToggle={p => ui.setExpanded(dir, expanded.has(p) ? [...expanded].filter(x => x !== p) : [...expanded, p])}
              onMenu={rowMenu} onEdit={n => void named(n)} />}
          {folder.more && <p className="muted small asm-tree-empty">The folder has more files than the list holds.</p>}
          {/* the script blocks of the sources, over the libraries: open, their edge dragged as the libraries' is */}
          {sdockOpen && <Splitter dir="h" className="dock-split" label={`The height of ${SCRIPTS_DOCK}`} title={`Drag: how much of the file list ${SCRIPTS_DOCK} takes. A double-click: back to ${Math.round(SCRIPTS_PART * 100)}%`}
            onDrag={d => dragDock(d, 'scripts')} onReset={() => useUi.getState().set({ scriptsPart: SCRIPTS_PART })} />}
          <AsmScriptsDock rows={scriptRows} main={main} running={blockBusy} onGo={goScriptBlock} onRun={runListedBlock} onCopy={askCopyBlock} onDelete={askDeleteBlock} onMenu={scriptRowMenu} onNew={() => askBlock(undefined, undefined, false, true)} />
          {/* the libraries at the foot: open, their edge dragged for more or less of the list's height */}
          {libDock != null && libOpen && <Splitter dir="h" className="dock-split" label="The height of Macros and code" title={`Drag: how much of the file list Macros and code takes. A double-click: back to ${Math.round(CODE_LIB_PART * 100)}%`}
            onDrag={d => dragDock(d, 'lib')} onReset={() => useUi.getState().set({ codeLibPart: CODE_LIB_PART })} />}
          {libDock}
        </div>}
      {!ui.listFolded && <Splitter dir="v" className="asm-list-split" onDrag={d => ui.set({ listW: Math.max(160, Math.min(700, useAssembler.getState().listW + d)) })} />}
      <div className="scr-main">
        <div className="toolbar asm-toolbar">
          {/* (the file's name, a lock and "read only" are the tab's, over the code: spec 10.7, Assemblerns verktygsrad) */}
          {check && <span className={cx('pill scr-check', check.ok ? 'hi' : 'lo')} role="status" onClick={() => { if (first?.file && first.line) openFile(first.file, { line: first.line }); }}
            title={[...errors.map(p => `${p.file}${p.line ? ` line ${p.line}` : ''}: ${p.msg}`), check.ok ? `Mimir's own assembler assembles the program: ${check.ranges.slice(0, 4).map(r => `$${h4(r.start)}-$${h4(r.end - 1)}`).join(', ')}${check.entry != null ? `; a run starts at $${h4(check.entry)}` : ''}.` : 'What Mimir\'s own assembler finds as you type. It knows most of Kick Assembler and 64tass, not all: Run builds with the real one all the same.'].join('\n')}>
            <Icon name={check.ok ? 'check' : 'err'} size={12} />{chip}</span>}
          {/* (the language is in the project's settings and the status bar: spec 10.7, Assemblerns verktygsrad) */}
          {main && shown !== main && <button className="pill asm-main-pill" onClick={() => openFile(main)} title={`The main file, which Run and Build build: ${main}. A click opens it (right-click a source in the list to make it the main file)`}>
            <Icon name="play" size={10} />{baseName(main)}</button>}
          <span className="grow" />
          <button className={cx('btn asm-view asm-split-btn', split && state !== 'fallback' && 'on')} aria-pressed={!!split && state !== 'fallback'} disabled={state === 'fallback'} onClick={toggleSplit}
            title={split ? `Close the split (${splitKeyName})` : `Split the editor (${splitKeyName}): a second editor beside it, on this file or another, to write in two places at once; what is typed in one is in the other at once. A file's or a tab's menu (or Alt+click in the list) opens it in the split`}>
            <Icon name="split" size={14} /><span className="lbl">Split</span></button>
          <button className={cx('btn asm-view asm-cycles-btn', cycOn && 'on')} aria-pressed={cycOn} onClick={toggleCycles}
            title={cycOn ? 'Hide the cycles' : 'Cycles: each instruction\'s 6510 cycles beside its line number (4+ one more across a page, 2/3 a branch not taken / taken); select lines to count them along one path under Cycles, where a box marks a branch taken'}>
            <Icon name="clock" size={14} /><span className="lbl">Cycles</span></button>
          <button className={cx('btn asm-view asm-graphs-btn', graphsOn && 'on')} aria-pressed={graphsOn} onClick={() => useUi.getState().set({ dataGraphs: !graphsOn })}
            title={graphsOn ? 'Hide the graphs of data' : 'Graphs: a curve of the values each run of data lines writes (.byte, .word, .fill …; a block marked data, table or words), in a small box above it, so a sine table or a ramp shows at a glance. A click on it picks a value, a double-click goes to its line. The listing\'s Data graphs is the same switch'}>
            <Icon name="graph" size={14} /><span className="lbl">Graphs</span></button>
          {/* format assist (spec 10.7): on or off, and on its arrow the source laid out now and the rules */}
          <span className="tb-split asm-format-split">
            <button className={cx('btn asm-view asm-format-btn', formatAssist && 'on')} aria-label="Format assist" aria-pressed={formatAssist} onClick={() => useUi.getState().set({ formatAssist: !formatAssist })}
              title={formatAssist ? 'Format assist is on: as you leave a line you typed in (Return, the arrow keys, a click in another line) it is laid out by your rules (labels, code, operands and comments at their columns), and lines you paste in are laid out as they come. A click turns it off; Ctrl+Z takes a layout back'
                : 'Format assist: type the code straight on, and as you press Return the line is laid out by your rules (labels, code, operands and comments at their columns, instructions in lower case). The arrow has the rules, and lays out a whole file now'}>
              <Icon name="format" size={14} /><span className="lbl">Format assist</span></button>
            <button className="btn tb-split-more" aria-label="Format the source" aria-haspopup="menu" aria-expanded={menuOwner === 'asm-format'}
              onMouseDown={e => e.stopPropagation()} onClick={formatMenu} title="Format assist, its scope trace (lines from each branch and JMP to its label) and its loops a step in, each on or off; the lines selected or the whole file laid out now (Shift+Alt+F), and the rules (Settings → Format assist)">
              <Icon name="down" size={12} /></button>
          </span>
          <button className="btn asm-view asm-block-btn" aria-label="Insert block" disabled={!!dbg || !shown || !shownText || !ASM_SOURCE.test(shown) || shownOutside} onClick={() => askBlock()}
            title="Insert a block where the caret is: sprites, a charset, a bitmap, a screen, music or data, from the library, a file, or empty .byte lines to fill in. Graphics and Memory show its bytes as what they are; the rest of the program is code (also in the editor's right-click menu)">
            <Icon name="blocks" size={14} /><span className="lbl">Block…</span></button>
          <button className="btn asm-view asm-screened-btn" aria-label="Screen editor" onClick={() => openScreenEd(false)}
            title={dbg ? 'Screen editor: the debugged machine\'s screen as it stands, the 40 × 25 characters and their colours; what is drawn is written into its memory as it is drawn' : 'Screen editor: draw a screen of 40 × 25 characters and its colours with the C64\'s character set. With the caret in a block marked @block screen it edits that screen (and the block of its colours, named after it with _colors), and Apply writes what changed into its .byte lines; elsewhere it starts a new screen, which Insert puts in the source where the caret is'}>
            <Icon name="pencil" size={14} /><span className="lbl">Screen editor</span></button>
          <button className="btn asm-view scr-screen-btn" aria-pressed={c64.open} onClick={() => setC64({ open: !c64.open })}
            title={c64.open ? 'Close the C64 screen beside the code' : 'Open a C64 screen beside the code: what the program prints and writes to the screen while it is debugged in Mimir'}>
            <Icon name="screen" size={14} /><span className="lbl">C64 screen</span></button>
          <span className="tb-sep" />
          {dbg ? <div className="scr-dbg-tools" role="group" aria-label="Debugging">
            <span className={cx('dbg-steps', asmBack && 'back')}>
              {asmWhole && <DirSwitch back={asmBack} picked={dirPicked} onPick={setDirPicked} onGo={b => (b ? runBackDbg() : contDbg())} note={asmNeeds || undefined} />}
              <span className="dbg-pair">
                <button className="btn primary" {...unseen(dbgBusy || asmBack)} onClick={contDbg} title={asmWhole ? 'Go on in the C64\'s time at the CPU speed picked in its screen\'s head (Speed: slower than a C64, a C64\'s own, or Turbo), the screen beside the code live, to the next breakpoint or until Pause (Ctrl+Enter)' : 'Go on to the end of the run, or to the next breakpoint (Ctrl+Enter)'}><Icon name="play" />Continue<kbd>Ctrl+Enter</kbd></button>
                {asmWhole && <button className="btn primary" {...unseen(dbgBusy || !asmBack)} disabled={dbgBusy || !(dbg.m as AsmC64).canStepBack} onClick={runBackDbg} title={`Run back: Continue with the time going the other way. The whole C64 goes back to the last moment before this one at which the run would have stopped at a breakpoint, and with none on the way to the earliest time the run's past is kept from; the screen shows the run's pictures the last first, at the CPU speed picked. Pause stops it where the picture stands. Continue plays the same run again from there${asmNeeds ? `. ${asmNeeds}` : ''} (${backKey('Ctrl+Enter')})`}><Icon name="playback" />Run back<kbd>Ctrl+Enter</kbd></button>}
                <button className="btn" {...unseen(!dbgBusy)} onClick={pauseDbg} title="Stop where it is now, and go on debugging from there"><Icon name="pause" />Pause</button>
              </span>
              <span className="dbg-pair">
                <button className="btn" {...unseen(asmBack)} disabled={dbgBusy} onClick={stepDbg} title="Run the next instruction; into a JSR, and into a macro: its own code is shown, the line that calls it marked (F8)">Step<kbd>F8</kbd></button>
                {asmWhole && <button className="btn" {...unseen(!asmBack)} disabled={dbgBusy || !(dbg.m as AsmC64).canStepBack} onClick={backDbg} title={`Step back: the whole C64 as it was before the instruction it ran last, and the interrupt taken after it (its CPU, memory, screen); Step runs the same instruction again${asmNeeds ? `. ${asmNeeds}` : ''} (${backKey('F8')})`}><Icon name="stepback" />Back<kbd>F8</kbd></button>}
              </span>
              <span className="dbg-pair">
                <button className="btn" {...unseen(asmBack)} disabled={dbgBusy} onClick={overDbg} title="Run the next instruction; a JSR runs until it returns, a macro (in its code) to its end: back after the line that calls it; at the branch or JMP that closes a loop (back to it or before it), the loop to its end: on until it leaves the loop, the routines it calls and interrupts run as they are, a breakpoint or Pause stops it (F6)">Over<kbd>F6</kbd></button>
                {asmWhole && <button className="btn" {...unseen(!asmBack)} disabled={dbgBusy || !(dbg.m as AsmC64).canStepBack} onClick={backOverDbg} title={`Over, backwards: a step back, and when the instruction gone back over is the RTS of a routine or the RTI of an interrupt, back over all of it, to its JSR or to the instruction the interrupt was taken after${asmNeeds ? `. ${asmNeeds}` : ''} (${backKey('F6')})`}><Icon name="stepoverback" />Back over<kbd>F6</kbd></button>}
              </span>
              <span className="dbg-pair">
                <button className="btn" {...unseen(asmBack)} disabled={dbgBusy} onClick={outDbg} title="Run until the routine it is in returns (Shift+F6)">Out<kbd>Shift+F6</kbd></button>
                {asmWhole && <button className="btn" {...unseen(!asmBack)} disabled={dbgBusy || !(dbg.m as AsmC64).canOutBack} onClick={backOutDbg} title={`Out, backwards: back to before the routine the PC is in was entered, at the JSR that called it or at the instruction its interrupt was taken after${asmNeeds ? `. ${asmNeeds}` : ''} (${backKey('Shift+F6')})`}><Icon name="stepoutback" />Back out<kbd>Shift+F6</kbd></button>}
              </span>
            </span>
            {asmWhole && <SnapshotsButton by="asm" run={dbg} cannot={snapWhy} takeKey="Ctrl+F9" onTake={takeSnapDbg} onGo={goSnapDbg}
              foot="Kept while this Debug goes on: they go when it is stopped, as the code can be changed then." />}
            {asmWhole && <button className={cx('btn asm-follow-btn', follow && 'on')} aria-pressed={follow} onClick={() => setFollow(!follow)}
              title={follow ? 'Close the drive\'s code beside the code' : 'Follow the C64\'s and the drive\'s code side by side: the 1541\'s code in a column beside the code, where its CPU is at the C64\'s cycle (its registers, the head, the serial bus), each step; while the program runs (Continue) it is live. A line of the program\'s own drive code (a .pseudopc block sent to the drive) shows its line of the sources; Step there steps the drive alone (Ctrl+Alt+F8)'}><Icon name="split" size={14} /><span className="lbl">C64 + drive</span></button>}
            <button className="btn" onClick={() => stopDbg()} title="Stop debugging where it is"><Icon name="x" />Stop</button>
          </div> : <>
            {/* Run with Build, Release… and the external debugger in a menu on its arrow, Debug with what it runs in on
                its arrow (spec 10.7, Assemblerns verktygsrad) */}
            <span className="tb-split asm-run-split">
              <button className="btn primary scr-run asm-run" disabled={!main || !!build?.running} onClick={() => void run()}
                title={main ? `Build ${main} with ${tool} and ${runWhere === 'vice' ? 'start it in VICE' : 'run it in Mimir\'s C64: Debug in the whole C64 going on in the C64\'s time, the screen beside the code'} (Ctrl+Enter or F5); what is not written yet is written first. The arrow's menu starts it in ${runWhere === 'vice' ? 'Mimir\'s C64' : 'VICE'} instead; Shift+F5 starts it in Retro Debugger or C64 Debugger (Settings → Toolchain) with the sources and the breakpoints` : 'There is no source to run'}>
                <Icon name="play" />{build?.running ? 'Building…' : 'Run'}<kbd>Ctrl+Enter</kbd></button>
              <button className="btn primary tb-split-more" aria-label="Build and release" aria-haspopup="menu" aria-expanded={menuOwner === 'asm-run'} disabled={!main || !!build?.running}
                onMouseDown={e => e.stopPropagation()} onClick={runMenu} title={`Where Run starts the program (now ${runWhere === 'vice' ? 'VICE' : 'Mimir\'s C64'}; the other is a click away), build ${main ?? 'the main file'} without starting it, Release… (a disk, tape or cartridge image of it), or start it in Retro Debugger or C64 Debugger`}>
                <Icon name="down" size={12} /></button>
            </span>
            <span className="tb-split asm-debug-split">
              <button className="btn scr-debug-btn" disabled={!check?.ok || !!check.cpus.length} onClick={() => void startDebug()}
                title={!check?.ok ? 'The program must assemble in Mimir before it can be debugged: see the problems'
                  : check.cpus.length ? `The program is written for the ${check.cpus.join(' and ')} (.cpu): Mimir's debugger runs a 6510, as the C64 has. Run builds it with 64tass`
                  : machineKind === 'c64' ? 'Debug in the whole C64: Sindri\'s C64 with VICE\'s ROMs, the VIC, the CIAs and their interrupts. The program is loaded as LOAD does, started with RUN (or SYS) typed at READY and stopped before its first instruction; then an instruction at a time (F8), over a JSR or a loop (F6), or on in the C64\'s own time with the screen live (Ctrl+Enter) to a breakpoint (click left of a line number).'
                  : 'Debug: start the program in Mimir\'s 6510 and stop before its first instruction, then go an instruction at a time (F8), over a JSR or a loop (F6) or on to a breakpoint (click left of a line number). Memory only: no ROMs or I/O, the KERNAL\'s printing routines are done on the C64 screen (Runs in: Whole C64 has the rest)'}>Debug<kbd>F8</kbd></button>
              <button className="btn tb-split-more" aria-label="What Debug runs in" aria-haspopup="menu" aria-expanded={menuOwner === 'asm-debug'}
                onMouseDown={e => e.stopPropagation()} onClick={debugMenu} title={`What Debug runs the program in: now ${machineKind === 'c64' ? 'the whole C64' : 'Mimir\'s 6510, memory only'}`}>
                <Icon name="down" size={12} /></button>
            </span>
            {/* the program's own drive code beside the code as it is built (spec 10.7, Stationens kod utan körning): by
                Debug, where the debugger's C64 + drive (the same switch) is while it is debugged, its name in it where
                the row has room; there with no drive code too, a click then saying how a program gets some */}
            <button className={cx('btn asm-drive-btn', builtShown && 'on', !driveBuilt.length && 'none')} aria-pressed={builtShown} onClick={driveCodeBtn}
              title={builtShown ? 'Close the drive\'s code beside the code'
                : driveBuilt.length ? `Drive code: the program's own drive code beside the code as it is built (${driveBuilt.map(b => `$${h4(b.run)}-$${h4((b.run + b.len - 1) & 0xffff)}`).join(', ')}), the .pseudopc blocks that run in the 1541's RAM, a line for each statement at the address it runs at. A line is written over in its source with the pencil at its end; a dot sets its breakpoint. While the program is debugged in the whole C64 the column shows the drive live (C64 + drive)`
                : `Drive code: the program's own drive code beside the code, once it has some: a .pseudopc block (64tass: .logical) that runs in the 1541's RAM ($0000-$07ff), as a fast loader sends to the drive with M-W. ${builtC ? 'This program has none yet' : 'The program does not assemble yet'}`}>
              <Icon name="drive" size={14} /><span className="drv-lbl">Drive code</span></button>
          </>}
          <button className="icon-btn asm-settings" aria-label="Assembler project settings" onClick={onSettings}
            title={`The project's settings: its language, main file, more ${tool} arguments${own.trim() ? ` (now ${own.trim()})` : ''} and where Debug runs (Settings → Assembler project)`}>
            <Icon name="sliders" size={14} /></button>
        </div>
        {dbg && (dbg.m instanceof AsmC64
          // (a line, the rest behind its ?: spec 10.7, Debuggerns anteckningar)
          ? <p className="scr-howto scr-dbg-note" role="note"><Icon name="info" size={13} /><span className="scr-dbg-line">{dbg.snap ? `Debugging in the whole C64, gone on with from the snapshot ${dbg.snap}: its memory, CPU, VIC, SID and CIAs as it has them, nothing typed.` : dbg.m.cartStart && dbg.m.cartStart !== 'ready' ? `Debugging in the whole C64, ${dbg.m.cartHow()}.` : cart && dbg.spin ? `Debugging in the whole C64, turned on with ${cart.output} in its expansion port: nothing is typed, the program starts from the cartridge.` : `Debugging in the whole C64${dbg.m.cartStart ? ` (${dbg.m.cartHow()})` : ''}: ${dbg.m.typed} was typed at READY and the program stopped at its first instruction.`}</span>
            <HelpTip label="How debugging works here" align="right" onClose={() => ed.current?.focus()}>It runs in Sindri, with VICE's ROMs. <b>Continue</b> runs it in the C64's time (at the CPU speed picked in the screen's head) with the screen live; click the screen and type to use the C64's keyboard. The code cannot be changed until you stop; a click left of a line number sets a breakpoint.</HelpTip></p>
          : <p className="scr-howto scr-dbg-note" role="note"><Icon name="info" size={13} /><span className="scr-dbg-line">Debugging in Mimir's 6510{machineKind === 'c64' ? ', memory only, as VICE\'s ROMs were not found' : ''}: the code cannot be changed until you stop.</span>
            <HelpTip label="How debugging works here" align="right" onClose={() => ed.current?.focus()}>{machineKind === 'c64' ? 'Set VICE in Settings → Toolchain for the whole C64. ' : ''}A click left of a line number sets a breakpoint. It has no ROMs or I/O: the KERNAL's printing routines are done on the C64 screen.</HelpTip></p>)}
        <div className="scr-body">
          <div className={cx('scr-edit-row', ((dbg?.m instanceof AsmC64 && follow) || builtShown) && 'following')} ref={editRow}>
            {/* the first editor with its tabs, and the split beside it or under it (each with what it shows at its top) */}
            <div ref={panes} className={cx('asm-panes', split && state !== 'fallback' && `split ${split.side}`)}>
              <div className={cx('asm-pane main', paneOn === 'main' && 'on')}>
                <TabRow open={tabs.open} preview={tabs.preview} shown={shown} main={main} dirty={dirty} problems={problemsOf} outside={outsideTabs}
                  onShow={p => { setShown(p); toPane('main'); }} onKeep={p => placeTab(p, true)} onClose={closeTabs} onMove={moveTab} onMenu={tabMenu} />
                {shownMacros && <div className="am-bar small" role="note">
                  <Icon name="codelib" size={12} /><span>{macroList ? 'The macros Mimir puts in this file' : 'The code Mimir writes in this file, as the assembler reads it (read only)'}</span>
                  <span className="grow" />
                  <button type="button" className="btn small" onClick={() => setMacroCode(!macroList ? false : true)}>{macroList ? 'Show the code' : 'Show the list'}</button>
                </div>}
                <div className="asm-pane-body">
                  <div className="mon-host scr-editor" ref={host} aria-label="Code" style={{ display: state === 'ready' && shownText && !macroList ? 'block' : 'none' }} />
                  {macroList && macroBuilt && <AsmMacroPanel built={macroBuilt} file={mf!.file} onGo={line => { if (!libLines.current.to(mf!.file, line)) setMacroCode(true); openFile(mf!.file, { line }); }} />}
                  {state === 'fallback' && shownText && <textarea className="fallback-code scr-fallback" aria-label="Code" value={shownOutside ? String(outside[shown!]) : texts[shown!]} readOnly={!!dbg || shownOutside} onChange={e => { const p = shown!; if (shownOutside) return; setTexts(t => ({ ...t, [p]: e.target.value })); schedule(p); }} />}
                  {shown && !shownText && <div className="asm-binary" role="note">
                    <Icon name={shownEntry?.dir ? 'folder' : fileIcon(shown)} size={28} />
                    <h3>{baseName(shown)}</h3>
                    <p className="muted">{shownEntry ? `${fmtBytes(shownEntry.size)}: not a text file the editor opens.` : 'The file is not there any more.'} A source loads it with <span className="mono">{lang === '64tass' ? '.binary' : '.import binary'}</span>{lang === '64tass' ? '' : ' or LoadSid'}.</p>
                    <div className="asm-binary-do">
                      {onPaint && shownEntry && !shownEntry.dir && paintTakes(shown) && <button className="btn small primary" onClick={() => void paintFile(shown)} title={paintTakes(shown) === 'convert' ? 'A picture of this computer: Convert makes it a C64\'s, in Paint' : 'Draw in it: Save (Ctrl+S) in Paint writes it here again'}><Icon name="brush" size={13} />{paintTakes(shown) === 'convert' ? 'Convert in Paint…' : 'Open in Paint'}</button>}
                      <button className="btn small" onClick={() => void kr?.assemblerReveal({ dir, path: shown })}><Icon name="folder" size={13} />Show in folder</button>
                    </div>
                  </div>}
                  {!shown && loaded && <div className="asm-binary" role="note"><Icon name="code" size={28} /><h3>No file open</h3><p className="muted">Click a file in the list to open it (a double-click keeps its tab open), or + to make a source.</p></div>}
                </div>
              </div>
              {split && state !== 'fallback' && <>
                <Splitter dir={split.side === 'right' ? 'v' : 'h'} className="asm-pane-split" onDrag={dragSplit} onReset={() => setSplit({ ...split, size: 0.5 })}
                  label="The split's edge" title="Drag to share the room between the two editors (a double-click: half each)" />
                <div className={cx('asm-pane side', paneOn === 'side' && 'on')} role="group" aria-label="The split" style={{ flexBasis: `${split.size * 100}%` }}>
                  <div className="tabs small asm-tabs asm-side-head">
                    <div className="tab asm-tab on asm-side-tab" title={`${sideOutside ? `${foundOut.current[split.path] ?? split.path} · outside the project's folder: read only` : split.path}${split.path === main ? ' · the main file' : ''}${dirty.has(split.path) ? ' · changes not written yet' : ''}`}>
                      <Icon name={sideOutside ? 'lock' : fileIcon(split.path)} size={12} className={cx('asm-ico', split.path === main && 'main')} />
                      <select className="asm-side-file" aria-label="The split's file" value={split.path} onChange={e => showSide(e.target.value)}>
                        {sideChoices.open.length > 0 && <optgroup label="Open in tabs">{sideChoices.open.map(q => <option key={q} value={q}>{typeof outside[q] === 'string' ? `${baseName(q)} (outside the folder)` : q}</option>)}</optgroup>}
                        {sideChoices.sources.length > 0 && <optgroup label="The folder's sources">{sideChoices.sources.map(q => <option key={q} value={q}>{q}</option>)}</optgroup>}
                      </select>
                      {dirty.has(split.path) && <span className="asm-dirty" aria-label="not written yet" />}
                      {sideOutside && <span className="muted small">read only</span>}
                    </div>
                    <span className="grow" />
                    <button className="icon-btn" aria-label={split.side === 'right' ? 'Put the split under the editor' : 'Put the split beside the editor'} onClick={() => setSplit({ ...split, side: split.side === 'right' ? 'down' : 'right' })}
                      title={split.side === 'right' ? 'Put the split under the editor: the two one above the other' : 'Put the split beside the editor: the two side by side'}><Icon name={split.side === 'right' ? 'split-down' : 'split'} size={14} /></button>
                    <button className="icon-btn" aria-label="Close the split" title={`Close the split (${splitKeyName}; Ctrl+F4 in it)`} onClick={closeSplit}><Icon name="x" size={14} /></button>
                  </div>
                  <div className="asm-pane-body">
                    <div className="mon-host asm-side-editor" ref={host2} aria-label="Code in the split" style={{ display: side && state === 'ready' ? 'block' : 'none' }} />
                    {!side && <div className="asm-binary" role="note"><Icon name="code" size={28} /><h3>{baseName(split.path)}</h3><p className="muted">Reading the file…</p></div>}
                  </div>
                </div>
              </>}
            </div>
            {dbg?.m instanceof AsmC64 && follow && <LiveDriveCode c64={dbg.m} busy={dbgBusy} breaks={driveShown} live={driveOn} onBreak={driveBreak} breakSaid={driveBreakSaid}
              onStep={driveStepDbg} onRunTo={driveRunTo} onClose={() => setFollow(false)} reopen="C64 + drive in the toolbar" toast={toast} rowWidth={() => editRow.current?.offsetWidth ?? 1200} widthKey="kr.asmDriveW"
              none="No 1541 is on the C64's serial bus in this run: VICE's ROMs were found without the 1541's DOS ROM (Settings → Toolchain), so drive 8 is not there."
              sourceOf={driveSource} onSource={(f, l) => openFile(f, { line: l, col: 1 })} onWrite={driveWrite} />}
            {builtShown && <DriveBuiltCode blocks={driveBuilt} textOf={lineNow} breaks={driveShown} live={driveOn} onBreak={driveBreak} breakSaid={driveBreakSaid} rowBreak={builtBreak} onRowBreak={builtRowBreak}
              stale={check && !check.ok ? `The program does not assemble now${first ? ` (${first.file}${first.line ? ` line ${first.line}` : ''}: ${first.msg})` : ''}: its drive code as it was built last. Its lines are written over again once it assembles` : null}
              onSource={(f, l) => openFile(f, { line: l, col: 1 })} statementOf={builtStatement} onEdit={driveEditLine}
              onClose={() => setFollow(false)} reopen="Drive code in the toolbar" toast={toast} rowWidth={() => editRow.current?.offsetWidth ?? 1200} widthKey="kr.asmDriveW" />}
            {dbg && <LiveDebugPanel m={dbg.m} prev={dbg.prev} names={names} busy={dbgBusy} running={backward ? 'Running back…' : undefined} atBp={atBp} note={dbgNote} lineOf={a => keptText(runOf(dbg), a)} via={via}
              more={dbg.m instanceof AsmC64 ? <LoadStopList stops={loadStops} onSwitch={switchLoadStop} onClear={clearLoadStops} /> : null} />}
            {c64.open && <>
              <Splitter dir="v" onDrag={d => {
                const rowW = editRow.current?.offsetWidth ?? 1200, other = (dbg ? 300 : 0) + 200;
                setC64({ width: Math.max(240, Math.min(rowW - other, useScripts.getState().c64.width - d)) });
              }} />
              <div className="scr-screen-col" style={{ width: c64.width }}>
                <AsmScreenPanel of={dbg ? (dbg.m instanceof AsmC64 ? dbg.m : null) : kept ?? null} cart={(dbg ? dbg.m instanceof AsmC64 : machineKind === 'c64') ? screenCart(cartState, { toast, canFreeze: dbg?.m instanceof AsmC64 && dbg.m.canFreeze, onFreeze: freezeDbg, canReset: dbg?.m instanceof AsmC64, onReset: resetDbg }) : null}
                  screen={dbg ? (dbg.m instanceof AsmC64 ? null : dbg.m.screen.state()) : kept?.run.screen ?? null} live={!!dbg} extended={c64.extended} zoom={c64.zoom} mag={c64.mag} size={c64.size}
                  writesOn={c64.writes} onWritesOn={v => setC64({ writes: v })} writeWhere={writeWhere} onWrite={writeGo}
                  spritesOn={c64.sprites} onSpritesOn={v => setC64({ sprites: v })}
                  cyclesOn={c64.cycles} onCyclesOn={v => setC64({ cycles: v })} onCycleCode={a => writeGo(a)}
                  raster={c64.raster} onRaster={v => setC64({ raster: v })} onRasterLine={dbg?.m instanceof AsmC64 && !dbgBusy ? runToLine : null}
                  squares={dbg?.m instanceof AsmC64 ? screenList.map(s => ({ x: s.x, y: s.y, on: s.on, off: s.off, hit: !dbgBusy && dbg.screenHit?.key === screenKey(s), name: s.name })) : null} onSquare={dbg?.m instanceof AsmC64 ? markSquare : null} regsAt={regsM ? (l, c) => regsM.vicRegsAt(l, c, true) : null}
                  speed={c64.speed} onSpeed={(dbg ? dbg.m instanceof AsmC64 : machineKind === 'c64') ? v => setC64({ speed: v }) : undefined}
                  sound={(dbg ? dbg.m instanceof AsmC64 : machineKind === 'c64') ? c64 : null} onSound={p => setC64(p)} sids={dbg ? (dbg.m instanceof AsmC64 ? { now: dbg.m.sids, music: dbg.m.musicSids } : null) : { now: null, music: musicSids }}
                  loadsOn={c64.loads} onLoadsOn={v => setC64({ loads: v })} lanes={c64.lanes} onLanes={l => setC64({ lanes: l })} onLoadMenu={loadMenu} onLoadAddr={dbg?.m instanceof AsmC64 ? loadAddr : null}
                  bar={dbg?.m instanceof AsmC64 && media && media.disks.length > 1 ? <MediaSwitch kind="disk" names={media.disks} at={media.diskAt} onPut={media.onDisk} onNext={media.onNextDisk} /> : null}
                  backOn={c64.back} onBackOn={v => setC64({ back: v })} onLoadGo={dbg?.m instanceof AsmC64 && dbg.m.past ? goToTime : null}
                  keys={dbg?.m instanceof AsmC64 ? { onKey: c64Keys, onBlur: c64Release, ...(backward ? { hint: 'Running back: the screen shows the run\'s pictures, the last first.', more: 'The keys typed are not given to the C64 until it stops (Pause).' }
                    : dbgBusy ? { hint: 'Click the screen and type: the keys go to the C64\'s keyboard.', more: 'Esc is RUN/STOP, Alt is C=, Tab is CTRL.' }
                    : { hint: `Stopped on raster line ${dbg.m.m.vic.line}, cycle ${dbg.m.m.vic.lineCycle}.`, more: 'The picture down to that line is this frame\'s, below it the VIC\'s registers as they are now. Continue (Ctrl+Enter) runs the C64; click the screen and type for its keyboard.' }) } : null}
                  onExtended={v => setC64({ extended: v })} onZoom={z => setC64({ zoom: z })} onMag={m => setC64({ mag: m })} onSize={sz => setC64({ size: sz })}
                  edit={{ run: () => openScreenEd(true), why: dbg && dbgBusy ? 'Edit the screen: pause the run first (the screen editor writes into the machine while it stands still)' : null,
                    title: dbg ? 'Edit the screen: the screen editor on the debugged machine\'s screen as it stands, the 40 × 25 characters and their colours. What is drawn there is written into its memory as it is drawn, and Continue runs on with it'
                      : 'Edit the screen: the screen editor on a new screen that starts as this one shows the last run\'s (a cleared one before a run), to draw a screen for the program; Insert puts it in the source where the caret is. The toolbar\'s Screen editor edits the screen block the caret is in' }}
                  onCopy={t => void navigator.clipboard.writeText(t).then(() => toast('Copied the screen\'s text', 'ok'))} onClose={() => setC64({ open: false })} resetIdle toast={toast} />
              </div>
            </>}
          </div>
          {!ui.outFolded && <Splitter dir="h" onDrag={d => {
            const h = useAssembler.getState().outH, now = Math.min(h, document.getElementById('asm-out')?.offsetHeight ?? h);
            const room = Math.max(0, (editRow.current?.offsetHeight ?? 140) - 140);
            ui.set({ outH: Math.max(110, Math.min(window.innerHeight - 200, now + room, now - d)) });
          }} />}
          <AsmOutput check={check} build={buildNow} kept={kept} tab={ui.outTab} folded={ui.outFolded} height={ui.outH} lang={lang} onInsertCall={(r, o) => void insertCall(r, o)}
            onTab={t => ui.set({ outTab: t })} onFold={v => { if (v !== useAssembler.getState().outFolded) ui.set({ outFolded: v, outOpen: !v }); }} onGo={(f, l) => { if (paths.has(f) || f === '<command line>' || f in outside || isOutsidePath(f)) openFile(f, { line: l || 1 }); }} onScreen={() => setC64({ open: true })} cycles={cycles} notes={notes} raster={rasterView()}
            profile={profileView()} heat={ui.heat} onHeat={v => { ui.set({ heat: v }); if (v) setHeatHidden(false); }} tests={tests} onAddTest={addTest} zp={zpMap} lint={lint} makes={makeLines}
            messages={messages} onClearMessages={onClearMessages} breaks={{ count: breakList.rows.length, on: breaksOn, node: breaksPanel }} mcp={mcp} />
        </div>
      </div>
      {screenEd && (() => {
        const close = () => { setScreenEd(null); requestAnimationFrame(() => (pane.current === 'side' ? ed2 : ed).current?.focus()); };
        const takes = kept?.run.screen ? [{ id: 'run', label: 'Take the C64 screen as the last run left it', title: 'The characters, the colours, the border and the background the C64 screen beside the code shows of the last run, in this screen\'s place (one step)', get: () => (kept?.run.screen ? screenDocOf(kept.run.screen) : null) }] : [];
        if (screenEd.kind === 'live') {
          const s = screenEd.s, whole = dbg?.m instanceof AsmC64;
          return <ScreenEditWindow what={whole ? 'the C64\'s screen, as the debugger stands' : 'the run\'s screen, as the debugger stands'} doc={s.doc} codesAt={s.codesAt} colorsAt={s.colorsAt} lang={lang} toast={toast} onClose={close}
            note={s.bitmap ? 'The VIC shows a bitmap now ($D011 bit 5): the screen\'s bytes are the bitmap\'s colours, drawn here as characters.' : s.doc.font ? 'The characters are the program\'s own, from where $D018 has the character set.' : null}
            lineOf={a => { const dd = dbgRef.current; return dd ? lineText(dd.c, a) : null; }} live={w => writeScreenDbg(w)} />;
        }
        if (screenEd.kind === 'block') {
          const at = screenEd.at, n = at.codes.label ?? `the screen on line ${at.codes.line}`;
          return <ScreenEditWindow what={`${n} in ${screenEd.file}`} doc={at.doc} codesAt={at.codes.addr} colorsAt={at.colors?.addr ?? null} lang={lang} toast={toast} onClose={close} takes={takes}
            note={[at.doc.cells < 1000 ? `The block has ${at.doc.cells} bytes: ${Math.ceil(at.doc.cells / 40)} row${at.doc.cells > 40 ? 's' : ''} of the screen.` : '',
              at.colors ? '' : at.codes.label ? `It has no colours: a block marked @block screen at the label ${at.codes.label}_colors would be them.` : 'It has no colours: its block has no label, which the block of its colours is named after (name_colors).',
              at.colors && !(at.border && at.background) && at.codes.label ? `Its border and background are kept where the source gives ${at.codes.label}_border and ${at.codes.label}_background a number.` : ''].filter(Boolean).join(' ') || null}
            apply={(was, now) => applyScreen(screenEd, was, now)} />;
        }
        const into = screenEd.into;
        return <ScreenEditWindow what={into ? `a new screen for ${into.path}` : 'a new screen'} doc={screenEd.doc} lang={lang} toast={toast} onClose={close} takes={takes}
          note={into ? null : 'No source is open to put it in: save it as a file, or copy it as source (File).'}
          insert={into ? { name: freeScreenName(), names: new Set(check?.names.keys() ?? []), where: `${into.path}, where the caret is`,
            run: async (doc, name) => { const s = screenDocSource(doc, name, lang); const ok = await insertBlock({ text: s.text, labelLine: s.labelLine, file: null, what: `screen ${name}` }, into); if (ok) setScreenEd(null); return ok; } } : null} />;
      })()}
      {condRow && (() => {
        const s = rowSrc(condRow), line = s?.t === 'line' ? s : null;
        return <BreakCondModal addr={Math.max(0, condRow.addr)} cond={condRow.cond} names={asmDebugNames(listC)} onSave={saveCond} onClose={() => setCondAsk(null)}
          name={line ? `${line.file} line ${line.line}${condRow.addr >= 0 ? ` ($${h4(condRow.addr)})` : ''}` : asmWatchSpan(watchRows, condRow.key) ?? ''}
          {...(line ? { place: asmBreakPlace(line) } : { watch: condRow.on ?? 'write' })} />;
      })()}
      {exporting && main && <AsmExportModal check={check} main={main} lang={lang} file={exporting.file} fileBytes={exporting.bytes} vfs={exportVfs} args={args} start={exporting.start}
        onSave={(n, b) => void saveExport(n, b)} onClose={() => setExporting(null)} />}
      {diskAsk && main && <AsmDiskExport main={main} check={check} entries={folder.entries} read={diskRead} start={diskAsk.start} busy={diskBusy} viceArgs={tools.viceArgs}
        onMake={c => void makeDisk(c)} onClose={() => setDiskAsk(null)} />}
      {importAsk && <AsmImport lang={lang} hw={hw} dir={dir} paths={new Set(folder.entries.map(e => e.path))} folders={folder.entries.filter(e => e.dir).map(e => e.path)} main={main} names={new Set(check?.names.keys() ?? [])}
        folder={importAsk.folder} onImport={r => void importFiles(r)} onClose={() => setImportAsk(null)} />}
      {delFiles && <AsmDeleteFiles items={delFiles} entries={folder.entries} main={main} onDelete={() => void removeFiles(delFiles)} onClose={() => setDelFiles(null)} />}
      {copyAsk && <AsmCopyBlock title={`Copy the script block ${blockName(copyAsk.block)}`} name={copyAsk.name}
        about={`The copy has the same ${copyAsk.block.then.length ? 'scripts' : 'script'} and inputs, and goes right after this block in ${copyAsk.block.file}. ${copyAsk.block.then.length ? 'The scripts are' : 'The script is'} run to write its lines${copyAsk.edited ? ': what was changed by hand in this block\'s lines is not in them' : ''}.`}
        check={name => { const c = scriptBlockCopy(copyAsk.job, name); return { labels: copyAsk.block.outs.map(o => ({ from: o.label, to: c.job.outs[o.name] })), problem: c.problem }; }} onCopy={copyBlock} onClose={() => setCopyAsk(null)} />}
      {delInfo && <AsmDeleteBlock title={`Delete the script block ${[delInfo.b.script, ...delInfo.b.then.map(x => x.script)].map(x => x || '(no script)').join(' → ')}?`} file={delInfo.b.file} removal={delInfo.r}
        what={<>the block's head (<span className="mono">@script</span>, its inputs and outputs){delInfo.b.made ? ' and the lines its script wrote' : ''}</>} nameless="The block defines no names yet: it has not been run." onClose={() => setDelAsk(null)} onDelete={deleteBlock} onGo={(f, l) => { setDelAsk(null); openFile(f, { line: l }); }} />}
      {markAsk?.op === 'copy' && markInfo && <AsmCopyBlock title={`Copy the ${markInfo.what}`} name={markInfo.name}
        about={`The copy has the same lines and goes right after this block in ${markAsk.b.mark.file}.${markInfo.org ? ` The block's line ${markInfo.org} is not copied, as two blocks cannot be at one address${markAsk.b.mark.kind === 'music' ? ': a tune plays only at the address it was made for' : ''}.` : ''}`}
        check={name => { const c = asmBlockCopy(markAsk.world, markAsk.b, name); return { labels: c.names, problem: c.problem }; }} onCopy={n => Promise.resolve(copyMark(n))} onClose={() => setMarkAsk(null)} />}
      {markAsk?.op === 'delete' && markInfo && <AsmDeleteBlock title={`Delete the ${markInfo.what}?`} file={markAsk.b.mark.file} removal={markInfo.removal} what="the block and its marks" nameless="The block defines no names."
        notes={[...markInfo.removal.readers.map(s => `The script block ${s.script} (${s.file} line ${s.line}) takes its values from this block: it cannot run again without it.`),
          ...(markInfo.removal.org != null ? [`Line ${markInfo.removal.org} (its address) stays: it says where what comes after the block goes.`] : [])]}
        onClose={() => setMarkAsk(null)} onDelete={deleteMark} onGo={(f, l) => { setMarkAsk(null); openFile(f, { line: l }); }} />}
      {moveAsk && main && <AsmMoveMusic name={moveAsk.name} file={moveAsk.b.mark.file} parts={moveAsk.parts} source={songs => asmMusicSource(moveAsk.vfs, moveAsk.check, moveAsk.b, lang, songs)}
        plan={p => asmMusicMove({ vfs: moveAsk.vfs, main, lang, args, check: moveAsk.check, b: moveAsk.b, ...p })}
        onMove={(r, to) => void moveBlock(r, to)} onGo={(f, l) => { setMoveAsk(null); openFile(f, { line: l }); }} onClose={() => { setMoveAsk(null); requestAnimationFrame(() => act().e?.focus()); }} />}
      {gfxMoveAsk && main && <AsmMoveGfx name={gfxMoveAsk.name} file={gfxMoveAsk.g.mark.file} kind={gfxMoveAsk.g.kind} mc={gfxMoveAsk.g.mark.props.mc ?? null} lang={lang} parts={gfxMoveAsk.parts} shown={gfxMoveAsk.shown} span={gfxMoveAsk.g.span} script={gfxMoveAsk.g.script} pic={gfxMoveAsk.pic}
        plan={(to, calls, screenTo) => asmPictureMove({ vfs: gfxMoveAsk.vfs, main, lang, args, check: gfxMoveAsk.check, b: gfxMoveAsk.g.b, span: gfxMoveAsk.g.span, script: gfxMoveAsk.g.script, to, calls }, gfxMoveAsk.pic, screenTo)}
        onMove={(r, to) => void moveBlock(r, to)} onGo={(f, l) => { setGfxMoveAsk(null); openFile(f, { line: l }); }} onClose={() => { setGfxMoveAsk(null); requestAnimationFrame(() => act().e?.focus()); }} />}
      {blockAsk && <AsmBlockDialog lang={lang} dir={dir} source={blockAsk.path} paths={paths} names={new Set(check?.names.keys() ?? [])} kind={blockAsk.kind} lib={blockAsk.lib} encBefore={blockAsk.enc}
        script={blockAsk.sb && main ? { lang, file: blockAsk.path, text: blockAsk.sb.text, at: blockAsk.sb.at, block: blockAsk.sb.block, world: blockAsk.sb.world, scripts: blockScripts, sources: { vfs: blockAsk.sb.vfs, main, args },
          run: (s, inputs, outs, room) => runBlockScript(s, inputs, blockAsk.sb!.check, outs, room), stop: stopScript, addTemplate: onAddBlockScript, openScript: n => { setBlockAsk(null); onOpenScript(n); } } : null}
        comment={{ lang, file: blockAsk.path, project: name, label: blockAsk.label }} startComment={blockAsk.startComment} onComment={(text, what) => insertComment(text, what, blockAsk)}
        startScript={blockAsk.startScript} onScriptBlock={(plan, what) => { if (applyScriptBlock(plan, blockAsk.path, blockAsk.sb?.text ?? '', what)) setBlockAsk(null); }}
        onInsert={b => void insertBlock(b, blockAsk)} onClose={() => { const to = blockAsk.side ? ed2 : ed; setBlockAsk(null); requestAnimationFrame(() => to.current?.focus()); }} />}
    </div>
  );
}
