/* =====================================================================
 * Domain model (spec section 6). Shared by the analysis worker, the
 * renderer, the Electron main process and the CLI.
 * ===================================================================== */

import type { CartMode } from './c64/memconfig';
import type { SpindleProject } from './spindle/project';
import type { CartProject } from './cart-project/project';
import type { BreakCond } from './break-cond';
import type { BreakInfo } from './break-list';
import type { StartIo } from '@mimir/sindri';

export type Addr = number; // 0x0000–0xffff

/** `reloc`: bytes the program copies to another address before they run there (`Reloc`); the blocks at that address
 *  hold what they are */
export type BlockKind =
  | 'code' | 'data' | 'words' | 'text' | 'table' | 'lohi' | 'sprite'
  | 'charset' | 'bitmap' | 'screen' | 'music' | 'fill' | 'basic' | 'reloc';

/** Numeric classification id used in the 64 KB type map (`AnalysisResult.tm`). */
export type TypeId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

/** the *-mixed kinds are for the lower case character set (Kick's petscii_mixed / screencode_mixed) */
export type TextEncoding = 'petscii' | 'screen' | 'petscii-mixed' | 'screen-mixed';
export type NumberFormat = 'hex' | 'bin' | 'dec';

export interface LoadedFile {
  id: string;
  name: string;
  load: Addr;
  bytes: Uint8Array;
  /** the VICE snapshot (.vsf) the file was opened from: Build & Run restarts it as it was, the built program in its RAM */
  vsf?: Uint8Array;
  /** a chip of the project's cartridge (`Project.cart`): its CHIP packet, from 0; the file is that chip's bytes */
  chip?: number;
  /** the mounted disk or tape image the file was opened from (spec 13.5t). Missing: from neither (a PRG of its own, a
   *  snapshot, an unpacked program), or from an image dropped on the window, whose file is not known */
  from?: FileOrigin;
}

/**
 * Where a file opened from a mounted disk or tape came from (spec 13.5t): the image's own file (its path, as it was
 * mounted) and the file in it, a disk's by the track and sector its directory gives it, a tape's by its place among the
 * tape's files (`header`: the file is that file's header, the tape buffer at $033c). A project opened again finds the
 * file in the image mounted again with it.
 */
export type FileOrigin = { disk: string; track: number; sector: number } | { tape: string; index: number; header?: boolean };

/**
 * The disk and tape images mounted while a project is worked on (spec 13.5t): their files' paths in the order mounted,
 * and which one is in drive 8 (`disk`) and in the datasette (`tape`). A project opened again has them mounted again.
 * An image dropped on the window has no path and is not in it.
 */
export interface ProjectMedia { disks?: string[]; disk?: number; tapes?: string[]; tape?: number }

/** A file as accepted by `analyze()`; ids are only needed by the UI. */
export interface FileInput {
  id?: string;
  name: string;
  load: Addr;
  bytes: Uint8Array;
  vsf?: Uint8Array;
  chip?: number;
  from?: FileOrigin;
}

/**
 * The cartridge image (.crt) a project was opened from (spec 13.9): kept whole, so that the export rebuilds it from
 * the chips re-assembled as files (`LoadedFile.chip`) and the others as they are, and Build & Run starts it in VICE.
 */
export interface Cartridge {
  /** the .crt file's name */
  name: string;
  crt: Uint8Array;
  /** what was wrong with the image as its file had it, in a sentence: it was put right as it was opened (repairCrt),
   *  and `crt` is the corrected image. Missing: the image is as its file had it. */
  repaired?: string;
}

/** a field of a struct block: `count` bytes, words (low byte first; `addr`: written as the label they point at) or
 *  characters of a text */
export interface StructField {
  name: string;
  type: 'byte' | 'word' | 'addr' | 'text';
  /** how many (missing: 1) */
  count?: number;
  /** bytes and words: how the numbers are written (missing: hex) */
  fmt?: NumberFormat;
  /** text: its encoding (missing: PETSCII) */
  enc?: TextEncoding;
}

export interface OverrideProps {
  enc?: TextEncoding;
  row?: number;
  fmt?: NumberFormat;
  init?: Addr;
  play?: Addr;
  sub?: string;
  /** sprites, a charset or a bitmap: drawn multicolour (true) or hires (false) in the listing's pictures; missing:
   *  as the VIC evidence says ($d01c for sprites, $d016 for the others) */
  mc?: boolean;
  /** sprites: the colours the listing's pictures and the inspector draw them in (set in the enlarged sprite); missing:
   *  the Graphics tab's */
  colors?: SpriteColors;
  /** code: one block over the whole range, not split per routine (code blocks merged when marking, Auto merge) */
  one?: boolean;
  /** a custom block (a script's blocks.define): the name of its type, said in the block's header and the inspector */
  custom?: string;
  /** a struct (data only): the fields its bytes are a record of, repeated to the block's end; the listing and the
   *  source write a line a field, with the field's name as its comment */
  struct?: StructField[];
  /** data or a table of the C64's colours (an Assembler mark's word `colours`): the Assembler's editor draws its bytes
   *  as their colours, a row each line, or (`colours=14`, `row`) rows of so many, a frame of an animation each */
  colours?: { row?: number };
}

/** C64 colour numbers (0-15) of sprites as the VIC gives them: the background ($d021, seen where a pixel is 0 or 00),
 *  the sprite's own colour ($d027-$d02e: a set pixel, multicolour 10), multicolour 1 ($d025: 01) and 2 ($d026: 11) */
export interface SpriteColors { bg: number; sprite: number; mc1: number; mc2: number }

export interface Override {
  start: Addr;
  end: Addr; // exclusive
  type: BlockKind | 'auto'; // 'auto' clears overrides in the range
  props?: OverrideProps;
}

export interface Settings {
  // analysis
  illegal: boolean;
  detectMusic: boolean;
  detectGfx: boolean;
  detectText: boolean;
  /** follow the memory configuration ($01) and VIC bank along the code paths */
  bankTracking: boolean;
  /** a VICE snapshot opens from $0002, the zero page and the stack included, instead of from $0200 */
  snapshotZeroPage: boolean;
  /** data nothing traced reaches that decodes as a routine (6+ instructions ending in RTS, RTI or JMP) is code */
  codeIslands: boolean;
  /** deep analysis: slower, re-analyses until the problems are at a minimum (guesses are traced on trial, calls into
   * ROM, self-modified jump targets and branches with known flags are not followed) */
  deepAnalysis: boolean;
  /** routines nobody named get a name from what their code does (clear_screen, copy_mem …, spec 8.9b) instead of
   *  their address name (sub_1234), where the code says it plainly */
  nameRoutines: boolean;
  // output
  /** the assembler the source is written for and built with: Kick Assembler 5.x or 64tass (spec 11.8) */
  assembler: AssemblerId;
  mnemonicCase: 'lower' | 'upper';
  hexCase: 'lower' | 'upper';
  bytesPerRow: number;
  indent: number;
  commentCol: number;
  basicUpstart: boolean;
  hwInclude: 'import' | 'inline' | 'none';
  hwComments: boolean;
  musicAsSid: boolean;
  gfxBinary: boolean;
  addrComments: boolean;
  /** the export's document with the bookmarks and comments: NOTES.html, NOTES.txt, or none */
  notesFormat: 'html' | 'txt' | 'none';
  /** a cartridge: every bank in one source, `<name>.crt.asm`, which writes the image (spec 13.9c); off: a source per
   *  chip and the image's own */
  cartOneSource: boolean;
  // toolchain (used by the Electron main process and the CLI)
  javaPath: string;
  kickJar: string;
  vicePath: string;
  outDir: string;
  kickArgs: string;
  /** 64tass (empty: the one that comes with the app) and the arguments it gets besides Mimir's own (`-a -C --cbm-prg -o
   *  … --vice-labels -l …`) */
  tassPath: string;
  tassArgs: string;
  viceArgs: string;
  /** an external unpacker for packed PRGs (unp64; empty: Sindri, the built-in one) and its argument template: {in} the packed
   * PRG, {out} the result */
  unpackerPath: string;
  unpackerArgs: string;
  /** Exomizer 3, which packs the built PRG or chosen blocks of it (the Pack view) */
  exomizerPath: string;
  /** VICE's quicksave snapshot; empty: C64SC.vsf / C64.vsf in VICE's settings folder, where Alt+F11 writes it */
  viceQuicksave: string;
  /** the external editor the export opens in (empty: the first found of Sublime Text and Visual Studio Code) and its
   * argument template: {dir} the export's folder, {file} its first .asm file */
  editorPath: string;
  editorArgs: string;
  /** where a music block plays: in Mimir's own SID player, as the setting comes (the same driver in a C64 of Mimir's
   *  own, heard through Mimir's SID: c64/tune-player.ts), in VICE (a PRG with a driver that calls init and play) or in DeepSID, the online SID
   *  player (deepsid.chordian.net), as the .sid the export writes */
  musicPlayer: MusicPlayer;
  /** the debugger Build & Run in a debugger (Shift+F5) starts the program in, instead of VICE (spec 13.2b) */
  debugger: DebuggerKind;
  /** Retro Debugger (C64Debugger.exe of a Retro Debugger release) and its extra arguments */
  retroDebuggerPath: string;
  retroDebuggerArgs: string;
  /** C64 Debugger (0.64.x, C64Debugger.exe) and its extra arguments */
  c64DebuggerPath: string;
  c64DebuggerArgs: string;
  /** how long (ms) Retro Debugger waits before it loads the program and jumps to its start (`-wait`): the C64 must be
   *  at READY by then */
  debuggerWait: number;
  /** the library's folder (spec 10.6): the SID music, sprites and charsets added to it, a folder for each; empty: Mimir\Library
   *  in the user's documents folder */
  libraryDir: string;
  /** the format a bitmap added to the library is saved in: a multicolour one (Koala Painter or Advanced Art Studio) and
   *  a hires one (Art Studio or Doodle!) */
  bitmapFormatMc: 'koala' | 'ocp';
  bitmapFormatHires: 'art' | 'doodle';
  /** a C64 Ultimate on the network (spec 13.2i): its IP address or host name (empty: none is set) and its network
   *  password, where it has one. The password is kept as it is typed, in the app's settings file on this computer */
  ultimateHost: string;
  ultimatePassword: string;
  /** the MCP server (spec 13.11): on, AI clients on this computer can connect to Mimir and read the project that is
   *  open (off as the app comes); what they may do besides reading; and the port it listens on, at 127.0.0.1 only.
   *  The key a client has to give is not a setting: the main process keeps it (mcp.json) */
  mcpOn: boolean;
  mcpAccess: McpAccess;
  mcpPort: number;
  /** the AI client the MCP tab starts in its terminal (Claude Code as the app comes, mcp-clients.ts), more arguments
   *  for it as typed in the terminal, and the command that starts the client Other (the user's own, as typed) */
  mcpClient: McpClientId;
  mcpClientArgs: string;
  mcpClientCommand: string;
  /** the app's window opens where it was, and as large, when the app last closed on the same screens (a laptop's alone,
   *  or with a large screen beside it): kept for each set of screens by the main process (window-place.ts, in
   *  window-places.json). On as the app comes; off, it opens in the middle of the main screen */
  rememberWindow: boolean;
  /** what a file is picked in where Mimir opens or mounts one (programs, disks, tapes, a project, a folder): Mimir's own
   *  picker, a list as the Files window has with the dialog's filter set, opening in the folder last used for that kind
   *  of file (the app comes with it), or Windows' own dialog */
  filePicker: 'mimir' | 'windows';
}

