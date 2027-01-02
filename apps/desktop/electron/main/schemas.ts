/* zod schemas for everything that crosses the IPC boundary or is read from disk (spec 4.2). */
import { z } from 'zod';
import { CODE_LIB_DESCRIPTION_MAX, CODE_LIB_FILE_MAX, CODE_LIB_NAME_MAX, extraProblem, isBookmarkColor, isCodeLibFileName, isLibraryFileName, isLibraryFolderName, LIBRARY_KINDS, type LibraryKind, PLAYLIST_NAME_MAX, PLAYLIST_TUNES_MAX, PLAYLISTS_MAX, isScriptFileName, SCRIPT_FILE_MAX, LEGACY_PROJECT_FORMAT, libraryMaxBytes, LIBRARY_ROW_MAX, MAX_BLANKS, MEDIA_MAX, type BlockKind } from '@mimir/core';
import { cartPaths, spindlePaths, tidyCart, tidySpindle, CONV_FORMAT_LIST, type ConvFormat, ULTIMATE_JOY_INPUTS, ULTIMATE_KEYS } from '@mimir/core';
import { TERM_WRITE_MAX } from '../../shared/terminal';
import { LIBRARY_IMPORT_MAX } from '../../shared/ipc';

const addr = z.number().int().min(0).max(0x10000);
/** an address in the project's work: in a cartridge's bank s, s * $10000 + the address (spec 13.9b) */
const at = z.number().int().min(0).max(4096 * 0x10000);
const record = z.record(z.string().regex(/^\d+$/), z.string());
/** zero-page bytes joined into a 16-bit variable (true) or split from one (false), by the low byte's address */
const zpPairs = z.record(z.string().regex(/^\d{1,3}$/), z.boolean());
/** how many empty lines the user inserted above an address (or under its comment line or block: `below`) */
const blankCount = z.number().int().min(1).max(MAX_BLANKS);
const blanks = z.record(z.string().regex(/^\d+$/), blankCount);
/** comment lines (`//`) and blocks the user inserted above an address */
const notes = z.record(z.string().regex(/^\d+$/), z.object({ text: z.string().max(20000), block: z.boolean().optional(), below: blankCount.optional() }));
/** the user's bookmarks: a title, a note and a colour per address, and where the area of one on an area ends (not
 * written to the source). A colour this version does not know is left out: the bookmark is amber; so is an end that
 * is no address: the bookmark is on its line */
const bookmarks = z.record(z.string().regex(/^\d+$/), z.object({
  title: z.string().max(200), text: z.string().max(20000), color: z.string().max(16).refine(isBookmarkColor).optional().catch(undefined),
  end: z.number().int().min(1).max(4096 * 0x10000).optional().catch(undefined),
}));
/** build.bat / build.sh as the user edited them */
const scripts = z.object({ 'build.bat': z.string().max(65536), 'build.sh': z.string().max(65536) }).partial().strict();
/** the build template the scripts are made from (spec 11.4b) */
const buildTemplate = z.object({
  name: z.string().min(1).max(80), 'build.bat': z.string().max(65536), 'build.sh': z.string().max(65536),
  assembler: z.enum(['kick', '64tass']).optional(), builtIn: z.enum(['exomizer']).optional(),
}).strict();
/** how the Pack view packs the project, with Brokkr or Exomizer (spec 13.8) */
const packRange = z.object({ start: addr, end: addr }).refine(r => r.end > r.start, 'empty range');
export const packPrefsSchema = z.object({
  // project files from before Brokkr have neither: they pack with Brokkr now
  packer: z.enum(['brokkr', 'exomizer']).default('brokkr'),
  effort: z.enum(['fast', 'normal', 'max']).default('normal'),
  format: z.enum(['exomizer', 'brokkr', 'fast', 'auto']).default('exomizer'),
  mode: z.enum(['sfx', 'mem']),
  ranges: z.array(packRange).max(4096).nullable(),
  // project files from before it have none: all of the build
  from: z.number().int().min(0).max(0xffff).nullable().default(null),
  start: z.enum(['sys', 'basic', 'jmp']),
  jmp: z.number().int().min(0).max(0xffff).nullable(),
  effect: z.enum(['default', 'none', 'x1', 'x2', 'x3']),
  ramExit: z.number().int().min(0).max(255).nullable(),
  irqExit: z.boolean().nullable(),
  memLoad: z.union([z.enum(['auto', 'none']), z.number().int().min(0).max(0xffff)]),
  forward: z.boolean(),
  compat: z.boolean(),
  fast: z.boolean(),
  extra: z.string().max(1024).refine(e => extraProblem(e) == null, e => ({ message: extraProblem(e) ?? '' })),
  out: z.string().max(128),
  // a folder the packed file is written to as well: Pack a file's, next to what it packs (project files from before it
  // have none, and one a project kept when the Pack view had a Folder is not sent)
  dir: z.string().max(1024).default(''),
  // project files from before they could be placed have none: Brokkr places the decruncher's working data
  zp: z.number().int().min(2).max(0xff).nullable().default(null),
  decruncherAt: z.number().int().min(0).max(0xffff).nullable().default(null),
  tablesAt: z.number().int().min(0).max(0xffff).nullable().default(null),
  keep: z.array(packRange).max(64).default([]),
  // project files from before them: crunched data in one file, with the decruncher written next to it
  split: z.boolean().default(false),
  decruncher: z.boolean().default(true),
  // project files from before it have none: no limit
  maxSeconds: z.number().positive().max(3600).nullable().default(null),
}).strict();
const blockKinds = ['code', 'data', 'words', 'text', 'table', 'lohi', 'sprite', 'charset', 'bitmap', 'screen', 'music', 'fill', 'basic'] as const satisfies readonly BlockKind[];

export const overrideSchema = z.object({
  start: at,
  end: at,
  // older project files wrote 'bytes'; unknown kinds are data, exactly as analyze() treats them
  type: z.string().max(16).transform((t): BlockKind | 'auto' => (t === 'auto' || (blockKinds as readonly string[]).includes(t) ? t as BlockKind | 'auto' : 'data')),
  props: z.object({
    enc: z.enum(['petscii', 'screen', 'petscii-mixed', 'screen-mixed']).optional(),
    row: z.number().int().min(1).max(256).optional(),
    fmt: z.enum(['hex', 'bin', 'dec']).optional(),
    init: at.optional(),
    play: at.optional(),
    sub: z.string().max(16).optional(),
  }).partial().optional(),
});

export const toolchainSettingsSchema = z.object({
  javaPath: z.string().max(1024),
  kickJar: z.string().max(1024),
  vicePath: z.string().max(1024),
  outDir: z.string().max(128).regex(/^[A-Za-z0-9_.-]+$/, 'output folder must be a plain folder name'),
  kickArgs: z.string().max(1024),
  tassPath: z.string().max(1024),
  tassArgs: z.string().max(1024),
  viceArgs: z.string().max(1024),
  unpackerPath: z.string().max(1024),
  unpackerArgs: z.string().max(1024),
  exomizerPath: z.string().max(1024),
  viceQuicksave: z.string().max(1024),
  editorPath: z.string().max(1024),
  editorArgs: z.string().max(1024),
  musicPlayer: z.enum(['mimir', 'vice', 'deepsid']),
  debugger: z.enum(['retro', 'c64d']),
  retroDebuggerPath: z.string().max(1024),
  retroDebuggerArgs: z.string().max(1024),
  c64DebuggerPath: z.string().max(1024),
  c64DebuggerArgs: z.string().max(1024),
  debuggerWait: z.number().int().min(0).max(60000),
  libraryDir: z.string().max(1024),
  bitmapFormatMc: z.enum(['koala', 'ocp']),
  bitmapFormatHires: z.enum(['art', 'doodle']),
  ultimateHost: z.string().max(255),
  ultimatePassword: z.string().max(128),
  // the MCP server (spec 13.11): a port a program of the user's own may listen on (not the system's, below 1024)
  mcpOn: z.boolean(),
  mcpAccess: z.enum(['read', 'ask', 'write']),
  mcpPort: z.number().int().min(1024).max(65535),
  // the MCP tab's client (core mcp-clients.ts), the arguments typed for it and the command of Other: run in the
  // user's own terminal, as typed (they are the user's, as a command typed in a terminal is)
  mcpClient: z.enum(['claude', 'codex', 'gemini', 'copilot', 'other']),
  mcpClientArgs: z.string().max(2000),
  mcpClientCommand: z.string().max(2000),
  rememberWindow: z.boolean(),
  // Mimir's own picker or Windows' dialog where a file is opened or mounted (picker.ts)
  filePicker: z.enum(['mimir', 'windows']),
});

