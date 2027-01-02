/* Main process: window, menu, lifecycle (spec 4.1). */
import { app, BrowserWindow, Menu, screen, session, shell, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHANNELS } from '../../shared/ipc';
import { askBeforeClose, tellWindows } from './closing';
import { closeDeepSid } from './deepsid';
import { bringOldSettings } from './migrate';
import { registerIpc } from './ipc';
import { McpService } from './mcp';
import { PtyService } from './pty';
import { PathPolicy } from './paths';
import { ExportWatcher } from './project-fs';
import { ProjectStore, projectOfArgs } from './projects';
import { GitService } from './git';
import { defaultLibraryDir, LibraryStore } from './library';
import { CodeLibStore } from './code-library';
import { ScriptStore } from './scripts';
import { AsmStore } from './assembler';
import { QuicksaveHistory, QuicksaveWatcher } from './quicksave';
import { RecentFolders, recentKindOfFile } from './recent';
import { KnownMedia } from './media-known';
import { SettingsStore } from './settings';
import { ultimateStopWatching, ultimateWatched } from './ultimate';
import { createFiles } from './files';
import { FilePicker } from './picker';
import { c64Roms, packInWorker, unpackInWorker } from './toolchain';
import { keepWindowPlace, openingPlace, putWindow, WINDOW_MIN, WindowPlaces } from './window-place';

// the settings of KickReasm Studio, as Mimir Studio was called, come along once (before the window opens its storage)
bringOldSettings(app.getPath('appData'), app.getPath('userData'), app.getName());

// a script's windows (spec 10.3): its run is in a worker that waits, on memory it shares with the window, for what is
// done in them; that memory (SharedArrayBuffer) is there for a page that is not cross-origin isolated only with this
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');

// a project file double-clicked in Windows starts Mimir with its path: it goes to the Mimir that runs already (with the
// same settings folder), and this one ends. A Mimir started without a file while another runs opens as before
let asked = projectOfArgs(process.argv, process.cwd());
const handedOver = !app.requestSingleInstanceLock({ project: asked }) && !!asked;
if (handedOver) app.quit();

const devUrl = process.env.ELECTRON_RENDERER_URL;
const rendererFile = join(__dirname, '../renderer/index.html');
const rendererUrl = pathToFileURL(rendererFile).href;
const isTrustedUrl = (url: string) => (devUrl ? url.startsWith(devUrl) : url.split('#')[0].split('?')[0] === rendererUrl);

/** The app's window. It opens where it was, and as large, when the app last closed on the same screens (`remember`,
 *  the setting rememberWindow, window-place.ts); else, and on screens it has not been on, in the middle of the main
 *  screen at 1480 × 920, or as much of that as the screen has. */
function createWindow(remember: () => boolean, places: WindowPlaces): BrowserWindow {
  const place = openingPlace(remember() ? places : null, screen);
  const win = new BrowserWindow({
    ...place.bounds, minWidth: WINDOW_MIN.width, minHeight: WINDOW_MIN.height,
    show: false, backgroundColor: '#121218', autoHideMenuBar: true, title: 'Mimir Studio',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false,
    },
  });
  const put = putWindow(win, place.bounds);
  win.once('ready-to-show', () => {
    if (place.maximized) win.maximize();
    win.show();
    if (place.fullScreen) win.setFullScreen(true);
  });
  keepWindowPlace(win, { screens: screen, places, on: remember, put });
  // no in-app navigation and no new windows; external https links open in the browser
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//i.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!isTrustedUrl(url)) e.preventDefault(); });
  if (devUrl) {
    // during development, renderer warnings and errors also show up in the terminal
    win.webContents.on('console-message', (...args: unknown[]) => {
      const ev = args[0] as { level?: unknown; message?: string; sourceId?: string; lineNumber?: number };
      const level = ev.level ?? args[1], message = ev.message ?? args[2];
      if (level === 'warning' || level === 'error' || level === 2 || level === 3) console.log(`[renderer ${String(level)}] ${String(message)}`);
    });
    win.webContents.on('preload-error', (_e, path, error) => console.log(`[preload error] ${path}: ${error.message}`));
    win.webContents.on('did-finish-load', () => console.log('[renderer] loaded'));
  }
  // the page is asked before the window closes: it saves the project's last change, and asks about work in no project
  askBeforeClose(win);
  // DeepSID's window (deepsid.ts) goes with the app's
  win.on('closed', () => closeDeepSid());
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(rendererFile);
  return win;
}

