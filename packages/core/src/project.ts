/* Project creation and the on-disk `.mimir` format: JSON, file bytes as base64 (`.mimir.json` until 0.15.1). */
import { LEGACY_PROJECT_FORMAT, type AsmBookmark, type AsmMacroFile, type AsmProjectInfo, type Cartridge, type Cheat, type FileInput, type FileOrigin, type LoadedFile, type Project, type ProjectMedia, type SerializedProject, type Settings, type TrackerProjectInfo } from './types';
import { tidySpindle } from './spindle/project';
import { tidyCart } from './cart-project/project';
import { DEFAULT_SETTINGS } from './model';
import { makeDemo } from './demo';
import { parsePrg } from './c64/prg';
import { safeStem } from './util/names';
import { readTemplate } from './build-template';
import { packRunSeed, unpackRunSeed } from './runseed';
import { tidyBreakInfo } from './break-list';
import { tidyScreenStops } from './screen-watch';
import { tidyAsmBreakpoints, tidyAsmScreenStops, tidyAsmWatchpoints } from './asm-breaks';

export const newId = (): string =>
  typeof globalThis.crypto?.randomUUID === 'function' ? globalThis.crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 9);

export const b64enc = (u8: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u8.subarray(i, i + 0x8000)));
  return btoa(s);
};
export const b64dec = (s: string): Uint8Array => { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

/** File name -> project name usable as a source file name (never starting with a -, see safeStem). */
export const projectNameFor = (fileName: string): string => safeStem(fileName.replace(/\.[^.]*$/, ''), 'project');

export const withId = (f: FileInput): LoadedFile => ({ id: f.id || newId(), name: f.name, load: f.load, bytes: f.bytes, ...(f.vsf ? { vsf: f.vsf } : {}), ...(f.chip != null ? { chip: f.chip } : {}), ...(f.from ? { from: f.from } : {}) });

/** how many disk or tape images a project keeps as mounted (ProjectMedia) */
export const MEDIA_MAX = 64;
const isPath = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 4096;
const isInt = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

/** A file's origin as it is kept (spec 13.5t): a disk's file by track and sector, a tape's by its place; undefined
 *  when it is none (also what a project file has that is not one) */
export function tidyOrigin(v: unknown): FileOrigin | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as { disk?: unknown; track?: unknown; sector?: unknown; tape?: unknown; index?: unknown; header?: unknown };
  if (isPath(o.disk) && isInt(o.track, 1, 42) && isInt(o.sector, 0, 20)) return { disk: o.disk, track: o.track, sector: o.sector };
  if (isPath(o.tape) && isInt(o.index, 0, 0xffff)) return { tape: o.tape, index: o.index, ...(o.header === true ? { header: true } : {}) };
  return undefined;
}

/** The images mounted with a project as they are kept (spec 13.5t): each path once, at most MEDIA_MAX of a kind, the
 *  one in drive 8 and the one in the datasette among them (the first when it is not said); undefined with none */
export function tidyMedia(v: unknown): ProjectMedia | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as { disks?: unknown; disk?: unknown; tapes?: unknown; tape?: unknown };
  const list = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter(isPath))].slice(0, MEDIA_MAX) : []);
  const disks = list(o.disks), tapes = list(o.tapes);
  if (!disks.length && !tapes.length) return undefined;
  return {
    ...(disks.length ? { disks, disk: isInt(o.disk, 0, disks.length - 1) ? o.disk : 0 } : {}),
    ...(tapes.length ? { tapes, tape: isInt(o.tape, 0, tapes.length - 1) ? o.tape : 0 } : {}),
  };
}

/** two projects' mounted images are the same ones, in the same places */
export const sameMedia = (a: ProjectMedia | null | undefined, b: ProjectMedia | null | undefined): boolean => JSON.stringify(tidyMedia(a) ?? null) === JSON.stringify(tidyMedia(b) ?? null);

