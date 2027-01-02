/* =====================================================================
 * IPC contract (spec 13.4). This is the exhaustive allowlist: the main
 * process registers exactly these channels and the preload exposes
 * exactly these functions as `window.kr`.
 * ===================================================================== */
import type { ContainerKind, UltimateDiskType, UltimateDrive, UltimateFail, UltimateFound, UltimateInfo, UltimateInputEvent, UltimateInputState, UltimateMachine, UltimateMountMode, UltimateStart } from '@mimir/core';
import type { AsmDataAs, AssemblerId, Cartridge, ConvFormat, CodeLibItem, CodeLibKind, DebugInfo, ExomizerReport, FilesLook, KickProblem, LibraryColors, LibraryEntry, LibraryItem, LibraryKind, LibraryPlaylist, LoadedFile, PackCheck, PackEffort, PackFormat, PackPrefs, PackTried, PictureFormat, Project, Roms, StartIo, ToolchainSettings } from '@mimir/core';
import type { McpCallEvent, McpCancelEvent, McpResultRequest, McpStatus } from './mcp';
import type { PickerAnswerRequest, PickerAskEvent } from './picker';
import type { TermDataEvent, TermExitEvent, TermResizeRequest, TermStartRequest, TermStartResult, TermStopRequest, TermWriteRequest } from './terminal';

export const CHANNELS = {
  projectOpen: 'project:open',
  projectSave: 'project:save',
  projectStart: 'project:start',
  projectAsked: 'project:asked',
  projectRename: 'project:rename',
  projectCreate: 'project:create',
  projectParent: 'project:parent',
  projectUnsaved: 'project:unsaved',
  projectReveal: 'project:reveal',
  projectForget: 'project:forget',
  prgOpen: 'prg:open',
  diskOpen: 'disk:open',
  tapeOpen: 'tape:open',
  mediaRestore: 'media:restore',
  fileSmart: 'file:smart',
  exportWrite: 'export:write',
  toolchainBuild: 'toolchain:build',
  toolchainRun: 'toolchain:run',
  terminalOpen: 'terminal:open',
  editorOpen: 'editor:open',
  asmPick: 'asm:pick',
  editorFind: 'editor:find',
  toolchainUnpack: 'toolchain:unpack',
  toolchainIdentify: 'toolchain:identify',
  toolchainRoms: 'toolchain:roms',
  toolchainPack: 'toolchain:pack',
  fileSave: 'file:save',
  fileSaveMore: 'file:save-more',
  filePick: 'file:pick',
  guidePdf: 'guide:pdf',
  viceAttach: 'vice:attach',
  viceCommand: 'vice:command',
  viceQuicksave: 'vice:quicksave',
  viceQuicksaveInfo: 'vice:quicksave-info',
  viceQuicksaves: 'vice:quicksaves',
  viceQuicksaveOpen: 'vice:quicksave-open',
  viceQuicksaveRename: 'vice:quicksave-rename',
  viceQuicksaveSave: 'vice:quicksave-save',
  viceQuicksaveFavourite: 'vice:quicksave-favourite',
  viceCharRom: 'vice:chargen',
  deepSidPlay: 'deepsid:play',
  ultimate: 'ultimate:call',
  ultimateStream: 'ultimate:stream',
  files: 'files:call',
  filesProgress: 'files:progress',
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  settingsLocate: 'settings:locate',
  windowClose: 'window:close',
  mcpStatus: 'mcp:status',
  mcpNewKey: 'mcp:new-key',
  mcpResult: 'mcp:result',
  termStart: 'term:start',
  termWrite: 'term:write',
  termResize: 'term:resize',
  termStop: 'term:stop',
  gitVersion: 'git:version',
  gitStatus: 'git:status',
  gitInit: 'git:init',
  gitStage: 'git:stage',
  gitUnstage: 'git:unstage',
  gitCommit: 'git:commit',
  gitPush: 'git:push',
  gitRemote: 'git:remote',
  gitDiff: 'git:diff',
  gitCompare: 'git:compare',
  libraryList: 'library:list',
  libraryAdd: 'library:add',
  libraryImport: 'library:import',
  libraryUpdate: 'library:update',
  libraryRemove: 'library:remove',
  libraryPlaylists: 'library:playlists',
  libraryReveal: 'library:reveal',
  libraryPick: 'library:pick',
  scriptsList: 'scripts:list',
  scriptsSave: 'scripts:save',
  scriptsRemove: 'scripts:remove',
  scriptsReveal: 'scripts:reveal',
  codelibList: 'codelib:list',
  codelibSave: 'codelib:save',
  codelibRemove: 'codelib:remove',
  codelibReveal: 'codelib:reveal',
  codelibImport: 'codelib:import',
  codelibExport: 'codelib:export',
  assemblerStart: 'assembler:start',
  assemblerOpen: 'assembler:open',
  assemblerCreate: 'assembler:create',
  assemblerForget: 'assembler:forget',
  assemblerClose: 'assembler:close',
  assemblerList: 'assembler:list',
  assemblerRead: 'assembler:read',
  assemblerReadOutside: 'assembler:readOutside',
  assemblerWrite: 'assembler:write',
  assemblerChange: 'assembler:change',
  assemblerReveal: 'assembler:reveal',
  assemblerPickData: 'assembler:pickData',
  assemblerPickImport: 'assembler:pickImport',
  /** the files Mimir's own picker gave (or Windows' dialog asked for in its place), spec 13.5v */
  pickerAnswer: 'picker:answer',
  /** main -> renderer */
  fsChanged: 'fs:changed',
  viceQuicksaved: 'vice:quicksaved',
  /** a project file was double-clicked while Mimir runs: `projectAsked` gives it */
  projectAsk: 'project:ask',
  windowClosing: 'window:closing',
  mcpCall: 'mcp:call',
  mcpCancel: 'mcp:cancel',
  termData: 'term:data',
  termExit: 'term:exit',
  /** files to pick in Mimir's own picker */
  pickerAsk: 'picker:ask',
} as const;

export type InvokeChannel = Exclude<(typeof CHANNELS)[keyof typeof CHANNELS], 'fs:changed' | 'vice:quicksaved' | 'project:ask' | 'window:closing' | 'ultimate:stream' | 'files:progress' | 'mcp:call' | 'mcp:cancel' | 'term:data' | 'term:exit' | 'picker:ask'>;

/** The page's answer when its window is to close (electron/main/closing.ts): `close`, it closes now; else it waits
 *  (the page asks the user, and answers again) */
export interface WindowCloseRequest { close: boolean }

/** `path` given: open it (in a folder opened in this session, or a project opened before); otherwise the main process
 *  shows a file dialog. The project's folder is where what Mimir writes for it goes from then on. */
export interface ProjectOpenRequest { path?: string }
export interface ProjectOpenResult { path: string; project: Project; home: ProjectHome }

/** A project: its name, its folder and its project file (`<name>.mimir` in the folder) */
export interface ProjectHome { name: string; dir: string; file: string }
/** a project opened before; `exists`: its project file is still there; `asm`: an Assembler project (spec 10.7); `tracker`: a
 *  SidTracker project (spec 10.11) */
export interface RecentProject extends ProjectHome { opened: number; exists: boolean; asm: boolean; tracker: boolean }
/** What the start screen offers. */
export interface ProjectStartInfo {
  /** what was worked on last: a project, or work without one (kept by the window) */
  last: { kind: 'project'; home: ProjectHome; exists: boolean; asm: boolean; tracker: boolean } | { kind: 'unsaved' } | null;
  /** what was chosen earlier in this run of the app (the window was reloaded): it goes on with that */
  resume: { kind: 'project'; home: ProjectHome } | { kind: 'unsaved' } | null;
  /** the projects opened last, the newest first */
  recent: RecentProject[];
  /** where a new project's folder goes unless another is chosen */
  parent: string;
}
/**
 * A new project: the folder `<parent>/<name>` with `project` saved in it as `<name>.mimir`. `parent` is the one
 * the start info gave or one picked with project:parent. `gather`: the work done without a project that moves into it,
 * the folder of the last export (copied to source/), of the last build (build/) and the packed file (packed/).
 */
/** `git`: a git repository is made in the new folder too (git:init), with Mimir's .gitignore and .gitattributes */
export interface ProjectCreateRequest { name: string; parent: string; project: Project; gather?: { exportDir?: string; buildDir?: string; packed?: string }; git?: boolean }
/** `moved`: where the gathered work is now; `git`: how making the repository went, when it was asked for */
export interface ProjectCreateResult { home: ProjectHome; moved: { source?: string; build?: string; packed?: string }; git?: GitInitOutcome }
export interface ProjectParentResult { dir: string }

