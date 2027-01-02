/* Main-process logic without Electron: path policy, settings store, IPC schemas, toolchain runner. */
import { describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { closeSync, constants, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cartFoundation, writeGfxPic, type GfxPic, instrumentText, newInstrument, newSpindle, newSong, readInstrument, readSong, songText, analyze, AsmC64, checkAsm, createProject, DEFAULT_PACK, demoProject, isProjectFile, opensAsProject, packWithBrokkr as packWithBrokkrCore, deserializeProject, LEGACY_PROJECT_FORMAT, LIBRARY_KINDS, LIBRARY_MAX_BYTES, type LibraryKind, makeD64, makePsid, parseVsf, picture, render, serializeProject, snapshotNoteOf, writePicture, writeSnapshot, type SerializedProject, type ToolchainSettings } from '@mimir/core';
import { findC64Roms, findKickAssJar, writeVfs } from '@mimir/core/node';
import { CHANNELS } from '../shared/ipc';
import { assertEntryName, PathPolicy } from '../electron/main/paths';
import { bringOldSettings } from '../electron/main/migrate';
import { RecentFolders } from '../electron/main/recent';
import { answerClose, askBeforeClose, CLOSE_ANSWER_MS, tellWindows, type ClosingWindow, type ToldWindow } from '../electron/main/closing';
import { findInFolder, startFolder, toolLook } from '../electron/main/locate';
import { bundledExomizer, defaultToolchainSettings, SettingsStore } from '../electron/main/settings';
import { codelibExportSchema, codelibFileSchema, codelibRevealSchema, codelibSaveSchema, deepSidPlaySchema, diskOpenSchema, libraryAddSchema, libraryImportSchema, libraryFileSchema, libraryRevealSchema, libraryUpdateSchema, locateSchema, mediaRestoreSchema, tapeOpenSchema, editorOpenSchema, exportWriteSchema, fileSaveSchema, filePickSchema, guidePdfSchema, packSchema, prgOpenSchema, projectSchema, quicksaveEntrySchema, quicksaveFavouriteSchema, quicksaveRenameSchema, runSchema, serializedProjectSchema, smartAttachSchema, windowCloseSchema } from '../electron/main/schemas';
import { buildWithAssembler, currentEditor, keepPacked, openInEditor, packWithBrokkr, packWithExomizer } from '../electron/main/toolchain';
import { QUICKSAVE_FILE, QuicksaveHistory, QuicksaveWatcher, quicksaveFileName, quicksaveFiles, quicksaveInfo, quicksaveName, readQuicksave, viceConfigDir } from '../electron/main/quicksave';
import { readDiskImage, readPrgFiles, readProjectFile, restoreMedia, writeProjectFile } from '../electron/main/project-fs';
import { KnownMedia } from '../electron/main/media-known';
import { charRomFiles, readCharRom } from '../electron/main/chargen';
import { defaultLibraryDir, LibraryStore } from '../electron/main/library';
import { isSafeWriteTemp } from '../electron/main/safe-write';
import { CodeLibStore } from '../electron/main/code-library';
import { createProjectFolder, gatherWork, homeOf, isAsmProjectFile, isOwnTemp, nearestFolder, projectOfArgs, ProjectStore, RECENT_PROJECTS, renameProjectFile } from '../electron/main/projects';
import { projectFileIn, projectFileName, projectNameOf, projectNameProblem } from '../shared/projects';
import { smartKind, smartPlan } from '../shared/smart-attach';

const tmp = () => mkdtempSync(join(tmpdir(), 'mimir-desktop-test-'));
const toolchain = (patch: Partial<ToolchainSettings> = {}): ToolchainSettings => ({ javaPath: 'java', kickJar: '', vicePath: '', outDir: 'out', kickArgs: '-vicesymbols -showmem', tassPath: '', tassArgs: '', viceArgs: '-autostartprgmode 1', unpackerPath: '', unpackerArgs: '{in}', exomizerPath: '', viceQuicksave: '', editorPath: '', editorArgs: '{dir} {file}', musicPlayer: 'vice', debugger: 'retro', retroDebuggerPath: '', retroDebuggerArgs: '', c64DebuggerPath: '', c64DebuggerArgs: '', debuggerWait: 3000, libraryDir: '', bitmapFormatMc: 'koala', bitmapFormatHires: 'art', ultimateHost: '', ultimatePassword: '', mcpOn: false, mcpAccess: 'ask', mcpPort: 6464, mcpClient: 'claude', mcpClientArgs: '', mcpClientCommand: '', rememberWindow: true, filePicker: 'mimir', ...patch });

describe('IPC contract', () => {
  it('has exactly the channels of spec 13.4', () => {
    expect(Object.values(CHANNELS).sort()).toEqual(['picker:answer', 'picker:ask', 'disk:open', 'tape:open', 'media:restore', 'file:smart', 'export:write', 'fs:changed', 'prg:open', 'project:open', 'project:save', 'project:start', 'project:asked', 'project:ask', 'project:rename', 'project:create', 'project:parent', 'project:unsaved', 'project:reveal', 'project:forget', 'settings:get', 'settings:set', 'settings:locate', 'terminal:open', 'editor:open', 'editor:find', 'asm:pick', 'toolchain:build', 'toolchain:identify', 'toolchain:pack', 'toolchain:roms', 'toolchain:run', 'toolchain:unpack', 'vice:attach', 'vice:command', 'file:save', 'file:save-more', 'file:pick', 'vice:quicksave', 'vice:quicksave-info', 'vice:quicksaves', 'vice:quicksave-open', 'vice:quicksave-rename', 'vice:quicksave-save', 'vice:quicksave-favourite', 'vice:quicksaved', 'vice:chargen', 'deepsid:play', 'ultimate:call', 'ultimate:stream', 'files:call', 'files:progress', 'window:close', 'window:closing', 'mcp:status', 'mcp:new-key', 'mcp:result', 'mcp:call', 'mcp:cancel', 'term:start', 'term:write', 'term:resize', 'term:stop', 'term:data', 'term:exit', 'git:version', 'git:status', 'git:init', 'git:stage', 'git:unstage', 'git:commit', 'git:push', 'git:remote', 'git:diff', 'git:compare', 'library:list', 'library:add', 'library:import', 'library:update', 'library:remove', 'library:playlists', 'library:reveal', 'library:pick', 'scripts:list', 'scripts:save', 'scripts:remove', 'scripts:reveal', 'guide:pdf', 'codelib:list', 'codelib:save', 'codelib:remove', 'codelib:reveal', 'codelib:import', 'codelib:export', 'assembler:start', 'assembler:open', 'assembler:create', 'assembler:forget', 'assembler:close', 'assembler:list', 'assembler:read', 'assembler:readOutside', 'assembler:write', 'assembler:change', 'assembler:reveal', 'assembler:pickData', 'assembler:pickImport'].sort());
  });
});

describe('closing a window', () => {
  /** a window whose `tryClose` is its X: true when it closed */
  function fakeWindow(crashed = false) {
    const on: { close?: (e: { preventDefault(): void }) => void; closed?: () => void } = {};
    const sent: string[] = [];
    let closed = false;
    const win: ClosingWindow = {
      on: ((event: 'close' | 'closed', fn: never) => { on[event] = fn; }) as ClosingWindow['on'],
      close: () => { if (tryClose()) { closed = true; on.closed?.(); } },
      isDestroyed: () => closed,
      webContents: { send: ch => { sent.push(ch); }, isCrashed: () => crashed },
    };
    function tryClose(): boolean {
      let prevented = false;
      on.close?.({ preventDefault: () => { prevented = true; } });
      return !prevented;
    }
    askBeforeClose(win);
    return { win, sent, tryClose: () => { if (tryClose()) { closed = true; on.closed?.(); } return closed; }, isClosed: () => closed };
  }

  it('asks the page first, and closes once it answers so', () => {
    const w = fakeWindow();
    expect(w.tryClose()).toBe(false);
    expect(w.sent).toEqual([CHANNELS.windowClosing]);
    answerClose(w.win, true);
    expect(w.isClosed()).toBe(true);
  });

  it('waits while the page asks the user, as long as it takes; asked again, the page is asked again', () => {
    vi.useFakeTimers();
    try {
      const w = fakeWindow();
      w.tryClose();
      answerClose(w.win, false);
      vi.advanceTimersByTime(CLOSE_ANSWER_MS * 10);
      expect(w.isClosed()).toBe(false);
      expect(w.tryClose()).toBe(false);
      expect(w.sent).toEqual([CHANNELS.windowClosing, CHANNELS.windowClosing]);
      answerClose(w.win, false);
      // Cancel: the window stays, and the next X asks again
      expect(w.tryClose()).toBe(false);
      answerClose(w.win, true);
      expect(w.isClosed()).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('closes anyway when the page does not answer, and at once when it crashed', () => {
    vi.useFakeTimers();
    try {
      const w = fakeWindow();
      w.tryClose();
      vi.advanceTimersByTime(CLOSE_ANSWER_MS - 1);
      expect(w.isClosed()).toBe(false);
      vi.advanceTimersByTime(1);
      expect(w.isClosed()).toBe(true);
      const crashed = fakeWindow(true);
      expect(crashed.tryClose()).toBe(true);
      expect(crashed.sent).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it('takes the answer only as a boolean', () => {
    expect(windowCloseSchema.safeParse({ close: true }).success).toBe(true);
    expect(windowCloseSchema.safeParse({ close: 'yes' }).success).toBe(false);
    expect(windowCloseSchema.safeParse({ close: true, force: true }).success).toBe(false);
    expect(windowCloseSchema.safeParse(undefined).success).toBe(false);
  });
});

describe('PathPolicy', () => {
  it('only allows paths inside picked folders', () => {
    const p = new PathPolicy();
    const root = p.allow(join(tmpdir(), 'picked'));
    expect(p.isAllowed(root)).toBe(true);
    expect(p.isAllowed(join(root, 'sub', 'a.asm'))).toBe(true);
    expect(p.isAllowed(join(root, '..', 'other'))).toBe(false);
    expect(p.isAllowed(join(root + '-sibling', 'x'))).toBe(false);
    expect(p.isAllowed('')).toBe(false);
    expect(() => p.assert(join(tmpdir(), 'elsewhere'), 'Build folder')).toThrow(/outside the folders/);
  });

  it('accepts only plain .asm names as build entries', () => {
    for (const ok of ['raster-demo.asm', 'my border.asm', 'spel_för_c64.ASM', 'intro (v2).asm']) expect(assertEntryName(ok)).toBe(ok);
    for (const bad of ['../x.asm', 'a/b.asm', 'C:\\x.asm', 'x.prg', '-oops.asm', '.hidden.asm', 'a:b.asm', '']) expect(() => assertEntryName(bad)).toThrow();
  });
});

describe('SettingsStore', () => {
  it('starts from defaults, validates and persists changes', () => {
    const dir = tmp();
    const s = new SettingsStore(dir, () => toolchain());
    expect(s.get().outDir).toBe('out');
    s.set({ kickJar: 'C:\\C64\\KickAss.jar', outDir: 'build' });
    expect(new SettingsStore(dir, () => toolchain()).get()).toMatchObject({ kickJar: 'C:\\C64\\KickAss.jar', outDir: 'build' });
    expect(() => s.set({ outDir: '../escape' })).toThrow();
    expect(s.get().outDir).toBe('build');
  });

  it('plays music blocks where the settings say: a settings file from before the setting gets the one the app comes with, and VICE, DeepSID and Mimir are kept', () => {
    const dir = tmp();
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ javaPath: 'java', outDir: 'out' }));
    const s = new SettingsStore(dir, () => toolchain());
    expect(s.get().musicPlayer).toBe(toolchain().musicPlayer);
    // (as the app comes: Mimir's own SID player)
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ javaPath: 'java', outDir: 'out' }));
    expect(new SettingsStore(dir).get().musicPlayer).toBe('mimir');
    s.set({ musicPlayer: 'vice' });
    expect(new SettingsStore(dir, () => toolchain()).get().musicPlayer).toBe('vice');
    s.set({ musicPlayer: 'deepsid' });
    expect(new SettingsStore(dir, () => toolchain()).get().musicPlayer).toBe('deepsid');
    expect(() => s.set({ musicPlayer: 'sidplay' as never })).toThrow();
    expect(s.get().musicPlayer).toBe('deepsid');
    // (Mimir's own SID player)
    s.set({ musicPlayer: 'mimir' });
    expect(new SettingsStore(dir, () => toolchain()).get().musicPlayer).toBe('mimir');
  });

  it('ignores an unreadable settings file', () => {
    const dir = tmp();
    writeFileSync(join(dir, 'settings.json'), '{ not json');
    expect(new SettingsStore(dir, () => toolchain()).get().javaPath).toBe('java');
  });

  describe('the unpacker', () => {
    const stored = (dir: string) => JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'));
    /** settings.json as the installers that came with unp64 wrote it: the unpacker pointed at their copy */
    const before = (patch: Partial<ToolchainSettings>) => {
      const dir = tmp(), bundled = join(tmp(), 'resources', 'unp64', 'unp64.exe');
      writeFileSync(join(dir, 'settings.json'), JSON.stringify({ ...toolchain({ unpackerPath: bundled, unpackerArgs: '{in} -x' }), ...patch, bundledUnpacker: bundled }));
      return { dir, bundled };
    };

    it('is Sindri, the built-in one, by default: no external unpacker is set', () => {
      expect(defaultToolchainSettings(null).unpackerPath).toBe('');
      const dir = tmp();
      expect(new SettingsStore(dir, () => toolchain(), null).get()).toMatchObject({ unpackerPath: '', unpackerArgs: '{in}' });
      // nothing is written before the user saves settings
      expect(existsSync(join(dir, 'settings.json'))).toBe(false);
    });

    it('leaves the unp64 an earlier installer came with, once, and keeps what the user picks', () => {
      const { dir } = before({});
      expect(new SettingsStore(dir, () => toolchain(), null).get()).toMatchObject({ unpackerPath: '', unpackerArgs: '{in}' });
      expect(stored(dir)).not.toHaveProperty('bundledUnpacker');
      new SettingsStore(dir, () => toolchain(), null).set({ unpackerPath: 'C:\\C64\\unp64\\unp64.exe' });
      expect(new SettingsStore(dir, () => toolchain(), null).get().unpackerPath).toBe('C:\\C64\\unp64\\unp64.exe');
    });

    it('keeps an external unpacker the user picked instead of the bundled unp64', () => {
      const { dir } = before({ unpackerPath: 'C:\\C64\\exomizer.exe', unpackerArgs: 'desfx -o {out} {in}' });
      expect(new SettingsStore(dir, () => toolchain(), null).get()).toMatchObject({ unpackerPath: 'C:\\C64\\exomizer.exe', unpackerArgs: 'desfx -o {out} {in}' });
      expect(stored(dir)).not.toHaveProperty('bundledUnpacker');
    });
  });
});

describe('the Exomizer that comes with the app', () => {
  const setup = () => {
    const root = tmp(), res = join(root, 'resources');
    mkdirSync(join(res, 'exomizer'), { recursive: true });
    writeFileSync(join(res, 'exomizer', process.platform === 'win32' ? 'exomizer.exe' : 'exomizer'), '');
    writeFileSync(join(root, 'exomizer.exe'), '');
    return { dir: tmp(), bundled: bundledExomizer(res)!, own: join(root, 'exomizer.exe') };
  };

  it('is found in resources\\exomizer and is the default', () => {
    const { dir, bundled } = setup();
    expect(bundled).toMatch(/[\\/]resources[\\/]exomizer[\\/]exomizer(\.exe)?$/);
    expect(bundledExomizer(tmp())).toBeNull();
    expect(bundledExomizer(undefined)).toBeNull();
    expect(defaultToolchainSettings(bundled).exomizerPath).toBe(bundled);
    // settings saved before Exomizer was a setting get the default
    writeFileSync(join(dir, 'settings.json'), JSON.stringify(toolchain()).replace(/,"exomizerPath":""/, ''));
    expect(new SettingsStore(dir, () => toolchain({ exomizerPath: bundled }), bundled).get().exomizerPath).toBe(bundled);
  });

  it('keeps another Exomizer and an empty setting, and replaces one that is gone', () => {
    const { dir, bundled, own } = setup();
    new SettingsStore(dir, () => toolchain(), null).set({ exomizerPath: own });
    expect(new SettingsStore(dir, () => toolchain(), bundled).get().exomizerPath).toBe(own);
    new SettingsStore(dir, () => toolchain(), null).set({ exomizerPath: '' });
    expect(new SettingsStore(dir, () => toolchain(), bundled).get().exomizerPath).toBe('');
    new SettingsStore(dir, () => toolchain(), null).set({ exomizerPath: join(tmp(), 'gone', 'exomizer.exe') });
    expect(new SettingsStore(dir, () => toolchain(), bundled).get().exomizerPath).toBe(bundled);
  });
});

describe('VICE quicksave snapshots', () => {
  const vsf = () => readFileSync(join(__dirname, '../../../fixtures/vsf/raster-demo.vsf'));

  it('looks where VICE writes them: C64SC.vsf and C64.vsf in its settings folder, or the file in Settings', () => {
    expect(viceConfigDir({ APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }, 'win32', 'C:\\Users\\me')).toBe(join('C:\\Users\\me\\AppData\\Roaming', 'vice'));
    expect(viceConfigDir({}, 'linux', '/home/me')).toBe(join('/home/me', '.config', 'vice'));
    expect(viceConfigDir({ XDG_CONFIG_HOME: '/cfg' }, 'darwin', '/home/me')).toBe(join('/cfg', 'vice'));
    expect(quicksaveFiles('', '/v')).toEqual([join('/v', 'C64SC.vsf'), join('/v', 'C64.vsf')]);
    expect(quicksaveFiles('  D:\\snaps\\mine.vsf ', '/v')).toEqual(['D:\\snaps\\mine.vsf']);
  });

  it('opens the newest one as a snapshot, and says where VICE writes it when there is none', async () => {
    const dir = tmp(), files = quicksaveFiles('', dir);
    expect(await readQuicksave(files)).toEqual({ found: false, path: files[0] });
    expect(await quicksaveInfo(files)).toEqual({ found: false, path: files[0] });
    writeFileSync(files[1], vsf());
    expect(await quicksaveInfo(files)).toMatchObject({ found: true, path: files[1], saved: expect.any(Number) });
    const r = await readQuicksave(files);
    expect(r).toMatchObject({ found: true, path: files[1] });
    if (!r.found) throw new Error('not found');
    expect(r.files).toHaveLength(1);
    expect(r.files[0]).toMatchObject({ name: QUICKSAVE_FILE.replace(/\.vsf$/, '.prg'), load: 0x0200, start: 0x0810, entries: [0x08c7, 0x08b7] });
    expect(r.files[0].snapshot).toMatch(/^VICE 3\.10 snapshot/);
    const zp = await readQuicksave(files, { zeroPage: true });
    expect(zp.found && zp.files[0].load).toBe(0x0002);
    writeFileSync(files[0], 'not a snapshot');
    await expect(readQuicksave(files)).rejects.toThrow(/not a VICE snapshot/);
  });

  it('reports a new quicksave, once, when the file is written or created', async () => {
    const dir = tmp(), files = quicksaveFiles('', dir), seen: string[] = [];
    const w = new QuicksaveWatcher(e => seen.push(e.path), 50);
    try {
      w.watch(files);
      await new Promise(r => setTimeout(r, 200));
      writeFileSync(files[0], vsf());
      for (let i = 0; i < 40 && !seen.length; i++) await new Promise(r => setTimeout(r, 50));
      expect(seen).toEqual([files[0]]);
      // watching the same files again does not start over
      w.watch([...files]);
      await new Promise(r => setTimeout(r, 400));
      expect(seen).toEqual([files[0]]);
    } finally { w.close(); }
  });

  it('keeps the newest 5 with names of their own, each once, in a folder of the app\'s', async () => {
    const vice = tmp(), dir = join(tmp(), 'quicksaves'), qs = join(vice, 'C64SC.vsf');
    writeFileSync(qs, vsf());
    const h = new QuicksaveHistory(dir);
    const t0 = new Date(2026, 9, 29, 12, 43, 30).getTime();
    expect(await h.list()).toEqual([]);
    expect((await h.add(qs, t0))[0]).toMatchObject({ name: 'quicksave 2026-10-29 12:43:30', saved: t0, size: vsf().length });
    // the same save again is no new one
    expect(await h.add(qs, t0)).toHaveLength(1);
    for (let i = 1; i <= 5; i++) await h.add(qs, t0 + i * 1000);
    const list = await h.list();
    expect(list.map(e => e.saved)).toEqual([5, 4, 3, 2, 1].map(i => t0 + i * 1000));
    // the oldest one's file is gone with it
    expect(readdirSync(dir).filter(f => f.endsWith('.vsf'))).toHaveLength(5);
    const renamed = await h.rename(list[2].id, '  intro scroller ');
    expect(renamed[2].name).toBe('intro scroller');
    expect((await new QuicksaveHistory(dir).list())[2].name).toBe('intro scroller');
    const got = await h.get(list[2].id);
    expect([...got.bytes]).toEqual([...vsf()]);
    // not a whole snapshot (VICE still writing it, or another file): not kept
    writeFileSync(qs, 'VICE Snapshot File\x1a but no more');
    expect(await h.add(qs, t0 + 9000)).toHaveLength(5);
    await expect(h.get('zzzz')).rejects.toThrow(/no longer kept/);
    expect(() => h.file('../index')).toThrow();
    expect(quicksaveFileName('intro: part 2?')).toBe('intro- part 2-.vsf');
    expect(quicksaveName(t0)).toBe('quicksave 2026-10-29 12:43:30');
    expect(quicksaveEntrySchema.safeParse({ id: '../x' }).success).toBe(false);
    expect(quicksaveRenameSchema.safeParse({ id: 'abc', name: '   ' }).success).toBe(false);
  });

  it('keeps a favourite when VICE saves newer ones; one that is no favourite now goes like the others, at the next save', async () => {
    const vice = tmp(), dir = join(tmp(), 'quicksaves'), qs = join(vice, 'C64SC.vsf');
    writeFileSync(qs, vsf());
    const h = new QuicksaveHistory(dir);
    const t0 = new Date(2026, 9, 30, 9, 0, 0).getTime(), at = (i: number) => t0 + i * 1000;
    const [first] = await h.add(qs, at(0));
    expect((await h.favourite(first.id, true)).find(e => e.id === first.id)).toMatchObject({ favourite: true });
    for (let i = 1; i <= 7; i++) await h.add(qs, at(i));
    // the favourite and the newest 5 of the others
    let list = await h.list();
    expect(list.map(e => e.saved)).toEqual([7, 6, 5, 4, 3, 0].map(at));
    expect(list.filter(e => e.favourite).map(e => e.id)).toEqual([first.id]);
    expect(readdirSync(dir).filter(f => f.endsWith('.vsf'))).toHaveLength(6);
    // kept after a restart, with its name
    await h.rename(first.id, 'title screen');
    expect((await new QuicksaveHistory(dir).list()).find(e => e.id === first.id)).toMatchObject({ name: 'title screen', favourite: true });
    // no favourite now: still there until VICE saves a new one, then it goes, being older than the newest 5
    list = await h.favourite(first.id, false);
    expect(list).toHaveLength(6);
    expect(list.find(e => e.id === first.id)).not.toHaveProperty('favourite');
    list = await h.add(qs, at(8));
    expect(list.map(e => e.saved)).toEqual([8, 7, 6, 5, 4].map(at));
    expect(existsSync(h.file(first.id))).toBe(false);
    await expect(h.favourite(first.id, true)).rejects.toThrow(/no longer kept \(only the newest 5 and the favourites are\)/);
    // a newer one made a favourite and back stays: it is among the newest 5
    expect((await h.favourite(list[1].id, true)).filter(e => e.favourite)).toHaveLength(1);
    expect(await h.favourite(list[1].id, false)).toHaveLength(5);
    expect(await h.add(qs, at(9))).toHaveLength(5);
    expect(quicksaveFavouriteSchema.safeParse({ id: 'abc', on: true }).success).toBe(true);
    expect(quicksaveFavouriteSchema.safeParse({ id: 'abc' }).success).toBe(false);
  });
});

describe('schemas', () => {
  it('reads old project files that used "bytes" overrides', () => {
    const p = demoProject();
    const json = { ...serializeProject(p), overrides: [{ start: 0x0a00, end: 0x0a10, type: 'bytes' }] };
    const parsed = serializedProjectSchema.parse(JSON.parse(JSON.stringify(json)));
    expect(parsed.overrides[0].type).toBe('data');
  });

  it('keeps the images mounted with a project, and the image a file was opened from (spec 13.5t)', () => {
    const d = demoProject(), disk = 'C:\\games\\demo_side1.d64', tape = 'C:\\games\\game.tap';
    const p = { ...d, files: [{ ...d.files[0], from: { disk, track: 17, sector: 0 } }, { ...d.files[0], id: 'b', name: 'boot-header.prg', load: 0x033c, from: { tape, index: 2, header: true } }], media: { disks: [disk, 'C:\\games\\demo_side2.d64'], disk: 1, tapes: [tape], tape: 0 } };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(json.media).toEqual(p.media);
    expect(json.files.map((f: { from?: unknown }) => f.from)).toEqual([p.files[0].from, p.files[1].from]);
    const parsed = serializedProjectSchema.parse(json);
    const back = deserializeProject(parsed as SerializedProject);
    expect(back.media).toEqual(p.media);
    expect(back.files.map(f => f.from)).toEqual(p.files.map(f => f.from));
    // (the project as the window sends it to be saved)
    const sent = projectSchema.parse(p);
    expect(sent.media).toEqual(p.media);
    expect(sent.files[0].from).toEqual(p.files[0].from);
    expect(projectSchema.safeParse({ ...p, media: { disks: [''] } }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, files: [{ ...p.files[0], from: { disk, track: 99, sector: 0 } }] }).success).toBe(false);
    // a project file with an origin or images that are none still opens, without them
    const odd = serializedProjectSchema.parse({ ...json, media: { disks: 'no' }, files: [{ ...json.files[0], from: { disk: 7 } }] });
    expect(odd.media).toBeUndefined();
    expect(odd.files[0].from).toBeUndefined();
    // none mounted: nothing is written, and a project file from before has none
    expect('media' in serializeProject({ ...d, media: {} })).toBe(false);
    expect(deserializeProject(serializedProjectSchema.parse(JSON.parse(JSON.stringify(serializeProject(d)))) as SerializedProject).media).toBeUndefined();
    // the one in drive 8 is among them (the first when it is not), and a path is there once
    expect(deserializeProject({ ...serializeProject(d), media: { disks: [disk, disk], disk: 5 } }).media).toEqual({ disks: [disk], disk: 0 });
    expect(mediaRestoreSchema.parse({ disks: [disk], tapes: [tape] })).toEqual({ disks: [disk], tapes: [tape] });
    expect(mediaRestoreSchema.safeParse({ disks: [disk], path: disk }).success).toBe(false);
  });

  it('keeps the breakpoints in the drive\'s code, and the stops\' names and switches (spec 13.2e)', () => {
    const p = { ...demoProject(), breakpoints: [0x0810], accessStops: [{ start: 0xd020, end: 0xd021, on: 'write' as const }], driveBreaks: [0x0500, 0xeb22], breakInfo: { 2064: { name: 'Start', off: true }, 'a53280-53281': { name: 'Border' }, d1280: { off: true } } };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    const parsed = serializedProjectSchema.parse(json);
    expect(parsed.driveBreaks).toEqual([0x0500, 0xeb22]);
    expect(parsed.breakInfo).toEqual(p.breakInfo);
    expect(deserializeProject(parsed as SerializedProject).breakInfo).toEqual(p.breakInfo);
    // (the project as the window sends it to be saved)
    const sent = projectSchema.parse(p);
    expect(sent.driveBreaks).toEqual([0x0500, 0xeb22]);
    expect(sent.breakInfo).toEqual(p.breakInfo);
    expect(projectSchema.safeParse({ ...p, breakInfo: { 'not a key': { name: 'x' } } }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, breakInfo: { 2064: { name: 'x'.repeat(61) } } }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, driveBreaks: [0x10000] }).success).toBe(false);
  });

  it('keeps the squares of the screen that are watched, with their names and switches (spec 13.2g)', () => {
    const p = { ...demoProject(), screenStops: [{ x: 32, y: 43, on: 'drawn' as const }, { x: 344, y: 35, on: 'write' as const }], breakInfo: { 's344-35': { name: 'Lives', off: true } } };
    const parsed = serializedProjectSchema.parse(JSON.parse(JSON.stringify(serializeProject(p))));
    expect(parsed.screenStops).toEqual([p.screenStops[1], p.screenStops[0]]);
    expect(parsed.breakInfo).toEqual(p.breakInfo);
    const back = deserializeProject(parsed as SerializedProject);
    expect(back.screenStops).toEqual([p.screenStops[1], p.screenStops[0]]);
    expect(back.breakInfo).toEqual(p.breakInfo);
    // (the project as the window sends it to be saved)
    const sent = projectSchema.parse(p);
    expect(sent.screenStops).toEqual(p.screenStops);
    expect(sent.breakInfo).toEqual(p.breakInfo);
    expect(projectSchema.safeParse({ ...p, screenStops: [{ x: 377, y: 0, on: 'write' }] }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, screenStops: [{ x: 0, y: 0, on: 'read' }] }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, breakInfo: { 's1000-35': { name: 'x' } } }).success).toBe(false);
  });

  it('keeps the watchpoints: what stops at each, and its condition (spec 13.2f)', () => {
    const stops = [
      { start: 0xd020, end: 0xd022, on: 'change' as const, when: 'value == 5', every: 3 },
      { start: 0x00fb, end: 0x00fc, on: 'read' as const },
      { start: 0x0400, end: 0x0428, on: 'none' as const },
    ];
    const p = { ...demoProject(), accessStops: stops, watches: [0x00fd] };
    const parsed = serializedProjectSchema.parse(JSON.parse(JSON.stringify(serializeProject(p))));
    expect(parsed.accessStops).toEqual(stops);
    expect(deserializeProject(parsed as SerializedProject).accessStops).toEqual(stops);
    expect(projectSchema.parse(p).accessStops).toEqual(stops);
    expect(projectSchema.safeParse({ ...p, accessStops: [{ start: 1, end: 2, on: 'sometimes' }] }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, accessStops: [{ start: 1, end: 2, on: 'write', when: 'x'.repeat(401) }] }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, accessStops: [{ start: 1, end: 2, on: 'write', every: 1 }] }).success).toBe(false);
  });

  it('reads comment lines and blocks, and older files without them', () => {
    const p = { ...demoProject(), notes: { 0x0810: { text: 'set up' }, 0x0900: { text: 'two\nlines', block: true } } };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).notes).toEqual({ 2064: { text: 'set up' }, 2304: { text: 'two\nlines', block: true } });
    delete json.notes;
    expect(serializedProjectSchema.parse(json).notes).toEqual({});
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(projectSchema.safeParse({ ...p, notes: { 0x0810: 'not a note' } }).success).toBe(false);
  });

  it('reads an Assembler project\'s macro file (spec 10.8): kept as it is, one outside the folder left out', () => {
    const p = { ...demoProject(), asm: { lang: 'kickass' as const, main: 'src/main.asm', macros: { file: 'src/macros.asm', macros: ['Black'], collections: ['irq_lib'], called: false } } };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(deserializeProject(serializedProjectSchema.parse(json) as SerializedProject).asm!.macros).toEqual({ file: 'src/macros.asm', macros: ['Black'], collections: ['irq_lib'], called: false });
    json.asm.macros.file = '../macros.asm';
    expect(serializedProjectSchema.parse(json).asm?.macros).toBeUndefined();
    json.asm.macros = { file: 'src' };
    expect(serializedProjectSchema.parse(json).asm?.macros).toBeUndefined();
  });

  it('reads an Assembler project\'s loads for Spindle (spec 10.7): kept in both forms, a path out of the folder and all are left out', () => {
    const spindle = newSpindle('My demo', 'spindle.asm');
    spindle.sides[0].loads.push({ name: 'Part 2', files: [{ path: 'src/two.asm' }, { path: 'map.bin', at: 0x2000, skip: 2, take: 100 }] });
    const p = { ...demoProject(), asm: { lang: 'kickass' as const, main: 'main.asm', spindle } };
    expect(projectSchema.parse(p).asm?.spindle).toEqual(spindle);
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(deserializeProject(serializedProjectSchema.parse(json) as SerializedProject).asm!.spindle).toEqual(spindle);
    json.asm.spindle.sides[0].loads[1].files[1].path = '../map.bin';
    expect(serializedProjectSchema.parse(json).asm?.spindle).toBeUndefined();
    json.asm.spindle = 'no';
    expect(serializedProjectSchema.parse(json).asm?.main).toBe('main.asm');
  });

  it('reads an Assembler project\'s cartridge (spec 10.7): kept in both forms, a path out of the folder and all are left out', () => {
    const { cart } = cartFoundation({ name: 'My game', lang: 'kickass', profile: 'magicdesk', home: 'rom' });
    cart.placements.push({ name: 'sines', path: 'data/sines.bin', role: 'data', form: 'raw', window: 'roml', bank: 2, offset: 0x1000, align: 256 });
    cart.resources.push({ name: 'level 1', path: 'data/level1.prg', whole: false, packed: false, at: 0x4000, bank: 3 }, { name: 'made', path: '>made.prg', whole: true, packed: true, at: null, bank: null });
    const p = { ...demoProject(), asm: { lang: 'kickass' as const, main: 'main.asm', cart } };
    expect(projectSchema.parse(p).asm?.cart).toEqual(cart);
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(deserializeProject(serializedProjectSchema.parse(json) as SerializedProject).asm!.cart).toEqual(cart);
    for (const spoil of [(c: typeof cart) => { c.resources[0].path = '../level1.prg'; }, (c: typeof cart) => { c.placements[1].path = 'C:/part2.asm'; }, (c: typeof cart) => { c.file = '../cart.asm'; }]) {
      const bad = structuredClone(json);
      spoil(bad.asm.cart);
      expect(serializedProjectSchema.parse(bad).asm).toMatchObject({ main: 'main.asm' });
      expect(serializedProjectSchema.parse(bad).asm?.cart).toBeUndefined();
    }
    // (the .crt is a name alone: where it is written is the build's to say)
    json.asm.cart.output = '../../elsewhere/game.crt';
    expect(serializedProjectSchema.parse(json).asm?.cart).toMatchObject({ output: 'game.crt' });
    json.asm.cart = { file: 'cart.asm', profile: 'no such' };
    expect(serializedProjectSchema.parse(json).asm).toMatchObject({ main: 'main.asm' });
    expect(serializedProjectSchema.parse(json).asm?.cart).toBeUndefined();
  });

  it('reads an Assembler project\'s breakpoints on lines, watchpoints and watched squares (spec 10.7, 13.2f, 13.2g): kept in both forms, a list that is not one left out', () => {
    const breakpoints = [{ file: 'main.asm', line: 4, name: 'Store', when: 'x == 2', every: 3 }, { file: 'src/irq.asm', line: 40, off: true }];
    const watchpoints = [{ at: 'score', on: 'change' as const, when: 'value > old', name: 'The score', off: true }, { at: 'table', len: 16, on: 'none' as const }];
    const screenStops = [{ x: 40, y: 43, on: 'write' as const, name: 'The ship', off: true }];
    const p = { ...demoProject(), asm: { lang: 'kickass' as const, main: 'main.asm', breakpoints, watchpoints, screenStops } };
    // (the project as the window sends it to be saved)
    expect(projectSchema.parse(p).asm).toMatchObject({ breakpoints, watchpoints, screenStops });
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    const back = deserializeProject(serializedProjectSchema.parse(json) as SerializedProject).asm!;
    expect(back.breakpoints).toEqual(breakpoints);
    expect(back.watchpoints).toEqual(watchpoints);
    expect(back.screenStops).toEqual(screenStops);
    json.asm.breakpoints = [{ file: 'main.asm', line: 0 }];
    json.asm.watchpoints = [{ at: 'score', on: 'peek' }];
    json.asm.screenStops = 'none';
    const odd = serializedProjectSchema.parse(json).asm!;
    expect(odd.breakpoints).toBeUndefined();
    expect(odd.watchpoints).toBeUndefined();
    expect(odd.screenStops).toBeUndefined();
    expect(odd.main).toBe('main.asm');
  });

  it('reads the user scripts with what their scratchpads hold, and older files without them', () => {
    const init = { a: 0x10, x: 3, p: 0x25, zp: [{ at: 0xfb, value: 0x0830, word: true }, { at: 0x02, value: 0x7f }] };
    const script = { id: 's1', name: 'decrypt', lang: 'kickass' as const, source: '* = $c000\nstart: rts', safe: true, init, pads: [{ name: 'pad1', start: 0xc800, size: 4, bytes: new Uint8Array([1, 2, 3, 4]) }, { name: 'pad2', start: 0xc900, size: 16, fill: 0xff, data: new Uint8Array([9, 8]), src: { form: 'hex' as const, text: '09 08' } }] };
    // what a run changed in the program: a patch that names the script
    const patch = { id: 'p1', name: 'decrypt', start: 0x0900, end: 0x0902, source: '.byte $01, $02', fill: 'keep' as const, over: false, bytes: new Uint8Array([1, 2]), old: new Uint8Array([3, 4]), script: 's1' };
    const p = { ...demoProject(), userScripts: [script], patches: [patch] };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    const back = deserializeProject(serializedProjectSchema.parse(json) as SerializedProject);
    expect(back.userScripts?.[0]).toMatchObject({ id: 's1', name: 'decrypt', lang: 'kickass', source: script.source, safe: true, init, pads: [{ name: 'pad1', start: 0xc800, size: 4 }, { name: 'pad2', start: 0xc900, size: 16, fill: 0xff }] });
    expect(back.patches[0]).toMatchObject({ name: 'decrypt', script: 's1' });
    expect([...back.userScripts![0].pads[0].bytes!]).toEqual([1, 2, 3, 4]);
    // what a scratchpad starts with, and how the user wrote it
    expect([...back.userScripts![0].pads[1].data!]).toEqual([9, 8]);
    expect(back.userScripts![0].pads[1].src).toEqual({ form: 'hex', text: '09 08' });
    delete json.userScripts;
    expect(serializedProjectSchema.parse(json).userScripts).toBeUndefined();
    expect(projectSchema.safeParse(p).success).toBe(true);
    // a scratchpad past $ffff, or bytes not as many as it holds
    expect(projectSchema.safeParse({ ...p, userScripts: [{ ...script, pads: [{ name: 'x', start: 0xfff0, size: 0x20 }] }] }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, userScripts: [{ ...script, pads: [{ name: 'x', start: 0xc000, size: 8, bytes: new Uint8Array(4) }] }] }).success).toBe(false);
    // an init with a register past $ff, a zero-page word at $ff, or a byte with a word's value
    expect(projectSchema.safeParse({ ...p, userScripts: [{ ...script, init: { a: 0x100 } }] }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, userScripts: [{ ...script, init: { zp: [{ at: 0xff, value: 1, word: true }] } }] }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, userScripts: [{ ...script, init: { zp: [{ at: 0x10, value: 0x100 }] } }] }).success).toBe(false);
  });

  it('reads the empty lines the user inserted, and older files without them', () => {
    const p = { ...demoProject(), blanks: { 0x0810: 2, 0x0900: 1 } };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).blanks).toEqual({ 2064: 2, 2304: 1 });
    delete json.blanks;
    expect(serializedProjectSchema.parse(json).blanks).toBeUndefined();
    expect(projectSchema.safeParse(p).success).toBe(true);
    for (const n of [0, -1, 1.5, 101, '2']) expect(projectSchema.safeParse({ ...p, blanks: { 0x0810: n } }).success, String(n)).toBe(false);
    // the empty lines under a comment line are kept with it
    const q = { ...p, notes: { 0x0810: { text: 'set up', below: 2 } } };
    expect(serializedProjectSchema.parse(JSON.parse(JSON.stringify(serializeProject(q)))).notes).toEqual({ 2064: { text: 'set up', below: 2 } });
    for (const n of [0, 101]) expect(projectSchema.safeParse({ ...p, notes: { 0x0810: { text: 'set up', below: n } } }).success, String(n)).toBe(false);
  });

  it('keeps the snapshot a file was opened from, saving and reading the project', () => {
    const vsf = Uint8Array.from([0x56, 0x49, 0x43, 0x45, 1, 2, 3]);
    const p = demoProject();
    p.files[0] = { ...p.files[0], vsf };
    const saved = projectSchema.parse(p);
    expect(saved.files[0].vsf).toEqual(vsf);
    const read = deserializeProject(serializedProjectSchema.parse(JSON.parse(JSON.stringify(serializeProject({ ...p, files: saved.files })))) as SerializedProject);
    expect(read.files[0].vsf).toEqual(vsf);
    expect(serializedProjectSchema.parse(JSON.parse(JSON.stringify(serializeProject(demoProject())))).files[0].vsf).toBeUndefined();
  });

  it('reads patches, and older files without them; the bytes written and written over go together', () => {
    const patch = { id: 'a1', name: 'red border', start: 0x091e, end: 0x0926, source: '  lda #$02\n  sta $d020', fill: 'nop' as const, over: false,
      bytes: Uint8Array.of(0xa9, 0x02, 0x8d, 0x20, 0xd0, 0xea, 0xea, 0xea), old: Uint8Array.of(0xad, 0x1b, 0xd4, 0x29, 0x0f, 0x8d, 0xe7, 0xdb) };
    const p = { ...demoProject(), patches: [patch] };
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(projectSchema.safeParse({ ...p, patches: [{ ...patch, old: patch.old.subarray(1) }] }).success).toBe(false);
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    const read = deserializeProject(serializedProjectSchema.parse(json) as SerializedProject);
    expect(read.patches.map(x => ({ ...x, id: 'a1' }))).toEqual([patch]);
    expect(serializedProjectSchema.safeParse({ ...json, patches: [{ ...json.patches[0], old: 'AAA=' }] }).success).toBe(false);
    // one switched off, one written with the cycle count kept, keeps that
    const off = JSON.parse(JSON.stringify(serializeProject({ ...p, patches: [{ ...patch, off: true, cycles: true }] })));
    expect(deserializeProject(serializedProjectSchema.parse(off) as SerializedProject).patches[0]).toMatchObject({ off: true, cycles: true });
    delete json.patches;
    expect(serializedProjectSchema.parse(json).patches).toEqual([]);
  });

  it('reads bank zones, and older files without them', () => {
    const p = { ...demoProject(), bankZones: [{ start: 0x0810, end: 0x0820, port: 0x34 }, { start: 0x0900, end: 0x0910, vicBank: 2 }, { start: 0x0810, end: 0x0818, port: null }] };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).bankZones).toEqual(p.bankZones);
    delete json.bankZones;
    expect(serializedProjectSchema.parse(json).bankZones).toEqual([]);
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(projectSchema.safeParse({ ...p, bankZones: [{ start: 0, end: 1, vicBank: 4 }] }).success).toBe(false);
  });

  it('reads the program start, and older files without it', () => {
    const p = { ...demoProject(), entryPoint: 0x0866 };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).entryPoint).toBe(0x0866);
    delete json.entryPoint;
    expect(serializedProjectSchema.parse(json).entryPoint).toBeNull();
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(projectSchema.safeParse({ ...p, entryPoint: -1 }).success).toBe(false);
    // a bank address of a cartridge's banks (spec 13.9b): $10000 is bank 1's $0000
    expect(projectSchema.safeParse({ ...p, entryPoint: 0x10000 }).success).toBe(true);
  });

  it('reads blocks excluded from the build, and older files without them', () => {
    const p = { ...demoProject(), excluded: [0x09b5, 0x1000] };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).excluded).toEqual([0x09b5, 0x1000]);
    delete json.excluded;
    expect(serializedProjectSchema.parse(json).excluded).toEqual([]);
    expect(projectSchema.safeParse(p).success).toBe(true);
  });

  it('reads junk (spec 11.7), and older files without it; an empty area is refused', () => {
    const p = { ...demoProject(), junk: [{ start: 0x09b5, end: 0x0ab5 }, { start: 0x3000, end: 0x3800 }] };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).junk).toEqual(p.junk);
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(serializedProjectSchema.parse(JSON.parse(JSON.stringify(serializeProject(demoProject())))).junk).toBeUndefined();
    expect(projectSchema.safeParse({ ...p, junk: [{ start: 0x3000, end: 0x3000 }] }).success).toBe(false);
  });

  it('reads view offsets (spec 10.4), and older files without them; an empty one is refused', () => {
    const p = { ...demoProject(), viewOffsets: [{ start: 0x1000, end: 0x1011, to: 0x2000 }] };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).viewOffsets).toEqual(p.viewOffsets);
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(serializedProjectSchema.parse(JSON.parse(JSON.stringify(serializeProject(demoProject())))).viewOffsets).toBeUndefined();
    expect(projectSchema.safeParse({ ...p, viewOffsets: [{ start: 0x1000, end: 0x1000, to: 0x2000 }] }).success).toBe(false);
  });

  it('reads bookmarks, and older files without them', () => {
    const p = { ...demoProject(), bookmarks: { 0x0810: { title: 'init', text: 'set up\nthe screen' } } };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).bookmarks).toEqual({ 2064: { title: 'init', text: 'set up\nthe screen' } });
    delete json.bookmarks;
    expect(serializedProjectSchema.parse(json).bookmarks).toEqual({});
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(projectSchema.safeParse({ ...p, bookmarks: { 0x0810: 'not a bookmark' } }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, bookmarks: { 0x0810: { title: 'x'.repeat(201), text: '' } } }).success).toBe(false);
  });

  it('reads bookmark colours: a preset by name or #rrggbb, and leaves out one it does not know', () => {
    const p = { ...demoProject(), bookmarks: { 0x0810: { title: 'a', text: '', color: 'teal' }, 0x0813: { title: 'b', text: '', color: '#3A9fe0' }, 0x0816: { title: 'c', text: '' } } };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).bookmarks).toEqual(p.bookmarks);
    json.bookmarks[0x0810].color = 'chartreuse';
    json.bookmarks[0x0813].color = 'url(x)';
    expect(serializedProjectSchema.parse(json).bookmarks).toEqual({ 2064: { title: 'a', text: '' }, 2067: { title: 'b', text: '' }, 2070: { title: 'c', text: '' } });
    expect(projectSchema.parse({ ...p, bookmarks: { 0x0810: { title: 'a', text: '', color: '#12345' } } }).bookmarks).toEqual({ 2064: { title: 'a', text: '' } });
  });

  it('reads where the area of a bookmark ends, and leaves out an end that is no address', () => {
    const p = { ...demoProject(), bookmarks: { 0x0810: { title: 'a', text: '', end: 0x0820 }, 0x0900: { title: 'b', text: '', color: 'teal', end: 2 * 0x10000 + 0x8010 } } };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).bookmarks).toEqual(p.bookmarks);
    json.bookmarks[0x0810].end = 'later';
    json.bookmarks[0x0900].end = 1.5;
    expect(serializedProjectSchema.parse(json).bookmarks).toEqual({ 2064: { title: 'a', text: '' }, 2304: { title: 'b', text: '', color: 'teal' } });
  });

  it('reads edited build scripts, and older files without them', () => {
    const p = { ...demoProject(), scripts: { 'build.sh': '#!/bin/sh\necho mine\n' } };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).scripts).toEqual({ 'build.sh': '#!/bin/sh\necho mine\n' });
    delete json.scripts;
    expect(serializedProjectSchema.parse(json).scripts).toEqual({});
    expect(projectSchema.safeParse(p).success).toBe(true);
    // only the two build scripts can be replaced
    expect(projectSchema.safeParse({ ...p, scripts: { 'raster-demo.asm': 'nop' } }).success).toBe(false);
  });

  it('reads the build template, and older files without one', () => {
    const t = { name: 'Pack with Exomizer', builtIn: 'exomizer' as const, assembler: 'kick' as const, 'build.bat': '@echo off\n', 'build.sh': '#!/bin/sh\n' };
    const p = { ...demoProject(), buildTemplate: t };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).buildTemplate).toEqual(t);
    expect(serializedProjectSchema.parse(JSON.parse(JSON.stringify(serializeProject(demoProject())))).buildTemplate).toBeUndefined();
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(projectSchema.safeParse({ ...p, buildTemplate: null }).success).toBe(true);
    // a name, the two scripts, nothing else
    expect(projectSchema.safeParse({ ...p, buildTemplate: { ...t, name: '' } }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, buildTemplate: { ...t, run: 'x' } }).success).toBe(false);
    expect(projectSchema.safeParse({ ...p, buildTemplate: { ...t, builtIn: 'brokkr' } }).success).toBe(false);
  });

  it('reads the pack settings, and older files without them', () => {
    const pack = { ...DEFAULT_PACK, ranges: [{ start: 0x0810, end: 0x1000 }], start: 'jmp' as const, jmp: 0x0810, ramExit: 0x35 };
    const p = { ...demoProject(), pack };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(serializedProjectSchema.parse(json).pack).toEqual(pack);
    expect(deserializeProject(serializedProjectSchema.parse(json) as SerializedProject).pack).toEqual(pack);
    delete json.pack;
    expect(serializedProjectSchema.parse(json).pack).toBeNull();
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(projectSchema.safeParse(demoProject()).success).toBe(true);
  });

  it('accepts what to pack, and refuses paths, -o and empty ranges', () => {
    const files = [{ name: 'game.prg', prg: Uint8Array.of(1, 8, 0) }];
    expect(packSchema.safeParse({ files, prefs: DEFAULT_PACK }).success).toBe(true);
    // project files from before Brokkr name no packer: they pack with Brokkr, at normal effort, in Exomizer's format
    // ... and from before the folder for the packed file: only the app's pack folder
    const { packer: _p, effort: _e, format: _f, dir: _d, ...old } = DEFAULT_PACK;
    expect(packSchema.parse({ files, prefs: old }).prefs).toMatchObject({ packer: 'brokkr', effort: 'normal', format: 'exomizer', dir: '' });
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, format: 'brokkr' } }).success).toBe(true);
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, format: 'fast' } }).success).toBe(true);
    // project files from before the decruncher's memory could be set have none of it: Brokkr places it all
    const { zp: _zp, decruncherAt: _at, tablesAt: _table, keep: _keep, ...unplaced } = DEFAULT_PACK;
    expect(packSchema.parse({ files, prefs: unplaced }).prefs).toMatchObject({ zp: null, decruncherAt: null, tablesAt: null, keep: [] });
    // ... and from before a file for each part: crunched data in one file, with the decruncher written next to it
    const { split: _split, decruncher: _dec, ...single } = DEFAULT_PACK;
    expect(packSchema.parse({ files, prefs: single }).prefs).toMatchObject({ split: false, decruncher: true });
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, zp: 0x22, decruncherAt: 0xc000, tablesAt: 0xc400, keep: [{ start: 0x0334, end: 0x0400 }] } }).success).toBe(true);
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, zp: 0x100 } }).success).toBe(false);
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, keep: [{ start: 0xc000, end: 0xc000 }] } }).success).toBe(false);
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, format: 'zx0' } }).success).toBe(false);
    // auto with a time to decrunch within; project files from before it have no time: any
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, format: 'auto', maxSeconds: 2.5 } }).success).toBe(true);
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, format: 'auto', maxSeconds: 0 } }).success).toBe(false);
    const { maxSeconds: _max, ...untimed } = DEFAULT_PACK;
    expect(packSchema.parse({ files, prefs: untimed }).prefs.maxSeconds).toBeNull();
    // Pack from: project files from before it have none, all of the build
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, from: 0x0800 } }).success).toBe(true);
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, from: 0x10000 } }).success).toBe(false);
    const { from: _from, ...whole } = DEFAULT_PACK;
    expect(packSchema.parse({ files, prefs: whole }).prefs.from).toBeNull();
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, packer: 'zip' } }).success).toBe(false);
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, effort: 'ultra' } }).success).toBe(false);
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, extra: '-p 4 -Di_ram_during=$34' } }).success).toBe(true);
    for (const extra of ['-o x.prg', '-N C:\\x', 'a/b.prg', '-- x']) {
      const r = packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, extra } });
      expect(r.success, extra).toBe(false);
    }
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, ranges: [{ start: 0x1000, end: 0x1000 }] } }).success).toBe(false);
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, mode: 'raw' } }).success).toBe(false);
    expect(packSchema.safeParse({ files, prefs: { ...DEFAULT_PACK, shell: 'x' } }).success).toBe(false);
    expect(packSchema.safeParse({ files: [{ name: 'a.prg', prg: Uint8Array.of(1) }], prefs: DEFAULT_PACK }).success).toBe(false);
    expect(fileSaveSchema.safeParse({ name: 'game-exo.prg', bytes: Uint8Array.of(1, 8, 0) }).success).toBe(true);
    expect(fileSaveSchema.safeParse({ name: 'game-exo.prg', bytes: new Uint8Array(0) }).success).toBe(false);
    // (SidTracker's: a song written again where it is, and sound, which is large)
    expect(fileSaveSchema.safeParse({ name: 'song.mtrk', bytes: Uint8Array.of(0x7b), from: 'tracker', to: 'C:\music\song.mtrk' }).success).toBe(true);
    expect(fileSaveSchema.safeParse({ name: 'song.wav', bytes: new Uint8Array(5_000_000), from: 'tracker' }).success).toBe(true);
    expect(fileSaveSchema.safeParse({ name: 'big.bin', bytes: new Uint8Array(5_000_000) }).success).toBe(false);
    // (files that go with it: an extension each, and no more than a C64's memory)
    const beside = (ext: string, n: number, more = {}) => fileSaveSchema.safeParse({ name: 'cat.64c', bytes: Uint8Array.of(1), beside: [{ ext, bytes: new Uint8Array(n) }], ...more }).success;
    expect([beside('scr', 1000), beside('../x', 1000), beside('a\\b', 1), beside('scr', 0), beside('scr', 0x10001), beside('scr', 1, { from: 'tracker' })]).toEqual([true, false, false, false, false, false]);
    expect([{ from: 'tracker' }, {}].map(x => fileSaveSchema.safeParse({ name: 'set.wav', bytes: Uint8Array.of(1), more: true, ...x }).success)).toEqual([true, false]);
    // (a picture of Paint's as one of several kinds of file)
    const kinds = (ext: string, n: number, more = {}) => fileSaveSchema.safeParse({ name: 'cat.mpnt', bytes: Uint8Array.of(1), from: 'paint', kinds: [{ ext, bytes: new Uint8Array(n) }], ...more }).success;
    expect([kinds('kla', 10003), kinds('../x', 1), kinds('kla', 0), kinds('kla', 1, { from: 'tracker' }), kinds('kla', 1, { series: [Uint8Array.of(1)] })]).toEqual([true, false, false, false, false]);
    expect(filePickSchema.safeParse({ from: 'tracker' }).success).toBe(true);
    // files a script asks for (gui.openFile): nothing said is any file; a kind of file is letters and digits, or *
    expect(filePickSchema.parse(undefined)).toEqual({});
    expect(filePickSchema.safeParse({ title: 'Open a level', many: true, filters: [{ name: 'Levels', extensions: ['bin', 'prg'] }, { name: 'All', extensions: ['*'] }] }).success).toBe(true);
    // (whose last folder it opens in, and a file to open beside)
    expect(filePickSchema.safeParse({ from: 'disk', near: 'C:\\disks\\side1.d64' }).success).toBe(true);
    expect(filePickSchema.safeParse({ from: 'ultimate' }).success).toBe(true);
    expect(filePickSchema.safeParse({ from: 'elsewhere' }).success).toBe(false);
    expect(filePickSchema.safeParse({ filters: [{ name: 'Bad', extensions: ['../x'] }] }).success).toBe(false);
    expect(filePickSchema.safeParse({ filters: [{ name: 'None', extensions: [] }] }).success).toBe(false);
    expect(filePickSchema.safeParse({ path: 'C:/secret.txt' }).success).toBe(false);
    // the scripting guide as a PDF: a page to print, a .pdf name
    expect(guidePdfSchema.safeParse({ html: '<!doctype html><p>x', name: 'Mimir Studio scripting guide.pdf' }).success).toBe(true);
    expect(guidePdfSchema.safeParse({ html: '', name: 'guide.pdf' }).success).toBe(false);
    expect(guidePdfSchema.safeParse({ html: '<p>x', name: 'guide.exe' }).success).toBe(false);
  });

  it('sends DeepSID a PSID or RSID file under a plain .sid name', () => {
    const sid = makePsid(Uint8Array.of(0x4c, 0x00, 0x10, 0x60), 0x1000, 0x1000, 0x1003, 'demo 1000');
    expect(deepSidPlaySchema.safeParse({ name: 'music_1000-1a2b3c.sid', sid }).success).toBe(true);
    const rsid = sid.slice(); rsid[0] = 0x52;
    expect(deepSidPlaySchema.safeParse({ name: 'music_1000-1a2b3c.sid', sid: rsid }).success).toBe(true);
    for (const name of ['../music.sid', 'music.prg', 'a b.sid', 'C:\\x.sid', `${'x'.repeat(61)}.sid`, '.sid'])
      expect(deepSidPlaySchema.safeParse({ name, sid }).success, name).toBe(false);
    // a PRG is not a .sid
    expect(deepSidPlaySchema.safeParse({ name: 'music.sid', sid: new Uint8Array(0x200).fill(1) }).success).toBe(false);
  });

  it('accepts the format of the notes document, and older settings without it', () => {
    const p = demoProject();
    for (const notesFormat of ['html', 'txt', 'none']) expect(projectSchema.safeParse({ ...p, settings: { ...p.settings, notesFormat } }).success).toBe(true);
    expect(projectSchema.safeParse({ ...p, settings: { ...p.settings, notesFormat: 'pdf' } }).success).toBe(false);
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    delete json.settings.notesFormat;
    expect(serializedProjectSchema.parse(json).settings.notesFormat).toBeUndefined();
    expect(deserializeProject(serializedProjectSchema.parse(json) as SerializedProject).settings.notesFormat).toBe('html');
  });

  it('accepts a program start for Build & Run', () => {
    expect(runSchema.parse({ prgPath: 'C:/out/p.prg', start: 0x0866 }).start).toBe(0x0866);
    expect(runSchema.parse({ prgPath: 'C:/out/p.prg' }).start).toBeUndefined();
    expect(runSchema.safeParse({ prgPath: 'C:/out/p.prg', start: 0x10000 }).success).toBe(false);
    expect(runSchema.parse({ prgPath: 'C:/out/p.prg', disk: 'C:/tmp/disk.d64' }).disk).toBe('C:/tmp/disk.d64');
    expect(runSchema.safeParse({ prgPath: 'C:/out/p.prg', disk: '' }).success).toBe(false);
    expect(diskOpenSchema.parse(undefined)).toEqual({});
    // a tape for the datasette, and a .tap VICE autostarts
    expect(runSchema.parse({ prgPath: 'C:/out/p.prg', tape: 'C:/tmp/tape.tap' }).tape).toBe('C:/tmp/tape.tap');
    expect(runSchema.safeParse({ prgPath: 'C:/out/p.prg', tape: '' }).success).toBe(false);
    expect(tapeOpenSchema.parse(undefined)).toEqual({});
  });

  it('accepts a project with binary file data from the renderer', () => {
    expect(projectSchema.safeParse(demoProject()).success).toBe(true);
    expect(projectSchema.safeParse({ ...demoProject(), files: [{ id: 'x', name: 'a.prg', load: 0x0801, bytes: [1, 2, 3] }] }).success).toBe(false);
  });

  it('requires exactly one export destination', () => {
    expect(exportWriteSchema.safeParse({ target: 'temp', files: {} }).success).toBe(true);
    expect(exportWriteSchema.safeParse({ dir: 'C:\\out', files: {} }).success).toBe(true);
    expect(exportWriteSchema.safeParse({ files: {} }).success).toBe(false);
    expect(exportWriteSchema.safeParse({ dir: 'C:\\out', target: 'pick', files: {} }).success).toBe(false);
  });
});

