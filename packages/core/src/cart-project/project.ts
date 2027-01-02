/* A cartridge as an Assembler project's result (spec 10.7, Cartridge): what it is made of, kept in the project file
 * (Project.asm.cart), and what that comes to: which bytes are in which bank, what is wrong with it, and the .crt.
 *
 * Two kinds of things are in it. A placement has a place of its own, and the program uses it there: the program itself,
 * another bank's code, a table, a charset. A resource is a file that the program brings to RAM when it needs it
 * (CartLoad), so where it lies is Mimir's business: wherever there is room, over as many banks as it takes, and packed.
 *
 * The program runs where it lies, at $8000 in bank 0, or it is an ordinary program that the cartridge copies to RAM and
 * starts (the forms `loader` and `wrapped`). Besides what is the project's own, Mimir puts in what both need: the
 * routines that change the bank and load (runtime.ts), the program's start-up, an EasyFlash's own start. */
import type { Addr } from '../types';
import { ASM_SOURCE } from '../asm-project';
import type { AsmInCart } from '../asm-c64check';
import { parseBasic } from '../c64/basic';
import { CBM80, CrtEdit } from '../c64/crtedit';
import { moreSidsOf, parsePsid } from '../c64/psid';
import { prgSids } from '../c64/program-sids';
import { makePrg } from '../c64/prg';
import { $4 } from '../util/hex';
import { CART_PROFILES, cartBanks, cartHasBasic, cartLayout, cartProfile, isCartProfile, type CartProfile, type CartProfileKey } from './profiles';
import { cartBoot, cartRoutines, CART_LIST_BYTES, CART_ZP_BYTES, EASYFLASH_START_BYTES, easyFlashStart, type CartRoutines, type CartRoutinesOptions } from './runtime';

export type CartRole = 'boot' | 'code' | 'data' | 'asset';
/** `payload`: its bytes without the load address; `raw`: the whole file; `loader`: a program copied to RAM and started
 *  there; `wrapped`: the same, packed */
export type CartForm = 'payload' | 'raw' | 'loader' | 'wrapped';
export type CartWindow = 'auto' | 'roml' | 'romh';

/** `path`: '' the project's program; `>name` a file its sources write; else a path in the folder (a source: assembled by
 *  itself) */
export interface CartPlacement {
  name: string; path: string; role: CartRole; form: CartForm;
  window: CartWindow;
  /** null: where there is room (the one that boots: 0) */
  bank: number | null;
  /** from the start of the window; null: where the program is assembled to, and for data where there is room */
  offset: number | null;
  align: number;
}
export interface CartResource {
  name: string; path: string;
  /** all of the file's bytes, also the two first ones of a file that begins with its load address */
  whole: boolean;
  packed: boolean;
  /** where in RAM it is put; null: where its load address says */
  at: Addr | null;
  /** the bank it begins in; null: where there is room */
  bank: number | null;
}
export interface CartProject {
  /** the file with the names and the macros, which Mimir writes */
  file: string;
  /** the cartridge's name, in the .crt */
  name: string;
  profile: CartProfileKey;
  /** in KB; 0: the smallest one there is room in */
  size: number;
  /** the .crt's name, in the folder out */
  output: string;
  /** what is where nothing is */
  fill: number;
  /** where the routines are in RAM, and the first of their bytes in the zero page */
  routines: Addr; zp: number;
  placements: CartPlacement[]; resources: CartResource[];
}

export const CART_PROGRAM = '';
export const cartOutputFile = (path: string): string | null => (path.startsWith('>') ? path.slice(1) : null);
export const CART_ITEMS_MAX = 250;
export const CART_DEFAULTS = { output: 'cartridge.crt', fill: 0xff, routines: 0xc000, zp: 0xf7 } as const;
export const CART_ROLES: readonly CartRole[] = ['boot', 'code', 'data', 'asset'];
export const CART_ALIGNS: readonly number[] = [1, 2, 8, 64, 256, 1024, 2048, 4096, 8192];

/** a name as a .crt's: up to 32 characters, capitals */
export const cartTitle = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^\x20-\x5f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32).trim() || 'CARTRIDGE';

export const cartRunsInRam = (p: Pick<CartPlacement, 'form'>): boolean => p.form === 'loader' || p.form === 'wrapped';
/** the placement the C64 starts with */
export const cartBootOf = (p: Pick<CartProject, 'placements'>): CartPlacement | null => p.placements.find(x => x.role === 'boot') ?? null;

/** how the program of a cartridge project is in it (asmC64Notes, asmLint); null: nothing starts it */
export function cartOfProgram(p: CartProject, kb = p.size || cartProfile(p.profile).sizes[0]): AsmInCart | null {
  const boot = cartBootOf(p), profile = cartProfile(p.profile);
  if (!boot || boot.path !== CART_PROGRAM) return null;
  const ram = cartRunsInRam(boot), off = ram && p.placements.length === 1 && !p.resources.length && profile.off;
  const size = profile.sizes.includes(kb) ? kb : profile.sizes[0];
  return { rom: !ram, end: off ? null : cartHasBasic(profile, size) ? 0xa000 : 0xc000 };
}

export function newCart(name: string, file: string, profile: CartProfileKey, form: CartForm = 'payload'): CartProject {
  return {
    file, name: cartTitle(name), profile, size: 0, ...CART_DEFAULTS,
    placements: [{ name: 'main', path: CART_PROGRAM, role: 'boot', form, window: 'auto', bank: null, offset: null, align: 1 }], resources: [],
  };
}

