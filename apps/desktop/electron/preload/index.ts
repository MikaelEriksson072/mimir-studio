/* Preload (sandboxed): exposes the narrow, typed `window.kr` API (spec 4.1). It never exposes
 * ipcRenderer itself; arguments get a cheap shape check here and full validation in main. */
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { McpCallEvent, McpCancelEvent } from '../../shared/mcp';
import type { TermDataEvent, TermExitEvent } from '../../shared/terminal';
import type { PickerAskEvent } from '../../shared/picker';
import { CHANNELS, type FsChangedEvent, type InvokeChannel, type KrApi, type QuicksaveEvent, type UltimateStreamEvent, type FmProgress } from '../../shared/ipc';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function invoke<T>(channel: InvokeChannel, arg?: unknown): Promise<T> {
  if (arg !== undefined && !isObj(arg)) return Promise.reject(new TypeError(`${channel}: expected an object argument`));
  return ipcRenderer.invoke(channel, arg) as Promise<T>;
}

const api: KrApi = {
  openProject: req => invoke(CHANNELS.projectOpen, req ?? {}),
  saveProject: req => invoke(CHANNELS.projectSave, req),
  projectStart: () => invoke(CHANNELS.projectStart),
  projectAsked: () => invoke(CHANNELS.projectAsked),
  renameProjectFile: () => invoke(CHANNELS.projectRename),
  createProject: req => invoke(CHANNELS.projectCreate, req),
  projectParent: () => invoke(CHANNELS.projectParent),
  workUnsaved: () => invoke(CHANNELS.projectUnsaved),
  revealProject: () => invoke(CHANNELS.projectReveal),
  forgetProject: req => invoke(CHANNELS.projectForget, req),
  openPrg: req => invoke(CHANNELS.prgOpen, req ?? {}),
  openDisk: req => invoke(CHANNELS.diskOpen, req ?? {}),
  openTape: req => invoke(CHANNELS.tapeOpen, req ?? {}),
  restoreMedia: req => invoke(CHANNELS.mediaRestore, req),
  smartAttach: req => invoke(CHANNELS.fileSmart, req ?? {}),
  writeExport: req => invoke(CHANNELS.exportWrite, req),
  build: req => invoke(CHANNELS.toolchainBuild, req),
  pickAsm: () => invoke(CHANNELS.asmPick),
  run: req => invoke(CHANNELS.toolchainRun, req),
  openTerminal: req => invoke(CHANNELS.terminalOpen, req ?? {}),
  openEditor: req => invoke(CHANNELS.editorOpen, req),
  findEditors: () => invoke(CHANNELS.editorFind),
  unpack: req => invoke(CHANNELS.toolchainUnpack, req),
  identifyPacker: req => invoke(CHANNELS.toolchainIdentify, req),
  c64Roms: () => invoke(CHANNELS.toolchainRoms),
  pack: req => invoke(CHANNELS.toolchainPack, req),
  saveFile: req => invoke(CHANNELS.fileSave, req),
  saveFileMore: req => invoke(CHANNELS.fileSaveMore, req),
  pickFiles: req => invoke(CHANNELS.filePick, req ?? {}),
  saveGuidePdf: req => invoke(CHANNELS.guidePdf, req),
  playInDeepSid: req => invoke(CHANNELS.deepSidPlay, req),
  ultimate: req => invoke(CHANNELS.ultimate, req),
  files: req => invoke(CHANNELS.files, req),
  droppedPath: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  onFilesProgress: cb => {
    if (typeof cb !== 'function') throw new TypeError('onFilesProgress expects a function');
    const listener = (_e: IpcRendererEvent, data: FmProgress) => { if (data && typeof data === 'object' && typeof data.job === 'number') cb(data); };
    ipcRenderer.on(CHANNELS.filesProgress, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.filesProgress, listener); };
  },
  onUltimateStream: cb => {
    if (typeof cb !== 'function') throw new TypeError('onUltimateStream expects a function');
    const listener = (_e: IpcRendererEvent, data: UltimateStreamEvent) => { if (data && typeof data === 'object' && typeof data.kind === 'string') cb(data); };
    ipcRenderer.on(CHANNELS.ultimateStream, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.ultimateStream, listener); };
  },
  viceAttach: req => invoke(CHANNELS.viceAttach, req ?? {}),
  viceCommand: req => invoke(CHANNELS.viceCommand, req),
  openQuicksave: req => invoke(CHANNELS.viceQuicksave, req ?? {}),
  quicksaveInfo: () => invoke(CHANNELS.viceQuicksaveInfo),
  quicksaves: () => invoke(CHANNELS.viceQuicksaves),
  openQuicksaveEntry: req => invoke(CHANNELS.viceQuicksaveOpen, req),
  renameQuicksave: req => invoke(CHANNELS.viceQuicksaveRename, req),
  saveQuicksave: req => invoke(CHANNELS.viceQuicksaveSave, req),
  favouriteQuicksave: req => invoke(CHANNELS.viceQuicksaveFavourite, req),
  charRom: () => invoke(CHANNELS.viceCharRom),
  onProjectAsk: cb => {
    if (typeof cb !== 'function') throw new TypeError('onProjectAsk expects a function');
    const listener = () => cb();
    ipcRenderer.on(CHANNELS.projectAsk, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.projectAsk, listener); };
  },
  onQuicksave: cb => {
    if (typeof cb !== 'function') throw new TypeError('onQuicksave expects a function');
    const listener = (_e: IpcRendererEvent, data: QuicksaveEvent) => cb({ path: String(data?.path ?? ''), saved: Number(data?.saved) || 0 });
    ipcRenderer.on(CHANNELS.viceQuicksaved, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.viceQuicksaved, listener); };
  },
  getSettings: () => invoke(CHANNELS.settingsGet),
  setSettings: patch => invoke(CHANNELS.settingsSet, patch),
  locateTool: req => invoke(CHANNELS.settingsLocate, req),
  onFsChanged: cb => {
    if (typeof cb !== 'function') throw new TypeError('onFsChanged expects a function');
    const listener = (_e: IpcRendererEvent, data: FsChangedEvent) => cb({ path: String(data?.path ?? '') });
    ipcRenderer.on(CHANNELS.fsChanged, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.fsChanged, listener); };
  },
  onCloseAsked: cb => {
    if (typeof cb !== 'function') throw new TypeError('onCloseAsked expects a function');
    const listener = () => cb();
    ipcRenderer.on(CHANNELS.windowClosing, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.windowClosing, listener); };
  },
  answerClose: req => invoke(CHANNELS.windowClose, req),
  mcpStatus: () => invoke(CHANNELS.mcpStatus),
  mcpNewKey: () => invoke(CHANNELS.mcpNewKey),
  mcpResult: req => invoke(CHANNELS.mcpResult, req),
  onMcpCall: cb => {
    if (typeof cb !== 'function') throw new TypeError('onMcpCall expects a function');
    const listener = (_e: IpcRendererEvent, data: McpCallEvent) => { if (isObj(data) && typeof data.id === 'number' && typeof data.tool === 'string') cb({ id: data.id, tool: data.tool, args: data.args, client: String(data.client ?? '') }); };
    ipcRenderer.on(CHANNELS.mcpCall, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.mcpCall, listener); };
  },
  termStart: req => invoke(CHANNELS.termStart, req),
  termWrite: req => invoke(CHANNELS.termWrite, req),
  termResize: req => invoke(CHANNELS.termResize, req),
  termStop: req => invoke(CHANNELS.termStop, req),
  onTermData: cb => {
    if (typeof cb !== 'function') throw new TypeError('onTermData expects a function');
    const listener = (_e: IpcRendererEvent, data: TermDataEvent) => { if (isObj(data) && typeof data.id === 'number' && typeof data.data === 'string') cb({ id: data.id, data: data.data }); };
    ipcRenderer.on(CHANNELS.termData, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.termData, listener); };
  },
  onTermExit: cb => {
    if (typeof cb !== 'function') throw new TypeError('onTermExit expects a function');
    const listener = (_e: IpcRendererEvent, data: TermExitEvent) => { if (isObj(data) && typeof data.id === 'number') cb({ id: data.id, code: Number(data.code) }); };
    ipcRenderer.on(CHANNELS.termExit, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.termExit, listener); };
  },
  onMcpCancel: cb => {
    if (typeof cb !== 'function') throw new TypeError('onMcpCancel expects a function');
    const listener = (_e: IpcRendererEvent, data: McpCancelEvent) => { if (isObj(data) && typeof data.id === 'number') cb({ id: data.id }); };
    ipcRenderer.on(CHANNELS.mcpCancel, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.mcpCancel, listener); };
  },
  pickerAnswer: req => invoke(CHANNELS.pickerAnswer, req),
  onPickerAsk: cb => {
    if (typeof cb !== 'function') throw new TypeError('onPickerAsk expects a function');
    const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    const listener = (_e: IpcRendererEvent, d: PickerAskEvent) => {
      if (!isObj(d) || typeof d.id !== 'number') return;
      cb({
        id: d.id, title: String(d.title ?? ''), folder: d.folder === true, many: d.many === true,
        filters: Array.isArray(d.filters) ? d.filters.filter(isObj).map(f => ({ name: String(f.name ?? ''), extensions: strings(f.extensions) })) : [],
        start: typeof d.start === 'string' ? d.start : null, name: typeof d.name === 'string' ? d.name : null,
        ...(d.save === true ? { save: true } : {}), ...(d.run === true ? { run: true } : {}),
      });
    };
    ipcRenderer.on(CHANNELS.pickerAsk, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.pickerAsk, listener); };
  },
  gitVersion: () => invoke(CHANNELS.gitVersion),
  gitStatus: req => invoke(CHANNELS.gitStatus, req ?? {}),
  gitInit: () => invoke(CHANNELS.gitInit),
  gitStage: req => invoke(CHANNELS.gitStage, req ?? {}),
  gitUnstage: req => invoke(CHANNELS.gitUnstage, req ?? {}),
  gitCommit: req => invoke(CHANNELS.gitCommit, req),
  gitPush: () => invoke(CHANNELS.gitPush),
  gitRemote: req => invoke(CHANNELS.gitRemote, req),
  gitDiff: req => invoke(CHANNELS.gitDiff, req),
  gitCompare: req => invoke(CHANNELS.gitCompare, req),
  libraryList: () => invoke(CHANNELS.libraryList),
  libraryAdd: req => invoke(CHANNELS.libraryAdd, req),
  libraryImport: req => invoke(CHANNELS.libraryImport, req),
  libraryUpdate: req => invoke(CHANNELS.libraryUpdate, req),
  libraryRemove: req => invoke(CHANNELS.libraryRemove, req),
  libraryPlaylists: req => invoke(CHANNELS.libraryPlaylists, req),
  libraryReveal: req => invoke(CHANNELS.libraryReveal, req ?? {}),
  libraryPick: req => invoke(CHANNELS.libraryPick, req ?? {}),
  codelibList: () => invoke(CHANNELS.codelibList),
  codelibSave: req => invoke(CHANNELS.codelibSave, req),
  codelibRemove: req => invoke(CHANNELS.codelibRemove, req),
  codelibReveal: req => invoke(CHANNELS.codelibReveal, req),
  codelibImport: req => invoke(CHANNELS.codelibImport, req),
  codelibExport: req => invoke(CHANNELS.codelibExport, req),
  scriptsList: () => invoke(CHANNELS.scriptsList),
  scriptsSave: req => invoke(CHANNELS.scriptsSave, req),
  scriptsRemove: req => invoke(CHANNELS.scriptsRemove, req),
  scriptsReveal: req => invoke(CHANNELS.scriptsReveal, req ?? {}),
  assemblerStart: () => invoke(CHANNELS.assemblerStart),
  assemblerOpen: req => invoke(CHANNELS.assemblerOpen, req ?? {}),
  assemblerCreate: req => invoke(CHANNELS.assemblerCreate, req),
  assemblerForget: req => invoke(CHANNELS.assemblerForget, req),
  assemblerClose: req => invoke(CHANNELS.assemblerClose, req),
  assemblerList: req => invoke(CHANNELS.assemblerList, req),
  assemblerRead: req => invoke(CHANNELS.assemblerRead, req),
  assemblerReadOutside: req => invoke(CHANNELS.assemblerReadOutside, req),
  assemblerWrite: req => invoke(CHANNELS.assemblerWrite, req),
  assemblerChange: req => invoke(CHANNELS.assemblerChange, req),
  assemblerReveal: req => invoke(CHANNELS.assemblerReveal, req),
  assemblerPickData: req => invoke(CHANNELS.assemblerPickData, req),
  assemblerPickImport: req => invoke(CHANNELS.assemblerPickImport, req),
};

contextBridge.exposeInMainWorld('kr', api);