describe('RecentFolders', () => {
  it('remembers the folder per dialog, falls back to the last one, and keeps them for the next start', () => {
    const store = tmp(), a = tmp(), b = tmp();
    const r = new RecentFolders(store);
    expect(r.folder('prg')).toBeUndefined();
    r.remember('prg', a);
    expect([r.folder('prg'), r.folder('disk')]).toEqual([a, a]);
    r.remember('disk', b);
    expect([r.folder('prg'), r.folder('disk'), r.folder('project')]).toEqual([a, b, b]);
    const again = new RecentFolders(store);
    expect([again.folder('prg'), again.folder('disk')]).toEqual([a, b]);
  });

  it('skips folders that are gone and survives a broken file', () => {
    const store = tmp(), a = tmp();
    const r = new RecentFolders(store);
    r.remember('prg', join(a, 'deleted'));
    expect(r.folder('prg')).toBeUndefined();
    writeFileSync(join(store, 'recent-folders.json'), '{ not json');
    expect(new RecentFolders(store).folder('prg')).toBeUndefined();
    writeFileSync(join(store, 'recent-folders.json'), JSON.stringify({ prg: 42 }));
    expect(new RecentFolders(store).folder('prg')).toBeUndefined();
  });
});

describe('Settings → Choose folder…', () => {
  const touch = (p: string) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, ''); return p; };

  it('finds the program in the folder, in its bin or win32 folder, or one folder further down', () => {
    const vice = toolLook('vicePath', true), exo = toolLook('exomizerPath', true);
    const root = tmp();
    // a VICE zip unpacked into the folder: x64sc.exe in its bin folder, found from either folder
    const x64sc = touch(join(root, 'GTK3VICE-3.10-win64', 'bin', 'x64sc.exe'));
    expect(findInFolder(vice, join(root, 'GTK3VICE-3.10-win64'))).toBe(x64sc);
    expect(findInFolder(vice, root)).toBe(x64sc);
    expect(findInFolder(vice, join(root, 'GTK3VICE-3.10-win64', 'bin'))).toBe(x64sc);
    // the highest version first; one right in the folder before those further down
    touch(join(root, 'GTK3VICE-3.9-win64', 'bin', 'x64sc.exe'));
    expect(findInFolder(vice, root)).toBe(x64sc);
    const top = touch(join(root, 'x64sc.exe'));
    expect(findInFolder(vice, root)).toBe(top);
    // an Exomizer release keeps it in win32
    const e = touch(join(root, 'exomizer-3.1.1', 'win32', 'exomizer.exe'));
    expect(findInFolder(exo, root)).toBe(e);
    // not there: null (a folder with that name is not the program)
    const empty = tmp();
    mkdirSync(join(empty, 'x64sc.exe'));
    expect(findInFolder(vice, empty)).toBeNull();
    expect(findInFolder(vice, join(empty, 'gone'))).toBeNull();
  });

  it('looks for the file each setting is', () => {
    expect(toolLook('javaPath', true)).toMatchObject({ names: ['java.exe'], under: ['bin'] });
    expect(toolLook('javaPath', false).names).toEqual(['java']);
    expect(toolLook('kickJar', true)).toMatchObject({ names: ['KickAss.jar'], filter: { extensions: ['jar'] } });
    expect(toolLook('viceQuicksave', true).names).toEqual(['C64SC.vsf', 'C64.vsf']);
    expect(toolLook('unpackerPath', true).names).toEqual(['unp64.exe']);
    expect(toolLook('editorPath', true).names).toEqual(['subl.exe', 'Code.exe', 'notepad++.exe']);
    // the quicksave VICE x64sc writes is preferred over x64's; a JDK's java over nothing further down
    const dir = tmp();
    touch(join(dir, 'C64.vsf')); const sc = touch(join(dir, 'C64SC.vsf'));
    expect(findInFolder(toolLook('viceQuicksave', true), dir)).toBe(sc);
    const java = touch(join(dir, 'Java', 'jdk-21', 'bin', 'java.exe'));
    touch(join(dir, 'Java', 'jdk-17', 'bin', 'java.exe'));
    expect(findInFolder(toolLook('javaPath', true), join(dir, 'Java'))).toBe(java);
  });

  it('opens the dialog at the folder of the path set, above its bin folder', () => {
    const root = tmp();
    const x64sc = touch(join(root, 'vice', 'bin', 'x64sc.exe')), jar = touch(join(root, 'KickAssembler', 'KickAss.jar'));
    expect(startFolder(x64sc)).toBe(join(root, 'vice'));
    expect(startFolder(jar)).toBe(join(root, 'KickAssembler'));
    expect(startFolder(join(root, 'KickAssembler', 'gone.jar'))).toBe(join(root, 'KickAssembler'));
    expect(startFolder(join(root, 'vice'))).toBe(join(root, 'vice'));
    expect([startFolder(''), startFolder(undefined), startFolder('x64sc'), startFolder(join(root, 'gone', 'x64sc.exe'))]).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('takes only the toolchain paths', () => {
    expect(locateSchema.parse({ key: 'vicePath', current: 'C:\\C64\\vice\\x64sc.exe' }).key).toBe('vicePath');
    for (const bad of [{ key: 'outDir' }, { key: 'kickArgs' }, { key: 'vicePath', extra: 1 }, { key: 'vicePath', current: 'x'.repeat(1025) }, {}])
      expect(locateSchema.safeParse(bad).success).toBe(false);
  });
});