/** settings:locate: which tool's folder to ask for, and the path in the form (where the dialog opens) */
export const locateSchema = z.object({
  key: z.enum(['javaPath', 'kickJar', 'tassPath', 'vicePath', 'viceQuicksave', 'unpackerPath', 'editorPath', 'exomizerPath', 'retroDebuggerPath', 'c64DebuggerPath']),
  current: z.string().max(1024).optional(),
}).strict();

export const settingsSchema = toolchainSettingsSchema.partial().extend({
  illegal: z.boolean(), detectMusic: z.boolean(), detectGfx: z.boolean(), detectText: z.boolean(), bankTracking: z.boolean(), snapshotZeroPage: z.boolean(), codeIslands: z.boolean(), deepAnalysis: z.boolean(), nameRoutines: z.boolean(),
  mnemonicCase: z.enum(['lower', 'upper']), hexCase: z.enum(['lower', 'upper']),
  bytesPerRow: z.number().int().min(1).max(64), indent: z.number().int().min(0).max(16), commentCol: z.number().int().min(0).max(160),
  basicUpstart: z.boolean(), hwInclude: z.enum(['import', 'inline', 'none']), hwComments: z.boolean(),
  musicAsSid: z.boolean(), gfxBinary: z.boolean(), addrComments: z.boolean(), notesFormat: z.enum(['html', 'txt', 'none']),
  cartOneSource: z.boolean(), assembler: z.enum(['kick', '64tass']),
}).partial();

const fileName = z.string().min(1).max(255);
/** a cartridge's CHIP packet (spec 13.9); an EasyFlash has 128 */
const chip = z.number().int().min(0).max(4095);
/** a cartridge image: at most 16 MB (the largest VICE emulates are 16 MB) */
const crtBytes = z.instanceof(Uint8Array).refine(b => b.length >= 0x40 && b.length <= 16 * 1024 * 1024 + 0x10000, 'not a cartridge image');
/** code the user wrote over the loaded bytes (spec 10.2): what it wrote and what was there, as many bytes */
const patchFields = { name: z.string().min(1).max(64), start: at, end: at, source: z.string().max(400000), lang: z.literal('64tass').optional(), fill: z.enum(['nop', 'keep']), over: z.boolean(), off: z.boolean().optional(), cycles: z.boolean().optional(), at: at.optional(), script: z.string().max(64).optional() };
const base64 = z.string().max(0x20000).regex(/^[A-Za-z0-9+/]*={0,2}$/);
const serializedPatch = z.object({ ...patchFields, bytes: base64, old: base64 })
  .refine(p => p.bytes.length === p.old.length && p.bytes.length > 0, 'the bytes written and the bytes written over differ in length');
const patch = z.object({ ...patchFields, id: z.string().max(64), bytes: z.instanceof(Uint8Array), old: z.instanceof(Uint8Array) })
  .refine(p => p.bytes.length === p.old.length && p.bytes.length > 0 && p.start + p.bytes.length <= 0x10000, 'the bytes written and the bytes written over differ in length');
/** a user script (spec 10.3): its code and its scratchpads, what a pad holds after the last run as many bytes as it is big */
const padFields = { name: z.string().min(1).max(64), start: z.number().int().min(0).max(0xffff), size: z.number().int().min(1).max(0x10000), fill: z.number().int().min(0).max(255).optional(),
  // what it is when the script is run on files (the scratchpad that takes the file, or a result), and the load address of the file in it
  role: z.enum(['file', 'result']).optional(), load: z.number().int().min(0).max(0xffff).optional(),
  src: z.object({ form: z.enum(['asm', 'hex', 'text']), text: z.string().max(400000), screen: z.boolean().optional() }).optional() };
const b64 = z.string().max(0x16000).regex(/^[A-Za-z0-9+/]*={0,2}$/);
const padFits = (p: { start: number; size: number }) => p.start + p.size <= 0x10000;
/** what a script's runs start with: A, X, Y, the status register and zero-page bytes (a word at $00-$fe) */
const reg = z.number().int().min(0).max(255);
const scriptInit = z.object({
  a: reg.optional(), x: reg.optional(), y: reg.optional(), p: reg.optional(),
  zp: z.array(z.object({ at: z.number().int().min(0).max(0xff), value: z.number().int().min(0).max(0xffff), word: z.boolean().optional() })
    .refine(e => (e.word ? e.at <= 0xfe : e.value <= 0xff), 'a zero-page word past $ff, or a byte with a word\'s value')).max(256).optional(),
});
/** the watch list: what the user added (an expression, and a byte, a word, a row of bytes or a pointer) and what the
 *  list found in the code that the user took off (by the operand as the code writes it) */
const scriptWatch = z.array(z.object({ expr: z.string().min(1).max(200), size: z.number().int().min(1).max(256).optional(), ptr: z.boolean().optional() })).max(256);
const scriptFields = { name: z.string().min(1).max(64), lang: z.enum(['kickass', '64tass']), code: z.enum(['js', 'py']).optional(), source: z.string().max(262144), links: z.array(at).max(256).optional(), safe: z.boolean().optional(), init: scriptInit.optional(), machine: z.enum(['c64']).optional(), stopAt: z.string().max(200).optional(), table: z.string().max(65536).optional(), key: z.string().regex(/^Alt\+[1-9]$/).optional(), when: z.enum(['build', 'load']).optional(),
  watch: scriptWatch.optional(), unwatch: z.array(z.string().max(300)).max(1024).optional() };
