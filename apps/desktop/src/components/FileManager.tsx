/* The file manager (spec 13.5u): two places side by side, files copied and moved between them. A place is a folder
 * of this computer, a folder of the C64 Ultimate (over FTP, at the address in the settings) or a file there that
 * holds C64 files (a disk image, a tape, an archive), gone into as a folder. Every request goes to the main process
 * (kr.files); what is shown is what it last answered.
 *
 * The keys are a file commander's: Tab to the other side, Enter into a folder or an image (on a program, a source or
 * a .sid: opened in Mimir, as Open in Mimir opens it), Backspace up, Insert or Space marks, F5 copies and F6 moves to the other side, F7 a new folder, F8 or Delete removes, F2 renames. With
 * nothing marked, the row the cursor is on is what a command takes. Places come back to are favourites (Ctrl+D, the
 * star beside the Go to… list; lib/fmfavs.ts), in the Go to… list of both sides. Ctrl+Shift+C, or the copy button at
 * the end of a side's crumbs, puts the path of the place it is in on the clipboard; a crumb right-clicked, its own.
 * =, or a side's button of that sign, takes the side to the place the other side is in.
 *
 * Pack (Alt+F5) and Unpack (Alt+F9), a file commander's keys for them: the programs marked are packed with Brokkr, each
 * into a self-extracting file, or unpacked with Sindri, and what comes of each is written beside it or on the other
 * side (the main process' `pack` and `unpack`); a report says what each file came to.
 *
 * Convert picture (Alt+F6, Enter on a picture, spec 13.5w): the pictures of this computer's marked (a PNG, a JPEG, an
 * IFF …), or a part of each, are made C64 pictures, sprites or characters in PictureConvert, shown in place of the two sides
 * as Edit directory is, and written beside the picture or on the other side (the main process' `put`). Opened with Convert… of the title bar's Tools
 * menu, one side shows folders and the pictures Convert picture takes alone (`pics`), which a side's Show only pictures
 * switches too.
 *
 * In a 1581 disk image F7 makes a sub-directory (a folder of the disk: gone into with Enter, copied and moved whole) or
 * a partition for a program's own use; the right button's Format makes a partition that can be one a sub-directory.
 *
 * The right button on a row has its commands as a menu: those for the marked rows when the row is one of them, else
 * for the row alone.
 *
 * With the cursor on a picture (clicked, or come to with the arrow keys) the picture is shown small in a corner of the
 * side: this computer's, a C64's and Mimir's own (FilePreview.tsx). */
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { C64_PACKED, C64_UNPACKED, c64PackedName, c64UnpackedName, CONTAINER_KINDS, dirArtDrawn, fileOwnName, filePackedName, fileUnpackedName, isPcPicture, maybePicture, paintTakes, PC64_HEADER, PC_PICTURE_EXT, ultimateDiskType, ultimateFileKind, ultimateTitle, type FilesLook, type PackEffort, type PackFormat, type UltimateFound } from '@mimir/core';
import type { FmEntry, FmListing, FmNewKind, FmPlace, FmProgress, FmReport, FmRequest, FmResult, FmStart } from '../../shared/ipc';
import { FAV_LABEL_MAX, FAVS_MAX, cleanPlace, favAt, favMove, favsOf, favToggle, favWhere, placePath, samePlace, type FmFav } from '../lib/fmfavs';
import { Icon } from '../lib/icons';
import { mimirOpenKind, mimirOpenText, type MimirOpenFile, type MimirOpenKind } from '../lib/openkind';
import type { ContextMenuState, MenuItem, ToastKind } from '../lib/types';
import { ultimateAsk, ultimateDo, ultimateDriveSaid, ultimateMountDisk, ultimateName, useUltimate } from '../lib/ultimate';
import { cx, errorText } from '../lib/util';
import { ContextMenu } from './ContextMenu';
import { DirArt } from './DirArt';
import { RowPreview } from './FilePreview';
import { PictureConvert, type PictureConvertProps } from './PictureConvert';
import { PetsciiName, useCharRom } from './PetsciiName';

type Toast = (msg: string, kind?: ToastKind) => void;

export interface FileManagerProps {
  /** the C64 Ultimate's address and network password in the settings, and an address found here kept as them */
  host: string;
  password: string;
  onAddress: (host: string, password: string) => Promise<boolean>;
  toast: Toast;
  /** files opened in Mimir by what each is (Open in Mimir): a program analysed, a disk or a tape put in, a source in the
   *  Assembler, a project file opened */
  onOpen: (files: MimirOpenFile[]) => void;
  /** what Convert makes opened in Paint (spec 10.12); true: it is there, and this window is done with (missing: not here) */
  onMade?: NonNullable<PictureConvertProps['toPaint']>;
  /** the C64 Ultimate window (its address, its password) */
  onUltimate: () => void;
  onClose: () => void;
  /** files of this computer the window begins at (those last dropped on Mimir's own window): a side of this computer
   *  shows the folder the first is in, the cursor on it; `onStart`: they were taken */
  start?: string[] | null;
  onStart?: () => void;
  /** opened to convert pictures (Convert… in the Tools menu): the side used shows only them, and folders */
  pictures?: boolean;
}

type SortBy = 'none' | 'name' | 'size' | 'kind' | 'date';
interface Pane {
  place: FmPlace; listing: FmListing | null; error: string | null; why?: 'address' | 'password' | 'cancelled';
  busy: boolean; sel: ReadonlySet<string>; at: number; filter: string; by: SortBy; desc: boolean;
  /** only the pictures Convert picture takes, and the folders to find them in; it stays from folder to folder */
  pics: boolean;
}
type Ask =
  | { kind: 'text'; title: string; label: string; value: string; max?: number; ok: string; note?: string; run: (v: string) => void }
  | { kind: 'confirm'; title: string; lines: string[]; ok: string; danger?: boolean; alt?: { label: string; run: () => void }; run: () => void }
  | { kind: 'new' }
  /** F7 in a 1581 disk: a sub-directory of so many tracks, or a partition of so many blocks; `most`, `run`: the longest
   *  there is room for, `sub`: in a sub-directory */
  | { kind: 'dir'; most: number; run: number; sub: boolean; make: (v: { name: string; tracks: number } | { name: string; blocks: number; from: [number, number] | null }) => void }
  | { kind: 'info'; title: string; rows: [string, string][] }
  /** what a Pack or an Unpack came to, file by file */
  | { kind: 'report'; title: string; rows: FmReport[] }
  | { kind: 'favs' }
  /** Pack or Unpack asked about: the programs it takes, on side `from`, and where what is made can go */
  | { kind: 'make'; op: 'pack' | 'unpack'; from: 0 | 1; list: FmEntry[]; here: string | null; other: string | null };

/** how Pack packs (`one`: several programs into one file, not a file for each) and where Pack and Unpack write, kept
 *  with the window's places */
interface MakePrefs { format: PackFormat; effort: PackEffort; where: 'here' | 'other'; one: boolean }
const MAKE: MakePrefs = { format: 'exomizer', effort: 'normal', where: 'here', one: false };
const FORMATS: { value: PackFormat; label: string }[] = [
  { value: 'exomizer', label: 'Exomizer\'s format: quick to decrunch' },
  { value: 'brokkr', label: 'Brokkr\'s own: the smallest, slow to decrunch' },
  { value: 'fast', label: 'Brokkr\'s fast: larger, the quickest to decrunch' },
  { value: 'auto', label: 'Auto: each of the three tried, the smallest taken' },
];
const EFFORTS: { value: PackEffort; label: string }[] = [
  { value: 'fast', label: 'Fast' }, { value: 'normal', label: 'Normal' }, { value: 'max', label: 'Max: much slower to pack, a little smaller' },
];
/** a picture of this computer's that Convert picture takes (spec 13.5w): a file of a folder, by its name */
const isPicture = (e: FmEntry): boolean => e.kind === 'file' && !e.holds && isPcPicture(e.name);
/** one that Paint opens (spec 10.12): a picture of a C64's or of this computer's by its name, or a program as long as one is */
const inPaint = (e: FmEntry): boolean => (e.kind === 'c64' ? e.type === 'PRG' && e.readable !== false && maybePicture(e.blocks) : e.kind === 'file' && !e.holds && (!!paintTakes(e.name) || (/\.(prg|p00)$/i.test(e.name) && e.size != null && maybePicture(Math.ceil((e.size - (/\.p00$/i.test(e.name) ? PC64_HEADER : 0)) / 254)))));
/** a program a Pack or an Unpack takes: a PRG in a disk image or a tape, a .prg or a PC64 .p00 file in a folder */
const isProgram = (e: FmEntry): boolean => (e.kind === 'c64' ? e.type === 'PRG' && !e.sub && e.readable !== false : e.kind === 'file' && /\.(prg|p\d\d)$/i.test(e.name));
/** an address as typed: $080d or 0x080d in hex, 2061 as a SYS has it; null: none; NaN: not one */
export function fmAddress(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const m = /^(?:\$|0x)([0-9a-f]{1,4})$/i.exec(t);
  const n = m ? Number.parseInt(m[1], 16) : /^\d{1,5}$/.test(t) ? Number(t) : NaN;
  return n >= 0 && n <= 0xffff ? n : NaN;
}

const KEY = 'kr.files';
const NEW_KINDS: { kind: FmNewKind; label: string; disk: boolean }[] = [
  { kind: 'd64', label: 'D64: a 1541 disk, 664 blocks', disk: true }, { kind: 'd71', label: 'D71: a 1571 disk, 1328 blocks', disk: true },
  { kind: 'd81', label: 'D81: a 1581 disk, 3160 blocks', disk: true }, { kind: 't64', label: 'T64: a tape archive', disk: false },
  { kind: 'tap', label: 'TAP: a tape, in the KERNAL\'s own format', disk: false }, { kind: 'lnx', label: 'LNX: a Lynx archive', disk: false },
];
/** the most rows a side draws: a folder with more is narrowed with the filter */
const ROWS_MAX = 3000;