/** `path` omitted (or not previously used in this session): the main process shows a save dialog. */
export interface ProjectSaveRequest { project: Project; path?: string }
export interface ProjectSaveResult { path: string }

/** `paths` given: read them (they must lie in folders the user picked); otherwise a file dialog. */
/** `zeroPage`: VICE snapshots open from $0002 (zero page and stack included) instead of $0200 */
/** `kind`: what the dialog asks for (the File menu's choices): PRGs, a cartridge or a VICE snapshot; omitted, any of them */
/** what the dialog asks for: PRGs, a cartridge, a snapshot, or PRGs to add to the project */
export type PrgOpenKind = 'prg' | 'crt' | 'vsf' | 'add';
export interface PrgOpenRequest { paths?: string[]; zeroPage?: boolean; kind?: PrgOpenKind }
/** an opened PRG; a VICE snapshot also gives the entry points it holds, its program start and what it is; a chip of a
 *  cartridge (`chip`) the image it is from (the same object for every chip of it); `path`: the file it was read from */
export type OpenedPrg = LoadedFile & { entries?: number[]; snapshot?: string; start?: number; cart?: Cartridge; path?: string };

/** A .d64 or .g64 disk image to mount. `path` given: read it (in a folder the user picked); otherwise a file dialog,
 *  where several can be picked: they are mounted together, one in the drive and the others ready to go in when a game
 *  or a demo asks for them. `add`: they go beside the disks mounted already (the dialog's title says so). */
/** `autorun`: the picker offers Auto Run (the window runs the disk once it is mounted, when the result has `run`) */
export interface DiskOpenRequest { path?: string; add?: boolean; autorun?: boolean }
/** `sides`: the disks that go after it, read, in order: the others picked with it (core's releaseOrder), or, with one
 *  picked to mount (not `add`), the release's next disks or sides in its folder (core's nextSides: Mathematical_SideA's
 *  Mathematical_SideB); Sindri turns to them when the program asks for them */
export interface DiskOpenResult { path: string; name: string; bytes: Uint8Array; sides: DiskSide[]; run?: boolean }
/** a disk image (or a tape image) mounted with another: its file name, where it was read from, and its bytes */
export interface DiskSide { name: string; bytes: Uint8Array; path?: string }
/** A .tap tape image (or a .t64 tape archive) to put in the datasette, as disk:open does it for a disk: several can be
 *  picked, `add` puts them beside the tapes there already. */
export interface TapeOpenRequest { path?: string; add?: boolean }
/** `more`: the other tapes picked with it, in order (core's releaseOrder: side A before side B) */
export interface TapeOpenResult { path: string; name: string; bytes: Uint8Array; more?: DiskSide[] }

/** The images a project had mounted (core's ProjectMedia), to be read again as the project opens (spec 13.5t): the paths of
 *  the disk images and of the tape images, in the order they were mounted. No dialog: only images the user mounted
 *  from a dialog before (on this computer) are read. */
export interface MediaRestoreRequest { disks?: string[]; tapes?: string[] }
/** an image read again (`bytes`), or why it was not (`error`, a sentence that starts with its name) */
export interface MediaRestored { path: string; name: string; bytes?: Uint8Array; error?: string }
/** (each list as asked for, in its order) */
export interface MediaRestoreResult { disks: MediaRestored[]; tapes: MediaRestored[] }

/** Smart attach: a dialog for every kind of file Mimir opens (shared/smart-attach.ts says what each is opened as).
 *  `zeroPage` as for prg:open; `autorun` as for disk:open. */
export interface SmartAttachRequest { zeroPage?: boolean; autorun?: boolean }
/** What was picked, read: PRGs, snapshots and cartridges as prg:open gives them, a disk image as disk:open does (a tape
 *  image as tape:open does), the path of a project to open with project:open, and a Kick Assembler source as asm:pick
 *  gives it (its folder open in this session), for Brokkr to pack. `left`: files not opened, and why; `problems`: files
 *  that could not be read. */
export interface SmartAttachResult {
  files: OpenedPrg[];
  disk: DiskOpenResult | null;
  tape: TapeOpenResult | null;
  project: string | null;
  asm: AsmPickResult | null;
  left: { name: string; why: string }[];
  problems: { name: string; message: string }[];
  /** Auto Run was picked: the disk is run once it is mounted */
  run?: boolean;
}

/**
 * Where to write: `dir` (a folder the user picked earlier in this session), `target: 'pick'` (ask
 * with a folder dialog), `target: 'temp'` (a fresh build folder under the OS temp dir), `target: 'project'` (the
 * project's source folder) or `target: 'build'` (the project's build folder; without a project a fresh one in temp).
 * File keys are relative paths; absolute paths and `..` are rejected.
 */
export interface ExportWriteRequest {
  dir?: string;
  /** `project`: the project's source folder; `home`: the project's own folder (Export files to project writes a disk's
   *  sources in a folder there, `files` named with it) */
  target?: 'pick' | 'temp' | 'project' | 'home' | 'build';
  /** used to name the folder for `target: 'temp'` */
  name?: string;
  files: Record<string, string | Uint8Array>;
}
export interface ExportWriteResult { dir: string; written: string[] }

/** A Kick Assembler source picked in a dialog: its path, its folder (open in this session: it can be built there) and
 *  its file name, the entry to build. */
/** `assembler`: the one the source is likely written for (guessAssembler on its text); the user can pick the other */
export interface AsmPickResult { path: string; dir: string; entry: string; assembler?: AssemblerId }

/** Assemble each entry (an .asm file in `dir`) with KickAss.jar or 64tass from the settings. */
/** `assembler`: the one the sources are written for (Settings.assembler; missing: Kick Assembler) */
/** `args`: more arguments for the assembler, after the toolchain's own (an Assembler project's, spec 10.7) */
export interface BuildRequest { dir: string; entries: string[]; assembler?: AssemblerId; args?: string[] }
export interface BuildOutput {
  entry: string;
  ok: boolean;
  prg: Uint8Array | null;
  prgPath: string;
  vsPath: string | null;
  problems: KickProblem[];
}
export interface BuildResult {
  ok: boolean;
  /** console output of all runs */
  stdout: string;
  problems: KickProblem[];
  /** output of the first entry (spec 13.4) */
  prg?: Uint8Array;
  outputs: BuildOutput[];
  /** the exact argv of every run */
  commands: string[][];
  ms: number;
}

/** Start x64sc with the PRG (and VICE labels) from a build. */
/**
 * `start`: run with `sys <start>` after loading instead of autostarting (the program start set by the user).
 * `disk`: a .d64 or .g64 image (a copy of the mounted disk in a build folder) to put in drive 8.
 * `tape`: a .tap or .t64 image (a copy of the tape in the datasette) to put in VICE's datasette.
 */
/** `cart`: `prgPath` is a cartridge image (.crt), which VICE attaches (-cartcrt) and starts at reset; a `prgPath` that is
 *  a .tap or .t64 is autostarted (VICE loads its first file from it) */
/** `port`: with a start, $01 as the program starts there (Sindri saw another than $37 there) */
/** `debugger`: in the debugger Settings → Toolchain names (Build & Run in a debugger, Shift+F5), instead of VICE */
/** `debug`: for a debugger, the sources with the bytes their lines made, the breakpoints and the watches (a PRG only) */
export interface RunRequest { prgPath: string; labelsPath?: string; start?: number; port?: number; /** the I/O the program starts in (Project.entryIo) */ io?: StartIo; disk?: string; tape?: string; cart?: boolean; debugger?: boolean; debug?: DebugInfo; /** the SIDs its music is for besides the one at $d400: VICE's C64 has them */ sids?: number[] }
/** `via`: RUN, `sys <start>`, (a program over BASIC's work area $0002-$03ff) loaded and started from the monitor, or a
 *  cartridge attached; in a debugger also `load` (LOAD from the disk or the tape, then RUN). A debugger's run also
 *  says which one (`debugger`), its command line, what its start code types, where that code is, and `notes`: what is
 *  not as in VICE */