function buildMenu() {
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' } as MenuItemConstructorOptions] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  if (handedOver) return;
  // the app's own page may write to the clipboard ("Copy file", "Copy command"), read it (Paint: a picture copied in another
  // program is pasted) and hear MIDI keyboards (SidTracker); everything else (camera, notifications, geolocation …) is denied.
  // Chromium asks for 'midiSysex' for any MIDI, also where the page wants no system messages (found with Electron 44: with
  // 'midi' alone no keyboard was ever heard). The page asks for MIDI without them (lib/tracker-midi.ts), and is then given none.
  const allowed = new Set<string>(['clipboard-sanitized-write', 'clipboard-read', 'midi', 'midiSysex']);
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => callback(allowed.has(permission) && isTrustedUrl(wc.getURL())));
  // told to the app's own windows (not DeepSID's) that are still there (tellWindows: one that is closing is left out)
  const tell = (channel: string, value: unknown) => tellWindows(BrowserWindow.getAllWindows(), isTrustedUrl, channel, value);
  app.on('second-instance', (_e, _argv, _cwd, data) => {
    const file = (data as { project?: unknown } | null)?.project;
    if (typeof file !== 'string') return;
    asked = file;
    const win = BrowserWindow.getAllWindows().find(w => isTrustedUrl(w.webContents.getURL()));
    if (win?.isMinimized()) win.restore();
    win?.focus();
    tell(CHANNELS.projectAsk, null);
  });
  const watcher = new ExportWatcher(path => { tell(CHANNELS.fsChanged, { path }); });
  // a new quicksave from VICE (Alt+F11) joins the kept ones, then goes to every window, which opens it
  const history = new QuicksaveHistory(join(app.getPath('userData'), 'quicksaves'));
  const quicksave = new QuicksaveWatcher(e => {
    void history.add(e.path, e.saved).catch(() => null).then(() => {
      tell(CHANNELS.viceQuicksaved, e);
    });
  });
  const projects = new ProjectStore(app.getPath('userData'), app.getPath('documents'));
  const settings = new SettingsStore(app.getPath('userData'));
  const places = new WindowPlaces(app.getPath('userData'));
  const remember = () => settings.get().rememberWindow;
  // the library's folder: the one in the settings, else Mimir\Library in the documents folder (spec 10.6)
  const library = new LibraryStore(() => settings.get().libraryDir || defaultLibraryDir(app.getPath('documents')), p => shell.trashItem(p));
  const scripts = new ScriptStore(() => library.root(), p => shell.trashItem(p));
  const codelib = new CodeLibStore(() => library.root(), p => shell.trashItem(p), Date.now, join(app.getPath('userData'), 'codelib-files.json'));
  // the folder open in the Assembler (spec 10.7), watched on its own: its changes go to the Assembler (fs:changed)
  const asmWatcher = new ExportWatcher(path => { tell(CHANNELS.fsChanged, { path }); });
  const recent = new RecentFolders(app.getPath('userData'));
  const policy = new PathPolicy();
  const files = createFiles({
    // (Open in Mimir on a project or a source: its folder, as the project or the Assembler opens it there)
    allow: dir => { policy.allow(dir); },
    settings: () => settings.get(), trash: p => shell.trashItem(p), reveal: (p) => { void shell.openPath(p); },
    dropped: (dir, name, tab) => recent.remember(tab ?? (name ? recentKindOfFile(name) : 'prg'), dir),
    // Pack and Unpack: Brokkr and Sindri, each in a worker thread; Sindri with the user's VICE's ROMs, as in the app
    pack: req => packInWorker(req), unpack: (prg, disk) => unpackInWorker(prg, c64Roms(settings.get().vicePath), disk),
    folders: () => [
      ...(projects.current ? [{ label: 'The project', path: projects.current.dir }] : []),
      ...(['desktop', 'documents', 'downloads', 'home'] as const).map(k => ({ label: k[0].toUpperCase() + k.slice(1), path: (() => { try { return app.getPath(k); } catch { return ''; } })() })),
    ],
  });
  app.on('will-quit', () => files.close());
  // the MCP server (spec 13.11): off until Settings → MCP switches it on. A tool an AI client calls is handed to the
  // window, which has the project
  const mcp = new McpService({
    dir: app.getPath('userData'), version: app.getVersion(), settings: () => settings.get(),
    send: e => tell(CHANNELS.mcpCall, e) > 0, cancel: id => { tell(CHANNELS.mcpCancel, { id }); },
  });
  void mcp.apply();
  app.on('will-quit', () => { void mcp.close(); });
  // the MCP tab's terminal (spec 13.11): PowerShell with the AI client of the settings, connected to the server above
  const pty = new PtyService({ dir: app.getPath('userData'), settings: () => settings.get(), mcp: () => mcp.status(), folder: () => projects.current?.dir ?? app.getPath('home') });
  app.on('will-quit', () => pty.closeAll());
  registerIpc({ askedProject: () => { const file = asked; asked = null; return file; }, mcp, pty, scripts, policy, settings, recent, media: new KnownMedia(app.getPath('userData')), watcher, isTrustedUrl, quicksave, history, projects, git: new GitService(() => projects.current?.dir ?? null), library, codelib, asm: new AsmStore(app.getPath('userData')), asmWatcher, trash: p => shell.trashItem(p), files, picker: new FilePicker() });
  buildMenu();
  createWindow(remember, places);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(remember, places); });
  // not before-quit: that comes before the windows close, and a window whose page asks about unsaved work may stay
  let ultimateTold = false;
  app.on('will-quit', (e) => {
    // a C64 Ultimate whose picture is shown is told to stop sending first (13.2j): it would go on sending else.
    // Once, and not waited for longer than a moment: a device that is switched off never answers
    if (!ultimateTold && ultimateWatched()) { ultimateTold = true; e.preventDefault(); void ultimateStopWatching().finally(() => app.quit()); return; }
    watcher.close(); asmWatcher.close(); quicksave.close();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