describe('projects', () => {
  it('check a name the way Windows takes a folder name', () => {
    expect(projectNameProblem('raster demo')).toBeNull();
    expect(projectNameProblem('my-demo_2')).toBeNull();
    for (const bad of ['', '   ', 'a:b', 'a/b', 'a\\b', 'what?', 'end.', 'CON', 'lpt1', 'nul.txt', 'x'.repeat(81)]) expect(projectNameProblem(bad), bad).not.toBeNull();
    expect(projectNameOf(join('C:', 'p', 'raster', 'raster.mimir'))).toBe('raster');
    expect(projectNameOf('old.json')).toBe('old');
    expect(projectNameOf(join('C:', 'p', 'raster', 'raster.mimir.json'))).toBe('raster');
  });

  it('have a file of their own kind, .mimir, and know those of an older Mimir', () => {
    expect(projectFileName('raster')).toBe('raster.mimir');
    expect(['a.mimir', 'A.MIMIR', 'a.mimir.json', 'a.json', 'mimir', 'a.mimir.txt', 'a.krproj.json'].map(isProjectFile)).toEqual([true, true, true, false, false, false, false]);
    expect(['a.mimir', 'a.mimir.json', 'a.json', 'a.krproj.json', 'a.prg'].map(opensAsProject)).toEqual([true, true, true, true, false]);
    // a folder's own: named after it, the new name before the old one, else the first there is
    expect(projectFileIn('Game', ['a.mimir', 'game.mimir.json', 'game.mimir', 'main.asm'])).toBe('game.mimir');
    expect(projectFileIn('game', ['a.mimir', 'game.mimir.json'])).toBe('game.mimir.json');
    expect(projectFileIn('game', ['b.mimir.json', 'c.mimir'])).toBe('c.mimir');
    expect(projectFileIn('game', ['main.asm', 'data.json'])).toBeUndefined();
  });

  it('are found among the arguments Windows starts Mimir with', () => {
    const dir = tmp(), file = join(dir, 'my game.mimir');
    expect(projectOfArgs(['Mimir Studio.exe', file], 'C:\\')).toBe(file);
    expect(projectOfArgs(['electron.exe', 'out/main/index.js', '--user-data-dir=x.mimir', 'my game.mimir'], dir)).toBe(file);
    expect(projectOfArgs(['Mimir Studio.exe', join(dir, 'old.mimir.json')], dir)).toBe(join(dir, 'old.mimir.json'));
    expect(projectOfArgs(['Mimir Studio.exe', '--flag', 'a.prg', 'package.json'], dir)).toBeNull();
    expect(projectOfArgs(['x.mimir'], dir)).toBeNull();
  });

  it("rename an older Mimir's project file, never over one that is there, and keep the project's place", async () => {
    const store = tmp(), dir = tmp(), old = join(dir, 'game.mimir.json'), p = new ProjectStore(store, tmp());
    writeFileSync(old, '{"a":1}');
    p.enter(homeOf(old), true);
    p.enter(homeOf(join(dir, 'other.mimir')), false);
    p.enter(homeOf(old), true);
    writeFileSync(join(dir, 'game.mimir'), 'mine');
    await expect(renameProjectFile(p.current!)).rejects.toThrow(/game\.mimir is in .* already/);
    expect([readFileSync(old, 'utf8'), readFileSync(join(dir, 'game.mimir'), 'utf8')]).toEqual(['{"a":1}', 'mine']);
    rmSync(join(dir, 'game.mimir'));
    const home = await renameProjectFile(p.current!);
    expect(home).toEqual({ name: 'game', dir, file: join(dir, 'game.mimir') });
    expect([existsSync(old), readFileSync(home.file, 'utf8')]).toEqual([false, '{"a":1}']);
    p.renamed(home);
    expect(p.current).toEqual(home);
    const again = new ProjectStore(store, tmp()).start();
    expect(again.last).toMatchObject({ kind: 'project', home, exists: true, asm: true });
    expect(again.recent.map(r => r.file)).toEqual([home.file, join(dir, 'other.mimir')]);
    // one that has the name already stays
    expect(await renameProjectFile(home)).toEqual(home);
  });

  it('remember what was worked on last and the projects opened last, for the next start', () => {
    const store = tmp(), docs = tmp(), a = tmp(), b = tmp();
    const p = new ProjectStore(store, docs);
    expect(p.start()).toEqual({ last: null, resume: null, recent: [], parent: join(docs, 'Mimir') });
    const ha = homeOf(join(a, 'a.mimir')), hb = homeOf(join(b, 'b.mimir'));
    writeFileSync(ha.file, '{}');
    p.enter(ha);
    p.enter(hb);
    p.enter(ha);
    expect(p.current).toEqual(ha);
    // a reloaded window goes on with it; the next start offers it
    expect(p.start()).toMatchObject({ last: { kind: 'project', home: ha, exists: true }, resume: { kind: 'project', home: ha } });
    const again = new ProjectStore(store, docs);
    expect(again.start()).toMatchObject({ last: { kind: 'project', home: ha, exists: true }, resume: null });
    expect(again.recent().map(r => [r.name, r.exists])).toEqual([['a', true], ['b', false]]);
    expect(again.isRecent(hb.file.toUpperCase())).toBe(true);
    expect(again.isRecent(join(a, 'other.mimir'))).toBe(false);
    again.unsaved();
    expect(again.current).toBeNull();
    expect(again.start()).toMatchObject({ last: { kind: 'unsaved' }, resume: { kind: 'unsaved' } });
    expect(again.forget(hb.file).map(r => r.name)).toEqual(['a']);
    for (let i = 0; i < RECENT_PROJECTS + 3; i++) again.enter(homeOf(join(a, `p${i}`, `p${i}.mimir`)));
    expect(again.recent()).toHaveLength(RECENT_PROJECTS);
    // where new projects go: the documents folder's Mimir, else where the last one went (while it is there)
    again.rememberParent(b);
    expect(new ProjectStore(store, docs).parent()).toBe(b);
    again.rememberParent(join(b, 'gone'));
    expect(new ProjectStore(store, docs).parent()).toBe(join(docs, 'Mimir'));
    writeFileSync(join(store, 'projects.json'), '{ not json');
    expect(new ProjectStore(store, docs).start()).toMatchObject({ last: null, recent: [] });
  });

  it('keep whether each project is an Assembler project, and read it once from the file for those kept before', () => {
    const store = tmp(), docs = tmp(), a = tmp(), b = tmp(), c = tmp();
    const ha = homeOf(join(a, 'a.mimir')), hb = homeOf(join(b, 'b.mimir')), hc = homeOf(join(c, 'c.mimir'));
    writeFileSync(ha.file, JSON.stringify({ name: 'a', asm: { lang: 'kickass', main: 'main.asm' } }));
    writeFileSync(hb.file, JSON.stringify({ name: 'b', files: [], settings: { asm: 'not the kind' } }));
    // as a store of an older Mimir wrote it: no kinds (c's file is not there)
    writeFileSync(join(store, 'projects.json'), JSON.stringify({ last: { kind: 'project', file: ha.file }, recent: [ha, hb, hc].map((h, i) => ({ file: h.file, opened: i })) }));
    const p = new ProjectStore(store, docs);
    expect(p.start()).toMatchObject({ last: { kind: 'project', home: ha, exists: true, asm: true } });
    expect(p.recent().map(r => [r.name, r.asm])).toEqual([['a', true], ['b', false], ['c', false]]);
    // read once: the kinds are kept, and what the window says when it opens a project wins over the file
    const kept = JSON.parse(readFileSync(join(store, 'projects.json'), 'utf8')) as { recent: { asm?: boolean }[] };
    expect(kept.recent.map(r => r.asm)).toEqual([true, false, undefined]);
    p.enter(hb, true);
    expect(new ProjectStore(store, docs).start()).toMatchObject({ last: { home: hb, asm: true }, recent: [{ name: 'b', asm: true }, { name: 'a', asm: true }, { name: 'c', asm: false }] });
    expect(isAsmProjectFile(join(c, 'nothing.mimir'))).toBe(false);
  });

  it('keep whether each project is a SidTracker project, whose songs\' folder the dialogs begin in while it is open', () => {
    const store = tmp(), docs = tmp(), a = tmp(), b = tmp();
    const ha = homeOf(join(a, 'a.mimir')), hb = homeOf(join(b, 'b.mimir'));
    writeFileSync(ha.file, JSON.stringify({ name: 'a', tracker: { song: 'a.mtrk' } }));
    writeFileSync(hb.file, JSON.stringify({ name: 'b', files: [] }));
    writeFileSync(join(store, 'projects.json'), JSON.stringify({ last: { kind: 'project', file: ha.file }, recent: [ha, hb].map((h, i) => ({ file: h.file, opened: i })) }));
    const p = new ProjectStore(store, docs);
    expect(p.start()).toMatchObject({ last: { home: ha, exists: true, asm: false, tracker: true } });
    expect(p.recent().map(r => [r.name, !!r.asm, !!r.tracker])).toEqual([['a', false, true], ['b', false, false]]);
    p.enter(ha, false, true);
    expect(p.songs).toBe(ha.dir);
    p.enter(hb, false, false);
    expect(p.songs).toBeNull();
    expect(new ProjectStore(store, docs).start()).toMatchObject({ last: { home: hb, tracker: false } });
  });

  it('open the folder dialog where a folder is: the suggested one, or the nearest above it before it is made', () => {
    const docs = tmp();
    expect(nearestFolder(docs)).toBe(docs);
    expect(nearestFolder(join(docs, 'Mimir'))).toBe(docs);
    expect(nearestFolder(join(docs, 'Mimir', 'deeper', 'still'))).toBe(docs);
    expect(nearestFolder(new ProjectStore(tmp(), docs).parent())).toBe(docs);
  });

  it('give the project of this run its folders for the export, the build and the packed file', () => {
    const p = new ProjectStore(tmp(), tmp()), dir = tmp();
    expect(p.folder('build')).toBeNull();
    p.enter(homeOf(join(dir, 'x.mimir')));
    expect(p.folder('source')).toBe(join(dir, 'source'));
    expect([existsSync(join(dir, 'source')), existsSync(join(dir, 'build'))]).toEqual([true, false]);
  });

  it("make a project's folder, never over a project of that name", async () => {
    const parent = tmp();
    const home = await createProjectFolder(parent, ' raster ');
    expect(home).toEqual({ name: 'raster', dir: join(parent, 'raster'), file: join(parent, 'raster', 'raster.mimir') });
    expect(existsSync(home.dir)).toBe(true);
    writeFileSync(home.file, '{}');
    await expect(createProjectFolder(parent, 'raster')).rejects.toThrow(/There is a project called raster/);
    await expect(createProjectFolder(parent, 'a|b')).rejects.toThrow(/cannot have/);
    // nor over an older Mimir's
    mkdirSync(join(parent, 'older'));
    writeFileSync(join(parent, 'older', 'older.mimir.json'), '{}');
    await expect(createProjectFolder(parent, 'older')).rejects.toThrow(/There is a project called older/);
    // a folder that is there without a project in it takes one
    mkdirSync(join(parent, 'empty'));
    expect((await createProjectFolder(parent, 'empty')).dir).toBe(join(parent, 'empty'));
  });

  it("move the work without a project into it: the export copied, the app's own build and pack folders moved", async () => {
    const home = await createProjectFolder(tmp(), 'moved');
    const exportDir = join(tmp(), 'export');
    mkdirSync(exportDir);
    writeFileSync(join(exportDir, 'main.asm'), '; mine');
    mkdirSync(join(exportDir, 'include'));
    writeFileSync(join(exportDir, 'include', 'hw.asm'), '; hw');
    const buildDir = mkdtempSync(join(tmpdir(), 'mimir-build-'));
    writeFileSync(join(buildDir, 'main.prg'), new Uint8Array([1, 8, 96]));
    const packDir = mkdtempSync(join(tmpdir(), 'mimir-pack-'));
    writeFileSync(join(packDir, 'main-exo.prg'), new Uint8Array([1, 8, 0]));
    expect([isOwnTemp(buildDir), isOwnTemp(exportDir), isOwnTemp(join(buildDir, 'sub'))]).toEqual([true, false, false]);

    const moved = await gatherWork(home, { exportDir, buildDir, packed: join(packDir, 'main-exo.prg') });
    expect(moved).toEqual({ source: join(home.dir, 'source'), build: join(home.dir, 'build'), packed: join(home.dir, 'packed', 'main-exo.prg') });
    expect(readFileSync(join(home.dir, 'source', 'include', 'hw.asm'), 'utf8')).toBe('; hw');
    expect([...readFileSync(join(home.dir, 'build', 'main.prg'))]).toEqual([1, 8, 96]);
    expect(existsSync(moved.packed!)).toBe(true);
    // the folder the user picked stays; the app's own temp folders are gone
    expect(existsSync(join(exportDir, 'main.asm'))).toBe(true);
    expect([existsSync(buildDir), existsSync(packDir)]).toEqual([false, false]);
    // nothing to move: nothing moves
    expect(await gatherWork(await createProjectFolder(tmp(), 'empty'), {})).toEqual({});
  });
});