const serializedScript = z.object({ ...scriptFields, id: z.string().max(64).optional(), pads: z.array(z.object({ ...padFields, bytes: b64.optional(), data: b64.optional() }).refine(padFits, 'a scratchpad past $ffff')).max(64) });
const userScript = z.object({ ...scriptFields, id: z.string().max(64), pads: z.array(z.object({ ...padFields, bytes: z.instanceof(Uint8Array).optional(), data: z.instanceof(Uint8Array).refine(d => d.length <= 0x10000).optional() }).refine(p => padFits(p) && (!p.bytes || p.bytes.length === p.size), 'a scratchpad past $ffff, or its bytes not as many as it holds')).max(64) });
/** memory configuration / VIC bank the code in a range runs with (null: back to detection) */
// the I/O a program starts in (Sindri's Saved.io: register steps, the I flag, the colour RAM as 1000 hex digits)
const startIo = z.object({ steps: z.array(z.object({ at: z.number().int().min(0).max(0xffff), value: z.number().int().min(0).max(0xff).nullable() })).max(4096), interrupts: z.boolean(), color: z.string().regex(/^[0-9a-f]{1000}$/).optional() });
const bankZone = z.object({ start: at, end: at, port: z.number().int().min(0).max(255).nullable().optional(), vicBank: z.number().int().min(0).max(3).nullable().optional() });
/** bytes the program copies elsewhere to run there (spec 8.1b): loaded at start-end (end excluded), run at `to` */
const reloc = z.object({ start: at, end: at, to: at }).refine(r => r.start < r.end && r.end - r.start <= 0x10000, 'a relocated block needs at least one byte');
/** bytes the user called junk (spec 11.7): start-end, end excluded */
/** conditions on breakpoints (spec 13.2c): by the breakpoint's address, the expression that must hold and every n-th time */
const breakConds = z.record(z.string().regex(/^\d{1,9}$/), z.object({ when: z.string().max(400).optional(), every: z.number().int().min(2).max(1000000000).optional() }));
/** what the user said of a stop of the debugger's (spec 13.2e): its name and that it is off, by the stop's key */
const breakInfo = z.record(z.string().regex(/^(\d{1,9}|d\d{1,5}|a\d{1,9}-\d{1,9}|s\d{1,3}-\d{1,3})$/), z.object({ name: z.string().max(60).optional(), off: z.boolean().optional() }));
/** squares of the C64's screen that are watched (spec 13.2g): 8 × 8 pixels of the VIC's picture (384 × 272) from x, y on */
const screenStops = z.array(z.object({ x: z.number().int().min(0).max(376), y: z.number().int().min(0).max(264), on: z.enum(['write', 'drawn', 'none']) })).max(64);
/** breakpoints in the 1541's code (spec 13.2c): addresses of the drive's own memory */
const driveBreaks = z.array(z.number().int().min(0).max(0xffff)).max(4096);
/** the cheats found for the program (spec 13.2d): bytes written over its code (`was`: the byte each replaces) or held at a value */
const byteValue = z.number().int().min(0).max(255);
const cheatShape = { name: z.string().max(120), pokes: z.array(z.object({ at, value: byteValue, was: byteValue.optional() })).min(1).max(256), off: z.boolean().optional(), how: z.string().max(600).optional() };
/** (in the project file, and in the window's project, where each has its id) */
const serializedCheats = z.array(z.object(cheatShape)).max(1024);
/** what runs of the program showed (Project.ran, spec 8.11j): the runs, and the starts and stretches (base64 on disk) */
const ranFrom = z.array(z.object({ by: z.enum(['sindri', 'debugger']), at: z.string().max(64), what: z.string().max(300), starts: z.number().int().min(0), read: z.number().int().min(0) })).max(256);
const serializedRan = z.object({ from: ranFrom, starts: z.string().max(400000), read: z.string().max(400000) });
const ran = z.object({ from: ranFrom, starts: z.array(z.number().int().min(0).max(0xffffff)).max(65536), read: z.array(z.tuple([z.number().int().min(0).max(0xffff), z.number().int().min(1).max(0x10000)])).max(65536) });
const cheats = z.array(z.object({ id: z.string().min(1).max(64), ...cheatShape })).max(1024);
/** memory whose access stops Mimir's own debugger (spec 13.2c): start-end, end excluded */
const accessStops = z.array(z.object({ start: at, end: at, on: z.enum(['write', 'access', 'read', 'change', 'none']), when: z.string().max(400).optional(), every: z.number().int().min(2).max(1_000_000_000).optional() }).refine(s => s.start < s.end && s.end - s.start <= 0x10000, 'a stop on access needs at least one byte')).max(4096);
const junk = z.array(z.object({ start: at, end: at }).refine(j => j.start < j.end && j.end - j.start <= 0x10000, 'a junk area needs at least one byte')).max(65536);
/** bytes the listing shows at another address (spec 10.4): loaded at start-end (end excluded), shown at `to` */
const viewOffsets = z.array(z.object({ start: at, end: at, to: at }).refine(o => o.start < o.end && o.end - o.start <= 0x10000, 'a view offset needs at least one byte')).max(4096);

/** the images mounted with a project, and where a file opened from one came from (spec 13.5t): the image files' paths */
const mediaPath = z.string().min(1).max(4096);
const fileFrom = z.union([
  z.object({ disk: mediaPath, track: z.number().int().min(1).max(42), sector: z.number().int().min(0).max(20) }),
  z.object({ tape: mediaPath, index: z.number().int().min(0).max(0xffff), header: z.boolean().optional() }),
]);
const projectMedia = z.object({ disks: z.array(mediaPath).max(MEDIA_MAX).optional(), disk: z.number().int().min(0).max(MEDIA_MAX - 1).optional(), tapes: z.array(mediaPath).max(MEDIA_MAX).optional(), tape: z.number().int().min(0).max(MEDIA_MAX - 1).optional() });

/** an Assembler project's (Project.asm, spec 10.7): the assembler its sources are written for, and the source Run builds
 *  (a path inside the project's folder, with /) */
const inFolder = z.string().max(1024).refine(p => !/^[\\/]|(^|[\\/])\.\.([\\/]|$)|:/.test(p), 'a path inside the project\'s folder');
/** a SidTracker project's (Project.tracker, spec 10.11): the song that is open, how SidTracker is set (SidTracker reads
 *  that itself, and leaves out what it does not know: here only that it is not larger than it can be), and by song what is
 *  no part of it */
const trackerInfoSchema = z.object({
  song: inFolder.nullable().optional().catch(undefined),
  settings: z.record(z.string().max(64), z.unknown()).refine(s => JSON.stringify(s).length <= 200_000, 'the settings of SidTracker are too many').optional().catch(undefined),
  songs: z.record(inFolder, z.object({
    ranges: z.record(z.string().regex(/^\d{1,4}$/), z.object({ from: z.number().int().min(0).max(4096), to: z.number().int().min(0).max(4096) })).optional().catch(undefined),
    muted: z.number().int().min(0).max(255).optional().catch(undefined), armed: z.number().int().min(0).max(255).optional().catch(undefined),
    transpose: z.number().int().min(-96).max(96).optional().catch(undefined),
  })).optional().catch(undefined),
});
const asmInfo = z.object({
  lang: z.enum(['kickass', '64tass']),
  main: inFolder.nullable().optional(),
  /** more arguments for the assembler in this project, as typed */
  args: z.string().max(1024).nullable().optional(),
  /** the bookmarks in the sources by their ids: a file and line (and the last line of an area), a title, a note and a
   *  colour (one this version does not know is left out, as with the bookmarks on addresses) */
  bookmarks: z.record(z.string().regex(/^[\w-]{1,64}$/), z.object({
    file: inFolder, line: z.number().int().min(1).max(10_000_000), end: z.number().int().min(1).max(10_000_000).optional().catch(undefined),
    title: z.string().max(200), text: z.string().max(20000), color: z.string().max(16).refine(isBookmarkColor).optional().catch(undefined),
  })).optional(),
  /** the project's macro file Mimir builds from the macro library (spec 10.8): its path in the folder, the macros and
   *  collections added (by name), whether the macros the code calls go in too */
  macros: z.object({
    file: inFolder.refine(p => /\.\w+$/.test(p), 'a file\'s path'),
    macros: z.array(z.string().max(100)).max(5000),
    collections: z.array(z.string().max(100)).max(1000),
    called: z.boolean().optional(),
  }).nullable().optional().catch(undefined),
  /** the breakpoints on lines of the sources (spec 10.7, Brytpunktslistan i ett Assembler-projekt): each a file and a
   *  line, the user's name, whether it is switched off, and its condition */
  breakpoints: z.array(z.object({
    file: z.string().min(1).max(260), line: z.number().int().min(1).max(10_000_000), name: z.string().max(60).optional(), off: z.boolean().optional(),
    when: z.string().max(200).optional(), every: z.number().int().min(1).max(1_000_000_000).optional(),
  })).max(256).optional().catch(undefined),
  /** the watchpoints of Mimir's debugger (spec 13.2f in an Assembler project): each a place as the sources say it and a
   *  length, what of it stops the run, its condition, the user's name and whether it is switched off */
  watchpoints: z.array(z.object({
    at: z.string().min(1).max(80), len: z.number().int().min(1).max(0x10000).optional(), on: z.enum(['write', 'access', 'read', 'change', 'none']),
    when: z.string().max(200).optional(), every: z.number().int().min(1).max(1_000_000_000).optional(), name: z.string().max(60).optional(), off: z.boolean().optional(),
  })).max(64).optional().catch(undefined),
  /** the squares of the C64's screen that are watched (spec 13.2g), with the user's name and whether each is off */
  screenStops: z.array(z.object({ x: z.number().int().min(0).max(383), y: z.number().int().min(0).max(271), on: z.enum(['write', 'drawn', 'none']), name: z.string().max(60).optional(), off: z.boolean().optional() })).max(64).optional().catch(undefined),
  /** breakpoints in the 1541's code at addresses of its memory (spec 10.7, Stationens kod bredvid koden) */
  driveBreaks: driveBreaks.optional().catch(undefined),
  /** Spindle's loads (spec 10.7): core keeps what makes sense of them; a path that leads out of the folder, and all is left out */
  spindle: z.unknown().transform(v => { const p = tidySpindle(v); return p && [p.file, ...spindlePaths(p)].every(x => inFolder.safeParse(x).success) ? p : undefined; }).optional(),
  /** the cartridge it is built as (spec 10.7, Cartridge), read in the same way */
  cart: z.unknown().transform(v => { const p = tidyCart(v); return p && [p.file, ...cartPaths(p)].every(x => inFolder.safeParse(x).success) ? p : undefined; }).optional(),
});