/** the AI clients the MCP tab knows how to start (mcp-clients.ts MCP_CLIENTS), and Other: a command of the user's */
export type McpClientId = 'claude' | 'codex' | 'gemini' | 'copilot' | 'other';

/** what an MCP client may do (Settings.mcpAccess): only read; change the project once the user has said yes to the
 *  change in Mimir; or change it without being asked */
export type McpAccess = 'read' | 'ask' | 'write';

export type MusicPlayer = 'mimir' | 'vice' | 'deepsid';
/** the assemblers the source can be written for (Settings.assembler) */
export type AssemblerId = 'kick' | '64tass';
/** Retro Debugger, or C64 Debugger (both Marcin Skoczylas', with VICE inside) */
export type DebuggerKind = 'retro' | 'c64d';

export type ToolchainSettings = Pick<Settings, 'javaPath' | 'kickJar' | 'vicePath' | 'outDir' | 'kickArgs' | 'tassPath' | 'tassArgs' | 'viceArgs' | 'unpackerPath' | 'unpackerArgs' | 'exomizerPath' | 'viceQuicksave' | 'editorPath' | 'editorArgs' | 'musicPlayer' | 'debugger' | 'retroDebuggerPath' | 'retroDebuggerArgs' | 'c64DebuggerPath' | 'c64DebuggerArgs' | 'debuggerWait' | 'libraryDir' | 'bitmapFormatMc' | 'bitmapFormatHires' | 'ultimateHost' | 'ultimatePassword' | 'mcpOn' | 'mcpAccess' | 'mcpPort' | 'mcpClient' | 'mcpClientArgs' | 'mcpClientCommand' | 'rememberWindow' | 'filePicker'>;

/** A comment on lines of its own above an address: one `//` line per text line, or (block) one multi-line block comment.
 *  `below`: empty lines between it and the line (the empty lines of Project.blanks go above it). */
export interface Note { text: string; block?: boolean; below?: number }
/** the most empty lines the user can insert above one address (Project.blanks) */
export const MAX_BLANKS = 100;

/** A bookmark: the user's own note on an address, listed with its title; kept in the project, never in the source.
 * `color`: one of BOOKMARK_COLORS, or a colour of the user's own as #rrggbb (missing: amber, the first).
 * `end`: a bookmark on an area ends there (exclusive); its address is the area's first byte (missing: one line). */
export interface Bookmark { title: string; text: string; color?: string; end?: Addr }
/** the colours a bookmark can have by name; the app and NOTES.html show each in a shade that suits the theme */
export const BOOKMARK_COLORS = ['amber', 'orange', 'red', 'pink', 'violet', 'blue', 'teal', 'green'] as const;
export type BookmarkPreset = typeof BOOKMARK_COLORS[number];
/** a bookmark colour: a preset by name or #rrggbb */
export const isBookmarkColor = (c: string): boolean => (BOOKMARK_COLORS as readonly string[]).includes(c) || /^#[0-9a-f]{6}$/i.test(c);
/** the build scripts of an exported project, which the user can edit */
export type BuildScript = 'build.bat' | 'build.sh';
/** Mimir's own build templates (spec 11.4b) */
export type BuiltInTemplateId = 'exomizer';
/** A build template (spec 11.4b): build.bat and build.sh with placeholders ({source}, {name}, {out} …) that Mimir fills
 *  in for each project. The app keeps the user's in its library; a project keeps a copy of the one it uses. */
export interface BuildTemplate {
  name: string;
  'build.bat': string;
  'build.sh': string;
  /** the assembler of the project it was made in: its commands are that assembler's (missing: not known) */
  assembler?: AssemblerId;
  /** one of Mimir's own: its text follows the project's assembler and is not edited */
  builtIn?: BuiltInTemplateId;
}

/** who packs (spec 13.8): Brokkr, the built-in cruncher (@mimir/brokkr), or the Exomizer set in Settings */
export type Packer = 'brokkr' | 'exomizer';
/** how hard Brokkr crunches: fast, normal, or max (a thorough search on threads: much slower, a few bytes smaller) */
export type PackEffort = 'fast' | 'normal' | 'max';
/** Brokkr's stream format: Exomizer 3's, Brokkr's own (smaller, slower to decrunch, more RAM while it does), its
 * fast one (whole bytes: larger, faster to decrunch), or for a self-extracting file auto: each, and the smallest file
 * (of those that decrunch within `PackPrefs.maxSeconds`); crunched data takes Exomizer's then */
export type PackFormat = 'exomizer' | 'brokkr' | 'fast' | 'auto';
/** the packed file (spec 13.8): a self-extracting program (sfx) or crunched data that your own code decrunches (mem) */
export type PackMode = 'sfx' | 'mem';
/** sfx: what runs after decrunching: the SYS of the BASIC line, the BASIC program (RUN), or a jmp to `PackPrefs.jmp` */
export type PackStart = 'sys' | 'basic' | 'jmp';
/** sfx: the decrunch effect: the packer's own (Brokkr: a border flash, not in its fast format), none (-n), or one of
 * Exomizer's border flashes (-x1 to -x3) */
export type PackEffect = 'default' | 'none' | 'x1' | 'x2' | 'x3';
/** an address range to pack; `end` exclusive */
export interface PackRange { start: Addr; end: Addr }

/** How the project is packed (the Pack view); kept in the project. Settings that take no effect with the packer, format,
 * kind of file and start chosen are kept but not used (packOptions, packEffective). */
export interface PackPrefs {
  /** Brokkr or Exomizer (project files from before Brokkr have none: Brokkr) */
  packer: Packer;
  /** Brokkr's effort */
  effort: PackEffort;
  /** Brokkr's stream format (project files from before it have none: Exomizer's) */
  format: PackFormat;
  mode: PackMode;
  /** null: the built PRGs whole; otherwise these ranges of them (sorted, not overlapping) */
  ranges: PackRange[] | null;
  /** the whole build (no ranges): the bytes before this address are left out, which makes room below the program for
   * a self-extracting file's decruncher (a snapshot's RAM fills memory from $0200); null: all of it */
  from: Addr | null;
  start: PackStart;
  /** the jmp address for start 'jmp' */
  jmp: Addr | null;
  effect: PackEffect;
  /** sfx, not with RUN (which needs $37): $01 after decrunching (null: the default, $37) */
  ramExit: number | null;
  /** sfx: interrupts after decrunching, cli (true) or sei (false); null: the default (Exomizer: on; Brokkr: on when
   * the KERNAL is in) */
  irqExit: boolean | null;
  /** mem: the load address of the output: in-place decrunching (auto), a plain file without one (none), or this address */
  memLoad: 'auto' | 'none' | Addr;
  /** mem, Exomizer's format: crunch forward (-f) instead of backward */
  forward: boolean;
  /** mem, Exomizer's format: no literal sequences, for old decrunchers (Exomizer -c, Brokkr -T 5) */
  compat: boolean;
  /** Exomizer's -C: favour crunching speed over ratio */
  fast: boolean;
  /** Exomizer: more options as typed (no paths and no -o: the app names the files) */
  extra: string;
  /** the packed file's name; empty: <first file>-brokkr.prg (Exomizer: -exo.prg) */
  out: string;
  /** a folder the packed file is written to as well, picked in a dialog (a folder kept in the project is asked for
   * again in a new session); empty: only the app's own pack folder */
  dir: string;
  /** Brokkr, sfx: where the decruncher works while it decrunches: the first of its zero page bytes, its resident part
   * and its tables (null: where Brokkr finds room). Brokkr, mem with `decruncher`: where the decruncher written goes,
   * its zero page and its tables (null: its defaults; the PRG at $c000, the source where it is imported) */
  zp: Addr | null;
  decruncherAt: Addr | null;
  tablesAt: Addr | null;
  /** Brokkr, sfx: ranges the decruncher, its tables and the crunched data stay out of */
  keep: PackRange[];
  /** Brokkr, mem: each part crunched into a file of its own (the chosen blocks: each range; the whole build: each PRG) */
  split: boolean;
  /** Brokkr, mem, decrunched backward: Brokkr's decruncher written next to the crunched files, as Kick Assembler source
   * and as a PRG, one for all of them (each file is checked with it in Brokkr's emulated C64) */
  decruncher: boolean;
  /** Brokkr, sfx, format auto: the longest the file may take to decrunch on a PAL C64, in seconds (null: any) */
  maxSeconds: number | null;
}

/**
 * The user's word on what code in a range runs with: the value of $01 (only bits 0-2 count) and/or the
 * VIC bank (0-3). It replaces the detected state there and flows on to the code it reaches.
 * Later zones win; `null` returns that part of the range to detection.
 */
export interface BankZone { start: Addr; end: Addr; port?: number | null; vicBank?: number | null }

/**
 * Bytes the program copies to another address before they run there (spec 8.1b): `start`-`end` (end excluded) of a
 * loaded file run at `to`. The analysis puts a copy of them at `to` and reads them there, so their labels, references
 * and blocks have the addresses they run at; the source writes them where they are loaded, inside
 * `.pseudopc to { … }`. Where they run nothing may be loaded (another relocated block's bytes are no file's).
 */
export interface Reloc { start: Addr; end: Addr; to: Addr }

/** What a patch puts in the rest of its range when its code is shorter: NOPs ($ea), or the bytes that were there. */
export type PatchFill = 'nop' | 'keep';

/**
 * Code the user wrote over a range of the loaded bytes (spec 10.2), assembled at `start`. It is written over the
 * file's bytes, and keeps the bytes that were there (`old`), so it can be edited and removed again.
 */
export interface Patch {
  id: string;
  /** also the name of its PRG file (patches/<name>.prg in the export) */
  name: string;
  start: Addr;
  /** the end of the range it replaces (excluded); with `over` the code may run past it */
  end: Addr;
  /** the code as the user wrote it, in `lang` */
  source: string;
  /** what the code is written in: 64tass, else (missing) Kick Assembler */
  lang?: '64tass';
  fill: PatchFill;
  over: boolean;
  /** what it writes from `start`: the code, then the fill */
  bytes: Uint8Array;
  /** the bytes it writes over, as many */
  old: Uint8Array;
  /** switched off: the files hold `old` instead of `bytes`; it keeps its range and its PRG file */
  off?: boolean;
  /** written to take as many cycles as the original, with instructions of a fixed time */
  cycles?: boolean;
  /** where its bytes are in the file, when that is not `start`: a patch in a relocated block (`Reloc`) is assembled
   *  where the code runs and written where the file has those bytes */
  at?: Addr;
  /** what a user script (its id) changed in the program's bytes when it ran (spec 10.3): its next run takes it out
   *  first and writes its new changes. Missing: a patch the user wrote */
  script?: string;
}