describe('settings from before the rename', () => {
  it('come along once from the old folder into the app\'s own, not into a profile of its own', () => {
    const appData = tmp(), old = join(appData, '@kickreasm', 'desktop'), now = join(appData, '@mimir', 'desktop');
    mkdirSync(join(old, 'Local Storage', 'leveldb'), { recursive: true });
    writeFileSync(join(old, 'settings.json'), '{"kickJar":"C:\\\\C64\\\\KickAss.jar"}');
    writeFileSync(join(old, 'recent-folders.json'), '{}');
    writeFileSync(join(old, 'Local Storage', 'leveldb', '000003.log'), 'ui');
    mkdirSync(join(old, 'Cache'));
    // a test's own profile is left alone
    expect(bringOldSettings(appData, join(appData, 'e2e-profile'), '@mimir/desktop')).toEqual([]);
    expect(bringOldSettings(appData, now, '@mimir/desktop')).toEqual(['settings.json', 'recent-folders.json', 'Local Storage']);
    expect(readFileSync(join(now, 'settings.json'), 'utf8')).toContain('KickAss.jar');
    expect(existsSync(join(now, 'Local Storage', 'leveldb', '000003.log'))).toBe(true);
    expect(existsSync(join(now, 'Cache'))).toBe(false);
    // once: what the app has saved since stays
    writeFileSync(join(now, 'settings.json'), '{}');
    expect(bringOldSettings(appData, now, '@mimir/desktop')).toEqual([]);
    expect(readFileSync(join(now, 'settings.json'), 'utf8')).toBe('{}');
  });
});