/** .mimir on disk (and a .mimir.json, or a .krproj.json saved before the rename) */
export const serializedProjectSchema = z.object({
  format: z.enum(['mimir-project', LEGACY_PROJECT_FORMAT]),
  version: z.literal(1),
  name: z.string().max(255).default('project'),
  // project files from before snapshots were kept have no vsf; a chip of the cartridge says which; a new project has
  // no files until one is opened in it
  // (`from`: the mounted image a file was opened from; one that is none is left out, the file still opens)
  files: z.array(z.object({ name: fileName, load: addr, data: z.string(), vsf: z.string().optional(), chip: chip.optional(), from: fileFrom.optional().catch(undefined) })).max(1024),
  // the images mounted with the project (spec 13.5t); project files from before they were kept, and those with none, have none
  media: projectMedia.nullable().optional().catch(undefined),
  overrides: z.array(overrideSchema).max(100000).default([]),
  entries: z.array(at).max(65536).default([]),
  // project files from before the program start could be set have none
  entryPoint: at.nullable().default(null),
  // $01 at the program start, when Sindri saw another than $37 there; project files from before it, and others, have none
  entryPort: z.number().int().min(0).max(0xff).nullable().optional(),
  // the I/O at the program start, when Sindri saw it differ from READY's
  entryIo: startIo.nullable().optional(),
  labels: record.default({}),
  comments: record.default({}),
  blockComments: record.default({}),
  // project files from before comment lines and blocks existed have none
  notes: notes.default({}),
  // project files from before empty lines could be inserted, and those without one, have none
  blanks: blanks.optional(),
  // project files from before bookmarks have none
  bookmarks: bookmarks.default({}),
  // project files from before zero-page pairs, and those without one, have none
  zpPairs: zpPairs.optional(),
  // project files from before the build scripts could be edited have none
  scripts: scripts.default({}),
  // project files from before build templates, and those without one, have none
  buildTemplate: buildTemplate.optional(),
  // project files from before packing with Exomizer have none
  pack: packPrefsSchema.nullable().default(null),
  // project files from before patches have none
  patches: z.array(serializedPatch).max(4096).default([]),
  // project files from before user scripts, and those without one, have none
  userScripts: z.array(serializedScript).max(256).optional(),
  bankZones: z.array(bankZone).max(100000).default([]),
  // project files from before blocks could be relocated have none
  relocs: z.array(reloc).max(4096).default([]),
  // project files from before blocks could be excluded have none
  excluded: z.array(at).max(65536).default([]),
  // project files from before blocks could be saved as binary files have none
  binary: z.array(at).max(65536).default([]),
  // project files from before junk, and those without any, have none
  junk: junk.optional(),
  // project files from before view offsets, and those without any, have none
  viewOffsets: viewOffsets.optional(),
  // a debugger's breakpoints and watches (spec 13.2b)
  breakpoints: z.array(at).max(4096).optional(),
  watches: z.array(at).max(4096).optional(),
  // memory whose access stops Mimir's own debugger (spec 13.2c)
  accessStops: accessStops.optional(),
  // conditions on breakpoints, by address (spec 13.2c)
  breakConds: breakConds.optional(),
  // breakpoints in the drive's code (spec 13.2c), and the stops' names and which are off (spec 13.2e)
  driveBreaks: driveBreaks.optional(),
  // squares of the C64's screen that are watched (spec 13.2g)
  screenStops: screenStops.optional(),
  breakInfo: breakInfo.optional(),
  // the cheats found for the program (spec 13.2d)
  cheats: serializedCheats.optional(),
  // project files from before cartridges, and those without one, have none
  // (`repaired`: what was wrong with the image as its file had it, when it was put right as it was opened)
  cart: z.object({ name: fileName, data: z.string(), repaired: z.string().max(2000).optional() }).optional(),
  // an Assembler project's (spec 10.7); the others have none
  asm: asmInfo.optional(),
  // a SidTracker project's (spec 10.11); the others have none
  tracker: trackerInfoSchema.optional(),
  // what runs of the program showed (spec 8.11j); project files from before it, and those without one, have none
  ran: serializedRan.optional().catch(undefined),
  settings: settingsSchema.default({}),
});

/** Project as sent by the renderer (bytes as Uint8Array). */
export const projectSchema = z.object({
  format: z.literal('mimir-project'),
  version: z.literal(1),
  name: z.string().max(255),
  files: z.array(z.object({ id: z.string().max(64), name: fileName, load: addr, bytes: z.instanceof(Uint8Array), vsf: z.instanceof(Uint8Array).optional(), chip: chip.optional(), from: fileFrom.optional() })).max(1024),
  media: projectMedia.nullable().optional(),
  overrides: z.array(overrideSchema).max(100000),
  entries: z.array(at).max(65536),
  entryPoint: at.nullable(),
  entryPort: z.number().int().min(0).max(0xff).nullable().optional(),
  entryIo: startIo.nullable().optional(),
  labels: record,
  comments: record,
  blockComments: record,
  notes,
  blanks: blanks.optional(),
  bookmarks,
  zpPairs: zpPairs.optional(),
  scripts,
  buildTemplate: buildTemplate.nullable().optional(),
  pack: packPrefsSchema.nullable().optional(),
  patches: z.array(patch).max(4096),
  userScripts: z.array(userScript).max(256).optional(),
  bankZones: z.array(bankZone).max(100000),
  relocs: z.array(reloc).max(4096),
  excluded: z.array(at).max(65536),
  binary: z.array(at).max(65536),
  junk: junk.optional(),
  viewOffsets: viewOffsets.optional(),
  // a debugger's breakpoints and watches (spec 13.2b)
  breakpoints: z.array(at).max(4096).optional(),
  watches: z.array(at).max(4096).optional(),
  // memory whose access stops Mimir's own debugger (spec 13.2c)
  accessStops: accessStops.optional(),
  // conditions on breakpoints, by address (spec 13.2c)
  breakConds: breakConds.optional(),
  // breakpoints in the drive's code (spec 13.2c), and the stops' names and which are off (spec 13.2e)
  driveBreaks: driveBreaks.optional(),
  // squares of the C64's screen that are watched (spec 13.2g)
  screenStops: screenStops.optional(),
  breakInfo: breakInfo.optional(),
  // the cheats found for the program (spec 13.2d)
  cheats: cheats.optional(),
  cart: z.object({ name: fileName, crt: crtBytes, repaired: z.string().max(2000).optional() }).nullable().optional(),
  asm: asmInfo.nullable().optional(),
  tracker: trackerInfoSchema.nullable().optional(),
  ran: ran.nullable().optional(),
  settings: settingsSchema,
});