/** The language a user script or a patch is written in (spec 10.2, 10.3): Kick Assembler or 64tass, as the project's
 *  assembler was when it was made (code-lang.ts). */
export type ScriptLang = 'kickass' | '64tass';

/**
 * A scratchpad of a user script: memory of the script's own at an address, cleared to `fill` before each run, whose
 * name (and `name_end`, the address after it) the script uses as labels; for data kept outside the program (a log,
 * say), which can be saved as a file. What the last run left in it is kept.
 */
export interface ScriptPad {
  name: string;
  start: Addr;
  size: number;
  /** the byte it holds when a run starts (0 when missing), where its start content does not reach */
  fill?: number;
  /** what the last run left in it (missing: it has not run, or its start content changed since) */
  bytes?: Uint8Array;
  /** what it holds from its start when a run starts (missing: only `fill`): written by the user (`src`), copied in from
   *  the listing or copied from another scratchpad */
  data?: Uint8Array;
  /** how the user wrote `data` (missing: it was copied in as bytes) */
  src?: ScriptPadSource;
  /** what it is when the script is run on files (script-files.ts): `file`, the scratchpad that takes the file (its
   *  bytes are what it starts with, and it is as big as the file), or `result`, one whose bytes the run leaves are a
   *  file of the result. Missing: neither. A scratchpad with a role is memory the program's code sees too (a routine
   *  of the program the script calls reads the file there); the others only the script's own code sees */
  role?: 'file' | 'result';
  /** the load address of the file its start content came from (`name_load` in the code, 0 when missing) */
  load?: Addr;
}

/** A scratchpad's start content as the user wrote it (spec 10.3): Kick Assembler at the scratchpad's address (code
 *  and data, with the program's names), hex bytes, or text as PETSCII or screen codes (`screen`). */
export interface ScriptPadSource { form: 'asm' | 'hex' | 'text'; text: string; screen?: boolean }

/** A zero-page byte a user script's run starts with, or a 16-bit word (low byte at `at`, high byte after it): a
 *  pointer, say (spec 10.3). */
export interface ScriptZpInit { at: Addr; value: number; word?: boolean }

/**
 * What a user script's run starts with besides the program's memory (spec 10.3, Init): the registers A, X and Y, the
 * status register (N V - B D I Z C) and zero-page bytes. Missing: A, X and Y 0, I set and the other flags clear, the
 * zero page as the program has it. The zero page is the program's: what is set there is there for the program's code
 * the script calls too, and like any change there it never goes into the program.
 */
export interface ScriptInit { a?: number; x?: number; y?: number; p?: number; zp?: ScriptZpInit[] }

/** the languages a script is written in besides the assemblers: JavaScript and Python (both are given the same API) */
export type ScriptCode = 'js' | 'py';

/**
 * A script the user writes in Mimir to work on the program's bytes (spec 10.3): assembled with the program's names
 * at hand and run on a copy of the program's memory in an emulated 6510. Its code is never in the export or Build &
 * Run; what a run changes in the program's bytes is written into the program as its patches (Patch.script).
 */
export interface UserScript {
  id: string;
  /** unique in the project */
  name: string;
  lang: ScriptLang;
  /** what its code is written in when that is not the assembler `lang` says: `js`, JavaScript (script-js.ts), or
   *  `py`, Python (script-py.ts). `lang` is then only what its scratchpads' start content is written in */
  code?: ScriptCode;
  source: string;
  pads: ScriptPad[];
  /** addresses of the program linked to the script from the listing or the source (a right-click): the editor shows
   *  each by the name the code writes for it (linkName), and the listing marks them */
  links?: Addr[];
  /** a favourite of the user's: the Scripts dashboard lists it among the favourites too. Missing: not one */
  fav?: boolean;
  /** safe mode: a run writes nothing into the program, so the program and its .asm stay as they are; what the run
   *  would change is only shown (patches its earlier runs wrote stay). Missing: off */
  safe?: boolean;
  /** what its runs start with: registers, flags, zero-page bytes (missing: A, X and Y 0, only I set) */
  init?: ScriptInit;
  /** what it runs in (script-machine.ts): missing, a copy of the program's memory and nothing else (no ROMs, no I/O,
   *  no interrupts), the script's code and scratchpads memory of their own; `c64`, the whole C64 as it stands at
   *  READY with the program loaded: the ROMs, the I/O chips, interrupts and the 1541 with the mounted disk, the
   *  script's code and scratchpads in its RAM */
  machine?: 'c64';
  /** the key that runs it (SCRIPT_KEYS: Alt and a digit); one script of the project has a key */
  key?: string;
  /** when it runs by itself (script-hooks.ts): `build`, before Build & Run, on the program as it was just built: what it
   *  changes is in the program the emulator gets, not in the project; `load`, once after a file is loaded and its
   *  analysis is in: a script of the library with it is added to every program opened (a copy) and run there, one of
   *  the project's runs again when a file is added. Missing: only when the user runs it */
  when?: 'build' | 'load';
  /** the table of values the script is run with, a row a run (Run with values…, script-params.ts), as the user wrote it:
   *  the first line names the settings, each line after it their values */
  table?: string;
  /** an address (a number or a name, as typed) at which a run ends, before the instruction there runs: for code that
   *  never returns (a loader that jumps into what it loaded) */
  stopAt?: string;
  /** memory the user put on its watch list (the list finds what the code writes by itself) */
  watch?: ScriptWatchEntry[];
  /** what the watch list found in the code that the user took off it, by the operand as the code writes it
   *  (WatchSpot.key: `$d020`, `screen,x`, `(dest),y`) */
  unwatch?: string[];
}

/** Memory the user put on a script's watch list (spec 10.3): an address or a name as typed (`$c000`, `table+5`,
 *  `ptr_fb`), read again with the names as they are; a byte, a word (`size` 2), a row of bytes (`size` 3-256) or a
 *  zero-page pointer (`ptr`: a word, and the bytes it points at). */
export interface ScriptWatchEntry { expr: string; size?: number; ptr?: boolean }

export interface Project {
  format: 'mimir-project';
  version: 1;
  name: string;
  files: LoadedFile[]; // one or more PRG files
  overrides: Override[]; // ordered, later wins
  entries: Addr[]; // extra user entry points
  entryPoint: Addr | null; // the program start set by the user (null: BASIC SYS or the load address)
  /** $01 as the program starts at entryPoint, when Unpack set the start and Sindri saw another value there than $37
   *  (a game it saved that starts under the BASIC ROM, $36): Build & Run, Sindri's next run and the analysis start with
   *  it. Missing: $37, as at READY */
  entryPort?: number | null;
  /** the I/O the program starts in at entryPoint, when Unpack set the start and Sindri saw it differ from READY's (Saved.io:
   *  the VIC bank, the raster interrupt, the CIAs' interrupts, the colour RAM): Build & Run and Sindri's next run set it
   *  before the jump. Missing: as at READY */
  entryIo?: StartIo | null;
  labels: Record<Addr, string>; // user names (empty string = restore)
  comments: Record<Addr, string>; // line comments
  blockComments: Record<Addr, string>; // comments above blocks
  notes: Record<Addr, Note>; // comment lines and blocks the user inserted above an address
  /** empty lines the user inserted above an address (above its comment lines and labels), how many. Missing: none */
  blanks?: Record<Addr, number>;
  bankZones: BankZone[]; // ordered, later wins: memory configuration / VIC bank code runs with
  relocs: Reloc[]; // bytes the program copies elsewhere to run there (.pseudopc)
  excluded: Addr[]; // starts of the blocks left out of the build (kept in the source under #if)
  binary: Addr[]; // starts of the blocks written to their own file and loaded with .import binary
  /** bytes the user called junk (spec 11.7), by address, sorted, none touching: not loaded for the analysis, so not in
   *  the listing, the source or the output; the Explorer's Junk list puts them back. Missing: none */
  junk?: JunkArea[];
  /** bytes the listing shows at another address (spec 10.4), for manual analysis: only the editor sees them, the
   *  analysis, the .asm, the output and the round trip do not. Missing: none */
  viewOffsets?: ViewOffset[];
  /** where a debugger stops (spec 13.2b): addresses of instructions, sorted. Build & Run in a debugger writes them
   *  into the debug info it reads; the analysis, the source and the output do not see them. Missing: none */
  breakpoints?: Addr[];
  /** memory a debugger shows in its watch list (spec 13.2b): addresses, sorted. Missing: none */
  watches?: Addr[];
  /** the watchpoints: memory Mimir's own debugger watches, and whose access or change stops it (spec 13.2c, 13.2f):
   *  ranges, sorted by start. Missing: none */
  accessStops?: AccessStop[];
  /** conditions on breakpoints, by the breakpoint's address (spec 13.2c, break-cond.ts): Mimir's own debugger stops
   *  there only when they hold. Missing: none */
  breakConds?: Record<Addr, BreakCond>;
  /** the cheats found for the program (spec 13.2d, cheats.ts): bytes written over its code in a run of Mimir's
   *  debugger, or held at a value there, while they are on. The files, the source and the output do not have them
   *  (a cheat made a patch does). Missing: none */
  cheats?: Cheat[];
  /** breakpoints in the 1541's code (spec 13.2c): addresses of the drive's own memory (its RAM, where a loader puts
   *  its code, and its DOS ROM), sorted. Mimir's debugger in the whole C64 stops when the drive's CPU gets to one.
   *  Missing: none */
  driveBreaks?: number[];
  /** squares of the C64's screen that are watched (spec 13.2g, screen-watch.ts): Mimir's debugger in the whole C64
   *  stops when the picture in one changes. Sorted by row, then column. Missing: none */
  screenStops?: ScreenStop[];
  /** what the user said of a stop of the debugger's (spec 13.2e, break-list.ts): its name, and that it is switched off
   *  (no debugger stops at it; it stays in the list and in the listing). By the stop's key: a breakpoint's address, an
   *  access stop's `a<start>-<end>`, a drive breakpoint's `d<address>`, a square of the screen's `s<x>-<y>`. Missing: none */
  breakInfo?: Record<string, BreakInfo>;
  bookmarks: Record<Addr, Bookmark>; // the user's notes on addresses (the Bookmarks list); not written to the source
  /** zero-page bytes the user joined into a 16-bit variable, by the low byte's address: true, `$a` low and `$a+1` high
   *  (written `name` and `name+1`); false, two variables even where the analysis made a pointer. Missing: none */
  zpPairs?: Record<Addr, boolean>;
  /** build.bat / build.sh as the user edited them: the export writes these instead of the generated scripts (or the
   *  template's) */
  scripts: Partial<Record<BuildScript, string>>;
  /** the build template the scripts are made from (spec 11.4b), a copy of it (missing or null: the generated scripts) */
  buildTemplate?: BuildTemplate | null;
  /** how the Pack view packs the project with Exomizer (missing or null: not set up yet) */
  pack?: PackPrefs | null;
  /** code the user wrote over the loaded bytes, in the order written; `files` holds those that are on */
  patches: Patch[];
  /** the user's scripts (spec 10.3), in the order made (missing: none) */
  userScripts?: UserScript[];
  /** the cartridge the project was opened from (missing or null: none) */
  cart?: Cartridge | null;
  /** a project written in the Assembler (spec 10.7): the sources in its folder are the program, and what Mimir's own
   *  assembler makes of them is what its views show (`files` stays empty: nothing is loaded into it). Missing or null:
   *  a project of a program to re-assemble */
  asm?: AsmProjectInfo | null;
  /** a project of songs written in SidTracker (spec 10.11): each song is a file of its own in the folder (.mtrk, with its
   *  instruments and samples), and this is how SidTracker is set in it (`files` stays empty). Missing or null: another kind */
  tracker?: TrackerProjectInfo | null;
  /** what runs of the program showed (spec 8.11j, runseed.ts): the instruction starts they ran in the bytes as loaded,
   *  which the analysis traces as code ahead of its guesses, and the bytes they only read, which it keeps as data.
   *  Missing or null: the analysis goes by the bytes alone */
  ran?: RunSeed | null;
  /** the disk and tape images mounted while the project is worked on (spec 13.5t): mounted again when it is opened
   *  again. The analysis, the source and the output do not see them. Missing or null: none */
  media?: ProjectMedia | null;
  settings: Settings;
}