export interface RunResult {
  pid: number;
  via: 'run' | 'sys' | 'monitor' | 'cart' | 'load' | 'snapshot';
  /** a snapshot restarted in a debugger: the file written for it, and the C64 model the debugger must be set to */
  snapshot?: { path: string; model: string; disk: boolean };
  debugger?: string;
  argv?: string[];
  typed?: string;
  code?: { start: number; end: number } | null;
  carried?: boolean;
  notes?: string[];
  /** the debug info written for the debugger: how many source lines, breakpoints and watches it has */
  debugInfo?: { path: string; sources: string; lines: number; breakpoints: number; watches: number };
  /** the program was passed to a debugger that was already running (its window is used again) */
  reused?: boolean;
  /** (VICE) the SIDs its C64 was given besides the one at $d400 (missing: those VICE's own settings have) */
  sids?: number[];
}

/**
 * A terminal window (VICE on PATH, `kickass` defined) in `dir`: a folder opened in this session (the export or
 * project folder). Without one it opens in the project's source folder (or the project's folder before an export),
 * and without a project where the last dialog picked something, or in the home folder.
 */
export interface TerminalOpenRequest { dir?: string }
export interface TerminalOpenResult { dir: string }

/**
 * The export in the external editor (the one in the settings, else the first found of Sublime Text and Visual Studio
 * Code): its folder, with `file` (its first source, a plain .asm name) open in it. `dir`: a folder opened in this
 * session (the last export); without one the project's source folder.
 */
export interface EditorOpenRequest { dir?: string; file: string }
/** `opened` false: `file` is not in that folder (nothing is exported there yet, or there is no project) and no editor
 *  was started */
export type EditorOpenResult = { opened: true; dir: string; file: string; editor: string } | { opened: false; dir: string | null };
export interface EditorInfo { name: string; path: string }
/** Sublime Text and Visual Studio Code where they are installed, and the editor the export opens in (null: none is set
 *  and none was found) */
export interface EditorFindResult { current: EditorInfo | null; found: EditorInfo[] }

/**
 * Unpack a packed PRG (load address first) with the external unpacker of the toolchain settings (unp64; when none
 * is set, the renderer runs Sindri itself). It runs on a copy in a build folder of its own; `prg` is the file it wrote, `entry` the start address it reported.
 */
export interface UnpackRequest { name: string; prg: Uint8Array }
export interface UnpackResponse {
  ok: boolean; output: string; argv: string[]; dir: string; ms: number;
  name?: string; prg?: Uint8Array; entry?: number | null; packer?: string | null; error?: string;
}
/** Which packer a PRG uses, from unp64 -i (`supported` false when the unpacker is not unp64 or not set). */
export interface IdentifyResponse { supported: boolean; known: boolean; packer: string | null; tool: string }
/** The C64 ROMs for Sindri, read from the user's VICE (the one in the settings, else one found); null:
 * none were found, and Sindri runs with its stand-ins. */
export type RomsResponse = Roms | null;

/**
 * Pack with Brokkr or Exomizer (spec 13.8): the built PRGs (load address first, one per project file in order) are
 * copied to a pack folder of its own, where the packer packs them, or the ranges `prefs` chooses, as `prefs` says.
 * Brokkr runs in a worker thread of the main process; `argv` is then the standalone Brokkr's command for the same
 * file, and `check` its own (an emulated C64 for sfx).
 */
export interface PackRequest { files: { name: string; prg: Uint8Array }[]; prefs: PackPrefs }
export interface PackResponse {
  ok: boolean; output: string; argv: string[]; ms: number;
  /** Brokkr: its commands for all the files (argv is the first) */
  commands?: string[][];
  /** the pack folder (open in this session: the packed file can be run in VICE) */
  dir: string;
  /** the packed file: its name, path (in `PackPrefs.dir` when that is set, else in the pack folder) and bytes */
  name?: string; path?: string; prg?: Uint8Array;
  /** Brokkr: every file written, where it is written and what it is (crunched data with `split`: one for each part;
   * next to crunched data, the decruncher's PRG and source) */
  files?: { name: string; path: string; prg: Uint8Array; kind: 'packed' | 'decruncher' | 'source'; note: string }[];
  /** Brokkr, format auto: what each format made and which was taken */
  tried?: PackTried[];
  /** the memory that was packed */
  packed: { start: number; length: number } | null;
  report: ExomizerReport;
  /** sfx: Exomizer's desfx (or Brokkr's emulated C64) decrunched it, and this is how that compares with what was packed */
  check: (PackCheck & { argv: string[]; output: string }) | null;
  error?: string;
  /** Brokkr's code for the error (NO_ROOM: the program leaves the decruncher no room) */
  code?: string;
}

/** Save a file with a save dialog (the packed PRG); null: the dialog was cancelled. `from`: SidTracker's, which has a
 *  folder of its own (spec 10.10); `to`: the song's file, written again with no dialog when it is there and is a
 *  SidTracker song (else the dialog opens in its folder; from Paint, spec 10.12: a picture of its own, or a file its
 *  dialogs gave it since Mimir was started); `more`: these are its first bytes, and the rest follow with
 *  `saveFileMore` under the number the answer has. */
/** `beside`: files that go with it, written beside it under the name it gets with their own extensions (a charset's screen
 *  and colours); when some are there already the user is asked, and nothing is written when the answer is no. The answer has
 *  their names. */
/** `kinds` (Paint's): the same picture as other kinds of file, which the dialog offers too. The one is written whose extension the
 *  file is given; given one that is none of them nothing is, and the answer says so (`unwritten`). */
/** `series` (Paint's): the frames after this one, a file each beside it: its name with -2, -3 … (or -02 …, as many digits as the last has, or as the first was given) */
export interface FileSaveRequest { name: string; bytes: Uint8Array; title?: string; from?: 'tracker' | 'paint'; to?: string; more?: boolean; beside?: { ext: string; bytes: Uint8Array }[]; series?: Uint8Array[]; kinds?: { ext: string; bytes: Uint8Array }[] }
export interface FileSaveResult { path: string; more?: number; beside?: string[]; unwritten?: boolean }
/** One more part of a file; `last`: it is all there now, and has its name. No bytes: it is given up, and what was there
 *  before stays. */
export interface FileSaveMoreRequest { id: number; bytes?: Uint8Array; last?: boolean }
/** Files picked in a dialog and read (a script's gui.openFile, spec 10.3): `many`: several may be picked; `filters`: the
 *  kinds of file the dialog offers (All files is always there). null: the dialog was cancelled. `skipped`: what was
 *  not read (larger than a script is given), by name. */
/** `from`: whose last folder the dialog opens in and is kept as (a script's dialogs; the disk images'; the files sent
 *  to a C64 Ultimate; those imported in the library; SidTracker's songs; Paint's pictures); `near`: a file whose folder it opens in instead, where that folder is still there */
export interface FilePickRequest { title?: string; many?: boolean; filters?: { name: string; extensions: string[] }[]; from?: 'script' | 'disk' | 'ultimate' | 'library' | 'tracker' | 'paint'; near?: string }
/** `path`: where the file is, for a dialog of SidTracker's or Paint's (what was opened is saved there again) */
export interface FilePickResult { files: { name: string; bytes: Uint8Array; path?: string }[]; skipped: string[] }

/** The scripting guide (spec 10.3) or the user manual (`doc` 'manual') saved as a PDF: the page to print
 *  (lib/guide.ts guidePrintPage, lib/manual.ts manualPrintPage) and the file's name the save dialog suggests; the
 *  result says where it went and how many pages it has (null: cancelled). */
export interface GuidePdfRequest { html: string; name: string; doc?: 'guide' | 'manual' }
export interface GuidePdfResult { path: string; pages: number }

/**
 * A music block's .sid in DeepSID, the online SID player, in a window of its own: the file goes to DeepSID's Load
 * SID (its temporary emulator testing, which keeps it on DeepSID's server under `name`) and starts playing. `path`:
 * the file, also written to a build folder; `played`: DeepSID took it and started it (else `problem` says where it
 * stopped, and the window stays open for Load SID by hand).
 */
export interface DeepSidPlayRequest { name: string; sid: Uint8Array }
export interface DeepSidPlayResult { played: boolean; path: string; url: string; problem?: string }