describe('project files', () => {
  it('round-trips a project through .mimir', async () => {
    const path = join(tmp(), 'demo.mimir');
    const p = { ...demoProject(), labels: { 0x0810: 'main' } };
    await writeProjectFile(path, p);
    const back = await readProjectFile(path);
    expect(back.files[0].bytes).toEqual(p.files[0].bytes);
    expect(back.labels).toEqual({ 2064: 'main' });
    expect(JSON.parse(readFileSync(path, 'utf8')).format).toBe('mimir-project');
  });

  it('saves and opens a new project, which has no files yet', async () => {
    const path = join(tmp(), 'new.mimir');
    const p = createProject({ name: 'new', files: [] });
    expect(projectSchema.safeParse(p).success).toBe(true);
    await writeProjectFile(path, p);
    expect(await readProjectFile(path)).toMatchObject({ name: 'new', files: [] });
  });

  it('opens a project saved before the rename (KickReasm Studio, .krproj.json), and saves it as Mimir Studio does', async () => {
    const dir = tmp(), path = join(dir, 'old.krproj.json');
    writeFileSync(path, JSON.stringify({ ...serializeProject({ ...demoProject(), name: 'old' }), format: LEGACY_PROJECT_FORMAT }));
    const back = await readProjectFile(path);
    expect(back.name).toBe('old');
    expect(back.format).toBe('mimir-project');
    await writeProjectFile(join(dir, 'old.mimir'), back);
    expect(JSON.parse(readFileSync(join(dir, 'old.mimir'), 'utf8')).format).toBe('mimir-project');
  });

  it('rejects files that are not projects', async () => {
    const path = join(tmp(), 'nope.json');
    writeFileSync(path, JSON.stringify({ hello: 1 }));
    await expect(readProjectFile(path)).rejects.toThrow(/not a Mimir project/);
  });

  it('opens PRGs and VICE snapshots, the snapshot as its RAM from $0200 with its entry points', async () => {
    const [snap, prg] = await readPrgFiles([join(__dirname, '../../../fixtures/vsf/raster-demo.vsf'), join(__dirname, '../../../fixtures/prg/raster-demo.prg')]);
    expect(snap).toMatchObject({ name: 'raster-demo.prg', load: 0x0200, entries: [0x08c7, 0x08b7], start: 0x0810, snapshot: 'VICE 3.10 snapshot of a C64SC, PC $08c7, $01 = $37' });
    expect(snap.bytes.length).toBe(0xfe00);
    expect(snap.id).toBeTruthy();
    expect(prg).toMatchObject({ name: 'raster-demo.prg', load: 0x0801 });
    expect(prg.entries).toBeUndefined();
    // the zero page and the stack too, when asked
    const [zp] = await readPrgFiles([join(__dirname, '../../../fixtures/vsf/raster-demo.vsf')], { zeroPage: true });
    expect(zp).toMatchObject({ load: 0x0002, start: 0x0810 });
    expect(zp.bytes.length).toBe(0xfffe);
    expect(prgOpenSchema.parse({ zeroPage: true })).toEqual({ zeroPage: true });
    // the File menu's choices: what the dialog asks for
    for (const kind of ['prg', 'crt', 'vsf', 'add'] as const) expect(prgOpenSchema.parse({ kind })).toEqual({ kind });
    expect(() => prgOpenSchema.parse({ kind: 'd64' })).toThrow();
  });

  it('Smart attach opens each file as its extension says, a project or one source by itself', () => {
    expect(['a.prg', 'B.PRG', 'x.vsf', 'cart.CRT', 'disk.d64', 'demo.mimir', 'my border.asm', 'C:\\c64\\intro.Asm', 'noext', 'data.bin', 'game.p00', 'odd.prg.d64', 'game.TAP'].map(smartKind))
      .toEqual(['prg', 'prg', 'vsf', 'crt', 'd64', 'project', 'asm', 'asm', 'prg', 'prg', 'prg', 'd64', 'tap']);
    // a G64 (GCR tracks, copy protection and all) is mounted as a disk too
    expect(smartKind('Arctic Fox.G64')).toBe('d64');
    // a T64 tape archive goes in the datasette as a TAP does
    expect(smartKind('Paradroid.T64')).toBe('tap');
    // PRGs, snapshots and cartridges together, one disk, one tape and one source; the others are left with why
    expect(smartPlan(['a.prg', 'one.d64', 'x.vsf', 'two.d64', 'a.asm', 'b.asm', 'c.crt', 'one.tap', 'two.tap', 'three.t64'])).toEqual({
      project: null, asm: 'a.asm', disk: 'one.d64', tape: 'one.tap', files: ['a.prg', 'x.vsf', 'c.crt'],
      left: [{ path: 'two.d64', why: 'one disk is mounted at a time' }, { path: 'b.asm', why: 'Brokkr packs one source at a time' }, { path: 'two.tap', why: 'one tape is in the datasette at a time' }, { path: 'three.t64', why: 'one tape is in the datasette at a time' }],
    });
    // a project takes the place of the work: it opens by itself
    expect(smartPlan(['a.prg', 'demo.mimir', 'a.asm'])).toEqual({
      project: 'demo.mimir', asm: null, disk: null, tape: null, files: [],
      left: [{ path: 'a.prg', why: 'a project opens by itself' }, { path: 'a.asm', why: 'a project opens by itself' }],
    });
    expect(smartAttachSchema.parse(undefined)).toEqual({});
    expect(smartAttachSchema.parse({ zeroPage: true })).toEqual({ zeroPage: true });
    expect(() => smartAttachSchema.parse({ paths: ['C:\\x.prg'] })).toThrow();
  });

  it('opens a cartridge as every chip, each with the image, which the project schemas keep with work at bank addresses', async () => {
    const path = join(__dirname, '../../../fixtures/crt/mimir-demo.crt'), crt = new Uint8Array(readFileSync(path));
    const opened = await readPrgFiles([path]);
    expect(opened.map(f => [f.name, f.load, f.bytes.length, f.chip])).toEqual([['bank00_8000.prg', 0x8000, 0x2000, 0], ['bank01_8000.prg', 0x8000, 0x2000, 1]]);
    expect(opened[0].cart).toEqual({ name: 'mimir-demo.crt', crt });
    expect(opened[1].cart).toBe(opened[0].cart);
    const p = createProject({ files: opened, cart: opened[0].cart });
    const saved = projectSchema.parse(p);
    expect(saved.cart?.crt).toEqual(crt);
    expect(saved.files[0].chip).toBe(0);
    const read = deserializeProject(serializedProjectSchema.parse(JSON.parse(JSON.stringify(serializeProject(p)))) as SerializedProject);
    expect(read.cart?.crt).toEqual(crt);
    expect(read.files[0].chip).toBe(0);
    expect(() => projectSchema.parse({ ...p, cart: { name: 'x.crt', crt: new Uint8Array(10) } })).toThrow(/not a cartridge image/);
    // a label, an override and the program start in bank 1 (spec 13.9b: $1:8000 is $18000)
    const banked = { ...p, labels: { 0x18000: 'text' }, overrides: [{ start: 0x18000, end: 0x18010, type: 'text' as const }], entryPoint: 0x18000 };
    expect(projectSchema.parse(banked).overrides[0].start).toBe(0x18000);
    expect(serializedProjectSchema.parse(JSON.parse(JSON.stringify(serializeProject(banked)))).entryPoint).toBe(0x18000);
    expect(runSchema.parse({ prgPath: 'c.crt', cart: true })).toEqual({ prgPath: 'c.crt', cart: true });
  });

  it('reads .d64 and .g64 disk images and refuses anything else', async () => {
    const dir = tmp(), disk = join(dir, 'disk.d64'), big = join(dir, 'big.d64'), odd = join(dir, 'odd.d64'), prg = join(dir, 'p.d64'), gcr = join(dir, 'disk.g64');
    writeFileSync(disk, makeD64({ name: 'test', files: [{ name: 'a', data: Uint8Array.from([1, 8, 0x60]) }] }));
    writeFileSync(big, new Uint8Array(2_000_000));
    writeFileSync(odd, new Uint8Array(300000));
    writeFileSync(prg, Uint8Array.from([1, 8, 0x60]));
    // a G64 with its tables and no tracks: its sectors all read as errors, and it has no files
    const g64 = new Uint8Array(12 + 84 * 8);
    g64.set([...'GCR-1541'].map(c => c.charCodeAt(0)));
    g64[9] = 84;
    writeFileSync(gcr, g64);
    const r = await readDiskImage(disk);
    expect(r).toMatchObject({ path: disk, name: 'disk.d64', sides: [] });
    expect(r.bytes.length).toBe(174848);
    expect(await readDiskImage(gcr)).toMatchObject({ path: gcr, name: 'disk.g64' });
    await expect(readDiskImage(big)).rejects.toThrow(/big\.d64 is not a \.d64 or \.g64 disk image \(2000000 bytes\)/);
    await expect(readDiskImage(odd)).rejects.toThrow(/not a \.d64 or \.g64 disk image: 300000 bytes/);
    await expect(readDiskImage(prg)).rejects.toThrow(/not a \.d64 or \.g64 disk image: 3 bytes/);
  });

  it('reads a project\'s images again: those mounted from a dialog before, each alone, the others told about (spec 13.5t)', async () => {
    const store = tmp(), dir = tmp(), side = (n: string) => makeD64({ name: n, files: [{ name: 'a', data: Uint8Array.from([1, 8, 0x60]) }] });
    const one = join(dir, 'demo_side1.d64'), two = join(dir, 'demo_side2.d64'), gone = join(dir, 'gone.d64'), other = join(dir, 'other.d64'), bad = join(dir, 'bad.d64'), tap = join(dir, 'game.tap');
    writeFileSync(one, side('one')); writeFileSync(two, side('two')); writeFileSync(other, side('other')); writeFileSync(bad, new Uint8Array(300000));
    const tapBytes = new Uint8Array(20 + 8); tapBytes.set([...'C64-TAPE-RAW'].map(c => c.charCodeAt(0))); tapBytes[16] = 8;
    writeFileSync(tap, tapBytes);
    const known = new KnownMedia(store);
    expect(known.has(one)).toBe(false);
    known.remember([one, two, null, undefined, gone, bad, tap]);
    // (kept for the next start, and known however the path is written)
    const again = new KnownMedia(store);
    expect([again.has(one), again.has(one.toUpperCase()), again.has(other), again.has('')]).toEqual([true, true, false, false]);
    const r = await restoreMedia({ disks: [two, gone, other, bad, one], tapes: [tap] }, p => again.has(p));
    expect(r.disks.map(d => [d.name, !!d.bytes])).toEqual([['demo_side2.d64', true], ['gone.d64', false], ['other.d64', false], ['bad.d64', false], ['demo_side1.d64', true]]);
    expect(r.disks[0].bytes).toEqual(side('two'));
    expect(r.disks[0].path).toBe(two);
    expect(r.disks[1].error).toBe(`gone.d64 is not in ${dir} any more`);
    expect(r.disks[2].error).toContain('other.d64 was not mounted from a dialog on this computer before');
    expect(r.disks[3].error).toMatch(/not a \.d64 or \.g64 disk image: 300000 bytes/);
    expect(r.tapes).toEqual([{ path: tap, name: 'game.tap', bytes: tapBytes }]);
    expect(await restoreMedia({}, () => true)).toEqual({ disks: [], tapes: [] });
    // a broken file only means no image is known
    writeFileSync(join(store, 'known-media.json'), '{ not json');
    expect(new KnownMedia(store).has(one)).toBe(false);
  });

  it('reads the release\'s next sides from the disk\'s folder, in order, and leaves out what is not a disk image', async () => {
    const dir = tmp(), side = (n: string) => makeD64({ name: n, files: [{ name: 'a', data: Uint8Array.from([1, 8, 0x60]) }] });
    writeFileSync(join(dir, 'demo_side1.d64'), side('one'));
    writeFileSync(join(dir, 'demo_side3.d64'), side('three'));
    writeFileSync(join(dir, 'demo_side2.d64'), side('two'));
    writeFileSync(join(dir, 'demo_side4.d64'), new Uint8Array(300000));
    writeFileSync(join(dir, 'other_side2.d64'), side('other'));
    const r = await readDiskImage(join(dir, 'demo_side1.d64'));
    expect(r.sides.map(s => s.name)).toEqual(['demo_side2.d64', 'demo_side3.d64']);
    expect(r.sides[0].bytes).toEqual(side('two'));
    expect((await readDiskImage(join(dir, 'demo_side3.d64'))).sides).toEqual([]);
  });
});

const jar = process.env.KICKASS_JAR || findKickAssJar();
const javaOk = !!jar && spawnSync('java', ['-version'], { windowsHide: true }).status === 0;

/** the Exomizer the installer bundles (apps/desktop/vendor/exomizer), on Windows */
const vendorExo = process.platform === 'win32' && existsSync(join(__dirname, '..', 'vendor', 'exomizer', 'exomizer.exe')) ? join(__dirname, '..', 'vendor', 'exomizer', 'exomizer.exe') : null;

/** the 64tass the installer bundles (apps/desktop/vendor/64tass), on Windows */
const vendorTass = process.platform === 'win32' && existsSync(join(__dirname, '..', 'vendor', '64tass', '64tass.exe')) ? join(__dirname, '..', 'vendor', '64tass', '64tass.exe') : null;

describe('toolchain runner', () => {
  it('reports a missing KickAss.jar as a problem instead of failing', async () => {
    const dir = tmp(); const policy = new PathPolicy(); policy.allow(dir);
    const r = await buildWithAssembler({ dir, entries: ['x.asm'] }, toolchain({ kickJar: join(dir, 'missing.jar') }), policy);
    expect(r.ok).toBe(false);
    expect(r.problems[0].message).toMatch(/KickAss\.jar not found/);
  });

  it('refuses folders outside the policy', async () => {
    await expect(buildWithAssembler({ dir: tmp(), entries: ['x.asm'] }, toolchain(), new PathPolicy())).rejects.toThrow(/outside the folders/);
  });

  it.skipIf(!javaOk)('builds the demo with the real KickAss.jar byte-identical', async () => {
    const p = demoProject();
    const A = analyze(p), R = render(A, p);
    const dir = tmp(); const policy = new PathPolicy(); policy.allow(dir);
    await writeVfs(dir, R.files);
    const r = await buildWithAssembler({ dir, entries: ['raster-demo.asm'] }, toolchain({ kickJar: jar! }), policy);
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.commands[0]).toEqual(['java', '-jar', jar, 'raster-demo.asm', '-odir', 'out', '-vicesymbols', '-showmem']);
    expect(r.prg!.subarray(2)).toEqual(p.files[0].bytes);
    expect(r.outputs[0].vsPath).not.toBeNull();
  }, 60_000);

  it('reports a missing 64tass as a problem, and builds the demo written for 64tass with the bundled one byte-identical', async () => {
    const dir = tmp(); const policy = new PathPolicy(); policy.allow(dir);
    const none = await buildWithAssembler({ dir, entries: ['x.asm'], assembler: '64tass' }, toolchain({ tassPath: join(dir, '64tass.exe') }), policy);
    expect(none.ok).toBe(false);
    expect(none.problems[0].message).toMatch(/64tass not found/);
    if (!vendorTass) return;
    const p = demoProject(), q = { ...p, settings: { ...p.settings, assembler: '64tass' as const } };
    await writeVfs(dir, render(analyze(q), q).files);
    const r = await buildWithAssembler({ dir, entries: ['raster-demo.asm'], assembler: '64tass' }, toolchain({ tassPath: vendorTass }), policy);
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.commands[0]).toEqual([vendorTass, '-a', '-C', '--cbm-prg', '-o', 'out/raster-demo.prg', '--vice-labels', '-l', 'out/raster-demo.vs', 'raster-demo.asm']);
    expect(r.prg!.subarray(2)).toEqual(p.files[0].bytes);
    expect(r.outputs[0].vsPath).not.toBeNull();
  }, 60_000);

  it('opens the export in the editor of the settings, else the first found, once its source is there', async () => {
    const found = [{ name: 'Sublime Text', path: 'C:\\Program Files\\Sublime Text\\subl.exe' }, { name: 'Visual Studio Code', path: 'C:\\VS Code\\Code.exe' }];
    expect(currentEditor(toolchain(), found)).toEqual(found[0]);
    expect(currentEditor(toolchain({ editorPath: ' C:\\VS Code\\bin\\code.cmd ' }), found)).toEqual({ name: 'Visual Studio Code', path: 'C:\\VS Code\\bin\\code.cmd' });
    expect(currentEditor(toolchain(), [])).toBeNull();
    const dir = tmp();
    // nothing exported there yet: nothing is started
    expect(await openInEditor(dir, 'demo.asm', toolchain(), [])).toEqual({ opened: false, dir });
    writeFileSync(join(dir, 'demo.asm'), '');
    await expect(openInEditor(dir, 'demo.asm', toolchain(), [])).rejects.toThrow(/No external editor was found/);
    await expect(openInEditor(dir, 'demo.asm', toolchain({ editorPath: join(dir, 'subl.exe') }), [])).rejects.toThrow(/subl\.exe/);
  });

  it('starts the editor with the folder and the file, detached', async () => {
    // the editor is this Node, writing what it was given into the folder
    const dir = tmp(), script = "require('fs').writeFileSync(require('path').join(process.argv[1],'argv.json'),JSON.stringify(process.argv.slice(1)))";
    writeFileSync(join(dir, 'demo.asm'), '');
    expect(await openInEditor(dir, 'demo.asm', toolchain({ editorPath: process.execPath, editorArgs: `-e "${script}" {dir} {file}` }), [])).toMatchObject({ opened: true, dir, file: 'demo.asm' });
    await expect.poll(() => existsSync(join(dir, 'argv.json')), { timeout: 10_000 }).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'argv.json'), 'utf8'))).toEqual([dir, join(dir, 'demo.asm')]);
  });

  it('takes a plain .asm name to open in the editor', () => {
    expect(editorOpenSchema.parse({ file: 'demo.asm' })).toEqual({ file: 'demo.asm' });
    expect(editorOpenSchema.parse({ dir: 'C:\\w', file: 'demo.asm' })).toEqual({ dir: 'C:\\w', file: 'demo.asm' });
    expect(() => editorOpenSchema.parse({ file: 'demo.asm', exe: 'calc.exe' })).toThrow();
    expect(() => editorOpenSchema.parse({})).toThrow();
  });

  it('needs an Exomizer that exists', async () => {
    const req = { files: [{ name: 'game.prg', prg: Uint8Array.of(1, 8, 0) }], prefs: DEFAULT_PACK };
    await expect(packWithExomizer(req, toolchain(), new PathPolicy())).rejects.toThrow(/No Exomizer is set/);
    await expect(packWithExomizer(req, toolchain({ exomizerPath: join(tmp(), 'exomizer.exe') }), new PathPolicy())).rejects.toThrow(/Exomizer not found/);
  });

  it.skipIf(!vendorExo)('packs the demo with the bundled Exomizer in a pack folder the session may run', async () => {
    const p = demoProject(), policy = new PathPolicy();
    const prg = Uint8Array.from([p.files[0].load & 0xff, p.files[0].load >> 8, ...p.files[0].bytes]);
    const r = await packWithExomizer({ files: [{ name: 'raster-demo.prg', prg }], prefs: { ...DEFAULT_PACK, packer: 'exomizer' } }, toolchain({ exomizerPath: vendorExo! }), policy);
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ ok: true, name: 'raster-demo-exo.prg', check: { status: 'same' } });
    expect(r.path).toBe(join(r.dir, 'raster-demo-exo.prg'));
    expect(readFileSync(r.path!)).toEqual(Buffer.from(r.prg!));
    expect(policy.isAllowed(r.path!)).toBe(true);
    expect(r.prg!.length).toBeLessThan(prg.length);
  });

  it('packs the demo with Brokkr in a pack folder the session may run, with the inputs its command names', async () => {
    const p = demoProject(), policy = new PathPolicy();
    const prg = Uint8Array.from([p.files[0].load & 0xff, p.files[0].load >> 8, ...p.files[0].bytes]);
    // the worker thread is the built app's (out/main/brokkr-worker.js); here Brokkr runs in the test
    const r = await packWithBrokkr({ files: [{ name: 'raster-demo.prg', prg }], prefs: DEFAULT_PACK }, policy, req => packWithBrokkrCore(req.files, req.prefs));
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ ok: true, name: 'raster-demo-brokkr.prg', check: { status: 'same' } });
    expect(r.argv).toEqual(['brokkr', 'sfx', '--start', 'sys', '-o', 'raster-demo-brokkr.prg', 'raster-demo.prg']);
    expect(readFileSync(r.path!)).toEqual(Buffer.from(r.prg!));
    expect(readFileSync(join(r.dir, 'raster-demo.prg'))).toEqual(Buffer.from(prg));
    expect(policy.isAllowed(r.path!)).toBe(true);
    expect(r.prg!.length).toBeLessThan(prg.length);
  });

  it('writes the packed file to the folder the Pack view names too, and points the result at it', async () => {
    const p = demoProject(), policy = new PathPolicy(), out = tmp();
    const prg = Uint8Array.from([p.files[0].load & 0xff, p.files[0].load >> 8, ...p.files[0].bytes]);
    const req = { files: [{ name: 'raster-demo.prg', prg }], prefs: { ...DEFAULT_PACK, dir: out } };
    const r = await keepPacked(await packWithBrokkr(req, policy, q => packWithBrokkrCore(q.files, q.prefs)), out);
    expect(r.path).toBe(join(out, 'raster-demo-brokkr.prg'));
    expect(readFileSync(r.path!)).toEqual(Buffer.from(r.prg!));
    // the pack folder keeps its copy and the inputs, for the command shown
    expect(readFileSync(join(r.dir, 'raster-demo-brokkr.prg'))).toEqual(Buffer.from(r.prg!));
    // a failed pack writes nothing there
    const failed = await keepPacked({ ...r, ok: false, name: 'other.prg' }, out);
    expect(existsSync(join(out, 'other.prg'))).toBe(false);
    expect(failed.path).toBe(r.path);
  });

  it("leaves what a failed check in Brokkr's emulated C64 had in the pack folder, with the program, for a report", async () => {
    const policy = new PathPolicy(), prg = Uint8Array.of(0x01, 0x08, 0x60);
    const dump = [{ name: 'brokkr-check-file.prg', prg: Uint8Array.of(0x01, 0x08, 1, 2) }, { name: 'brokkr-check-memory.bin', prg: new Uint8Array(0x10000) }];
    const r = await packWithBrokkr({ files: [{ name: 'game.prg', prg }], prefs: DEFAULT_PACK }, policy, async () => ({
      ok: false, output: '', argv: [], commands: [], ms: 0, inputs: [{ name: 'game.prg', prg }], packed: null, check: null, error: 'BRK-E910',
      report: { crunched: null, saved: null, layout: [], decruncher: [], entry: null, errors: [] }, dump,
    }));
    expect(r.ok).toBe(false);
    for (const f of [{ name: 'game.prg', prg }, ...dump]) expect(readFileSync(join(r.dir, f.name))).toEqual(Buffer.from(f.prg));
  });

  it('writes crunched data in a file for each block, and the decruncher for them all, to both folders', async () => {
    const policy = new PathPolicy(), out = tmp();
    const prg = Uint8Array.from([0x00, 0x10, ...Array.from({ length: 0x2000 }, (_, i) => ((i * 7) ^ (i >> 4)) & 0xff)]);
    const prefs = { ...DEFAULT_PACK, mode: 'mem' as const, split: true, ranges: [{ start: 0x1000, end: 0x1800 }, { start: 0x2400, end: 0x3000 }], dir: out };
    const r = await keepPacked(await packWithBrokkr({ files: [{ name: 'game.prg', prg }], prefs }, policy, q => packWithBrokkrCore(q.files, q.prefs)), out);
    expect(r.check?.status).toBe('same');
    expect(r.files?.map(f => [f.name, f.kind])).toEqual([['game-brokkr-1000.prg', 'packed'], ['game-brokkr-2400.prg', 'packed'], ['game-brokkr-decrunch.prg', 'decruncher'], ['game-brokkr-decrunch.asm', 'source']]);
    for (const f of r.files!) {
      expect(f.path).toBe(join(out, f.name));
      expect(readFileSync(f.path)).toEqual(Buffer.from(f.prg));
      expect(readFileSync(join(r.dir, f.name))).toEqual(Buffer.from(f.prg));
    }
    expect(readFileSync(join(out, 'game-brokkr-decrunch.asm'), 'utf8')).toMatch(/^\.const ZP = \$f7/m);
    expect(r.commands).toHaveLength(4);
  });

  it.skipIf(!javaOk)('turns Kick Assembler errors into problems with file and line', async () => {
    const dir = tmp(); const policy = new PathPolicy(); policy.allow(dir);
    writeFileSync(join(dir, 'bad.asm'), '.pc = $1000 "Code"\n  lda unknown_label\n');
    const r = await buildWithAssembler({ dir, entries: ['bad.asm'] }, toolchain({ kickJar: jar! }), policy);
    expect(r.ok).toBe(false);
    expect(r.problems).toEqual([{ severity: 'error', file: 'bad.asm', line: 2, column: 7, message: "Unknown symbol 'unknown_label'" }]);
  }, 60_000);
});