/** One run a project's RunSeed has what it saw from: Sindri's (Unpack, or the run Mimir makes of each file) or the
 *  debugger's (Mimir's own, in memory or in the whole C64). */
export interface RunSeedSource {
  by: 'sindri' | 'debugger';
  /** when it was taken in (an ISO date and time) */
  at: string;
  /** what ran: the file's name, or the debugger's run (`the whole C64`, `memory only`) */
  what: string;
  /** the instruction starts and the bytes only read it gave */
  starts: number;
  read: number;
}

/**
 * What runs of the program showed about its bytes as loaded (spec 8.11j). `starts`: the instruction starts that ran,
 * sorted, each as address * 256 + the opcode it ran with (a start whose byte is not that opcode any more, a patch or
 * another file there, is not taken). `read`: the bytes the runs read as data and never ran or wrote, as [start, end)
 * stretches, sorted; a byte one run read and another ran is not in them.
 */
export interface RunSeed {
  from: RunSeedSource[];
  starts: number[];
  read: [Addr, Addr][];
}

/** A SidTracker project's (Project.tracker): what is kept in the project file, beside the songs in their own. */
export interface TrackerProjectInfo {
  /** the song that is open: its path in the project's folder (with `/`); missing or null: the first one there is */
  song?: string | null;
  /** how SidTracker is set in this project, by name: its view, volume, octave, what the MIDI controls do, how large its
   *  parts are drawn. SidTracker reads them as it reads its own (store/tracker.ts): one it does not know is nothing */
  settings?: Record<string, unknown>;
  /** what is no part of a song but is of the work with it, by the song's path */
  songs?: Record<string, TrackerSongPlace>;
}
/** `ranges`: the rows of a scene that go round in the piano roll, by the scene's place; `muted`, `armed`: the channels not
 *  heard and those the keys play, a bit each; `transpose`: semitones the notes are moved by hand, live */
export interface TrackerSongPlace { ranges?: Record<string, { from: number; to: number }>; muted?: number; armed?: number; transpose?: number }

/** What an Assembler project (Project.asm) is written for and builds. */
export interface AsmProjectInfo {
  /** the assembler its sources are written for, checked as and built with */
  lang: ScriptLang;
  /** the source Run and Build build, a path in the project's folder (with `/`); missing or null: the one Mimir finds
   *  (the source that starts a program and no other imports) */
  main?: string | null;
  /** more arguments for the assembler in this project (as typed, split as a shell does): put after the toolchain's own
   *  (Settings → Toolchain), and the defines in them (-define NAME for KickAss, -D NAME=value for 64tass) Mimir's own
   *  check knows too, so it gives the program the build makes */
  args?: string | null;
  /** the bookmarks in the sources, by an id of their own (they move with their lines as the code is edited) */
  bookmarks?: Record<string, AsmBookmark>;
  /** the project's macro file, which Mimir builds from the macro library (missing or null: none) */
  macros?: AsmMacroFile | null;
  /** the watchpoints of Mimir's debugger in this project (spec 13.2f): memory that is watched, each by its place in
   *  the sources' own words (a name of the program's, with what is added to it, or a number) */
  /** the breakpoints on lines of the sources, as they were last (they move with their lines as the code is edited) */
  breakpoints?: AsmLineBreakpoint[];
  watchpoints?: AsmWatchpoint[];
  /** the squares of the C64's screen that are watched (spec 13.2g), each with its name and whether it is switched off */
  screenStops?: AsmScreenStop[];
  /** breakpoints in the 1541's code at addresses of its own memory (spec 10.7, Stationens kod bredvid koden): the
   *  drive's code that is not on a line of the sources (its DOS ROM, code it got from elsewhere); a line of the
   *  program's own drive code has its breakpoint on the line */
  driveBreaks?: number[];
  /** the disk Spindle's loader loads the program's parts from (spec 10.7, Spindle): missing or null: it is not used */
  spindle?: SpindleProject | null;
  /** the cartridge the program is built as (spec 10.7, Cartridge): missing or null: it is a program, not a cartridge */
  cart?: CartProject | null;
}
/** The project's macro file (spec 10.8): one file in the project's folder that Mimir builds from the macro library as
 *  the code changes, which the main source imports once in place of the library's files: the macros added (`macros`,
 *  by name; `collections`: all of theirs, by name) and, unless `called` is false, those the code calls and does not
 *  define itself; with the macros they use. */
export interface AsmMacroFile { file: string; macros: string[]; collections: string[]; called?: boolean }
/** A bookmark in an Assembler project's sources, as a Bookmark is on an address: on a line of a file (`end`: the last
 *  line of its area; missing: the line only), with its title, note and colour. Kept in the project file. */
export interface AsmBookmark { file: string; line: number; end?: number; title: string; text: string; color?: string }
/** A watchpoint of an Assembler project (asm-breaks.ts): `len` bytes (missing: one) from the place `at` says, which is
 *  read anew with the program's names each time it is checked (`score`, `score+2`, `$d020`), so it follows its label
 *  as the code is edited. `on`, `when` and `every` as an AccessStop's; `name`: the user's own for it; `off`: it is
 *  switched off (watched still, and never stops). Kept in the project file. */
export interface AsmWatchpoint { at: string; len?: number; on: AccessStop['on']; when?: string; every?: number; name?: string; off?: boolean }
/** A watched square of the screen in an Assembler project: a ScreenStop with the user's name for it and whether it is
 *  switched off (the re-assembler keeps those in Project.breakInfo). */
/** a breakpoint on a line of an Assembler project's sources (spec 10.7, Brytpunktslistan i ett Assembler-projekt): its
 *  file (a path in the project's folder) and line, a name of the user's own, off (the run goes past it), and its
 *  condition (an expression that must hold, every n-th time) */
export interface AsmLineBreakpoint { file: string; line: number; name?: string; off?: boolean; when?: string; every?: number }
export interface AsmScreenStop extends ScreenStop { name?: string; off?: boolean }

/** What `analyze()` and `render()` need; tests and the CLI build these directly. */
export interface ProjectInput {
  name?: string;
  files: FileInput[];
  overrides?: Override[];
  entries?: Addr[];
  /** the program start set by the user; replaces the detected one (BASIC SYS target or the first file's load address) */
  entryPoint?: Addr | null;
  /** $01 as the program starts at entryPoint (Project.entryPort) */
  entryPort?: number | null;
  /** the I/O the program starts in at entryPoint (Project.entryIo) */
  entryIo?: StartIo | null;
  labels?: Record<Addr, string>;
  comments?: Record<Addr, string>;
  blockComments?: Record<Addr, string>;
  notes?: Record<Addr, Note>;
  /** empty lines above an address (Project.blanks) */
  blanks?: Record<Addr, number>;
  bankZones?: BankZone[];
  /** bytes the program copies elsewhere to run there: analysed where they run, written inside `.pseudopc` */
  relocs?: Reloc[];
  /** starts of the blocks left out of the build: they stay in the source under `#if INCLUDE_<name>` */
  excluded?: Addr[];
  /** starts of the blocks saved as `data/<name>.bin` and loaded with `.import binary` */
  binary?: Addr[];
  /** bytes left out of everything (Project.junk): the analysis takes them as not loaded */
  junk?: JunkArea[];
  /** bytes the listing shows at another address (Project.viewOffsets): only a render with RenderOptions.viewOffsets
   *  reads them */
  viewOffsets?: ViewOffset[];
  /** the user's notes on addresses; they change nothing in the analysis or the output */
  bookmarks?: Record<Addr, Bookmark>;
  /** zero-page bytes joined into (true) or split from (false) a 16-bit variable, by the low byte (Project.zpPairs) */
  zpPairs?: Record<Addr, boolean>;
  scripts?: Partial<Record<BuildScript, string>>;
  /** the patches (those that are on are in `files`): the source marks where each one that is on is */
  patches?: Pick<Patch, 'name' | 'start' | 'bytes' | 'off' | 'script'>[];
  /** the cartridge the files' chips are of: its memory map, start vectors and the image the export rebuilds */
  cart?: Cartridge | null;
  /** a bank of the cartridge analysed as a space of its own (spec 13.9b), other than the one the C64 starts in: its
   *  number. Its first byte is not taken for its start (such a bank holds what other banks call or copy) */
  bank?: number;
  /** ... the addresses here that other banks call, traced as subroutines */
  calls?: Addr[];
  /** ... and the names other banks give addresses this one does not have, which its source uses (`.label` lines) */
  foreign?: Record<Addr, string>;
  /** what runs of the program showed (Project.ran, spec 8.11j): not for a cartridge */
  ran?: RunSeed | null;
  settings?: Partial<Settings>;
}

/** On-disk `.mimir` form (JSON): file bytes are base64. */
/** The format of projects saved before the program was renamed to Mimir Studio; they still open. */
export const LEGACY_PROJECT_FORMAT = 'kickreasm-project';