/**
 * A C64 Ultimate on the network (spec 13.2i). One channel, the request says what is asked of the device at the
 * address in the settings (ultimateHost, with ultimatePassword):
 * - `info`: what it is and what is in its drives. With `host` (and `password`) another address is asked instead:
 *   Settings tries an address before it is saved;
 * - `find`: the devices that answer on the local network (no address needed);
 * - `machine`: reset, reboot, pause, resume, the menu button, power off;
 * - `start`: Build & Run on it (core UltimateStart: a disk, a cartridge or a program, more files, a typed start);
 * - `play`: a .sid or an Amiga module in the device's player;
 * - `mount` a disk image in drive a or b; `drive`: eject, reset, on, off;
 * - `read` the C64's memory from..to (the CPU held meanwhile unless `pause` is false), `write` parts of it,
 *   `type` a text through the keyboard buffer.
 * - `watch` its picture and its sound (spec 13.2j): the device's video and audio streams are started towards this
 *   computer, and what comes is sent to the window that asked as `ultimate:stream` events (UltimateStreamEvent)
 *   until `watch` with both false, the window closing or another `watch`. With `memory` the picture is drawn from
 *   the C64's memory instead, `rate` times a second (core Ultimate.picture; no sound): what a device reached over
 *   Wi-Fi alone can show, as its streams leave through its Ethernet port only (`kind: 'cable'` says that one has
 *   none). `chars` is the character ROM the picture is drawn with (4 KB).
 * - `input` keys of the C64's keyboard and a joystick's switches held down, let go or tapped on the device (spec
 *   13.2k, its machine:input call; `kind: 'input'` says that the device has none), `key` PETSCII codes put in the
 *   KERNAL's keyboard buffer instead (what such a device can take).
 * The answer is never an exception: `ok` false comes with why, in words (`kind`: core UltimateFail).
 */
export type UltimateRequest =
  | { op: 'info'; host?: string; password?: string }
  | { op: 'find' }
  | { op: 'machine'; cmd: UltimateMachine }
  | { op: 'start'; start: UltimateStart }
  | { op: 'play'; kind: 'sid' | 'mod'; file: Uint8Array; song?: number }
  | { op: 'mount'; drive: 'a' | 'b'; image: Uint8Array; type: UltimateDiskType; mode?: UltimateMountMode }
  | { op: 'drive'; drive: 'a' | 'b'; cmd: 'eject' | 'reset' | 'on' | 'off' }
  | { op: 'read'; from: number; to: number; pause?: boolean }
  | { op: 'write'; parts: { address: number; bytes: Uint8Array }[] }
  | { op: 'type'; text: string }
  | { op: 'watch'; video: boolean; audio: boolean; memory?: { rate: number; chars?: Uint8Array } }
  | { op: 'input'; events: UltimateInputEvent[] }
  | { op: 'key'; codes: number[] }
  /** a disk image that is a file on the device put in a drive: the file itself, not a copy (the file manager, 13.5u) */
  | { op: 'mountPath'; drive: 'a' | 'b'; path: string; mode?: UltimateMountMode }
  /** Paint's palette (spec 10.12): a .vpl file written in the device's folder for them and chosen; `keep`: its settings saved */
  | { op: 'palette'; file: string; bytes: Uint8Array; keep: boolean };
export type UltimateResult =
  | { ok: true; /** the address asked, as Mimir names it */ at?: string; /** where the device sends each stream: `ip` or `ip:port` of this computer */ watching?: { video: string | null; audio: string | null }; info?: UltimateInfo; drives?: UltimateDrive[]; found?: UltimateFound[]; did?: string[]; bytes?: Uint8Array; typed?: number; /** what the device holds down after `input` */ input?: UltimateInputState; /** how `palette` went */ palette?: { folder: string; chosen: boolean; kept: boolean; problem?: string } }
  | { ok: false; kind: UltimateFail; error: string };

/** VICE binary monitor (milestone M3); the channels exist so the contract is complete. */
export interface ViceAttachRequest { host?: string; port?: number }
export interface ViceCommandRequest { command: string }
export type ViceResult = { ok: true; response: string } | { ok: false; error: string };

export interface FsChangedEvent { path: string }

/**
 * The file manager (spec 13.5u). One channel, the request says what is asked. A place is a folder of this computer
 * (`pc`; the path '' is the list of its drives) or of the C64 Ultimate at the address in the settings, reached over
 * FTP (`ult`; '/' is its root), or, with `inside`, a file there that holds C64 files (a disk image, a tape, an
 * archive), whose files are then the place's entries.
 * The answer is never an exception: `ok` false comes with why, in words.
 */
export interface FmPlace {
  dev: 'pc' | 'ult'; path: string; inside?: boolean;
  /** inside a 1581 disk image: the sub-directories gone into, from the disk's own directory down, each by the track
   *  it starts at and its name's bytes (`71:47414d4553a0…`: FmEntry.sub) */
  sub?: string[];
}
export interface FmEntry {
  /** what the requests are told: a file's or folder's name; inside a file that holds C64 files, the file's place (`0`, `1` …) */
  id: string;
  name: string;
  kind: 'dir' | 'file' | 'c64';
  /** its bytes; null: not known (a folder, a file whose sector chain is broken) */
  size: number | null;
  /** when it was changed (ms since 1970); null: not said */
  modified: number | null;
  /** a 1581's sub-directory: gone into as a folder is, with this added to the place's `sub` */
  sub?: string;
  /** a 1581's partition that would be a sub-directory if it were formatted (`format`) */
  formattable?: boolean;
  /** a file that holds C64 files: it is gone into as a folder is */
  holds?: ContainerKind;
  /** a C64 file: its type (PRG, SEQ …), its blocks as the directory says them, `<` and `*`, where a program loads,
   *  its name's 16 bytes, what is unusual about it, and whether its bytes can be read */
  type?: string; blocks?: number; locked?: boolean; closed?: boolean; load?: number | null; raw?: Uint8Array; note?: string; readable?: boolean;
}
export interface FmListing {
  place: FmPlace;
  /** the place's parts, from the device down: each a place to go to */
  crumbs: { name: string; place: FmPlace }[];
  /** the place above; null: there is none (the drives, the device's root) */
  parent: FmPlace | null;
  entries: FmEntry[];
  /** the file that holds the entries: what it is, the disk's name and ID, its blocks free and in all, whether it can
   *  be changed (else why not), and whether it has a directory to draw in */
  inside?: { kind: ContainerKind; what: string; title: string; id: string; free: number | null; blocks: number | null; writable: boolean; why: string | null; directory: boolean;
    /** a 1581 disk: sub-directories can be made here, of at most so many tracks (the longest run of whole free ones),
     *  and partitions of at most `run` blocks */
    dirs?: { most: number; run: number };
    /** the entries are a sub-directory's: its first track and its tracks */
    sub?: { track: number; tracks: number };
    /** its listing leaves the C64 in the lower case character set */
    lower?: boolean;
  };
  /** the drive's bytes free and in all (this computer's folders) */
  free?: number | null; total?: number | null;
}
/** a place to start from: a drive, a folder of the user's, the C64 Ultimate */
export interface FmStart { label: string; place: FmPlace; kind: 'drive' | 'folder' | 'ultimate'; note?: string }
export type FmNewKind = 'd64' | 'd71' | 'd81' | 't64' | 'tap' | 'lnx';
export type FmRequest =
  | { op: 'places' }
  | { op: 'list'; at: FmPlace; /** read anew what is kept of the device's file */ fresh?: boolean }
  /** entries copied (or moved) to another place. `over`: what to do with names that are there already: `ask` (the
   *  default) does nothing and answers with them in `exists`; `copy` leaves them and gives what comes `_copy` in its name. `as`: how a C64 file is written in a folder (plain:
   *  name.prg; pc64: .p00 with the name's bytes). `job`: a number of the window's, for the progress and to cancel */
  | { op: 'copy'; from: FmPlace; ids: string[]; to: FmPlace; move?: boolean; over?: 'ask' | 'yes' | 'skip' | 'copy'; as?: 'plain' | 'pc64'; job?: number }
  | { op: 'cancel'; job: number }
  /** entries removed: this computer's go to the Recycle Bin; the device's and a C64 file are gone for good */
  | { op: 'delete'; at: FmPlace; ids: string[]; job?: number }
  /** a new folder; in a 1581 disk image a sub-directory of so many tracks (3 or more, 40 blocks each) */
  | { op: 'mkdir'; at: FmPlace; name: string; tracks?: number }
  /** a new partition in a 1581 disk image: so many free blocks next to each other, from this track and sector on (none:
   *  where there is room) */
  | { op: 'mkpart'; at: FmPlace; name: string; blocks: number; from?: [number, number] }
  /** a 1581's partition formatted as an empty sub-directory, or a sub-directory emptied: what it holds is gone */
  | { op: 'format'; at: FmPlace; id: string }
  /** where a file or a folder of this computer is (one dropped on the window): the folder it is in, listed, and its
   *  name there; a folder's own listing with no name */
  /** `dialogs`: the folder is also where the file dialogs of the file's kind open next (a file dropped on Mimir's window);
   *  'tracker', 'paint': where SidTracker's or Paint's do (dropped on its tab) */
  | { op: 'locate'; path: string; dialogs?: boolean | 'tracker' | 'paint' }
  /** a file of this computer opened in Mimir by its path (Open in Mimir): a project file, a source or a text file. A
   *  project's folder is one the other channels may use from then on; a source's or a text file's answer says the
   *  Assembler project it belongs to (`asm`) */
  | { op: 'mimir'; path: string }
  | { op: 'rename'; at: FmPlace; id: string; to: string; /** a C64 name's 16 bytes, in place of `to` */ raw?: Uint8Array }
  /** a new, empty disk image, tape or archive in a folder: `file` its file name, `name` and `id` a disk's own */
  | { op: 'new'; at: FmPlace; kind: FmNewKind; file: string; name: string; id: string }
  /** an entry's bytes (a C64 file: a PRG's with its load address first), 16 MB at most. `disk`: a file of a .d64 or a
   *  .g64 (not in a sub-directory) comes with the disk image and the sector the file starts at (the answer's `disk`),
   *  for the disk to be mounted with it */
  | { op: 'read'; at: FmPlace; id: string; disk?: boolean }
  /** a disk's directory as it is written (`at`: inside a disk image): read, or written with these parts */
  | { op: 'dir'; at: FmPlace }
  | { op: 'setdir'; at: FmPlace; name?: Uint8Array; id?: Uint8Array; rows?: Uint8Array[] }
  /** a disk's BAM worked out again from its files (the drive's V command) */
  | { op: 'validate'; at: FmPlace }
  /** this computer's file manager at a folder */
  | { op: 'reveal'; at: FmPlace }
  /** programs packed with Brokkr, each into a self-extracting file of its own, written in `to` (the place they are
   *  in, or the other side's): `format` and `effort` are Brokkr's, `start` where the program starts once decrunched
   *  (none: the SYS of its BASIC line, RUN for a BASIC program without one, else where it loads). `one`: a single
   *  file of them all, put in memory in the order of `ids`. `name`: the name of what is written, when that is one
   *  file (none: the program's own with -brokkr or .BRK). `over` as for `copy`; what each file came to is in `report` */
  | { op: 'pack'; at: FmPlace; ids: string[]; to: FmPlace; format: PackFormat; effort: PackEffort; start?: number; one?: boolean; name?: string; over?: 'ask' | 'yes' | 'skip'; job?: number }
  /** the programs among `ids` looked at before they are packed into one file: the memory they fill together, what
   *  starts each, and the bytes two of them both fill (`look`); what is no program is in `report` */
  | { op: 'packlook'; at: FmPlace; ids: string[] }
  /** packed programs unpacked with Sindri, each run in its emulated C64 (a file of a D64 or G64 with the disk in the
   *  drive) and the program it leaves written in `to` */
  | { op: 'unpack'; at: FmPlace; ids: string[]; to: FmPlace; /** as for `pack` */ name?: string; over?: 'ask' | 'yes' | 'skip'; job?: number }
  /** a file made in the window (a picture converted, spec 13.5w) written in a place under `name`: a file of a folder,
   *  or a program in a file that holds C64 files (its name cut to a C64 file's 16 characters). `over`: `ask` (the
   *  default) writes nothing over a file of that name and answers with it in `exists`. The answer's `made` is the name
   *  it got */
  | { op: 'put'; at: FmPlace; name: string; bytes: Uint8Array; over?: 'ask' | 'yes' };