/* ---- what is read from a project file ---- */

const int = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const str = (v: unknown, n: number): string => (typeof v === 'string' ? v.slice(0, n) : '');
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.slice(0, CART_ITEMS_MAX).map(obj).filter(x => !!x && typeof x.path === 'string') as Record<string, unknown>[] : []);
const one = <T extends string>(v: unknown, of: readonly T[], or: T): T => (of.includes(v as T) ? v as T : or);
/** a file's name with no folder in it, and .crt at its end */
export const cartOutputName = (s: string): string => {
  const n = s.replace(/^.*[\\/]/, '').replace(/[<>:"|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 100);
  return !n || /^\.crt$/i.test(n) ? CART_DEFAULTS.output : /\.crt$/i.test(n) ? n : `${n}.crt`;
};

/** The settings as they are kept; undefined: there are none. */
export function tidyCart(v: unknown): CartProject | undefined {
  const p = obj(v);
  if (!p || !str(p.file, 1024) || !isCartProfile(p.profile)) return undefined;
  const sizes = cartProfile(p.profile).sizes;
  return {
    file: str(p.file, 1024), name: cartTitle(str(p.name, 100)), profile: p.profile, size: sizes.length > 1 && sizes.includes(p.size as number) ? p.size as number : 0,
    output: cartOutputName(str(p.output, 200)), fill: int(p.fill, 0, 255) ? p.fill : CART_DEFAULTS.fill,
    routines: int(p.routines, 0x0200, 0xffff) ? p.routines : CART_DEFAULTS.routines, zp: int(p.zp, 2, 0x100 - CART_ZP_BYTES) ? p.zp : CART_DEFAULTS.zp,
    placements: list(p.placements).map((x): CartPlacement => ({
      name: str(x.name, 60), path: str(x.path, 1024), role: one(x.role, CART_ROLES, 'data'), form: one(x.form, ['payload', 'raw', 'loader', 'wrapped'] as const, 'payload'),
      window: one(x.window, ['auto', 'roml', 'romh'] as const, 'auto'), bank: int(x.bank, 0, 127) ? x.bank : null, offset: int(x.offset, 0, 0x3fff) ? x.offset : null,
      align: CART_ALIGNS.includes(x.align as number) ? x.align as number : 1,
    })),
    resources: list(p.resources).map((x): CartResource => ({
      name: str(x.name, 60), path: str(x.path, 1024), whole: x.whole === true, packed: x.packed !== false, at: int(x.at, 0, 0xffff) ? x.at : null, bank: int(x.bank, 0, 127) ? x.bank : null,
    })),
  };
}

/** The settings after files of the project were renamed or moved (a folder's too); the same object: none was one of its */
export function cartRenamed(p: CartProject, from: string, to: string): CartProject {
  let any = false;
  const now = (path: string): string => { if (!path || (path !== from && !path.startsWith(`${from}/`))) return path; any = true; return to + path.slice(from.length); };
  const out: CartProject = { ...p, file: now(p.file), placements: p.placements.map(x => ({ ...x, path: now(x.path) })), resources: p.resources.map(x => ({ ...x, path: now(x.path) })) };
  return any ? out : p;
}

/** the files of the folder it takes, once each (the program and the sources' files left out) */
export const cartPaths = (p: CartProject): string[] => [...new Set([...p.placements, ...p.resources].map(x => x.path))].filter(x => x && cartOutputFile(x) == null);

/** the name its things have in the sources, before _BANK, _AT …: capitals, no two the same */
export function cartStems(p: Pick<CartProject, 'placements' | 'resources'>): { placements: string[]; resources: string[] } {
  const taken = new Set(['CART']);
  const stem = (s: string): string => {
    const base = (s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'PART').replace(/^(?=\d)/, '_');
    let n = base;
    for (let i = 2; taken.has(n); i++) n = `${base}_${i}`;
    taken.add(n);
    return n;
  };
  return { placements: p.placements.map(x => stem(x.name)), resources: p.resources.map(x => stem(x.name)) };
}

/* ---- a file's bytes ---- */

/** what a file is read as: its bytes (`prg`: with a load address first; a program assembled from a source always is),
 *  the memory it writes of that (`spans`, each to the address after its end: what is between them is no one's) and where
 *  it starts, when they are known; why it cannot be read; or null while it is */
export type CartBytes = { bytes: Uint8Array; prg?: boolean; entry?: Addr | null; spans?: readonly (readonly [Addr, Addr])[]; /** the SIDs besides the C64's own that its music is for (a source's: programSids) */ sids?: readonly Addr[] } | { problem: string } | null;
export type CartRead = (path: string) => CartBytes;
/** packs bytes in Brokkr's fast format (crunchFast) */
export type CartPack = (bytes: Uint8Array) => Uint8Array;

const WITH_ADDRESS = /\.(prg|64c|kla|koa|ocp|art|dd|jj|sid)$/i;
/** what the VIC is to show */
const GRAPHICS = /\.(64c|kla|koa|ocp|art|dd|jj|chr|fnt|spr|spd|mchr|mspr|scr)$/i, TUNE = /\.sid$/i;
export const cartHasAddress = (path: string): boolean => path === CART_PROGRAM || WITH_ADDRESS.test(path);
/** a source that is assembled by itself (or the program): it says itself where it is to be */
export const cartIsSource = (path: string): boolean => path === CART_PROGRAM || (cartOutputFile(path) == null && ASM_SOURCE.test(path));
export const cartFileName = (path: string): string => (path === CART_PROGRAM ? 'the program' : cartOutputFile(path) ?? path.replace(/^.*\//, ''));

/* ---- what it comes to ---- */

/** the placement or the resource (from 0) a note is on, or a span is of; `mimir`: something of Mimir's own */
export interface CartOf { list: 'placements' | 'resources' | 'mimir'; index: number }
export interface CartNote { level: 'err' | 'warn' | 'info'; text: string; of?: CartOf }
/** some of a bank's bytes; `offset`: from $8000 */
export interface CartSpan { bank: number; offset: number; size: number; of: CartOf; name: string }
export interface CartPlanItem {
  stem: string;
  /** the bank it begins in and where the C64 sees it there; null: it has no place */
  bank: number | null; at: Addr | null;
  /** how many bytes of the cartridge it takes */
  size: number;
  /** where in RAM it is put, and how many bytes it is there */
  ram: { at: Addr; size: number } | null;
  packed: boolean; waits: boolean;
  /** its place in the cartridge is one that Mimir found */
  found?: boolean;
  /** a tune's routines: its init, and its play (0: it has an interrupt of its own) */
  tune?: { init: Addr; play: Addr };
}
export interface CartRoutinesAt extends Omit<CartRoutines, 'bytes'> {
  /** in RAM, and in bank 0 */
  ram: Addr; rom: Addr; size: number;
  /** the program may call them: they are there when it starts, and stay */
  stays: boolean;
}
/** Mimir's own things in a cartridge, by CartOf.index */
export const CART_OWN = ['Mimir\'s routines', 'The start', 'The EasyFlash\'s start'] as const;

export interface CartPlan {
  profile: CartProfile;
  /** its size in KB, and its banks */
  kb: number; banks: number;
  placements: CartPlanItem[]; resources: CartPlanItem[];
  /** what is where, in order */
  spans: CartSpan[];
  /** the program runs in RAM, copied there at the start; null: nothing boots */
  inRam: boolean | null;
  routines: CartRoutinesAt | null;
  /** where the program starts, in the cartridge or in RAM; null: it is not known */
  entry: Addr | null;
  notes: CartNote[];
  /** nothing is wrong that a cartridge cannot be made with; files are still being read; a file could not be read or a
   *  source not assembled, so where the others lie may be another place than when it can */
  ok: boolean; waits: boolean; missing: boolean;
  /** the .crt */
  image: Uint8Array | null;
}

const range = (at: Addr, end: number): string => `${$4(at)}-${$4(end - 1)}`;
const count = (n: number): string => `${n.toLocaleString('en-US')} byte${n === 1 ? '' : 's'}`;

/** the cartridge's bytes that are taken, all banks in a row */
class Room {
  readonly used: { from: number; to: number; of: CartOf; name: string }[] = [];
  constructor(readonly bankSize: number, readonly banks: number) {}
  clash(from: number, to: number): { name: string; at: number; of: CartOf } | null {
    const u = this.used.find(x => x.from < to && x.to > from);
    return u ? { name: u.name, at: Math.max(u.from, from), of: u.of } : null;
  }
  take(from: number, to: number, of: CartOf, name: string): void {
    const i = this.used.findIndex(x => x.from > from);
    this.used.splice(i < 0 ? this.used.length : i, 0, { from, to, of, name });
  }
  /** the free bytes between two places, in order */
  gaps(from: number, to: number): [number, number][] {
    const out: [number, number][] = [];
    let at = from;
    for (const u of this.used) { if (u.to <= from || u.from >= to) continue; if (u.from > at) out.push([at, u.from]); at = Math.max(at, u.to); }
    if (at < to) out.push([at, to]);
    return out;
  }
  /** a place for data: as far up as there is room between two places (programs grow from below) */
  high(from: number, to: number, size: number, align: number): number | null {
    for (const [a, b] of this.gaps(from, to).reverse()) { const at = Math.floor((b - size) / align) * align; if (at >= a) return at; }
    return null;
  }
  /** and the first place for bytes that may go on in the next bank */
  low(from: number, to: number, size: number): number | null {
    for (const [a, b] of this.gaps(from, to)) if (b - a >= size) return a;
    return null;
  }
}

/** the BASIC program that a program at $0801 begins with, and where its SYS goes; null: it has none */
function basicOf(at: Addr, data: Uint8Array): { sys: Addr | null } | null {
  if (at !== 0x0801) return null;
  const mem = new Uint8Array(0x10000), owner = new Int16Array(0x10000).fill(-1);
  mem.set(data, at); owner.fill(0, at, at + data.length);
  const b = parseBasic(mem, owner, at);
  return b?.lines.length ? { sys: b.sys } : null;
}

/** where the routines can be while they copy a program to [at, end): RAM the C64 sees whatever the cartridge shows, and
 *  that the program does not fill. `clear`: it is the screen's. */
function roomInRam(at: Addr, end: number, size: number, wish: Addr): { at: Addr; clear: boolean } | null {
  const free = (a: number) => a + size <= at || a >= end, seen = (a: number) => (a >= 0x0800 && a + size <= 0x8000) || (a >= 0xc000 && a + size <= 0xd000);
  const page = (a: number) => (a + 0xff) & ~0xff;
  for (const a of [wish, 0xc000, page(end), 0xd000 - page(size), 0x0800]) if (seen(a) && free(a)) return { at: a, clear: false };
  return free(0x0400) && size <= 0x400 ? { at: 0x0400, clear: true } : null;
}

/** What a cartridge project comes to. */
export function cartPlan(p: CartProject, read: CartRead, pack: CartPack): CartPlan {
  return planCart(p, read, pack, null);
}

function planCart(p: CartProject, read: CartRead, pack: CartPack, sizeHint: number | null): CartPlan {
  const profile = cartProfile(p.profile), S = profile.bankSize, notes: CartNote[] = [];
  const most = cartBanks(profile, p.size || profile.sizes[profile.sizes.length - 1]), banked = profile.banking != null;
  const say = (level: CartNote['level'], text: string, of?: CartOf) => { notes.push({ level, text, ...(of ? { of } : {}) }); };
  const stems = cartStems(p), room = new Room(S, most), windowEnd = 0x8000 + S;
  let waits = false, missing = false;
  const place = (at: number) => `bank ${Math.floor(at / S)} at ${$4(0x8000 + (at % S))}`;
  const item = (stem: string): CartPlanItem => ({ stem, bank: null, at: null, size: 0, ram: null, packed: false, waits: false });
  const put = (x: CartPlanItem, at: number, size: number) => { x.bank = Math.floor(at / S); x.at = 0x8000 + (at % S); x.size = size; };
  const placements = p.placements.map((_, i) => item(stems.placements[i])), resources = p.resources.map((_, i) => item(stems.resources[i]));
  /** the bytes that go into the cartridge, by where they begin */
  const parts: { from: number; bytes: Uint8Array }[] = [];
  const store = (from: number, bytes: Uint8Array, of: CartOf, name: string) => { room.take(from, from + bytes.length, of, name); parts.push({ from, bytes }); };
  const bytesOf = (path: string, x: CartPlanItem, of: CartOf, raw = false) => {
    const got = read(path);
    if (!got) { waits = x.waits = true; return null; }
    if ('problem' in got) { missing = true; say('err', `${cartFileName(path).replace(/^./, c => c.toUpperCase())}: ${got.problem}.`, of); return null; }
    // (a second SID is as often as not where the cartridge has its own register: the voices it plays would change the bank)
    const more = !banked || raw ? [] : got.sids ?? (TUNE.test(path) ? moreSidsOf(got.bytes) : /\.prg$/i.test(path) ? prgSids(got.bytes) : []), hit = more.find(a => a >= 0xde00 && (a < 0xdf00 || p.profile === 'easyflash'));
    if (hit != null) say('warn', `${cartFileName(path).replace(/^./, c => c.toUpperCase())} has music for a second SID at ${$4(hit)}, ${hit < 0xdf00 ? 'where the cartridge has its own register: each note would change the bank' : 'where an EasyFlash has RAM of its own: that SID is not heard'}. Give it another address, $d420 say.`, of);
    // (a tune: what the C64 has of it, without what the file says about it)
    if (TUNE.test(path) && !raw && !got.prg) {
      try { const s = parsePsid(got.bytes); x.tune = { init: s.init, play: s.play }; return { bytes: makePrg(s.location, s.data), prg: true }; }
      catch { missing = true; say('err', `${cartFileName(path)} is not a PSID or RSID file.`, of); return null; }
    }
    return got;
  };

  /* ---- what has a place of its own ---- */
  const boots = p.placements.flatMap((x, i) => (x.role === 'boot' ? [i] : [])), boot = boots.length ? boots[0] : -1;
  if (boot < 0) say('err', 'Nothing starts: one of the placements has to have the role Boot.');
  for (const i of boots.slice(1)) say('err', `${p.placements[boot].name} starts the cartridge already: only one placement can have the role Boot.`, { list: 'placements', index: i });
  const inRam = boot < 0 ? null : cartRunsInRam(p.placements[boot]);
  /** nothing else is in it than a program that is copied to RAM: then the cartridge goes away as it starts, if it can */
  const alone = !!inRam && p.placements.length === 1 && !p.resources.length, off = alone && profile.off;
  const wish = p.size || sizeHint || profile.sizes[0], basicThere = off || cartHasBasic(profile, wish), coverEnd = cartHasBasic(profile, wish) ? 0xa000 : 0xc000;
  interface Program { at: Addr; data: Uint8Array; entry: Addr; /** it has a BASIC line, and is started by RUN */ run: boolean }
  let program: Program | null = null;
  /** those with no place said: Mimir finds one when all of the others have theirs */
  const floating: { i: number; bytes: Uint8Array }[] = [], loose: { i: number; pieces: { off: number; bytes: Uint8Array }[] }[] = [];

  p.placements.forEach((x, i) => {
    const of: CartOf = { list: 'placements', index: i }, out = placements[i], what = x.name || cartFileName(x.path);
    if (x.bank != null && x.bank >= most) { say('err', `${what} is to be in bank ${x.bank}: the cartridge has ${most === 1 ? 'one bank, 0' : `banks 0 to ${most - 1}`}.`, of); return; }
    if (i === boot && x.bank) { say('err', `${what} starts the cartridge, and the C64 starts in bank 0.`, of); return; }
    const got = bytesOf(x.path, out, of, x.form === 'raw');
    if (!got) return;
    const addressed = !!got.prg || cartHasAddress(x.path);
    if (x.form !== 'raw' && addressed && got.bytes.length < 3) { say('err', `${what}: it has no bytes.`, of); return; }
    if (!got.bytes.length) { say('err', `${what}: the file is empty.`, of); return; }
    const load = addressed ? got.bytes[0] | (got.bytes[1] << 8) : 0;

    if (cartRunsInRam(x)) {
      if (i !== boot) { if (x.role !== 'boot') say('err', `${what} is to be copied to RAM and started, which only the placement with the role Boot can be: give it that role, or make it a resource.`, of); return; }
      if (!addressed) { say('err', `${what} has no load address, so it is not known where in RAM it goes.`, of); return; }
      const data = got.bytes.subarray(2), end = load + data.length;
      out.ram = { at: load, size: data.length };
      if (end > 0x10000) say('err', `${what} goes past the end of memory.`, of);
      else if (load < 0x0334) say('err', `${what} begins at ${$4(load)}: the KERNAL's own memory is below $0334.`, of);
      else if (load < 0xe000 && end > 0xd000) say('err', `${what} (${range(load, end)}) goes over the I/O at $D000-$DFFF, where it cannot be copied to.`, of);
      else {
        const basic = basicOf(load, data), run = !!basic && basicThere, entry = basic?.sys ?? got.entry ?? load;
        if (basic && basic.sys == null && !run) say('err', `${what} is a BASIC program, and BASIC is not there when ${/^[AEIOU]/.test(profile.title) ? 'an' : 'a'} ${profile.title} cartridge is in: choose Magic Desk.`, of);
        else if (!run && (entry < load || entry >= end)) say('err', `${what} starts at ${$4(entry)}, where it has no bytes.`, of);
        else {
          program = { at: load, data, entry, run };
          if (!off && load < coverEnd && end > 0x8000) say('warn', `${what} (${range(load, end)}) goes on under the cartridge, which is seen at ${range(0x8000, coverEnd)}: what it has there is only seen with the cartridge switched out ($01).`, of);
          if (!run && (entry >= 0xe000 || (entry >= 0xa000 && entry < 0xc000 && basicThere))) say('warn', `${what} starts at ${$4(entry)}, under the ${entry >= 0xe000 ? 'KERNAL' : 'BASIC'} ROM: the cartridge starts it with $01 = $37, so the CPU runs the ROM there. Start from a stub in RAM that writes $01 first.`, of);
        }
      }
      return;
    }

    // (data made for a place in RAM: what its load address says is where it is used from there, and not where it lies here)
    const lastOf = load + got.bytes.length - 2, elsewhere = addressed && i !== boot && !cartIsSource(x.path) && (x.role === 'data' || x.role === 'asset') && !(load >= 0x8000 && lastOf <= windowEnd);
    if (x.form === 'payload' && out.tune) say('warn', `${what} plays only at ${range(load, lastOf)}, in RAM: copy it there, or make it a resource, which CartLoad puts there.`, of);
    else if (GRAPHICS.test(x.path)) say('info', `The program sees ${what} here, and the VIC does not: it sees no cartridge. Copy it to RAM to show it, or make it a resource.`, of);
    else if (x.form === 'payload' && elsewhere && x.offset == null) say('info', `${what} is made for ${$4(load)}: here it lies where there is room, and ${stems.placements[i]}_AT is where.`, of);
    if (x.form === 'payload' && addressed && x.offset == null && !elsewhere) {
      // a program: where it was assembled to, without what is between its parts
      const end = load + got.bytes.length - 2, spans = (got.spans?.length ? got.spans : [[load, end] as const]).filter(([a, b]) => b > a);
      const into = (a: number): number | null => (a >= 0x8000 && a < windowEnd ? a - 0x8000 : p.profile === 'easyflash' && a >= 0xe000 ? 0x2000 + (a & 0x1fff) : null);
      const pieces: { off: number; bytes: Uint8Array }[] = [];
      for (const [a, b] of spans) {
        const off = into(a), last = into(b - 1);
        if (off == null || last == null || last - off !== b - 1 - a) {
          say('err', cartIsSource(x.path)
            ? `${what} is assembled to ${range(a, b)}, and the C64 sees a bank at ${range(0x8000, windowEnd)}: begin it with * = $8000${i === boot ? ', or choose PRG loader under Bytes, which copies it to RAM' : ''}.`
            : `${what} is a program for ${range(a, b)}, and the C64 sees a bank at ${range(0x8000, windowEnd)}: ${i === boot ? 'choose PRG loader under Bytes, which copies it to RAM' : 'make it a resource, which is put there in RAM'}.`, of);
          return;
        }
        if (x.window !== 'auto' && S === 0x4000 && (x.window === 'romh' ? off < 0x2000 : last >= 0x2000)) {
          say('err', `${what} is assembled to ${range(a, b)}, which is not in ${x.window.toUpperCase()} (${x.window === 'romh' ? range(0xa000, 0xc000) : range(0x8000, 0xa000)}).`, of);
          return;
        }
        pieces.push({ off, bytes: got.bytes.subarray(2 + a - load, 2 + b - load) });
      }
      out.size = pieces.reduce((n, s) => n + s.bytes.length, 0);
      if (!pieces.length) { say('err', `${what}: it has no bytes.`, of); return; }
      const bank = x.bank ?? (i === boot || most === 1 ? 0 : null);
      if (bank == null) { loose.push({ i, pieces }); return; }
      settle(i, bank, pieces);
      return;
    }

    const bytes = x.form === 'payload' && addressed ? got.bytes.subarray(2) : got.bytes;
    out.size = bytes.length;
    if (x.window === 'romh' && S === 0x2000) { say('err', `${what} is to be in ROMH: a ${profile.title} cartridge has only ROML, $8000-$9FFF.`, of); return; }
    if (bytes.length > S) { say('err', `${what} is ${count(bytes.length)}, and the C64 sees ${S / 1024} KB at a time: make it a resource, which goes on from bank to bank and is brought to RAM.`, of); return; }
    // (the whole of a cartridge's bank, from another tool: it begins with the header)
    if (x.offset == null && i !== boot) { out.found = true; floating.push({ i, bytes }); return; }
    const from = (x.window === 'romh' ? 0x2000 : 0) + (x.offset ?? 0), limit = x.window === 'roml' ? 0x2000 : S;
    if (from + bytes.length > limit) { say('err', `${what} is ${count(bytes.length)}, and ends past ${x.window !== 'auto' && S === 0x4000 ? `${x.window.toUpperCase()}'s` : 'the bank\'s'} end from offset ${$4(x.offset ?? 0)}.`, of); return; }
    if (x.form === 'payload' && addressed && (x.role === 'code' || x.role === 'boot') && load !== 0x8000 + from) say('warn', `${what} is assembled to ${$4(load)} and lies at ${$4(0x8000 + from)}: its jumps and addresses are of the other place.`, of);
    settle(i, x.bank ?? 0, [{ off: from, bytes }]);
  });
  /** pieces of a placement in a bank, if nothing else is there */
  function settle(i: number, bank: number, pieces: readonly { off: number; bytes: Uint8Array }[]): void {
    const of: CartOf = { list: 'placements', index: i }, what = p.placements[i].name || cartFileName(p.placements[i].path);
    for (const s of pieces) {
      const from = bank * S + s.off, hit = room.clash(from, from + s.bytes.length);
      if (hit) { say('err', `${what} goes over ${hit.name} in ${place(hit.at)}.`, of); return; }
    }
    for (const s of pieces) store(bank * S + s.off, s.bytes, of, what);
    put(placements[i], bank * S + Math.min(...pieces.map(s => s.off)), placements[i].size);
  }

  /* ---- Mimir's own ---- */
  const own = (index: number): CartOf => ({ list: 'mimir', index });
  const ours = (index: number, from: number, bytes: Uint8Array): boolean => {
    const hit = room.clash(from, from + bytes.length);
    if (hit) { say('err', `${hit.name} is in ${place(hit.at)}, where ${CART_OWN[index].replace(/^The/, 'the')} has to be (${range(0x8000 + (from % S), 0x8000 + (from % S) + bytes.length)}).`, hit.of); return false; }
    store(from, bytes, own(index), CART_OWN[index]);
    return true;
  };
  // (vectors of the project's own at the end of bank 0: it starts the EasyFlash itself)
  const ownStart = p.profile === 'easyflash' && !!room.clash(0x3ffc, 0x3ffe);
  if (p.profile === 'easyflash' && !ownStart) ours(2, 0x4000 - EASYFLASH_START_BYTES, easyFlashStart());

  // the resources, packed when that makes them shorter
  interface Load { /** its place in the list */ row: number; of: CartOf; name: string; item: CartPlanItem; at: Addr; size: number; bytes: Uint8Array; packed: boolean; bank: number | null }
  /** how many the list has: also those that there is nothing of now */
  const rows = p.resources.length + (inRam ? 1 : 0);
  const loads: Load[] = [];
  const packedOf = (data: Uint8Array, wish: boolean): { bytes: Uint8Array; packed: boolean } => {
    const s = wish ? pack(data) : data;
    return s.length < data.length ? { bytes: s, packed: true } : { bytes: data, packed: false };
  };
  if (program) {
    const prog = program as Program, b = packedOf(prog.data, p.placements[boot].form === 'wrapped');
    loads.push({ row: 0, of: { list: 'placements', index: boot }, name: p.placements[boot].name || 'the program', item: placements[boot], at: prog.at, size: prog.data.length, ...b, bank: null });
  }
  p.resources.forEach((x, i) => {
    const of: CartOf = { list: 'resources', index: i }, out = resources[i], what = x.name || cartFileName(x.path);
    if (x.bank != null && x.bank >= most) { say('err', `${what} is to begin in bank ${x.bank}: the cartridge has ${most === 1 ? 'one bank, 0' : `banks 0 to ${most - 1}`}.`, of); return; }
    const got = bytesOf(x.path, out, of);
    if (!got) return;
    const addressed = !!got.prg || cartHasAddress(x.path), data = addressed && !x.whole ? got.bytes.subarray(2) : got.bytes;
    if (!data.length) { say('err', `${what}: it has no bytes.`, of); return; }
    const at = x.at ?? (addressed ? got.bytes[0] | (got.bytes[1] << 8) : null);
    if (at == null) { say('err', `${what} has no load address: say where in RAM it is put.`, of); return; }
    const end = at + data.length;
    out.ram = { at, size: data.length };
    if (end > 0x10000) { say('err', `${what} is ${count(data.length)}, and goes past the end of memory from ${$4(at)}.`, of); return; }
    if (at < 0x0200) { say('err', `${what} goes to ${$4(at)}: the zero page and the stack are there.`, of); return; }
    if (at < 0xe000 && end > 0xd000) { say('err', `${what} (${range(at, end)}) goes over the I/O at $D000-$DFFF: a resource cannot be put in the RAM under it.`, of); return; }
    if (at < 0x0334) say('warn', `${what} (${range(at, end)}) goes over the KERNAL's own memory: right only for a program that has no use for the KERNAL.`, of);
    if (program) {
      const prog = program as Program, to = prog.at + prog.data.length;
      if (at < to && end > prog.at) say('warn', `${what} writes over the program at ${range(Math.max(at, prog.at), Math.min(end, to))}: right only if that part of it is not used any more.`, of);
    }
    const b = packedOf(data, x.packed);
    loads.push({ row: i + rows - p.resources.length, of, name: what, item: out, at, size: data.length, ...b, bank: x.bank });
  });

  // the routines: in bank 0, and in RAM where the settings say; with nothing for them to do but to start the program,
  // wherever there is room
  let routines: CartRoutinesAt | null = null, bootAt: ((rom: Addr) => Uint8Array) | null = null;
  if (banked || rows) {
    // (they are made for what is asked for and not for what came of it, so that their addresses stay as they are while
    // the sources are written on: also when one of them does not assemble, or a file gets no shorter by packing)
    const wrapped = !!inRam && p.placements[boot].form === 'wrapped', some = p.resources.length > 0;
    const opts: CartRoutinesOptions = { at: p.routines, zp: p.zp, profile, banked, raw: some || loads.some(l => !l.packed) || !!inRam && !wrapped, packed: p.resources.some(x => x.packed) || (wrapped && (some || !loads.length || loads[0].packed)), list: 0x8000, count: rows };
    if (inRam) { const prog = program as Program | null; opts.start = { at: prog?.at ?? 0x0801, end: prog ? prog.at + prog.data.length : 0x0900, entry: prog?.entry ?? 0x0801, run: prog?.run ?? basicThere, off, basic: basicThere, clear: false }; }
    let size = cartRoutines(opts).bytes.length;
    if (alone && opts.start) {
      const r = roomInRam(opts.start.at, opts.start.end, size + 32, p.routines);
      if (!r) say('err', `${p.placements[boot].name || 'The program'} fills the memory so that there are not ${count(size)} left for the routine that copies it there.`, { list: 'placements', index: boot });
      else { opts.at = r.at; if (r.clear) { opts.start.clear = true; size = cartRoutines(opts).bytes.length; } }
    }
    const end = opts.at + size, where = `Mimir's routines are in RAM at ${range(opts.at, end)}`;
    if (!alone) {
      if (opts.at < 0x0334 || (end > 0x8000 && opts.at < 0xc000) || end > 0xd000) say('err', `${where}: they have to be where there is RAM whatever the cartridge shows, $0334-$7FFF or $C000-$CFFF (Runtime).`);
      if (opts.at < 0x0800 && end > 0x0400) say('warn', `${where}, which is the screen's place.`);
      for (const l of loads) if (l.at < end && l.at + l.size > opts.at) say('err', `${l.name} (${range(l.at, l.at + l.size)}) goes over Mimir's routines, which are in RAM at ${range(opts.at, end)}: move one of them (the routines under Runtime).`, l.of);
    }
    const bytes = size + CART_LIST_BYTES * rows;
    if (opts.start) {
      const st = opts.start;
      bootAt = rom => cartBoot({ from: rom, to: opts.at, bytes: size, start: cartRoutines(opts).start!, basic: basicThere, top: off ? 0xa000 : 0x8000, clear: st.clear });
      ours(1, 0, bootAt(0x8000));
    }
    // (beside the start of a program in RAM, which then can go on from there through the banks; else at the bank's end,
    // where the program that grows from below comes last)
    const from = inRam ? room.low(0, S, bytes) : room.high(0, S, bytes, 1);
    opts.list = 0x8000 + (from ?? 0) + size;
    const { bytes: code, ...at } = cartRoutines(opts);
    routines = { ...at, ram: opts.at, rom: 0x8000 + (from ?? 0), size: code.length, stays: !alone };
    if (from == null) say('err', `Bank 0 has no room for Mimir's routines (${count(bytes)}): move some of what is in it to another bank.`);
    else {
      room.take(from, from + bytes, own(0), CART_OWN[0]);
      parts.push({ from, bytes: code });
    }
  }

  /* ---- and what goes where there is room ---- */
  for (const { i, pieces } of loose) {
    let bank = 0;
    while (bank < most && pieces.some(s => room.clash(bank * S + s.off, bank * S + s.off + s.bytes.length))) bank++;
    if (bank < most) settle(i, bank, pieces);
    else say('err', `${p.placements[i].name} fits in no bank: its place, from ${$4(0x8000 + pieces[0].off)}, is taken in all ${most}.`, { list: 'placements', index: i });
  }
  for (const { i, bytes } of floating) {
    const x = p.placements[i], lo = x.window === 'romh' ? 0x2000 : 0, hi = x.window === 'roml' ? 0x2000 : S;
    let at: number | null = null;
    for (let b = x.bank ?? 0; at == null && b < (x.bank != null ? x.bank + 1 : most); b++) at = room.high(b * S + lo, b * S + hi, bytes.length, x.align);
    if (at == null) { say('err', `There is no room for ${x.name} (${count(bytes.length)}${x.align > 1 ? `, from an address that ${x.align} goes into` : ''}) in ${x.bank != null ? `bank ${x.bank}` : most === 1 ? 'the cartridge' : 'any bank'}${x.window !== 'auto' ? ` in ${x.window.toUpperCase()}` : ''}.`, { list: 'placements', index: i }); continue; }
    store(at, bytes, { list: 'placements', index: i }, x.name || cartFileName(x.path));
    put(placements[i], at, bytes.length);
  }
  const table = new Uint8Array(CART_LIST_BYTES * rows);
  // (those whose bank is said first)
  const order = loads.map((_, i) => i).sort((a, b) => Number(loads[a].bank == null) - Number(loads[b].bank == null) || a - b);
  for (const i of order) {
    const l = loads[i], from = room.low((l.bank ?? 0) * S, l.bank != null ? (l.bank + 1) * S + l.bytes.length : most * S, l.bytes.length);
    if (from == null || from + l.bytes.length > most * S || (l.bank != null && from >= (l.bank + 1) * S)) {
      const free = room.gaps(0, most * S).reduce((n, [a, b]) => n + b - a, 0);
      say('err', `There is no room for ${l.name}: it takes ${count(l.bytes.length)}${l.packed ? ' packed' : ''}, and ${l.bank != null ? `bank ${l.bank} has no place for it` : `the cartridge has ${count(free)} left${free >= l.bytes.length ? ', not in one piece' : ''}`}.`, l.of);
      continue;
    }
    store(from, l.bytes, l.of, l.name);
    put(l.item, from, l.bytes.length);
    l.item.packed = l.packed;
    const n = l.packed ? l.size - 1 : l.size, at = 0x8000 + (from % S);
    [Math.floor(from / S), at & 0xff, at >> 8, l.at & 0xff, l.at >> 8, n & 0xff, l.packed ? n >> 8 : Math.ceil(n / 256) & 0xff, l.packed ? 1 : 0].forEach((v, k) => { table[k * rows + l.row] = v; });
  }
  if (routines && rows) parts.push({ from: routines.rom - 0x8000 + routines.size, bytes: table });
  if (routines && bootAt) { const s = parts.find(x => x.from === 0), b = bootAt(routines.rom); if (s) s.bytes = b; }

  /* ---- the cartridge ---- */
  const need = Math.max(1, ...room.used.map(u => Math.ceil(u.to / S)));
  const kb = p.size || (profile.sizes.find(s => cartBanks(profile, s) >= need) ?? profile.sizes[profile.sizes.length - 1]), banks = cartBanks(profile, kb);
  // (when an automatic size grows into another BASIC layout, e.g. Ocean 32/128 KB to 512 KB, plan again for that size)
  if (!p.size && sizeHint == null && cartHasBasic(profile, kb) !== cartHasBasic(profile, wish)) return planCart(p, read, pack, kb);
  const all = new Uint8Array(banks * S).fill(p.fill);
  for (const x of parts) all.set(x.bytes.subarray(0, Math.max(0, all.length - x.from)), x.from);
  let entry: Addr | null = program ? (program as Program).entry : null;
  if (boot >= 0 && !inRam && placements[boot].at != null && !waits) {
    if (ownStart) {
      const reset = all[0x3ffc] | (all[0x3ffd] << 8);
      entry = reset;
      const off = reset >= 0xe000 ? 0x2000 + (reset & 0x1fff) : reset >= 0x8000 && reset < 0xa000 ? reset - 0x8000 : -1;
      if (off < 0 || !room.clash(off, off + 1)) say('err', `The cartridge starts at ${$4(reset)}, where nothing is.`, { list: 'placements', index: boot });
    } else if (!CBM80.every((v, i) => all[4 + i] === v)) say('err', `Bank 0 does not begin with what the C64 looks for in a cartridge: its two start addresses at $8000, and CBM80. CartHeader(start), first after * = $8000, writes them.`, { list: 'placements', index: boot });
    else {
      const cold = all[0] | (all[1] << 8), off = cold - 0x8000;
      entry = cold;
      if (off >= 0 && off < S && !room.clash(off, off + 1)) say('err', `The cartridge starts at ${$4(cold)}, where nothing is.`, { list: 'placements', index: boot });
    }
  }
  const spans = room.used.flatMap((u): CartSpan[] => {
    const out: CartSpan[] = [];
    for (let a = u.from; a < u.to;) { const b = Math.min(u.to, (Math.floor(a / S) + 1) * S); out.push({ bank: Math.floor(a / S), offset: a % S, size: b - a, of: u.of, name: u.name }); a = b; }
    return out;
  });
  const ok = !waits && !notes.some(n => n.level === 'err');
  let image: Uint8Array | null = null;
  if (ok) {
    const e = CrtEdit.of(cartLayout(profile, kb), { name: p.name, fill: p.fill });
    for (const c of e.chips) { const at = c.bank * S + (S === 0x4000 && c.load === 0xa000 ? 0x2000 : 0); c.data.set(all.subarray(at, at + c.data.length)); }
    // (an EasyFlash's file has the chips that are used, as its tools write it)
    if (p.profile === 'easyflash') { const used = new Set(spans.flatMap(s => [s.bank * 2 + (s.offset >> 13), s.bank * 2 + ((s.offset + s.size - 1) >> 13)])); e.chips = e.chips.filter(c => c.bank === 0 || used.has(c.bank * 2 + (c.load === 0xa000 ? 1 : 0))); }
    image = e.image();
  }
  return { profile, kb, banks, placements, resources, spans, inRam, routines, entry, notes, ok, waits, missing, image };
}

/** how much of each bank is taken, in bytes */
export function cartUsed(plan: Pick<CartPlan, 'spans' | 'banks'>): number[] {
  const out = new Array<number>(plan.banks).fill(0);
  for (const s of plan.spans) if (s.bank < out.length) out[s.bank] += s.size;
  return out;
}

/** the number a resource has in the list (X at CART_LOAD) */
export const cartResourceId = (p: Pick<CartProject, 'placements'>, i: number): number => i + (cartBootOf(p) && cartRunsInRam(cartBootOf(p)!) ? 1 : 0);
export { CART_PROFILES };