/** `cart`: the cartridge image the files are chips of (spec 13.9) */
export function createProject(init: { name?: string; files: FileInput[]; settings?: Partial<Settings>; cart?: Cartridge | null; asm?: AsmProjectInfo | null; tracker?: TrackerProjectInfo | null }): Project {
  return {
    format: 'mimir-project', version: 1,
    name: init.name || (init.cart ? projectNameFor(init.cart.name) : init.files[0] ? projectNameFor(init.files[0].name) : 'project'),
    files: init.files.map(withId),
    overrides: [], entries: [], entryPoint: null, labels: {}, comments: {}, blockComments: {}, notes: {}, bankZones: [], relocs: [], excluded: [], binary: [], bookmarks: {}, scripts: {}, patches: [],
    cart: init.cart ?? null,
    ...(init.asm ? { asm: asmInfo(init.asm) } : {}),
    ...(init.tracker ? { tracker: trackerInfo(init.tracker) } : {}),
    settings: Object.assign({}, DEFAULT_SETTINGS, init.settings || {}),
  };
}

/** what a SidTracker project keeps, with nothing in it that says nothing */
export function trackerInfo(t: TrackerProjectInfo): TrackerProjectInfo {
  const songs = Object.entries(t.songs ?? {}).map(([file, p]) => [file, {
    ...(p.ranges && Object.keys(p.ranges).length ? { ranges: Object.fromEntries(Object.entries(p.ranges).map(([k, r]) => [k, { from: r.from, to: r.to }])) } : {}),
    ...(p.muted ? { muted: p.muted } : {}), ...(p.armed ? { armed: p.armed } : {}), ...(p.transpose ? { transpose: p.transpose } : {}),
  }] as const).filter(([, p]) => Object.keys(p).length);
  return { ...(t.song ? { song: t.song } : {}), ...(t.settings && Object.keys(t.settings).length ? { settings: { ...t.settings } } : {}), ...(songs.length ? { songs: Object.fromEntries(songs) } : {}) };
}

/** an Assembler project's info as it is kept: the language one of the two, the main file a path or nothing, its own
 *  arguments for the assembler and its bookmarks if it has any */
function asmInfo(a: AsmProjectInfo): AsmProjectInfo {
  const args = a.args?.trim(), spindle = tidySpindle(a.spindle), cart = tidyCart(a.cart);
  const bookmarks = Object.entries(a.bookmarks ?? {}).filter(([, b]) => b && b.file && b.line >= 1);
  return {
    lang: a.lang === '64tass' ? '64tass' : 'kickass', main: a.main || null, ...(args ? { args } : {}),
    ...(bookmarks.length ? { bookmarks: Object.fromEntries(bookmarks.map(([id, b]) => [id, asmBookmark(b)])) } : {}),
    ...(a.macros?.file ? { macros: asmMacroFile(a.macros) } : {}),
    ...(tidyAsmBreakpoints(a.breakpoints).length ? { breakpoints: tidyAsmBreakpoints(a.breakpoints) } : {}),
    ...(tidyAsmWatchpoints(a.watchpoints).length ? { watchpoints: tidyAsmWatchpoints(a.watchpoints) } : {}),
    ...(tidyAsmScreenStops(a.screenStops).length ? { screenStops: tidyAsmScreenStops(a.screenStops) } : {}),
    ...(tidyDriveBreaks(a.driveBreaks).length ? { driveBreaks: tidyDriveBreaks(a.driveBreaks) } : {}),
    ...(spindle ? { spindle } : {}),
    ...(cart ? { cart } : {}),
  };
}
/** breakpoints in the drive's code as they are kept: addresses of its 64 KB once each, in order */
export const tidyDriveBreaks = (l: readonly number[] | null | undefined): number[] =>
  [...new Set((Array.isArray(l) ? l : []).filter(a => Number.isInteger(a) && a >= 0 && a <= 0xffff))].sort((a, b) => a - b);