export const fmSize = (n: number): string => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(n >= 10240 ? 0 : 1)} KB` : `${n} B`);
const p2 = (n: number) => String(n).padStart(2, '0');
export const fmDate = (ms: number): string => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const h4 = (n: number) => n.toString(16).padStart(4, '0');
const baseOf = (p: FmPlace): string => p.path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';

/** what an entry is, for the Kind column */
export function fmKind(e: FmEntry): string {
  if (e.kind === 'dir') return 'Folder';
  if (e.sub) return 'Sub-directory';
  if (e.type === 'CBM') return `${e.closed === false ? '*' : ''}Partition${e.locked ? '<' : ''}`;
  if (e.kind === 'c64') return `${e.closed === false ? '*' : ''}${e.type ?? ''}${e.locked ? '<' : ''}`;
  if (e.holds) return `${CONTAINER_KINDS[e.holds].label}: ${CONTAINER_KINDS[e.holds].what}`;
  const m = /\.([a-z0-9]{1,8})$/i.exec(e.name);
  return m ? `${m[1].toUpperCase()} file` : 'File';
}

/** how Pack and Unpack were last asked to work (kr.files' make) */
function keptMake(): MakePrefs {
  try {
    const m = (JSON.parse(localStorage.getItem(KEY) ?? 'null') as { make?: Partial<MakePrefs> } | null)?.make;
    return {
      format: FORMATS.some(f => f.value === m?.format) ? m!.format! : MAKE.format, effort: EFFORTS.some(f => f.value === m?.effort) ? m!.effort! : MAKE.effort,
      where: m?.where === 'other' ? 'other' : 'here', one: m?.one === true,
    };
  } catch { return MAKE; }
}

function kept(): { places: FmPlace[]; as: 'plain' | 'pc64' } | null {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { places?: unknown[]; as?: string } | null;
    const places = k && Array.isArray(k.places) ? k.places.map(cleanPlace) : [];
    if (places.length === 2 && places.every(p => p)) return { places: places as FmPlace[], as: k?.as === 'pc64' ? 'pc64' : 'plain' };
  } catch { /* nothing kept */ }
  return null;
}
/** the favourites kept (kr.files' favs), the same for both sides */
function keptFavs(): FmFav[] {
  try { return favsOf(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return []; }
}

const emptyPane = (place: FmPlace): Pane => ({ place, listing: null, error: null, busy: true, sel: new Set(), at: 0, filter: '', by: 'name', desc: false, pics: false });

async function ask(req: FmRequest): Promise<FmResult> {
  const kr = window.kr;
  if (!kr) return { ok: false, error: 'The file manager works in the desktop app only' };
  try { return await kr.files(req); } catch (e) { return { ok: false, error: errorText(e) }; }
}

/** a disk's directory with art in it: a name of PETSCII graphics */
const hasArt = (l: FmListing | null): boolean => !!l?.inside?.directory && l.entries.some(e => !!e.raw && dirArtDrawn(e.raw));

/** the rows a side shows: the filter's, in the order asked for (folders first) */
function shownOf(p: Pane): FmEntry[] {
  let list = p.listing?.entries ?? [];
  const f = p.filter.trim().toLowerCase();
  if (f) list = list.filter(e => e.name.toLowerCase().includes(f));
  if (p.pics) list = list.filter(e => e.kind === 'dir' || isPicture(e));
  if (p.by === 'none') return list;
  const dir = p.desc ? -1 : 1;
  const cmp = (a: FmEntry, b: FmEntry): number => {
    const byName = a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
    if (p.by === 'size') return ((a.size ?? a.blocks ?? -1) - (b.size ?? b.blocks ?? -1)) * dir || byName;
    if (p.by === 'date') return ((a.modified ?? 0) - (b.modified ?? 0)) * dir || byName;
    if (p.by === 'kind') return fmKind(a).localeCompare(fmKind(b)) * dir || byName;
    return byName * dir;
  };
  return [...list].sort((a, b) => Number(b.kind === 'dir') - Number(a.kind === 'dir') || cmp(a, b));
}

export function FileManager({ host, password, onAddress, toast, onOpen, onMade, onUltimate, onClose, start, onStart, pictures }: FileManagerProps) {
  const [panes, setPanes] = useState<[Pane, Pane]>(() => {
    const k = kept();
    const two: [Pane, Pane] = [emptyPane(k?.places[0] ?? { dev: host.trim() ? 'ult' : 'pc', path: host.trim() ? '/' : '' }), emptyPane(k?.places[1] ?? { dev: 'pc', path: '' })];
    // (to convert pictures: the side in a folder of this computer shows them, the left one if both are; the other side
    // shows everything, a disk image for the C64 pictures to go into too)
    if (pictures) {
      const at = two.map(p => p.place), pc = at.findIndex(p => p.dev === 'pc');
      const i = start?.length ? (at[0].dev === 'pc' ? 0 : 1) : [at.findIndex(p => p.dev === 'pc' && !p.inside), pc, 0].find(k => k >= 0)!;
      two[i].pics = true;
    }
    return two;
  });
  const [active, setActive] = useState<0 | 1>(() => (panes[1].pics ? 1 : 0));
  const [starts, setStarts] = useState<FmStart[]>([]);
  const [as, setAs] = useState<'plain' | 'pc64'>(() => kept()?.as ?? 'plain');
  const [favs, setFavs] = useState<FmFav[]>(keptFavs);
  const [makePrefs, setMakePrefs] = useState<MakePrefs>(keptMake);
  const [prompt, setPrompt] = useState<Ask | null>(null);
  const [work, setWork] = useState<{ what: string; job: number; name: string; done: number; total: number } | null>(null);
  const [art, setArt] = useState<{ at: FmPlace; name: string } | null>(null);
  /** Convert picture: the pictures it takes, on side `from`, and where what it makes can go (as each place is said) */
  const [conv, setConv] = useState<{ from: 0 | 1; list: { id: string; name: string }[]; here: string | null; other: string | null; otherInside: boolean } | null>(null);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  /** the row whose picture was put away: not shown again before a row is pressed */
  const [away, setAway] = useState<FmEntry | null>(null);
  const [found, setFound] = useState<UltimateFound[] | 'asking' | null>(null);
  const jobs = useRef(1), lists = useRef<[HTMLDivElement | null, HTMLDivElement | null]>([null, null]);
  const live = useRef(panes);
  live.current = panes;
  const ult = useUltimate();
  /** the device's address as FTP has it: the host alone */
  const ftpHost = host.trim().replace(/^[a-z]+:\/\//i, '').replace(/[:/].*$/, '');

  const patch = useCallback((i: 0 | 1, p: Partial<Pane> | ((old: Pane) => Partial<Pane>)) => setPanes((old) => {
    const next: [Pane, Pane] = [old[0], old[1]];
    next[i] = { ...old[i], ...(typeof p === 'function' ? p(old[i]) : p) };
    return next;
  }), []);

  /** a side listed: at `place`; `on`: the name the cursor goes to (the folder that was left) */
  const load = useCallback(async (i: 0 | 1, place: FmPlace, on?: string, listing?: FmListing) => {
    patch(i, { busy: true });
    const r: FmResult = listing ? { ok: true, listing } : await ask({ op: 'list', at: place });
    if (!r.ok) {
      // (a place that cannot be listed: the side stays where it was, when it was somewhere)
      const was = live.current[i];
      if (was.listing && !samePlace(was.place, place)) { patch(i, { busy: false }); toast(r.error, 'err'); return; }
      patch(i, { place, listing: null, error: r.error, why: r.kind, busy: false, sel: new Set(), at: 0 });
      return;
    }
    const l = r.listing!;
    patch(i, (old) => {
      const fresh = !old.listing || !samePlace(old.place, l.place);
      const by: SortBy = fresh ? (l.inside ? 'none' : old.by === 'none' ? 'name' : old.by) : old.by;
      const next: Pane = { ...old, place: l.place, listing: l, error: null, why: undefined, busy: false, by, filter: fresh ? '' : old.filter, sel: fresh ? new Set() : new Set([...old.sel].filter(id => l.entries.some(e => e.id === id))) };
      const rows = shownOf(next), up = l.parent ? 1 : 0;
      const want = on != null ? rows.findIndex(e => e.name.toLowerCase() === on.toLowerCase()) : -1;
      next.at = want >= 0 ? want + up : fresh ? 0 : Math.min(old.at, rows.length - 1 + up);
      return next;
    });
  }, [patch, toast]);

  useEffect(() => {
    void ask({ op: 'places' }).then((r) => { if (r.ok && r.places) setStarts(r.places); });
    // (files dropped on Mimir's window since the last time: the side that was this computer's goes to their folder,
    // the left one if both were; where they are no longer there, the side is where it was)
    const to: 0 | 1 | null = start?.length ? (live.current[0].place.dev === 'pc' ? 0 : 1) : null;
    onStart?.();
    for (const i of [0, 1] as const) {
      const p = live.current[i];
      if (i === to) void goToPaths(i, start!).then((ok) => { if (!ok) void load(i, p.place); if (p.pics) showPics(i, true); });
      // (to convert pictures, and the side was in a disk image: the folder the image is in, no picture is in an image)
      else if (p.pics && p.place.inside) void ask(p.place.dev === 'pc' ? { op: 'locate', path: p.place.path } : { op: 'list', at: { dev: 'ult', path: p.place.path.replace(/\/[^/]*$/, '') || '/' } })
        .then(r => (r.ok && r.listing ? load(i, r.listing.place, undefined, r.listing) : load(i, p.place)));
      else void load(i, live.current[i].place);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // (the address or the password changed: the device's sides are asked again)
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    void ask({ op: 'places' }).then((r) => { if (r.ok && r.places) setStarts(r.places); });
    for (const i of [0, 1] as const) if (live.current[i].place.dev === 'ult') void load(i, live.current[i].listing ? live.current[i].place : { dev: 'ult', path: '/' });
  }, [host, password, load]);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify({ places: panes.map(p => p.place), as, favs, make: makePrefs })); } catch { /* not kept */ } }, [panes, as, favs, makePrefs]);
  useEffect(() => window.kr?.onFilesProgress((e: FmProgress) => setWork(w => (w && w.job === e.job ? { ...w, name: e.name, done: e.done, total: e.total } : w))), []);
  useEffect(() => { if (!prompt && !art && !conv) lists.current[active]?.focus(); }, [active, prompt, art, conv]);

  const pane = panes[active];
  const rows = useMemo(() => [shownOf(panes[0]), shownOf(panes[1])] as const, [panes]);
  const upRow = (p: Pane) => (p.listing?.parent ? 1 : 0);
  /** what a command takes on a side: the marked rows, else the row the cursor is on */
  const taken = (i: 0 | 1): FmEntry[] => {
    const p = panes[i], list = rows[i];
    if (p.sel.size) return list.filter(e => p.sel.has(e.id));
    const e = list[p.at - upRow(p)];
    return e ? [e] : [];
  };
  const mine = taken(active), one = mine.length === 1 ? mine[0] : null;
  const busy = !!work;

  const reload = (i: 0 | 1, on?: string) => load(i, live.current[i].place, on);
  // (up: the cursor on what the side was in: the folder, the image, the sub-directory)
  const goUp = (i: 0 | 1) => { const p = live.current[i]; if (p.listing?.parent) void load(i, p.listing.parent, p.place.sub?.length ? p.listing.crumbs[p.listing.crumbs.length - 1]?.name : baseOf(p.place)); };
  /** the side taken to the place the other side is in: a folder, the device's, or inside a disk image */
  const goSame = (i: 0 | 1) => {
    const p = live.current[i], o = live.current[i === 0 ? 1 : 0];
    if (!o.listing) { toast('The other side shows no place to go to', 'info'); return; }
    if (p.listing && samePlace(p.place, o.place)) { toast('Both sides are in the same place already', 'info'); return; }
    void load(i, o.place);
  };
  const enter = (i: 0 | 1, e: FmEntry) => {
    const p = live.current[i].place;
    if (e.kind === 'dir') { void load(i, { dev: p.dev, path: p.dev === 'pc' && p.path === '' ? e.id : join(p, e.id) }); return; }
    if (e.kind === 'file' && e.holds) { void load(i, { dev: p.dev, path: join(p, e.id), inside: true }); return; }
    if (e.sub) { void load(i, { dev: p.dev, path: p.path, inside: true, sub: [...(p.sub ?? []), e.sub] }); return; }
    // (a picture of this computer's: converted to a C64 picture)
    if (isPicture(e)) { askConvert([e], i); return; }
    // (a program, a source or a .sid: opened in Mimir as Open in Mimir opens it; anything else is said by Info)
    const k = mimirOpenKind(e);
    if ((e.kind === 'c64' && e.type === 'PRG' && e.readable !== false) || (e.kind === 'file' && (/\.(prg|p00|crt|vsf)$/i.test(e.name) || k.mode === 'source' || k.mode === 'tracker' || k.mode === 'paint' || (k.mode === 'analyse' && k.as === 'sid')))) { void openInMimir([e], i); return; }
    info(e, i);
  };
  const join = (p: FmPlace, name: string): string => (p.dev === 'ult' ? `${p.path.replace(/\/+$/, '')}/${name}` : `${p.path.replace(/[\\/]+$/, '')}${p.path.includes('/') && !p.path.includes('\\') ? '/' : '\\'}${name}`);

  /** a change asked of the main process, with its progress shown; null: it did not go through (said) */
  const run = async (what: string, req: (job: number) => FmRequest): Promise<Extract<FmResult, { ok: true }> | null> => {
    const job = jobs.current++;
    setWork({ what, job, name: '', done: 0, total: 0 });
    const r = await ask(req(job));
    setWork(null);
    if (!r.ok) { toast(r.error, r.kind === 'cancelled' ? 'warn' : 'err'); return null; }
    return r;
  };
  /** what a change did and did not do, said */
  const tell = (r: { did?: string[]; not?: string[] }, done: string) => {
    const did = r.did ?? [], not = r.not ?? [];
    if (did.length) toast(did.length === 1 ? did[0] : `${did.length} ${done}`, 'ok');
    if (not.length) toast(`${did.length ? 'Not all of it' : 'Nothing was done'}: ${not.slice(0, 4).join('; ')}${not.length > 4 ? `; and ${not.length - 4} more` : ''}`, 'warn');
  };

  /** the marked files to the other side. A copy never touches what is there: a name that is taken gets `_copy`; a move
   *  asks about it */
  const copy = async (move: boolean, from: 0 | 1 = active, ids = taken(from).map(e => e.id), over: 'ask' | 'yes' | 'skip' | 'copy' = move ? 'ask' : 'copy') => {
    const to: 0 | 1 = from === 0 ? 1 : 0, a = live.current[from], b = live.current[to];
    if (!ids.length || !a.listing) { toast('Nothing is marked, and the cursor is on no file', 'info'); return; }
    if (!b.listing) { toast('The other side shows no place to put it in', 'warn'); return; }
    const r = await run(move ? 'Moving' : 'Copying', job => ({ op: 'copy', from: a.place, ids, to: b.place, move, over, as, job }));
    if (!r) { void reload(from); void reload(to); return; }
    if (r.exists?.length) {
      const n = r.exists.length;
      setPrompt({
        kind: 'confirm', title: `${n === 1 ? `${r.exists[0]} is` : `${n} of them are`} there already`,
        lines: [`${n === 1 ? 'It is' : 'They are'} in ${baseOf(b.place) || 'the other side'}: ${r.exists.slice(0, 6).join(', ')}${n > 6 ? ` and ${n - 6} more` : ''}.`, 'Write over what is there, or leave those out?'],
        ok: 'Write over', danger: true, alt: { label: n === ids.length ? 'Leave it' : 'Skip those', run: () => { setPrompt(null); if (n < ids.length) void copy(move, from, ids, 'skip'); } },
        run: () => { setPrompt(null); void copy(move, from, ids, 'yes'); },
      });
      return;
    }
    tell(r, `${move ? 'moved' : 'copied'}${r.copies ? `, ${r.copies} of them with _copy in the name: those names were there already` : ''}`);
    patch(from, { sel: new Set() });
    void load(to, b.place, undefined, r.listing);
    if (move) void reload(from);
  };

  /** Pack or Unpack asked about: the programs among what is marked (else the row under the cursor) */
  const askMake = (op: 'pack' | 'unpack') => {
    const from = active, to: 0 | 1 = from === 0 ? 1 : 0, a = live.current[from], b = live.current[to];
    const list = mine.filter(isProgram);
    if (!list.length || !a.listing) {
      toast(`${op === 'pack' ? 'Pack' : 'Unpack'} takes C64 programs: a PRG in a disk image or a tape, a .prg or .p00 file in a folder. Put the cursor on one, or mark some`, 'info');
      return;
    }
    // (what is made is written beside the program, where that place can be written in, or on the other side)
    const here = a.listing.inside && !a.listing.inside.writable ? null : a.place.dev === 'pc' && a.place.path === '' ? null : baseOf(a.place) || a.place.path;
    const other = !b.listing || samePlace(a.place, b.place) || (b.listing.inside && !b.listing.inside.writable) || (b.place.dev === 'pc' && b.place.path === '' && !b.place.inside) ? null : baseOf(b.place) || b.place.path;
    if (here == null && other == null) { toast(`${baseOf(a.place) || 'This place'} cannot be written in${a.listing.inside?.why ? ` (${a.listing.inside.why})` : ''}: show a folder or a disk image on the other side for what is made to go to`, 'warn'); return; }
    setPrompt({ kind: 'make', op, from, list, here, other });
  };
  /** Convert picture opened: the pictures among what is marked (else the row under the cursor) */
  const askConvert = (of: FmEntry[] = mine, from: 0 | 1 = active) => {
    const to: 0 | 1 = from === 0 ? 1 : 0, a = live.current[from], b = live.current[to];
    const list = of.filter(isPicture);
    if (!list.length || !a.listing) {
      toast('Convert picture takes pictures of this computer\'s: a PNG, a JPEG, a GIF, a BMP, a WebP, a TIFF, an IFF, a Targa, a PCX. Put the cursor on one, or mark some', 'info');
      return;
    }
    const said = (p: FmPlace) => `${baseOf(p) || p.path}${p.dev === 'ult' ? ' on the C64 Ultimate' : ''}`;
    // (the C64 picture is written beside the picture, or on the other side: a folder, or a disk image or a tape)
    const other = !b.listing || samePlace(a.place, b.place) || (b.listing.inside && !b.listing.inside.writable) || (b.place.dev === 'pc' && b.place.path === '' && !b.place.inside) ? null : said(b.place);
    setConv({ from, list: list.map(e => ({ id: e.id, name: e.name })), here: said(a.place), other, otherInside: !!b.place.inside });
  };
  /** the programs packed or unpacked, and what each came to shown */
  const make = async (op: 'pack' | 'unpack', from: 0 | 1, ids: string[], where: 'here' | 'other', choice: { format: PackFormat; effort: PackEffort; start: number | null; one?: boolean; name?: string }, over: 'ask' | 'yes' | 'skip' = 'ask') => {
    const other: 0 | 1 = from === 0 ? 1 : 0, a = live.current[from], b = live.current[other];
    const side = where === 'other' ? other : from, to = live.current[side].place;
    const r = await run(op === 'pack' ? 'Packing with Brokkr' : 'Unpacking with Sindri', job => (op === 'pack'
      ? { op, at: a.place, ids, to, format: choice.format, effort: choice.effort, ...(choice.start != null ? { start: choice.start } : {}), ...(choice.one ? { one: true } : {}), ...(choice.name ? { name: choice.name } : {}), over, job }
      : { op, at: a.place, ids, to, ...(choice.name ? { name: choice.name } : {}), over, job }));
    if (!r) { void reload(from); void reload(other); return; }
    if (r.exists?.length) {
      const n = r.exists.length;
      setPrompt({
        kind: 'confirm', title: `${n === 1 ? `${r.exists[0]} is` : `${n} of them are`} there already`,
        lines: [`What ${op === 'pack' ? 'Pack' : 'Unpack'} would write is in ${baseOf(to) || 'that place'} already: ${r.exists.slice(0, 6).join(', ')}${n > 6 ? ` and ${n - 6} more` : ''}.`, 'Write over what is there, or leave those out?'],
        ok: 'Write over', danger: true, alt: { label: n === ids.length || choice.one ? 'Leave it' : 'Skip those', run: () => { setPrompt(null); if (n < ids.length && !choice.one) void make(op, from, ids, where, choice, 'skip'); } },
        run: () => { setPrompt(null); void make(op, from, ids, where, choice, 'yes'); },
      });
      return;
    }
    const rows = r.report ?? [], done = rows.filter(x => x.out).length;
    patch(from, { sel: new Set() });
    // (the cursor on what was made last; the other side too when it shows the same place)
    void load(side, to, r.made, r.listing);
    if (samePlace(a.place, b.place) || (a.place.inside && b.place.inside && a.place.dev === b.place.dev && a.place.path.toLowerCase() === b.place.path.toLowerCase())) void reload(side === from ? other : from);
    const verb = op === 'pack' ? 'Packed with Brokkr' : 'Unpacked with Sindri';
    // (all into one file: the one file made is what it says, whatever else was left out)
    const title = choice.one && rows.length > 1 ? (done ? `${verb}: ${rows.find(x => x.out)!.out}` : `Not packed: ${ids.length} programs into one file`)
      : rows.length === 1 ? (done ? `${verb}: ${rows[0].out}` : `${op === 'pack' ? 'Not packed' : 'Not unpacked'}: ${rows[0].name}`) : `${verb}: ${done} of ${rows.length}`;
    setPrompt({ kind: 'report', title, rows });
  };

  const remove = () => {
    const a = live.current[active], list = mine;
    if (!list.length) return;
    const names = list.slice(0, 6).map(e => e.name).join(', ') + (list.length > 6 ? ` and ${list.length - 6} more` : '');
    const it = list.length === 1;
    const subs = list.filter(e => e.sub).length;
    const where = a.place.inside ? `${it ? 'It is' : 'They are'} taken out of ${baseOf(a.place)}, for good${subs ? `: ${subs === 1 && it ? 'the sub-directory' : subs === 1 ? 'a sub-directory' : 'sub-directories'} with all that is in ${subs === 1 ? 'it' : 'them'}` : ''}.` : a.place.dev === 'pc' ? `${it ? 'It goes' : 'They go'} to the Recycle Bin.`
      : `${it ? 'It is' : 'They are'} removed from the C64 Ultimate for good, a folder with all that is in it.`;
    setPrompt({
      kind: 'confirm', title: `Remove ${list.length === 1 ? list[0].name : `${list.length} entries`}?`, lines: [names, where],
      ok: 'Remove', danger: true,
      run: () => {
        setPrompt(null);
        void (async () => {
          const r = await run('Removing', job => ({ op: 'delete', at: a.place, ids: list.map(e => e.id), job }));
          if (r) tell(r, 'removed');
          patch(active, { sel: new Set() });
          void reload(active);
        })();
      },
    });
  };

  /** a side sent to a path that is typed: a folder of this computer, or of the device when it starts with / there */
  const goTo = (i: 0 | 1) => {
    const p = live.current[i];
    setPrompt({ kind: 'text', title: 'Go to a folder', label: p.place.dev === 'ult' ? 'Its path on the C64 Ultimate (/Usb0/games), or a folder of this computer (C:\\…)' : 'Its path on this computer; a path that starts with / is the C64 Ultimate\'s', value: p.place.inside ? p.listing?.parent?.path ?? '' : p.place.path, max: 1000, ok: 'Go', run: (v) => {
      setPrompt(null);
      const ult = v.startsWith('/') && (p.place.dev === 'ult' || navigator.userAgent.includes('Windows'));
      void load(i, { dev: ult ? 'ult' : 'pc', path: v });
    } });
  };
  /** the place side `i` is in made a favourite, or taken out of the favourites when it is one (Ctrl+D, the star) */
  const toggleFav = (i: 0 | 1) => {
    const l = live.current[i].listing;
    if (!l) { toast('This side shows no place to keep: go to one first', 'info'); return; }
    const r = favToggle(favs, l.place, l.crumbs.map(c => c.name));
    if (r === 'full') { toast(`${FAVS_MAX} favourites at most: take one out in Edit favourites… first`, 'warn'); return; }
    const was = favs[favAt(favs, l.place)];
    setFavs(r.favs);
    toast(r.added ? `${r.added.label} is a favourite: it is in the Go to… list of both sides` : `${was?.label ?? 'It'} is no longer a favourite`, r.added ? 'ok' : 'info');
  };
  /** the path of the place side `i` is in (or of a crumb) on the clipboard (Ctrl+Shift+C, the copy button) */
  const copyPath = (i: 0 | 1, place = live.current[i].listing?.place) => {
    const path = place ? placePath(place) : '';
    if (!path) { toast('This PC has no path: go into a drive or a folder first', 'info'); return; }
    navigator.clipboard.writeText(path).then(() => toast(`Copied ${path}`, 'ok'), err => toast(`Not copied: ${errorText(err)}`, 'err'));
  };
  const mkdir = () => {
    const a = live.current[active];
    if (a.place.inside) {
      const dirs = a.listing?.inside?.dirs;
      if (!dirs) { toast('A disk image or a tape has no folders: only a 1581 disk (.d81) has sub-directories', 'info'); return; }
      if (dirs.run < 1) { toast(`${a.listing?.inside?.sub ? 'This sub-directory' : 'The disk'} has no free blocks for a sub-directory or a partition`, 'info'); return; }
      setPrompt({
        kind: 'dir', most: dirs.most, run: dirs.run, sub: !!a.listing?.inside?.sub,
        make: (v) => {
          setPrompt(null);
          void (async () => {
            const r = await ('tracks' in v ? run('Making the sub-directory', () => ({ op: 'mkdir', at: a.place, name: v.name, tracks: v.tracks }))
              : run('Making the partition', () => ({ op: 'mkpart', at: a.place, name: v.name, blocks: v.blocks, ...(v.from ? { from: v.from } : {}) })));
            if (r) { if (r.did?.length) toast(r.did[0], 'ok'); void reload(active, r.made); void reload(active === 0 ? 1 : 0); }
          })();
        },
      });
      return;
    }
    setPrompt({ kind: 'text', title: 'New folder', label: `Its name, in ${baseOf(a.place) || 'this place'}`, value: '', max: 200, ok: 'Make it', run: (name) => {
      setPrompt(null);
      void (async () => { const r = await run('Making the folder', () => ({ op: 'mkdir', at: a.place, name })); if (r) void reload(active, r.made); })();
    } });
  };
  /** a 1581's partition made a sub-directory, or a sub-directory emptied (the drive's N command in it), after a question */
  const formatDir = (e: FmEntry, i: 0 | 1) => {
    const a = live.current[i];
    setPrompt({
      kind: 'confirm', title: `Format ${e.name}?`, ok: 'Format', danger: true,
      lines: [e.sub ? `${e.name} is emptied: every file and sub-directory in it is gone, for good.` : `${e.name} becomes an empty sub-directory: what the ${e.blocks ?? 0} blocks of the partition hold now is gone, for good.`],
      run: () => {
        setPrompt(null);
        void (async () => { const r = await run('Formatting', () => ({ op: 'format', at: a.place, id: e.id })); if (r) tell(r, 'formatted'); void reload(i, r?.made); void reload(i === 0 ? 1 : 0); })();
      },
    });
  };
  const rename = () => {
    const a = live.current[active], e = one;
    if (!e) { toast('Put the cursor on the one to rename', 'info'); return; }
    const c64 = e.kind === 'c64';
    setPrompt({ kind: 'text', title: `Rename ${e.name}`, label: c64 ? 'Its new name: 16 characters at most, as typed on a C64 (its graphics characters are drawn in Edit directory)' : 'Its new name', value: e.name, max: c64 ? 16 : 200, ok: 'Rename', run: (to) => {
      setPrompt(null);
      void (async () => { const r = await run('Renaming', () => ({ op: 'rename', at: a.place, id: e.id, to })); if (r) void reload(active, r.made ?? to.toUpperCase()); })();
    } });
  };
  const info = (e: FmEntry, i: 0 | 1 = active) => {
    const a = live.current[i], out: [string, string][] = [['Name', e.name], ['Kind', fmKind(e)]];
    if (e.kind === 'c64') {
      out.push(['Blocks', `${e.blocks ?? 0} (as the directory says)`]);
      if (e.size != null) out.push(['Bytes', `${e.size}${e.size ? ` = ${Math.ceil(e.size / 254)} block${Math.ceil(e.size / 254) === 1 ? '' : 's'} of 254` : ''}`]);
      if (e.load != null && e.size != null && e.size >= 2) out.push(['Loads at', `$${h4(e.load)}-$${h4((e.load + e.size - 3) & 0xffff)}`]);
      if (e.raw) out.push(['The name\'s bytes', Array.from(e.raw, b => b.toString(16).padStart(2, '0')).join(' ')]);
      out.push(['Flags', [e.closed === false ? 'never closed (*)' : 'closed', e.locked ? 'locked (<)' : 'not locked'].join(', ')]);
      if (e.note) out.push(['Note', e.note]);
      if (e.sub) out.push(['Holds', 'C64 files: Enter goes into it']);
      out.push(['In', a.place.path]);
    } else {
      if (e.size != null) out.push(['Size', `${fmSize(e.size)} (${e.size} bytes)`]);
      if (e.modified != null) out.push(['Changed', fmDate(e.modified)]);
      out.push(['Path', a.place.dev === 'pc' && a.place.path === '' ? e.id : join(a.place, e.id)]);
      out.push(['On', a.place.dev === 'ult' ? `the C64 Ultimate at ${ftpHost}` : 'this computer']);
      if (e.holds) out.push(['Holds', `C64 files: Enter goes into it`]);
    }
    setPrompt({ kind: 'info', title: e.name, rows: out });
  };
  const placeInfo = () => {
    const l = pane.listing;
    if (!l?.inside) { if (one) info(one); return; }
    const k = l.inside;
    setPrompt({ kind: 'info', title: baseOf(l.place), rows: [
      ['Kind', k.what], ...(k.title ? [['Name', k.title] as [string, string]] : []), ...(k.id.trim() ? [['ID', k.id] as [string, string]] : []),
      ['Files', String(l.entries.length)], ...(k.free != null ? [['Blocks free', `${k.free} of ${k.blocks}`] as [string, string]] : []),
      ['Can be changed', k.writable ? 'yes' : k.why ?? 'no'], ['Path', l.place.path],
    ] });
  };

  /** an entry's bytes, read */
  const read = async (i: 0 | 1, e: FmEntry, disk = false): Promise<{ name: string; bytes: Uint8Array; disk?: NonNullable<Extract<FmResult, { ok: true }>['disk']> } | null> => {
    const r = await ask({ op: 'read', at: live.current[i].place, id: e.id, ...(disk ? { disk: true } : {}) });
    if (!r.ok) { toast(r.error, 'err'); return null; }
    return r.bytes ? { name: r.name ?? e.name, bytes: r.bytes, ...(r.disk ? { disk: r.disk } : {}) } : null;
  };
  /** the files opened in Mimir as what they are (lib/openkind.ts): read, with their path on this computer; what Mimir
   *  does not open is not read, and when that is all of them it is said here and the window stays */
  const openInMimir = async (list: FmEntry[], i: 0 | 1 = active, paint = false) => {
    const files = list.filter(e => e.kind !== 'dir');
    if (!files.length) { toast('Put the cursor on a file to open in Mimir', 'info'); return; }
    // (in Paint each of them is a frame of an animation)
    const most = paint ? 200 : 16;
    if (files.length > most) { toast(`${most} files at most are opened at once`, 'warn'); return; }
    const p = live.current[i].place, out: MimirOpenFile[] = [];
    for (const e of files) {
      const kind: MimirOpenKind = paint ? { mode: 'paint', as: isPicture(e) ? 'convert' : 'picture' } : mimirOpenKind(e);
      if (kind.mode === 'none') { out.push({ name: e.name, bytes: new Uint8Array(0), kind, path: null }); continue; }
      // (a program of a .d64 or a .g64 comes with its disk, which is mounted with it as the Explorer's Open has it)
      const f = await read(i, e, e.kind === 'c64' && kind.mode === 'analyse');
      if (!f) return;
      const { disk, ...file } = f;
      out.push({ ...file, kind, path: p.dev === 'pc' && !p.inside ? join(p, e.id) : null,
        ...(disk ? { disk: { name: disk.name, path: p.dev === 'pc' ? p.path : null, bytes: disk.bytes, track: disk.track, sector: disk.sector } } : {}) });
    }
    if (out.every(f => f.kind.mode === 'none')) { toast(mimirOpenText(out[0].name, out[0].kind), 'warn'); return; }
    onOpen(out);
    onClose();
  };
  /** what the device does with the entry under the cursor: a program run, a cartridge started, a disk put in drive A */
  const toUltimate = async () => {
    const a = live.current[active], l = a.listing;
    if (!host.trim()) { toast('No C64 Ultimate is set yet: give its address in its window', 'info'); onUltimate(); return; }
    // (in a disk image with nothing under the cursor that the device takes: the image itself)
    const e = one;
    const kind = e ? (e.kind === 'c64' ? (e.type === 'PRG' ? 'prg' : null) : ultimateFileKind(e.name)) : null;
    if (kind === 'disk' || (!kind && l?.inside && ultimateDiskType(baseOf(a.place)))) {
      const path = kind === 'disk' ? join(a.place, e!.id) : a.place.path, name = kind === 'disk' ? e!.name : baseOf(a.place);
      if (a.place.dev === 'ult') {
        // (a file of the device's own: the file itself goes in the drive, so what the C64 saves is written to it)
        const r = await ultimateDo(`Putting ${name} in drive A`, { op: 'mountPath', drive: 'a', path });
        if (!r.ok) { toast(r.error, 'err'); return; }
        useUltimate.getState().set({ diskIn: null });
        const at = ultimateDriveSaid('a', r.drives);
        toast(`${name} is in ${at.name} of ${ultimateName(host)}: the file itself, so what the C64 saves on the disk is written to it${at.off ? `. But ${at.off}` : ''}`, at.off ? 'warn' : 'ok');
        return;
      }
      const r = await ask({ op: 'read', at: kind === 'disk' ? a.place : l!.parent ?? a.place, id: name });
      if (!r.ok) { toast(r.error, 'err'); return; }
      if (r.bytes) await ultimateMountDisk(host, toast, 'a', name, r.bytes, '', null);
      return;
    }
    if (!e || !kind) { toast('The C64 Ultimate takes a program (it is run), a cartridge (.crt), a disk image (into drive A), a .sid or a .mod: put the cursor on one', 'info'); return; }
    const f = await read(active, e);
    if (!f) return;
    const bytes = /\.p00$/i.test(e.name) && f.bytes.length > 28 ? f.bytes.slice(26) : f.bytes, to = ultimateName(host);
    const r = kind === 'prg' ? await ultimateDo(`Sending ${e.name}`, { op: 'start', start: { prg: bytes, run: true } })
      : kind === 'crt' ? await ultimateDo(`Sending ${e.name}`, { op: 'start', start: { crt: bytes } })
      : await ultimateDo(`Sending ${e.name}`, { op: 'play', kind: kind as 'sid' | 'mod', file: bytes });
    toast(!r.ok ? r.error : kind === 'prg' ? `${e.name} runs on ${to}: the C64 was reset, the program put in memory and started with RUN` : kind === 'crt' ? `${e.name} is started on ${to}` : `${e.name} plays on ${to}`, r.ok ? 'ok' : 'err');
  };
  /** the directory of a disk, to draw in: the disk the side is in, or the disk image under the cursor */
  const artTarget = (): { at: FmPlace; name: string } | null => {
    const l = pane.listing;
    if (l?.inside?.directory) return { at: { dev: l.place.dev, path: l.place.path, inside: true, ...(l.place.sub?.length ? { sub: l.place.sub } : {}) }, name: l.place.sub?.length ? `${baseOf(l.place)} / ${l.crumbs.slice(-l.place.sub.length).map(c => c.name).join(' / ')}` : baseOf(l.place) };
    if (one?.holds && ['d64', 'd71', 'd81', 'g64'].includes(one.holds)) return { at: { dev: pane.place.dev, path: join(pane.place, one.id) }, name: one.name };
    return null;
  };
  const artAt = artTarget();
  const find = async () => {
    setFound('asking');
    const r = await ultimateAsk({ op: 'find' });
    if (!r.ok) { setFound(null); toast(r.error, 'err'); return; }
    setFound(r.found ?? []);
  };

  /* ---- keys and the mouse ---- */

  const move = (i: 0 | 1, to: number, mark = false) => patch(i, (p) => {
    const n = rows[i].length + upRow(p), at = Math.max(0, Math.min(n - 1, to));
    if (!mark) return { at };
    const sel = new Set(p.sel), e = rows[i][p.at - upRow(p)];
    if (e) { if (sel.has(e.id)) sel.delete(e.id); else sel.add(e.id); }
    return { at, sel };
  });
  useEffect(() => { lists.current[active]?.querySelector('[data-cur="true"]')?.scrollIntoView({ block: 'nearest' }); }, [panes, active]);

  const onKey = (i: 0 | 1) => (e: KeyboardEvent<HTMLDivElement>) => {
    const p = panes[i], n = rows[i].length + upRow(p), ctrl = e.ctrlKey || e.metaKey;
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (busy) { if (e.key !== 'Tab') done(); return; }
    // (a file commander's keys: Alt+F5 packs, Alt+F9 unpacks; Alt+F6 converts a picture)
    if (e.altKey && !ctrl && (e.key === 'F5' || e.key === 'F9')) { done(); askMake(e.key === 'F5' ? 'pack' : 'unpack'); return; }
    if (e.altKey && !ctrl && e.key === 'F6') { done(); askConvert(); return; }
    switch (e.key) {
      case 'Tab': done(); setActive(i === 0 ? 1 : 0); return;
      case 'ArrowDown': done(); move(i, p.at + 1, e.shiftKey); return;
      case 'ArrowUp': done(); move(i, p.at - 1, e.shiftKey); return;
      case 'PageDown': done(); move(i, p.at + 15); return;
      case 'PageUp': done(); move(i, p.at - 15); return;
      case 'Home': done(); move(i, 0); return;
      case 'End': done(); move(i, n - 1); return;
      case 'Insert': case ' ': done(); move(i, p.at + 1, true); return;
      case 'Backspace': done(); goUp(i); return;
      case '=': if (ctrl || e.altKey) break; done(); goSame(i); return;
      case 'Enter': {
        done();
        if (p.at < upRow(p)) { goUp(i); return; }
        const row = rows[i][p.at - upRow(p)];
        if (row) enter(i, row);
        return;
      }
      case 'F2': done(); rename(); return;
      case 'F5': done(); void copy(false); return;
      case 'F6': done(); void copy(true); return;
      case 'F7': done(); mkdir(); return;
      case 'F8': case 'Delete': done(); remove(); return;
      default:
    }
    if (ctrl && e.shiftKey && e.key.toLowerCase() === 'c') { done(); copyPath(i); return; }
    if (ctrl && e.key.toLowerCase() === 'a') { done(); patch(i, { sel: new Set(rows[i].map(r => r.id)) }); return; }
    if (ctrl && e.key.toLowerCase() === 'r') { done(); void reload(i); return; }
    if (ctrl && e.key.toLowerCase() === 'l') { done(); goTo(i); return; }
    if (ctrl && e.key.toLowerCase() === 'd') { done(); toggleFav(i); }
  };
  const onRow = (i: 0 | 1, at: number, e: MouseEvent) => {
    setActive(i);
    setAway(null);
    patch(i, (p) => {
      const up = upRow(p), row = rows[i][at - up];
      // (the right button on a marked row: the marks stay, for the menu's commands to take)
      if (e.button === 2 && row && p.sel.has(row.id)) return { at };
      if (e.ctrlKey || e.metaKey) { const sel = new Set(p.sel); if (row) { if (sel.has(row.id)) sel.delete(row.id); else sel.add(row.id); } return { at, sel }; }
      if (e.shiftKey) { const [a, b] = [Math.min(p.at, at), Math.max(p.at, at)]; return { at, sel: new Set(rows[i].slice(Math.max(0, a - up), b - up + 1).map(r => r.id)) }; }
      return { at, sel: new Set() };
    });
  };
  /** the commands for a row, as a menu at the pointer: for the marked rows when the row is one of them, else for it */
  const rowMenu = (i: 0 | 1, e: FmEntry, ev: MouseEvent) => {
    ev.preventDefault();
    if (busy) return;
    const p = panes[i], of = p.sel.has(e.id) ? rows[i].filter(r => p.sel.has(r.id)) : [e], ids = of.map(r => r.id), n = of.length;
    const many = n > 1 ? ` (${n})` : '', files = of.filter(r => r.kind !== 'dir');
    const items: MenuItem[] = [{ header: n > 1 ? `${n} marked` : e.name }];
    if (e.kind === 'dir' || e.holds || e.sub) items.push({ label: 'Go into it', key: 'Enter', icon: 'folder', run: () => enter(i, e) });
    if (files.length) items.push({ label: `Open in Mimir${many}`, icon: 'doc', run: () => void openInMimir(files, i) });
    if (files.length && files.every(inPaint)) items.push({ label: `Open in Paint${many}`, icon: 'brush', run: () => void openInMimir(files, i, true) });
    if (of.some(isPicture)) items.push({ label: `Convert picture${many}…`, key: 'Alt+F6', icon: 'image', run: () => askConvert(of, i) });
    items.push({ sep: true },
      { label: `Copy to the other side${many}`, key: 'F5', run: () => void copy(false, i, ids) },
      { label: `Move to the other side${many}`, key: 'F6', run: () => void copy(true, i, ids) });
    if (n === 1) items.push({ label: 'Rename…', key: 'F2', run: rename });
    items.push({ label: `Delete${many}…`, key: 'F8', run: remove });
    if (n === 1 && (e.sub || e.formattable) && p.listing?.inside?.writable) items.push({ label: e.sub ? 'Format (empty it)…' : 'Format as a sub-directory…', icon: 'folder', run: () => formatDir(e, i) });
    if (of.some(isProgram)) items.push({ sep: true }, { label: `Pack${many}…`, key: 'Alt+F5', icon: 'pack', run: () => askMake('pack') }, { label: `Unpack${many}…`, key: 'Alt+F9', icon: 'expand', run: () => askMake('unpack') });
    if (n === 1 && e.holds && ['d64', 'd71', 'd81', 'g64'].includes(e.holds)) items.push({ sep: true }, { label: 'Edit directory…', icon: 'grid', run: () => setArt({ at: { dev: p.place.dev, path: join(p.place, e.id) }, name: e.name }) });
    items.push({ sep: true });
    if (n === 1 && e.kind !== 'c64') items.push({ label: 'Copy its path', run: () => copyPath(i, { dev: p.place.dev, path: p.place.dev === 'pc' && p.place.path === '' ? e.id : join(p.place, e.id) }) });
    if (n === 1) items.push({ label: 'Info', icon: 'hint', run: () => info(e, i) });
    setMenu({ x: ev.clientX, y: ev.clientY, items });
  };
  /** side `i` with only the pictures Convert picture takes and the folders, or with everything; the cursor stays on its
   *  row when that is still shown */
  const showPics = (i: 0 | 1, on: boolean) => patch(i, (p) => {
    const up = upRow(p), was = shownOf(p)[p.at - up], at = was ? shownOf({ ...p, pics: on }).findIndex(e => e.id === was.id) : -1;
    return { pics: on, at: at >= 0 ? at + up : 0 };
  });
  const sortBy = (i: 0 | 1, by: SortBy) => patch(i, p => (p.by === by ? (p.desc && p.listing?.inside ? { by: 'none', desc: false } : { desc: !p.desc }) : { by, desc: false }));
  const DND = 'application/x-mimir-files';
  const onDragStart = (i: 0 | 1, at: number) => (e: DragEvent) => {
    const p = panes[i], row = rows[i][at - upRow(p)];
    if (!row || busy) { e.preventDefault(); return; }
    // (a row that is not marked is dragged alone)
    if (!p.sel.has(row.id)) patch(i, { at, sel: new Set() });
    setActive(i);
    e.dataTransfer.setData(DND, JSON.stringify({ from: i, ids: p.sel.has(row.id) ? [...p.sel] : [row.id] }));
    e.dataTransfer.effectAllowed = 'copyMove';
  };
  /** a file or a folder of this computer dropped on a side (from Windows' Explorer): the side goes to the folder the
   *  file is in, with the cursor on it (several: all of them marked); a folder dropped is gone into */
  const dropped = async (i: 0 | 1, files: FileList) => {
    const paths = Array.from(files, f => window.kr?.droppedPath(f) ?? '').filter(Boolean);
    if (!paths.length) { toast('What was dropped has no path on this computer to go to', 'info'); return; }
    await goToPaths(i, paths, true);
  };
  /** side `i` at the folder the first of `paths` is in, the cursor on it, all of them that are there marked when
   *  there are several; false: it is not there (`say`: said) */
  const goToPaths = async (i: 0 | 1, paths: string[], say = false): Promise<boolean> => {
    const r = await ask({ op: 'locate', path: paths[0] });
    if (!r.ok) { if (say) toast(r.error, 'err'); return false; }
    setActive(i);
    // (a file that is no picture, on a side that shows only pictures: everything shown again, for it to be seen)
    if (r.name && !paths.some(isPcPicture)) patch(i, { pics: false });
    await load(i, r.listing!.place, r.name, r.listing);
    if (r.name && paths.length > 1) {
      const names = new Set(paths.map(p => (p.split(/[\\/]/).pop() ?? '').toLowerCase()));
      patch(i, p => ({ sel: new Set((p.listing?.entries ?? []).filter(e => names.has(e.name.toLowerCase())).map(e => e.id)) }));
    }
    lists.current[i]?.focus();
    return true;
  };
  const hasFiles = (e: DragEvent) => [...e.dataTransfer.types].includes('Files');
  const onDrop = (i: 0 | 1) => (e: DragEvent) => {
    if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); if (!art && !prompt && !conv) void dropped(i, e.dataTransfer.files); return; }
    const data = e.dataTransfer.getData(DND);
    if (!data) return;
    e.preventDefault(); e.stopPropagation();
    try { const d = JSON.parse(data) as { from: 0 | 1; ids: string[] }; if (d.from !== i) void copy(e.shiftKey, d.from, d.ids); } catch { /* not ours */ }
  };

  useEffect(() => {
    const k = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || art || conv || menu) return;
      e.stopPropagation();
      if (prompt) setPrompt(null); else if (found) setFound(null); else if (!work) onClose();
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [prompt, art, conv, menu, work, found, onClose]);

  // (a disk with directory art: its names are drawn with the C64's characters, when VICE's ROM is there)
  const arts = [hasArt(panes[0].listing), hasArt(panes[1].listing)], rom = useCharRom(arts[0] || arts[1]);
  const sets = useMemo(() => (rom ? { upper: rom.subarray(0, 0x800), lower: rom.subarray(0x800, 0x1000) } : null), [rom]);

  const side = (i: 0 | 1) => {
    const p = panes[i], o = panes[i === 0 ? 1 : 0], l = p.listing, drawn = arts[i] && sets ? (l?.inside?.lower ? sets.lower : sets.upper) : null, list = rows[i], up = upRow(p), on = active === i;
    const marked = list.filter(e => p.sel.has(e.id)), bytes = marked.reduce((n, e) => n + (e.size ?? 0), 0), pics = p.pics ? list.filter(isPicture).length : 0;
    const head = (by: SortBy, label: string, cls: string) => (
      <button className={cx('fm-col', cls, p.by === by && 'on')} onClick={() => sortBy(i, by)} title={`Sort by ${label.toLowerCase()}${l?.inside ? ' (a third click: the order of the directory)' : ''}`}>
        {label}{p.by === by && <span aria-hidden="true">{p.desc ? ' ▾' : ' ▴'}</span>}
      </button>
    );
    const start = starts.find(s => l && samePlace(s.place, l.place)) ?? null;
    const fav = l ? favAt(favs, l.place) : -1;
    const under = on ? list[p.at - up] ?? null : null;
    const goPick = (v: string) => {
      if (v === 'star') { toggleFav(i); return; }
      if (v === 'edit') { setPrompt({ kind: 'favs' }); return; }
      const k = Number(v.slice(1)), place = v[0] === 's' ? starts[k]?.place : v[0] === 'f' ? favs[k]?.place : undefined;
      if (place) void load(i, place);
    };
    return (
      <section className={cx('fm-pane', on && 'on')} aria-label={i === 0 ? 'Left side' : 'Right side'} onMouseDown={() => setActive(i)} onDrop={onDrop(i)}
        onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'link'; } else if ([...e.dataTransfer.types].includes(DND)) { e.preventDefault(); e.dataTransfer.dropEffect = e.shiftKey ? 'move' : 'copy'; } }}>
        <div className="fm-where">
          <select className="fm-places" aria-label={`${i === 0 ? 'Left' : 'Right'} side: go to`} value={start ? `s${starts.indexOf(start)}` : fav >= 0 ? `f${fav}` : ''}
            onChange={e => goPick(e.target.value)}>
            <option value="" disabled>Go to…</option>
            {starts.map((s, k) => <option key={`s${k}`} value={`s${k}`}>{s.kind === 'ultimate' ? `${s.label} (${s.note})` : s.kind === 'drive' ? `Drive ${s.label}` : s.label}</option>)}
            {/* (the favourites, the same on both sides; then the place this side is in added when it is none, and the list
                edited: a favourite is taken out there) */}
            <optgroup label="Favourites">
              {favs.map((f, k) => <option key={`f${k}`} value={`f${k}`} title={favWhere(f)}>{f.label}{f.place.dev === 'ult' ? ' (C64 Ultimate)' : ''}</option>)}
              {fav < 0 && <option value="star" disabled={!l}>★ Add this place to the favourites</option>}
              {favs.length > 0 && <option value="edit">Edit favourites…</option>}
            </optgroup>
          </select>
          <button className={cx('icon-btn fm-fav', fav >= 0 && 'on')} disabled={!l} aria-pressed={fav >= 0} onClick={() => toggleFav(i)}
            title={fav >= 0 ? `A favourite, ${favs[fav].label}: click to take it out of the Go to… list (Ctrl+D)` : 'Make this place a favourite: it comes in the Go to… list of both sides (Ctrl+D)'}
            aria-label={fav >= 0 ? 'Take this place out of the favourites' : 'Add this place to the favourites'}><Icon name="star" size={14} /></button>
          <button className="icon-btn" disabled={!l?.parent} onClick={() => goUp(i)} title="Up one level (Backspace)" aria-label="Up one level"><Icon name="left" size={14} /></button>
          <button className="icon-btn" onClick={() => void reload(i)} title="Read this place again (Ctrl+R)" aria-label="Read again"><Icon name="reset" size={14} /></button>
          <button className="icon-btn" onClick={() => goTo(i)} title="Go to a folder by its path (Ctrl+L)" aria-label="Go to a path"><Icon name="text" size={14} /></button>
          <button className="icon-btn" disabled={!o.listing || (!!l && samePlace(p.place, o.place))} onClick={() => { goSame(i); lists.current[i]?.focus(); }}
            title={`Show the same place as the other side${o.listing ? `: ${placePath(o.place) || 'This PC'}` : ''} (=)`} aria-label="Same place as the other side"><Icon name="same" size={14} /></button>
          <input className="fm-filter" value={p.filter} onChange={e => patch(i, { filter: e.target.value, at: 0 })} placeholder="Filter" aria-label="Filter the names" spellCheck={false}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); patch(i, { filter: '' }); lists.current[i]?.focus(); } if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); lists.current[i]?.focus(); } }} />
          <button className={cx('icon-btn fm-pics', p.pics && 'on')} aria-pressed={p.pics} onClick={() => { showPics(i, !p.pics); lists.current[i]?.focus(); }} aria-label="Show only pictures"
            title={`${p.pics ? 'Only the pictures Convert… takes are shown, and folders: click to show every file' : 'Show only the pictures Convert… takes, and folders'} (${PC_PICTURE_EXT.map(x => `.${x}`).join(' ')})`}><Icon name="image" size={14} />{p.pics && 'Pictures'}</button>
        </div>
        <nav className="fm-crumbs" aria-label="Where this side is">
          {(l?.crumbs ?? []).map((c, k, all) => (
            <span key={k}>{k > 0 && <span className="fm-sep" aria-hidden="true">›</span>}
              <button className={cx('fm-crumb', k === all.length - 1 && 'last')} onClick={() => void load(i, c.place)}
                onContextMenu={(e) => { e.preventDefault(); copyPath(i, c.place); }} title={placePath(c.place) ? `${placePath(c.place)} (right-click copies the path)` : c.name}>{c.place.dev === 'ult' && k === 0 ? <><Icon name="ultimate" size={12} /> {c.name}</> : c.name}</button></span>
          ))}
          {!l && <span className="fm-crumb last">{p.place.dev === 'ult' ? 'C64 Ultimate' : p.place.path || 'This PC'}</span>}
          <button className="icon-btn fm-copy" disabled={!l || !placePath(l.place)} onClick={() => copyPath(i)} title="Copy the path of this place to the clipboard (Ctrl+Shift+C)" aria-label="Copy the path"><Icon name="copy" size={13} /></button>
        </nav>
        <div className="fm-cols" role="presentation">
          {head('name', 'Name', 'name')}{head('size', 'Size', 'size')}{head('kind', 'Kind', 'kind')}{head('date', 'Date', 'date')}
        </div>
        <div className="fm-files">
        <div className={cx('fm-list', drawn && 'art')} role="listbox" aria-multiselectable="true" aria-label={i === 0 ? 'Left side files' : 'Right side files'} tabIndex={0} ref={(el) => { lists.current[i] = el; }}
          onKeyDown={onKey(i)} onFocus={() => setActive(i)} aria-busy={p.busy}>
          {p.error != null && !l ? (
            <div className="fm-error" role="alert">
              <p>{p.error}</p>
              <div className="fm-error-btns">
                <button className="btn small" onClick={() => void reload(i)}>Try again</button>
                {p.place.dev === 'ult' && <button className="btn small" onClick={onUltimate}>C64 Ultimate window…</button>}
                {p.why === 'address' && <button className="btn small" disabled={found === 'asking'} onClick={() => void find()}>{found === 'asking' ? 'Searching…' : 'Find on the network'}</button>}
              </div>
              {Array.isArray(found) && p.why === 'address' && (found.length
                ? <div className="fm-found" role="list" aria-label="C64 Ultimates found">{found.map(f => (
                  <button key={f.id ?? f.address} role="listitem" className="btn small" title="Use this address" onClick={() => { setFound(null); void onAddress(f.address, password); }}>
                    <Icon name="ultimate" size={13} /><b className="mono">{f.address}</b> {ultimateTitle(f)}{f.password ? ' · has a network password' : ''}</button>))}</div>
                : <p className="fm-note">No C64 Ultimate answered on this computer's network: give its address in the C64 Ultimate window.</p>)}
            </div>
          ) : (
            <>
              {up === 1 && (
                <div className={cx('fm-row up', on && p.at === 0 && 'cur')} role="option" aria-selected={false} aria-label="Up one level" data-cur={p.at === 0}
                  onMouseDown={e => onRow(i, 0, e)} onDoubleClick={() => goUp(i)}>
                  <span className="fm-name"><Icon name="left" size={13} /><span>..</span></span><span className="fm-size" /><span className="fm-kind">Up one level</span><span className="fm-date" />
                </div>
              )}
              {list.slice(0, ROWS_MAX).map((e, k) => {
                const at = k + up, sel = p.sel.has(e.id);
                return (
                  <div key={e.id} className={cx('fm-row', e.kind, sel && 'sel', p.at === at && (on ? 'cur' : 'was'), e.holds && 'holds', e.sub && 'sub')} role="option" aria-selected={sel} aria-label={e.name} data-cur={p.at === at}
                    title={e.note ?? (e.kind === 'c64' && e.size != null ? `${e.size} bytes${e.load != null ? `, loads at $${h4(e.load)}` : ''}` : undefined)}
                    draggable onDragStart={onDragStart(i, at)} onMouseDown={ev => onRow(i, at, ev)} onDoubleClick={() => enter(i, e)} onContextMenu={ev => rowMenu(i, e, ev)}>
                    <span className="fm-name"><Icon name={e.kind === 'dir' || e.sub ? 'folder' : e.holds ? 'disk' : e.kind === 'c64' ? (e.type === 'PRG' ? 'play' : 'doc') : 'doc'} size={13} />{drawn && e.raw ? <PetsciiName raw={e.raw} glyphs={drawn} /> : <span className={cx(e.kind === 'c64' && 'mono')}>{e.name}</span>}</span>
                    <span className="fm-size">{e.kind === 'c64' ? `${e.blocks ?? 0} bl.` : e.size != null ? fmSize(e.size) : ''}</span>
                    <span className="fm-kind">{p.place.dev === 'pc' && p.place.path === '' ? 'Drive' : fmKind(e)}</span>
                    <span className="fm-date">{e.modified != null ? fmDate(e.modified) : e.kind === 'c64' && e.load != null ? `$${h4(e.load)}` : ''}</span>
                  </div>
                );
              })}
              {l && !list.length && <p className="fm-note">{p.pics ? <>No pictures here that Convert… takes{p.filter ? ' with that in the name' : ''}. <button className="btn tiny" onClick={() => { showPics(i, false); lists.current[i]?.focus(); }}>Show every file</button></> : p.filter ? 'No name has that in it.' : l.inside ? 'No files in it yet: copy some here from the other side (F5).' : 'Nothing here.'}</p>}
              {list.length > ROWS_MAX && <p className="fm-note">The first {ROWS_MAX} of {list.length} are shown: narrow them with the filter.</p>}
            </>
          )}
        </div>
        <RowPreview entry={under === away ? null : under} dev={p.place.dev} cursor={p.at} read={e => ask({ op: 'read', at: live.current[i].place, id: e.id })} onHide={setAway} />
        </div>
        <div className="fm-foot" role="status" aria-label={`${i === 0 ? 'Left' : 'Right'} side status`}>
          {p.busy ? 'Reading…' : !l ? '' : (
            <>
              <span>{marked.length ? `${marked.length} marked${bytes ? `, ${fmSize(bytes)}` : ''}` : p.pics ? `${pics} picture${pics === 1 ? '' : 's'}, other files hidden` : `${list.length} ${l.inside ? 'file' : 'entr'}${list.length === 1 ? (l.inside ? '' : 'y') : l.inside ? 's' : 'ies'}`}</span>
              <span className="grow" />
              <span title={l.inside?.why ?? undefined}>
                {l.inside ? `${l.inside.title ? `"${l.inside.title}" ` : ''}${l.inside.id.trim() ? `${l.inside.id} · ` : ''}${l.inside.free != null ? `${l.inside.free} blocks free` : CONTAINER_KINDS[l.inside.kind].label}${l.inside.writable ? '' : ' · read only'}`
                  : l.free != null && l.total != null ? `${fmSize(l.free)} free of ${fmSize(l.total)}` : l.place.dev === 'ult' ? `over FTP at ${ftpHost}` : ''}
              </span>
            </>
          )}
        </div>
      </section>
    );
  };

  const sendKind = one ? (one.kind === 'c64' ? (one.type === 'PRG' ? 'prg' : null) : ultimateFileKind(one.name)) : null;
  // (a disk image goes to the device's drive A, named with its number on the device's serial bus when the device has
  // said it, so that it is not taken for a drive of this computer: "Into the Ultimate's drive A (8)")
  const driveA = ult.drives.find(d => d.id === 'a');
  const driveAis = driveA ? [driveA.bus ? String(driveA.bus) : '', driveA.enabled ? '' : 'off'].filter(Boolean).join(', ') : '';
  const sendWhat = sendKind === 'prg' ? 'Run on the Ultimate' : sendKind === 'crt' ? 'Start on the Ultimate' : sendKind === 'sid' || sendKind === 'mod' ? 'Play on the Ultimate'
    : `Into the Ultimate's drive A${driveAis ? ` (${driveAis})` : ''}`;
  const canSend = !!sendKind || (!!pane.listing?.inside && !!ultimateDiskType(baseOf(pane.place)));
  const forDisk = canSend && (!sendKind || sendKind === 'disk');
  /** the device asked once what is in its drives, when a disk would go to drive A and that is not known yet (the C64
   *  Ultimate window and a disk sent there tell it too): not through ultimateDo, so that a device that does not answer
   *  leaves no error behind and the button is not held while it is asked */
  const drivesAsked = useRef(false);
  useEffect(() => {
    if (!forDisk || !host.trim() || drivesAsked.current || ult.drives.length || ult.busy) return;
    drivesAsked.current = true;
    void ultimateAsk({ op: 'info' }).then(r => { if (r.ok && r.drives) useUltimate.getState().set({ drives: r.drives, ...(r.at ? { at: r.at } : {}), ...(r.info ? { info: r.info } : {}) }); });
  }, [forDisk, host, ult.drives.length, ult.busy]);
  // (what Open in Mimir does: with one file, what it opens that file as)
  const openFiles = mine.filter(e => e.kind !== 'dir');
  const openTip = openFiles.length === 1 ? `Open in Mimir by what it is. ${mimirOpenText(openFiles[0].name, mimirOpenKind(openFiles[0]))}`
    : 'Open the files in Mimir by what each is: a program (a .prg, a .p00, a picture\'s file, a .sid, a snapshot or a cartridge) analysed in the re-assembler with the Analysis overview, a disk image or a tape in Mimir\'s drive or datasette, a source in the Assembler (the Assembler project of its folder), a project file as the project, a SidTracker song or instrument in SidTracker';
  const sendTip = forDisk
    ? `Put the disk image in drive A of the C64 Ultimate on the network${driveA?.bus ? `, device ${driveA.bus} on its serial bus` : ''}${driveA && !driveA.enabled ? ' (switched off on the device: switch it on in the C64 Ultimate window)' : ''}, not in a drive of this computer. A file of the device's own goes in as the file itself, so what the C64 saves is written to it; a file of this computer's is sent as a copy`
    : 'To the C64 Ultimate: a program is run, a cartridge started, a .sid or .mod played, a disk image put in drive A (a file of the device\'s own as the file itself, another as a copy)';
  return (
    <div className="modal-back" onMouseDown={() => { if (menu) setMenu(null); else if (!work && !prompt && !art && !conv) onClose(); }}
      // (a file dropped outside the two sides, on the window or beside it, goes to the side in use: never through to
      // Mimir behind, which would open it)
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'link'; } }} onDrop={onDrop(active)}>
      <div className={cx('modal fm-modal', conv && 'wide')} role="dialog" aria-modal="true" aria-label="Files" onMouseDown={(e) => { e.stopPropagation(); if (menu) setMenu(null); }}>
        <div className="modal-head"><span><Icon name="files" size={15} /> Files: this computer, the C64 Ultimate, and what disks and tapes hold</span>
          <button className="icon-btn" onClick={onClose} disabled={busy} aria-label="Close"><Icon name="x" /></button></div>
        {art ? (
          <DirArt at={art.at} name={art.name} toast={toast} onClose={(changed) => { setArt(null); if (changed) { void reload(0); void reload(1); } }} />
        ) : conv ? (
          <PictureConvert list={conv.list} here={conv.here} other={conv.other} otherInside={conv.otherInside} toast={toast}
            toPaint={onMade && (async (as, list) => { const there = await onMade(as, list); if (there) onClose(); return there; })}
            read={async (id) => { const r = await ask({ op: 'read', at: live.current[conv.from].place, id }); if (!r.ok) { toast(r.error, 'err'); return null; } return r.bytes ?? null; }}
            put={(to, name, bytes, over) => ask({ op: 'put', at: live.current[to === 'here' ? conv.from : conv.from === 0 ? 1 : 0].place, name, bytes, over })}
            onClose={(made) => {
              const from = conv.from, to: 0 | 1 = from === 0 ? 1 : 0;
              setConv(null);
              // (the cursor on what was written; the picture's side is read again when the file went there)
              if (made) { const side = made.to === 'here' ? from : to; setActive(side); patch(from, { sel: new Set() }); void reload(side, made.name); }
            }} />
        ) : (
          <>
            <div className="fm-bar" role="toolbar" aria-label="File commands">
              <button className="btn small" disabled={busy || !mine.length} onClick={() => void copy(false)} title="Copy what is marked (else the row under the cursor) to the other side (F5). Into a disk image or a tape the files go in as C64 files; out of one they become .prg, .seq and .usr files. A name that is there already is left as it is, and the copy gets _copy in its name"><kbd>F5</kbd> Copy</button>
              <button className="btn small" disabled={busy || !mine.length} onClick={() => void copy(true)} title="Move it to the other side (F6): copied, then taken away here"><kbd>F6</kbd> Move</button>
              <button className="btn small" disabled={busy || (!!pane.place.inside && !pane.listing?.inside?.dirs)} onClick={mkdir} title={pane.listing?.inside?.dirs ? 'A new sub-directory in the 1581 disk (F7): a folder of the disk, whole tracks with a directory of their own; or a partition for a program\'s own use' : 'A new folder here (F7)'}><kbd>F7</kbd> New folder</button>
              <button className="btn small" disabled={busy || !mine.length} onClick={remove} title="Remove what is marked (F8 or Delete): this computer's files go to the Recycle Bin; the device's, and a file in a disk image, are gone for good"><kbd>F8</kbd> Delete</button>
              <button className="btn small" disabled={busy || !one} onClick={rename} title="Another name for the row under the cursor (F2)"><kbd>F2</kbd> Rename</button>
              <span className="fm-gap" />
              <button className="btn small" disabled={busy || !!pane.place.inside || (pane.place.dev === 'pc' && pane.place.path === '')} onClick={() => setPrompt({ kind: 'new' })} title="A new, empty disk image (D64, D71, D81), tape (TAP, T64) or Lynx archive in this folder"><Icon name="disk" size={13} /> New disk…</button>
              <button className="btn small" disabled={busy || !artAt} onClick={() => artAt && setArt(artAt)} title="The disk's directory as a C64 lists it: its entries moved, lines of PETSCII graphics drawn between them, the disk's name and ID, names with any bytes (directory art)"><Icon name="grid" size={13} /> Edit directory…</button>
              <button className="btn small" disabled={busy || (!one && !pane.listing?.inside)} onClick={() => (one ? info(one) : placeInfo())} title="What the row under the cursor is; with nothing under it in a disk image, what the image is"><Icon name="hint" size={13} /> Info</button>
              <span className="fm-gap" />
              <button className="btn small" disabled={busy || !mine.some(isProgram)} onClick={() => askMake('pack')} title="Pack the programs marked (else the one under the cursor) with Brokkr (Alt+F5): each into a self-extracting file of its own, or all of them into one, which decrunches itself when it is run, written beside it or on the other side"><Icon name="pack" size={13} /> Pack…</button>
              <button className="btn small" disabled={busy || !mine.some(isProgram)} onClick={() => askMake('unpack')} title="Unpack the packed programs marked (else the one under the cursor) with Sindri (Alt+F9): each is run in an emulated C64 until the program it holds is unpacked, and that program is written beside it or on the other side. Sindri knows Brokkr's files, Exomizer's and the older packers'"><Icon name="expand" size={13} /> Unpack…</button>
              <button className="btn small" disabled={busy || !mine.some(isPicture)} onClick={() => askConvert()} title="Convert the pictures marked (else the one under the cursor) for the C64 (Alt+F6): a PNG, a JPEG, a GIF, a BMP, a WebP, a TIFF, an IFF, a Targa or a PCX, or a part of it, made a C64 picture (hires, multicolour, FLI, interlaced), sprites (rows of eight, in layers) or characters, with the dither, the colours and the adjustments chosen while it is shown"><Icon name="image" size={13} /> Convert…</button>
              <span className="fm-gap" />
              <button className="btn small" disabled={busy || !mine.some(e => e.kind !== 'dir')} onClick={() => void openInMimir(mine)} title={openTip}><Icon name="doc" size={13} /> Open in Mimir</button>
              <button className="btn small" disabled={busy || !canSend || !!ult.busy} onClick={() => void toUltimate()} title={sendTip}><Icon name="ultimate" size={13} /> {sendWhat}</button>
              <span className="grow" />
              <label className="fm-as" title="How a C64 file is written in a folder: as name.prg (.seq, .usr), or as a PC64 file (.p00, .s00, .u00), which keeps the name's own bytes. A relative file (REL) is a .r00 file either way, for its record length to be kept">Out of an image as
                <select value={as} onChange={e => setAs(e.target.value === 'pc64' ? 'pc64' : 'plain')} aria-label="How a C64 file is written in a folder">
                  <option value="plain">name.prg</option><option value="pc64">PC64 (.p00)</option>
                </select></label>
            </div>
            <div className="fm-panes">{side(0)}{side(1)}</div>
            <div className="fm-status" role="status" aria-label="File manager status">
              {work ? (
                <>
                  <span className="fm-work">{work.what}{work.name ? ` ${work.name}` : ''}{work.total ? ` (${Math.min(work.done + 1, work.total)} of ${work.total})` : ''}…</span>
                  {work.total > 0 && <progress value={work.done} max={work.total} />}
                  <button className="btn tiny" onClick={() => void ask({ op: 'cancel', job: work.job })} title="Stop after the file that is on its way: what is done stays done">Stop</button>
                </>
              ) : (
                <span className="fm-keys"><kbd>Tab</kbd> the other side · <kbd>Enter</kbd> into a folder or an image, a program, a source or a .sid opened in Mimir · <kbd>Backspace</kbd> up · <kbd>Ins</kbd> or <kbd>Space</kbd> marks · <kbd>Ctrl+A</kbd> all · <kbd>Ctrl+L</kbd> a path · <kbd>Ctrl+Shift+C</kbd> copies it · <kbd>=</kbd> the other side's place · <kbd>Ctrl+D</kbd> a favourite · drag to the other side copies, with Shift moves · the right button: a row's commands</span>
              )}
            </div>
          </>
        )}
        {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
        {prompt?.kind === 'dir' && <DirAsk ask={prompt} onClose={() => setPrompt(null)} />}
        {prompt?.kind === 'favs' && <FavsEdit favs={favs} onClose={() => setPrompt(null)} onSave={(f) => { setFavs(f); setPrompt(null); toast(f.length ? 'The favourites are kept as they are now' : 'No favourites now', 'ok'); }} />}
        {prompt?.kind === 'make' && <MakeAsk ask={prompt} prefs={makePrefs} inside={!!live.current[prompt.from].place.inside} otherInside={!!live.current[prompt.from === 0 ? 1 : 0].place.inside} onClose={() => setPrompt(null)}
          onLook={async (ids) => { const r = await ask({ op: 'packlook', at: live.current[prompt.from].place, ids }); return r.ok ? r.look ?? null : null; }}
          onGo={(p, start, ids, name) => { setMakePrefs(p); const m = prompt; setPrompt(null); void make(m.op, m.from, ids, m.here == null ? 'other' : m.other == null ? 'here' : p.where, { format: p.format, effort: p.effort, start, one: m.op === 'pack' && p.one && m.list.length > 1, ...(name ? { name } : {}) }); }} />}
        {prompt && prompt.kind !== 'favs' && prompt.kind !== 'make' && prompt.kind !== 'dir' && <Prompt ask={prompt} onClose={() => setPrompt(null)} onNew={(kind, file, name, id) => {
          setPrompt(null);
          void (async () => { const r = await run('Making it', () => ({ op: 'new', at: live.current[active].place, kind, file, name, id })); if (r) { toast(`${r.made} is made, empty: Enter goes into it`, 'ok'); patch(active, { pics: false }); void reload(active, r.made); } })();
        }} />}
      </div>
    </div>
  );
}