describe("VICE's character ROM (screens in the Graphics tab)", () => {
  it("is looked for in VICE's C64 folder beside its bin folder, then beside the program", () => {
    expect(charRomFiles(' ')).toEqual([]);
    const v = join('/v', 'bin', 'x64sc.exe');
    expect(charRomFiles(v)).toEqual([join('/v', 'C64', 'chargen-901225-01.bin'), join('/v', 'C64', 'chargen'), join('/v', 'bin', 'C64', 'chargen-901225-01.bin'), join('/v', 'bin', 'C64', 'chargen')]);
  });

  it('reads the first file that is 4 KB', async () => {
    const dir = tmp();
    mkdirSync(join(dir, 'C64'));
    const files = charRomFiles(join(dir, 'bin', 'x64sc.exe'));
    expect(await readCharRom(files)).toEqual({ found: false, path: files[0] });
    writeFileSync(join(dir, 'C64', 'chargen-901225-01.bin'), new Uint8Array(100));
    writeFileSync(join(dir, 'C64', 'chargen'), Uint8Array.from({ length: 4096 }, (_, i) => i & 0xff));
    const r = await readCharRom(files);
    expect(r).toMatchObject({ found: true, path: files[1] });
    expect(r.found && [...r.bytes.subarray(0, 4)]).toEqual([0, 1, 2, 3]);
  });
});

const c64Roms = findC64Roms();
describe('the library (spec 10.6)', () => {
  const tune = () => makePsid(new Uint8Array([0x60, 0x60, 0x60]), 0x1000, 0x1000, 0x1001, 'Tune');
  const store = (dir: string, trashed: string[] = []) => new LibraryStore(() => dir, async p => { trashed.push(p); rmSync(p); });
  /** A second name for the file as it is on the disk now (a hard link), read by what is returned. A plain write empties
   *  that very file and fills it again, which the second name shows, and a crash in between leaves half of it; a new file
   *  put in its place leaves the old one whole under the second name. */
  const secondName = (file: string): (() => Buffer) => { const to = join(tmp(), 'second name'); linkSync(file, to); return () => readFileSync(to); };
  /** A file or a folder held as by a program that has it open for itself alone: what reads it is told EBUSY until it is let
   *  go of, with what is returned. (libuv's O_EXLOCK, no sharing on Windows, which Node has no name for) */
  const hold = (path: string): (() => void) => { const fd = openSync(path, constants.O_RDONLY | 0x10000000); return () => closeSync(fd); };

  it('is empty before anything is added, and writes nothing then', async () => {
    const dir = join(tmp(), 'Library');
    expect(await store(dir).list()).toEqual({ dir, exists: false, items: [], playlists: [] });
    expect(existsSync(dir)).toBe(false);
    expect(defaultLibraryDir(join('C:', 'Docs'))).toBe(join('C:', 'Docs', 'Mimir', 'Library'));
  });

  it('takes files in one go: one that is not of its kind stops none of the others, and none is written over', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir);
    const items = [{ kind: 'sid' as const, stem: 'Tune', bytes: tune(), entry: { name: 'Tune' } }, { kind: 'sid' as const, stem: 'Bad', bytes: new Uint8Array([1, 2, 3]), entry: { name: 'Bad' } },
      { kind: 'sprites' as const, stem: 'Hero', bytes: new Uint8Array(64), entry: { name: 'Hero', from: { text: '', file: 'Hero.bin' } } }, { kind: 'sid' as const, stem: 'tune', bytes: tune(), entry: { name: 'Again' } }];
    expect(libraryImportSchema.safeParse({ items }).success).toBe(true);
    expect(libraryImportSchema.safeParse({ items: [] }).success).toBe(false);
    expect(libraryImportSchema.safeParse({ items: [{ ...items[0], stem: '../x' }] }).success).toBe(false);
    const r = await lib.import(items);
    expect(r.added).toEqual([{ kind: 'sid', file: 'Tune.sid' }, { kind: 'sprites', file: 'Hero.spr' }, { kind: 'sid', file: 'tune (2).sid' }]);
    expect(r.failed).toEqual([{ name: 'Bad', problem: 'Not a SIDs file: not a PSID or RSID file' }]);
    expect(r.listing.items.map(i => i.name).sort()).toEqual(['Again', 'Hero', 'Tune']);
    expect(r.listing.items.find(i => i.name === 'Hero')).toMatchObject({ from: { text: '', file: 'Hero.bin' } });
  });

  it('keeps a picture of characters or sprites as one file of Mimir\'s own, with its picture, when it is renamed too', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir);
    const pic = (color: number): GfxPic => ({ kind: 'chars', pic: { mode: 'hires', cols: 2, rows: 1, chars: new Uint8Array(16).fill(0x3c), screen: Uint8Array.of(0, 1), color: Uint8Array.of(color, 5), bgs: new Uint8Array(4) } });
    const mat: GfxPic = { kind: 'sprites', mat: { cols: 1, rows: 1, hires: 1, multi: 1, wide: false, tall: true, sprites: new Uint8Array(128).fill(0x81), mc: Uint8Array.of(2, 3), bg: 6 } };
    const add = (p: GfxPic, stem: string) => lib.add({ kind: p.kind, stem, bytes: writeGfxPic(p), entry: { name: stem } });
    const cat = (await add(pic(3), 'Cat')).item, dog = (await add(pic(4), 'Dog')).item, hero = (await add(mat, 'Hero')).item;
    expect([cat, dog, hero].map(i => [i.file, i.mc, i.pic])).toEqual([['Cat.mchr', false, pic(3)], ['Dog.mchr', false, pic(4)], ['Hero.mspr', false, mat]]);
    expect(readFileSync(join(dir, 'Sprites', 'Hero.mspr'))).toEqual(Buffer.from(writeGfxPic(mat)));
    // one renamed here and one by hand: the names they were given stay
    expect((await lib.update({ kind: 'chars', file: 'Cat.mchr', name: 'Cat', stem: 'Tiger' })).item).toMatchObject({ file: 'Tiger.mchr', name: 'Cat', pic: pic(3) });
    renameSync(join(dir, 'Chars', 'Dog.mchr'), join(dir, 'Chars', 'Wolf.mchr'));
    expect((await lib.list()).items.filter(i => i.kind === 'chars').map(i => [i.file, i.name, i.own])).toEqual([['Tiger.mchr', 'Cat', undefined], ['Wolf.mchr', 'Dog', undefined]]);
    // library.json has no picture in it
    expect(readFileSync(join(dir, 'library.json'), 'utf8')).not.toMatch(/"(pic|data|screen)"/);
    await expect(lib.add({ kind: 'sprites', stem: 'X', bytes: writeGfxPic(pic(1)), entry: { name: 'X' } })).rejects.toThrow('a picture of characters, not of sprites');
  });

  it('keeps the playlists of its SIDs in playlists.json: they follow a .sid that is renamed, and lose one moved to the Recycle Bin', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir);
    const other = () => makePsid(new Uint8Array([0xea, 0x60, 0x60]), 0x1000, 0x1000, 0x1001, 'Other');
    const one = (await lib.add({ kind: 'sid', stem: 'One', bytes: tune(), entry: { name: 'One' } })).item;
    const two = (await lib.add({ kind: 'sid', stem: 'Two', bytes: other(), entry: { name: 'Two' } })).item;
    expect((await lib.list()).playlists).toEqual([]);
    expect(existsSync(join(dir, 'playlists.json'))).toBe(false);
    const lists = [{ name: 'Mine', tunes: [{ file: two.file, hash: two.hash }, { file: one.file, hash: one.hash, song: 0 }, { file: 'Gone.sid', hash: '00000000' }] }, { name: 'Empty', tunes: [] }];
    expect((await lib.setPlaylists(lists)).playlists).toEqual(lists);
    expect(JSON.parse(readFileSync(join(dir, 'playlists.json'), 'utf8'))).toEqual({ version: 1, playlists: lists });
    // library.json written again leaves them alone
    await lib.update({ kind: 'sid', file: one.file, name: 'One', stem: 'First' });
    const renamed = (await lib.list());
    expect(renamed.items.map(i => i.file).sort()).toEqual(['First.sid', 'Two.sid']);
    expect(renamed.playlists![0].tunes.map(t => t.file)).toEqual(['Two.sid', 'First.sid', 'Gone.sid']);
    expect(renamed.playlists![0].tunes[1]).toMatchObject({ song: 0, hash: renamed.items.find(i => i.file === 'First.sid')!.hash });
    // a file renamed by hand is found by its bytes
    renameSync(join(dir, 'SIDs', 'Two.sid'), join(dir, 'SIDs', 'Second.sid'));
    expect((await lib.list()).playlists![0].tunes.map(t => t.file)).toEqual(['Second.sid', 'First.sid', 'Gone.sid']);
    expect(JSON.parse(readFileSync(join(dir, 'playlists.json'), 'utf8')).playlists[0].tunes[0].file).toBe('Second.sid');
    // moved to the Recycle Bin in the app: out of the playlists; the tune whose file was never there stays
    expect((await lib.remove({ kind: 'sid', file: 'First.sid' })).playlists).toEqual([{ name: 'Mine', tunes: [{ file: 'Second.sid', hash: two.hash }, { file: 'Gone.sid', hash: '00000000' }] }, { name: 'Empty', tunes: [] }]);
    // what is no playlist is not written
    expect((await lib.setPlaylists([{ name: ' A ', tunes: [] }, { name: 'a', tunes: [] }])).playlists).toEqual([{ name: 'A', tunes: [] }]);
  });

  it('writes a file under a name of its own in its kind\'s folder, with its entry', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir);
    const r = await lib.add({ kind: 'sid', stem: 'Game - music_1000 ($1000-$1002)', bytes: tune(), entry: { name: 'music_1000', from: { text: 'Game', file: 'game.prg', start: 0x1000, end: 0x1003 } } });
    expect(r.item).toMatchObject({ kind: 'sid', file: 'Game - music_1000 ($1000-$1002).sid', name: 'music_1000', from: { text: 'Game', file: 'game.prg' } });
    expect(existsSync(join(dir, 'SIDs', 'Game - music_1000 ($1000-$1002).sid'))).toBe(true);
    // the same name again: a file of its own; a name with a folder in it is made safe
    const again = await lib.add({ kind: 'sid', stem: 'Game - music_1000 ($1000-$1002)', bytes: tune(), entry: { name: 'music_1000' } });
    expect(again.item.file).toBe('Game - music_1000 ($1000-$1002) (2).sid');
    const chars = await lib.add({ kind: 'chars', stem: 'a:b', bytes: new Uint8Array([0, 0x30, 1, 2, 3, 4, 5, 6, 7, 8]), entry: { name: 'font', mc: true, colors: { bg: 0, fg: 1, mc1: 2, mc2: 3 } } });
    expect(chars.item).toMatchObject({ kind: 'chars', file: 'a_b.64c', load: 0x3000, mc: true, colors: { bg: 0, fg: 1, mc1: 2, mc2: 3 } });
    expect([...chars.item.data]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(chars.listing.items.map(i => i.file)).toEqual(['Game - music_1000 ($1000-$1002) (2).sid', 'Game - music_1000 ($1000-$1002).sid', 'a_b.64c']);
    // not of its kind
    await expect(lib.add({ kind: 'sid', stem: 'x', bytes: new Uint8Array(200), entry: { name: 'x' } })).rejects.toThrow(/not a PSID/);
  });

  it('sorts SidTracker\'s instruments in folders, moves them between those, and has its songs beside them', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir), enc = (s: string) => new TextEncoder().encode(s), at = (...p: string[]) => join(dir, 'SidTracker', ...p);
    const ins = (name: string, folder?: string) => ({ kind: 'instruments' as const, stem: name, ...(folder ? { folder } : {}), bytes: enc(instrumentText(newInstrument(name))), entry: { name } });
    const file = (p: string) => readInstrument(readFileSync(p, 'utf8'));
    expect(libraryImportSchema.safeParse({ items: [ins('Acid', 'Bass')] }).success).toBe(true);
    const r = await lib.import([ins('Acid', 'Bass'), ins('Acid', 'Lead'), ins('Acid', 'Bass'), ins('What')]);
    expect(r).toMatchObject({ failed: [], added: [{ file: 'Bass/Acid.mins' }, { file: 'Lead/Acid.mins' }, { file: 'Bass/Acid (2).mins' }, { file: 'Unsorted/What.mins' }] });
    expect(existsSync(at('Instruments', 'Bass', 'Acid (2).mins'))).toBe(true);
    // moved: a name of its own there, its entry with it, and nothing left behind
    const moved = await lib.update({ kind: 'instruments', file: 'Lead/Acid.mins', folder: 'Bass' });
    expect(moved.item).toMatchObject({ file: 'Bass/Acid (3).mins', name: 'Acid', hash: r.listing.items[0].hash });
    expect(readdirSync(at('Instruments', 'Lead'))).toEqual([]);
    expect((await lib.update({ kind: 'instruments', file: 'Bass/Acid.mins', folder: 'Bass' })).item.file).toBe('Bass/Acid.mins');
    expect((await lib.update({ kind: 'instruments', file: 'Unsorted/What.mins', folder: 'Effects' })).item.file).toBe('Effects/What.mins');
    // renamed: in its folder, and in the file
    expect((await lib.update({ kind: 'instruments', file: 'Bass/Acid (3).mins', name: 'Squelch', stem: 'Squelch' })).item).toMatchObject({ file: 'Bass/Squelch.mins', name: 'Squelch' });
    expect(file(at('Instruments', 'Bass', 'Squelch.mins')).name).toBe('Squelch');
    // a folder made by hand, and one of the library's written in another way; one put beside the folders is moved into one
    mkdirSync(at('Instruments', 'Bells')); mkdirSync(at('Instruments', 'pads'));
    writeFileSync(at('Instruments', 'pads', 'Glass.mins'), instrumentText(newInstrument('Glass'))); writeFileSync(at('Instruments', 'loose.mins'), instrumentText(newInstrument('Loose')));
    writeFileSync(at('Instruments', 'Bells', 'no.mins'), 'not one');
    expect((await lib.list()).items.filter(i => i.own).map(i => [i.file, i.name])).toEqual([['loose.mins', 'Loose'], ['Pads/Glass.mins', 'Glass']]);
    expect((await lib.update({ kind: 'instruments', file: 'loose.mins', folder: 'bells' })).item).toMatchObject({ file: 'Bells/loose.mins', name: 'Loose' });
    expect((await lib.add(ins('Swell', 'Pads'))).item.file).toBe('Pads/Swell.mins');
    // the songs are in the folder over them, and take a new title with a new name
    const s = await lib.add({ kind: 'songs', stem: 'One', bytes: enc(songText({ ...newSong(), title: 'One' })), entry: { name: 'One' } });
    expect(s.item).toMatchObject({ kind: 'songs', file: 'One.mtrk', name: 'One' });
    expect((await lib.update({ kind: 'songs', file: 'One.mtrk', name: 'Two', stem: 'Two' })).item).toMatchObject({ file: 'Two.mtrk', name: 'Two' });
    expect(readSong(readFileSync(at('Two.mtrk'), 'utf8')).title).toBe('Two');
    expect(readdirSync(at()).sort()).toEqual(['Instruments', 'Two.mtrk']);
    // taken away, and nothing that is not one goes in, or anywhere else than its folder
    expect((await lib.remove({ kind: 'instruments', file: 'Bass/Squelch.mins' })).items.map(i => i.file)).not.toContain('Bass/Squelch.mins');
    await expect(lib.add({ ...ins('x', 'Bass'), bytes: enc('{}') })).rejects.toThrow('Not a SidTracker instrument');
    await expect(lib.add(ins('x', '../..'))).rejects.toThrow(/folder's name/);
    expect(() => lib.path('instruments', '../../x.mins')).toThrow();
  });

  it('renames a file and its .sid name, keeps how a charset is drawn', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir);
    const { item } = await lib.add({ kind: 'sid', stem: 'Game - music', bytes: tune(), entry: { name: 'music', from: { text: 'Game' } } });
    const r = await lib.update({ kind: 'sid', file: item.file, name: 'Title tune', stem: 'Game - Title tune' });
    expect(r.item).toMatchObject({ file: 'Game - Title tune.sid', name: 'Title tune', from: { text: 'Game' } });
    expect(existsSync(join(dir, 'SIDs', 'Game - music.sid'))).toBe(false);
    const sid = new Uint8Array(readFileSync(join(dir, 'SIDs', 'Game - Title tune.sid')));
    expect(String.fromCharCode(...sid.subarray(0x16, 0x20))).toBe('Title tune');
    const c = await lib.add({ kind: 'sprites', stem: 'man', bytes: new Uint8Array(64), entry: { name: 'man' } });
    expect((await lib.update({ kind: 'sprites', file: c.item.file, mc: true, colors: { bg: 6, fg: 1, mc1: 2, mc2: 5 } })).item).toMatchObject({ file: 'man.spr', mc: true, colors: { bg: 6, fg: 1, mc1: 2, mc2: 5 } });
    expect(() => lib.path('sid', '../x.sid')).toThrow();
  });

  it('finds a file renamed by hand, lists one put there by hand, and moves one to the Recycle Bin', async () => {
    const dir = join(tmp(), 'Library'), trashed: string[] = [], lib = store(dir, trashed);
    await lib.add({ kind: 'sid', stem: 'old name', bytes: tune(), entry: { name: 'Tune', from: { text: 'Game' } } });
    renameSync(join(dir, 'SIDs', 'old name.sid'), join(dir, 'SIDs', 'new name.sid'));
    mkdirSync(join(dir, 'Chars'));
    writeFileSync(join(dir, 'Chars', 'my font.bin'), new Uint8Array(2048));
    writeFileSync(join(dir, 'Chars', 'notes.txt'), 'not a charset');
    const l = await lib.list();
    expect(l.items.map(i => [i.file, i.name, i.from?.text ?? null, !!i.own])).toEqual([['new name.sid', 'Tune', 'Game', false], ['my font.bin', 'my font', null, true]]);
    expect(JSON.parse(readFileSync(join(dir, 'library.json'), 'utf8')).items.map((e: { file: string }) => e.file)).toEqual(['new name.sid']);
    const after = await lib.remove({ kind: 'sid', file: 'new name.sid' });
    expect(trashed).toEqual([join(dir, 'SIDs', 'new name.sid')]);
    expect(after.items.map(i => i.file)).toEqual(['my font.bin']);
    expect(JSON.parse(readFileSync(join(dir, 'library.json'), 'utf8')).items).toEqual([]);
  });

  it('writes a bitmap as a picture in the format asked for, multicolour as that format is', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir);
    const p = picture({ mc: true, bitmap: new Uint8Array(8000).fill(0x1b), screen: new Uint8Array(1000).fill(0x5c), color: new Uint8Array(1000).fill(3), bg: 0 });
    const k = await lib.add({ kind: 'bitmaps', stem: 'Game - logo', format: 'koala', bytes: writePicture('koala', p), entry: { name: 'logo', mc: false } });
    expect(k.item).toMatchObject({ kind: 'bitmaps', file: 'Game - logo.kla', mc: true });
    expect(readFileSync(join(dir, 'Bitmaps', 'Game - logo.kla')).length).toBe(10003);
    const o = await lib.add({ kind: 'bitmaps', stem: 'Game - logo', format: 'ocp', bytes: writePicture('ocp', p), entry: { name: 'logo' } });
    expect(o.item.file).toBe('Game - logo.ocp');
    // the same picture in either format: the same bytes, found again
    expect(o.item.hash).toBe(k.item.hash);
    // bytes that are not the format's
    await expect(lib.add({ kind: 'bitmaps', stem: 'x', format: 'ocp', bytes: writePicture('koala', p), entry: { name: 'x' } })).rejects.toThrow(/too short/);
    // a file put there by hand
    writeFileSync(join(dir, 'Bitmaps', 'mine.art'), writePicture('art', picture({ mc: false, bitmap: new Uint8Array(8000), screen: new Uint8Array(1000), bg: 0 })));
    expect((await lib.list()).items.find(i => i.file === 'mine.art')).toMatchObject({ own: true, mc: false });
  });

  it.skipIf(!c64Roms)('keeps a snapshot of the debugger\'s as a .vsf in Snapshots, its name written in the file when it is renamed', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir);
    const c = checkAsm({ 'main.asm': '* = $c000\nstart:\n  inc $d020\n  jmp start\n' }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: c64Roms! });
    for (const to = m.m.cycles + 50_000; m.m.cycles < to;) if (!m.step()) break;
    const bytes = writeSnapshot(m.fileParts(), { name: 'Border', project: 'demo' });
    expect(bytes.length).toBeGreaterThan(LIBRARY_MAX_BYTES);
    expect(libraryAddSchema.safeParse({ kind: 'snapshots', stem: 'demo - Border', bytes, entry: { name: 'Border', from: { project: 'demo' } } }).success).toBe(true);
    // (a file of another kind is still no larger than a C64 holds)
    expect(libraryAddSchema.safeParse({ kind: 'sprites', stem: 'x', bytes, entry: { name: 'x' } }).success).toBe(false);
    // (with the disks and tapes mounted as it was taken: in library.json, kept when it is renamed, not in the .vsf)
    const media = { disks: ['C:\\d\\a.d64', 'C:\\d\\b.d64'], disk: 1, tapes: ['C:\\d\\g.tap'], tape: 0, tapePos: 99 };
    expect(libraryAddSchema.safeParse({ kind: 'snapshots', stem: 'demo - Border', bytes, entry: { name: 'Border', media } }).success).toBe(true);
    const { item } = await lib.add({ kind: 'snapshots', stem: 'demo - Border', bytes, entry: { name: 'Border', from: { project: 'demo' }, media } });
    expect(item.media).toEqual(media);
    expect(item).toMatchObject({ kind: 'snapshots', file: 'demo - Border.vsf', name: 'Border', from: { project: 'demo' } });
    expect(new Uint8Array(readFileSync(join(dir, 'Snapshots', 'demo - Border.vsf')))).toEqual(bytes);
    const old = secondName(join(dir, 'Snapshots', item.file));
    const r = await lib.update({ kind: 'snapshots', file: item.file, name: 'Red border', stem: 'demo - Red border' });
    expect(old().equals(bytes), 'the name is written in a new file, and the old one is whole until that has its place').toBe(true);
    expect(r.item.media).toEqual(media);
    expect(r.item).toMatchObject({ file: 'demo - Red border.vsf', name: 'Red border', from: { project: 'demo' } });
    const file = new Uint8Array(readFileSync(join(dir, 'Snapshots', 'demo - Red border.vsf')));
    expect(snapshotNoteOf(file)).toMatchObject({ name: 'Red border', project: 'demo' });
    expect(parseVsf(file).cpu?.pc).toBe(m.cpu.pc);
    // the file as renamed is the one in the index: listed again, it is found by its bytes
    expect((await lib.list()).items.map(i => [i.file, i.name, !!i.own])).toEqual([['demo - Red border.vsf', 'Red border', false]]);
    // not a snapshot; and a snapshot of VICE's put in the folder by hand is listed
    await expect(lib.add({ kind: 'snapshots', stem: 'x', bytes: new Uint8Array(300), entry: { name: 'x' } })).rejects.toThrow(/not a VICE snapshot/);
    writeFileSync(join(dir, 'Snapshots', 'from vice.vsf'), bytes.slice(0, Buffer.from(bytes).indexOf('MIMIR\0', 0, 'latin1')));
    writeFileSync(join(dir, 'Snapshots', 'notes.txt'), 'no snapshot');
    expect((await lib.list()).items.map(i => [i.file, i.name, !!i.own])).toEqual([['demo - Red border.vsf', 'Red border', false], ['from vice.vsf', 'from vice', true]]);
    expect(libraryFileSchema.safeParse({ kind: 'snapshots', file: 'demo - Border.vsf' }).success).toBe(true);
    expect(libraryFileSchema.safeParse({ kind: 'snapshots', file: 'demo - Border.sid' }).success).toBe(false);
  });

  it('writes over no file where it lies: library.json, playlists.json and a .sid given another name are whole until the new one has their place', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir), files = ['library.json', 'playlists.json', join('SIDs', 'Tune.sid')];
    const { item } = await lib.add({ kind: 'sid', stem: 'Tune', bytes: tune(), entry: { name: 'Tune', from: { text: 'Game' } } });
    await lib.setPlaylists([{ name: 'Mine', tunes: [{ file: item.file, hash: item.hash }] }]);
    const was = files.map(f => readFileSync(join(dir, f))), old = files.map(f => secondName(join(dir, f)));
    expect((await lib.update({ kind: 'sid', file: item.file, name: 'Title tune' })).item).toMatchObject({ file: 'Tune.sid', name: 'Title tune', from: { text: 'Game' } });
    files.forEach((f, i) => {
      expect(old[i]().equals(was[i]), `${f}: the old one is whole`).toBe(true);
      expect(readFileSync(join(dir, f)).equals(was[i]), `${f}: the new one is there`).toBe(false);
    });
    // and nothing is left beside them
    expect([readdirSync(dir).sort(), readdirSync(join(dir, 'SIDs'))]).toEqual([['SIDs', 'library.json', 'playlists.json'], ['Tune.sid']]);
  });

  it('does not take a library.json that another program holds for an empty one: no change is made then, and what it says stays', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir), index = join(dir, 'library.json');
    const add = (stem: string) => lib.add({ kind: 'sid', stem, bytes: tune(), entry: { name: `${stem} of a game`, from: { text: 'Game' } } });
    await add('Title');
    const all = () => [readFileSync(index, 'utf8'), readdirSync(dir, { recursive: true }).sort()], was = all(), { readFile } = fsp;
    // (held for a moment, here when it is read: the write that ends a change waits for it, and would have put the one entry in
    // place of all; `free`: so many reads come before it)
    let free = 0;
    const spy = vi.spyOn(fsp, 'readFile').mockImplementation(((path: string, ...o: []) => (path === index && !(free-- > 0) ? Promise.reject(Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })) : readFile(path, ...o))) as typeof readFile);
    syncBuiltinESMExports();
    try {
      for (const change of [() => add('Ending'), () => lib.update({ kind: 'sid', file: 'Title.sid', name: 'Intro', stem: 'Intro' }), () => lib.remove({ kind: 'sid', file: 'Title.sid' })]) await expect(change()).rejects.toThrow('EBUSY');
      // the files are listed all the same, by their own names
      expect((await lib.list()).items.map(i => [i.name, i.own])).toEqual([['Title', true]]);
      expect(all()).toEqual(was);
      // (from the middle of a change on: all that it needs is read before anything is written)
      free = 1;
      await lib.update({ kind: 'sid', file: 'Title.sid', name: 'Intro of a game', stem: 'Title' });
    } finally { spy.mockRestore(); syncBuiltinESMExports(); }
    expect((await add('Ending')).listing.items.map(i => [i.file, i.name, i.from?.text])).toEqual([['Ending.sid', 'Ending of a game', 'Game'], ['Title.sid', 'Intro of a game', 'Game']]);
  });

  it('strikes nothing out of library.json for a file or a folder that another program holds: it is not listed for as long, and comes back with all that was kept', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir), index = join(dir, 'library.json'), lead = join(lib.folder('instruments'), 'Lead');
    const sid = (stem: string) => lib.add({ kind: 'sid', stem, bytes: makePsid(new Uint8Array([0x60, 0x60, 0x60]), 0x1000, 0x1000, 0x1001, stem), entry: { name: `${stem} of a game`, from: { text: 'Game' } } });
    await sid('Ending');
    const { item } = await sid('Title');
    await lib.add({ kind: 'instruments', stem: 'Acid', folder: 'Lead', bytes: new TextEncoder().encode(instrumentText(newInstrument('Acid'))), entry: { name: 'Acid', from: { project: 'Demo' } } });
    // (one of the same bytes, put there by hand: the playlist's tune is not that one while its own file is held)
    copyFileSync(join(dir, 'SIDs', item.file), join(dir, 'SIDs', 'Copy.sid'));
    await lib.setPlaylists([{ name: 'Mine', tunes: [{ file: item.file, hash: item.hash }] }]);
    const whole = await lib.list(), was = readFileSync(index, 'utf8');
    expect(whole.items.map(i => [i.name, !!i.own])).toEqual([['Copy', true], ['Ending of a game', false], ['Title of a game', false], ['Acid', false]]);
    for (const [path, left] of [[join(dir, 'SIDs', item.file), ['Copy', 'Ending of a game', 'Acid']], [join(dir, 'SIDs'), ['Acid']], [lead, ['Copy', 'Ending of a game', 'Title of a game']]] as const) {
      const letGo = hold(path);
      let held: Awaited<ReturnType<typeof lib.list>>;
      try { held = await lib.list(); } finally { letGo(); }
      expect([held.items.map(i => i.name), held.playlists], path).toEqual([left, whole.playlists]);
      expect(readFileSync(index, 'utf8'), path).toBe(was);
      expect(await lib.list(), path).toEqual(whole);
    }
    // what is gone is struck out: a file, and a folder with all in it, also when a file has its name now
    const kept = async () => { await lib.list(); return (JSON.parse(readFileSync(index, 'utf8')) as { items: { file: string }[] }).items.map(i => i.file); };
    rmSync(join(dir, 'SIDs', 'Ending.sid'));
    expect(await kept()).toEqual(['Title.sid', 'Lead/Acid.mins']);
    for (const [path, left] of [[lead, ['Title.sid']], [join(dir, 'SIDs'), []]] as const) {
      const was = readFileSync(index);
      rmSync(path, { recursive: true });
      expect(await kept()).toEqual(left);
      writeFileSync(index, was);
      writeFileSync(path, 'no folder');
      expect(await kept()).toEqual(left);
    }
  });

  it('says that the playlists cannot be read while another program holds playlists.json, and changes no .sid then: they could not follow it', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir), lists = join(dir, 'playlists.json');
    const { item } = await lib.add({ kind: 'sid', stem: 'Title', bytes: tune(), entry: { name: 'Title', from: { text: 'Game' } } }), mine = [{ name: 'Mine', tunes: [{ file: item.file, hash: item.hash }] }];
    await lib.setPlaylists(mine);
    const all = () => [readFileSync(lists, 'utf8'), readFileSync(join(dir, 'library.json'), 'utf8'), readdirSync(dir, { recursive: true }).sort()], was = all();
    const rename = () => lib.update({ kind: 'sid', file: item.file, name: 'Intro', stem: 'Intro' }), letGo = hold(lists);
    try {
      const { items, playlists } = await lib.list();
      expect([items.map(i => i.name), playlists]).toEqual([['Title'], null]);
      for (const change of [rename, () => lib.remove({ kind: 'sid', file: item.file })]) await expect(change()).rejects.toThrow('EBUSY');
    } finally { letGo(); }
    expect(all()).toEqual(was);
    const r = await rename();
    expect(r.listing.playlists).toEqual([{ name: 'Mine', tunes: [{ file: 'Intro.sid', hash: r.item.hash }] }]);
  });

  it('takes a file that a write cut off has left beside another for no entry, in the folder of any kind', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir), enc = (s: string) => new TextEncoder().encode(s);
    const add = (kind: LibraryKind, bytes: Uint8Array) => ({ kind, stem: kind, bytes, entry: { name: kind } });
    const koala = writePicture('koala', picture({ mc: true, bitmap: new Uint8Array(8000), screen: new Uint8Array(1000), color: new Uint8Array(1000), bg: 0 }));
    const r = await lib.import([add('sid', tune()), add('sprites', new Uint8Array(64)), add('chars', new Uint8Array(2050)), add('bitmaps', koala), add('colours', new Uint8Array(8)), add('tables', new Uint8Array(8)),
      add('snapshots', new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/vsf/raster-demo.vsf')))), add('songs', enc(songText(newSong()))), { ...add('instruments', enc(instrumentText(newInstrument('instruments')))), folder: 'Lead' }]);
    expect(r.failed).toEqual([]);
    expect(r.listing.items.map(i => i.kind)).toEqual(LIBRARY_KINDS);
    // (whole copies of the files: the name alone says what they are)
    const beside = (p: string) => `${p}.1234.mimir-tmp`;
    expect(isSafeWriteTemp(beside('sid.sid'))).toBe(true);
    for (const p of readdirSync(dir, { recursive: true, encoding: 'utf8' })) if (statSync(join(dir, p)).isFile()) copyFileSync(join(dir, p), join(dir, beside(p)));
    expect(await lib.list()).toEqual(r.listing);
  });

  it('takes only plain file names of the kind over IPC', () => {
    const tuneBytes = tune();
    expect(libraryAddSchema.safeParse({ kind: 'sid', stem: 'x', bytes: tuneBytes, entry: { name: 'x' } }).success).toBe(true);
    expect(libraryAddSchema.safeParse({ kind: 'sid', stem: '../x', bytes: tuneBytes, entry: { name: 'x' } }).success).toBe(false);
    expect(libraryAddSchema.safeParse({ kind: 'bitmap', stem: 'x', bytes: tuneBytes, entry: { name: 'x' } }).success).toBe(false);
    expect(libraryAddSchema.safeParse({ kind: 'bitmaps', stem: 'x', format: 'ocp', bytes: tuneBytes, entry: { name: 'x' } }).success).toBe(true);
    expect(libraryAddSchema.safeParse({ kind: 'bitmaps', stem: 'x', format: 'png', bytes: tuneBytes, entry: { name: 'x' } }).success).toBe(false);
    expect(libraryFileSchema.safeParse({ kind: 'sid', file: 'x.sid' }).success).toBe(true);
    expect(libraryFileSchema.safeParse({ kind: 'sid', file: '..\\x.sid' }).success).toBe(false);
    expect(libraryFileSchema.safeParse({ kind: 'chars', file: 'x.sid' }).success).toBe(false);
    expect(libraryUpdateSchema.safeParse({ kind: 'chars', file: 'x.64c', colors: { bg: 0, fg: 1, mc1: 2, mc2: 16 } }).success).toBe(false);
    expect(libraryRevealSchema.safeParse({}).success).toBe(true);
    expect(libraryRevealSchema.safeParse({ file: 'x.sid' }).success).toBe(false);
  });
});