export type FmResult =
  | {
    ok: true; places?: FmStart[]; listing?: FmListing; did?: string[]; not?: string[]; exists?: string[]; name?: string; bytes?: Uint8Array;
    /** `copy` with `over: 'copy'`: how many got `_copy` in their name */
    copies?: number;
    /** `read` with `disk`: the .d64 or .g64 the file is on (its file name and bytes), and the sector the file starts at */
    disk?: { name: string; bytes: Uint8Array; track: number; sector: number };
    /** the directory of a disk: its name (16 bytes), its ID with the DOS type (5), its entries (30 bytes each), the
     *  blocks free, how many entries there is room for, and what kind of disk it is */
    dir?: { name: Uint8Array; id: Uint8Array; rows: Uint8Array[]; free: number; room: number; kind: ContainerKind };
    /** the place a new file or folder got */
    made?: string;
    /** `pack` and `unpack`: each file asked for, the file written of it (none: nothing was) and what came of it in words */
    report?: FmReport[];
    /** `packlook`: what the programs come to as one file */
    look?: FilesLook;
    /** `mimir`: the file's full path, and for a source or a text file the Assembler project it belongs to: its folder
     *  and its project file (null: the source's folder has none yet, and becomes one); missing: none (a text file) */
    path?: string;
    asm?: { dir: string; file: string | null };
  }
  | { ok: false; error: string; /** `address`: no C64 Ultimate is set; `password`: it wants its network password */ kind?: 'address' | 'password' | 'cancelled' };
/** a file packed or unpacked: its name, the name of what was written of it, and what came of it */
export interface FmReport { name: string; out?: string; text: string }
/** how far a copy or a removal has come: the entry it is at, and how many are done of how many */
export interface FmProgress { job: number; name: string; done: number; total: number }
/** what comes of a watched C64 Ultimate (`watch`): a frame of its screen (a VIC-II colour a pixel), a block of its
 *  sound (left and right in turn, `rate` samples a second each), a note in words (nothing comes: a firewall?), or
 *  the end (the device went away, another window took over) */
export type UltimateStreamEvent =
  | { kind: 'frame'; number: number; width: number; height: number; pixels: Uint8Array; lost: number; /** drawn from memory: part of the VIC's memory lies under the I/O area and is not seen */ hidden?: boolean }
  | { kind: 'sound'; samples: Int16Array; rate: number }
  | { kind: 'note'; text: string }
  | { kind: 'end'; error?: string };

/** the toolchain settings that are a path to a program or file (Settings → Toolchain, Choose folder…) */
export type LocateKey = 'javaPath' | 'kickJar' | 'tassPath' | 'vicePath' | 'viceQuicksave' | 'unpackerPath' | 'editorPath' | 'exomizerPath' | 'retroDebuggerPath' | 'c64DebuggerPath';
/** A folder dialog for the tool of `key` (it opens at `current`, the path in the form, when that is there), and the
 *  program found in the folder picked. */
export interface LocateRequest { key: LocateKey; current?: string }
/** `path`: the program found in `dir` (`found`), or else picked in the file dialog that then opened there; null: that
 *  dialog was cancelled too. `looked`: the file names looked for. The whole result is null when the folder dialog was
 *  cancelled. */
export interface LocateResult { dir: string; path: string | null; found: boolean; looked: string[] }

/** VICE's quicksave snapshot (13.7b), opened like a snapshot from Open PRG (`zeroPage`: from $0002) */
export interface QuicksaveRequest { zeroPage?: boolean }
/** the newest quicksave, or where VICE writes it when there is none yet; `saved`: its modification time */
export type QuicksaveResult = { found: false; path: string } | { found: true; path: string; saved: number; files: OpenedPrg[] };
/** whether there is a quicksave and when it was saved (it is not read); `path`: the newest, else where VICE writes it */
export interface QuicksaveInfo { found: boolean; path: string; saved?: number }
/** VICE's character ROM (4 KB, upper case then lower case), read from the VICE in the settings; `path`: where it is,
 *  or where it was looked for */
export type CharRomResult = { found: false; path: string } | { found: true; path: string; bytes: Uint8Array };
/** main -> renderer: VICE wrote a new quicksave (it is in the list of the newest already) */
export interface QuicksaveEvent { path: string; saved: number }
/** one of the quicksaves the app keeps (13.7b): a name the user can change, when VICE saved it, its size; `favourite`:
 *  it stays when VICE saves newer ones */
export interface QuicksaveEntry { id: string; name: string; saved: number; size: number; favourite?: boolean }
/** the kept quicksave `id`, opened like a snapshot from Open PRG */
export interface QuicksaveEntryRequest { id: string; zeroPage?: boolean }
export interface QuicksaveRenameRequest { id: string; name: string }
/** the kept quicksave `id` made a favourite (`on`), or one no more */
export interface QuicksaveFavouriteRequest { id: string; on: boolean }

/* ---------------------------------------------------------------------
 * Git (spec 13.10b): always the repository of the project that is open (its folder, or the repository it is in); the
 * renderer names files in it, never a folder, a program or a remote's branch.
 * --------------------------------------------------------------------- */