/** the project's macro file as it is kept: its names once each, `called` only when it is off */
const asmMacroFile = (m: AsmMacroFile): AsmMacroFile => ({
  file: m.file, macros: [...new Set(m.macros ?? [])], collections: [...new Set(m.collections ?? [])], ...(m.called === false ? { called: false } : {}),
});
/** a bookmark as it is kept: an area's end only past its line, the colour only when it has one */
const asmBookmark = (b: AsmBookmark): AsmBookmark => ({
  file: b.file, line: Math.floor(b.line), ...(b.end != null && b.end > b.line ? { end: Math.floor(b.end) } : {}), title: b.title ?? '', text: b.text ?? '', ...(b.color ? { color: b.color } : {}),
});

export function demoProject(settings?: Partial<Settings>): Project {
  const d = makeDemo();
  return createProject({ name: 'raster-demo', files: [parsePrg(d.name, d.prg)], settings });
}

/** The project's cheats as read from a file: what is not a cheat is left out (bytes that are no bytes, more than a
 *  cheat or a project can have). */
function cheatsRead(v: unknown, id: () => string): Cheat[] {
  if (!Array.isArray(v)) return [];
  const byte = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 0xff;
  const out: Cheat[] = [];
  for (const c of v.slice(0, 1024) as Partial<Cheat>[]) {
    if (!c || typeof c.name !== 'string' || !Array.isArray(c.pokes)) continue;
    const pokes = c.pokes.slice(0, 256).filter(p => p && Number.isInteger(p.at) && p.at >= 0 && p.at <= 0xffff && byte(p.value) && (p.was == null || byte(p.was))).map(p => ({ at: p.at, value: p.value, ...(p.was != null ? { was: p.was } : {}) }));
    if (!pokes.length) continue;
    out.push({ id: id(), name: c.name.slice(0, 120), pokes, ...(c.off ? { off: true } : {}), ...(typeof c.how === 'string' && c.how ? { how: c.how.slice(0, 600) } : {}) });
  }
  return out;
}

/** The project's run seed as read from a file (8.11j): null when it is none, or not one */
function ranRead(v: SerializedProject['ran']): Project['ran'] {
  if (!v || typeof v.starts !== 'string' || typeof v.read !== 'string') return null;
  try { return unpackRunSeed(v.from, b64dec(v.starts), b64dec(v.read)); } catch { return null; }
}

/** a project file's extension: a name of Mimir's own, so that Windows knows the file as a Mimir project (its icon, and a
 *  double-click opens it). What is in it is JSON, as in the `.mimir.json` files Mimir wrote until 0.15.1 */
export const PROJECT_EXT = 'mimir';
/** the project file of a project called `name` */
export const projectFileName = (name: string): string => `${name}.${PROJECT_EXT}`;
/** whether `path` is a project file by its name: a `.mimir`, or a `.mimir.json` of an older Mimir */
export const isProjectFile = (path: string): boolean => /\.mimir(\.json)?$/i.test(path);
/** whether a file of this name is opened as a project: a project file, or any other `.json` (a `.krproj.json`, or a copy
 *  saved under a name without `.mimir`); one that is no project is refused as it is read */
export const opensAsProject = (path: string): boolean => isProjectFile(path) || /\.json$/i.test(path);