describe('the macro and code libraries (spec 10.8)', () => {
  let clock = Date.UTC(2026, 10, 26, 20, 0);
  const store = (dir: string, trashed: string[] = []) => new CodeLibStore(() => dir, async p => { trashed.push(p); rmSync(p); }, () => clock);
  const macro = '.macro WaitRaster(line) {\n!:      lda $d012\n        cmp #line\n        bne !-\n}';

  it('lists nothing before anything is added, and writes nothing then', async () => {
    const dir = join(tmp(), 'Library');
    expect(await store(dir).list()).toEqual({ dir, folders: { macro: join(dir, 'Macros'), code: join(dir, 'Code'), reasm: join(dir, 'Re-assembler') }, items: [], exports: {} });
    expect(existsSync(dir)).toBe(false);
  });

  it('writes an item in its kind\'s folder with the line that says the rest, made now, under a name of its own', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir);
    const r = await lib.save({ kind: 'macro', name: 'WaitRaster', code: macro, lang: 'kickass', description: 'Waits for a line', color: 'teal', from: 'demo · main.asm:3–7' });
    expect(r.item).toMatchObject({ kind: 'macro', file: 'WaitRaster.asm', name: 'WaitRaster', code: macro, lang: 'kickass', description: 'Waits for a line', color: 'teal', created: clock, from: 'demo · main.asm:3–7' });
    const text = readFileSync(join(dir, 'Macros', 'WaitRaster.asm'), 'utf8');
    expect(text).toBe(`// mimir-library {"lang":"kickass","created":"2026-11-26T20:00:00.000Z","color":"teal","description":"Waits for a line","from":"demo · main.asm:3–7"}\n${macro}\n`);
    // the same name again: a file of its own; a name a file cannot have made safe
    const again = await lib.save({ kind: 'macro', name: 'waitraster', code: macro, lang: 'kickass', description: '' });
    expect(again.item.file).toBe('waitraster (2).asm');
    const code = await lib.save({ kind: 'code', name: 'clear: screen?', code: '        lda #$20\n', lang: '64tass', description: '' });
    expect(code.item).toMatchObject({ kind: 'code', file: 'clear_ screen_.asm', lang: '64tass', code: '        lda #$20' });
    expect(readFileSync(join(dir, 'Code', 'clear_ screen_.asm'), 'utf8').startsWith('; mimir-library {"lang":"64tass"')).toBe(true);
    expect(code.listing.items.map(i => `${i.kind}/${i.file}`).sort()).toEqual(['code/clear_ screen_.asm', 'macro/WaitRaster.asm', 'macro/waitraster (2).asm']);
  });

  it('changes an item in its place: renamed, moved to the other library, when it was made kept', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir);
    const made = clock;
    const { item } = await lib.save({ kind: 'macro', name: 'Wait', code: macro, lang: 'kickass', description: '' });
    clock += 60_000;
    const r = await lib.save({ kind: 'macro', name: 'Wait for raster', code: macro, lang: 'kickass', description: 'now with a note', color: '#a0b1c2', was: { kind: 'macro', file: item.file } });
    expect(r.item).toMatchObject({ file: 'Wait for raster.asm', description: 'now with a note', color: '#a0b1c2', created: made });
    expect(existsSync(join(dir, 'Macros', 'Wait.asm'))).toBe(false);
    // only the letters' case
    const c = await lib.save({ kind: 'macro', name: 'WAIT FOR RASTER', code: macro, lang: 'kickass', description: '', was: { kind: 'macro', file: r.item.file } });
    expect(c.item.file).toBe('WAIT FOR RASTER.asm');
    // to the code library
    const m = await lib.save({ kind: 'code', name: 'WAIT FOR RASTER', code: 'nop', lang: 'kickass', description: '', was: { kind: 'macro', file: c.item.file } });
    expect(m.item).toMatchObject({ kind: 'code', file: 'WAIT FOR RASTER.asm', created: made, code: 'nop' });
    expect(m.listing.items.map(i => `${i.kind}/${i.file}`)).toEqual(['code/WAIT FOR RASTER.asm']);
    // one that is not there any more
    await expect(lib.save({ kind: 'code', name: 'x', code: 'nop', lang: 'kickass', description: '', was: { kind: 'macro', file: 'gone.asm' } })).rejects.toThrow(/not in the Macros library/);
  });

  it('keeps the re-assembler\'s pieces of code apart, and moves one to the user\'s libraries and back', async () => {
    const dir = join(tmp(), 'Library'), trashed: string[] = [], lib = store(dir, trashed);
    const made = clock;
    const code = 'irq:\n        inc $d019\n        jmp $ea31';
    const from = 'Game · game.prg $0810–$0818';
    const r = await lib.save({ kind: 'reasm', name: 'irq', code, lang: 'kickass', description: 'The game\'s raster IRQ', from });
    expect(r.item).toMatchObject({ kind: 'reasm', file: 'irq.asm', code, from, created: made });
    expect(existsSync(join(dir, 'Re-assembler', 'irq.asm'))).toBe(true);
    clock += 60_000;
    // to the code library, and back: when it was made and where it came from kept
    const c = await lib.save({ kind: 'code', name: 'irq', code, lang: 'kickass', description: 'The game\'s raster IRQ', from, was: { kind: 'reasm', file: 'irq.asm' } });
    expect(c.item).toMatchObject({ kind: 'code', file: 'irq.asm', created: made, from });
    expect(c.listing.items.map(i => `${i.kind}/${i.file}`)).toEqual(['code/irq.asm']);
    const back = await lib.save({ kind: 'reasm', name: 'irq', code, lang: 'kickass', description: '', was: { kind: 'code', file: 'irq.asm' } });
    expect(back.listing.items.map(i => `${i.kind}/${i.file}`)).toEqual(['reasm/irq.asm']);
    // made a macro, into a file of the macro library of the same name: the piece of code is not taken for that file
    await lib.save({ kind: 'macro', name: 'Other', code: '.macro Other() {\n  nop\n}', lang: 'kickass', description: '' });
    await lib.save({ kind: 'macro', name: 'Irq2', code: '.macro Irq2() {\n  nop\n}', lang: 'kickass', description: '', into: { file: 'Other.asm' } });
    await lib.save({ kind: 'reasm', name: 'Other', code, lang: 'kickass', description: '' });
    const m = await lib.save({ kind: 'macro', name: 'GameIrq', code: `.macro GameIrq() {\n${code}\n}`, lang: 'kickass', description: '', was: { kind: 'reasm', file: 'Other.asm' }, into: { file: 'Other.asm' } });
    expect(m.item).toMatchObject({ kind: 'macro', file: 'Other.asm' });
    expect(m.item.macros?.map(s => s.name)).toEqual(['Other', 'Irq2', 'GameIrq']);
    expect(trashed).toEqual([join(dir, 'Re-assembler', 'Other.asm')]);
    expect(m.listing.items.map(i => `${i.kind}/${i.file}`).sort()).toEqual(['macro/Other.asm', 'reasm/irq.asm']);
    expect(codelibSaveSchema.safeParse({ kind: 'reasm', name: 'x', code: 'nop', lang: 'kickass', description: '' }).success).toBe(true);
  });


  it('lists files put there by hand, keeps their extension, and moves one to the Recycle Bin', async () => {
    const dir = join(tmp(), 'Library'), trashed: string[] = [], lib = store(dir, trashed);
    mkdirSync(join(dir, 'Macros'), { recursive: true });
    writeFileSync(join(dir, 'Macros', 'irq.s'), 'SetIrq  .macro line\n        lda #\\1\n        sta $d012\n        .endm\n');
    writeFileSync(join(dir, 'Macros', 'notes.txt'), 'not code');
    const l = await lib.list();
    expect(l.items).toHaveLength(1);
    expect(l.items[0]).toMatchObject({ kind: 'macro', file: 'irq.s', name: 'irq', lang: '64tass', own: true });
    // given a description: the line written, the file's name and extension kept
    const r = await lib.save({ kind: 'macro', name: 'irq', code: l.items[0].code, lang: '64tass', description: 'Sets the raster IRQ line', was: { kind: 'macro', file: 'irq.s' } });
    expect(r.item).toMatchObject({ file: 'irq.s', description: 'Sets the raster IRQ line' });
    expect(r.item).not.toHaveProperty('own');
    const after = await lib.remove({ kind: 'macro', file: 'irq.s' });
    expect(trashed).toEqual([join(dir, 'Macros', 'irq.s')]);
    expect(after.items).toEqual([]);
    expect(() => lib.path('macro', '../x.asm')).toThrow();
  });

  it('takes only plain file names of the libraries over IPC', () => {
    expect(codelibSaveSchema.safeParse({ kind: 'macro', name: 'x', code: 'nop', lang: 'kickass', description: '' }).success).toBe(true);
    expect(codelibSaveSchema.safeParse({ kind: 'macro', name: ' ', code: 'nop', lang: 'kickass', description: '' }).success).toBe(false);
    expect(codelibSaveSchema.safeParse({ kind: 'macros', name: 'x', code: 'nop', lang: 'kickass', description: '' }).success).toBe(false);
    expect(codelibSaveSchema.safeParse({ kind: 'code', name: 'x', code: 'nop', lang: 'acme', description: '' }).success).toBe(false);
    expect(codelibSaveSchema.safeParse({ kind: 'code', name: 'x', code: 'nop', lang: 'kickass', description: '', color: 'rainbow' }).success).toBe(false);
    expect(codelibSaveSchema.safeParse({ kind: 'code', name: 'x', code: 'nop', lang: 'kickass', description: '', color: '#a0b1c2', was: { kind: 'code', file: 'x.asm' } }).success).toBe(true);
    expect(codelibFileSchema.safeParse({ kind: 'code', file: '..\\x.asm' }).success).toBe(false);
    expect(codelibFileSchema.safeParse({ kind: 'code', file: 'x.txt' }).success).toBe(false);
    expect(codelibRevealSchema.safeParse({ kind: 'macro' }).success).toBe(true);
    expect(codelibRevealSchema.safeParse({}).success).toBe(false);
  });
});