/** the git found (on PATH, or where Git for Windows installs itself); null: none */
export type GitVersion = { path: string; version: string } | null;
/** a change as git status writes it: `.` none, M modified, T type changed, A added, D deleted, R renamed, C copied,
 *  U in conflict, ? untracked */
export type GitChange = '.' | 'M' | 'T' | 'A' | 'D' | 'R' | 'C' | 'U' | '?';
/** a file git sees changed: its path from the repository's root (with /), the change staged (`index`) and the one in
 *  the folder that is not (`work`); `from`: a rename's or copy's old path */
export interface GitFile { path: string; from?: string; index: GitChange; work: GitChange; kind: 'changed' | 'untracked' | 'conflict' }
export interface GitRemote { name: string; url: string }
/** a commit: `parents` their hashes (none: the first commit; two or more: a merge), `body` the message after its
 *  subject line */
export interface GitCommit { hash: string; short: string; author: string; time: number; subject: string; parents: string[]; body: string }
export interface GitRepo {
  /** the repository's folder: the project's, or one above it */
  root: string;
  /** the branch checked out; null: a detached HEAD */
  branch: string | null;
  /** the commit HEAD is at; null: no commit yet */
  head: string | null;
  /** the branch it pushes to and pulls from (origin/main); null: none yet (the first push sets it) */
  upstream: string | null;
  /** commits not pushed, and commits on the upstream not here (as of the last fetch) */
  ahead: number;
  behind: number;
  remotes: GitRemote[];
  files: GitFile[];
  /** the newest commits, the newest first */
  log: GitCommit[];
  /** there are older commits than the log lists */
  more: boolean;
}
/** `dir`: the project's folder (null: work without a project); `repo` null: it is in no repository */
export interface GitStatus { git: GitVersion; dir: string | null; repo: GitRepo | null }
/** a git command's outcome: what it wrote, its command line and the repository after it */
export interface GitOpResult { ok: boolean; output: string; argv: string[][]; status: GitStatus }
/** `paths` from the repository's root; none: every change */
export interface GitPathsRequest { paths?: string[] }
export interface GitCommitRequest { message: string }
/** origin's URL: added, or changed when there is an origin */
export interface GitRemoteRequest { url: string }
/** `log`: how many of the newest commits to list (20 when not said) */
export interface GitStatusRequest { log?: number }
/** Two points of the history compared: `from` a commit's hash (null: nothing, before the first commit), `to` a commit's
 *  hash (null: the folder as it is now). A commit and its parent is what the commit changed. */
export interface GitRange { from: string | null; to: string | null }
/** the changes of one file: staged (`git diff --cached`) or not, or between the two points of `range`; an untracked
 *  file is shown whole */
export interface GitDiffRequest { path: string; from?: string; staged?: boolean; range?: GitRange }
export interface GitDiffResult { text: string; truncated: boolean; binary: boolean }
/** a file that is not the same at the two points of a range: its change (A, M, D, T, R, C), the lines added and
 *  taken away (none for a binary file, or one git does not track yet: `untracked`, new in the folder) */
export interface GitRangeFile { path: string; from?: string; change: GitChange; added?: number; removed?: number; binary?: boolean; untracked?: boolean }
export interface GitCompareResult { range: GitRange; files: GitRangeFile[] }
/** how making a project's repository went: `root` the repository's folder; `nested`: the folder above it that was
 *  a repository already (the new one is a repository of its own inside it); `ok` false: `message` says why not */
export interface GitInitOutcome { ok: boolean; root: string; nested: string | null; message: string }

/* ---------------------------------------------------------------------
 * The library (spec 10.6): the SID music, sprites, charsets and the rest the user added, in the library's folder
 * (Settings → General → Library folder; a folder for each kind and library.json). The renderer names a file by its kind
 * and its plain name in that kind's folder, never by a path; an instrument's with the folder it is sorted in, "Lead/Acid.mins".
 * --------------------------------------------------------------------- */

/** the library's folder of scripts (spec 10.3) and its files: each a script, its name and its text (script-file.ts).
 *  `unread`: the scripts that are there too and could not be read, as another program holds them or they are too large, with why */
export interface ScriptsListing { dir: string; files: { file: string; text: string; mtime: number }[]; unread: { file: string; why: string }[] }
/** the library's folder and what is in it; `exists`: the folder is there (nothing was added yet when it is not) */
export interface LibraryListing { dir: string; exists: boolean; items: LibraryItem[]; /** the playlists of its SIDs (playlists.json); null: it cannot be read now, as another program holds it */ playlists: LibraryPlaylist[] | null }
/** a file for the library: its kind, the name its file gets without the extension (made unique in the folder), its
 *  bytes as the file has them (a .sid, raw sprites, a charset with its load address, a picture in `format`) and what
 *  library.json keeps; `folder`: the one an instrument is sorted in (Lead, Drums …; not given: Unsorted) */
export interface LibraryAddRequest { kind: LibraryKind; stem: string; folder?: string; format?: ConvFormat; bytes: Uint8Array; entry: Pick<LibraryEntry, 'name' | 'from' | 'mc' | 'colors' | 'digi' | 'busy' | 'row' | 'as' | 'media'> }
/** files put in the library in one go (the Library tab's Import): the most of them, the files added (as the listing
 *  names them), those that could not be written with why, and the library after them */
export const LIBRARY_IMPORT_MAX = 256;
export interface LibraryImportRequest { items: LibraryAddRequest[] }
export interface LibraryImportResult { added: LibraryFileRequest[]; failed: { name: string; problem: string }[]; listing: LibraryListing }
/** a file of the library, by its kind and its name in that kind's folder */
export interface LibraryFileRequest { kind: LibraryKind; file: string }
/** a file of the library changed: `name` its name (a .sid's too), `stem` the file renamed to it (made unique in the
 *  folder), `mc` and `colors` how it is drawn; a colour table's `row`, its colours a row (null: it is one row), and a
 *  table's `as`, how its values are written; `folder`: an instrument moved to the folder of another kind of sound */
export interface LibraryUpdateRequest extends LibraryFileRequest { name?: string; stem?: string; folder?: string; mc?: boolean; colors?: LibraryColors; row?: number | null; as?: AsmDataAs }
/** the file added or changed, and the library after it */
export interface LibraryChangeResult { item: LibraryItem; listing: LibraryListing }
/** the file manager at a file of the library, or at its folder (a kind's, or the library's) */
export interface LibraryRevealRequest { kind?: LibraryKind; file?: string }

/** the macro and code libraries (spec 10.8): the library's folder, the two folders, the items in them (code-library.ts) */
export interface CodeLibListing {
  dir: string; folders: Record<CodeLibKind, string>; items: CodeLibItem[];
  /** where an item was last exported to (or imported from), by `kind/file`: Export again writes there; `lines`:
   *  with Mimir's lines */
  exports: Record<string, { path: string; lines: boolean }>;
}
/** an item of them, by its kind and its file's plain name in that kind's folder; `macro`: one of a collection's macros */
export interface CodeLibFileRequest { kind: CodeLibKind; file: string; macro?: string }
/** an item written: its kind (its folder), name (its file's, made unique there; a collection's macro's its macro's),
 *  code and what it is besides; `was`: the item it is (missing: a new one, made now), a collection's macro too;
 *  `into`: a macro put in a collection (its file, or a new one's name; missing: a file of its own); `collection`: the
 *  file is a collection */
export interface CodeLibSaveRequest {
  kind: CodeLibKind; name: string; code: string; lang: 'kickass' | '64tass'; description: string; color?: string; from?: string; was?: CodeLibFileRequest;
  into?: { file: string } | { name: string }; collection?: boolean;
}
/** the item written (`macro`: its macro in the collection `item`), and the libraries after it */
export interface CodeLibChange { item: CodeLibItem; listing: CodeLibListing; macro?: string }
/** files put in a library (the dialog's): those put in, and those not (why) */
export interface CodeLibImportResult { listing: CodeLibListing; imported: CodeLibFileRequest[]; skipped: string[] }
/** macros exported (whole items, or a collection's macros): to a file (the save dialog), to the file an item was
 *  exported to before (`again`; `force`: also when it was changed since), or to a collection of the macro library (its
 *  name: one there, else a new one; `move`: taken out of where they were); `lines`: with Mimir's lines */
export interface CodeLibExportRequest { macros: CodeLibFileRequest[]; to: 'file' | 'again' | { collection: string }; lines: boolean; move?: boolean; force?: boolean }
/** what was written (`path`, or the collection), how many macros; `changed`: not written, the file was changed since
 *  it was last written or read (`path` it); `canceled`: the dialog was */