export const projectOpenSchema = z.object({ path: z.string().max(4096).optional() }).default({});
export const projectSaveSchema = z.object({ project: projectSchema, path: z.string().max(4096).optional() });
/** a new project's folder (its name is checked again where the folder is made) and the work that moves into it */
export const projectCreateSchema = z.object({
  name: z.string().min(1).max(80),
  parent: z.string().min(1).max(4096),
  project: projectSchema,
  gather: z.object({ exportDir: z.string().max(4096), buildDir: z.string().max(4096), packed: z.string().max(4096) }).partial().strict().optional(),
  git: z.boolean().optional(),
});
export const projectForgetSchema = z.object({ file: z.string().min(1).max(4096) }).strict();
/** the page's answer when its window is to close (closing.ts) */
export const windowCloseSchema = z.object({ close: z.boolean() }).strict();
/** the page's word on an MCP tool call (spec 13.11): that it took it (`ack`), or its answer */
/** Mimir's own picker's answer (spec 13.5v): the paths picked are checked again by picker.ts */
export const pickerAnswerSchema = z.object({ id: z.number().int().min(1), paths: z.array(z.string().min(1).max(4096)).max(4096).nullable(), windows: z.boolean().optional(), run: z.boolean().optional() }).strict();
export const mcpResultSchema = z.object({ id: z.number().int().min(1), ack: z.boolean().optional(), text: z.string().max(1_000_000).optional(), isError: z.boolean().optional(), image: z.string().max(2_000_000).regex(/^[A-Za-z0-9+/]*={0,2}$/).optional() }).strict();
/** `zeroPage`: VICE snapshots open from $0002 (zero page and stack included); `kind`: what the dialog asks for */
export const prgOpenSchema = z.object({ paths: z.array(z.string().max(4096)).max(64).optional(), zeroPage: z.boolean().optional(), kind: z.enum(['prg', 'crt', 'vsf', 'add']).optional() }).default({});
export const diskOpenSchema = z.object({ path: z.string().max(4096).optional(), add: z.boolean().optional(), autorun: z.boolean().optional() }).default({});
export const tapeOpenSchema = z.object({ path: z.string().max(4096).optional(), add: z.boolean().optional() }).default({});
/** the images a project had mounted, to read again (spec 13.5t) */
export const mediaRestoreSchema = z.object({ disks: z.array(mediaPath).max(MEDIA_MAX).optional(), tapes: z.array(mediaPath).max(MEDIA_MAX).optional() }).strict();
export const smartAttachSchema = z.object({ zeroPage: z.boolean().optional(), autorun: z.boolean().optional() }).strict().default({});
export const terminalOpenSchema = z.object({ dir: z.string().min(1).max(4096).optional() }).default({});
// the MCP tab's terminal (pty.ts): its size in characters, its folder, keys typed, a stop
const termCols = z.number().int().min(2).max(1000), termRows = z.number().int().min(1).max(500);
export const termStartSchema = z.object({ cols: termCols, rows: termRows, dir: z.string().min(1).max(4096).optional(), client: z.boolean().optional() }).strict();
export const termWriteSchema = z.object({ id: z.number().int().positive(), data: z.string().max(TERM_WRITE_MAX) }).strict();
export const termResizeSchema = z.object({ id: z.number().int().positive(), cols: termCols, rows: termRows }).strict();
export const termStopSchema = z.object({ id: z.number().int().positive() }).strict();
/** the folder of the export (one of this session) and its first source, a plain .asm name */
export const editorOpenSchema = z.object({ dir: z.string().min(1).max(4096).optional(), file: z.string().min(1).max(255) }).strict();
/** a packed PRG (load address first) for the external unpacker */
export const unpackSchema = z.object({ name: fileName, prg: z.instanceof(Uint8Array).refine(b => b.length >= 3 && b.length <= 0x10002, 'not a PRG') });
export const exportWriteSchema = z.object({
  dir: z.string().max(4096).optional(),
  target: z.enum(['pick', 'temp', 'project', 'home', 'build']).optional(),
  name: z.string().max(64).regex(/^[A-Za-z0-9_-]*$/).optional(),
  files: z.record(z.string().min(1).max(512), z.union([z.string(), z.instanceof(Uint8Array)])),
}).refine(r => !!r.dir !== !!r.target, 'give either dir or target');
/** the sources to assemble: one per project file, and a cartridge's own source after them */
export const buildSchema = z.object({ dir: z.string().min(1).max(4096), entries: z.array(z.string().max(255)).min(1).max(1025), assembler: z.enum(['kick', '64tass']).optional(), args: z.array(z.string().max(1024)).max(64).optional() });
/** what a debugger shows of the program (spec 13.2b): the sources with the bytes their lines made, where it stops
 *  and what it watches. The sources are written next to the PRG, by their file names */
const debugInfo = z.object({
  sources: z.array(z.object({ name: fileName, text: z.string().max(32 * 1024 * 1024), spans: z.array(z.tuple([addr, addr, z.number().int().min(1).max(4_000_000)])).max(0x10000) })).max(64),
  breakpoints: z.array(addr).max(4096).optional(),
  watches: z.array(z.object({ addr, count: z.number().int().min(1).max(256).optional(), format: z.enum(['hex8', 'hex16', 'hex32', 'signed8', 'signed16', 'signed32', 'unsigned8', 'unsigned16', 'unsigned32', 'text']).optional() })).max(4096).optional(),
});
/** `cart`: prgPath is a cartridge image VICE attaches (-cartcrt) */
export const runSchema = z.object({ prgPath: z.string().min(1).max(4096), labelsPath: z.string().max(4096).optional(), start: z.number().int().min(0).max(0xffff).optional(), port: z.number().int().min(0).max(0xff).optional(), io: startIo.optional(), disk: z.string().min(1).max(4096).optional(), tape: z.string().min(1).max(4096).optional(), cart: z.boolean().optional(), debugger: z.boolean().optional(), debug: debugInfo.optional(), sids: z.array(z.number().int().min(0xd420).max(0xdfe0)).max(2).optional() });
const prg = z.instanceof(Uint8Array).refine(b => b.length >= 3 && b.length <= 0x10002, 'not a PRG');
/** the built PRGs (one per project file, in order) and how to pack them */
export const packSchema = z.object({ files: z.array(z.object({ name: fileName, prg })).min(1).max(64), prefs: packPrefsSchema });
/** a file to save with a dialog (the packed PRG, graphics, .byte source): its suggested name and bytes */
/** a music block's .sid for DeepSID: a plain file name (DeepSID keeps it under that name) and a PSID/RSID file */
export const deepSidPlaySchema = z.object({
  name: z.string().regex(/^[A-Za-z0-9_.-]{1,60}\.sid$/, 'not a plain .sid file name'),
  sid: z.instanceof(Uint8Array).refine(b => b.length > 0x7c && b.length <= 0x10000 + 0x7e && (b[0] === 0x50 || b[0] === 0x52) && b[1] === 0x53 && b[2] === 0x49 && b[3] === 0x44, 'not a PSID or RSID file'),
});

/** ultimate:call (spec 13.2i): what is asked of the C64 Ultimate. A disk image is at most a D81 or a G71 with room
 *  to spare, a cartridge at most an EasyFlash's megabyte with its chip headers, a program at most the C64's memory */