export function serializeProject(p: Project): SerializedProject {
  return {
    format: 'mimir-project', version: 1, name: p.name,
    files: p.files.map(f => ({ name: f.name, load: f.load, data: b64enc(f.bytes), ...(f.vsf ? { vsf: b64enc(f.vsf) } : {}), ...(f.chip != null ? { chip: f.chip } : {}), ...(tidyOrigin(f.from) ? { from: tidyOrigin(f.from) } : {}) })),
    ...(tidyMedia(p.media) ? { media: tidyMedia(p.media) } : {}),
    overrides: p.overrides, entries: p.entries, entryPoint: p.entryPoint, ...(p.entryPort != null ? { entryPort: p.entryPort } : {}), ...(p.entryIo ? { entryIo: p.entryIo } : {}), labels: p.labels, comments: p.comments, blockComments: p.blockComments, notes: p.notes, bankZones: p.bankZones, ...(p.relocs?.length ? { relocs: p.relocs } : {}), excluded: p.excluded, binary: p.binary, bookmarks: p.bookmarks, scripts: p.scripts, ...(p.pack ? { pack: p.pack } : {}),
    ...(p.buildTemplate ? { buildTemplate: p.buildTemplate } : {}),
    ...(p.zpPairs && Object.keys(p.zpPairs).length ? { zpPairs: p.zpPairs } : {}),
    ...(p.blanks && Object.keys(p.blanks).length ? { blanks: p.blanks } : {}),
    ...(p.junk?.length ? { junk: p.junk } : {}),
    ...(p.viewOffsets?.length ? { viewOffsets: p.viewOffsets } : {}),
    ...(p.breakpoints?.length ? { breakpoints: p.breakpoints } : {}),
    ...(p.watches?.length ? { watches: p.watches } : {}),
    ...(p.accessStops?.length ? { accessStops: p.accessStops } : {}),
    ...(p.breakConds && Object.keys(p.breakConds).length ? { breakConds: p.breakConds } : {}),
    ...(p.cheats?.length ? { cheats: p.cheats.map(({ id: _, ...c }) => c) } : {}),
    ...(p.driveBreaks?.length ? { driveBreaks: p.driveBreaks } : {}),
    ...(tidyScreenStops(p.screenStops).length ? { screenStops: tidyScreenStops(p.screenStops) } : {}),
    ...(tidyBreakInfo(p) ? { breakInfo: tidyBreakInfo(p) } : {}),
    ...(p.patches?.length ? { patches: p.patches.map(({ id: _, bytes, old, ...q }) => ({ ...q, bytes: b64enc(bytes), old: b64enc(old) })) } : {}),
    ...(p.userScripts?.length ? { userScripts: p.userScripts.map(({ pads, ...u }) => ({ ...u, pads: pads.map(({ bytes, data, ...d }) => ({ ...d, ...(bytes ? { bytes: b64enc(bytes) } : {}), ...(data ? { data: b64enc(data) } : {}) })) })) } : {}),
    ...(p.cart ? { cart: { name: p.cart.name, data: b64enc(p.cart.crt), ...(p.cart.repaired ? { repaired: p.cart.repaired } : {}) } } : {}),
    ...(p.tracker ? { tracker: trackerInfo(p.tracker) } : {}),
    ...(p.asm ? { asm: (({ lang, main, args, bookmarks, macros, breakpoints, watchpoints, screenStops, driveBreaks, spindle, cart }) => ({ lang, ...(main ? { main } : {}), ...(args ? { args } : {}), ...(bookmarks ? { bookmarks } : {}), ...(macros ? { macros } : {}), ...(breakpoints ? { breakpoints } : {}), ...(watchpoints ? { watchpoints } : {}), ...(screenStops ? { screenStops } : {}), ...(driveBreaks ? { driveBreaks } : {}), ...(spindle ? { spindle } : {}), ...(cart ? { cart } : {}) }))(asmInfo(p.asm)) } : {}),
    ...(p.ran && (p.ran.starts.length || p.ran.read.length) ? { ran: (({ from, starts, read }) => ({ from, starts: b64enc(starts), read: b64enc(read) }))(packRunSeed(p.ran)) } : {}),
    settings: p.settings,
  };
}