export interface CodeLibExportResult { listing: CodeLibListing; count: number; path?: string; collection?: CodeLibFileRequest; changed?: boolean; canceled?: boolean }

/* ---------------------------------------------------------------------
 * The Assembler (spec 10.7): a folder of Kick Assembler or 64tass sources. The renderer names a file by its path inside
 * the folder (`src/main.asm`, with /), never by a path of its own; the folder is one picked in a dialog or one the
 * Assembler opened before.
 * --------------------------------------------------------------------- */

/** a file or folder of the Assembler's folder: its path inside it, with /; a file's size and when it was changed */
export interface AsmEntry { path: string; dir: boolean; size: number; mtime: number }
/** the folder and what is in it, the folders first and each by name; `more`: there was more than the listing holds */
export interface AsmFolder { dir: string; name: string; entries: AsmEntry[]; more: boolean }
/** a folder opened in the Assembler before; `exists`: it is still there */
export interface AsmRecent { dir: string; name: string; opened: number; exists: boolean }
/** what the Assembler offers before a folder is open: the folders opened before, and where a new one goes */
export interface AsmStartInfo { recent: AsmRecent[]; parent: string }
/** `path`: a folder opened before (no dialog); none: a folder dialog */
export interface AsmOpenRequest { path?: string }
/** a new folder `<parent>/<name>` with `files` in it (the first source); `parent` is the one the start info gave or
 *  one picked with project:parent */
export interface AsmCreateRequest { name: string; parent: string; files: Record<string, string> }
/** a file of the folder, as text or as its bytes */
export interface AsmReadRequest { dir: string; path: string; as?: 'text' | 'bytes' }
export interface AsmReadResult { text?: string; bytes?: Uint8Array; size: number; mtime: number }
/** a file the sources import from outside the folder, as they name it (`C:/lib/irq.asm`, `../lib/irq.asm`, or one a
 *  library folder has: `libdirs`, -libdir / -I of the arguments); `found`: where it was (null: nowhere) */
export interface AsmOutsideRequest { dir: string; path: string; libdirs?: string[] }
export interface AsmOutsideResult { found: string | null; text?: string; bytes?: Uint8Array; mtime?: number }
/** a file of the folder written: a source's text, or the bytes of a data file (a block's file: Insert block) */
export interface AsmWriteRequest { dir: string; path: string; text?: string; bytes?: Uint8Array }
/** a file picked in a dialog for a block of `kind` (Insert block; `picture`: for a template that shows one; `spindle`: a script for spin or a directory, which can be a disk): its name, where it is, its path inside the folder when
 *  it is in it (null: outside it, the block takes a copy), and its bytes */
export interface AsmPickDataRequest { dir: string; kind: 'sprite' | 'charset' | 'bitmap' | 'screen' | 'music' | 'data' | 'picture' | 'anim' | 'spindle' }
export interface AsmPickDataResult { name: string; path: string; inside: string | null; bytes: Uint8Array }
/** Import in the Assembler: files of any folder picked (`image`: one disk or tape image) and read, each with its path in
 *  the project's folder when it is in it */
export interface AsmPickImportRequest { dir: string; image?: boolean }
export interface AsmPickImportResult { files: AsmPickDataResult[]; skipped: string[] }
/** a new file (with its text) or folder, a file or folder renamed (or moved) inside the folder, or one moved to the
 *  Recycle Bin; the answer is the folder's listing after it */
export type AsmChangeRequest =
  | { dir: string; op: 'file'; path: string; text?: string }
  | { dir: string; op: 'folder'; path: string }
  | { dir: string; op: 'rename'; path: string; to: string }
  | { dir: string; op: 'remove'; path: string };

