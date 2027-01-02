/* The file manager (spec 13.5u): two places side by side, files copied and moved between them. A place is a folder of
 * this computer, a folder of the C64 Ultimate (its file system, over FTP: the device's own FTP server, with the
 * network password of the settings), or a file there that holds C64 files (a disk image, a tape, an archive), gone
 * into as a folder is.
 *
 * This channel is the one exception to the path policy (spec 4.2): a file manager goes where the user goes, so it
 * lists and changes any folder of the computer. What it removes there goes to the Recycle Bin; nothing it reads is
 * added to the folders the other channels may use, but the folder of a project or a source the user opens in Mimir
 * from here (`mimir`: the project, or the Assembler project the source is in or becomes, opens there).
 *
 * A file that holds C64 files is read whole, changed (core's container functions) and written whole again: on the
 * device that is a RETR and a STOR. Nothing is kept between two requests, so what the C64 itself wrote to a mounted
 * disk meanwhile is read, not written over by an old copy; an entry in such a file is asked for by its place and its
 * name's bytes, and a request whose entry is no longer there is refused.
 *
 * A 1581 disk's sub-directories (core: DiskEdit.dir) are gone into as folders inside the image: the place says which
 * (`sub`: each by the track it starts at and its name's bytes, from the disk's own directory down), and the same
 * functions then work in that directory. Two sides in two directories of one image are one file: a copy between
 * them is one change of its bytes, written once. A whole sub-directory is copied too (core: containerTake): to another
 * 1581 disk as it is, to a folder as a folder, and a folder into a 1581 disk as a sub-directory; what is moved is taken
 * away only when all of it arrived.
 *
 * Pack and Unpack work where the files lie: a program is read as any file is, packed with Brokkr into a
 * self-extracting file, or run by Sindri, which saves the program a packed one leaves, and what comes of it is
 * written beside it (or in the other side's place) under a name of its own. Brokkr and Sindri each run in a worker
 * thread (FilesDeps.pack, unpack).
 *
 * A file made in the window itself (a picture converted to a C64 picture, spec 13.5w) is written where the window
 * says (`put`): the picture it was made of is read as any file is, and converted in the window.
 *
 * Nothing is thrown: a request that did not go through answers with why, in words. */
import { promises as fs } from 'node:fs';
import * as np from 'node:path';
import { posix } from 'node:path';
import type { WebContents } from 'electron';
import { FtpClient, FtpError } from '@mimir/core/node';
import {
  ASM_SOURCE, ASM_TEXT, opensAsProject, PRG_MAX, c64FileOfHost, c64PackedName, c64UnpackedName, CONTAINER_KINDS, containerAdd, containerCopies, containerFormatDir, containerMakeDir, containerMakePartition, containerKindOf, containerKindOfName, containerList, containerNew, containerRead, containerRemove,
  containerRename, containerSame, containerTake, sameC64File, directoryScreen, fileOwnName, filePackedName, filePackPrefs, filePackText, filesPackLook, filesPackPrefs, filesPackText, fileUnpackedName, fileUnpackText, hostCopyName, hostFileBytes, hostFileName, openDisk,
  type BrokkrPack, type C64Dir, type C64File, type ContainerKind, type ContainerList, type ToolchainSettings, type UnpackRun,
} from '@mimir/core';
import { projectFileIn } from '../../shared/projects';
import { CHANNELS, type FmEntry, type FmListing, type FmPlace, type FmProgress, type FmReport, type FmRequest, type FmResult, type FmStart, type PackRequest } from '../../shared/ipc';

/** the most of a file that is gone into as a folder, and of a file that is copied to or from the device */
const HOLD_MAX = 16 * 1024 * 1024;
const FILE_MAX = 256 * 1024 * 1024;
/** the bytes of a 1581 disk's files: the most a folder that becomes a sub-directory can have */
const D81_BYTES = 3160 * 254;

export interface FilesDeps {
  settings: () => ToolchainSettings;
  /** a file or a folder of this computer to the Recycle Bin */
  trash: (path: string) => Promise<void>;
  /** this computer's own file manager at a folder */
  reveal: (path: string) => void;
  /** the user's folders to start from (Desktop, Documents …) */
  folders: () => { label: string; path: string }[];
  /** a file dropped on Mimir's own window was found in `dir` (`name`: the file; '' for a folder): where the file
   *  dialogs of its kind open next; `tab`: those of SidTracker's or Paint's, on whose tab it was dropped. It reads nothing
   *  and allows nothing */
  dropped?: (dir: string, name: string, tab: 'tracker' | 'paint' | null) => void;
  /** Brokkr on a program, off this thread (Pack); without it the file manager packs nothing */
  pack?: (req: PackRequest) => Promise<BrokkrPack>;
  /** Sindri on a program, off this thread (Unpack): `disk`, the D64 or G64 the file is on, is in its drive */
  unpack?: (prg: Uint8Array, disk: Uint8Array | null) => Promise<UnpackRun>;
  /** a folder the other channels may use from now on (the path policy's): the folder of a project or a source opened
   *  in Mimir from here (Open in Mimir) */
  allow?: (dir: string) => void;
}

/** how many folders above a source's the Assembler project it is in is looked for (src/, lib/ …) */
const ASM_UP = 3;

interface Raw { name: string; dir: boolean; size: number | null; modified: number | null }