/** Accepts an already shape-checked object (the Electron main process validates with zod first). */
export function deserializeProject(o: SerializedProject): Project {
  if (!o || (o.format !== 'mimir-project' && o.format !== LEGACY_PROJECT_FORMAT) || !Array.isArray(o.files)) throw new Error('This file is not a Mimir project (.mimir).');
  return {
    format: 'mimir-project', version: 1,
    name: o.name || 'project', files: o.files.map(f => ({ id: newId(), name: f.name, load: f.load, bytes: b64dec(f.data), ...(f.vsf ? { vsf: b64dec(f.vsf) } : {}), ...(o.cart && f.chip != null ? { chip: f.chip } : {}), ...(tidyOrigin(f.from) ? { from: tidyOrigin(f.from) } : {}) })),
    ...(tidyMedia(o.media) ? { media: tidyMedia(o.media) } : {}),
    overrides: o.overrides || [], entries: o.entries || [], entryPoint: o.entryPoint ?? null, ...(o.entryPoint != null && o.entryPort != null ? { entryPort: o.entryPort } : {}), ...(o.entryPoint != null && o.entryIo ? { entryIo: o.entryIo } : {}), labels: o.labels || {}, comments: o.comments || {}, blockComments: o.blockComments || {}, notes: o.notes || {}, bankZones: o.bankZones || [], relocs: o.relocs || [], excluded: o.excluded || [], binary: o.binary || [], bookmarks: o.bookmarks || {}, scripts: o.scripts || {}, pack: o.pack ?? null,
    ...(readTemplate(o.buildTemplate) ? { buildTemplate: readTemplate(o.buildTemplate) } : {}),
    ...(o.zpPairs && Object.keys(o.zpPairs).length ? { zpPairs: o.zpPairs } : {}),
    ...(o.blanks && Object.keys(o.blanks).length ? { blanks: o.blanks } : {}),
    ...(o.junk?.length ? { junk: o.junk } : {}),
    ...(o.viewOffsets?.length ? { viewOffsets: o.viewOffsets } : {}),
    ...(o.breakpoints?.length ? { breakpoints: o.breakpoints } : {}),
    ...(o.watches?.length ? { watches: o.watches } : {}),
    ...(o.accessStops?.length ? { accessStops: o.accessStops } : {}),
    ...(o.breakConds && Object.keys(o.breakConds).length ? { breakConds: o.breakConds } : {}),
    ...(cheatsRead(o.cheats, newId).length ? { cheats: cheatsRead(o.cheats, newId) } : {}),
    ...(Array.isArray(o.driveBreaks) && o.driveBreaks.length ? { driveBreaks: [...new Set(o.driveBreaks.filter(a => Number.isInteger(a) && a >= 0 && a <= 0xffff))].sort((a, b) => a - b) } : {}),
    ...(Array.isArray(o.screenStops) && tidyScreenStops(o.screenStops).length ? { screenStops: tidyScreenStops(o.screenStops) } : {}),
    ...(tidyBreakInfo(o) ? { breakInfo: tidyBreakInfo(o) } : {}),
    patches: (o.patches || []).map(q => ({ ...q, id: newId(), bytes: b64dec(q.bytes), old: b64dec(q.old) })),
    ...(o.userScripts?.length ? { userScripts: o.userScripts.map(u => ({ ...u, id: u.id || newId(), pads: u.pads.map(({ bytes, data, ...d }) => ({ ...d, ...(bytes != null ? { bytes: b64dec(bytes) } : {}), ...(data != null ? { data: b64dec(data) } : {}) })) })) } : {}),
    cart: o.cart ? { name: o.cart.name, crt: b64dec(o.cart.data), ...(o.cart.repaired ? { repaired: o.cart.repaired } : {}) } : null,
    ...(o.asm ? { asm: asmInfo(o.asm) } : {}),
    ...(o.tracker ? { tracker: trackerInfo(o.tracker) } : {}),
    ...(ranRead(o.ran) ? { ran: ranRead(o.ran) } : {}),
    settings: Object.assign({}, DEFAULT_SETTINGS, o.settings || {}),
  };
}
