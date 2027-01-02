/* Registers the IPC allowlist (spec 13.4). Every request is checked for a trusted sender and
 * validated with zod before it touches the file system or starts a process. */
import { app, BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent, type OpenDialogOptions, type SaveDialogOptions, type WebContents } from 'electron';
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { guessAssembler, PROJECT_EXT, projectFileName, type AssemblerId } from '@mimir/core';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import { assertEntryName, type PathPolicy } from './paths';
import { z, type ZodTypeAny } from 'zod';
import { CHANNELS, type AsmPickDataRequest, type AsmPickDataResult, type AsmPickImportResult, type AsmPickResult, type InvokeChannel, type ExportWriteResult, type LocateResult, type FileSaveResult, type FilePickResult, type GuidePdfResult, type ProjectCreateResult, type ProjectHome, type ProjectOpenResult, type ProjectParentResult, type ProjectSaveResult, type PrgOpenKind, type SmartAttachResult } from '../../shared/ipc';
import { SMART_EXTENSIONS, smartPlan } from '../../shared/smart-attach';
import { recentKindOfPicked, type RecentFolders, type RecentKind } from './recent';
import type { FilePicker } from './picker';
import { pickerAnswerSchema } from './schemas';
import type { KnownMedia } from './media-known';
import type { SettingsStore } from './settings';
import { createProjectFolder, gatherWork, homeOf, nearestFolder, renameProjectFile, type ProjectStore } from './projects';
import { PROJECT_FOLDERS } from '../../shared/projects';
import { createBuildFolder, readDiskImage, readDiskImages, readPrgFiles, readTapeImage, readTapeImages, readProjectFile, restoreMedia, writeExportFolder, writeProjectFile, type ExportWatcher } from './project-fs';
import { buildWithAssembler, c64Roms, currentEditor, identifyWithTool, keepPacked, openInEditor, openTerminal, packWithBrokkr, packWithExomizer, runInDebugger, runInVice, unpackWithTool } from './toolchain';
import { viceAttach, viceCommand } from './vice-monitor';
import { quicksaveFileName, quicksaveFiles, quicksaveInfo, readQuicksave, type QuicksaveHistory, type QuicksaveWatcher } from './quicksave';
import { charRomFiles, readCharRom } from './chargen';
import { playInDeepSid } from './deepsid';
import { ultimateCall } from './ultimate';
import type { Files } from './files';
import { htmlToPdf, pdfPages } from './print-pdf';
import { findInFolder, startFolder, toolLook } from './locate';
import { isPaintFile, openC64File, PAINT_OPENS, PICTURE_FILE_EXT, SPRITE_ANIM_EXT, TRK_FORMAT } from '@mimir/core';
import { writeFileSafe } from './safe-write';
import { PartSaver } from './save-parts';
import { findEditors } from '@mimir/core/node';
import { openedPrg } from './project-fs';
import {
  buildSchema, deepSidPlaySchema, ultimateSchema, filesSchema, diskOpenSchema, locateSchema, mediaRestoreSchema, tapeOpenSchema, editorOpenSchema, exportWriteSchema, fileSaveSchema, fileSaveMoreSchema, guidePdfSchema, packSchema, prgOpenSchema, projectCreateSchema, projectForgetSchema, projectOpenSchema, projectSaveSchema, quicksaveEntrySchema, quicksaveFavouriteSchema, quicksaveRenameSchema, quicksaveSaveSchema,
  quicksaveSchema, runSchema, smartAttachSchema, terminalOpenSchema, termResizeSchema, termStartSchema, termStopSchema, termWriteSchema, unpackSchema, toolchainSettingsSchema, viceAttachSchema, viceCommandSchema, windowCloseSchema, mcpResultSchema,
  gitCommitSchema, gitDiffSchema, gitPathsSchema, gitRangeSchema, gitRemoteSchema, gitStatusSchema,
  scriptsFileSchema, scriptsRevealSchema, scriptsSaveSchema, libraryAddSchema, libraryImportSchema, libraryFileSchema, libraryPlaylistsSchema, libraryPickSchema, libraryRevealSchema, libraryUpdateSchema, codelibExportSchema, codelibFileSchema, codelibImportSchema, codelibRevealSchema, codelibSaveSchema,
} from './schemas';
import type { LibraryStore } from './library';
import type { CodeLibStore } from './code-library';
import type { ScriptStore } from './scripts';
import { initRepository, type GitService } from './git';
import { answerClose } from './closing';
import type { McpService } from './mcp';
import type { PtyOwner, PtyService } from './pty';
import { changeInFolder, createAsmFolder, inFolder, listFolder, readInFolder, readOutside, writeInFolder, type AsmStore } from './assembler';
import { FILE_PICK_MAX, FILE_PICK_TOTAL, filePickSchema, ASM_DATA_MAX, ASM_IMPORT_MAX, ASM_IMPORT_TOTAL, asmPickImportSchema, asmChangeSchema, asmCreateSchema, asmDirSchema, asmOpenSchema, asmPickDataSchema, asmOutsideSchema, asmReadSchema, asmRevealSchema, asmWriteSchema } from './schemas';

export interface IpcDeps {
  /** the project file Windows gave Mimir (a double-click), told once; null: none */
  askedProject: () => string | null;
  /** the MCP server (spec 13.11): started and stopped as the settings say */
  mcp: McpService;
  /** the MCP tab's terminal (spec 13.11): a window's own, with the AI client of the settings in it */
  pty: PtyService;
  policy: PathPolicy;
  settings: SettingsStore;
  watcher: ExportWatcher;
  /** the folder each dialog was last used in (they open there again, also after a restart) */
  recent: RecentFolders;
  /** the disk and tape images the user mounted from a dialog: a project gets these back as it opens (spec 13.5t) */
  media: KnownMedia;
  /** true for the app's own renderer (dev server or the packaged index.html) */
  isTrustedUrl: (url: string) => boolean;
  /** watches VICE's quicksave snapshot (the files follow the setting) */
  quicksave: QuicksaveWatcher;
  /** the newest quicksaves, kept with names */
  history: QuicksaveHistory;
  /** the project of this run, the projects opened last and what was worked on last */
  projects: ProjectStore;
  /** git in the repository of the project that is open */
  git: GitService;
  /** the library's folder (spec 10.6) */
  library: LibraryStore;
  /** the macro and code libraries, files in its folders Macros and Code (spec 10.8) */
  codelib: CodeLibStore;
  /** the library's scripts, files in its folder Scripts (spec 10.3) */
  scripts: ScriptStore;
  /** the folders opened in the Assembler (spec 10.7), and the watcher of the one open there (fs:changed) */
  asm: AsmStore;
  asmWatcher: ExportWatcher;
  /** a file or folder moved to the Recycle Bin */
  trash: (path: string) => Promise<void>;
  /** the file manager (spec 13.5u): this computer's folders, the C64 Ultimate's over FTP, what disk images hold */
  files: Files;
  /** Mimir's own file picker (spec 13.5v): the window asked for files in place of Windows' dialog */
  picker: FilePicker;
}

const windowOf = (wc: WebContents) => BrowserWindow.fromWebContents(wc) ?? undefined;