/** a file system: this computer's, or the device's */
interface Dev {
  id: 'pc' | 'ult';
  /** what it is called in what is said */
  shown: string;
  join(dir: string, name: string): string;
  /** the folder above; null: there is none */
  up(path: string): string | null;
  base(path: string): string;
  list(dir: string): Promise<Raw[]>;
  /** null: there is no such file or folder */
  stat(path: string): Promise<Raw | null>;
  read(path: string): Promise<Uint8Array>;
  write(path: string, bytes: Uint8Array): Promise<void>;
  mkdir(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** gone for good (a folder with what is in it) */
  remove(path: string, dir: boolean): Promise<void>;
}

class Stopped extends Error { constructor() { super('Stopped'); } }
class Told extends Error { constructor(message: string, public kind: 'address' | 'password') { super(message); } }

const say = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const low = (s: string): string => s.toLowerCase();
const hex = (b: Uint8Array): string => Array.from(b, v => v.toString(16).padStart(2, '0')).join('');
/** the lines of directory art in a sub-directory and in those in it */
const linesIn = (d: C64Dir): number => d.files.reduce((n, f) => n + (f.dir ? linesIn(f.dir) : f.row ? 1 : 0), 0);
/** a name of a file or a folder, as typed: no folders in it, nothing a file system refuses */
function nameOk(name: string, what = 'A name'): string {
  const n = name.trim();
  // eslint-disable-next-line no-control-regex
  if (!n || n === '.' || n === '..' || /[\\/:*?"<>|\u0000-\u001f]/.test(n)) throw new Error(`${what} cannot be empty or have any of \\ / : * ? " < > | in it`);
  if (n.length > 200) throw new Error(`${what} is at most 200 characters`);
  return n;
}

/* ---- this computer ---- */

const win = process.platform === 'win32';
const pcErr = (e: unknown, what: string): Error => {
  const code = (e as NodeJS.ErrnoException | null)?.code;
  const why = code === 'ENOENT' ? 'it is not there' : code === 'EACCES' || code === 'EPERM' ? 'Windows does not allow it (no access, or the file is in use)'
    : code === 'EBUSY' ? 'it is in use' : code === 'ENOSPC' ? 'the disk is full' : code === 'EEXIST' ? 'it is there already' : code === 'ENOTEMPTY' ? 'the folder is not empty' : say(e);
  return new Error(`${what}: ${why}`);
};
const pc: Dev = {
  id: 'pc', shown: 'This computer',
  join: (dir, name) => np.join(dir, name),
  up: (path) => { const d = np.dirname(path); return d === path ? (win ? '' : null) : d; },
  base: (path) => np.basename(path) || path,
  async list(dir) {
    let names: import('node:fs').Dirent[];
    try { names = await fs.readdir(dir, { withFileTypes: true }); } catch (e) { throw pcErr(e, `${dir} cannot be listed`); }
    const out: Raw[] = [];
    // (a few at a time: a folder of thousands of files is not asked about all at once)
    for (let i = 0; i < names.length; i += 64) {
      await Promise.all(names.slice(i, i + 64).map(async (d) => {
        try {
          const s = await fs.stat(np.join(dir, d.name));
          out.push({ name: d.name, dir: s.isDirectory(), size: s.isDirectory() ? null : s.size, modified: s.mtimeMs });
        } catch {
          // (what cannot be asked about, a system file or a link to nowhere, is listed as it is named)
          out.push({ name: d.name, dir: d.isDirectory(), size: null, modified: null });
        }
      }));
    }
    return out;
  },
  async stat(path) {
    try { const s = await fs.stat(path); return { name: np.basename(path), dir: s.isDirectory(), size: s.isDirectory() ? null : s.size, modified: s.mtimeMs }; } catch { return null; }
  },
  async read(path) { try { return new Uint8Array(await fs.readFile(path)); } catch (e) { throw pcErr(e, `${path} cannot be read`); } },
  async write(path, bytes) { try { await fs.writeFile(path, bytes); } catch (e) { throw pcErr(e, `${path} cannot be written`); } },
  async mkdir(path) { try { await fs.mkdir(path); } catch (e) { throw pcErr(e, `The folder ${path} cannot be made`); } },
  async rename(from, to) { try { await fs.rename(from, to); } catch (e) { throw pcErr(e, `${from} cannot be renamed`); } },
  async remove(path, dir) { try { await fs.rm(path, { recursive: dir, force: false }); } catch (e) { throw pcErr(e, `${path} cannot be removed`); } },
};

/** the drives of this computer that are there (Windows); elsewhere the root */
async function drives(): Promise<FmStart[]> {
  if (!win) return [{ label: '/', place: { dev: 'pc', path: '/' }, kind: 'drive' }];
  const found = await Promise.all('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(async (l) => {
    const path = `${l}:\\`;
    const there = await Promise.race([fs.stat(path).then(() => true, () => false), new Promise<boolean>(r => setTimeout(() => r(false), 1500))]);
    return there ? path : null;
  }));
  return found.filter((p): p is string => p != null).map(path => ({ label: path.slice(0, 2), place: { dev: 'pc' as const, path }, kind: 'drive' as const }));
}

/* ---- the C64 Ultimate, over FTP ---- */

/** the address of the settings as FTP wants it: the host alone */
export const ftpHost = (s: ToolchainSettings): string => s.ultimateHost.trim().replace(/^[a-z]+:\/\//i, '').replace(/[:/].*$/, '');
/** the port of the device's FTP server; another one only for the tests, whose made device is not on port 21 */
export const ftpPort = (): number => { const n = Number(process.env.MIMIR_ULTIMATE_FTP_PORT); return Number.isInteger(n) && n > 0 && n < 65536 ? n : 21; };

function ultimate(deps: FilesDeps): Dev & { close(): void } {
  let client: FtpClient | null = null, key = '', opening: Promise<FtpClient> | null = null;
  const open = async (): Promise<{ c: FtpClient; fresh: boolean }> => {
    const s = deps.settings(), host = ftpHost(s), port = ftpPort();
    if (!host) throw new Told('No C64 Ultimate is set: give its address in Settings → Toolchain → C64 Ultimate, or let Mimir find it on the network', 'address');
    const k = `${host}\n${port}\n${s.ultimatePassword}`;
    if (client && client.alive && key === k) return { c: client, fresh: false };
    if (opening && key === k) return { c: await opening, fresh: true };
    client?.close();
    client = null; key = k;
    const mine = FtpClient.connect({ host, port, password: s.ultimatePassword, shown: `The C64 Ultimate at ${host}` });
    opening = mine;
    try { client = await mine; return { c: client, fresh: true }; } finally { if (opening === mine) opening = null; }
  };
  /** a call to the device; a connection the device closed meanwhile (five minutes of silence) is opened once more */
  const call = async <T>(fn: (c: FtpClient) => Promise<T>): Promise<T> => {
    const { c, fresh } = await open();
    try { return await fn(c); } catch (e) {
      if (fresh || !(e instanceof FtpError) || (e.kind !== 'unreachable' && e.kind !== 'timeout') || c.alive) throw e;
      return fn((await open()).c);
    }
  };
  const norm = (path: string): string => posix.normalize(`/${path}`).replace(/\/+$/, '') || '/';
  const dev: Dev & { close(): void } = {
    id: 'ult', shown: 'The C64 Ultimate',
    join: (dir, name) => norm(`${dir}/${name}`),
    up: (path) => (norm(path) === '/' ? null : posix.dirname(norm(path))),
    base: (path) => posix.basename(norm(path)) || '/',
    list: (dir) => call(async c => (await c.list(norm(dir))).map(e => ({ name: e.name, dir: e.dir, size: e.dir ? null : e.size, modified: e.modified }))),
    async stat(path) {
      const p = norm(path);
      if (p === '/') return { name: '/', dir: true, size: null, modified: null };
      const name = low(posix.basename(p));
      try { return (await dev.list(posix.dirname(p))).find(e => low(e.name) === name) ?? null; } catch (e) { if (e instanceof Told || (e instanceof FtpError && e.kind !== 'refused')) throw e; return null; }
    },
    read: (path) => call(c => c.read(norm(path))),
    write: (path, bytes) => call(c => c.write(norm(path), bytes)),
    mkdir: (path) => call(c => c.mkdir(norm(path))),
    rename: (from, to) => call(c => c.rename(norm(from), norm(to))),
    async remove(path, dir) {
      const p = norm(path);
      if (!dir) { await call(c => c.remove(p)); return; }
      for (const e of await dev.list(p)) await dev.remove(dev.join(p, e.name), e.dir);
      await call(c => c.rmdir(p));
    },
    close() { client?.close(); client = null; },
  };
  return dev;
}

/* ---- the manager ---- */

export interface Files { call(req: FmRequest, from?: WebContents): Promise<FmResult>; close(): void }

export function createFiles(deps: FilesDeps): Files {
  const ult = ultimate(deps);
  const devOf = (p: FmPlace): Dev => (p.dev === 'ult' ? ult : pc);
  const stopped = new Set<number>();
  /** one change at a time: a file read, changed and written again is not changed by another request in between */
  let turn: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(fn: () => Promise<T>): Promise<T> => { const p = turn.then(fn, fn); turn = p.catch(() => undefined); return p; };

  /** Open in Mimir on a file of this computer (`mimir`): a project file's folder is allowed (the project opens by its
   *  path); a source or a text file is looked for in an Assembler project, the folder of a project file whose project is
   *  one (`asm` set), in the file's folder and up to ASM_UP above it. The first folder with a project file decides: an
   *  Assembler project's is allowed and answered; a re-assembler project's in the file's own folder is said (the
   *  Assembler would take that project file for its own); else a source's folder is allowed, to become an Assembler
   *  project, and a text file has none */
  const openedInMimir = async (p: string): Promise<FmResult> => {
    if (!np.isAbsolute(p)) return { ok: false, error: `Not a path of this computer: ${p}` };
    const path = np.resolve(p), s = await pc.stat(path);
    if (!s || s.dir) return { ok: false, error: `${path} is not a file that is there` };
    const name = np.basename(path), here = np.dirname(path);
    if (opensAsProject(name)) { deps.allow?.(here); return { ok: true, path }; }
    if (!ASM_TEXT.test(name)) return { ok: false, error: `${name} is not a project, a source or a text file` };
    for (let dir = here, up = 0; up <= ASM_UP; up++) {
      const names = await fs.readdir(dir).catch(() => [] as string[]);
      const file = projectFileIn(np.basename(dir), names);
      if (file) {
        const j = await fs.readFile(np.join(dir, file), 'utf8').then(t => JSON.parse(t) as { asm?: unknown; tracker?: unknown; name?: unknown }, () => null);
        if (j && j.asm && typeof j.asm === 'object') { deps.allow?.(dir); return { ok: true, path, asm: { dir, file: np.join(dir, file) } }; }
        if (dir === here) return { ok: false, error: `${name} is in the folder of the project ${typeof j?.name === 'string' && j.name ? j.name : file} (${file}), which is a project of ${j?.tracker ? 'SidTracker' : 'the re-assembler'}, not of the Assembler: open that project (Open in Mimir on ${file}), or put ${name} in a folder of its own to open it in the Assembler` };
        break;
      }
      const above = np.dirname(dir);
      if (above === dir) break;
      dir = above;
    }
    if (!ASM_SOURCE.test(name)) return { ok: true, path };
    deps.allow?.(here);
    return { ok: true, path, asm: { dir: here, file: null } };
  };

  /** a place as it is used: a path this side made, not one with `..` in it */
  const at = (p: FmPlace): FmPlace => {
    if (p.dev === 'ult') {
      if (!p.path.startsWith('/')) throw new Error(`Not a folder of the C64 Ultimate: ${p.path}`);
      return { dev: 'ult', path: posix.normalize(p.path).replace(/(.)\/+$/, '$1'), ...(p.inside ? { inside: true } : {}), ...subOf(p) };
    }
    if (p.path === '' && !p.inside) return { dev: 'pc', path: win ? '' : '/' };
    if (!np.isAbsolute(p.path)) throw new Error(`Not a folder of this computer: ${p.path}`);
    return { dev: 'pc', path: np.resolve(p.path), ...(p.inside ? { inside: true } : {}), ...subOf(p) };
  };
  const subOf = (p: FmPlace): { sub?: string[] } => (p.inside && p.sub?.length ? { sub: [...p.sub] } : {});
  /** the same file that holds C64 files (whatever directory of it) */
  const sameFile = (a: FmPlace, b: FmPlace): boolean => a.dev === b.dev && !!a.inside && !!b.inside && low(a.path) === low(b.path);
  const samePlace = (a: FmPlace, b: FmPlace): boolean => a.dev === b.dev && !!a.inside === !!b.inside && low(a.path) === low(b.path) && (a.sub ?? []).join('/') === (b.sub ?? []).join('/');

  interface Held {
    dev: Dev; bytes: Uint8Array; kind: ContainerKind; list: ContainerList; name: string;
    /** the sub-directory the place is in: the track it starts at (0: the disk's own directory), and the names down to it */
    dir: number; trail: string[];
  }
  /** a sub-directory's id: the track it starts at, and its name's bytes */
  const subId = (i: { dir?: { track: number }; raw: Uint8Array }): string => `${i.dir?.track ?? 0}:${hex(i.raw)}`;
  /** a file that holds C64 files, read whole: what the place's directory of it has */
  async function hold(p: FmPlace): Promise<Held> {
    const dev = devOf(p), name = dev.base(p.path);
    const s = await dev.stat(p.path);
    if (!s || s.dir) throw new Error(`${name} is not there any more`);
    if ((s.size ?? 0) > HOLD_MAX) throw new Error(`${name} is ${Math.round((s.size ?? 0) / 1048576)} MB: too large to be a disk or a tape image`);
    const bytes = await dev.read(p.path);
    const kind = containerKindOf(bytes) ?? null;
    if (!kind) throw new Error(`${name} is none of the kinds Mimir goes into (${Object.values(CONTAINER_KINDS).map(k => k.label).join(', ')}): its ${bytes.length} bytes are not one of them`);
    let list: ContainerList, dir = 0;
    const trail: string[] = [];
    try { list = containerList(bytes, kind); } catch (e) { throw new Error(`${name} cannot be read as ${CONTAINER_KINDS[kind].what}: ${say(e)}`); }
    for (const id of p.sub ?? []) {
      const item = list.items.find(i => i.dir && subId(i) === id);
      if (!item?.dir) throw new Error(`${name}: the sub-directory ${trail.length ? `in ${trail.join(' / ')} ` : ''}is not there any more (or has another name now): go up and into it again`);
      dir = item.dir.track; trail.push(item.name);
      list = containerList(bytes, kind, dir);
    }
    return { dev, bytes, kind, list, name, dir, trail };
  }
  /** an entry's id inside such a file: its place and its name's bytes */
  const idOf = (i: { id: number; raw: Uint8Array }): string => `${i.id}:${hex(i.raw)}`;
  /** the places the ids name; refused when the file is not as it was listed */
  function placesOf(list: ContainerList, ids: readonly string[], name: string): number[] {
    return ids.map((id) => {
      const n = Number.parseInt(id, 10), item = list.items[n];
      if (!item || idOf(item) !== id) throw new Error(`${name} has changed since it was listed: it is listed again`);
      return n;
    });
  }

  function crumbsOf(p: FmPlace, trail: readonly string[] = []): FmListing['crumbs'] {
    const dev = devOf(p), out: FmListing['crumbs'] = [];
    for (let path: string | null = p.path, first = true; path != null && path !== ''; path = dev.up(path), first = false) {
      const isRoot = dev.up(path) == null || dev.up(path) === '';
      out.unshift({ name: p.dev === 'ult' && path === '/' ? 'C64 Ultimate' : isRoot ? path.replace(/[\\/]+$/, '') || path : dev.base(path), place: { dev: p.dev, path, ...(first && p.inside ? { inside: true } : {}) } });
    }
    if (p.dev === 'pc' && win) out.unshift({ name: 'This PC', place: { dev: 'pc', path: '' } });
    (p.sub ?? []).forEach((_id, k) => out.push({ name: trail[k] ?? '?', place: { dev: p.dev, path: p.path, inside: true, sub: p.sub!.slice(0, k + 1) } }));
    return out;
  }

  function entriesOf(list: ContainerList): FmEntry[] {
    return list.items.map(i => ({
      id: idOf(i), name: i.name, kind: 'c64' as const, size: i.size, modified: null, type: i.type, blocks: i.blocks, locked: i.locked, closed: i.closed,
      load: i.load, raw: i.raw, readable: i.readable, ...(i.formattable ? { formattable: true } : {}), ...(i.note ? { note: i.note } : {}), ...(i.dir ? { sub: subId(i) } : {}),
    }));
  }
  /** the directory's listing switches to the lower case characters (a $0e in it): its art is drawn with those */
  const lowerOf = (h: { kind: ContainerKind; bytes: Uint8Array }): boolean => {
    if (h.kind !== 'd64' && h.kind !== 'g64') return false;
    try { return directoryScreen(h.bytes).lower; } catch { return false; }
  };
  const insideOf = (h: { kind: ContainerKind; list: ContainerList; bytes: Uint8Array }): NonNullable<FmListing['inside']> => ({
    kind: h.kind, what: h.list.what, title: h.list.title, id: h.list.id, free: h.list.free, blocks: h.list.blocks, writable: h.list.writable, why: h.list.why, directory: h.list.directory,
    ...(h.list.dirs ? { dirs: h.list.dirs } : {}), ...(h.list.sub ? { sub: h.list.sub } : {}), ...(lowerOf(h) ? { lower: true } : {}),
  });
  /** the place above one inside a file: the directory the sub-directory is in, else the folder the file is in */
  const above = (p: FmPlace): FmPlace | null => {
    if (p.sub?.length) return { dev: p.dev, path: p.path, inside: true, ...(p.sub.length > 1 ? { sub: p.sub.slice(0, -1) } : {}) };
    const up = devOf(p).up(p.path);
    return up == null ? null : { dev: p.dev, path: up };
  };
  /** what a held file's directory lists as: `bytes`, the file as it is after a change */
  const heldListing = (p: FmPlace, h: Held, bytes?: Uint8Array): FmListing => {
    const list = bytes ? containerList(bytes, h.kind, h.dir) : h.list;
    return { place: p, crumbs: crumbsOf(p, h.trail), parent: above(p), entries: entriesOf(list), inside: insideOf({ kind: h.kind, list, bytes: bytes ?? h.bytes }) };
  };

  async function listing(place: FmPlace): Promise<FmListing> {
    const p = at(place), dev = devOf(p);
    const parent = (): FmPlace | null => { const up = dev.up(p.path); return up == null ? null : { dev: p.dev, path: up }; };
    if (p.inside) return heldListing(p, await hold(p));
    if (p.dev === 'pc' && p.path === '') {
      return { place: p, crumbs: crumbsOf(p), parent: null, entries: (await drives()).map(d => ({ id: d.place.path, name: d.label, kind: 'dir' as const, size: null, modified: null })) };
    }
    const raws = await dev.list(p.path);
    raws.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
    const entries: FmEntry[] = raws.map((r) => {
      const holds = !r.dir && (r.size ?? 0) <= HOLD_MAX ? containerKindOfName(r.name) : null;
      return { id: r.name, name: r.name, kind: r.dir ? 'dir' as const : 'file' as const, size: r.size, modified: r.modified, ...(holds ? { holds } : {}) };
    });
    const out: FmListing = { place: p, crumbs: crumbsOf(p), parent: parent(), entries };
    if (p.dev === 'pc') {
      try { const s = await fs.statfs(p.path); out.free = Number(s.bavail) * Number(s.bsize); out.total = Number(s.blocks) * Number(s.bsize); } catch { /* not said */ }
    }
    return out;
  }

  /** the path of an entry of a folder */
  const pathOf = (p: FmPlace, id: string): string => {
    if (p.dev === 'pc' && p.path === '') { if (!/^[A-Za-z]:\\$/.test(id)) throw new Error(`Not a drive: ${id}`); return id; }
    return devOf(p).join(p.path, nameOk(id, 'A file\'s name'));
  };

  interface Job { tell: (name: string, done: number, total: number) => void; check: () => void; did: string[]; not: string[] }
  function jobOf(job: number | undefined, from?: WebContents): Job {
    return {
      did: [], not: [],
      tell: (name, done, total) => {
        if (job == null || !from) return;
        const e: FmProgress = { job, name, done, total };
        try { if (!from.isDestroyed()) from.send(CHANNELS.filesProgress, e); } catch { /* the window is gone */ }
      },
      check: () => { if (job != null && stopped.has(job)) throw new Stopped(); },
    };
  }

  /** a file or a folder copied into a folder; true: all of it went */
  async function copyOne(src: Dev, from: string, raw: Raw, dst: Dev, toDir: string, as: string, there: Map<string, Raw>, over: 'yes' | 'skip', j: Job): Promise<boolean> {
    j.check();
    const to = dst.join(toDir, as), old = there.get(low(as));
    if (raw.dir) {
      if (old && !old.dir) { j.not.push(`${as}: a file of that name is in the way`); return false; }
      if (!old) await dst.mkdir(to);
      const inner = new Map((old ? await dst.list(to) : []).map(r => [low(r.name), r] as const));
      let all = true;
      for (const r of await src.list(from)) {
        try { if (!await copyOne(src, src.join(from, r.name), r, dst, to, r.name, inner, over, j)) all = false; } catch (e) {
          if (e instanceof Stopped || e instanceof Told) throw e;
          j.not.push(`${r.name}: ${say(e)}`); all = false;
        }
      }
      return all;
    }
    if (old?.dir) { j.not.push(`${as}: a folder of that name is in the way`); return false; }
    if (old && over === 'skip') { j.not.push(`${as} is there already`); return false; }
    if ((raw.size ?? 0) > FILE_MAX) { j.not.push(`${as}: larger than ${FILE_MAX / 1048576} MB`); return false; }
    if (src.id === 'pc' && dst.id === 'pc') {
      try { await fs.copyFile(from, to); } catch (e) { throw pcErr(e, `${as} cannot be copied`); }
    } else {
      const bytes = await src.read(from);
      // (whether the device writes over a file that is there is not known: it is taken away first)
      if (old && dst.id === 'ult') await dst.remove(to, false).catch(() => undefined);
      await dst.write(to, bytes);
    }
    j.did.push(as);
    return true;
  }

  /** A folder as a 1581's sub-directory: its files as C64 files and the folders in it, each read. `lost`: what does not
   *  go in (a disk image, a file that cannot be read); `said`: names that were cut. Refused in words before it is read
   *  when it is more than a disk holds. */
  async function folderAsDir(src: Dev, path: string, name: string, j: Job, lost: string[], said: string[], left = { bytes: D81_BYTES, dirs: 26 }): Promise<C64File> {
    const chars = [...name], files: C64File[] = [];
    if (chars.length > 16) said.push(`${name}: its name is longer than a C64 file's 16 characters and was cut to "${chars.slice(0, 16).join('')}"`);
    const raws = await src.list(path);
    if (raws.length > 296) throw new Error(`${name} has ${raws.length} files and folders: a 1581's directory has room for 296`);
    left.bytes -= raws.reduce((n, r) => n + (r.size ?? 0), 0);
    if (left.bytes < 0 || --left.dirs < 0) throw new Error(`${name} has more in it than a 1581 disk holds`);
    raws.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
    for (const r of raws) {
      j.check();
      const kind = r.dir ? null : containerKindOfName(r.name);
      if (kind) { lost.push(`${name} / ${r.name} is itself ${CONTAINER_KINDS[kind].what}: go into it and copy its files`); continue; }
      const at = src.join(path, r.name);
      if (r.dir) { files.push(await folderAsDir(src, at, r.name, j, lost, said, left)); continue; }
      const f = c64FileOfHost(r.name, await src.read(at));
      if (f.cut) said.push(`${name} / ${r.name}: its name is longer than a C64 file's 16 characters and was cut to "${f.name}"`);
      files.push(f);
    }
    // (two names that are one on the disk: the second gets _copy)
    const dir: C64Dir = { files: containerCopies({ kind: 'd81', items: [] }, files) };
    return { name: chars.slice(0, 16).join(''), type: 'CBM', data: new Uint8Array(0), dir };
  }

  /** A sub-directory written as a folder, with all in it (into one that is there, when `old`); true: all of it went. A
   *  line drawn in its directory has no file behind it and is left out. */
  async function dirAsFolder(d: C64Dir, dst: Dev, path: string, how: 'plain' | 'pc64', old: boolean, j: Job, shown: string): Promise<boolean> {
    if (!old) await dst.mkdir(path);
    const there = new Map((old ? await dst.list(path) : []).map(r => [low(r.name), r] as const)), taken = new Set<string>();
    let all = true;
    for (const f of d.files) {
      if (f.row) continue;
      j.check();
      const name = hostFileName(f, how, taken), was = there.get(low(name)), to = dst.join(path, name);
      if (was && was.dir !== !!f.dir) { j.not.push(`${shown} / ${name}: a ${was.dir ? 'folder' : 'file'} of that name is in the way`); all = false; continue; }
      try {
        if (f.dir) { if (!await dirAsFolder(f.dir, dst, to, how, !!was, j, `${shown} / ${name}`)) all = false; continue; }
        if (was && dst.id === 'ult') await dst.remove(to, false).catch(() => undefined);
        await dst.write(to, hostFileBytes(f, how));
      } catch (e) { if (e instanceof Told || e instanceof Stopped) throw e; j.not.push(`${shown} / ${name}: ${say(e)}`); all = false; }
    }
    return all;
  }

  async function copy(req: Extract<FmRequest, { op: 'copy' }>, sender?: WebContents): Promise<FmResult> {
    const from = at(req.from), to = at(req.to), how = req.as ?? 'plain', over = req.over ?? 'ask', move = !!req.move;
    if (samePlace(from, to)) return { ok: false, error: `Both sides show the same place: ${move ? 'nothing to move' : 'a copy needs another place to go to'}` };
    if (from.dev === 'pc' && from.path === '' && !from.inside) return { ok: false, error: 'A whole drive is not copied: go into it and choose what to copy' };
    if (to.dev === 'pc' && to.path === '' && !to.inside) return { ok: false, error: 'Go into a drive first: files cannot be put among the drives' };
    const src = devOf(from), dst = devOf(to), j = jobOf(req.job, sender), total = req.ids.length;
    const verb = move ? 'moved' : 'copied';

    /* what is to go: C64 files out of a file that holds them, or files and folders of a folder */
    const srcHold = from.inside ? await hold(from) : null;
    const srcPlaces = srcHold ? placesOf(srcHold.list, req.ids, srcHold.name) : [];

    if (to.inside) {
      /* into a file that holds C64 files */
      const h = await hold(to), label = CONTAINER_KINDS[h.kind].label;
      if (!h.list.writable) return { ok: false, error: `${h.name}: ${h.list.why ?? 'it cannot be changed'}` };
      /* (`whole`: all of it was read, so it may be taken away once it has arrived) */
      let files: { f: C64File; from: string | number; whole: boolean }[] = [];
      for (let i = 0; i < req.ids.length; i++) {
        j.check();
        if (srcHold) {
          const n = srcPlaces[i], item = srcHold.list.items[n];
          j.tell(item.name, i, total);
          if (item.dir && sameFile(from, to) && [...(from.sub ?? []), subId(item)].every((id, k) => to.sub?.[k] === id)) { j.not.push(`"${item.name}": a sub-directory cannot go into itself`); continue; }
          try {
            const got = containerTake(srcHold.bytes, srcHold.kind, n, srcHold.dir);
            j.not.push(...got.lost);
            if (move && item.geos) j.not.push(`"${item.name}" is copied, and left where it was: ${item.note}`);
            files.push({ f: got.file, from: n, whole: !got.lost.length && !item.geos });
          } catch (e) { j.not.push(say(e)); }
          continue;
        }
        const path = pathOf(from, req.ids[i]), s = await src.stat(path), name = req.ids[i];
        j.tell(name, i, total);
        if (!s) { j.not.push(`${name} is not there any more`); continue; }
        if (s.dir) {
          if (h.kind !== 'd81') { j.not.push(`${name} is a folder: a ${label} has none`); continue; }
          const lost: string[] = [], said: string[] = [];
          try { files.push({ f: await folderAsDir(src, path, name, j, lost, said), from: path, whole: !lost.length }); } catch (e) { if (e instanceof Told || e instanceof Stopped) throw e; j.not.push(say(e)); }
          j.not.push(...said, ...lost);
          continue;
        }
        if (containerKindOfName(name)) { j.not.push(`${name} is itself ${CONTAINER_KINDS[containerKindOfName(name)!].what}: go into it and copy its files`); continue; }
        if ((s.size ?? 0) > HOLD_MAX) { j.not.push(`${name}: too large for a ${label}`); continue; }
        try {
          const f = c64FileOfHost(name, await src.read(path));
          files.push({ f, from: path, whole: true });
          if (f.cut) j.not.push(`${name}: its name is longer than a C64 file's 16 characters and was cut to "${f.name}"`);
        } catch (e) { if (e instanceof Told) throw e; j.not.push(`${name}: ${say(e)}`); }
      }
      if (over === 'copy') { const as = containerCopies(h.list, files.map(x => x.f)); files = files.map((x, i) => ({ ...x, f: as[i] })); }
      const clash = files.filter(x => containerSame(h.list, x.f).length > 0);
      if (clash.length && over === 'ask') return { ok: true, exists: clash.map(x => containerSame(h.list, x.f)[0].name) };
      const go = over === 'skip' ? files.filter(x => !clash.includes(x)) : files;
      if (over === 'skip') for (const x of clash) j.not.push(`"${containerSame(h.list, x.f)[0].name}" is there already`);
      j.check();
      const ch = containerAdd(h.bytes, h.kind, go.map(x => x.f), over === 'yes', h.dir);
      if (ch.did.length) await h.dev.write(to.path, ch.bytes);
      j.did.push(...ch.did); j.not.push(...ch.not);
      let after = ch.bytes;
      const got = ch.did.length ? containerList(ch.bytes, h.kind, h.dir) : h.list;
      const copies = go.filter(x => x.f.copyOf != null && containerSame(got, x.f).length > 0).length;
      if (move && ch.did.length) {
        /* what went in, read back and compared: only that is taken away where it came from */
        const went = go.filter(x => x.whole && containerSame(got, { name: x.f.name, raw: x.f.raw }).some((item) => { try { return sameC64File(x.f, containerTake(ch.bytes, h.kind, item.id, h.dir).file); } catch { return false; } }));
        for (const x of go) if (x.f.dir && !x.whole && containerSame(got, x.f).length) j.not.push(`"${x.f.name}": not all of it went, so it is left where it was`);
        // (two directories of one disk image: taken out of the bytes that have what went in, which are then the file's)
        const one = !!srcHold && sameFile(from, to), left = await takeAway(went.map(x => x.from), one ? ch.bytes : undefined, new Set(went.filter(x => x.f.dir).map(x => x.from)));
        if (one && left) after = left;
      }
      j.tell('', total, total);
      return { ok: true, did: j.did, not: j.not, copies, listing: heldListing(to, h, after) };
    }

    /* into a folder */
    const there = new Map((await dst.list(to.path)).map(r => [low(r.name), r] as const));
    if (srcHold) {
      const taken = new Set<string>(), out: { n: number; name: string; item: ContainerList['items'][number]; copy?: boolean }[] = [];
      for (const n of srcPlaces) {
        const item = srcHold.list.items[n];
        if (!item.dir && !item.readable) { j.not.push(`"${item.name}" cannot be read${item.note ? `: ${item.note}` : ''}`); continue; }
        out.push({ n, item, name: hostFileName(item, how, taken) });
      }
      let copies = 0;
      if (over === 'copy') {
        const used = new Set([...there.keys(), ...out.map(o => low(o.name))]);
        for (const o of out) if (there.has(low(o.name))) { o.name = hostCopyName(o.name, used, !!o.item.dir); o.copy = true; }
      }
      const clash = out.filter(o => there.has(low(o.name)));
      if (clash.length && over === 'ask') return { ok: true, exists: clash.map(o => o.name) };
      const went: number[] = [];
      for (let i = 0; i < out.length; i++) {
        const o = out[i];
        j.check(); j.tell(o.name, i, out.length);
        const old = there.get(low(o.name));
        if (old && old.dir !== !!o.item.dir) { j.not.push(`${o.name}: a ${old.dir ? 'folder' : 'file'} of that name is in the way`); continue; }
        if (old && over === 'skip') { j.not.push(`${o.name} is there already`); continue; }
        try {
          const path = dst.join(to.path, o.name);
          if (o.item.dir) {
            const got = containerTake(srcHold.bytes, srcHold.kind, o.n, srcHold.dir);
            j.not.push(...got.lost);
            // (what is drawn in its directory would be gone with a move: a folder has no place for it)
            const lines = move ? linesIn(got.file.dir!) : 0;
            if (lines) j.not.push(`"${o.item.name}": ${lines} line${lines === 1 ? '' : 's'} drawn in its directory ${lines === 1 ? 'has' : 'have'} no file to be in a folder`);
            const all = await dirAsFolder(got.file.dir!, dst, path, how, !!old, j, o.item.name) && !got.lost.length && !lines;
            if (all) went.push(o.n); else if (move) j.not.push(`"${o.item.name}": not all of it went, so it is left where it was`);
            j.did.push(`${o.item.name} ${all ? verb : 'copied'} as the folder ${o.name}`);
            if (o.copy) copies++;
            continue;
          }
          const f = containerRead(srcHold.bytes, srcHold.kind, o.n, srcHold.dir), bytes = hostFileBytes(f, how);
          if (old && dst.id === 'ult') await dst.remove(path, false).catch(() => undefined);
          await dst.write(path, bytes);
          const stays = move && o.item.geos;
          if (stays) j.not.push(`"${o.item.name}" is copied, and left where it was: ${o.item.note}`); else went.push(o.n);
          j.did.push(`${o.item.name} ${stays ? 'copied' : verb} as ${o.name}`); if (o.copy) copies++;
        } catch (e) { if (e instanceof Told || e instanceof Stopped) throw e; j.not.push(`"${o.item.name}": ${say(e)}`); }
      }
      if (move) await takeAway(went);
      j.tell('', out.length, out.length);
      return { ok: true, did: j.did, not: j.not, copies };
    }
    /* (`as`: the name it gets there: its own, or a copy's when that is there already) */
    const raws: { id: string; as: string; path: string; raw: Raw }[] = [];
    for (const id of req.ids) {
      const path = pathOf(from, id), raw = await src.stat(path);
      if (!raw) { j.not.push(`${id} is not there any more`); continue; }
      if (raw.dir && src.id === dst.id && (low(to.path) === low(path) || low(to.path).startsWith(low(path) + (src.id === 'pc' ? np.sep : '/')))) { j.not.push(`${id}: a folder cannot go into itself`); continue; }
      raws.push({ id, as: id, path, raw: { ...raw, name: id } });
    }
    let copies = 0;
    if (over === 'copy') {
      const used = new Set([...there.keys(), ...raws.map(r => low(r.id))]);
      for (const r of raws) if (there.has(low(r.id))) r.as = hostCopyName(r.id, used, r.raw.dir);
    }
    const clash = raws.filter(r => there.has(low(r.as)));
    if (clash.length && over === 'ask') return { ok: true, exists: clash.map(r => r.id) };
    for (let i = 0; i < raws.length; i++) {
      const r = raws[i], old = there.get(low(r.as)), done = r.as === r.id ? verb : `${verb} as ${r.as}`;
      j.check(); j.tell(r.id, i, raws.length);
      try {
        const before = j.did.length;
        /* a move within one file system is a new name, where nothing is in the way */
        if (move && src.id === dst.id && !old) {
          try { await src.rename(r.path, dst.join(to.path, r.as)); j.did.push(`${r.id} ${done}`); if (r.as !== r.id) copies++; continue; } catch (e) { if (src.id !== 'pc') throw e; /* another drive: copied and removed */ }
        }
        const all = await copyOne(src, r.path, r.raw, dst, to.path, r.as, there, over === 'skip' ? 'skip' : 'yes', j);
        if (r.raw.dir) { j.did.length = before; if (all) j.did.push(`${r.id} ${done} (a folder)`); else j.not.push(`${r.id}: not all of the folder went${move ? ', so it is left where it was' : ''}`); }
        else if (all) j.did[j.did.length - 1] = `${r.id} ${done}`;
        if (all && r.as !== r.id) copies++;
        if (move && all) await src.remove(r.path, r.raw.dir);
      } catch (e) { if (e instanceof Told || e instanceof Stopped) throw e; j.not.push(`${r.id}: ${say(e)}`); }
    }
    j.tell('', raws.length, raws.length);
    return { ok: true, did: j.did, not: j.not, copies };

    /** what was moved, taken away where it came from (`bytes`: the file it came from as it is now, when that is the
     *  file it went into); the file's bytes after it, where it is a file that holds C64 files */
    async function takeAway(what: (string | number)[], bytes?: Uint8Array, folders: ReadonlySet<string | number> = new Set()): Promise<Uint8Array | undefined> {
      if (!what.length) return undefined;
      if (srcHold) {
        try {
          const ch = containerRemove(bytes ?? srcHold.bytes, srcHold.kind, what as number[], srcHold.dir);
          if (ch.did.length) await srcHold.dev.write(from.path, ch.bytes);
          j.not.push(...ch.not);
          return ch.bytes;
        } catch (e) { j.not.push(`Copied, but not taken out of ${srcHold.name}: ${say(e)}`); }
        return undefined;
      }
      for (const path of what as string[]) {
        try { await src.remove(path, folders.has(path)); } catch (e) { j.not.push(`Copied, but ${src.base(path)} is left where it was: ${say(e)}`); }
      }
      return undefined;
    }
  }

  async function remove(req: Extract<FmRequest, { op: 'delete' }>, sender?: WebContents): Promise<FmResult> {
    const p = at(req.at), dev = devOf(p), j = jobOf(req.job, sender);
    if (p.inside) {
      const h = await hold(p);
      if (!h.list.writable) return { ok: false, error: `${h.name}: ${h.list.why ?? 'it cannot be changed'}` };
      const ch = containerRemove(h.bytes, h.kind, placesOf(h.list, req.ids, h.name), h.dir);
      if (ch.did.length) await dev.write(p.path, ch.bytes);
      return { ok: true, did: ch.did, not: ch.not };
    }
    if (p.dev === 'pc' && p.path === '') return { ok: false, error: 'A drive is not removed' };
    for (let i = 0; i < req.ids.length; i++) {
      const id = req.ids[i], path = pathOf(p, id);
      j.check(); j.tell(id, i, req.ids.length);
      try {
        if (p.dev === 'pc') {
          try { await deps.trash(path); j.did.push(`${id} to the Recycle Bin`); } catch (e) { throw new Error(`it did not go to the Recycle Bin (${say(e)})`); }
        } else {
          const s = await dev.stat(path);
          if (!s) throw new Error('it is not there any more');
          await dev.remove(path, s.dir);
          j.did.push(`${id} removed`);
        }
      } catch (e) { if (e instanceof Told || e instanceof Stopped) throw e; j.not.push(`${id}: ${say(e)}`); }
    }
    j.tell('', req.ids.length, req.ids.length);
    return { ok: true, did: j.did, not: j.not };
  }

  /** a program read for a Pack or an Unpack: the name it is shown with, the file, and its name as a file of this computer */
  interface Got { shown: string; f: C64File; host: string }
  /** The programs among `ids` in the place `from` (`srcHold`: the file that holds them, when they are inside one), each
   *  read; what is no program is said in `report`. */
  async function programsOf(from: FmPlace, srcHold: Held | null, ids: readonly string[], op: 'pack' | 'unpack', report: FmReport[]): Promise<Got[]> {
    const src = devOf(from), got: Got[] = [];
    const places = srcHold ? placesOf(srcHold.list, ids, srcHold.name) : [];
    for (let i = 0; i < ids.length; i++) {
      let shown = ids[i];
      try {
        let f: C64File, host: string;
        if (srcHold) {
          const item = srcHold.list.items[places[i]];
          shown = item.name;
          if (item.dir) { report.push({ name: shown, text: 'a sub-directory: go into it and choose its programs' }); continue; }
          if (item.type !== 'PRG') { report.push({ name: shown, text: `a ${item.type} file: only a program (PRG) is ${op}ed` }); continue; }
          f = containerRead(srcHold.bytes, srcHold.kind, places[i], srcHold.dir);
          host = hostFileName(item);
        } else {
          const path = pathOf(from, shown), s = await src.stat(path);
          if (!s) { report.push({ name: shown, text: 'it is not there any more' }); continue; }
          if (s.dir) { report.push({ name: shown, text: `a folder: go into it and choose its programs` }); continue; }
          if (!/\.(prg|p\d\d)$/i.test(shown)) { report.push({ name: shown, text: `not a .prg or .p00 file: a C64 program, its load address first, is what is ${op}ed` }); continue; }
          if ((s.size ?? 0) > PRG_MAX + 26) { report.push({ name: shown, text: `${s.size} bytes: more than a C64's memory holds, so not a program` }); continue; }
          f = c64FileOfHost(shown, await src.read(path));
          host = f.raw ? hostFileName({ name: f.name, type: 'PRG' }) : shown;
        }
        if (f.type !== 'PRG') { report.push({ name: shown, text: `a ${f.type} file: only a program (PRG) is ${op}ed` }); continue; }
        if (f.data.length < 3 || f.data.length > PRG_MAX) { report.push({ name: shown, text: f.data.length < 3 ? 'it has no bytes after its load address' : 'more bytes than a C64\'s memory holds' }); continue; }
        got.push({ shown, f, host });
      } catch (e) { if (e instanceof Told) throw e; report.push({ name: shown, text: say(e) }); }
    }
    return got;
  }

  /** Programs packed with Brokkr, or packed ones unpacked with Sindri: each read where it lies, and what comes of it
   *  written in `to` under a name of its own (in a folder game-brokkr.prg and game-unpacked.prg; inside a file that
   *  holds C64 files the name with .BRK or .UNP after it). With `one`, Pack makes a single file of all the programs,
   *  each where it loads, under the first one's name. What each file came to is in the answer's `report`. */
  async function make(req: Extract<FmRequest, { op: 'pack' | 'unpack' }>, sender?: WebContents): Promise<FmResult> {
    const from = at(req.at), to = at(req.to), over = req.over ?? 'ask';
    const pack = req.op === 'pack' ? deps.pack : undefined, unpack = req.op === 'unpack' ? deps.unpack : undefined;
    if (!pack && !unpack) return { ok: false, error: req.op === 'pack' ? 'Brokkr is not there to pack with' : 'Sindri is not there to unpack with' };
    if (to.dev === 'pc' && to.path === '' && !to.inside) return { ok: false, error: 'Go into a drive first: files cannot be put among the drives' };
    const dst = devOf(to), j = jobOf(req.job, sender), report: FmReport[] = [];
    const srcHold = from.inside ? await hold(from) : null;
    const dstHold = to.inside ? await hold(to) : null;
    if (dstHold && !dstHold.list.writable) return { ok: false, error: `${dstHold.name}: ${dstHold.list.why ?? 'it cannot be changed'}` };

    /* the programs asked for, each with the name of what is written of it */
    interface In extends Got { out: string; c64: { name: string; raw?: Uint8Array } }
    const ins: In[] = [], outs = new Map<string, string>(), one = req.op === 'pack' && !!req.one;
    for (const g of await programsOf(from, srcHold, req.ids, req.op, report)) {
      const out = pack ? filePackedName(g.host) : fileUnpackedName(g.host), c64 = (pack ? c64PackedName : c64UnpackedName)({ name: g.f.name, raw: g.f.raw });
      const key = low(dstHold ? c64.name : out), same = outs.get(key);
      if (same != null && !one) { report.push({ name: g.shown, text: `it would be written as ${dstHold ? c64.name.toUpperCase() : out}, as ${same} is: ${req.op} it on its own, or give one of them another name first` }); continue; }
      outs.set(key, g.shown);
      ins.push({ ...g, out, c64 });
    }

    /* all of them into one file: a single piece of work, with the first one's name */
    const joined = one && ins.length > 1 ? ins : null;
    const work: In[] = joined ? [{ ...joined[0], shown: joined.length > 4 ? `${joined.slice(0, 3).map(x => x.shown).join(' + ')} + ${joined.length - 3} more` : joined.map(x => x.shown).join(' + ') }] : [...ins];
    /* a name of the user's own, for the one file written */
    const typed = req.name?.trim();
    if (typed && work.length > 1) return { ok: false, error: `A name of its own is for one file: ${work.length} would be written` };
    if (typed && work.length === 1) {
      const own = fileOwnName(typed, !!dstHold);
      if ('error' in own) return { ok: false, error: own.error };
      work[0] = { ...work[0], out: own.name, c64: { name: own.name } };
    }

    /* names that are there already: asked about before anything is packed */
    const there = dstHold ? null : new Map((await dst.list(to.path)).map(r => [low(r.name), r] as const));
    const inWay = (x: In): string | null => (dstHold ? containerSame(dstHold.list, x.c64)[0]?.name ?? null : there!.get(low(x.out))?.name ?? null);
    const clash = work.filter(x => inWay(x) != null);
    if (clash.length && over === 'ask') return { ok: true, exists: clash.map(x => inWay(x)!) };
    const todo = work.filter((x) => {
      if (!dstHold && there!.get(low(x.out))?.dir) { report.push({ name: x.shown, text: `${x.out}: a folder of that name is in the way` }); return false; }
      if (over === 'skip' && clash.includes(x)) { report.push({ name: x.shown, text: `${inWay(x)} is there already` }); return false; }
      return true;
    });

    let bytes = dstHold?.bytes, wrote = 0, made: string | undefined;
    // (Sindri has the disk the file is on in its drive: a program that goes on loading finds its files)
    const disk = srcHold && (srcHold.kind === 'd64' || srcHold.kind === 'g64') ? srcHold.bytes : null;
    for (let i = 0; i < todo.length; i++) {
      const x = todo[i];
      try { j.check(); } catch { for (const y of todo.slice(i)) report.push({ name: y.shown, text: 'not done: it was stopped before this file' }); break; }
      j.tell(x.shown, i, todo.length);
      try {
        let out: Uint8Array | null, text: string;
        if (pack) {
          const choice = { format: req.op === 'pack' ? req.format : 'exomizer', effort: req.op === 'pack' ? req.effort : 'normal', start: req.op === 'pack' ? req.start : undefined } as const;
          const group = joined ?? [x];
          const prefs = joined ? filesPackPrefs(group.map(g => g.f.data), choice) : filePackPrefs(x.f.data, choice);
          const r = await pack({ files: group.map(g => ({ name: g.host, prg: g.f.data })), prefs });
          out = r.ok && r.prg ? r.prg : null;
          text = joined ? filesPackText(r, group.map(g => ({ name: g.shown, prg: g.f.data })), prefs) : filePackText(r, x.f.data, prefs);
        } else {
          const u = fileUnpackText(await unpack!(x.f.data, disk));
          out = u.prg; text = u.text;
        }
        if (!out) { report.push({ name: x.shown, text }); continue; }
        let name = x.out;
        if (dstHold) {
          const ch = containerAdd(bytes!, dstHold.kind, [{ ...x.c64, type: 'PRG', data: out }], over === 'yes', dstHold.dir);
          if (!ch.did.length) { report.push({ name: x.shown, text: `${text}. Not written: ${ch.not.join('; ') || `${dstHold.name} did not take it`}` }); continue; }
          bytes = ch.bytes; wrote++;
          name = containerSame(containerList(bytes, dstHold.kind, dstHold.dir), x.c64)[0]?.name ?? x.c64.name;
        } else {
          const path = dst.join(to.path, x.out);
          // (whether the device writes over a file that is there is not known: it is taken away first)
          if (there!.has(low(x.out)) && dst.id === 'ult') await dst.remove(path, false).catch(() => undefined);
          await dst.write(path, out);
        }
        report.push({ name: x.shown, out: name, text });
        made = name;
      } catch (e) { if (e instanceof Told) throw e; report.push({ name: x.shown, text: say(e) }); }
    }
    if (dstHold && wrote) await dstHold.dev.write(to.path, bytes!);
    j.tell('', todo.length, todo.length);
    return { ok: true, report, ...(made ? { made } : {}), ...(dstHold ? { listing: heldListing(to, dstHold, bytes) } : {}) };
  }

  async function change(req: FmRequest, sender?: WebContents): Promise<FmResult> {
    switch (req.op) {
      case 'copy': return copy(req, sender);
      case 'pack': case 'unpack': return make(req, sender);
      case 'delete': return remove(req, sender);
      case 'mkdir': {
        const p = at(req.at), dev = devOf(p);
        if (p.inside) {
          const h = await hold(p);
          if (h.kind !== 'd81') return { ok: false, error: `${CONTAINER_KINDS[h.kind].label} has no folders: only a 1581 disk (.d81) has sub-directories` };
          const most = h.list.dirs?.most ?? 0;
          const made = containerMakeDir(h.bytes, h.kind, req.name, req.tracks ?? Math.max(3, Math.min(10, most)), h.dir);
          await dev.write(p.path, made.bytes);
          return { ok: true, made: made.name, did: [`${made.name} made: a sub-directory on tracks ${made.track}-${made.track + (req.tracks ?? Math.max(3, Math.min(10, most))) - 1}`] };
        }
        if (p.dev === 'pc' && p.path === '') return { ok: false, error: 'Go into a drive first' };
        const name = nameOk(req.name, 'A folder\'s name'), path = dev.join(p.path, name);
        if (await dev.stat(path)) return { ok: false, error: `${name} is there already` };
        await dev.mkdir(path);
        return { ok: true, made: name };
      }
      case 'mkpart': {
        const p = at(req.at), h = await hold({ ...p, inside: true });
        const made = containerMakePartition(h.bytes, h.kind, req.name, req.blocks, req.from, h.dir);
        await h.dev.write(p.path, made.bytes);
        return { ok: true, made: made.name, did: [`${made.name} made: a partition of ${req.blocks} block${req.blocks === 1 ? '' : 's'} from track ${made.track} sector ${made.sector}`] };
      }
      case 'format': {
        const p = at(req.at), h = await hold({ ...p, inside: true });
        const [n] = placesOf(h.list, [req.id], h.name), made = containerFormatDir(h.bytes, h.kind, n, h.dir);
        await h.dev.write(p.path, made.bytes);
        return { ok: true, made: made.name, did: [`${made.name} formatted: an empty sub-directory on tracks ${made.track}-${made.track + made.tracks - 1}`] };
      }
      case 'rename': {
        const p = at(req.at), dev = devOf(p);
        if (p.inside) {
          const h = await hold(p);
          if (!h.list.writable) return { ok: false, error: `${h.name}: ${h.list.why ?? 'it cannot be changed'}` };
          const [n] = placesOf(h.list, [req.id], h.name);
          await dev.write(p.path, containerRename(h.bytes, h.kind, n, req.to, req.raw, h.dir));
          return { ok: true };
        }
        const to = nameOk(req.to), from = pathOf(p, req.id), path = dev.join(p.path, to);
        if (low(to) !== low(req.id) && await dev.stat(path)) return { ok: false, error: `${to} is there already` };
        if (to !== req.id) await dev.rename(from, path);
        return { ok: true, made: to };
      }
      case 'new': {
        const p = at(req.at), dev = devOf(p);
        if (p.inside || (p.dev === 'pc' && p.path === '')) return { ok: false, error: 'Go into a folder first: that is where the new file is made' };
        let file = nameOk(req.file, 'The file\'s name');
        if (!new RegExp(`\\.${req.kind}$`, 'i').test(file)) file += `.${req.kind}`;
        const path = dev.join(p.path, file);
        if (await dev.stat(path)) return { ok: false, error: `${file} is there already` };
        await dev.write(path, containerNew(req.kind, req.name, req.id || '01'));
        return { ok: true, made: file };
      }
      case 'put': {
        const p = at(req.at), dev = devOf(p), over = req.over ?? 'ask';
        if (p.dev === 'pc' && p.path === '' && !p.inside) return { ok: false, error: 'Go into a drive first: files cannot be put among the drives' };
        const name = nameOk(req.name, 'The file\'s name');
        if (p.inside) {
          const h = await hold(p);
          if (!h.list.writable) return { ok: false, error: `${h.name}: ${h.list.why ?? 'it cannot be changed'}` };
          const f = c64FileOfHost(name, req.bytes), same = containerSame(h.list, f);
          if (same.length && over === 'ask') return { ok: true, exists: [same[0].name] };
          const ch = containerAdd(h.bytes, h.kind, [f], true, h.dir);
          if (!ch.did.length) return { ok: false, error: `${name} was not written: ${ch.not.join('; ') || `${h.name} did not take it`}` };
          await dev.write(p.path, ch.bytes);
          const made = containerSame(containerList(ch.bytes, h.kind, h.dir), f)[0]?.name ?? f.name;
          return { ok: true, made, did: ch.did, not: f.cut ? [`${name}: its name is longer than a C64 file's 16 characters and was cut to "${made}"`] : [], listing: heldListing(p, h, ch.bytes) };
        }
        const path = dev.join(p.path, name), old = await dev.stat(path);
        if (old?.dir) return { ok: false, error: `${name}: a folder of that name is in the way` };
        if (old && over === 'ask') return { ok: true, exists: [old.name] };
        // (whether the device writes over a file that is there is not known: it is taken away first)
        if (old && dev.id === 'ult') await dev.remove(path, false).catch(() => undefined);
        await dev.write(path, req.bytes);
        return { ok: true, made: name };
      }
      case 'setdir': {
        const p = at(req.at), dev = devOf(p);
        const h = await hold({ ...p, inside: true });
        if (!h.list.directory) return { ok: false, error: `${h.name} has no directory to change: that is a disk's` };
        const d = openDisk(h.bytes, h.dir);
        if (req.name) d.disk.rawName = req.name;
        if (req.id) d.disk.rawId = req.id;
        if (req.rows) d.disk.setDirRows(req.rows);
        await dev.write(p.path, d.done());
        return { ok: true };
      }
      case 'validate': {
        const p = at(req.at), dev = devOf(p);
        const h = await hold({ ...p, inside: true });
        if (!h.list.directory) return { ok: false, error: `${h.name} is not a disk` };
        const d = openDisk(h.bytes, h.dir), found = d.disk.validate();
        await dev.write(p.path, d.done());
        return { ok: true, did: found.length ? found : ['Nothing was wrong: the BAM is as the files say'] };
      }
      default: return { ok: false, error: 'Not a change' };
    }
  }

  async function call(req: FmRequest, sender?: WebContents): Promise<FmResult> {
    try {
      switch (req.op) {
        case 'places': {
          const s = deps.settings(), host = ftpHost(s);
          const folders: FmStart[] = [];
          for (const f of deps.folders()) if (f.path && await pc.stat(f.path)) folders.push({ label: f.label, place: { dev: 'pc', path: f.path }, kind: 'folder' });
          return { ok: true, places: [
            { label: 'C64 Ultimate', place: { dev: 'ult', path: '/' }, kind: 'ultimate', note: host || 'no address is set' },
            ...await drives(), ...folders,
          ] };
        }
        case 'list': return { ok: true, listing: await listing(req.at) };
        case 'cancel': stopped.add(req.job); return { ok: true };
        case 'packlook': {
          /* before several programs are packed into one file: what they come to together, for the dialog to say */
          const from = at(req.at), report: FmReport[] = [];
          const got = await programsOf(from, from.inside ? await hold(from) : null, req.ids, 'pack', report);
          return { ok: true, look: filesPackLook(got.map(g => ({ name: g.shown, prg: g.f.data }))), report };
        }
        case 'read': {
          const p = at(req.at), dev = devOf(p);
          if (p.inside) {
            const h = await hold(p), [n] = placesOf(h.list, [req.id], h.name);
            const f = containerRead(h.bytes, h.kind, n, h.dir), start = f.item.start;
            // (a file of a disk drive 8 takes comes with the disk, which is mounted with it: spec 13.5u)
            const disk = req.disk && (h.kind === 'd64' || h.kind === 'g64') && !h.dir && start ? { name: h.name, bytes: h.bytes, track: start.track, sector: start.sector } : null;
            return { ok: true, bytes: hostFileBytes(f), name: hostFileName(f.item), ...(disk ? { disk } : {}) };
          }
          const path = pathOf(p, req.id), s = await dev.stat(path);
          if (!s || s.dir) return { ok: false, error: `${req.id} is not a file that is there` };
          if ((s.size ?? 0) > HOLD_MAX) return { ok: false, error: `${req.id} is larger than ${HOLD_MAX / 1048576} MB` };
          return { ok: true, bytes: await dev.read(path), name: req.id };
        }
        case 'dir': {
          const p = at(req.at), h = await hold({ ...p, inside: true });
          if (!h.list.directory) return { ok: false, error: `${h.name} has no directory to draw in: that is a disk's` };
          const { disk } = openDisk(h.bytes, h.dir);
          return { ok: true, name: h.trail.length ? `${h.name} / ${h.trail.join(' / ')}` : h.name, dir: { name: disk.rawName, id: disk.rawId, rows: disk.dirRows, free: disk.free, room: disk.dirRoom, kind: h.kind } };
        }
        case 'locate': {
          /* a file or a folder dropped on the window: the folder it is in, and its name there; a folder is gone into */
          if (!np.isAbsolute(req.path)) return { ok: false, error: `Not a path of this computer: ${req.path}` };
          const path = np.resolve(req.path), s = await pc.stat(path);
          if (!s) return { ok: false, error: `${path} is not there` };
          if (req.dialogs) deps.dropped?.(s.dir ? path : np.dirname(path), s.dir ? '' : np.basename(path), typeof req.dialogs === 'string' ? req.dialogs : null);
          if (s.dir) return { ok: true, listing: await listing({ dev: 'pc', path }) };
          return { ok: true, listing: await listing({ dev: 'pc', path: np.dirname(path) }), name: np.basename(path) };
        }
        case 'mimir': return await openedInMimir(req.path);
        case 'reveal': {
          const p = at(req.at);
          if (p.dev !== 'pc' || !p.path) return { ok: false, error: 'Only a folder of this computer is shown in its own file manager' };
          deps.reveal(p.path);
          return { ok: true };
        }
        default: {
          const job = 'job' in req ? req.job : undefined;
          try { return await inTurn(() => change(req, sender)); } finally { if (job != null) stopped.delete(job); }
        }
      }
    } catch (e) {
      if (e instanceof Stopped) return { ok: false, kind: 'cancelled', error: 'Stopped: what was done before that stays done' };
      if (e instanceof Told) return { ok: false, kind: e.kind, error: e.message };
      if (e instanceof FtpError && e.kind === 'password') return { ok: false, kind: 'password', error: e.message };
      return { ok: false, error: say(e) };
    }
  }

  return { call, close: () => ult.close() };
}