export interface SerializedProject {
  /** `kickreasm-project`: saved before the program was called Mimir Studio (read, never written) */
  format: 'mimir-project' | typeof LEGACY_PROJECT_FORMAT;
  version: 1;
  name: string;
  /** `vsf`: the snapshot the file was opened from (base64), missing in project files from before snapshots were kept;
   *  `chip`: the cartridge's CHIP packet the file is */
  files: { name: string; load: Addr; data: string; vsf?: string; chip?: number; from?: FileOrigin }[];
  /** missing in project files from before the mounted images were kept, and in those with none mounted */
  media?: ProjectMedia | null;
  overrides: Override[];
  entries: Addr[];
  /** missing in project files from before the program start could be set */
  entryPoint?: Addr | null;
  /** $01 at the program start; missing: $37 */
  entryPort?: number | null;
  /** the I/O at the program start (Project.entryIo); missing: as at READY */
  entryIo?: StartIo | null;
  labels: Record<string, string>;
  comments: Record<string, string>;
  blockComments: Record<string, string>;
  /** missing in project files from before comment lines and blocks existed */
  notes?: Record<string, Note>;
  /** missing in project files from before empty lines could be inserted, and in those without one */
  blanks?: Record<string, number>;
  /** missing in project files from before bank zones existed */
  bankZones?: BankZone[];
  /** missing in project files from before blocks could be relocated */
  relocs?: Reloc[];
  /** missing in project files from before blocks could be excluded */
  excluded?: Addr[];
  /** missing in project files from before blocks could be binary files */
  binary?: Addr[];
  /** missing in project files from before junk, and in those without any */
  junk?: JunkArea[];
  /** missing in project files from before view offsets, and in those without any */
  viewOffsets?: ViewOffset[];
  /** missing in project files from before a debugger's breakpoints and watches, and in those without any */
  breakpoints?: Addr[];
  watches?: Addr[];
  /** missing in project files from before Mimir's debugger stopped on memory access, and in those without any */
  accessStops?: AccessStop[];
  /** missing in project files from before breakpoints had conditions, and in those without any */
  breakConds?: Record<Addr, BreakCond>;
  /** missing in project files from before cheats, and in those without any (each without its `id`) */
  cheats?: Omit<Cheat, 'id'>[];
  /** missing in project files from before breakpoints in the drive's code, and in those without any */
  driveBreaks?: number[];
  /** missing in project files from before squares of the screen were watched, and in those without any */
  screenStops?: ScreenStop[];
  /** missing in project files from before breakpoints had names and could be switched off, and in those without any */
  breakInfo?: Record<string, BreakInfo>;
  /** missing in project files from before bookmarks */
  bookmarks?: Record<Addr, Bookmark>;
  /** missing in project files from before zero-page pairs, and in those without one */
  zpPairs?: Record<string, boolean>;
  scripts?: Partial<Record<BuildScript, string>>;
  /** missing in project files from before build templates, and in those without one */
  buildTemplate?: BuildTemplate;
  /** missing in project files from before packing with Exomizer */
  pack?: PackPrefs | null;
  /** `bytes` and `old` as base64; missing in project files from before patches */
  patches?: (Omit<Patch, 'id' | 'bytes' | 'old'> & { bytes: string; old: string })[];
  /** the user's scripts, a scratchpad's bytes as base64; missing in project files from before scripts, and without one */
  userScripts?: (Omit<UserScript, 'id' | 'pads'> & { id?: string; pads: (Omit<ScriptPad, 'bytes' | 'data'> & { bytes?: string; data?: string })[] })[];
  /** the cartridge image as base64; missing in project files from before cartridges, and without one */
  cart?: { name: string; data: string; repaired?: string };
  /** an Assembler project's (Project.asm); missing in the others */
  asm?: AsmProjectInfo;
  /** a SidTracker project's (Project.tracker); missing in the others */
  tracker?: TrackerProjectInfo;
  /** Project.ran with its starts and stretches as base64 (runseed.ts); missing in project files from before seeds,
   *  and in those without one */
  ran?: { from: RunSeedSource[]; starts: string; read: string };
  settings: Partial<Settings>;
}

export interface BlockProps {
  enc?: TextEncoding;
  sub?: string;
  part?: 'lo' | 'hi';
  partner?: Addr;
  ptr?: boolean;
  code?: boolean;
  value?: number;
  var?: boolean;
  indexed?: boolean;
  init?: Addr;
  play?: Addr;
  row?: number;
  fmt?: NumberFormat;
  /** a relocated block: where its bytes run */
  to?: Addr;
  /** graphics drawn multicolour or hires (OverrideProps.mc) */
  mc?: boolean;
  /** sprites: the colours they are drawn in (OverrideProps.colors) */
  colors?: SpriteColors;
  /** code merged into one block, not split per routine (OverrideProps.one) */
  one?: boolean;
  /** a custom block (a script's blocks.define): the name of its type, said in the block's header and the inspector */
  custom?: string;
  /** a struct (data only): the fields its bytes are a record of, repeated to the block's end; the listing and the
   *  source write a line a field, with the field's name as its comment */
  struct?: StructField[];
}

export interface Block {
  id: number;
  start: Addr;
  end: Addr;
  type: BlockKind;
  file: number;
  props: BlockProps;
  conf: number; // 0–1
  reason: string; // evidence in plain words, shown in the Inspector
  user: boolean; // set by the user
  entropy: number; // bits/byte
  hint?: 'code';
}

export type XRefKind = 'call' | 'jump' | 'branch' | 'read' | 'write' | 'rmw' | 'ptr';
export interface XRef { from: Addr; kind: XRefKind }

/** `guess`: data nothing traced reaches that decodes as a routine (`Settings.codeIslands`) */
/** `ran`: an instruction start a run of the program ran (Project.ran) that nothing traced leads to (spec 8.11j) */
export type EntryKind = 'entry' | 'irq' | 'nmi' | 'brk' | 'sub' | 'ptr' | 'user' | 'guess' | 'jmp' | 'branch' | 'ran';

export type LogLevel = 'info' | 'ok' | 'warn' | 'err' | 'hint';
/** The levels of the log the Problems tab lists: warnings, errors and tips. Each has a `ProblemCode`. */
export type ProblemLevel = 'warn' | 'err' | 'hint';

/**
 * What kind of problem a warning, error or tip in the log is (8.11g). The code is what the deep analysis, the tests
 * and the app go by, not the message's wording, which can change.
 */
export const PROBLEM_CODES = {
  // the code is read wrongly: the trace runs into something code does not do
  'jam': 'a code path reaches a JAM opcode',
  'brk': 'a code path reaches a BRK',
  'mid-instruction': 'a jump or branch goes into the middle of an instruction',
  'overlap': 'an instruction would overlap other code or leave the loaded bytes',
  'into-user-data': 'a code path runs into bytes the user marked as data',
  'into-run-data': 'a code path runs into bytes a run of the program only read (Project.ran)',
  'undocumented-off': 'a code path reaches an undocumented opcode while those are turned off',
  // the code is read, but where it goes or what follows is not known
  'ijmp-unknown': 'an indirect JMP goes through a pointer nothing known sets',
  'inline-data': 'a JSR goes to a routine that pops its return address, so inline data of unknown length follows',
  'into-relocated': 'a code path runs into a block that is relocated to run somewhere else',
  // tips: something the user can do or set
  'unreached': 'data that decodes as a routine nothing reaches',
  'port-unknown': '$01 is written with a value the analysis cannot follow',
  'io-as-labels': 'bank tracking is off, so I/O inside the loaded bytes is written as labels',
  'copy-loop': 'a loop copies code elsewhere and jumps there, and the block is not relocated to run there',
  'high-entropy': 'the data looks crunched',
  // the project's files and settings
  'file-truncated': 'a file runs past $ffff',
  'file-overlap': 'a file overlaps an earlier one',
  'entry-not-loaded': 'the program start set is not in a loaded file',
  'reloc-unplaced': 'a relocated block cannot be placed where it runs',
} as const;
export type ProblemCode = keyof typeof PROBLEM_CODES;

/** A line of the analysis log; a warning, error or tip (`ProblemLevel`) has a `code`. */
export interface LogEntry { lvl: LogLevel; msg: string; addr: Addr | null; cat: string; code?: ProblemCode }

export interface BasicLine { addr: Addr; num: number; toks: number[]; text: string }
export interface BasicInfo {
  start: Addr;
  end: Addr;
  lines: BasicLine[];
  sys: Addr | null;
  sysLine: BasicLine | null;
  upstart: boolean;
  /** the line links in the bytes do not hold: the lines are read as BASIC relinks them on LOAD */
  relinked?: boolean;
  file?: number;
}

/**
 * Timing code (5.4b): the branch at `branch`, whose offset the store at `by` sets from the timer `timer` (read at
 * `read`), enters the delay `start`-`end` (exclusive) 0 to `most` bytes in; `enter`: where it goes in the loaded
 * bytes. `ins`: the delay's instructions, decoded from its start; `cycles`: the fewest and most they take.
 */
export interface DelaySled { branch: Addr; by: Addr; read: Addr; timer: Addr; start: Addr; end: Addr; enter: number; most: number; cycles: [number, number]; ins: Addr[] }

/**
 * A line of a BoozeLoader script (5.15b): a call of the loader, or of another routine, in the code that calls the
 * loader. BoozeLoader has no script file: the demo's own code calls it (`lda #file / jsr $0200`) and its parts in turn.
 */
export interface BoozeStep {
  /** where its code starts (the first `lda`/`ldx`/`ldy #` that sets it up) and its `jsr` (or the `jmp` of a tail call) */
  at: Addr; jsr: Addr;
  /** load: a file; side: wait for a disk side ($80 + its character); call: another routine */
  kind: 'load' | 'side' | 'call';
  /** load: the file number (null: the code sets A otherwise); on a disk without a table, track and sector instead,
   *  and `mode` what the loader does (0 load and unpack, 1 load as it is, 2 unpack what is in memory at X/Y) */
  file?: number | null; track?: number | null; sector?: number | null; mode?: number;
  /** side: the side it waits for */
  side?: number;
  /** call: the routine, and A, X and Y as the code right before sets them (null: not set there) */
  to?: Addr; a?: number | null; x?: number | null; y?: number | null;
}
/** BoozeLoader's calls in the program (5.15b), the script its code is. */
export interface BoozeScript {
  /** the loader's entry; `byTrack`: it takes a track and sector, not a file number (its oldest version) */
  loader: Addr; byTrack: boolean;
  /** the stretches of code that call it, each from its start to its rts or jmp; `traced`: the analysis traced it (else
   *  it was read from bytes it did not trace: copied elsewhere before it runs, or not reached) */
  runs: { start: Addr; end: Addr; traced: boolean }[];
  /** the loads, sides and other calls in those stretches, in address order */
  steps: BoozeStep[];
}

/** A call of Krill's loader in the program (5.15c): the file it loads, as X and Y name it. */
export interface KrillStep {
  /** its first instruction (the code that sets X and Y), its jsr (or jmp), and the loader's routine it calls */
  at: Addr; jsr: Addr; to: Addr;
  /** the analysis traced it; else it was read from bytes the analysis did not trace (copied elsewhere before it runs,
   *  or reached only through a script of the program's own) */
  traced: boolean;
  /** X and Y as values (a track and sector, or the address of a name); null for a table's call */
  x: number | null; y: number | null;
  /** the PETSCII bytes at the address X and Y make, up to a 0, when they can be a file's name (1 to 16 bytes); null
   *  when they cannot */
  name: number[] | null;
  /** a call that takes X and Y from a table: where its tracks are, and its entries read as tracks and sectors */
  table: { at: Addr; entries: [number, number][] } | null;
  /** the carry the code sets right before it (null: it does not), and with it set an address it stores in two bytes of
   *  zero page: where version 146 loads the file instead of its load address */
  carry: 0 | 1 | null; dest: Addr | null;
}

/** Krill's loader's calls in the program (5.15c): the script its code is. */
export interface KrillScript {
  /** the loader's routines the calls call */
  routines: Addr[];
  /** how the calls name files: by the address of a name (half of the calls with values point at one at least), or
   *  by track and sector */
  by: 'name' | 'ts';
  /** the calls, in address order */
  steps: KrillStep[];
}