const u8 = (max: number, min = 1) => z.instanceof(Uint8Array).refine(b => b.length >= min && b.length <= max, 'empty or too large');
const ultimateDrive = z.enum(['a', 'b']);
const ultimateDisk = z.enum(['d64', 'g64', 'd71', 'g71', 'd81']);
const ultimateStart = z.object({
  disk: z.object({ bytes: u8(2 * 1024 * 1024), type: ultimateDisk, drive: ultimateDrive.optional(), name: z.string().max(260).optional() }).strict().nullable().optional(),
  crt: u8(16 * 1024 * 1024 + 0x10000, 0x40).nullable().optional(),
  prg: u8(0x10002, 3).nullable().optional(),
  run: z.boolean().optional(),
  more: z.array(z.object({ address: z.number().int().min(0).max(0xffff), bytes: u8(0x10000, 0) }).strict()).max(256).optional(),
  type: z.string().max(200).nullable().optional(),
}).strict();
export const ultimateSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('info'), host: z.string().max(255).optional(), password: z.string().max(128).optional() }).strict(),
  z.object({ op: z.literal('find') }).strict(),
  z.object({ op: z.literal('machine'), cmd: z.enum(['reset', 'reboot', 'pause', 'resume', 'menu_button', 'poweroff']) }).strict(),
  z.object({ op: z.literal('start'), start: ultimateStart }).strict(),
  z.object({ op: z.literal('play'), kind: z.enum(['sid', 'mod']), file: u8(8 * 1024 * 1024, 4), song: z.number().int().min(1).max(256).optional() }).strict(),
  z.object({ op: z.literal('mount'), drive: ultimateDrive, image: u8(2 * 1024 * 1024), type: ultimateDisk, mode: z.enum(['readwrite', 'readonly', 'unlinked']).optional() }).strict(),
  z.object({ op: z.literal('drive'), drive: ultimateDrive, cmd: z.enum(['eject', 'reset', 'on', 'off']) }).strict(),
  z.object({ op: z.literal('read'), from: z.number().int().min(0).max(0xffff), to: z.number().int().min(0).max(0xffff), pause: z.boolean().optional() }).strict(),
  z.object({ op: z.literal('write'), parts: z.array(z.object({ address: z.number().int().min(0).max(0xffff), bytes: u8(0x10000) }).strict()).min(1).max(256) }).strict(),
  z.object({ op: z.literal('type'), text: z.string().min(1).max(2000) }).strict(),
  z.object({ op: z.literal('input'), events: z.array(z.union([
    z.object({ kind: z.literal('keyboard'), inputs: z.array(z.enum(ULTIMATE_KEYS as [string, ...string[]])).min(1).max(8), transition: z.enum(['press', 'release', 'tap']) }).strict(),
    z.object({ kind: z.literal('joystick'), port: z.union([z.literal(1), z.literal(2)]), inputs: z.array(z.enum(ULTIMATE_JOY_INPUTS as [string, ...string[]])).min(1).max(7), transition: z.enum(['press', 'release', 'tap']) }).strict(),
    z.object({ kind: z.literal('release_all') }).strict(),
  ])).min(1).max(64) }).strict(),
  z.object({ op: z.literal('key'), codes: z.array(z.number().int().min(0).max(255)).min(1).max(10) }).strict(),
  // eslint-disable-next-line no-control-regex
  z.object({ op: z.literal('mountPath'), drive: ultimateDrive, path: z.string().min(2).max(1024).regex(/^\/[^\u0000-\u001f?#&]*$/), mode: z.enum(['readwrite', 'readonly', 'unlinked']).optional() }).strict(),
  z.object({ op: z.literal('palette'), file: z.string().max(30).regex(/^[a-z0-9][a-z0-9._-]*\.vpl$/), bytes: u8(8192), keep: z.boolean() }).strict(),
  z.object({ op: z.literal('watch'), video: z.boolean(), audio: z.boolean(), memory: z.object({ rate: z.number().min(0).max(50), chars: z.instanceof(Uint8Array).refine(b => b.length === 0x1000, 'not a character ROM').optional() }).strict().optional() }).strict(),
]);

/* The file manager (spec 13.5u). A path has no control characters (a line break in one would be a command of its own
 * to the device's FTP server); what a path may name is the main process' to decide. */
// eslint-disable-next-line no-control-regex
const fmText = (max: number) => z.string().max(max).regex(/^[^\u0000-\u001f\u007f]*$/, 'a control character');
const fmPlace = z.object({ dev: z.enum(['pc', 'ult']), path: fmText(4096), inside: z.boolean().optional(), sub: z.array(z.string().regex(/^\d{1,2}:[0-9a-f]{32}$/)).max(24).optional() }).strict();
const fmIds = z.array(fmText(1024).min(1)).min(1).max(5000);
const fmJob = z.number().int().min(1).max(0x7fffffff);
const fmBytes = (n: number) => z.instanceof(Uint8Array).refine(b => b.length === n, `not ${n} bytes`);
export const filesSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('places') }).strict(),
  z.object({ op: z.literal('list'), at: fmPlace, fresh: z.boolean().optional() }).strict(),
  z.object({ op: z.literal('copy'), from: fmPlace, ids: fmIds, to: fmPlace, move: z.boolean().optional(), over: z.enum(['ask', 'yes', 'skip', 'copy']).optional(), as: z.enum(['plain', 'pc64']).optional(), job: fmJob.optional() }).strict(),
  z.object({ op: z.literal('cancel'), job: fmJob }).strict(),
  z.object({ op: z.literal('delete'), at: fmPlace, ids: fmIds, job: fmJob.optional() }).strict(),
  z.object({ op: z.literal('mkdir'), at: fmPlace, name: fmText(200).min(1), tracks: z.number().int().min(3).max(79).optional() }).strict(),
  z.object({ op: z.literal('mkpart'), at: fmPlace, name: fmText(16).min(1), blocks: z.number().int().min(1).max(3160), from: z.tuple([z.number().int().min(1).max(80), z.number().int().min(0).max(39)]).optional() }).strict(),
  z.object({ op: z.literal('format'), at: fmPlace, id: fmText(1024).min(1) }).strict(),
  z.object({ op: z.literal('locate'), path: fmText(4096).min(1), dialogs: z.union([z.boolean(), z.enum(['tracker', 'paint'])]).optional() }).strict(),
  z.object({ op: z.literal('mimir'), path: fmText(4096).min(1) }).strict(),
  z.object({ op: z.literal('rename'), at: fmPlace, id: fmText(1024).min(1), to: fmText(200), raw: fmBytes(16).optional() }).strict(),
  z.object({ op: z.literal('new'), at: fmPlace, kind: z.enum(['d64', 'd71', 'd81', 't64', 'tap', 'lnx']), file: fmText(200).min(1), name: fmText(24), id: fmText(5) }).strict(),
  z.object({ op: z.literal('read'), at: fmPlace, id: fmText(1024).min(1), disk: z.boolean().optional() }).strict(),
  z.object({ op: z.literal('dir'), at: fmPlace }).strict(),
  z.object({ op: z.literal('setdir'), at: fmPlace, name: fmBytes(16).optional(), id: fmBytes(5).optional(), rows: z.array(fmBytes(30)).max(296).optional() }).strict(),
  z.object({ op: z.literal('validate'), at: fmPlace }).strict(),
  z.object({ op: z.literal('reveal'), at: fmPlace }).strict(),
  z.object({ op: z.literal('packlook'), at: fmPlace, ids: fmIds }).strict(),
  z.object({ op: z.literal('pack'), at: fmPlace, ids: fmIds, to: fmPlace, format: z.enum(['exomizer', 'brokkr', 'fast', 'auto']), effort: z.enum(['fast', 'normal', 'max']), start: z.number().int().min(0).max(0xffff).optional(), one: z.boolean().optional(), name: fmText(200).optional(), over: z.enum(['ask', 'yes', 'skip']).optional(), job: fmJob.optional() }).strict(),
  z.object({ op: z.literal('unpack'), at: fmPlace, ids: fmIds, to: fmPlace, name: fmText(200).optional(), over: z.enum(['ask', 'yes', 'skip']).optional(), job: fmJob.optional() }).strict(),
  // (a C64 picture is 34 KB at most; a megabyte leaves room for what else the window may make)
  z.object({ op: z.literal('put'), at: fmPlace, name: fmText(200).min(1), bytes: z.instanceof(Uint8Array).refine(b => b.length > 0 && b.length <= 1024 * 1024, 'empty or larger than 1 MB'), over: z.enum(['ask', 'yes']).optional() }).strict(),
]);

/** the guide's or the manual's page to print (the manual's has its pictures in it: some tens of MB at most), the name
 *  the dialog suggests and which of the two it is */