/** what the save dialog calls a file, by its extension */
const SAVE_KINDS: Record<string, string> = {
  prg: 'C64 program', bin: 'Binary data', '64c': 'Charset with load address', kla: 'Koala Painter picture', art: 'Art Studio picture',
  png: 'PNG image', asm: 'Assembler source',
  // (the Assembler's Export, spec 10.7)
  vs: 'VICE labels', sym: 'Symbols', h: 'C header', bas: 'BASIC program as text', txt: 'Text', lst: 'Listing',
  // (its Export to a disk image)
  spr: 'Sprites',
  d64: 'Disk image (1541)', d81: 'Disk image (1581)',
  // (SidTracker, spec 10.10)
  mtrk: 'SidTracker song', mins: 'SidTracker instrument', sid: 'SID music', wav: 'Sound (WAV)',
  // (Paint, spec 10.12)
  mpnt: 'Paint picture', koa: 'Koala Painter picture', mpic: 'Art Studio picture', ddl: 'Doodle picture', ifl: 'IFLI picture', fun: 'FunPaint II picture', mchr: 'Picture made of characters', mspr: 'Picture made of sprites', msan: 'Sprite animation', gif: 'Animated GIF', dd: 'Doodle picture', ocp: 'Advanced Art Studio picture', drl: 'Drazlace picture', fli: 'FLI Designer picture', bml: 'Blackmail FLI picture', afl: 'AFLI picture', gun: 'Gunpaint picture', fp2: 'FunPaint II picture',
  scr: 'Screen', col: 'Colours', vpl: 'VICE and C64 Ultimate palette', gpl: 'GIMP palette', pal: 'Palette (JASC)', act: 'Photoshop palette', hex: 'Palette as text',
};

/** whether the file is one of SidTracker's songs (spec 10.10), by its name and how it begins: the only files saved over
 *  with no dialog */
function isTrackerSong(path: string): boolean {
  if (!/\.mtrk$/i.test(path)) return false;
  try {
    const f = openSync(path, 'r');
    try { const b = Buffer.alloc(80), n = readSync(f, b, 0, 80, 0); return b.toString('utf8', 0, n).includes(`"format": "${TRK_FORMAT}"`); } finally { closeSync(f); }
  } catch { return false; }
}

/** The pictures Paint's dialogs gave it since Mimir was started, which it may write again with no dialog (spec 10.12), and those in
 *  a folder that is open (a picture of an Assembler project's); a file of its own kind it may as well, known by its name and how
 *  it begins. */
const paintPaths = new Set<string>();
function isPaintPicture(path: string, policy: PathPolicy): boolean {
  if (paintPaths.has(path.toLowerCase()) || (policy.isAllowed(path) && PAINT_OPENS.includes(extname(path).slice(1).toLowerCase()))) return existsSync(path);
  if (!/\.mpnt$/i.test(path)) return false;
  try {
    const f = openSync(path, 'r');
    try { const b = Buffer.alloc(9), n = readSync(f, b, 0, 9, 0); return n === 9 && isPaintFile(new Uint8Array([...b, 0])); } finally { closeSync(f); }
  } catch { return false; }
}

/** the files Import reads (the Assembler, spec 10.7), by what they are: the dialog's filters */
const ASM_IMPORT_EXT = {
  sources: ['asm', 's', 'inc', 'a', 'i', 'src', 'tas', 'a65', 'lib', '65s', 'asm65'],
  programs: ['prg', 'p00'],
  images: ['d64', 'g64', 'd81', 'tap', 't64'],
  pictures: ['png', 'gif', 'bmp', 'jpg', 'jpeg', 'webp', 'kla', 'koa', 'ocp', 'art', 'dd', 'ddl', 'mpic', 'spr', 'spd', 'chr', '64c', 'fnt', 'sid'],
  texts: ['vs', 'sym', 'lbl', 'labels', 'h', 'c', 'txt', 'md', 'hex', 'bas'],
  data: ['bin', 'raw', 'dat'],
};

/** the open dialog of Insert block (the Assembler, spec 10.7) for each kind of block: what it is, its files */
const ASM_PICK: Record<AsmPickDataRequest['kind'], { what: string; name: string; ext: string[] }> = {
  sprite: { what: 'sprites', name: 'Sprites (raw, with or without a load address)', ext: ['spr', 'bin', 'raw', 'prg'] },
  charset: { what: 'charset', name: 'Charsets (raw, or .64c with a load address)', ext: ['64c', 'chr', 'bin', 'raw', 'prg'] },
  bitmap: { what: 'bitmap', name: 'Pictures and bitmaps (Koala, Advanced Art Studio, Art Studio, Doodle, raw)', ext: ['kla', 'koa', 'ocp', 'art', 'dd', 'ddl', 'mpic', 'bin', 'raw', 'prg'] },
  screen: { what: 'screen', name: 'Screens (1000 bytes)', ext: ['bin', 'scr', 'raw', 'prg'] },
  music: { what: 'music', name: 'SID music (PSID or RSID)', ext: ['sid'] },
  data: { what: 'data', name: 'Data', ext: ['bin', 'raw', 'dat', 'prg'] },
  spindle: { what: 'Spindle disk', name: 'Texts, saved screens and disks', ext: ['txt', 'seq', 'd64', 'art', 'prg', 'bin', 'scr'] },
  picture: { what: 'template', name: 'C64 pictures (Koala, Art Studio, Doodle, FLI, AFLI, Gunpaint, Funpaint, Drazlace …)', ext: [...Object.values(PICTURE_FILE_EXT).flat(), 'prg'] },
  anim: { what: 'template', name: 'Sprite animations exported from Paint', ext: [SPRITE_ANIM_EXT] },
};

/** the folder a dialog of the File menu's choices starts in and is kept for: a cartridge's and a snapshot's their own,
 *  any other's the programs' */
const OPEN_RECENT: Record<'any' | PrgOpenKind, RecentKind> = { any: 'prg', prg: 'prg', add: 'prg', crt: 'crt', vsf: 'vsf' };

/** the open dialog for each of the File menu's choices (`any`: Ctrl+O, Open PRG… elsewhere): a cartridge or a snapshot
 *  is one file, a project of its own */
const OPEN_KINDS: Record<'any' | PrgOpenKind, { title: string; name: string; extensions: string[]; many: boolean }> = {
  any: { title: 'Open PRG files', name: 'C64 programs, VICE snapshots and cartridges', extensions: ['prg', 'PRG', 'vsf', 'VSF', 'crt', 'CRT'], many: true },
  prg: { title: 'Open PRG files', name: 'C64 programs', extensions: ['prg', 'PRG'], many: true },
  crt: { title: 'Open a cartridge', name: 'C64 cartridges', extensions: ['crt', 'CRT'], many: false },
  vsf: { title: 'Open a VICE snapshot', name: 'VICE snapshots', extensions: ['vsf', 'VSF'], many: false },
  add: { title: 'Add PRG files to the project', name: 'C64 programs', extensions: ['prg', 'PRG'], many: true },
};

/** Windows' own open dialog */
async function windowsPick(e: IpcMainInvokeEvent, options: OpenDialogOptions): Promise<string[]> {
  const win = windowOf(e.sender);
  const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  return r.canceled ? [] : r.filePaths;
}

/** the assembler a source on disk is likely written for (its first 256 KB read): Kick Assembler or 64tass */
async function sourceAssembler(path: string): Promise<AssemblerId> {
  try { return guessAssembler((await readFile(path, 'utf8')).slice(0, 256 * 1024)); } catch { return 'kick'; }
}