describe('collections of the macro library (spec 10.8)', () => {
  let clock = Date.UTC(2026, 10, 27, 9, 0);
  const store = (dir: string, trashed: string[] = [], state?: string) => new CodeLibStore(() => dir, async p => { trashed.push(readFileSync(p, 'utf8')); rmSync(p); }, () => clock, state);
  const LIB = '#importonce\n\n// =====\n// Border colour\n// =====\n.macro SetBorder(c) {\n    lda #c\n    sta $d020\n}\n\n.macro save() {pha;txa;pha}\n';
  const lib3 = (dir: string) => { mkdirSync(join(dir, 'Macros'), { recursive: true }); writeFileSync(join(dir, 'Macros', 'raster.asm'), LIB); };

  it('a file with several macros is a collection; a macro put in it at its end, in its style, made now', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir);
    lib3(dir);
    const l = await lib.list();
    expect(l.items[0]).toMatchObject({ file: 'raster.asm', collection: true, own: true });
    expect(l.items[0].macros!.map(m => [m.name, m.description])).toEqual([['SetBorder', 'Border colour'], ['save', '']]);
    const r = await lib.save({ kind: 'macro', name: 'Black', code: 'lda #0\nsta $d020', lang: 'kickass', description: '', into: { file: 'raster.asm' } }).catch(e => e as Error);
    expect(r).toBeInstanceOf(Error);
    const ok = await lib.save({ kind: 'macro', name: 'Black', code: '.macro Black() {\n    lda #0\n    sta $d020\n}', lang: 'kickass', description: 'Border black', color: 'teal', into: { file: 'raster.asm' } });
    expect(ok.macro).toBe('Black');
    expect(ok.item.macros!.map(m => m.name)).toEqual(['SetBorder', 'save', 'Black']);
    const text = readFileSync(join(dir, 'Macros', 'raster.asm'), 'utf8');
    expect(text).toBe(`// mimir-library {"lang":"kickass","created":"${new Date(l.items[0].created).toISOString()}","collection":true}\n${LIB}\n// =====\n// Border black\n// =====\n// mimir-macro {"created":"2026-11-27T09:00:00.000Z","color":"teal"}\n.macro Black() {\n    lda #0\n    sta $d020\n}\n`);
    // a name it has already; one of the other assembler
    await expect(lib.save({ kind: 'macro', name: 'save', code: '.macro save() {pha}', lang: 'kickass', description: '', into: { file: 'raster.asm' } })).rejects.toThrow(/has a macro named save already/);
    await expect(lib.save({ kind: 'macro', name: 'W', code: 'W .macro\n .endm', lang: '64tass', description: '', into: { file: 'raster.asm' } })).rejects.toThrow(/written for Kick Assembler/);
  });

  it('a collection\'s macro changed in its place (renamed, its decoration kept), out to a file of its own, into a new collection, taken out to the Recycle Bin', async () => {
    const dir = join(tmp(), 'Library'), trashed: string[] = [], lib = store(dir, trashed);
    lib3(dir);
    // (a file put there by hand: made when its file was)
    const made = (await lib.list()).items[0].created;
    clock += 3600_000;
    const r = await lib.save({ kind: 'macro', name: 'Border', code: '.macro SetBorder(c) {\n    lda #c\n    sta $d020\n}', lang: 'kickass', description: 'The border\'s colour', color: 'pink', was: { kind: 'macro', file: 'raster.asm', macro: 'SetBorder' }, into: { file: 'raster.asm' } });
    expect(r.macro).toBe('Border');
    const text = readFileSync(join(dir, 'Macros', 'raster.asm'), 'utf8');
    expect(text).toContain('#importonce\n\n// =====\n// The border\'s colour\n// =====\n// mimir-macro {"color":"pink"}\n.macro Border(c) {');
    // out to a file of its own: when it was made the collection's (it had none of its own)
    const own = await lib.save({ kind: 'macro', name: 'Border', code: '.macro Border(c) {\n    lda #c\n    sta $d020\n}', lang: 'kickass', description: 'The border\'s colour', color: 'pink', was: { kind: 'macro', file: 'raster.asm', macro: 'Border' } });
    expect(own.item).toMatchObject({ file: 'Border.asm', description: 'The border\'s colour', color: 'pink' });
    // (to the millisecond: the file's line keeps it so)
    expect(Math.abs(own.item.created - made)).toBeLessThan(1);
    expect(own.listing.items.find(i => i.file === 'raster.asm')!.macros!.map(m => m.name)).toEqual(['save']);
    // a file of one macro moved into a new file: its file to the Recycle Bin, when it was made kept
    const coll = await lib.save({ kind: 'macro', name: 'Border', code: own.item.code, lang: 'kickass', description: own.item.description, color: 'pink', was: { kind: 'macro', file: 'Border.asm', macro: 'Border' }, into: { name: 'Colours' } });
    expect(coll.item).toMatchObject({ file: 'Colours.asm', created: clock });
    expect(coll.item.macros![0]).toMatchObject({ name: 'Border', created: own.item.created, color: 'pink', description: 'The border\'s colour' });
    expect(existsSync(join(dir, 'Macros', 'Border.asm'))).toBe(false);
    expect(trashed).toHaveLength(1);
    // any file takes another macro: a file of one macro too (its description and colour go above its macro)
    await lib.save({ kind: 'macro', name: 'Solo', code: '.macro Solo() {\n nop\n}', lang: 'kickass', description: 'Does nothing', color: 'teal' });
    const two = await lib.save({ kind: 'macro', name: 'X', code: '.macro X() {\n nop\n}', lang: 'kickass', description: 'Nothing either', into: { name: 'solo' } });
    expect(two.item).toMatchObject({ file: 'Solo.asm', collection: true, description: '' });
    expect(two.item.color).toBeUndefined();
    expect(two.item.macros!.map(m => [m.name, m.description, m.color ?? null])).toEqual([['Solo', 'Does nothing', 'teal'], ['X', 'Nothing either', null]]);
    // taken out: to the Recycle Bin as a file of its own; the last of a file: the file to the Recycle Bin
    const after = await lib.remove({ kind: 'macro', file: 'raster.asm', macro: 'save' });
    expect(after.items.find(i => i.file === 'raster.asm')).toBeUndefined();
    expect(trashed[1]).toMatch(/^\/\/ mimir-library \{"lang":"kickass".*"from":"raster"\}\n\.macro save\(\) \{pha;txa;pha\}\n$/);
    expect(trashed[2]).toContain('#importonce');
    // a file's only macro taken out: the file itself to the Recycle Bin
    await lib.save({ kind: 'macro', name: 'Lone', code: '.macro Lone() {\n nop\n}', lang: 'kickass', description: '' });
    expect((await lib.remove({ kind: 'macro', file: 'Lone.asm', macro: 'Lone' })).items.find(i => i.file === 'Lone.asm')).toBeUndefined();
    expect(trashed[3]).toContain('.macro Lone()');
  });

  it('a file of one macro: its macro changed in place (named after it: renamed with it), any file of the library a place to put one', async () => {
    const dir = join(tmp(), 'Library'), lib = store(dir);
    await lib.save({ kind: 'macro', name: 'Black', code: '.macro Black() {\n    lda #0\n}', lang: 'kickass', description: 'Black', color: 'teal' });
    // edited as a macro: in place, its description and colour in the file's line; renamed: the file with it
    const r = await lib.save({ kind: 'macro', name: 'Dark', code: '.macro Black() {\n    lda #0\n    sta $d020\n}', lang: 'kickass', description: 'Dark now', color: 'pink', was: { kind: 'macro', file: 'Black.asm', macro: 'Black' }, into: { file: 'Black.asm' } });
    expect(r.macro).toBe('Dark');
    expect(r.item).toMatchObject({ file: 'Dark.asm', description: 'Dark now', color: 'pink', code: '.macro Dark() {\n    lda #0\n    sta $d020\n}' });
    expect(r.item.collection).toBeUndefined();
    expect(existsSync(join(dir, 'Macros', 'Black.asm'))).toBe(false);
    // a file named for itself keeps its name
    await lib.save({ kind: 'macro', name: 'Border helpers', code: '.macro B() {\n    nop\n}', lang: 'kickass', description: '' });
    const b = await lib.save({ kind: 'macro', name: 'C', code: '.macro B() {\n    nop\n}', lang: 'kickass', description: '', was: { kind: 'macro', file: 'Border helpers.asm', macro: 'B' } });
    expect(b.item.file).toBe('Border helpers.asm');
    expect(b.macro).toBe('C');
  });

  it('imports files as they are (the line added, a collection said), remembers where from, exports back there; not over a file changed since', async () => {
    const base = tmp(), dir = join(base, 'Library'), state = join(base, 'codelib-files.json'), lib = store(dir, [], state);
    const outside = join(base, 'c64_lib');
    mkdirSync(outside);
    writeFileSync(join(outside, 'irq_lib.asm'), LIB.replace(/\n/g, '\r\n'));
    writeFileSync(join(outside, 'one.asm'), '// Burns a line\n.macro Burn() {\n  .fill 20, $ea\n}\n');
    writeFileSync(join(outside, 'big.bin'), Buffer.alloc(10, 0));
    const r = await lib.importFiles('macro', [join(outside, 'irq_lib.asm'), join(outside, 'one.asm'), join(outside, 'big.bin'), join(outside, 'gone.asm')]);
    expect(r.imported).toEqual([{ kind: 'macro', file: 'irq_lib.asm' }, { kind: 'macro', file: 'one.asm' }]);
    expect(r.skipped).toEqual([expect.stringMatching(/^big\.bin: not a text file/), expect.stringMatching(/^gone\.asm: /)]);
    const irq = r.listing.items.find(i => i.file === 'irq_lib.asm')!, one = r.listing.items.find(i => i.file === 'one.asm')!;
    expect(irq).toMatchObject({ collection: true, from: join(outside, 'irq_lib.asm'), code: LIB.trimEnd() });
    expect(irq).not.toHaveProperty('own');
    expect(one).toMatchObject({ description: 'Burns a line' });
    expect(one.collection).toBeUndefined();
    expect(r.listing.exports).toEqual({ 'macro/irq_lib.asm': { path: join(outside, 'irq_lib.asm'), lines: false }, 'macro/one.asm': { path: join(outside, 'one.asm'), lines: false } });

    // changed in Mimir, exported again: as it was written by hand (no Mimir lines, its CRLF kept)
    await lib.save({ kind: 'macro', name: 'save', code: '.macro save() {pha;txa;pha;tya;pha}', lang: 'kickass', description: 'Saves A, X and Y', color: 'teal', was: { kind: 'macro', file: 'irq_lib.asm', macro: 'save' }, into: { file: 'irq_lib.asm' } });
    const pick = async () => { throw new Error('no dialog for again'); };
    const again = await lib.export({ macros: [{ kind: 'macro', file: 'irq_lib.asm' }], to: 'again', lines: true }, pick);
    expect(again).toMatchObject({ path: join(outside, 'irq_lib.asm'), count: 2 });
    const back = readFileSync(join(outside, 'irq_lib.asm'), 'utf8');
    // (given a description, in the collection's style)
    expect(back).toBe(LIB.replace('.macro save() {pha;txa;pha}', '// =====\n// Saves A, X and Y\n// =====\n.macro save() {pha;txa;pha;tya;pha}').replace(/\n/g, '\r\n'));
    // changed outside since: not written, unless told to
    writeFileSync(join(outside, 'irq_lib.asm'), `${back}// mine\r\n`);
    const no = await lib.export({ macros: [{ kind: 'macro', file: 'irq_lib.asm' }], to: 'again', lines: false }, pick);
    expect(no).toMatchObject({ changed: true, path: join(outside, 'irq_lib.asm') });
    expect(readFileSync(join(outside, 'irq_lib.asm'), 'utf8').endsWith('// mine\r\n')).toBe(true);
    await lib.export({ macros: [{ kind: 'macro', file: 'irq_lib.asm' }], to: 'again', lines: false, force: true }, pick);
    expect(readFileSync(join(outside, 'irq_lib.asm'), 'utf8')).toBe(back);
    // remembered for the next run
    expect((await store(dir, [], state).list()).exports['macro/irq_lib.asm']).toEqual({ path: join(outside, 'irq_lib.asm'), lines: false });
    // one never exported has no again
    await lib.save({ kind: 'macro', name: 'Solo', code: '.macro Solo() {\n nop\n}', lang: 'kickass', description: '' });
    await expect(lib.export({ macros: [{ kind: 'macro', file: 'Solo.asm' }], to: 'again', lines: false }, pick)).rejects.toThrow(/not exported before/);
  });

  it('exports macros from here and there to a file (the dialog\'s), with Mimir\'s lines or as by hand, and into a collection (moved)', async () => {
    clock = Date.UTC(2026, 10, 27, 9, 0);
    const base = tmp(), dir = join(base, 'Library'), lib = store(dir);
    lib3(dir);
    await lib.save({ kind: 'macro', name: 'Black', code: '.macro Black() {\n    lda #0\n    sta $d020\n}', lang: 'kickass', description: 'Border black', color: 'teal' });
    await lib.save({ kind: 'macro', name: 'Tass', code: 'Tass .macro\n .endm', lang: '64tass', description: '' });
    const to = join(base, 'out', 'mine.asm');
    mkdirSync(join(base, 'out'));
    const asked: string[] = [];
    const pick = async (name: string) => { asked.push(name); return to; };
    const macros = [{ kind: 'macro' as const, file: 'Black.asm' }, { kind: 'macro' as const, file: 'raster.asm', macro: 'SetBorder' }];
    const plain = await lib.export({ macros, to: 'file', lines: false }, pick);
    expect(plain).toMatchObject({ path: to, count: 2 });
    expect(asked).toEqual(['macros.asm']);
    expect(readFileSync(to, 'utf8')).toBe('// Border black\n.macro Black() {\n    lda #0\n    sta $d020\n}\n\n// =====\n// Border colour\n// =====\n.macro SetBorder(c) {\n    lda #c\n    sta $d020\n}\n');
    await lib.export({ macros, to: 'file', lines: true }, pick);
    const kept = readFileSync(to, 'utf8');
    expect(kept.split('\n')[0]).toBe('// mimir-library {"lang":"kickass","created":"2026-11-27T09:00:00.000Z","collection":true}');
    expect(kept).toContain('// mimir-macro {"created":"2026-11-27T09:00:00.000Z","color":"teal"}\n.macro Black() {');
    // the dialog closed: nothing written
    expect(await lib.export({ macros, to: 'file', lines: false }, async () => null)).toMatchObject({ canceled: true, count: 0 });
    // two assemblers in one file: no
    await expect(lib.export({ macros: [...macros, { kind: 'macro', file: 'Tass.asm' }], to: 'file', lines: false }, pick)).rejects.toThrow(/do not go in one file/);
    // into a new collection, moved: out of where they were
    const into = await lib.export({ macros, to: { collection: 'Borders' }, lines: true, move: true }, pick);
    expect(into).toMatchObject({ count: 2, collection: { kind: 'macro', file: 'Borders.asm' } });
    const borders = into.listing.items.find(i => i.file === 'Borders.asm')!;
    expect(borders.macros!.map(m => [m.name, m.description, m.color ?? null])).toEqual([['Black', 'Border black', 'teal'], ['SetBorder', 'Border colour', null]]);
    expect(into.listing.items.map(i => i.file).sort()).toEqual(['Borders.asm', 'Tass.asm', 'raster.asm']);
    expect(into.listing.items.find(i => i.file === 'raster.asm')!.macros!.map(m => m.name)).toEqual(['save']);
    // again into it: the names it has
    await lib.save({ kind: 'macro', name: 'Black', code: '.macro Black() {\n nop\n}', lang: 'kickass', description: '' });
    await expect(lib.export({ macros: [{ kind: 'macro', file: 'Black.asm' }], to: { collection: 'borders' }, lines: true }, pick)).rejects.toThrow(/Borders has a macro named Black already/);
  });

  it('takes only what it should over IPC', () => {
    expect(codelibFileSchema.safeParse({ kind: 'macro', file: 'x.asm', macro: 'SetBorder' }).success).toBe(true);
    expect(codelibFileSchema.safeParse({ kind: 'macro', file: 'x.asm', macro: 'a b' }).success).toBe(false);
    expect(codelibSaveSchema.safeParse({ kind: 'macro', name: 'x', code: 'nop', lang: 'kickass', description: '', into: { file: 'raster.asm' } }).success).toBe(true);
    expect(codelibSaveSchema.safeParse({ kind: 'macro', name: 'x', code: 'nop', lang: 'kickass', description: '', into: { file: '../raster.asm' } }).success).toBe(false);
    expect(codelibSaveSchema.safeParse({ kind: 'macro', name: 'x', code: 'nop', lang: 'kickass', description: '', into: { name: 'New' } }).success).toBe(true);
    expect(codelibExportSchema.safeParse({ macros: [{ kind: 'macro', file: 'x.asm' }], to: 'file', lines: false }).success).toBe(true);
    expect(codelibExportSchema.safeParse({ macros: [{ kind: 'macro', file: 'x.asm' }], to: 'C:\\x.asm', lines: false }).success).toBe(false);
    expect(codelibExportSchema.safeParse({ macros: [{ kind: 'macro', file: 'x.asm' }], to: { path: 'C:\\x.asm' }, lines: false }).success).toBe(false);
    expect(codelibExportSchema.safeParse({ macros: [], to: 'file', lines: false }).success).toBe(false);
  });
});

describe('a message to the app\'s windows (tellWindows)', () => {
  const win = (url: string, o: { gone?: boolean; noContents?: boolean; contentsGone?: boolean; sendThrows?: boolean } = {}) => {
    const got: unknown[][] = [];
    const contents = { isDestroyed: () => !!o.contentsGone, getURL: () => { if (o.contentsGone) throw new TypeError('Object has been destroyed'); return url; }, send: (...a: unknown[]) => { if (o.sendThrows) throw new TypeError('Object has been destroyed'); got.push(a); } };
    const w: ToldWindow = { isDestroyed: () => !!o.gone, get webContents() { if (o.noContents) throw new TypeError('Object has been destroyed'); return contents; } };
    return { w, got };
  };
  const trusted = (url: string) => url === 'app://mimir';

  it('goes to each of the app\'s own windows, not to another page\'s', () => {
    const a = win('app://mimir'), b = win('https://deepsid.example'), c = win('app://mimir');
    expect(tellWindows([a.w, b.w, c.w], trusted, 'fs:changed', { path: 'x' })).toBe(2);
    expect(a.got).toEqual([['fs:changed', { path: 'x' }]]);
    expect(b.got).toEqual([]);
    expect(c.got).toEqual([['fs:changed', { path: 'x' }]]);
  });

  it('leaves out a window that is closing, however far it has come, and tells the others: nothing is thrown', () => {
    const open = win('app://mimir');
    const closing = [win('app://mimir', { gone: true }), win('app://mimir', { noContents: true }), win('app://mimir', { contentsGone: true }), win('app://mimir', { sendThrows: true })];
    expect(tellWindows([...closing.map(x => x.w), open.w], trusted, 'fs:changed', { path: 'x' })).toBe(1);
    expect(open.got).toHaveLength(1);
    for (const x of closing) expect(x.got).toEqual([]);
    expect(tellWindows([], trusted, 'fs:changed', null)).toBe(0);
  });
});