export interface KrApi {
  openProject(req?: ProjectOpenRequest): Promise<ProjectOpenResult | null>;
  saveProject(req: ProjectSaveRequest): Promise<ProjectSaveResult | null>;
  /** what the start screen offers: what was worked on last, the projects opened last */
  projectStart(): Promise<ProjectStartInfo>;
  /** the project file Mimir was started with, or was given while it runs (a double-click in Windows), told once;
   *  null: none. `openProject` opens it */
  projectAsked(): Promise<string | null>;
  /** the open project's file, a `.mimir.json` of an older Mimir, renamed to `<name>.mimir`; the project's new home */
  renameProjectFile(): Promise<ProjectHome>;
  /** a new project's folder, with the project saved in it (and the work without a project moved there) */
  createProject(req: ProjectCreateRequest): Promise<ProjectCreateResult>;
  /** a folder dialog for where a new project's folder goes; null: cancelled */
  projectParent(): Promise<ProjectParentResult | null>;
  /** work without a project from now on (the window keeps it) */
  workUnsaved(): Promise<void>;
  /** the project's folder in the file manager */
  revealProject(): Promise<void>;
  /** a project taken off the list of those opened last */
  forgetProject(req: { file: string }): Promise<RecentProject[]>;
  openPrg(req?: PrgOpenRequest): Promise<OpenedPrg[]>;
  /** null: the dialog was cancelled */
  openDisk(req?: DiskOpenRequest): Promise<DiskOpenResult | null>;
  /** a .tap tape image or .t64 tape archive for the datasette; null: the dialog was cancelled */
  openTape(req?: TapeOpenRequest): Promise<TapeOpenResult | null>;
  /** the images a project had mounted, read again (those the user mounted from a dialog before, and that are still there) */
  restoreMedia(req: MediaRestoreRequest): Promise<MediaRestoreResult>;
  /** File → Smart attach…: any file Mimir opens, each opened by its extension; null: the dialog was cancelled */
  smartAttach(req?: SmartAttachRequest): Promise<SmartAttachResult | null>;
  writeExport(req: ExportWriteRequest): Promise<ExportWriteResult | null>;
  build(req: BuildRequest): Promise<BuildResult>;
  /** a Kick Assembler source picked in a dialog, to build where it is; null: cancelled */
  pickAsm(): Promise<AsmPickResult | null>;
  run(req: RunRequest): Promise<RunResult>;
  openTerminal(req?: TerminalOpenRequest): Promise<TerminalOpenResult>;
  /** the export's folder in the external editor, with its first .asm file open */
  openEditor(req: EditorOpenRequest): Promise<EditorOpenResult>;
  findEditors(): Promise<EditorFindResult>;
  unpack(req: UnpackRequest): Promise<UnpackResponse>;
  identifyPacker(req: UnpackRequest): Promise<IdentifyResponse>;
  c64Roms(): Promise<RomsResponse>;
  pack(req: PackRequest): Promise<PackResponse>;
  saveFile(req: FileSaveRequest): Promise<FileSaveResult | null>;
  /** null until the last part is written */
  saveFileMore(req: FileSaveMoreRequest): Promise<FileSaveResult | null>;
  /** files picked in a dialog and read, for a script that asked for them (gui.openFile); null: cancelled */
  pickFiles(req?: FilePickRequest): Promise<FilePickResult | null>;
  /** the scripting guide printed as a PDF, where the save dialog says */
  saveGuidePdf(req: GuidePdfRequest): Promise<GuidePdfResult | null>;
  /** a music block's .sid playing in DeepSID, in a window of its own */
  playInDeepSid(req: DeepSidPlayRequest): Promise<DeepSidPlayResult>;
  /** a call to the C64 Ultimate on the network (the address in the settings) */
  ultimate(req: UltimateRequest): Promise<UltimateResult>;
  /** the picture and the sound of the watched C64 Ultimate, as they come; the answer ends the listening */
  onUltimateStream(cb: (e: UltimateStreamEvent) => void): () => void;
  /** the file manager (13.5u): this computer's folders, the C64 Ultimate's over FTP, and what is in disk images */
  files(req: FmRequest): Promise<FmResult>;
  /** the path on this computer of a file or a folder dropped on the window; '': it has none */
  droppedPath(file: File): string;
  /** how far a copy or a removal of the file manager has come; the answer ends the listening */
  onFilesProgress(cb: (e: FmProgress) => void): () => void;
  viceAttach(req?: ViceAttachRequest): Promise<ViceResult>;
  viceCommand(req: ViceCommandRequest): Promise<ViceResult>;
  getSettings(): Promise<ToolchainSettings>;
  setSettings(patch: Partial<ToolchainSettings>): Promise<ToolchainSettings>;
  /** a tool's folder picked in a dialog, and the program in it (it is not stored: Save settings stores it); null: cancelled */
  locateTool(req: LocateRequest): Promise<LocateResult | null>;
  openQuicksave(req?: QuicksaveRequest): Promise<QuicksaveResult>;
  quicksaveInfo(): Promise<QuicksaveInfo>;
  /** the quicksaves the app keeps (the newest, and the favourites), the newest first */
  quicksaves(): Promise<QuicksaveEntry[]>;
  openQuicksaveEntry(req: QuicksaveEntryRequest): Promise<QuicksaveResult>;
  renameQuicksave(req: QuicksaveRenameRequest): Promise<QuicksaveEntry[]>;
  /** a save dialog: a copy of the kept quicksave in a folder of the user's; null: cancelled */
  saveQuicksave(req: { id: string }): Promise<FileSaveResult | null>;
  favouriteQuicksave(req: QuicksaveFavouriteRequest): Promise<QuicksaveEntry[]>;
  /** VICE's character ROM, for drawing screens in the Graphics tab */
  charRom(): Promise<CharRomResult>;
  /** Subscribe to a project file opened from Windows while Mimir runs (`projectAsked` gives it); returns an unsubscribe
   *  function. */
  onProjectAsk(cb: () => void): () => void;
  /** Subscribe to new VICE quicksaves; returns an unsubscribe function. */
  onQuicksave(cb: (e: QuicksaveEvent) => void): () => void;
  /** Subscribe to file-watcher events for exported project folders; returns an unsubscribe function. */
  onFsChanged(cb: (e: FsChangedEvent) => void): () => void;
  /** Subscribe to the window being closed (its X, Alt+F4, File → Exit): the page answers with `answerClose`, within a
   *  moment, or the window closes anyway. Returns an unsubscribe function. */
  onCloseAsked(cb: () => void): () => void;
  /** the page's answer: the window closes now, or waits for the page (it asks the user first) */
  answerClose(req: WindowCloseRequest): Promise<void>;
  /** the MCP server (spec 13.11) as it is now: whether it listens, where, and the key a client gives */
  mcpStatus(): Promise<McpStatus>;
  /** another key for the MCP server: clients set up with the old one are refused */
  mcpNewKey(): Promise<McpStatus>;
  /** Subscribe to the tools AI clients call: the page says at once that it has a call and answers it with `mcpResult`.
   *  Returns an unsubscribe function. */
  onMcpCall(cb: (e: McpCallEvent) => void): () => void;
  /** Subscribe to calls a client gave up. Returns an unsubscribe function. */
  onMcpCancel(cb: (e: McpCancelEvent) => void): () => void;
  /** the page's word on a call: that it took it, or its answer */
  mcpResult(req: McpResultRequest): Promise<void>;
  /** Subscribe to files the main process asks Mimir's own picker for (spec 13.5v): the page shows the picker and answers
   *  with `pickerAnswer`. Returns an unsubscribe function. */
  onPickerAsk(cb: (e: PickerAskEvent) => void): () => void;
  /** the picker's answer: the paths picked, a cancel, or Windows' own dialog asked for in its place */
  pickerAnswer(req: PickerAnswerRequest): Promise<void>;
  /** the MCP tab's terminal (spec 13.11): started (the window's one before ends) with the client of Settings -> MCP in
   *  it; keys typed in it; its size; stopped */
  termStart(req: TermStartRequest): Promise<TermStartResult>;
  termWrite(req: TermWriteRequest): Promise<void>;
  termResize(req: TermResizeRequest): Promise<void>;
  termStop(req: TermStopRequest): Promise<void>;
  /** Subscribe to what the terminal writes, and to its end. Each returns an unsubscribe function. */
  onTermData(cb: (e: TermDataEvent) => void): () => void;
  onTermExit(cb: (e: TermExitEvent) => void): () => void;
  /** the git found on this computer; null: none */
  gitVersion(): Promise<GitVersion>;
  /** the project's repository: its branch, remotes, changed files and newest commits */
  gitStatus(req?: GitStatusRequest): Promise<GitStatus>;
  /** a repository made in the project's folder, with Mimir's .gitignore and .gitattributes */
  gitInit(): Promise<GitOpResult>;
  gitStage(req?: GitPathsRequest): Promise<GitOpResult>;
  gitUnstage(req?: GitPathsRequest): Promise<GitOpResult>;
  gitCommit(req: GitCommitRequest): Promise<GitOpResult>;
  /** the branch pushed to its upstream, or to origin (setting it as the upstream) when it has none */
  gitPush(): Promise<GitOpResult>;
  gitRemote(req: GitRemoteRequest): Promise<GitOpResult>;
  gitDiff(req: GitDiffRequest): Promise<GitDiffResult>;
  /** the files that are not the same at the range's two points */
  gitCompare(req: GitRange): Promise<GitCompareResult>;
  /** the library's folder and its files (spec 10.6) */
  libraryList(): Promise<LibraryListing>;
  libraryAdd(req: LibraryAddRequest): Promise<LibraryChangeResult>;
  libraryImport(req: LibraryImportRequest): Promise<LibraryImportResult>;
  libraryUpdate(req: LibraryUpdateRequest): Promise<LibraryChangeResult>;
  /** the file moved to the Recycle Bin, and its entry taken out of library.json */
  libraryRemove(req: LibraryFileRequest): Promise<LibraryListing>;
  /** the playlists of the library's SIDs written as given (playlists.json in its folder) */
  libraryPlaylists(req: { playlists: LibraryPlaylist[] }): Promise<LibraryListing>;
  libraryReveal(req?: LibraryRevealRequest): Promise<void>;
  /** a folder dialog for the library's folder (Settings stores it); null: cancelled */
  libraryPick(req?: { current?: string }): Promise<{ dir: string } | null>;
  /** the library's scripts, a file each in its folder Scripts: listed, written (`was`: the file it takes the place of
   *  under another name; `keep`: the file keeps its time, as when only its colour changed), moved to the Recycle Bin,
   *  and the folder (or a script's file in it) shown in the file manager */
  scriptsList(): Promise<ScriptsListing>;
  scriptsSave(req: { file: string; text: string; was?: string; keep?: boolean }): Promise<ScriptsListing>;
  scriptsRemove(req: { file: string }): Promise<ScriptsListing>;
  scriptsReveal(req?: { file?: string }): Promise<void>;
  /** the macro and code libraries (10.8), a file an item in the library's folders Macros and Code: listed, written,
   *  moved to the Recycle Bin, shown in the file manager (an item's file, a kind's folder) */
  codelibList(): Promise<CodeLibListing>;
  codelibSave(req: CodeLibSaveRequest): Promise<CodeLibChange>;
  codelibRemove(req: CodeLibFileRequest): Promise<CodeLibListing>;
  codelibReveal(req: { kind: CodeLibKind; file?: string }): Promise<void>;
  codelibImport(req: { kind: CodeLibKind }): Promise<CodeLibImportResult | null>;
  codelibExport(req: CodeLibExportRequest): Promise<CodeLibExportResult>;
  /** the Assembler (10.7): the folders opened in it before, and where a new one goes */
  assemblerStart(): Promise<AsmStartInfo>;
  /** a folder opened (a dialog when `path` is not one opened before; null: cancelled): it is watched for changes made
   *  outside the app (fs:changed) until assemblerClose */
  assemblerOpen(req?: AsmOpenRequest): Promise<AsmFolder | null>;
  assemblerCreate(req: AsmCreateRequest): Promise<AsmFolder>;
  assemblerForget(req: { dir: string }): Promise<AsmRecent[]>;
  /** the folder is no longer watched */
  assemblerClose(req: { dir: string }): Promise<void>;
  assemblerList(req: { dir: string }): Promise<AsmFolder>;
  assemblerRead(req: AsmReadRequest): Promise<AsmReadResult>;
  /** a source or data file the sources import from outside the folder (Mimir's check reads it as the build does) */
  assemblerReadOutside(req: AsmOutsideRequest): Promise<AsmOutsideResult>;
  assemblerWrite(req: AsmWriteRequest): Promise<{ mtime: number }>;
  assemblerChange(req: AsmChangeRequest): Promise<AsmFolder>;
  /** the file manager at a file of the folder, or at the folder */
  assemblerReveal(req: { dir: string; path?: string }): Promise<void>;
  /** a file for a block picked in a dialog and read (null: cancelled) */
  assemblerPickData(req: AsmPickDataRequest): Promise<AsmPickDataResult | null>;
  assemblerPickImport(req: AsmPickImportRequest): Promise<AsmPickImportResult | null>;
}