/** What ends a Spindle part: the condition column of Pefchain's script (`space`, `-`, `stay`, `addr = value`, `@`). */
export type SpindleCondition =
  | { kind: 'space' } | { kind: 'drop' } | { kind: 'stay' }
  | { kind: 'value'; addr: Addr; value: number }
  /** `@`: the music's interlock at `addr` (pefchain -@) */
  | { kind: 'sync'; addr: Addr };

/**
 * A Pefchain effect driver in memory (5.4c): the code Spindle's linker builds from one line of its script. It installs
 * the part's interrupt, calls its setup, loads, waits for the condition, runs the fadeout and the cleanup and jumps to
 * the next part's driver. The routines are the part's own (its .efo header); null where it has none.
 */
export interface SpindleDriver {
  /** its part's number in the order the parts run, among the drivers in memory, from 1 (`|` goes on with a part) */
  part: number;
  /** its first byte (in the first driver the early setup) and one past its last */
  start: Addr; end: Addr;
  /** where the driver before jumps in */
  front: Addr;
  /** where a seek to a label, or the next disk side, comes in */
  side: Addr | null;
  /** the first driver, which the loader runs once it has loaded the first part; `ownSetup`: the early setup before
   *  it is the demo's own (pefchain -s), not Spindle's */
  first: boolean; ownSetup: boolean;
  prepare: Addr | null; setup: Addr | null; irq: Addr | null; main: Addr | null; fadeout: Addr | null; cleanup: Addr | null;
  /** the next part's prepare, which this driver calls once it has loaded */
  prepareNext: Addr | null;
  condition: SpindleCondition;
  /** it calls the loader in the resident page */
  loads: boolean;
  /** the next driver's front door; how it ends: that driver, the end of the demo, staying, or the next disk side */
  next: Addr | null;
  ends: 'next' | 'stop' | 'stay' | 'flip';
  /** the label it seeks before it jumps back (the script loops, pefchain -L) */
  seek: number | null;
  /** its fadeout leaves a label to seek to (the J tag) */
  jump: boolean;
  /** `|`: it goes on with the part before; `blank`: Pefchain's blank part, `music` the play routine it calls */
  extend: boolean; blank: boolean; music: Addr | null;
  /** in a snapshot: the part that runs (the PC is in its driver, or the IRQ vector points at its interrupt) */
  running: boolean;
}

/** What the deep analysis did (5.17): its rounds and the problems before (a normal analysis) and after. */
export interface DeepReport {
  rounds: number;
  /** problems (log warnings, errors and hints) of the normal analysis and of the deep one */
  before: number;
  after: number;
  /** guesses (code islands, pointer targets, the load address) that tracing showed to lead into problems */
  rejected: number;
  /** calls and jumps not followed: into ROM, through a self-modified operand, past a routine that never returns */
  cuts: number;
  /** conditional branches whose flags the instruction before sets, so one side is never taken */
  branches: number;
  /** sides of branches (and the bytes after JSRs) left out because they ran into a problem when a strong guess (an
   *  interrupt handler code installs, the load address) was traced on trial: the guess is kept without them */
  blamed: number;
  /** the normal analysis's problems the deep one does not have, by why they are gone (8.11e): `SOLVED` ones because
   *  the code is read right, the rest because the deep analysis decided something on a guess */
  gone: Partial<Record<GoneWhy, number>>;
  /** problems the deep analysis has that the normal one does not (it reads code further) */
  added: number;
  /** where it decided: the starts of the guesses it left out, the sides of branches (and bytes after JSRs) it left
   *  out, and the routines it takes to be put in place at run time (a JSR or JMP to a BRK or JAM) */
  decisions: { guesses: Addr[]; sides: Addr[]; runTime: Addr[] };
  ms: number;
}

/**
 * Why a problem of the normal analysis is gone in the deep one. Solved, the code is read right: `flags` (a side of a
 * branch the flags before it never take), `rom` (a call into ROM, not the RAM below), `smc` (a target the code
 * writes, or a BRK or JAM it writes), `noreturn` (the bytes after a call to a routine that never returns), `pointer`
 * (an indirect jump's target found), `port` ($01 followed through the stack). Decided on a guess: `rejected` (a guess
 * left out as data), `kept` (the bytes a tip was about, now read as code), `blamed` (a side left out for a strong
 * guess), `runTime` (a routine taken to be put in place at run time), `chosen` (one of two overlapping readings left
 * out). `other`: none of these explains it.
 */
export type GoneWhy = 'flags' | 'rom' | 'smc' | 'noreturn' | 'pointer' | 'port' | 'rejected' | 'kept' | 'blamed' | 'runTime' | 'chosen' | 'other';
export const SOLVED: ReadonlySet<GoneWhy> = new Set<GoneWhy>(['flags', 'rom', 'smc', 'noreturn', 'pointer', 'port']);

/** An IRQ handler and the raster line it runs at (5.16). */
export interface RasterIrq {
  handler: Addr;
  /** $d012 with bit 7 of $d011 as bit 8 (taken as 0 when $d011 is not written there); null when $d012 is not a constant */
  line: number | null;
  d012: number | null;
  /** what is written to $d011 there: the value when it is a constant, and bit 7 when that is known (`and #$7f`) */
  d011: { value: number | null; bit8: 0 | 1 | null; at: Addr } | null;
  /** the store to $d012 */
  setAt: Addr | null;
  /** the vector ($fffe or $0314) set to the handler and where (its low byte); null when the handler sets its own next line */
  vector: Addr | null;
  installedAt: Addr | null;
  /** the handler whose code does it (a raster chain); null for the main code */
  from: Addr | null;
}

export interface MusicInfo {
  start: Addr;
  end: Addr;
  init: Addr;
  play: Addr;
  sidRegs: number;
  score: number;
  why: string[];
  file: number;
  user?: boolean;
  /** running init and play (5.8, c64/sidrun.ts) played: the SID registers written, the notes started, in how long */
  run?: { regs: number; notes: number; seconds: number };
  /** a snapshot's player that init no longer starts again: it plays on from the snapshot without init, with these
   *  bytes outside the block (the zero page, its other variables) as they were, [address, value] */
  resume?: [Addr, number][];
  /** a sample player (digi, 5.8b): init starts a CIA timer whose interrupt writes samples to the SID; `play` is 0
   *  (nothing is called once a frame), or a frame player's play when its init also starts samples */
  digi?: DigiInfo;
  /** the registers the program gives init, as constants loaded right before it calls init (The Last Ninja's
   *  `ldx #$28 / ldy #$b7 / jsr $b000`: the song's address in X and Y): set only when the player plays with them and
   *  not with the song number alone. They are given init wherever the block plays (in VICE, in DeepSID) */
  initRegs?: InitRegs;
  /** a player with no init of its own (5.8c): the IRQ calls play, and the program starts each song with a routine of
   *  its own somewhere else (Bomb Jack's five, far from the player). `init` is the first song's routine; each song's
   *  `state` is what its routine leaves for play (the bytes it writes that play reads, the SID registers it sets) and
   *  the bytes outside the block play reads, as the program has them. Wherever the block plays, an init put next to it
   *  writes song A's state */
  songs?: MusicSong[];
  /** a player the program calls with a command in A (5.8d): `init` and `play` are that routine, which plays a frame with
   *  `play` in A (X, Y) and starts a song with each of `songs` (Rambo, Ocean 1985: `lda #3 / jsr $8100` starts the
   *  title tune, `lda #0 / jsr $8100` once a frame plays it). Wherever the block plays, routines put next to it call it
   *  so: init with the song's command, play with the frame's */
  commands?: { play: InitRegs; songs: InitRegs[] };
  /** the volume ($d418) the program sets and the player never writes (Rambo's loading tune: its boot sets it before the
   *  tune loads); wherever the block plays, init next to it sets it first */
  volume?: number;
  /** a player that plays with its init and uses bytes outside its block, as the program has them (the run used them
   *  before it wrote them): its song data past the program's own code, a table, a routine of the program's it calls;
   *  [address, value]. Yie Ar Kung-Fu after Sindri: the player at $8070 reads $8d5b-$8d60 and its song at $8f4d-$8f8a,
   *  past the game's code from $82d4. Wherever the block plays, init next to it puts them in place first */
  reads?: [Addr, number][];
}

/** a song of a player whose songs the program's routines start (MusicInfo.songs): the routine, and what it leaves */
export interface MusicSong { at: Addr; state: [Addr, number][] }

/** what A, X and Y hold when init is called (a register left out: the song number in A, 0 in X and Y; in the player
 *  the song number in all three); `at`: the call */
export interface InitRegs { a?: number; x?: number; y?: number; at?: Addr }

/** What the run of a sample player found (5.8b). */
export interface DigiInfo {
  /** CIA 2's timer and the NMI, else CIA 1's and the IRQ */
  nmi: boolean;
  /** samples a second (PAL), and the timer's latch */
  hz: number;
  latch: number;
  /** where the interrupt goes after init (the vector init set, as $01 shows it), and $01 */
  handler: Addr;
  vector: Addr;
  port: number;
  /** the SID registers the samples go to, the different values written, how long it ran (s) */
  regs: Addr[];
  values: number;
  seconds: number;
  /** the bytes outside the block init and the handler read: the samples, the song, a copied handler's source
   *  ([start, end) ranges); they play with the block */
  parts: [Addr, Addr][];
  /** the bytes outside the block init and the handler write ([start, end), from $0200): nothing else may be there */
  wrote: [Addr, Addr][];
  /** init does not return (the program's start goes on into its main loop): the player plays from what init left,
   *  `MusicInfo.resume` (put back in place of init), with this timer started again */
  loop?: true;
  timer?: { cia: 1 | 2; b: boolean; ctl: number };
  /** the program's IRQ that starts the samples (a sequencer there, as Wonderland IV's): installed with init when it
   *  plays; `kernal`: through $0314 */
  irq?: { handler: Addr; kernal: boolean };
}

export interface SpriteRef { n: number; ptr: number; addr: Addr }
export interface VicEvidence {
  banks: Set<number>;
  d018: Set<number>;
  bitmap: boolean;
  multicolor: boolean;
  /** the bits of every constant written to $d01c (sprite multicolour), by sprite number */
  spriteMc?: number;
  sprites: SpriteRef[];
  /** where colour RAM ($d800) is in memory for the tables loops copy to it (a bitmap's colours), lowest first */
  colorRam?: Addr[];
}

export interface GfxCandidate { type: TypeId; start: Addr; size: number; why: string }

export interface LohiTable {
  lo: Addr;
  hi: Addr;
  len: number;
  ptr: boolean;
  dest: Addr;
  code: boolean;
  targets: Addr[];
  part: 'lo' | 'hi';
  partner: Addr;
}

export interface IndirectJump { pc: Addr; ptr: Addr }
export interface ZpVar { name: string; ptr?: boolean; off?: number; user?: boolean }
export interface ImmediateHint { kind: 'lo' | 'hi'; target: Addr }
/** `why` and `plain`: a name the analysis gave a routine from what its code does (spec 8.9b), why, and the address name
 *  it has where the user gives that name to another address ('' none: the label goes) */
export interface LabelInfo { name: string; kind: string; why?: string; plain?: string }