/** the favourites edited: named, put in another order, taken out; nothing is kept until Save */
function FavsEdit({ favs, onSave, onClose }: { favs: FmFav[]; onSave: (favs: FmFav[]) => void; onClose: () => void }) {
  const [list, setList] = useState(favs);
  const firstRef = useRef<HTMLInputElement>(null);
  useEffect(() => { firstRef.current?.focus(); firstRef.current?.select(); }, []);
  const ok = list.every(f => f.label.trim()), changed = JSON.stringify(list) !== JSON.stringify(favs);
  const keyOf = (f: FmFav) => `${f.place.dev}|${f.place.inside ? 1 : 0}|${f.place.path}|${(f.place.sub ?? []).join('/')}`;
  return (
    <div className="fm-ask-back" onMouseDown={onClose}>
      <form className="fm-ask fm-favs" role="dialog" aria-label="Favourites" onMouseDown={e => e.stopPropagation()} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}
        onSubmit={(e) => { e.preventDefault(); if (ok && changed) onSave(list.map(f => ({ ...f, label: f.label.trim() }))); }}>
        <h3>Favourites</h3>
        <p>The places in the Go to… list of both sides, in this order. The star beside the list (or <kbd>Ctrl+D</kbd>) makes the place a side is in a favourite, or takes it out.</p>
        {list.length ? (
          <ul className="fm-favs-list" aria-label="The favourites">
            {list.map((f, k) => (
              <li key={keyOf(f)}>
                <div className="fm-favs-row">
                  <input ref={k === 0 ? firstRef : undefined} value={f.label} maxLength={FAV_LABEL_MAX} spellCheck={false} aria-label={`Name of favourite ${k + 1}`}
                    onChange={e => setList(l => l.map((g, j) => (j === k ? { ...g, label: e.target.value } : g)))} />
                  <button type="button" className="icon-btn" disabled={k === 0} onClick={() => setList(l => favMove(l, k, -1))} title="Up in the list" aria-label={`Move ${f.label} up`}><Icon name="up" size={14} /></button>
                  <button type="button" className="icon-btn" disabled={k === list.length - 1} onClick={() => setList(l => favMove(l, k, 1))} title="Down in the list" aria-label={`Move ${f.label} down`}><Icon name="down" size={14} /></button>
                  <button type="button" className="icon-btn" onClick={() => setList(l => l.filter((_, j) => j !== k))} title="Take it out of the favourites (the folder itself is not touched)" aria-label={`Remove ${f.label} from the favourites`}><Icon name="trash" size={14} /></button>
                </div>
                <span className="fm-favs-where mono" title={favWhere(f)}>{favWhere(f)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="fm-note">No favourites left: Save takes them all out.</p>}
        <div className="fm-ask-btns">
          <button type="submit" className="btn primary" disabled={!ok || !changed}>Save</button>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

/** Pack or Unpack asked about: what it takes, how Brokkr packs, where what is made goes and under what name */
function MakeAsk({ ask, prefs, inside, otherInside, onGo, onClose, onLook }: {
  ask: Extract<Ask, { kind: 'make' }>; prefs: MakePrefs; inside: boolean; otherInside: boolean;
  /** `ids`: the programs, in the order they are packed in; `name`: a name typed for the one file written (null: the name it gets) */
  onGo: (prefs: MakePrefs, start: number | null, ids: string[], name: string | null) => void; onClose: () => void;
  /** several programs read before the pack, in the order given: what they come to as one file (null: they could not be read) */
  onLook: (ids: string[]) => Promise<FilesLook | null>;
}) {
  const [p, setP] = useState(prefs), [start, setStart] = useState('');
  const pack = ask.op === 'pack', n = ask.list.length, several = pack && n > 1;
  // one file of several: the order they are put in memory (numbers of ask.list; as the list has them until moved)
  const [order, setOrder] = useState<number[]>(() => ask.list.map((_, i) => i));
  // what they come to together, read for the order `of`; and what the file starts with: what Brokkr finds at $0801
  // ('auto'), one of the programs ('p:' and its number in ask.list), or an address typed
  const [seen, setSeen] = useState<{ look: FilesLook; of: number[] } | null>(null), [startAs, setStartAs] = useState('auto');
  // a name typed for the one file written (null: the name it gets)
  const [name, setName] = useState<string | null>(null);
  const orderKey = order.join(',');
  useEffect(() => {
    if (!several) return;
    let on = true;
    const of = order;
    void onLook(of.map(k => ask.list[k].id)).then((l) => { if (on) setSeen(l ? { look: l, of } : null); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [several, orderKey]);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { okRef.current?.focus(); }, []);
  const look = seen?.look ?? null;
  /** the program of the look that is ask.list's number k (when every program was read) */
  const progOf = (k: number) => (seen && seen.look.programs.length === n ? seen.look.programs[seen.of.indexOf(k)] ?? null : null);
  const move = (i: number, d: -1 | 1) => setOrder((o) => { const t = [...o]; [t[i], t[i + d]] = [t[i + d], t[i]]; return t; });
  // a row dragged with the mouse: the place it is taken from, and the place it would land before (n: after the last)
  const dragFrom = useRef<number | null>(null), [drag, setDrag] = useState<{ from: number; to: number | null } | null>(null);
  /** where a row dropped on the row at i lands: before it, or after it when the pointer is in its lower half */
  const landing = (i: number, e: DragEvent): number => { const r = e.currentTarget.getBoundingClientRect(); return e.clientY > r.top + r.height / 2 ? i + 1 : i; };
  const put = (from: number, to: number) => setOrder((o) => { if (to === from || to === from + 1) return o; const t = [...o], [x] = t.splice(from, 1); t.splice(to > from ? to - 1 : to, 0, x); return t; });
  const dragDone = () => { dragFrom.current = null; setDrag(null); };
  // (a landing that moves nothing is not shown)
  const lands = drag && drag.to != null && drag.to !== drag.from && drag.to !== drag.from + 1 ? drag.to : null;
  // the programs by where they load, lowest first; two that load at the same address stay as they are
  const byLoad = seen && seen.look.programs.length === n ? [...order].sort((a, b) => (progOf(a)?.load ?? 0) - (progOf(b)?.load ?? 0)) : null;
  const isByLoad = byLoad != null && byLoad.every((k, i) => k === order[i]);
  const where = ask.here == null ? 'other' : ask.other == null ? 'here' : p.where, toInside = where === 'here' ? inside : otherInside;
  // several programs: a file for each, or one file that holds them all, in the order chosen
  const one = several && p.one, single = n === 1 || one;
  const list = one ? order.map(k => ask.list[k]) : ask.list, first = list[0];
  const typed = pack && (n === 1 || (one && startAs === 'typed'));
  const picked = one && startAs.startsWith('p:') ? progOf(Number(startAs.slice(2)))?.at ?? null : null;
  // (a program picked whose address is not read yet: the pack waits for it)
  const waiting = one && startAs.startsWith('p:') && picked == null;
  const at = typed ? fmAddress(start) : picked, bad = at != null && Number.isNaN(at);
  const span = (a: number, b: number): string => `$${h4(a)}-$${h4(b - 1)}`;
  // the name of what one file is written as, as the main process makes it: the (first) program's own
  const host = first.kind === 'c64' ? `${first.name}.prg` : first.name.replace(/\.p\d\d$/i, '.prg');
  const out = toInside ? (pack ? c64PackedName : c64UnpackedName)({ name: first.kind === 'c64' ? first.name : first.name.replace(/\.(prg|p\d\d)$/i, '') }).name.toUpperCase() : pack ? filePackedName(host) : fileUnpackedName(host);
  const names = toInside ? `its name with ${pack ? C64_PACKED : C64_UNPACKED} after it` : pack ? 'name-brokkr.prg' : 'name-unpacked.prg';
  // a name typed that is not the one it gets anyway
  const own = single && name != null && name.trim() !== '' && name.trim() !== out ? fileOwnName(name, toInside) : null;
  const nameBad = own && 'error' in own ? own.error : null;
  return (
    <div className="fm-ask-back" onMouseDown={onClose}>
      <form className="fm-ask" role="dialog" aria-label={pack ? 'Pack with Brokkr' : 'Unpack with Sindri'} onMouseDown={e => e.stopPropagation()} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}
        onSubmit={(e) => { e.preventDefault(); if (!bad && !nameBad && !waiting) onGo({ ...p, where }, at, list.map(x => x.id), own && 'name' in own ? name!.trim() : null); }}>
        <h3>{pack ? 'Pack with Brokkr' : 'Unpack with Sindri'}</h3>
        <p>{n === 1 ? <><b className="mono">{first.name}</b> is</> : <>{n} programs ({ask.list.slice(0, 4).map(e => e.name).join(', ')}{n > 4 ? ` and ${n - 4} more` : ''}) are {one ? 'together' : 'each'}</>}
          {one ? ' packed into one self-extracting file: it loads and runs as a program does, decrunches itself, and then they are all in memory, each where it loads, and one of them is started. Brokkr runs the packed file in its emulated C64 and compares before anything is written.'
            : pack ? ' packed into a self-extracting file: it loads and runs as the program does, and decrunches itself first. Brokkr runs each packed file in its emulated C64 and compares before anything is written.'
            : ' run in Sindri\'s emulated C64 until the program it holds is unpacked, and that program is written as a file. Sindri knows Brokkr\'s files, Exomizer\'s and the older packers\'; a program that is not packed is said to be, and nothing is written of it.'}</p>
        {several && <label className="field">Makes<select value={one ? 'one' : 'each'} aria-label="What is made" onChange={e => setP({ ...p, one: e.target.value === 'one' })}>
          <option value="each">A file for each program</option><option value="one">One file of all {n}: loaded together, one started</option></select></label>}
        {one && <div className="field">Order they are put in memory (drag a row, or use its arrows): a later one's bytes are over an earlier one's
          <ol className="fm-order" aria-label="Order of the programs">
            {order.map((k, i) => {
              const e = ask.list[k], g = progOf(k);
              return (
                <li key={e.id} draggable className={cx(drag?.from === i && 'fm-order-drag', lands === i && 'fm-order-before', lands === n && i === n - 1 && 'fm-order-after')}
                  onDragStart={(ev) => { ev.stopPropagation(); dragFrom.current = i; setDrag({ from: i, to: null }); ev.dataTransfer.setData('application/x-mimir-order', e.name); ev.dataTransfer.effectAllowed = 'move'; }}
                  onDragOver={(ev) => { if (dragFrom.current == null) return; ev.preventDefault(); ev.stopPropagation(); ev.dataTransfer.dropEffect = 'move'; const to = landing(i, ev); setDrag(d => (d && d.to !== to ? { ...d, to } : d)); }}
                  onDrop={(ev) => { const from = dragFrom.current; if (from == null) return; ev.preventDefault(); ev.stopPropagation(); put(from, landing(i, ev)); dragDone(); }}
                  onDragEnd={dragDone}>
                  <span className="fm-order-n">{i + 1}</span><span className="mono fm-order-name">{e.name}</span><span className="mono fm-order-at">{g ? span(g.load, g.end) : ''}</span>
                  <button type="button" className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} title="Earlier" aria-label={`Move ${e.name} up`}><Icon name="up" size={14} /></button>
                  <button type="button" className="icon-btn" disabled={i === n - 1} onClick={() => move(i, 1)} title="Later" aria-label={`Move ${e.name} down`}><Icon name="down" size={14} /></button>
                </li>
              );
            })}
          </ol>
          <div className="fm-order-foot"><button type="button" className="btn small" disabled={!byLoad || isByLoad} onClick={() => { if (byLoad) setOrder(byLoad); }}
            title="The program that loads lowest first, the one that loads highest last">Order by load address</button>{isByLoad ? 'They are in the order of where they load.' : ''}</div></div>}
        {pack && <label className="field">Format<select value={p.format} aria-label="Format" onChange={e => setP({ ...p, format: e.target.value as PackFormat })}>{FORMATS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}</select></label>}
        {pack && <label className="field">Effort<select value={p.effort} aria-label="Effort" onChange={e => setP({ ...p, effort: e.target.value as PackEffort })}>{EFFORTS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}</select></label>}
        {one && <label className="field">Starts with, after decrunching<select value={startAs} aria-label="What it starts with" onChange={e => setStartAs(e.target.value)}>
          <option value="auto">{look ? `What Brokkr finds: ${look.auto.text}` : 'What Brokkr finds at $0801'}</option>
          {order.map((k) => { const g = progOf(k); return g && g.at != null && <option key={k} value={`p:${k}`}>{g.name}: {g.what === 'sys' ? 'the SYS of its BASIC line' : 'where it loads'}, ${h4(g.at)}</option>; })}
          <option value="typed">An address typed</option></select></label>}
        {typed && <label className="field">Starts at, after decrunching{one ? '' : ' (empty: Brokkr finds it)'}
          <input value={start} maxLength={6} onChange={e => setStart(e.target.value)} spellCheck={false} placeholder="$080d or 2061" aria-label="Start address" aria-invalid={bad} /></label>}
        {pack && <p className="side-hint">{bad ? 'An address is $0000 to $ffff: $080d in hex, or 2061 as a SYS has it.' : one ? (look ? `Together they fill ${span(look.start, look.end)}${look.zeros ? `, with ${look.zeros} ${look.zeros === 1 ? 'byte' : 'bytes'} between them that ${look.zeros === 1 ? 'is zero' : 'are zeros'}` : ''}.${look.overlaps.length ? '' : ' No two of them overlap.'}` : 'Each is put where it loads, in the order of the list; what lies between them is zeros.') : `${n === 1 ? 'With none given it' : 'Each'} starts with the SYS of its BASIC line, with RUN when it is a BASIC program without one, else where it loads.`}</p>}
        {one && look?.overlaps.slice(0, 3).map(o => <p key={`${o.a}-${o.b}`} className="fm-warn" role="alert">Overlap: {look.programs[o.a].name} and {look.programs[o.b].name} both
          fill <span className="mono">{span(o.start, o.end)}</span>. The bytes there will be {look.programs[o.b].name}'s, which comes later in the order: what {look.programs[o.a].name} has there is lost.</p>)}
        {one && look && look.overlaps.length > 3 && <p className="fm-warn" role="alert">And {look.overlaps.length - 3} more {look.overlaps.length === 4 ? 'pair overlaps' : 'pairs overlap'}.</p>}
        {ask.here != null && ask.other != null
          ? <label className="field">Written<select value={where} aria-label="Where it is written" onChange={e => setP({ ...p, where: e.target.value === 'other' ? 'other' : 'here' })}>
            <option value="here">Beside it, in {ask.here}</option><option value="other">On the other side, in {ask.other}</option></select></label>
          : <p className="side-hint">{ask.here != null ? `Written beside it, in ${ask.here}.` : `Written on the other side, in ${ask.other}: the place it is in cannot be written in.`}</p>}
        {single && <label className="field">Name of the file{one ? ' (as it is: after the first of them)' : ''}
          <input value={name ?? out} maxLength={200} onChange={e => setName(e.target.value)} spellCheck={false} placeholder={out} aria-label="Name of the file written" aria-invalid={!!nameBad} /></label>}
        <p className="side-hint">{single ? nameBad ?? (toInside ? 'A C64 file\'s name is 16 characters at most.' : 'A name of your own gets .prg after it when it does not end so.') : `Each as ${names}.${toInside ? ' A C64 file\'s name is 16 characters: a longer one is cut to make room.' : ''}`}</p>
        <div className="fm-ask-btns">
          <button ref={okRef} type="submit" className="btn primary" disabled={bad || !!nameBad || waiting}>{pack ? 'Pack' : 'Unpack'}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

/** F7 in a 1581 disk: a sub-directory (its name, its tracks), or a partition (its name, its blocks, where it starts) */
function DirAsk({ ask, onClose }: { ask: Extract<Ask, { kind: 'dir' }>; onClose: () => void }) {
  const [part, setPart] = useState(ask.most < 3), [name, setName] = useState(''), [start, setStart] = useState('');
  const [tracks, setTracks] = useState(Math.min(10, ask.most)), [blocks, setBlocks] = useState(Math.min(40, ask.run));
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.focus(), []);
  const m = /^\s*(\d{1,2})\s*[/, ]\s*(\d{1,2})\s*$/.exec(start), from: [number, number] | null = m && +m[1] >= 1 && +m[1] <= 80 && +m[2] < 40 ? [+m[1], +m[2]] : null;
  const startOk = !start.trim() || !!from, n = part ? blocks : tracks, min = part ? 1 : 3, max = part ? ask.run : ask.most;
  const ok = Number.isInteger(n) && n >= min && n <= max, where = ask.sub ? 'sub-directory it is in' : 'disk';
  return (
    <div className="fm-ask-back" onMouseDown={onClose}>
      <form className="fm-ask" role="dialog" aria-label={part ? 'New partition' : 'New sub-directory'} onMouseDown={e => e.stopPropagation()} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}
        onSubmit={(e) => { e.preventDefault(); if (name.trim() && ok && (!part || startOk)) ask.make(part ? { name: name.trim(), blocks, from } : { name: name.trim(), tracks }); }}>
        <h3>{part ? 'New partition' : 'New sub-directory'}</h3>
        <label className="field">Kind<select value={part ? 'part' : 'dir'} onChange={e => setPart(e.target.value === 'part')}>
          <option value="dir" disabled={ask.most < 3}>Sub-directory: a folder of the disk, for files{ask.most < 3 ? ' (no 3 whole free tracks next to each other)' : ''}</option>
          <option value="part">Partition: blocks kept for a program's own use</option></select></label>
        <label className="field">Its name, 16 characters at most<input ref={nameRef} value={name} maxLength={16} onChange={e => setName(e.target.value)} spellCheck={false} /></label>
        <label className="field">{part ? `Its size in blocks: 1 to ${ask.run}, the longest run of free blocks` : `Its size in tracks: 3 to ${ask.most}, the longest run of whole free tracks`}
          <input type="number" value={Number.isFinite(n) ? n : ''} min={min} max={max} step={1} onChange={(e) => { const v = e.target.value === '' ? NaN : Number(e.target.value); if (part) setBlocks(v); else setTracks(v); }} /></label>
        {part && <label className="field">Where it starts, track/sector (1/0); empty: where there is room
          <input value={start} maxLength={7} onChange={e => setStart(e.target.value)} spellCheck={false} aria-invalid={!startOk} /></label>}
        <p className="side-hint">{!ok ? `${min} to ${max} ${part ? 'blocks' : 'tracks'}`
          : !part ? `${n * 40} blocks of the ${where}: ${(n - 1) * 40} for files, its first track for its own directory. A 1581's sub-directory is a partition: its size stays as it is made.`
          : !startOk ? 'A track from 1 to 80 and a sector from 0 to 39, as 1/0'
          : `${n} block${n === 1 ? '' : 's'} of the ${where} no file is put in. What is on them stays as it is.`}</p>
        <div className="fm-ask-btns">
          <button type="submit" className="btn primary" disabled={!name.trim() || !ok || (part && !startOk)}>Make it</button>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

function Prompt({ ask, onClose, onNew }: { ask: Exclude<Ask, { kind: 'favs' | 'make' | 'dir' }>; onClose: () => void; onNew: (kind: FmNewKind, file: string, name: string, id: string) => void }) {
  const [value, setValue] = useState(ask.kind === 'text' ? ask.value : '');
  const [kind, setKind] = useState<FmNewKind>('d64'), [file, setFile] = useState(''), [name, setName] = useState(''), [id, setId] = useState('01');
  const firstRef = useRef<HTMLInputElement>(null), okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (firstRef.current) { firstRef.current.focus(); firstRef.current.select(); } else okRef.current?.focus(); }, []);
  const isDisk = NEW_KINDS.find(k => k.kind === kind)!.disk;
  const stop = (e: KeyboardEvent) => { if (e.key !== 'Escape') e.stopPropagation(); };
  return (
    <div className="fm-ask-back" onMouseDown={onClose}>
      <form className={cx('fm-ask', ask.kind === 'report' && 'wide')} role="dialog" aria-label={ask.kind === 'new' ? 'New disk' : ask.title} onMouseDown={e => e.stopPropagation()} onKeyDown={stop}
        onSubmit={(e) => {
          e.preventDefault();
          if (ask.kind === 'text') { if (value.trim()) ask.run(value.trim()); } else if (ask.kind === 'confirm') ask.run(); else if (ask.kind === 'new') { if (file.trim()) onNew(kind, file.trim(), name, id); } else onClose();
        }}>
        <h3>{ask.kind === 'new' ? 'A new, empty disk, tape or archive' : ask.title}</h3>
        {ask.kind === 'text' && <label className="field">{ask.label}<input ref={firstRef} value={value} maxLength={ask.max} onChange={e => setValue(e.target.value)} spellCheck={false} /></label>}
        {ask.kind === 'confirm' && ask.lines.map((l, i) => <p key={i}>{l}</p>)}
        {ask.kind === 'report' && <ul className="fm-report" aria-label="What was done">{ask.rows.map((r, i) => (
          <li key={i} className={cx(!r.out && 'not')}>
            <div className="fm-report-names mono"><span>{r.name}</span><span aria-hidden="true">→</span><span>{r.out ?? 'nothing written'}</span></div>
            <p>{r.text}</p>
          </li>))}</ul>}
        {ask.kind === 'info' && <dl className="fm-info">{ask.rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd className={cx(/bytes$|^Path$|^In$|^Loads/.test(k) && 'mono')}>{v}</dd></div>)}</dl>}
        {ask.kind === 'new' && (
          <>
            <label className="field">Kind<select value={kind} onChange={e => setKind(e.target.value as FmNewKind)}>{NEW_KINDS.map(k => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select></label>
            <label className="field">The file's name (.{kind} is added)<input ref={firstRef} value={file} maxLength={120} onChange={e => setFile(e.target.value)} spellCheck={false} /></label>
            {(isDisk || kind === 't64') && <label className="field">{isDisk ? 'The disk\'s name, 16 characters at most' : 'The archive\'s name'}<input value={name} maxLength={isDisk ? 16 : 24} onChange={e => setName(e.target.value)} spellCheck={false} /></label>}
            {isDisk && <label className="field">Its ID, two characters<input value={id} maxLength={2} onChange={e => setId(e.target.value)} spellCheck={false} /></label>}
          </>
        )}
        <div className="fm-ask-btns">
          {ask.kind === 'info' || ask.kind === 'report' ? <button ref={okRef} type="submit" className="btn primary">Close</button> : (
            <>
              <button ref={ask.kind === 'confirm' ? okRef : undefined} type="submit" className={cx('btn', ask.kind === 'confirm' && ask.danger ? 'danger' : 'primary')}
                disabled={(ask.kind === 'text' && !value.trim()) || (ask.kind === 'new' && !file.trim())}>{ask.kind === 'new' ? 'Make it' : ask.ok}</button>
              {ask.kind === 'confirm' && ask.alt && <button type="button" className="btn" onClick={ask.alt.run}>{ask.alt.label}</button>}
              <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