export function registerIpc(deps: IpcDeps): void {
  const { policy, settings, watcher, recent, media, quicksave, history, projects, git, library, codelib, scripts, asm, asmWatcher, trash } = deps;
  quicksave.watch(quicksaveFiles(settings.get().viceQuicksave));
  // the quicksave there is now (from before the app started, or in a newly set file) joins the kept ones
  const keepCurrent = () => quicksaveInfo(quicksaveFiles(settings.get().viceQuicksave)).then(i => (i.found && i.saved ? history.add(i.path, i.saved) : null)).catch(() => null);
  let kept = keepCurrent();
  /** the folder last picked in a dialog: where the terminal opens when the renderer names none */
  let lastChosen: string | null = null;
  /** a folder the user picked: allowed for this session, and where this kind of dialog opens next time */
  const chose = (dir: string, kind: RecentKind, remember = dir) => { lastChosen = policy.allow(dir); recent.remember(kind, remember); return lastChosen; };
  /** files (or a folder) picked: in Mimir's own picker (spec 13.5v), else, as the setting says or when the picker asks
   *  for it, in Windows' own dialog */
  const pickPaths = async (e: IpcMainInvokeEvent, options: OpenDialogOptions): Promise<string[]> => (await pickOrRun(e, options)).paths;
  /** as pickPaths, with Auto Run offered in Mimir's picker when `run` (`run` in the answer: it was picked; Windows'
   *  dialog has no Auto Run) */
  const pickOrRun = async (e: IpcMainInvokeEvent, options: OpenDialogOptions, run = false): Promise<{ paths: string[]; run: boolean }> => {
    if (settings.get().filePicker !== 'windows') {
      const r = await deps.picker.ask(e.sender, options, false, null, run);
      if ('paths' in r) return { paths: r.paths, run: !!r.run };
    }
    return { paths: await windowsPick(e, options), run: false };
  };
  /** a file to save as: in Mimir's own picker (spec 13.5v), else, as the setting says or when the picker asks for it,
   *  in Windows' own Save dialog; the answer as Windows' dialog gives it (a name given alone starts in the documents
   *  folder) */
  const saveDialog = async (e: IpcMainInvokeEvent, options: SaveDialogOptions): Promise<{ canceled: boolean; filePath?: string }> => {
    if (settings.get().filePicker !== 'windows') {
      const r = await deps.picker.ask(e.sender, options, true, app.getPath('documents'));
      if ('paths' in r) return r.paths[0] ? { canceled: false, filePath: r.paths[0] } : { canceled: true };
    }
    const win = windowOf(e.sender);
    return win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options);
  };
  /** files picked in a dialog of `kind`: its folder is kept for that dialog, and for the dialog of each file's own kind
   *  (a disk picked in Smart attach or in Ctrl+O: the disks' dialog opens there next time) */
  const choseFiles = (paths: string[], kind: RecentKind) => {
    if (!paths.length) return;
    chose(dirname(paths[0]), kind);
    for (const p of paths) { const k = recentKindOfPicked(p); if (k && k !== kind) recent.remember(k, dirname(p)); }
    recent.remember(kind, dirname(paths[0]));
  };
  const pick = async (e: IpcMainInvokeEvent, kind: RecentKind, options: OpenDialogOptions) => (await pickRun(e, kind, options)).paths;
  /** as pick, with Auto Run offered when `run` */
  const pickRun = (e: IpcMainInvokeEvent, kind: RecentKind, options: OpenDialogOptions, run = false) => {
    const start = recent.folder(kind);
    return pickOrRun(e, start ? { ...options, defaultPath: start } : options, run);
  };

  const handle = <S extends ZodTypeAny>(channel: InvokeChannel, schema: S, fn: (req: z.output<S>, e: IpcMainInvokeEvent) => Promise<unknown> | unknown) => {
    ipcMain.handle(channel, async (e, raw: unknown) => {
      if (!deps.isTrustedUrl(e.senderFrame?.url ?? '')) throw new Error(`${channel}: request from an untrusted page`);
      const parsed = schema.safeParse(raw);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(`${channel}: invalid request (${issue?.path.join('.') || 'value'}: ${issue?.message})`);
      }
      return fn(parsed.data, e);
    });
  };

  /** work on the project `home` from now on: its folder may be written to, and it is the one opened last (the kind of the
   *  project `p` is kept for the start screen) */
  const enter = (home: ProjectHome, p: { asm?: unknown; tracker?: unknown }) => { policy.allow(home.dir); projects.enter(home, !!p.asm, !p.asm && !!p.tracker); return home; };

  handle(CHANNELS.projectOpen, projectOpenSchema, async (req, e): Promise<ProjectOpenResult | null> => {
    // a project opened before needs no dialog: the start screen lists those (from this store, never from the renderer)
    let path = req.path ? (projects.isRecent(req.path) ? req.path : policy.assert(req.path, 'Project file')) : null;
    if (!path) {
      const [picked] = await pick(e, 'project', { title: 'Open Mimir project', properties: ['openFile'], filters: [{ name: 'Mimir projects', extensions: [PROJECT_EXT, 'json'] }] });
      if (!picked) return null;
      path = picked;
      chose(dirname(path), 'project');
    }
    const project = await readProjectFile(path);
    return { path, project, home: enter(homeOf(path), project) };
  });

  handle(CHANNELS.projectStart, z.undefined().or(z.object({}).strict()), () => projects.start());
  // the project file Windows gave Mimir (index.ts): its folder is open in this session, as one picked in a dialog
  handle(CHANNELS.projectAsked, z.undefined().or(z.object({}).strict()), () => {
    const file = deps.askedProject();
    if (file) policy.allow(dirname(file));
    return file;
  });
  handle(CHANNELS.projectRename, z.undefined().or(z.object({}).strict()), async (): Promise<ProjectHome> => {
    if (!projects.current) throw new Error('No project is open');
    const home = await renameProjectFile(projects.current);
    projects.renamed(home);
    return home;
  });
  handle(CHANNELS.projectParent, z.undefined().or(z.object({}).strict()), async (_req, e): Promise<ProjectParentResult | null> => {
    // it opens where the suggested folder is, or the nearest folder above it while it is not made yet (Documents\Mimir
    // before the first project); a folder that is not there is not offered to be made (promptToCreate asked at once)
    const [picked] = await pickPaths(e, { title: 'Folder for the new project', defaultPath: nearestFolder(projects.parent()), properties: ['openDirectory', 'createDirectory'] });
    return picked ? { dir: policy.allow(picked) } : null;
  });
  handle(CHANNELS.projectCreate, projectCreateSchema, async (req): Promise<ProjectCreateResult> => {
    // the folder for new projects the store suggests (the documents folder's Mimir, or where the last one went), or one
    // picked in this session
    const parent = req.parent === projects.parent() ? req.parent : policy.assert(req.parent, 'The folder for the new project');
    // the work without a project comes from folders of this session (an export, the app's build and pack folders)
    const gather = req.gather ?? {};
    for (const p of [gather.exportDir, gather.buildDir, gather.packed]) if (p) policy.assert(p, 'The work to move into the project');
    const home = await createProjectFolder(parent, req.name);
    await writeProjectFile(home.file, { ...req.project, name: req.project.name || home.name });
    const moved = await gatherWork(home, gather);
    projects.rememberParent(parent);
    enter(home, req.project);
    if (moved.source) watcher.watch(moved.source);
    // a repository asked for: the project is made whatever happens to it, and the result says how it went
    if (!req.git) return { home, moved };
    const version = await git.version();
    const outcome = version
      ? await initRepository(version.path, home.dir).then(r => r.outcome, (e: unknown) => ({ ok: false, root: home.dir, nested: null, message: e instanceof Error ? e.message : String(e) }))
      : { ok: false, root: home.dir, nested: null, message: 'Git is not installed: Mimir found no git.exe on PATH or in Program Files' };
    return { home, moved, git: outcome };
  });
  handle(CHANNELS.projectUnsaved, z.undefined().or(z.object({}).strict()), () => { projects.unsaved(); });
  // the page's answer when its window is to close (closing.ts)
  handle(CHANNELS.windowClose, windowCloseSchema, (req, e) => { const win = windowOf(e.sender); if (win) answerClose(win, req.close); });
  handle(CHANNELS.projectReveal, z.undefined().or(z.object({}).strict()), async () => {
    if (!projects.current) throw new Error('No project is open');
    const error = await shell.openPath(projects.current.dir);
    if (error) throw new Error(error);
  });
  handle(CHANNELS.projectForget, projectForgetSchema, req => projects.forget(req.file));

  handle(CHANNELS.projectSave, projectSaveSchema, async (req, e): Promise<ProjectSaveResult | null> => {
    let path = req.path && policy.isAllowed(req.path) ? req.path : null;
    if (!path) {
      const start = projects.current?.dir ?? recent.folder('project'), file = projectFileName(req.project.name);
      const options = { title: 'Save Mimir project', defaultPath: start ? join(start, file) : file, filters: [{ name: 'Mimir project', extensions: [PROJECT_EXT] }] };
      const r = await saveDialog(e, options);
      if (r.canceled || !r.filePath) return null;
      path = r.filePath;
      chose(dirname(path), 'project');
    }
    await writeProjectFile(path, req.project);
    return { path };
  });

  handle(CHANNELS.prgOpen, prgOpenSchema, async (req, e) => {
    let paths = req.paths?.map(p => policy.assert(p, 'PRG file')) ?? [];
    if (!req.paths?.length) {
      const ask = OPEN_KINDS[req.kind ?? 'any'], kind = OPEN_RECENT[req.kind ?? 'any'];
      paths = await pick(e, kind, { title: ask.title, properties: ask.many ? ['openFile', 'multiSelections'] : ['openFile'], filters: [{ name: ask.name, extensions: ask.extensions }, { name: 'All files', extensions: ['*'] }] });
      for (const p of paths) policy.allow(dirname(p));
      choseFiles(paths, kind);
    }
    return readPrgFiles(paths, { zeroPage: req.zeroPage });
  });

  // (several picked: mounted together, the drive's first and the others ready to go in when the program asks)
  handle(CHANNELS.diskOpen, diskOpenSchema, async (req, e) => {
    let paths = req.path ? [policy.assert(req.path, 'Disk image')] : [], run = false;
    if (!paths.length) {
      // (Auto Run: offered to mount, not to add beside the disks mounted)
      ({ paths, run } = await pickRun(e, 'disk', { title: req.add ? 'Add disk images (D64, G64) to the disks mounted' : 'Mount disk images (D64, G64; a D81 for scripts): pick several for a game or a demo on more disks', properties: ['openFile', 'multiSelections'], filters: [{ name: 'C64 disk images', extensions: ['d64', 'D64', 'g64', 'G64', 'd81', 'D81'] }, { name: 'All files', extensions: ['*'] }] }, !!req.autorun && !req.add));
      if (!paths.length) return null;
      choseFiles(paths, 'disk');
    }
    const r = await readDiskImages(paths, !!req.add);
    media.remember([r.path, ...r.sides.map(s => s.path)]);
    return run ? { ...r, run: true } : r;
  });

  handle(CHANNELS.tapeOpen, tapeOpenSchema, async (req, e) => {
    let paths = req.path ? [policy.assert(req.path, 'Tape image')] : [];
    if (!paths.length) {
      paths = await pick(e, 'tape', { title: req.add ? 'Add tape images (TAP, T64) to the tapes there' : 'Insert tape images (TAP, T64): pick several for a game on more tapes or sides', properties: ['openFile', 'multiSelections'], filters: [{ name: 'C64 tape images (TAP, T64)', extensions: ['tap', 'TAP', 't64', 'T64'] }, { name: 'All files', extensions: ['*'] }] });
      if (!paths.length) return null;
      choseFiles(paths, 'tape');
    }
    const r = await readTapeImages(paths);
    media.remember([r.path, ...(r.more ?? []).map(s => s.path)]);
    return r;
  });

  // the images a project had mounted, as it opens again: no dialog, so only what the user mounted before (or what is
  // in a folder picked in this session) is read
  handle(CHANNELS.mediaRestore, mediaRestoreSchema, req => restoreMedia(req, p => media.has(p) || policy.isAllowed(p)));

  // Smart attach: every kind of file in one dialog, each read as its extension says (shared/smart-attach.ts); the
  // folders picked are open in this session, as each kind's own dialog would leave them
  handle(CHANNELS.fileSmart, smartAttachSchema, async (req, e): Promise<SmartAttachResult | null> => {
    const all = [...new Set(Object.values(SMART_EXTENSIONS).flat())];
    const { paths, run } = await pickRun(e, 'smart', { title: 'Smart attach', properties: ['openFile', 'multiSelections'], filters: [
      { name: 'PRGs, snapshots, cartridges, D64 and G64 disks, TAP and T64 tapes, Mimir projects and Kick Assembler or 64tass sources', extensions: all.flatMap(x => [x, x.toUpperCase()]) },
      { name: 'All files', extensions: ['*'] },
    ] }, !!req.autorun);
    if (!paths.length) return null;
    choseFiles(paths, 'smart');
    const plan = smartPlan(paths);
    const out: SmartAttachResult = { files: [], disk: null, tape: null, project: null, asm: null, left: plan.left.map(l => ({ name: basename(l.path), why: l.why })), problems: [] };
    /** one file read: a file that cannot be read is told about, and the others still open */
    const read = async <T>(path: string, fn: () => Promise<T> | T): Promise<T | null> => {
      try { policy.allow(dirname(path)); return await fn(); } catch (err) { out.problems.push({ name: basename(path), message: err instanceof Error ? err.message : String(err) }); return null; }
    };
    if (plan.project) out.project = await read(plan.project, () => plan.project);
    if (plan.asm) {
      const path = plan.asm;
      out.asm = await read(path, async () => ({ path, dir: policy.allow(dirname(path)), entry: assertEntryName(basename(path)), assembler: await sourceAssembler(path) }));
    }
    if (plan.disk) { const path = plan.disk; out.disk = await read(path, () => readDiskImage(path)); }
    if (plan.tape) { const path = plan.tape; out.tape = await read(path, () => readTapeImage(path)); }
    for (const p of plan.files) out.files.push(...(await read(p, () => readPrgFiles([p], { zeroPage: req.zeroPage }))) ?? []);
    media.remember([out.disk?.path, ...(out.disk?.sides ?? []).map(s => s.path), out.tape?.path]);
    if (run && out.disk) out.run = true;
    return out;
  });

  handle(CHANNELS.exportWrite, exportWriteSchema, async (req, e): Promise<ExportWriteResult | null> => {
    let dir: string;
    // a project's build goes in its build folder, again each time; without a project in a fresh folder in temp
    const own = req.target === 'build' ? projects.folder('build') : null;
    if (req.target === 'temp' || (req.target === 'build' && !own)) dir = policy.allow(await createBuildFolder(req.name ?? 'build'));
    else if (own) dir = own;
    else if (req.target === 'project') {
      const source = projects.folder('source');
      if (!source) throw new Error('No project is open: export to a folder instead');
      dir = source;
    } else if (req.target === 'home') {
      if (!projects.current) throw new Error('No project is open: create one first');
      dir = projects.current.dir;
    } else if (req.target === 'pick') {
      const [picked] = await pick(e, 'export', { title: 'Export Kick Assembler project to folder', properties: ['openDirectory', 'createDirectory', 'promptToCreate'] });
      if (!picked) return null;
      // the next export dialog opens in the folder around this one, so a new export can go next to it
      dir = chose(picked, 'export', dirname(picked));
    } else dir = policy.assert(req.dir!, 'Export folder');
    watcher.touched(dir);
    const written = await writeExportFolder(dir, req.files);
    // (the project's own folder is not watched: Mimir writes its project file there as the work changes)
    if (req.target !== 'temp' && req.target !== 'build' && req.target !== 'home') watcher.watch(dir);
    return { dir, written };
  });

  handle(CHANNELS.toolchainBuild, buildSchema, req => buildWithAssembler(req, settings.get(), policy));
  // a source of the user's to build where it is (Pack from the start screen): its folder is allowed, as a dialog's
  handle(CHANNELS.asmPick, z.undefined().or(z.object({}).strict()), async (_req, e): Promise<AsmPickResult | null> => {
    const [path] = await pick(e, 'asm', { title: 'Choose a Kick Assembler or 64tass source to pack', properties: ['openFile'], filters: [{ name: 'Kick Assembler or 64tass source', extensions: ['asm', 'ASM'] }, { name: 'All files', extensions: ['*'] }] });
    if (!path) return null;
    const entry = basename(path);
    if (!/\.asm$/i.test(entry)) throw new Error(`${entry} is not a .asm file: Kick Assembler and 64tass build .asm sources`);
    assertEntryName(entry);
    return { path, dir: chose(dirname(path), 'asm'), entry, assembler: await sourceAssembler(path) };
  });
  handle(CHANNELS.toolchainRun, runSchema, req => (req.debugger ? runInDebugger(req, settings.get(), policy) : runInVice(req, settings.get(), policy)));
  handle(CHANNELS.toolchainUnpack, unpackSchema, req => unpackWithTool(req, settings.get()));
  handle(CHANNELS.toolchainIdentify, unpackSchema, req => identifyWithTool(req, settings.get()));
  handle(CHANNELS.toolchainRoms, z.undefined().or(z.object({}).strict()), () => c64Roms(settings.get().vicePath));
  handle(CHANNELS.toolchainPack, packSchema, async req => {
    // Pack a file writes next to what it packs, a folder its dialog let this session write to; a project's packed file
    // goes in its packed folder
    const to = req.prefs.dir ? policy.assert(req.prefs.dir, 'The folder of the file packed (choose the file again)') : projects.folder('packed');
    const r = await (req.prefs.packer === 'exomizer' ? packWithExomizer(req, settings.get(), policy) : packWithBrokkr(req, policy));
    if (to && r.name) for (const name of r.files?.map(f => f.name) ?? [r.name]) watcher.wrote(join(to, name));
    return keepPacked(r, to);
  });
  const parts = new PartSaver();
  handle(CHANNELS.fileSaveMore, fileSaveMoreSchema, async (req): Promise<FileSaveResult | null> => {
    if (!req.bytes) { await parts.drop(req.id); return null; }
    const path = await parts.more(req.id, req.bytes, !!req.last);
    return path ? { path } : null;
  });
  handle(CHANNELS.fileSave, fileSaveSchema, async (req, e): Promise<FileSaveResult | null> => {
    // (SidTracker's song in the file it has: no dialog, when that file is a song of its own)
    // (and Paint's picture in its)
    if (req.to && isAbsolute(req.to) && (req.from === 'paint' ? isPaintPicture(req.to, policy) : isTrackerSong(req.to))) { await writeFileSafe(req.to, req.bytes); return { path: req.to }; }
    // a project's files are saved in its folder unless the user goes elsewhere; SidTracker's in its own last one, and in
    // the folder of a SidTracker project
    const near = req.to && isAbsolute(req.to) && existsSync(dirname(req.to)) ? dirname(req.to) : null;
    const start = req.from ? near ?? (req.from === 'tracker' ? projects.songs : null) ?? recent.folder(req.from) : projects.current?.dir ?? recent.folder('pack') ?? recent.folder('export');
    const ext = /\.(\w+)$/.exec(req.name)?.[1].toLowerCase() ?? 'prg';
    // (Paint's: which kind of file it is goes by the name it is given)
    const kinds = new Map([[ext, req.bytes], ...(req.kinds ?? []).map((k): [string, Uint8Array] => [k.ext, k.bytes])]);
    const options = { title: req.title ?? 'Save packed file', defaultPath: start ? join(start, req.name) : req.name, filters: [...[...kinds.keys()].map(x => ({ name: SAVE_KINDS[x] ?? 'C64 file', extensions: [x] })), { name: 'All files', extensions: ['*'] }] };
    const r = await saveDialog(e, options);
    if (r.canceled || !r.filePath) return null;
    // (the files that go with it take its name: what the dialog asked about is the first one alone)
    const stem = r.filePath.slice(0, r.filePath.length - extname(r.filePath).length), first = stem.replace(/-0*1$/, ''), digits = Math.max(String((req.series?.length ?? 0) + 1).length, /-(0*1)$/.exec(stem)?.[1].length ?? 1);
    const beside = [...(req.beside ?? []).map(f => ({ path: `${stem}.${f.ext}`, bytes: f.bytes })), ...(req.series ?? []).map((bytes, i) => ({ path: `${first}-${String(i + 2).padStart(digits, '0')}${extname(r.filePath!)}`, bytes }))];
    if (beside.some(f => f.path.toLowerCase() === r.filePath!.toLowerCase())) throw new Error(`${basename(r.filePath)} is what one of the files that go with it is called: give it another name`);
    const there = beside.filter(f => existsSync(f.path)).map(f => basename(f.path));
    if (there.length) {
      const win = windowOf(e.sender), ask = { type: 'question' as const, title: req.title ?? 'Save', message: `${there.length > 4 ? `${there.slice(0, 3).join(', ')} and ${there.length - 3} more` : there.join(' and ')} ${there.length === 1 ? 'is' : 'are'} there already. Replace ${there.length === 1 ? 'it' : 'them'}?`, detail: `They go with ${basename(r.filePath)}, in ${dirname(r.filePath)}.`, buttons: ['Replace', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true };
      if ((win ? await dialog.showMessageBox(win, ask) : await dialog.showMessageBox(ask)).response !== 0) return null;
    }
    chose(dirname(r.filePath), req.from ?? 'pack');
    const bytes = req.kinds ? kinds.get(extname(r.filePath).slice(1).toLowerCase()) : req.bytes;
    if (!bytes) return { path: r.filePath, unwritten: true };
    if (req.more) return { path: r.filePath, more: await parts.begin(r.filePath, req.bytes) };
    await writeFile(r.filePath, bytes);
    for (const f of beside) await writeFile(f.path, f.bytes);
    if (req.from === 'paint') paintPaths.add(r.filePath.toLowerCase());
    return { path: r.filePath, ...(beside.length ? { beside: beside.map(f => basename(f.path)) } : {}) };
  });
  // files a script asks for (gui.openFile, 10.3): picked in a dialog and read; the script gets their names and bytes
  handle(CHANNELS.filePick, filePickSchema, async (req, e): Promise<FilePickResult | null> => {
    const kind: RecentKind = req.from ?? 'script';
    const options: OpenDialogOptions = { title: req.title ?? 'Open a file', properties: req.many ? ['openFile', 'multiSelections'] : ['openFile'], filters: [...(req.filters ?? []).filter(f => !f.extensions.includes('*')), { name: 'All files', extensions: ['*'] }] };
    // (`near`: the folder of a file the window has, as the disk mounted: only where the dialog opens)
    let near: string | null = null;
    try { const d = req.near ? dirname(req.near) : null; if (d && statSync(d).isDirectory()) near = d; } catch { /* gone: the kind's last folder */ }
    // (a SidTracker project's songs and what goes in them: from its folder)
    if (kind === 'tracker') near ??= projects.songs;
    const paths = near ? await pickPaths(e, { ...options, defaultPath: near }) : await pick(e, kind, options);
    if (!paths.length) return null;
    recent.remember(kind, dirname(paths[0]));
    const files: FilePickResult['files'] = [], skipped: string[] = [];
    let total = 0;
    for (const path of paths) {
      const s = statSync(path);
      if (!s.isFile() || s.size > FILE_PICK_MAX || total + s.size > FILE_PICK_TOTAL) { skipped.push(basename(path)); continue; }
      total += s.size;
      files.push({ name: basename(path), bytes: new Uint8Array(await readFile(path)), ...(kind === 'tracker' || kind === 'paint' ? { path } : {}) });
      if (kind === 'paint') paintPaths.add(path.toLowerCase());
    }
    return { files, skipped };
  });
  // the scripting guide (10.3) or the user manual as a PDF: where the save dialog says, printed from the page the
  // renderer made (the manual's cover says the version, which only this side knows)
  handle(CHANNELS.guidePdf, guidePdfSchema, async (req, e): Promise<GuidePdfResult | null> => {
    const start = recent.folder('pdf') ?? app.getPath('documents'), manual = req.doc === 'manual';
    const options = { title: manual ? 'Save the user manual as a PDF' : 'Save the scripting guide as a PDF', defaultPath: join(start, req.name), filters: [{ name: 'PDF document', extensions: ['pdf'] }, { name: 'All files', extensions: ['*'] }] };
    const r = await saveDialog(e, options);
    if (r.canceled || !r.filePath) return null;
    chose(dirname(r.filePath), 'pdf');
    const html = manual ? req.html.replace('<!--mimir-version-->', `Version ${app.getVersion()} · `) : req.html;
    const pdf = await htmlToPdf(html, `Mimir Studio ${app.getVersion()} · ${manual ? 'User manual' : 'Scripting guide'}`);
    await writeFile(r.filePath, pdf);
    return { path: r.filePath, pages: pdfPages(pdf) };
  });
  const projectTerminal = () => {
    if (!projects.current) return null;
    const source = join(projects.current.dir, PROJECT_FOLDERS.source);
    return existsSync(source) ? source : projects.current.dir;
  };
  handle(CHANNELS.terminalOpen, terminalOpenSchema, req => openTerminal(req.dir ? policy.assert(req.dir, 'Folder') : projectTerminal() ?? lastChosen ?? homedir(), settings.get()));
  // the editor comes from the settings (or is one found where it installs itself), never from the renderer
  handle(CHANNELS.editorOpen, editorOpenSchema, req => {
    const dir = req.dir ? policy.assert(req.dir, 'Folder') : projects.current ? join(projects.current.dir, PROJECT_FOLDERS.source) : null;
    return dir ? openInEditor(dir, assertEntryName(req.file), settings.get()) : { opened: false, dir: null };
  });
  handle(CHANNELS.editorFind, z.undefined().or(z.object({}).strict()), () => {
    const found = findEditors();
    return { current: currentEditor(settings.get(), found), found };
  });
  handle(CHANNELS.viceAttach, viceAttachSchema, req => viceAttach(req));
  handle(CHANNELS.viceCommand, viceCommandSchema, req => viceCommand(req));
  // the file comes from the settings (or VICE's own folder), never from the renderer
  handle(CHANNELS.viceQuicksave, quicksaveSchema, req => readQuicksave(quicksaveFiles(settings.get().viceQuicksave), req));
  handle(CHANNELS.viceQuicksaveInfo, z.undefined().or(z.object({}).strict()), () => quicksaveInfo(quicksaveFiles(settings.get().viceQuicksave)));
  // the kept quicksaves (13.7b): by the ids of the list; their files are the app's own
  handle(CHANNELS.viceQuicksaves, z.undefined().or(z.object({}).strict()), async () => { await kept; return history.list(); });
  handle(CHANNELS.viceQuicksaveOpen, quicksaveEntrySchema, async req => {
    const { entry, bytes } = await history.get(req.id);
    return { found: true, path: history.file(req.id), saved: entry.saved, files: [openedPrg(openC64File(quicksaveFileName(entry.name), bytes, { zeroPage: req.zeroPage }))] };
  });
  handle(CHANNELS.viceQuicksaveRename, quicksaveRenameSchema, req => history.rename(req.id, req.name));
  handle(CHANNELS.viceQuicksaveFavourite, quicksaveFavouriteSchema, req => history.favourite(req.id, req.on));
  handle(CHANNELS.viceQuicksaveSave, quicksaveSaveSchema, async (req, e): Promise<FileSaveResult | null> => {
    const { entry, bytes } = await history.get(req.id);
    const start = projects.current?.dir ?? recent.folder('snapshot'), file = quicksaveFileName(entry.name);
    const options = { title: `Save the quicksave "${entry.name}"`, defaultPath: start ? join(start, file) : file, filters: [{ name: 'VICE snapshot', extensions: ['vsf'] }, { name: 'All files', extensions: ['*'] }] };
    const r = await saveDialog(e, options);
    if (r.canceled || !r.filePath) return null;
    chose(dirname(r.filePath), 'snapshot');
    await writeFile(r.filePath, bytes);
    return { path: r.filePath };
  });
  // the ROM comes from the VICE in the settings, never from a path the renderer gives
  handle(CHANNELS.viceCharRom, z.undefined().or(z.object({}).strict()), () => readCharRom(charRomFiles(settings.get().vicePath)));
  handle(CHANNELS.deepSidPlay, deepSidPlaySchema, req => playInDeepSid(req));
  // the C64 Ultimate (13.2i): at the address in the settings, never one the renderer gives (but to try one in Settings)
  handle(CHANNELS.ultimate, ultimateSchema, (req, e) => ultimateCall(req, settings.get(), e.sender));
  handle(CHANNELS.files, filesSchema, (req, e) => deps.files.call(req, e.sender));
  // git (13.10b): always in the repository of the project that is open, never in a folder the renderer names
  const none = z.undefined().or(z.object({}).strict());
  handle(CHANNELS.gitVersion, none, () => git.version());
  handle(CHANNELS.gitStatus, gitStatusSchema, req => git.status(req?.log));
  handle(CHANNELS.gitInit, none, () => git.init());
  handle(CHANNELS.gitStage, gitPathsSchema.optional(), req => git.stage(req?.paths));
  handle(CHANNELS.gitUnstage, gitPathsSchema.optional(), req => git.unstage(req?.paths));
  handle(CHANNELS.gitCommit, gitCommitSchema, req => git.commit(req.message));
  handle(CHANNELS.gitPush, none, () => git.push());
  handle(CHANNELS.gitRemote, gitRemoteSchema, req => git.remote(req.url));
  handle(CHANNELS.gitDiff, gitDiffSchema, req => git.diff(req));
  handle(CHANNELS.gitCompare, gitRangeSchema, req => git.compare(req));
  // the library (10.6): a file only by its kind and plain name in that kind's folder, the folder from the settings
  handle(CHANNELS.libraryList, none, () => library.list());
  handle(CHANNELS.libraryAdd, libraryAddSchema, req => library.add(req));
  handle(CHANNELS.libraryImport, libraryImportSchema, req => library.import(req.items));
  handle(CHANNELS.libraryUpdate, libraryUpdateSchema, req => library.update(req));
  handle(CHANNELS.libraryRemove, libraryFileSchema, req => library.remove(req));
  handle(CHANNELS.libraryPlaylists, libraryPlaylistsSchema, req => library.setPlaylists(req.playlists));
  handle(CHANNELS.libraryReveal, libraryRevealSchema, async req => {
    if (req.kind && req.file) { shell.showItemInFolder(library.path(req.kind, req.file)); return; }
    // a folder not made yet is made, so the file manager has something to show
    const dir = req.kind ? library.folder(req.kind) : library.root();
    await mkdir(dir, { recursive: true });
    const problem = await shell.openPath(dir);
    if (problem) throw new Error(problem);
  });
  // the macro and code libraries (10.8): a file only by its kind and plain name in the folder Macros or Code
  handle(CHANNELS.codelibList, none, () => codelib.list());
  handle(CHANNELS.codelibSave, codelibSaveSchema, req => codelib.save(req));
  handle(CHANNELS.codelibRemove, codelibFileSchema, req => codelib.remove(req));
  handle(CHANNELS.codelibReveal, codelibRevealSchema, async req => {
    if (req.file && existsSync(codelib.path(req.kind, req.file))) { shell.showItemInFolder(codelib.path(req.kind, req.file)); return; }
    await mkdir(codelib.folder(req.kind), { recursive: true });
    const problem = await shell.openPath(codelib.folder(req.kind));
    if (problem) throw new Error(problem);
  });
  // files from anywhere put in a library: only those picked in the dialog here
  const CODELIB_FILTERS = [{ name: 'Assembler sources', extensions: ['asm', 's', 'inc', 'a', 'a65', 'tas', '65s'] }, { name: 'All files', extensions: ['*'] }];
  handle(CHANNELS.codelibImport, codelibImportSchema, async (req, e) => {
    const start = recent.folder('codelib') ?? recent.folder('asm');
    const paths = await pickPaths(e, { title: req.kind === 'macro' ? 'Put macro files in the macro library' : req.kind === 'reasm' ? 'Put files in the re-assembler code library' : 'Put files in the code library', properties: ['openFile', 'multiSelections'], filters: CODELIB_FILTERS, ...(start ? { defaultPath: start } : {}) });
    if (!paths.length) return null;
    chose(dirname(paths[0]), 'codelib');
    return codelib.importFiles(req.kind, paths);
  });
  // macros exported: to a file picked in the save dialog here, to the one an item was exported to before (the store
  // remembers it, never the renderer), or to a collection of the macro library
  handle(CHANNELS.codelibExport, codelibExportSchema, (req, e) => codelib.export(req, async (name, at) => {
    const start = recent.folder('codelib');
    const options = { title: 'Export the macros', defaultPath: at ?? (start ? join(start, name) : name), filters: CODELIB_FILTERS };
    const r = await saveDialog(e, options);
    if (r.canceled || !r.filePath) return null;
    chose(dirname(r.filePath), 'codelib');
    return r.filePath;
  }));
  // the library's scripts (10.3): a file only by its plain name in the folder Scripts
  handle(CHANNELS.scriptsList, none, () => scripts.list());
  handle(CHANNELS.scriptsSave, scriptsSaveSchema, req => scripts.save(req));
  handle(CHANNELS.scriptsRemove, scriptsFileSchema, req => scripts.remove(req));
  handle(CHANNELS.scriptsReveal, scriptsRevealSchema, async req => {
    if (req.file && existsSync(scripts.path(req.file))) { shell.showItemInFolder(scripts.path(req.file)); return; }
    await mkdir(scripts.dir(), { recursive: true });
    const problem = await shell.openPath(scripts.dir());
    if (problem) throw new Error(problem);
  });
  // the Assembler (10.7): a folder picked in a dialog or opened there before, and its files only by their path inside it
  /** the folder open in the Assembler from now on: allowed, at the top of the list, watched (one at a time) */
  const asmEnter = async (dir: string) => {
    const d = policy.allow(dir);
    asm.enter(d);
    asmWatcher.close(); asmWatcher.watch(d);
    return listFolder(d);
  };
  /** the folder of a request: one this session may use */
  const asmDir = (dir: string) => policy.assert(dir, 'The Assembler\'s folder');
  handle(CHANNELS.assemblerStart, none, () => ({ recent: asm.recent(), parent: projects.parent() }));
  handle(CHANNELS.assemblerOpen, asmOpenSchema, async (req, e) => {
    if (req.path) {
      if (!asm.isRecent(req.path) && !policy.isAllowed(req.path)) throw new Error(`${req.path} was not opened in the Assembler before: open it with Open folder…`);
      if (!existsSync(req.path) || !statSync(req.path).isDirectory()) throw new Error(`${req.path} is not there any more`);
      return asmEnter(req.path);
    }
    const [picked] = await pick(e, 'asm', { title: 'Open a folder of sources in the Assembler', properties: ['openDirectory', 'createDirectory'] });
    if (!picked) return null;
    recent.remember('asm', picked);
    return asmEnter(picked);
  });
  handle(CHANNELS.assemblerCreate, asmCreateSchema, async req => {
    const parent = req.parent === projects.parent() ? req.parent : policy.assert(req.parent, 'The folder for the new one');
    return asmEnter(await createAsmFolder(parent, req.name, req.files));
  });
  handle(CHANNELS.assemblerForget, asmDirSchema, req => asm.forget(req.dir));
  handle(CHANNELS.assemblerClose, asmDirSchema, req => { asmWatcher.unwatch(policy.assert(req.dir, 'The Assembler\'s folder')); });
  handle(CHANNELS.assemblerList, asmDirSchema, req => listFolder(asmDir(req.dir)));
  handle(CHANNELS.assemblerRead, asmReadSchema, req => readInFolder(asmDir(req.dir), req.path, req.as ?? 'text'));
  // (what the sources import from outside the folder: a source or data file only, for Mimir's check)
  handle(CHANNELS.assemblerReadOutside, asmOutsideSchema, req => readOutside(asmDir(req.dir), req.path, req.libdirs ?? []));
  // (the folder's watcher is not quieted for the Assembler's own writes: it tells them apart by their text, and a change
  // made outside the app a moment after one is still seen)
  handle(CHANNELS.assemblerWrite, asmWriteSchema, req => writeInFolder(asmDir(req.dir), req.path, req.text ?? req.bytes!));
  // Insert block: a file for a block picked and read (any folder: only its bytes go back, a copy goes in the project)
  handle(CHANNELS.assemblerPickData, asmPickDataSchema, async (req, e): Promise<AsmPickDataResult | null> => {
    const dir = asmDir(req.dir);
    const [path] = await pick(e, 'asmdata', { title: `Choose a file for the ${ASM_PICK[req.kind].what}`, properties: ['openFile'], filters: [{ name: ASM_PICK[req.kind].name, extensions: ASM_PICK[req.kind].ext.flatMap(x => [x, x.toUpperCase()]) }, { name: 'All files', extensions: ['*'] }] });
    if (!path) return null;
    recent.remember('asmdata', dirname(path));
    const s = statSync(path);
    if (!s.isFile()) throw new Error(`${basename(path)} is not a file`);
    // (a disk with a directory to take: 40 tracks with their error bytes at the most)
    if (s.size > (req.kind === 'spindle' ? 197376 : ASM_DATA_MAX)) throw new Error(`${basename(path)} is ${s.size} bytes: more than ${req.kind === 'spindle' ? 'a D64' : 'a C64'} holds`);
    const rel = relative(dir, path);
    const inside = rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel.split(sep).join('/') : null;
    return { name: basename(path), path, inside, bytes: new Uint8Array(await readFile(path)) };
  });
  // Import: files of any folder (or a disk or tape image) picked and read; what Import makes of them the Assembler
  // writes in the project with assembler:write
  handle(CHANNELS.assemblerPickImport, asmPickImportSchema, async (req, e): Promise<AsmPickImportResult | null> => {
    const dir = asmDir(req.dir);
    // (Windows opens the dialog with a named filter, not All files, whatever the order: the first is every kind Import
    // reads, sources too)
    const filters = req.image
      ? [{ name: 'Disk and tape images (D64, G64, D81, TAP, T64)', extensions: ASM_IMPORT_EXT.images }, { name: 'All files', extensions: ['*'] }]
      : [{ name: 'Files Import reads (sources, programs, disk and tape images, pictures, music, labels, data)', extensions: Object.values(ASM_IMPORT_EXT).flat() },
        { name: 'Sources (.asm, .s, .inc, .a, .tas …)', extensions: ASM_IMPORT_EXT.sources },
        { name: 'Programs, disk and tape images (PRG, D64, G64, D81, TAP, T64)', extensions: [...ASM_IMPORT_EXT.programs, ...ASM_IMPORT_EXT.images] },
        { name: 'Pictures, sprites, charsets and music (PNG, Koala, …, SID)', extensions: ASM_IMPORT_EXT.pictures },
        { name: 'Labels and bytes as text (VICE .vs, .sym, C, hex dumps, .byte lines, BASIC)', extensions: ASM_IMPORT_EXT.texts },
        { name: 'All files', extensions: ['*'] }];
    const paths = await pick(e, 'asmimport', { title: req.image ? 'Choose a disk or tape image to import files from' : 'Choose files to import into the project', properties: req.image ? ['openFile'] : ['openFile', 'multiSelections'], filters });
    if (!paths.length) return null;
    recent.remember('asmimport', dirname(paths[0]));
    const files: AsmPickDataResult[] = [], skipped: string[] = [];
    let total = 0;
    for (const path of paths) {
      const s = statSync(path);
      if (!s.isFile() || s.size > ASM_IMPORT_MAX || total + s.size > ASM_IMPORT_TOTAL) { skipped.push(`${basename(path)}${s.isFile() ? ` (${Math.round(s.size / 1048576)} MB: more than Import reads)` : ' (not a file)'}`); continue; }
      total += s.size;
      const rel = relative(dir, path);
      const inside = rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel.split(sep).join('/') : null;
      files.push({ name: basename(path), path, inside, bytes: new Uint8Array(await readFile(path)) });
    }
    return { files, skipped };
  });
  handle(CHANNELS.assemblerChange, asmChangeSchema, async req => {
    const dir = asmDir(req.dir);
    await changeInFolder(dir, req, trash);
    return listFolder(dir);
  });
  handle(CHANNELS.assemblerReveal, asmRevealSchema, async req => {
    const dir = asmDir(req.dir);
    if (req.path) { shell.showItemInFolder(inFolder(dir, req.path)); return; }
    const problem = await shell.openPath(dir);
    if (problem) throw new Error(problem);
  });
  // Settings → Library folder → Choose…: nothing is stored here (Save settings goes through settings:set)
  handle(CHANNELS.libraryPick, libraryPickSchema, async (req, e) => {
    const start = startFolder(req.current ?? '') ?? recent.folder('tool');
    const [dir] = await pickPaths(e, { title: 'Choose the folder for the library', properties: ['openDirectory', 'createDirectory', 'promptToCreate'], ...(start ? { defaultPath: start } : {}) });
    return dir ? { dir } : null;
  });
  handle(CHANNELS.settingsGet, z.undefined().or(z.object({}).strict()), () => settings.get());
  // the MCP server (spec 13.11). Its status is asked for after the settings are saved: it is given once the server
  // listens (or could not), and a server that could not start is tried again
  handle(CHANNELS.mcpStatus, z.undefined().or(z.object({}).strict()), () => deps.mcp.apply());
  handle(CHANNELS.mcpNewKey, z.undefined().or(z.object({}).strict()), () => deps.mcp.newKey());
  handle(CHANNELS.mcpResult, mcpResultSchema, req => { deps.mcp.result(req); });
  // Mimir's own picker's answer (spec 13.5v): checked against the question it answers (picker.ts)
  handle(CHANNELS.pickerAnswer, pickerAnswerSchema, (req, e) => { deps.picker.answer(e.sender, req); });
  // the MCP tab's terminal: the window that starts one gets what it writes; its terminal ends when the window goes or
  // loads its page again. The folder is the project's (one the window may use) or, named by none, the one the
  // terminal button opens in
  const ptyWatched = new Set<number>();
  const ptyOwner = (e: IpcMainInvokeEvent): PtyOwner => {
    const wc = e.sender, id = wc.id;
    if (!ptyWatched.has(id)) {
      ptyWatched.add(id);
      wc.once('destroyed', () => { ptyWatched.delete(id); deps.pty.ownerGone(id); });
      wc.on('did-navigate', () => deps.pty.ownerGone(id));
    }
    return { id, send: (channel, value) => { if (!wc.isDestroyed()) wc.send(channel, value); } };
  };
  handle(CHANNELS.termStart, termStartSchema, (req, e) => deps.pty.start(ptyOwner(e), { ...req, dir: req.dir ? policy.assert(req.dir, 'Folder') : projectTerminal() ?? lastChosen ?? homedir() }));
  handle(CHANNELS.termWrite, termWriteSchema, (req, e) => { deps.pty.write(ptyOwner(e), req.id, req.data); });
  handle(CHANNELS.termResize, termResizeSchema, (req, e) => { deps.pty.resize(ptyOwner(e), req.id, req.cols, req.rows); });
  handle(CHANNELS.termStop, termStopSchema, (req, e) => { deps.pty.stop(ptyOwner(e), req.id); });
  handle(CHANNELS.settingsSet, toolchainSettingsSchema.partial(), req => {
    const next = settings.set(req);
    quicksave.watch(quicksaveFiles(next.viceQuicksave));
    // the MCP server as the settings now say: started, stopped or moved (the page asks for its status after)
    void deps.mcp.apply();
    kept = keepCurrent();
    return next;
  });
  // Settings → Choose folder…: the tool's folder, and the program found in it; when it is not there, a file dialog in
  // that folder. Nothing is stored here (Save settings goes through settings:set) and no folder is opened for writing.
  handle(CHANNELS.settingsLocate, locateSchema, async (req, e): Promise<LocateResult | null> => {
    const look = toolLook(req.key);
    const start = startFolder(req.current) ?? startFolder(settings.get()[req.key]) ?? recent.folder('tool');
    const [dir] = await pickPaths(e, { title: `Choose the folder ${look.what} is in`, properties: ['openDirectory'], ...(start ? { defaultPath: start } : {}) });
    if (!dir) return null;
    recent.remember('tool', dir);
    const found = findInFolder(look, dir);
    if (found) return { dir, path: found, found: true, looked: look.names };
    const [path] = await pickPaths(e, { title: `${look.names.join(' or ')} is not in ${basename(dir) || dir}: choose ${look.what}`, defaultPath: dir, properties: ['openFile'], filters: [look.filter, { name: 'All files', extensions: ['*'] }] });
    return { dir, path: path ?? null, found: false, looked: look.names };
  });
}