export interface Stats {
  mn: Record<string, number>;
  modes: Record<string, number>;
  illegal: number;
  illegalList: Addr[];
  ins: number;
  bytesByType: Record<number, number>;
  codeBytes: number;
  total: number;
  xrefs: number;
  entries: number;
  labels: number;
  ms: number;
}

/** Plain data (structured-clone safe) so it can cross the worker boundary. */
export interface AnalysisResult {
  S: Settings;
  files: FileInput[];
  mem: Uint8Array;
  owner: Int16Array; // file index owning each byte, -1 = not loaded
  insLen: Uint8Array;
  codeOwner: Int32Array;
  skip: Set<Addr>;
  xrefs: Map<Addr, XRef[]>;
  entryKind: Map<Addr, EntryKind>;
  entry: Addr | null;
  basics: BasicInfo[];
  music: MusicInfo[];
  vic: VicEvidence;
  gfx: GfxCandidate[];
  tm: Uint8Array; // TypeId per byte
  blocks: Block[];
  labels: Map<Addr, LabelInfo>;
  zp: Map<Addr, ZpVar>;
  hints: Map<Addr, ImmediateHint>; // #<label / #>label
  smc: Map<Addr, Addr>;
  offsetOf: Map<Addr, Addr>;
  lohiTabs: Map<Addr, LohiTable>;
  ijumps: IndirectJump[];
  inlineCalls: Set<Addr>;
  log: LogEntry[];
  stats: Stats;
  textPtrs: Map<Addr, TextEncoding>;
  /** memory configuration and VIC bank per instruction; null when `bankTracking` is off */
  mcfg: MemConfigInfo | null;
  /** the fast, IRQ and tape loaders found, and the KERNAL's LOAD (analyze/loaders.ts) */
  loaders: LoaderFinding[];
  /** the IRQ handlers and the raster lines they run at (5.16) */
  raster: RasterIrq[];
  /** timing code (5.4b): branches the code points into a delay by a timer */
  delays: DelaySled[];
  /** Spindle's effect drivers (5.4c), in the order the parts run */
  spindle: SpindleDriver[];
  /** BoozeLoader's calls, the script its code is (5.15b); null without BoozeLoader */
  booze: BoozeScript | null;
  /** Krill's loader's calls, the script its code is (5.15c); null without Krill's loader */
  krill: KrillScript | null;
  /** what the deep analysis did (`Settings.deepAnalysis`); null without it */
  deep: DeepReport | null;
  /** what the project's runs showed (Project.ran) as the analysis took it (spec 8.11j); null without one */
  ran: RanInfo | null;
  /** the relocated blocks (`Project.relocs`) the analysis placed where they run, in the order placed: a block whose
   *  bytes are in another one's run copy comes after it */
  relocs: RelocInfo[];
  /** loops that copy code elsewhere before it runs there, not relocated yet (each a hint in the log) */
  copies: RelocCopy[];
  /** the banks of a cartridge, each analysed as a space of its own and merged into this result, where an address in
   *  the space of index s is s * $10000 + its address (spec 13.9b); missing for one space */
  spaces?: SpaceInfo[];
  /** the analysis of each space (render and verify use them; not sent to the window) */
  parts?: AnalysisResult[];
}

/** What the analysis took from the project's runs (Project.ran, spec 8.11j). */
export interface RanInfo {
  /** the runs it is from, as words ("Sindri's run of x.prg and the debugger's run (the whole C64)") */
  who: string;
  /** per address: RAN_START, an instruction start a run ran that the analysis traced from; RAN_READ, a byte the runs
   *  only read, which no code path and no guess takes */
  at: Uint8Array;
  /** the starts taken, and those left out: their byte is not the opcode that ran any more (a patch, another file) or
   *  the user's data is there */
  starts: number;
  left: number;
  /** the bytes only read that are loaded */
  read: number;
  /** the starts that nothing traced leads to (entry kind `ran`), and the instructions the analysis has where a
   *  run ran them */
  roots: Addr[];
  ran: number;
}
/** RanInfo.at: an instruction start a run ran, and a byte the runs only read */
export const RAN_START = 1, RAN_READ = 2;

/** A relocated block as placed (8.1b): `file` holds its bytes at `start`, and a copy of them is at `to` */
export interface RelocInfo extends Reloc { file: number }

/** A loop that copies code to where nothing is loaded, which the code then jumps or calls into (8.1b): the relocation
 *  that reads it there. `loop`: where the loop starts; `at`: the store of the copy; `jump`: the jump or call into it.
 *  `over`: the file has bytes of its own where it goes, which are not what runs there (they start no routine where the
 *  jump goes in: a program saved after it ran keeps the screen it showed there); relocated, they become junk. */
export interface RelocCopy extends Reloc { loop: Addr; at: Addr; jump: Addr; over?: boolean }

/** A space of a merged analysis (spec 13.9b): a bank of the cartridge and the project files in it */
export interface SpaceInfo {
  /** its index: addresses in it are space * $10000 + their address */
  space: number;
  /** the cartridge's bank */
  bank: number;
  /** the project files in it, by their index */
  files: number[];
  /** the memory map it runs with */
  cart: CartMode;
  /** where it starts (its cold start or reset; a bank address), null without one */
  entry: Addr | null;
}

export type LoaderId = 'spindle' | 'krill' | 'bitfire' | 'sparkle' | 'boozeloader' | 'pirateslayer' | 'interplay' | 'chessmaster' | 'kwiksector' | 'sublogic' | 'escapeloader' | 'speedrumbler' | 'gma' | 'magneticscrolls' | 'livesay' | 'infocom' | 'pickell' | 'magicbytes' | 'datadup' | 'westwood' | 'stackboot' | 'fload' | 'paraprotect' | 'diskspeed' | 'usgold-protection' | 'oceandisk' | 'softwareturbo' | 'covert' | 'dloc' | 'turbodisk' | 'mindscape' | 'ssi' | 'kwikload' | 'ar-fastload' | 'ar-warp' | 'ar-tape' | 'ar-turbotape' | 'novaload' | 'freeload' | 'usgold' | 'megasave' | 'melbourne' | 'cyberload' | 'interceptor' | 'microload' | 'mastertronic' | 'burner' | 'ocean' | 'firebird' | 'tapetool' | 'ss-turbo' | 'ss-copier' | 'freezer-split' | 'fastloader' | 'tape' | 'kernal';
/** part of a loader: the code on the C64 that receives the data (resident), the code that runs in the drive, the drive
 *  commands that upload and start it, the code that sends them, a tape loader's code, a KERNAL LOAD call, or its name */
export interface LoaderPart {
  start: Addr; end: Addr; role: 'resident' | 'drivecode' | 'command' | 'install' | 'tape' | 'kernal' | 'text'; what: string;
  /** in a snapshot's zero page or stack, which the project does not open (only the snapshot holds it) */
  outside?: boolean;
  /** not one with the part of the same kind that ends where it starts (drive code for another address) */
  apart?: boolean;
}
export interface LoaderFinding {
  id: LoaderId; name: string;
  /** 'match': its own code (or name) was found; 'likely': what loaders do was found */
  sure: 'match' | 'likely';
  /** how it works, in a few words */
  how: string;
  parts: LoaderPart[];
}

/** Result of following $01 and the VIC bank along the traced code (masks, see c64/memconfig). */
export interface MemConfigInfo {
  /** possible $01 configurations (bit c: $01 & 7 may be c) on entry to each instruction; 0 = not code */
  port: Uint8Array;
  /** possible VIC banks (bit b: bank b) on entry to each instruction */
  vic: Uint8Array;
  /** instructions that change $01 or the VIC bank: the masks right after them */
  changes: Map<Addr, { port?: number; vic?: number; via: '$01' | '$dd00' | '$dd02' }>;
  /** where the user set the state (BankZone), per address: 0 = detected */
  forcedPort: Uint8Array;
  forcedVic: Uint8Array;
  /** the memory map of the cartridge the files are chips of ('none': no cartridge) */
  cart: CartMode;
}

/* ---------- symbols ---------- */
export interface SymbolRef {
  name: string;
  desc: string;
  cat: string;
  addr: Addr;
  size?: number;
  call?: boolean;
}
export interface HwSymbol extends SymbolRef { size: number; call: boolean }
export interface SymbolRegion { name: string; start: Addr; size: number; desc: string; cat: string; grid: boolean }
export interface HwMatch { sym: SymbolRef; off: number; text: string; mirror?: boolean }

/* ---------- line model ---------- */
export type TokenKind = 'lbl' | 'hw' | 'kw' | 'num' | 'str' | 'dir' | 'def' | 'p';
export interface Token {
  t: TokenKind;
  s: string;
  to?: Addr;
  sym?: SymbolRef;
  /** true on references to zero-page variables, the address on `.label` definitions */
  zp?: boolean | number;
}

export type ForcedMode = '' | '.abs' | '.zp';

export type Line =
  /** `preview`: listing only, the block is shown as code (RenderOptions.dataAsCode) */
  | { k: 'hdr'; a: Addr; blk: number; type: TypeId; text: string; preview?: boolean; excluded?: boolean; binary?: string }
  | { k: 'lbl'; a: Addr; name: string }
  | { k: 'ins'; a: Addr; n: number; mn: string; ext: ForcedMode; tok: Token[]; cmt: string; ill?: boolean; userCmt?: boolean; preview?: boolean; delay?: boolean }
  | { k: 'dat'; a: Addr; n: number; dir: '.byte' | '.word' | '.text'; tok: Token[]; cmt: string; mn?: string; ill?: boolean; userCmt?: boolean; preview?: boolean }
  /** `reloc`: the `.pseudopc … {` line of a relocated block (`open`: it holds the block's loaded bytes) and its `}`
   *  (`close`); where a block relocated from inside it comes, the `}` that pauses it and the `.pseudopc` it goes on with;
   *  `basic`: its comment is the BASIC line it writes (BasicUpstart2) */
  | { k: 'dir'; a: Addr; n: number; tok: Token[]; cmt?: string; zp?: Addr; userCmt?: boolean; head?: HeadPart; reloc?: 'open' | 'close' | 'pause' | 'resume'; basic?: boolean }
  /** `raw`: written as it is (the lines of a block comment); `note`: part of a user Note; `zp`: the note is on the
   *  zero-page variable at this address (its `.label` line in the file head, whose `a` is the file's load address);
   *  `blockCmt`: part of the comment the user gave the block starting at `a` (Project.blockComments), under its header;
   *  `mark`: a mark the analysis made (where a loader part starts or ends); `reloc`: where a relocated block ends when
   *  its .pseudopc was paused for one relocated from inside it, and not opened again; `basic`: a line of a BASIC
   *  program as LIST shows it, above the bytes of that line (`a`: where the line starts) */
  | { k: 'cmt'; a: Addr; text: string; raw?: boolean; note?: boolean; zp?: Addr; blockCmt?: boolean; mark?: boolean; head?: HeadPart; reloc?: 'close'; basic?: boolean }
  /** `user`: one of the empty lines the user inserted above this address (Project.blanks); `under`: one of those under
   *  its comment line or block (Note.below) */
  | { k: 'blank'; a: Addr; head?: HeadPart; user?: boolean; under?: boolean };