export const guidePdfSchema = z.object({ html: z.string().min(1).max(64 * 1024 * 1024), name: fileName.refine(n => /\.pdf$/i.test(n), 'not a .pdf'), doc: z.enum(['guide', 'manual']).optional() });
export const fileSaveSchema = z.object({ name: fileName, bytes: z.instanceof(Uint8Array).refine(b => b.length > 0, 'empty'), title: z.string().max(200).optional(), from: z.enum(['tracker', 'paint']).optional(), to: z.string().min(1).max(4096).optional(), more: z.boolean().optional(),
  beside: z.array(z.object({ ext: z.string().regex(/^[a-z0-9]{1,8}$/), bytes: z.instanceof(Uint8Array).refine(b => b.length > 0 && b.length <= 0x10000, 'empty, or larger than 64 KB') })).max(4).optional(),
  series: z.array(z.instanceof(Uint8Array).refine(b => b.length > 0 && b.length <= 1024 * 1024, 'empty, or larger than 1 MB')).max(600).optional(),
  kinds: z.array(z.object({ ext: z.string().regex(/^[a-z0-9]{1,8}$/), bytes: z.instanceof(Uint8Array).refine(b => b.length > 0 && b.length <= 256 * 1024 * 1024, 'empty, or larger than 256 MB') })).max(4).optional() })
  .refine(r => !r.series || r.from === 'paint', { path: ['series'], message: 'only Paint saves frames' })
  .refine(r => !r.kinds || (r.from === 'paint' && !r.series && !r.beside), { path: ['kinds'], message: 'only Paint saves a picture as one of several kinds' })
  .refine(r => !r.beside || r.from !== 'tracker', { path: ['beside'], message: 'not with SidTracker\'s files' })
  .refine(r => !r.more || r.from === 'tracker', { path: ['more'], message: 'only SidTracker saves in parts' })
  // (SidTracker's: a song with its samples, or ten minutes of sound as a WAV; Paint's: an animation, or a sheet of its frames)
  .refine(r => r.bytes.length <= (r.from ? 256 : 4) * 1024 * 1024, { path: ['bytes'], message: 'larger than 4 MB (256 MB from SidTracker and Paint)' });
/** one more part of a file saved in parts (a set's sound, spec 10.10); no bytes: it is given up */
export const fileSaveMoreSchema = z.object({ id: z.number().int().min(1), bytes: z.instanceof(Uint8Array).refine(b => b.length > 0 && b.length <= 64 * 1024 * 1024, 'empty or larger than 64 MB').optional(), last: z.boolean().optional() }).strict();
/** files a script asks for (gui.openFile): the dialog's title and kinds of file, and whether several may be picked */
export const filePickSchema = z.object({
  title: z.string().max(200).optional(), many: z.boolean().optional(),
  from: z.enum(['script', 'disk', 'ultimate', 'library', 'tracker', 'paint']).optional(), near: z.string().min(1).max(4096).optional(),
  filters: z.array(z.object({ name: z.string().min(1).max(60), extensions: z.array(z.string().regex(/^(\*|[a-z0-9]{1,12})$/)).min(1).max(100) }).strict()).max(20).optional(),
}).strict().default({});
/** the most of a file, and of all the files picked at once, that a script is given */
export const FILE_PICK_MAX = 16 * 1024 * 1024;
export const FILE_PICK_TOTAL = 48 * 1024 * 1024;
/** VICE's quicksave snapshot: `zeroPage` opens it from $0002 */
export const quicksaveSchema = z.object({ zeroPage: z.boolean().optional() }).strict().default({});
/** one of the kept quicksaves, by the id the list gave (13.7b) */
const quicksaveId = z.string().regex(/^[a-z0-9]{1,32}$/);
export const quicksaveEntrySchema = z.object({ id: quicksaveId, zeroPage: z.boolean().optional() }).strict();
export const quicksaveRenameSchema = z.object({ id: quicksaveId, name: z.string().trim().min(1).max(80) }).strict();
export const quicksaveSaveSchema = z.object({ id: quicksaveId }).strict();
export const quicksaveFavouriteSchema = z.object({ id: quicksaveId, on: z.boolean() }).strict();
export const viceAttachSchema = z.object({ host: z.string().max(255).optional(), port: z.number().int().min(1).max(65535).optional() }).default({});
export const viceCommandSchema = z.object({ command: z.string().max(4096) });

/* Git (spec 13.10b): files of the project's repository, from its root; the folder and the remote's branch come from
 * the main process */
const gitPath = z.string().min(1).max(4096);
export const gitPathsSchema = z.object({ paths: z.array(gitPath).min(1).max(20000).optional() }).strict();
export const gitCommitSchema = z.object({ message: z.string().min(1).max(64 * 1024) }).strict();
export const gitRemoteSchema = z.object({ url: z.string().min(1).max(2048) }).strict();
/** a commit, by its hash (never a branch, a tag or another revision git would read) */
const gitHash = z.string().regex(/^[0-9a-f]{7,64}$/i);
export const gitRangeSchema = z.object({ from: gitHash.nullable(), to: gitHash.nullable() }).strict();
export const gitStatusSchema = z.undefined().or(z.object({ log: z.number().int().min(1).max(2000).optional() }).strict());
export const gitDiffSchema = z.object({ path: gitPath, from: gitPath.optional(), staged: z.boolean().optional(), range: gitRangeSchema.optional() }).strict();

/* ---- the library (spec 10.6): a file by its kind and its plain name in that kind's folder, never a path (an
 * instrument's with the folder it is sorted in, "Lead/Acid.mins") ---- */
const libraryKind = z.enum(LIBRARY_KINDS as unknown as [LibraryKind, ...LibraryKind[]]);
/** the folder an instrument is sorted in, a plain name; no other kind has one */
const libraryFolder = z.string().min(1).max(60).refine(isLibraryFolderName, 'not a plain folder name');
const folderFits = (r: { kind: LibraryKind; folder?: string }) => r.folder == null || r.kind === 'instruments';
/** a colour table's colours a row, and how a table's values are written */
const libraryRow = z.number().int().min(1).max(LIBRARY_ROW_MAX);
const libraryAs = z.enum(['bytes', 'words', 'lohi']);
const colorNo = z.number().int().min(0).max(15);
const libraryColors = z.object({ bg: colorNo, fg: colorNo, mc1: colorNo, mc2: colorNo }).strict();
/** a file's name in the library without its extension: no folder in it (main makes it safe and unique) */
const libraryStem = z.string().trim().min(1).max(200).refine(s => !/[\\/]/.test(s) && s !== '.' && s !== '..', 'a folder in the name');
export const libraryAddSchema = z.object({
  kind: libraryKind,
  stem: libraryStem,
  folder: libraryFolder.optional(),
  /** a bitmap's: the program's format its file is in */
  format: z.enum(CONV_FORMAT_LIST as unknown as [ConvFormat, ...ConvFormat[]]).optional(),
  bytes: z.instanceof(Uint8Array).refine(b => b.length > 0, 'empty'),
  entry: z.object({
    name: z.string().max(200),
    from: z.object({ text: z.string().max(400).optional(), project: z.string().max(400).optional(), file: z.string().max(400).optional(), disk: z.string().max(400).optional(), start: z.number().int().min(0).max(0xffff).optional(), end: addr.optional() }).strict().optional(),
    mc: z.boolean().optional(),
    colors: libraryColors.optional(),
    digi: z.object({ nmi: z.boolean(), hz: z.number().min(0).max(1e6), irq: z.object({ handler: z.number().int().min(0).max(0xffff), kernal: z.boolean() }).strict().optional() }).strict().optional(),
    busy: z.array(z.tuple([z.number().int().min(0).max(0xffff), addr])).max(256).optional(),
    row: libraryRow.optional(),
    as: libraryAs.optional(),
    /** a snapshot's: the disks and tapes mounted when it was taken, and the pulse the tape stood at */
    media: z.object({ disks: z.array(mediaPath).max(MEDIA_MAX).optional(), disk: z.number().int().min(0).optional(), tapes: z.array(mediaPath).max(MEDIA_MAX).optional(), tape: z.number().int().min(0).optional(), tapePos: z.number().int().min(0).optional() }).strict().optional(),
  }).strict(),
}).strict().refine(r => r.bytes.length <= libraryMaxBytes(r.kind), 'more than a file of its kind holds').refine(folderFits, 'only instruments are sorted in folders');
export const libraryImportSchema = z.object({ items: z.array(libraryAddSchema).min(1).max(LIBRARY_IMPORT_MAX) }).strict();
export const libraryFileSchema = z.object({ kind: libraryKind, file: z.string().min(1).max(255) }).strict().refine(r => isLibraryFileName(r.kind, r.file), 'not a plain file name of the kind');
export const libraryUpdateSchema = z.object({ kind: libraryKind, file: z.string().min(1).max(255), name: z.string().max(200).optional(), stem: libraryStem.optional(), folder: libraryFolder.optional(), mc: z.boolean().optional(), colors: libraryColors.optional(), row: libraryRow.nullable().optional(), as: libraryAs.optional() }).strict()
  .refine(r => isLibraryFileName(r.kind, r.file), 'not a plain file name of the kind').refine(folderFits, 'only instruments are sorted in folders');