/** What a line of a file's head is (render): its title, a loader's or the excluded blocks' notes (`mark`), the
 *  hardware include, the hardware, zero-page and other files' names, other banks' names and the music. All banks in one
 *  source (13.9c) keep the marks, the other banks' names and the music in each bank and define the rest once. */
export type HeadPart = 'title' | 'mark' | 'gap' | 'import' | 'hw' | 'pet' | 'zp' | 'ext' | 'foreign' | 'music';

/** Listing-only separator between the files of a multi-file project. */
export interface FileLine { k: 'file'; a: Addr; text: string; fi: number }
/**
 * Listing only: graphics drawn as they look, in place of their .byte rows. Its `n` bytes from `a` are items of `unit`
 * bytes (a character or a bitmap cell 8, a sprite 64), laid out `cols` to a row from column `col`, of the block that
 * starts at `blk`; `mc`: drawn multicolour. The picture takes `rows` rows of the listing: the lines after it with
 * `pad` (and no bytes) are its room. `cmt`: the comments of the .byte rows it stands for, which the user gave the
 * addresses `cmtAt` (Project.comments); `names`: the labels of its sprites, written under them instead of on lines of
 * their own.
 */
export interface GfxLine { k: 'gfx'; a: Addr; n: number; kind: 'sprite' | 'chars' | 'bitmap'; unit: number; col: number; cols: number; rows: number; blk: Addr; mc: boolean; colors?: { bg: number; fg: number; mc1: number; mc2: number }; cmt?: string; cmtAt?: Addr[]; names?: { a: Addr; name: string }[]; pad?: boolean }
/**
 * Listing only: a graph of the values of the data block that starts at `a` (`blk`, the block's index), in the room
 * under its header (spec 10, Grafer av data). It holds no bytes of its own (the block's lines under it do): it takes
 * `rows` rows of the listing, the lines after it with `pad` are its room.
 */
export interface GraphLine { k: 'graph'; a: Addr; blk: number; rows: number; pad?: boolean; colours?: ColourRows }
/**
 * A colour table's picture in the listing (a GraphLine with `colours`, spec 10, Färgtabeller i listningen): its bytes
 * as the C64's colours, a row of cells for each of its lines (`rows`: each line's first byte and how many), `cell`
 * pixels wide and `rowH` high; `high`: the colours are in the high nibbles (every low nibble 0, a high one not).
 */
export interface ColourRows { rows: { a: Addr; n: number }[]; cell: number; rowH: number; high: boolean }
export type ListingLine = Line | FileLine | GfxLine | GraphLine;

/** `why`, `plain`: as LabelInfo's, for a name from what a routine's code does (spec 8.9b) */
export interface RenderLabel { name: string; kind: string; user: boolean; why?: string; plain?: string }
export interface RenderProblem { lvl: 'err'; msg: string; addr: Addr | undefined }

export interface RenderResult {
  lines: ListingLine[];
  files: Record<string, string | Uint8Array>;
  fileLines: Record<string, Line[]>;
  labels: Map<Addr, RenderLabel>;
  zp: Map<Addr, ZpVar>;
  fileNames: string[];
  problems: RenderProblem[];
  usedHw: Set<Addr>;
  /** blocks left out of the build (project.excluded): their bytes are not in the output, `name` is the #if symbol; and
   *  the junk in each file (project.junk, `junk` set, no name), which the source does not have at all */
  excluded: ExcludedRange[];
  /** the render of each space of a merged analysis (spec 13.9b; verify uses them, not sent to the window) */
  parts?: RenderResult[];
  /** the source to show first when it is not the first file's: a cartridge's banks in one source (13.9c) */
  main?: string;
  /** the assembler the files are written for (Settings.assembler; missing: Kick Assembler) */
  assembler?: AssemblerId;
  /** the view offsets the listing (`lines`, `labels`) shows (spec 10.4): those of RenderOptions.viewOffsets whose bytes
   *  can be shown. The files, fileLines and problems never see them */
  viewOffsets?: ViewOffset[];
  /** the labels the files have where the listing's (`labels`) differ: with view offsets, whose bytes the listing names
   *  where they are shown (spec 10.4). Missing: the same as `labels` */
  fileLabels?: Map<Addr, RenderLabel>;
}

export interface ExcludedRange { start: Addr; end: Addr; file: number; name: string; junk?: boolean }

/** Bytes the user called junk (spec 11.7): `start`..`end`, end excluded. */
export interface JunkArea { start: Addr; end: Addr }

/** Memory whose access stops Mimir's own debugger (spec 13.2c): the bytes `start`..`end` (end excluded), when an
 *  instruction is about to write one of them (`write`: a store, or a read-modify-write as INC), or to read or write
 *  one (`access`). */
/** a byte a cheat writes: `was` is the byte of the code it replaces (the cheat is written only where that is, and
 *  taken away by writing it back); without it the byte is held at the value while the cheat is on (a freeze) */
export interface CheatPoke { at: Addr; value: number; was?: number }

/** A cheat of the project: its name, the bytes it writes, and whether it is switched off. `how`: what it does, in
 *  words (the recipe it was made by). */
export interface Cheat { id: string; name: string; pokes: CheatPoke[]; off?: boolean; how?: string }

/**
 * A watchpoint (spec 13.2c, 13.2f): memory Mimir's debugger watches, a byte or a range (`end` excluded), and what of it
 * stops the run. `on`: 'write' (before an instruction writes it), 'read' (before one reads it), 'access' (either),
 * 'change' (after an instruction that left another value in it), 'none' (never: it is watched only, its value and its
 * last write shown). `when`: an expression that must hold (break-cond.ts, with `value`, `old` and `addr`); `every`:
 * every n-th time only. With a condition, a write stops after its instruction: the value is not known before.
 */
export interface AccessStop { start: Addr; end: Addr; on: 'write' | 'access' | 'read' | 'change' | 'none'; when?: string; every?: number }

/**
 * A square of the C64's screen that is watched (spec 13.2g, screen-watch.ts): the 8 × 8 pixels of the picture from
 * `x`, `y` on (the picture the whole C64's VIC draws, 384 × 272 with its borders: a character of a screen with no
 * scroll is at 32 + 8 × its column, 35 + 8 × its row). `on`: what of it stops the run. 'write': after the instruction
 * that changes a byte the picture in it is drawn from (the screen's byte, its colour, the character's picture, the
 * bitmap), and as a frame ends when the picture changed with none of them written; 'drawn': as the frame ends in which
 * the picture in it changed; 'none': never (it is watched only).
 */
export interface ScreenStop { x: number; y: number; on: 'write' | 'drawn' | 'none' }

/** A view offset (spec 10.4): the bytes loaded at `start`..`end` (end excluded) are shown at `to` in the listing, with
 *  the addresses and labels they would have there, and references to `to`.. go to them. Nothing else sees it. */
export interface ViewOffset { start: Addr; end: Addr; to: Addr }

/* ---------- verification ---------- */
export type Vfs = Record<string, string | Uint8Array>;
export interface AsmError { msg: string; file: string; line: number }
export interface AsmBlock { start: Addr; name: string; end: Addr }
/** bytes a `.pseudopc` (`.logical`) block put at `at` … `at + len - 1` to run at `run` … `run + len - 1` */
export interface AsmMoved { at: number; run: number; len: number }

export interface AssembleResult {
  /** the values the top level's `.var`s have at the end of the last pass (Kick Assembler; 64tass keeps its constants
   *  among `symbols`): what Mimir's own directives in a script read them from (script-actions.ts) */
  vars?: Map<string, unknown>;
  mem: Uint8Array;
  written: Uint8Array;
  min: number;
  max: number;
  errors: AsmError[];
  prg: Uint8Array | null;
  blocks: AsmBlock[];
  symbols: Map<string, unknown>;
  /** what `.print` printed in the final pass, in order */
  prints: string[];
  /** where the first byte of the code went (in the order of the code, not of memory); -1: it has none */
  first: number;
  /** the names from outside the code (AssembleOptions.names) it used, each with the first line that uses it */
  external: Map<string, number>;
  /** the line of the entry file each byte comes from (0: none, or another file) */
  lines: Int32Array;
  /** 1 where a statement's bytes start (an instruction's first byte), in the entry file */
  starts: Uint8Array;
  /** 1 at an instruction's first byte (not a data directive's), in the entry file */
  ops: Uint8Array;
  /** (64tass) the program counter at each line of the entry file the final pass assembled, and where it ended */
  linePcs?: Map<number, number>;
  endPc?: number;
  /** (AssembleOptions.allFiles) whose line each byte's `lines` is: an index into `fileNames` + 1 (0: no line); `lines`,
   *  `starts` and `ops` then cover every file the code imports */
  fileOf?: Uint16Array;
  fileNames?: string[];
  /** (allFiles) a byte a macro (a pseudo command, 64tass's .macro or .function) wrote: `lines` and `fileOf` say the line
   *  that calls it (the outermost call), these the line of its body that wrote it (`macroFileOf` as `fileOf` counts
   *  files, 0: no macro wrote it) and the innermost macro (`macroNames[macroOf[a] - 1]`, `Name()` for a Kick Assembler
   *  macro); missing when no macro wrote a byte */
  macroLines?: Int32Array;
  macroFileOf?: Uint16Array;
  macroOf?: Uint16Array;
  macroNames?: string[];
  /** (allFiles) the bytes a `.pseudopc` block (64tass: `.logical`) put at one address to run at another (code sent
   *  to a 1541 drive, code copied to its place): runs of them, each `len` bytes from `at` in memory that run at `run`
   *  on; missing when there are none */
  moved?: AsmMoved[];
  /** what is not an error but likely a mistake (Kick Assembler: a segment with bytes that no file has) */
  warnings?: AsmError[];
  /** (Kick Assembler's segments) the files the build writes besides <main>.prg (.file, outPrg, outBin), and the one the
   *  program (`mem`, `written`, `prg`) is: <main>.prg from the Default segment, else the first PRG of those (null: none) */
  files?: { name: string; type: 'prg' | 'bin' | 'd64'; segments: string[]; bytes: Uint8Array | null }[];
  programFile?: string | null;
  /** (64tass) the processors other than the 6502 the code is written for (.cpu "65816", the command line's --m65816) */
  cpus?: string[];
  /** the SIDs besides the one at $d400 that the .sid files it takes in (LoadSid, .import binary, 64tass's .binary) are
   *  for, as their headers say; missing: none (c64/program-sids.ts) */
  sids?: number[];
}
export interface VerifyDiff { addr: number; msg?: string; exp?: number; got?: number | null }
export interface FileVerifyResult {
  file: string;
  path: string;
  ok: boolean;
  same: number;
  total: number;
  diffs: VerifyDiff[];
  errors: AsmError[];
  prg: Uint8Array | null;
  blocks: AsmBlock[];
  /** bytes of blocks left out of the build: not compared (`total` counts only the compared bytes) */
  excluded: number;
}
export interface VerifyResult { ok: boolean; results: FileVerifyResult[] }

/** A diagnostic reported by the real Kick Assembler (parsed from its output). */
export interface KickProblem {
  severity: 'error' | 'warning';
  file: string;
  line: number;
  column: number;
  message: string;
}