/** the playlists of the library's SIDs: a name and its tunes, each a plain file name of the SIDs with its bytes' hash */
export const libraryPlaylistsSchema = z.object({ playlists: z.array(z.object({
  name: z.string().trim().min(1).max(PLAYLIST_NAME_MAX),
  tunes: z.array(z.object({ file: z.string().min(1).max(255).refine(f => isLibraryFileName('sid', f), 'not a plain .sid file name'), hash: z.string().regex(/^[0-9a-f]{8}$/), song: z.number().int().min(0).max(255).optional() }).strict()).max(PLAYLIST_TUNES_MAX),
}).strict()).max(PLAYLISTS_MAX) }).strict();
export const libraryRevealSchema = z.object({ kind: libraryKind.optional(), file: z.string().min(1).max(255).optional() }).strict()
  .refine(r => r.file == null || (r.kind != null && isLibraryFileName(r.kind, r.file)), 'not a plain file name of the kind');
const scriptFile = z.string().min(1).max(130).refine(isScriptFileName, 'not a plain name of a script\'s file');
export const scriptsSaveSchema = z.object({ file: scriptFile, text: z.string().max(SCRIPT_FILE_MAX), was: scriptFile.optional(), keep: z.boolean().optional() }).strict();
export const scriptsFileSchema = z.object({ file: scriptFile }).strict();
/** the folder of scripts shown, or one script's file in it */
export const scriptsRevealSchema = z.object({ file: scriptFile.optional() }).strict();
/* ---- the macro and code libraries (spec 10.8): a file by its kind and plain name in that kind's folder ---- */
const codelibKind = z.enum(['macro', 'code', 'reasm']);
const codelibFile = z.string().min(1).max(130).refine(isCodeLibFileName, 'not a plain file name of the libraries');
/** a macro's name in a collection */
const codelibMacro = z.string().min(1).max(CODE_LIB_NAME_MAX).regex(/^[A-Za-z_]\w*$/, 'not a macro\'s name');
export const codelibFileSchema = z.object({ kind: codelibKind, file: codelibFile, macro: codelibMacro.optional() }).strict();
export const codelibSaveSchema = z.object({
  kind: codelibKind,
  name: z.string().trim().min(1).max(CODE_LIB_NAME_MAX),
  code: z.string().max(CODE_LIB_FILE_MAX),
  lang: z.enum(['kickass', '64tass']),
  description: z.string().max(CODE_LIB_DESCRIPTION_MAX),
  color: z.string().max(7).refine(isBookmarkColor, 'not a colour').optional(),
  from: z.string().max(500).optional(),
  was: codelibFileSchema.optional(),
  into: z.union([z.object({ file: codelibFile }).strict(), z.object({ name: z.string().trim().min(1).max(CODE_LIB_NAME_MAX) }).strict()]).optional(),
  collection: z.boolean().optional(),
}).strict();
export const codelibRevealSchema = z.object({ kind: codelibKind, file: codelibFile.optional() }).strict();
export const codelibImportSchema = z.object({ kind: codelibKind }).strict();
export const codelibExportSchema = z.object({
  macros: z.array(codelibFileSchema).min(1).max(5000),
  to: z.union([z.literal('file'), z.literal('again'), z.object({ collection: z.string().trim().min(1).max(CODE_LIB_NAME_MAX) }).strict()]),
  lines: z.boolean(),
  move: z.boolean().optional(),
  force: z.boolean().optional(),
}).strict();
export const libraryPickSchema = z.object({ current: z.string().max(1024).optional() }).strict();

/* the Assembler (spec 10.7): a folder, and a file by its path inside it (assembler.ts inFolder checks it again) */
const asmDir = z.string().min(1).max(4096);
const asmPath = z.string().min(1).max(1024).refine(p => !/^[\/]|^[A-Za-z]:|(^|[\/])\.\.?([\/]|$)/.test(p), 'not a path inside the folder');
/** the most a source may hold (a file the Assembler writes) */
export const ASM_TEXT_MAX = 8 * 1024 * 1024;
export const asmOpenSchema = z.object({ path: asmDir.optional() }).strict();
export const asmCreateSchema = z.object({ name: z.string().min(1).max(200), parent: asmDir, files: z.record(asmPath, z.string().max(ASM_TEXT_MAX)).refine(f => Object.keys(f).length <= 16, 'too many files') }).strict();
export const asmDirSchema = z.object({ dir: asmDir }).strict();
export const asmReadSchema = z.object({ dir: asmDir, path: asmPath, as: z.enum(['text', 'bytes']).optional() }).strict();
/** a file the sources import from outside the folder, as they name it, and the library folders to look in */
export const asmOutsideSchema = z.object({ dir: asmDir, path: z.string().min(1).max(4096), libdirs: z.array(z.string().min(1).max(4096)).max(16).optional() }).strict();
export const asmWriteSchema = z.object({ dir: asmDir, path: asmPath, text: z.string().max(ASM_TEXT_MAX).optional(), bytes: z.instanceof(Uint8Array).refine(b => b.length <= ASM_WRITE_MAX, 'more than 16 MB').optional() }).strict()
  .refine(r => (r.text == null) !== (r.bytes == null), 'a text or bytes, one of them');
/** the most a data file the Assembler reads for a block holds (a .sid of all 64 KB with its header) */
export const ASM_DATA_MAX = 0x10000 + 0x100;
/** the most a file the Assembler writes of bytes holds: a block's file, a release's disk, tape or cartridge image */
export const ASM_WRITE_MAX = 16 * 1024 * 1024;
export const asmPickDataSchema = z.object({ dir: asmDir, kind: z.enum(['sprite', 'charset', 'bitmap', 'screen', 'music', 'data', 'picture', 'anim', 'spindle']) }).strict();
export const asmPickImportSchema = z.object({ dir: asmDir, image: z.boolean().optional() }).strict();
/** the most a file Import reads holds (a TAP of a whole tape), and all of them together */
export const ASM_IMPORT_MAX = 32 * 1024 * 1024;
export const ASM_IMPORT_TOTAL = 128 * 1024 * 1024;
export const asmChangeSchema = z.discriminatedUnion('op', [
  z.object({ dir: asmDir, op: z.literal('file'), path: asmPath, text: z.string().max(ASM_TEXT_MAX).optional() }).strict(),
  z.object({ dir: asmDir, op: z.literal('folder'), path: asmPath }).strict(),
  z.object({ dir: asmDir, op: z.literal('rename'), path: asmPath, to: asmPath }).strict(),
  z.object({ dir: asmDir, op: z.literal('remove'), path: asmPath }).strict(),
]);
export const asmRevealSchema = z.object({ dir: asmDir, path: asmPath.optional() }).strict();
