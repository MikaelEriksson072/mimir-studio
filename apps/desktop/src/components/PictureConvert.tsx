/* Convert picture (spec 13.5w): a picture of this computer's (a PNG, a JPEG, a GIF, an IFF …), or a part of it, made a C64
 * picture, sprites or characters, shown in the file manager in place of its two sides. From the left: the picture itself,
 * where the part to convert is marked (PictureArea.tsx); what it is made, as a C64 shows it, drawn again for every setting
 * that is moved; and the settings (PictureSettings.tsx). Convert writes the file beside the picture or on the other side;
 * with several pictures marked, Convert all writes each of them with the same settings. Add to library puts what is made,
 * or all of them, in the library (spec 10.6) with nothing written beside the picture, and To Paint opens it there (10.12).
 * Opened from Paint (PntConvert.tsx) it writes nothing: what it makes is a picture there, a layer of the one that is open, or
 * the frames of one.
 *
 * The conversion itself is the core's (c64/picture-convert.ts, picture-sprites.ts, picture-chars.ts), run in a worker of
 * its own. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as Comlink from 'comlink';
import { BORDERED, C64_COLOR_NAMES, CHAR_MODES, CONV_DITHERS, CONV_FORMATS, CONV_MODES, convArea, convColors, fileStem, libraryStem, LIBRARY_FOLDERS, makePrg, matShape, matSize, readLibraryFile, type BorderMove, type ConvArea, type ConvDither, type Rgba } from '@mimir/core';
import type { FmResult } from '../../shared/ipc';
import { PictureArea } from './PictureArea';
import { BorderLines, useBorderMove } from './PictureBorder';
import { HAS_BG, PictureSettings, Slide } from './PictureSettings';
import { Icon, type IconName } from '../lib/icons';
import { libraryItems, madeText, type Made, type MadeData, type MadeFile, type Shown } from '../lib/convmade';
import { alike, docOfMade, type ConvHow, type PutAs, type ToPaint } from '../lib/paint-made';
import { bordersMissed, CENTRED, CONV_KINDS, CONV_PREFS, convLines, endsShort, hasBorder, jobOf, keepConvPrefs, keptConvPrefs, liesFree, madeName, madeNames, madeSize, movedTo, outOf, overJobOf, overStep, readPcPicture, zonesOfJob, type ConvJob, type ConvKey, type ConvKind, type ConvPrefs } from '../lib/picconv';
import { convLayout, shapedArea, type Size } from '../lib/picarea';
import type { ToastKind } from '../lib/types';
import { sameInLibrary } from '../lib/library';
import { useLibrary } from '../store/library';
import { choosePicture, offerPicture } from '../store/pictures';
import { cx, errorText } from '../lib/util';
import type { PictureApi } from '../workers/picture.worker';

type Toast = (msg: string, kind?: ToastKind) => void;

export interface PictureConvertProps {
  /** the pictures: those marked, else the one under the cursor */
  list: { id: string; name: string }[];
  /** a picture's bytes, read (null: not read, which was said) */
  read: (id: string) => Promise<Uint8Array | null>;
  /** where what is made can be written, as it is said: the place the picture is in, and the other side's (null: it
   *  cannot be written in); `otherInside`: the other side is in a disk image or a tape, where names are a C64's */
  here: string | null; other: string | null; otherInside: boolean;
  /** a file written; the answer's `exists`: one of that name is there, and nothing was written */
  put: (to: 'here' | 'other', name: string, bytes: Uint8Array, over: 'ask' | 'yes') => Promise<FmResult>;
  toast: Toast;
  /** `made`: the file written last, and where */
  onClose: (made: { to: 'here' | 'other'; name: string } | null) => void;
  /** what is made put in Paint; true: it is there, and this view is done with */
  toPaint?: (as: PutAs, list: ToPaint[]) => Promise<boolean>;
  /** opened from Paint: nothing is written */
  from?: FromPaint;
}
export interface FromPaint {
  /** how it is set at first, and where that is kept */
  start: ConvHow; keep: (p: ConvPrefs) => void;
  /** a layer is made anew, in its own place */
  again: boolean;
  /** the picture that is open there: its name, whether something is in it, its palette, the settings that make what it can have as a layer, and why it cannot have what
   *  these make (null: it can) */
  into: string; drawn: boolean; palette: ConvPrefs['tone']['palette']; like: (p: ConvPrefs) => ConvPrefs; why: (p: ConvPrefs) => string | null;
  /** how long each picture is shown, of those that are the frames of an animated one */
  ticks: Map<string, number>;
}

const h4 = (n: number) => n.toString(16).padStart(4, '0').toUpperCase();
const nameOk = (n: string) => n.trim().length > 0 && !/[\\/:*?"<>|]/.test(n) && n.trim() !== '.' && n.trim() !== '..';
// (a picture the core has decoded is plain bytes: the same ones, seen as a canvas has them)
const image = (p: Rgba) => new ImageData((p.data instanceof Uint8ClampedArray ? p.data : new Uint8ClampedArray(p.data.buffer, p.data.byteOffset, p.data.length)) as Uint8ClampedArray<ArrayBuffer>, p.width, p.height);
const KINDS: Record<ConvKind, { label: string; icon: IconName; title: string }> = {
  picture: { label: 'Picture', icon: 'image', title: 'A C64 picture: a bitmap of 320 × 200 in one of the graphics modes, as a file its editors and viewers know' },
  sprites: { label: 'Sprites', icon: 'blocks', title: 'Sprites edge to edge: eight on each raster line, used again for every row below (a multiplexer), and several on top of each other for more colours' },
  chars: { label: 'Chars', icon: 'grid', title: 'A charset and the screen that shows it: 256 different characters of 8 × 8 pixels at most' },
};
/** what is written, as one entry of a list: its files, and what they are made from */
interface Job { name: string; source: string; made: MadeData }
interface OutFile { name: string; bytes: Uint8Array }
const cut3 = (l: string[]) => `${l.slice(0, 3).join('; ')}${l.length > 3 ? `; and ${l.length - 3} more` : ''}`;

export function PictureConvert({ list, read, here, other, otherInside, put, toast, onClose, toPaint, from }: PictureConvertProps) {
  const [prefs, setPrefs] = useState<ConvPrefs>(() => from?.start.prefs ?? keptConvPrefs());
  const [at, setAt] = useState(0);
  const [got, setGot] = useState<{ id: string; width: number; height: number; bmp: ImageBitmap } | null>(null);
  /** the part marked in each picture */
  const [areas, setAreas] = useState<Record<string, ConvArea | null>>(() => (from?.start.area && list[0] ? { [list[0].id]: from.start.area } : {}));
  /** how each lies over the screen and its border, when it has sprites there or is a mat over all of it */
  const [moves, setMoves] = useState<Record<string, BorderMove>>(() => (from?.start.move && list[0] ? { [list[0].id]: from.start.move } : {}));
  const [clear, setClear] = useState<ConvKey | null>(from?.start.clear ?? null);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<(Made & { job: ConvJob }) | null>(null);
  const [working, setWorking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [peek, setPeek] = useState(false);
  /** what of it is shown: all, a layer of the sprites, the charset */
  const [look, setLook] = useState<'all' | 'set' | number>('all');
  const [name, setName] = useState(() => madeName(list[0]?.name ?? '', prefs));
  const [over, setOver] = useState<{ files: OutFile[]; to: 'here' | 'other'; what: string } | null>(null);
  const [tried, setTried] = useState<{ key: string; diffs: Partial<Record<ConvDither, number>>; going: boolean } | null>(null);
  const wrote = useRef<{ to: 'here' | 'other'; name: string } | null>(null);

  const { kind } = prefs, entry = list[at], area = entry ? areas[entry.id] ?? null : null, borders = hasBorder(prefs), free = liesFree(prefs), move = (entry && moves[entry.id]) || CENTRED;
  // (the picture of the one chosen: another's is put away as soon as it is no longer the one)
  const src = got && got.id === entry?.id ? got : null;
  const o = prefs.picture, info = CONV_FORMATS[o.format], mode = info.mode, m = CONV_MODES[mode];
  const keep = from?.keep ?? keepConvPrefs;
  useEffect(() => { keep(prefs); }, [prefs, keep]);
  const whole = useMemo<Size>(() => ({ width: src?.width ?? 320, height: src?.height ?? 200 }), [src]);
  // (made anew only when something of it changes: a conversion is asked for each new one)
  const own = prefs[kind], tone = prefs.tone;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- what is made goes by these; where it is written does not count
  const job = useMemo(() => jobOf(prefs, whole, area, clear, move), [kind, own, tone, whole, area, kind === 'picture' ? null : clear, free ? move : null]);
  const overJob = overJobOf(job);
  const setMove = useCallback((m: BorderMove) => { if (entry) setMoves(s => ({ ...s, [entry.id]: m })); }, [entry]);
  const setArea = useCallback((a: ConvArea | null) => { if (entry) setAreas(s => ({ ...s, [entry.id]: a })); }, [entry]);

  const where: 'here' | 'other' = here == null ? 'other' : other == null ? 'here' : prefs.where;
  const inC64 = where === 'other' && otherInside, out = outOf(prefs), exts = out ? out.exts : [info.ext];
  // (a source is a text of this computer's: a disk image has no use for it)
  const noText = inC64 && exts[0] === 'asm';
  const target = where === 'other' ? other : here;

  /* ---- the worker: one conversion at a time, the latest asked for ---- */
  const remote = useRef<Comlink.Remote<PictureApi> | null>(null);
  const alive = useRef(true);
  const run = useRef<{ busy: boolean; next: ConvJob | null; gen: number }>({ busy: false, next: null, gen: 0 });
  useEffect(() => {
    alive.current = true;
    const w = new Worker(new URL('../workers/picture.worker.ts', import.meta.url), { type: 'module', name: 'mimir-picture' });
    remote.current = Comlink.wrap<PictureApi>(w);
    run.current = { busy: false, next: null, gen: run.current.gen + 1 };
    return () => { alive.current = false; remote.current?.[Comlink.releaseProxy](); remote.current = null; w.terminate(); };
  }, []);
  const pump = useCallback(() => {
    const r = run.current, api = remote.current;
    if (r.busy || !r.next || !api) return;
    const next = r.next, gen = r.gen;
    r.next = null; r.busy = true; setWorking(true);
    api.convert(next).then(
      (it) => { if (alive.current && gen === run.current.gen && it) { setMade({ ...it, job: next }); setProblem(null); } },
      (e) => { if (alive.current && gen === run.current.gen) setProblem(`It could not be converted: ${errorText(e)}`); },
    ).finally(() => {
      if (run.current !== r) return;
      r.busy = false;
      if (r.next) pump(); else if (alive.current) setWorking(false);
    });
  }, []);

  /* ---- the picture read and decoded ---- */
  const reader = useRef(read);
  reader.current = read;
  useEffect(() => {
    let on = true, bmp: ImageBitmap | null = null;
    run.current.gen++; run.current.next = null;
    setGot(null); setProblem(null); setMade(null); setTried(null); setPicking(false); setPeek(false);
    void (async () => {
      if (!entry) return;
      const bytes = await reader.current(entry.id);
      if (!on) return;
      if (!bytes) { setProblem(`${entry.name} could not be read`); return; }
      const img = await readPcPicture(bytes, entry.name);
      if (!on) return;
      if ('problem' in img) { setProblem(`${entry.name}: ${img.problem}`); return; }
      const size = { id: entry.id, width: img.width, height: img.height };
      // (one to look at and mark in; the worker gets the pixels themselves)
      bmp = await createImageBitmap(image(img), { colorSpaceConversion: 'none' });
      if (!on) { bmp.close(); return; }
      await remote.current?.source(Comlink.transfer(img, [img.data.buffer as ArrayBuffer]));
      if (on) setGot({ ...size, bmp });
    })().catch((e) => { if (on) setProblem(`${entry?.name ?? 'The picture'}: ${errorText(e)}`); });
    return () => { on = false; bmp?.close(); };
  }, [entry]);
  useEffect(() => { if (!src) return; run.current.next = job; pump(); }, [src, job, pump]);
  const fresh = !!made && made.job === job && !working;

  /* ---- the part marked, and the shape it keeps ---- */
  const size = madeSize(job), follows = kind !== 'picture' && !free && prefs[kind].follow, shape = prefs.keep[kind] && !follows ? size.width / size.height : null;
  // (another number of sprites or cells, or a shape to keep: the mark gets it. Another kind only looks at it: it is as it
  // was drawn when one comes back)
  const shapeWas = useRef({ kind, shape });
  useEffect(() => {
    const was = shapeWas.current;
    shapeWas.current = { kind, shape };
    if (shape != null && was.kind === kind && was.shape !== shape && area && src) setArea(shapedArea(area, whole, shape));
  }, [kind, shape, area, src, whole, setArea]);
  const lines = useMemo(() => convLines(job, whole), [job, whole]);
  const part = src ? convArea(whole, area) : null;

  // (the file's name follows the picture and what it is made, until it is typed over)
  const typed = useRef(false), ownName = madeName(entry?.name ?? '', prefs);
  useEffect(() => { typed.current = false; }, [entry]);
  useEffect(() => { if (entry && !typed.current) setName(ownName); }, [entry, ownName]);
  const names = madeNames(name.trim(), exts);

  /* ---- what is made, drawn ---- */
  const cv = useRef<HTMLCanvasElement | null>(null);
  const shownLook = made && look !== 'all' && (look === 'set' ? !!made.set : !!made.layers[look]) ? look : 'all';
  const escMove = useRef<(() => boolean) | null>(null), moving = useBorderMove({ cv, job: overJob, picture: src?.bmp ?? null, move, onMove: setMove, fresh, onPeek: setPeek, esc: escMove });
  const pic: Shown | null = !made ? null : peek ? made.aim : shownLook === 'set' ? made.set : shownLook === 'all' ? made.c64 : made.layers[shownLook];
  const rgb = convColors(made?.job.opts.palette ?? tone.palette);
  const flicker = prefs.flicker && !!made && made.frames.length === 2 && !peek;
  useLayoutEffect(() => {
    const c = cv.current, ctx = c?.getContext('2d');
    // (moved now: the picture itself is drawn over the screen, PictureBorder.tsx)
    if (!c || !ctx || !made || !pic || moving.moving) return;
    if (c.width !== pic.width || c.height !== pic.height) { c.width = pic.width; c.height = pic.height; }
    if (!flicker) { ctx.putImageData(image(pic), 0, 0); return; }
    const two = made.frames.map((f) => {
      const d = new Uint8ClampedArray(f.length * 4);
      for (let i = 0; i < f.length; i++) { const q = rgb[f[i]]; d[i * 4] = q[0]; d[i * 4 + 1] = q[1]; d[i * 4 + 2] = q[2]; d[i * 4 + 3] = 255; }
      return image({ width: pic.width, height: pic.height, data: d });
    });
    // (a frame of each for 20 ms, as a PAL C64 shows them)
    let raf = 0, shown = -1;
    const tick = (t: number) => { const k = Math.floor(t / 20) & 1; if (k !== shown) { shown = k; ctx.putImageData(two[k], 0, 0); } raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [made, pic, flicker, rgb, moving.moving]);

  /* ---- the room the two pictures share ---- */
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 }), viewRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    const see = () => setRoom(r => (r.width === v.clientWidth && r.height === v.clientHeight ? r : { width: v.clientWidth, height: v.clientHeight }));
    see();
    const ob = new ResizeObserver(see);
    ob.observe(v);
    return () => ob.disconnect();
  }, []);
  const big: Size = pic ?? (free ? { width: BORDERED.width, height: BORDERED.height } : kind === 'picture' ? { width: 320, height: 200 } : size), dpr = window.devicePixelRatio || 1;
  const { beside, right, scale } = convLayout(room, kind === 'sprites' && !free, big, prefs.zoom, dpr, free);
  const grid = (kind !== 'picture' || borders) && prefs.grid[kind];
  const zones = useMemo(() => zonesOfJob(job, whole), [job, whole]), short = useMemo(() => endsShort(job, whole), [job, whole]), missed = useMemo(() => bordersMissed(job, whole), [job, whole]);
  // (sprites or cells, where they meet; the charset's own characters)
  const step: Size | null = kind === 'picture' ? null : shownLook === 'set' ? { width: 8, height: 8 } : kind === 'sprites' ? { width: 24 * (prefs.sprites.wide ? 2 : 1), height: 21 * (prefs.sprites.tall ? 2 : 1) } : { width: 8, height: 8 };
  const every = (n: number, by: number) => Array.from({ length: Math.max(0, Math.ceil(n / by) - 1) }, (_, i) => (i + 1) * by);
  const gridPath = step && grid && !peek ? `${every(big.width, step.width).map(x => `M${x} 0V${big.height}`).join('')}${every(big.height, step.height).map(y => `M0 ${y}H${big.width}`).join('')}` : '';

  /* ---- the dithers compared ---- */
  const triedKey = useMemo(() => JSON.stringify({ ...job.opts, dither: '', kind: job.kind, border: job.kind === 'picture' ? job.border : null, n: src?.id, w: src?.width, h: src?.height, at }), [job, src, at]);
  const triedRef = useRef(triedKey);
  triedRef.current = triedKey;
  const tryAll = async () => {
    const api = remote.current, key = triedKey, j = job;
    if (!api || !src) return;
    const diffs: Partial<Record<ConvDither, number>> = {};
    setTried({ key, diffs, going: true });
    for (const d of CONV_DITHERS) {
      const v = await api.diff({ ...j, opts: { ...j.opts, dither: d.value } } as ConvJob).catch(() => null);
      if (!alive.current || triedRef.current !== key) return;
      if (v != null) diffs[d.value] = v;
      setTried({ key, diffs: { ...diffs }, going: true });
    }
    setTried({ key, diffs: { ...diffs }, going: false });
  };
  const shownTried = tried && tried.key === triedKey ? tried : null;
  const best = shownTried ? CONV_DITHERS.map(d => d.value).filter(d => shownTried.diffs[d] != null).sort((a, b) => shownTried.diffs[a]! - shownTried.diffs[b]!)[0] : undefined;

  /* ---- written ---- */
  const placeOf = (to: 'here' | 'other') => (to === 'other' ? other : here);
  /** a job's files, by their names (in a disk image one with no load address of its own gets it: a C64 loads it there) */
  const filesOf = async (j: Job, to: 'here' | 'other'): Promise<OutFile[]> => {
    const api = remote.current;
    if (!api) return [];
    const got: MadeFile[] = await api.files(j.made, prefs.out, j.source), all = madeNames(j.name, exts), c64 = to === 'other' && otherInside;
    return got.map((f, i) => ({ name: all[i], bytes: c64 && f.load != null ? makePrg(f.load, f.bytes) : f.bytes }));
  };
  /** files written; those that are there already are asked about, all at once. `what`: what one job's files are, said */
  const write = async (files: OutFile[], to: 'here' | 'other', ow: 'ask' | 'yes', what: string) => {
    const there: OutFile[] = [], did: string[] = [], not: string[] = [];
    for (const [k, f] of files.entries()) {
      setBusy(`Writing ${f.name}${files.length > 1 ? ` (${k + 1} of ${files.length})` : ''}`);
      const r = await put(to, f.name, f.bytes, ow);
      if (!r.ok) { not.push(`${f.name}: ${r.error}`); continue; }
      if (r.exists?.length) { there.push(f); continue; }
      did.push(r.made ?? f.name);
      wrote.current = { to, name: r.made ?? f.name };
      // (the Assembler's templates show a C64 picture: Macros and code → Templates)
      if (kind === 'picture' && f.name.toLowerCase().endsWith(`.${info.ext}`)) offerPicture(f.name, f.bytes, placeOf(to) ?? '');
      if (r.not?.length) not.push(...r.not);
    }
    if (!alive.current) return;
    setBusy(null);
    const n = did.length, place = placeOf(to);
    if (n && kind === 'picture' && !borders) toast(n === 1 ? `${did[0]} is written in ${place ?? 'its place'}: ${info.label}, ${info.size} bytes, loads at $${h4(info.load)}` : `${n} pictures are written in ${place ?? 'their place'} as ${info.label}`, 'ok');
    else if (n) toast(what && n <= exts.length ? `${n === 1 ? `${did[0]} is` : `${did.slice(0, -1).join(', ')} and ${did[n - 1]} are`} written in ${place ?? 'its place'}: ${what}` : `${n} files are written in ${place ?? 'their place'}`, 'ok');
    if (not.length) toast(cut3(not), n || there.length ? 'warn' : 'err');
    if (there.length) setOver({ files: there, to, what });
  };
  const saidOf = (j: Pick<Job, 'made'>) => { const t = madeText(j.made); return t && out?.value === 'prg' ? `${t}. RUN shows ${borders ? 'it' : 'them'}` : t; };
  const mine = (): Job => ({ name: name.trim(), source: entry.name, made: { file: made!.file, mat: made!.mat, chars: made!.chars, border: made!.border } });
  const failed = (e: unknown) => { if (!alive.current) return; setBusy(null); toast(`It could not be written: ${errorText(e)}`, 'err'); };
  const convert = () => {
    if (!made || !fresh || busy || !target || noText || !nameOk(name)) return;
    const j = mine();
    setBusy(`Making ${j.name}`);
    void filesOf(j, where).then(f => write(f, where, 'ask', saidOf(j))).catch(failed);
  };
  /** every picture of the list converted with the settings as they are, each under its own name (null: the view was
   *  closed meanwhile); what was not converted is said. `frames`: as the frames of one picture, with the colours they share as
   *  the first one has them, and the part of it and the place of the one that is shown where they have none of their own */
  const eachConverted = async (frames = false): Promise<(Job & { id: string })[] | null> => {
    const api = remote.current;
    if (!api) return null;
    const jobs: (Job & { id: string })[] = [], not: string[] = [];
    let set = frames ? alike(prefs, null) : prefs;
    for (const [k, e] of list.entries()) {
      setBusy(`Converting ${e.name} (${k + 1} of ${list.length})`);
      try {
        if (!frames && k === at && made && fresh) { jobs.push({ ...mine(), id: e.id, name: nameOk(name) ? name.trim() : madeName(e.name, prefs) }); continue; }
        const bytes = await reader.current(e.id);
        if (!alive.current) return null;
        if (!bytes) { not.push(`${e.name}: not read`); continue; }
        const img = await readPcPicture(bytes, e.name);
        if ('problem' in img) { not.push(`${e.name}: ${img.problem}`); continue; }
        const job1 = jobOf(set, img, areas[e.id] ?? (frames ? area : null), clear, moves[e.id] ?? (frames ? move : undefined)), it = { id: e.id, name: madeName(e.name, prefs), source: e.name, made: await api.once(Comlink.transfer(img, [img.data.buffer as ArrayBuffer]), job1) };
        if (frames && !jobs.length) set = alike(prefs, docOfMade(forPaint(it, null)));
        jobs.push(it);
      } catch (err) { not.push(`${e.name}: ${errorText(err)}`); }
      if (!alive.current) return null;
    }
    if (not.length) toast(`Not converted: ${cut3(not)}`, 'warn');
    return jobs;
  };
  /** what was made, as Paint takes it; `bytes`: the picture's own file, which a layer keeps to be made from again */
  const forPaint = (j: Job & { id: string }, bytes: Uint8Array | null): ToPaint => ({
    name: fileStem(j.name), source: j.source, bytes, made: j.made, ticks: from?.ticks.get(j.id) ?? null,
    how: { prefs, area: areas[j.id] ?? null, move: free ? moves[j.id] ?? null : null, clear: kind === 'picture' ? null : clear },
  });
  const putThere = async (as: PutAs) => {
    if (busy || !toPaint || !src || (as !== 'frames' && (!made || !fresh))) return;
    setBusy('Putting it in Paint');
    try {
      const jobs = as === 'frames' ? await eachConverted(true) : [{ ...mine(), id: entry.id, name: nameOk(name) ? name.trim() : entry.name }];
      if (!jobs) return;
      setBusy('Putting it in Paint');
      if (jobs.length && await toPaint(as, jobs.length === 1 && as !== 'frames' ? [forPaint(jobs[0], await reader.current(entry.id))] : jobs.map(j => forPaint(j, null)))) return;
    } catch (e) { toast(`It could not be put in Paint: ${errorText(e)}`, 'err'); }
    if (alive.current) setBusy(null);
  };
  const convertAll = async () => {
    if (busy || !target || noText) return;
    try {
      const jobs = await eachConverted();
      if (!jobs) return;
      const files: OutFile[] = [];
      for (const j of jobs) files.push(...await filesOf(j, where));
      if (files.length) await write(files, where, 'ask', jobs.length === 1 ? saidOf(jobs[0]) : ''); else setBusy(null);
    } catch (e) { failed(e); }
  };
  /** what is made put in the library, each under its name: a picture in its format, sprites and characters as one file with
   *  their colours; one it has already is left as it is */
  const toLibrary = async (jobs: Job[]) => {
    const lib = useLibrary.getState(), did: string[] = [], had: string[] = [], not: string[] = [];
    let folder = LIBRARY_FOLDERS.bitmaps, total = 0;
    try {
      if (!lib.listing) await lib.load();
      for (const [k, j] of jobs.entries()) {
        setBusy(`Adding ${j.name} to the library${jobs.length > 1 ? ` (${k + 1} of ${jobs.length})` : ''}`);
        // (the extension typed or not: the name is what comes before it)
        const stem = j.name.toLowerCase().endsWith(`.${exts[0]}`) ? j.name.slice(0, -exts[0].length - 1).trim() || 'picture' : j.name;
        for (const it of libraryItems(j.made, stem, o.format, info.ext)) {
          total++; folder = LIBRARY_FOLDERS[it.kind];
          try {
            const r = readLibraryFile(it.kind, `x.${it.ext}`, it.bytes);
            if ('problem' in r) throw new Error(r.problem);
            let item = sameInLibrary(useLibrary.getState().listing?.items ?? [], it.kind, r.pic ? it.bytes : r.data);
            if (item) had.push(item.file);
            else {
              const from = { text: fileStem(j.source), file: j.source };
              item = (await lib.add({ kind: it.kind, stem: libraryStem(it.name, from), ...(it.format ? { format: it.format } : {}), bytes: it.bytes, entry: { name: it.name, from, ...(it.mc != null ? { mc: it.mc } : {}), ...(it.colors ? { colors: it.colors } : {}) } })).item;
              did.push(item.file);
            }
            // (the Assembler's template of its mode has a picture chosen, as one that is written)
            if (it.kind === 'bitmaps') choosePicture(item.file, it.bytes, `l:${item.file}`);
          } catch (e) { not.push(`${it.name}: ${errorText(e)}`); }
        }
      }
    } finally { if (alive.current) setBusy(null); }
    const thing = kind === 'picture' ? 'picture' : kind === 'chars' ? 'picture' : 'sprites', many = kind === 'sprites' ? 'pictures of sprites' : kind === 'chars' ? 'pictures of characters' : 'pictures';
    if (did.length > 1 && borders) toast(`${did.length} files are added to the library: ${jobs.length === 1 ? 'the picture' : 'the pictures'} in ${LIBRARY_FOLDERS.bitmaps}, the border's sprites in ${LIBRARY_FOLDERS.sprites}`, 'ok');
    else if (did.length) toast(did.length === 1 ? `Added to the library: ${folder}\\${did[0]}` : `${did.length} ${many} are added to the library's ${folder}${kind === 'picture' ? ` as ${info.label}` : ''}`, 'ok');
    if (had.length) toast(had.length === 1 && total === 1 ? `The library has ${kind === 'sprites' ? 'these' : 'this'} ${thing} already: ${folder}\\${had[0]}` : `The library has ${had.length} of them already`, 'info');
    if (not.length) toast(`Not added to the library: ${cut3(not)}`, 'err');
    if (!total) toast('Nothing is drawn in the sprites: nothing is added to the library', 'info');
  };
  const addToLibrary = () => { if (made && fresh && !busy && nameOk(name) && entry) void toLibrary([mine()]); };
  const addAllToLibrary = async () => {
    if (busy) return;
    const jobs = await eachConverted();
    if (jobs?.length) await toLibrary(jobs); else if (jobs) setBusy(null);
  };

  const close = useCallback(() => onClose(wrote.current), [onClose]);
  const esc = useRef<(() => boolean) | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      // (a number half typed is put back by its own field; while it works there is nothing to leave, and Paint may be asking something)
      if (e.key !== 'Escape' || busy || (e.target instanceof HTMLElement && e.target.dataset.draft != null)) return;
      e.preventDefault(); e.stopPropagation();
      if (over) setOver(null); else if (escMove.current?.() || esc.current?.()) return; else if (picking) setPicking(false); else close();
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [over, busy, picking, close]);

  /** the settings as they are at first; what is made of the picture and written stays */
  const first: ConvPrefs = { ...prefs, tone: from ? { ...CONV_PREFS.tone, palette: from.palette } : CONV_PREFS.tone, ...(kind === 'picture' ? { picture: { ...CONV_PREFS.picture, format: o.format, border: { ...CONV_PREFS.picture.border, side: o.border.side, ends: o.border.ends } } } : kind === 'sprites' ? { sprites: CONV_PREFS.sprites } : { chars: { ...CONV_PREFS.chars, mode: prefs.chars.mode } }) };
  const changed = JSON.stringify([first.tone, first[kind]]) !== JSON.stringify([tone, own]) || (kind !== 'picture' && !!clear) || (free && !!entry && !!moves[entry.id] && move !== CENTRED);
  const usedN = made ? Array.from({ length: 16 }, (_, c) => (made.used >> c) & 1).reduce<number>((a, b) => a + b, 0) : 0;
  const cut = inC64 && !noText && names.some((n, i) => [...(i || !/\.prg$/i.test(n) ? n : n.slice(0, -4))].length > 16);
  const noBg = kind === 'picture' && !HAS_BG.includes(mode), can = !!target && !noText;
  const shapeOf = borders ? (o.border.side && o.border.ends ? 'the screen with its borders' : 'the screen with the border opened') : free ? 'the screen with its borders' : kind === 'picture' ? 'the C64\'s screen' : kind === 'sprites' ? 'the sprites' : 'the characters';

  const lay = matShape(job.kind === 'sprites' ? job.opts : prefs.sprites);
  const facts = () => {
    const rows: [string, React.ReactNode][] = [];
    if (borders) {
      const b = made?.border && fresh ? made.border : null, n = b ? b.sprites.map(s => s.length / 64) : [], all = n.reduce((x, y) => x + y, 0), side = zones.some(z => z.what === 'side'), ends = zones.some(z => z.what === 'ends');
      rows.push(['Sprites', b ? <><b data-count>{all}</b>: {side ? `${n[0]} at the sides` : ''}{side && ends ? ', ' : ''}{ends ? `${n[n.length - 1]} above and below` : ''}, {all * 64} bytes</> : '…'],
        ['On screen', side ? `the border is opened on every line${ends ? ', and above and below' : ''}: the program goes along with the beam, and ${ends ? 'nearly all' : 'two thirds'} of a C64's time goes to it` : 'the border is opened above and below, and the program has most of its time left'], ['Mode', `${m.label}: ${m.what}`]);
    } else if (kind === 'picture') {
      rows.push(['File', `${info.label} (.${info.ext}), ${info.size} bytes, loads at $${h4(info.load)}`], ['Mode', `${m.label}: ${m.what}`]);
    } else if (kind === 'sprites') {
      const s = lay, n = s.hires + s.multi, px = matSize(s), all = s.cols * s.rows * n;
      rows.push(['Sprites', <><b data-count>{all}</b>: {s.cols} × {s.rows}{n > 1 ? `, ${n} on top of each other` : ''}, {px.width} × {px.height} pixels, {all * 64} bytes{made?.mat && fresh && made.empty ? `. ${made.empty} of them draw${made.empty === 1 ? 's' : ''} nothing` : ''}</>]);
      rows.push(['On screen', free ? `the C64's 8 sprites used ${s.rows} times over, and the borders opened on every line: the program goes along with the beam, and nearly all of a C64's time goes to it` : s.rows > 1 ? `the C64's 8 sprites used ${s.rows} times over, a row at a time (a multiplexer)` : 'no more than the C64\'s 8 sprites: nothing has to be multiplexed']);
    } else {
      const c = CHAR_MODES[prefs.chars.mode];
      rows.push(['Chars', made?.chars && fresh ? <><b data-count>{made.chars.chars.length / 8}</b> of {c.max}{made.asked * 8 > made.chars.chars.length ? `: it asked for ${made.asked}, and the others are drawn with those most like them` : ''}</> : '…']);
      rows.push(['Screen', `${size.width / 8} × ${size.height / 8} cells, ${size.width} × ${size.height} pixels`]);
    }
    if (made && fresh) rows.push(['Colours', `${usedN} of the 16 used${noBg ? '' : `, background ${made.bg} (${C64_COLOR_NAMES[made.bg]})`}`],
      ['Off by', <span title="How far what the C64 shows is from the picture aimed at, as the eye sees it from a little away: 0 the same, 100 black for white"><b data-diff>{made.diff.toFixed(2)}</b> (0: the same picture)</span>]);
    if (kind === 'picture' && m.frames === 2) rows.push(['Frames', <label className="pcv-check"><input type="checkbox" checked={prefs.flicker} onChange={e => setPrefs(s => ({ ...s, flicker: e.target.checked }))} /> Shown in turn, as a C64 does (it flickers)</label>]);
    return rows.map(([t, v]) => <div key={t}><dt>{t}</dt><dd>{v}</dd></div>);
  };

  const layers = kind === 'sprites' && made ? made.layers.length : 0, noLayer = from?.why(prefs) ?? null, layerFirst = !!from && (from.again || (from.drawn && !noLayer));
  const resetBtn = <button className="btn" disabled={!changed} onClick={() => { setPrefs(first); setClear(null); if (entry) setMoves(s => { const { [entry.id]: _, ...rest } = s; return rest; }); }} title={`Every setting as it was at first; ${kind === 'picture' ? 'the mode and the file stay' : kind === 'chars' ? 'the mode and what is written stay' : 'what is written stays'}, and so does the part marked`}><Icon name="reset" size={13} /> Reset</button>;
  return (
    <div className="pcv" role="group" aria-label="Convert picture">
      <div className="pcv-head">
        {!from && <button className="btn small" onClick={close} disabled={!!busy} title="Back to the files (Esc)"><Icon name="left" size={13} /> Files</button>}
        <b>Convert to</b>
        <span className="seg pcv-kinds" role="radiogroup" aria-label="What the picture is made">
          {CONV_KINDS.map(k => <button key={k} type="button" role="radio" aria-checked={kind === k} className={cx(kind === k && 'on')} title={KINDS[k].title} onClick={() => { setPicking(false); setPrefs(s => ({ ...s, kind: k })); }}><Icon name={KINDS[k].icon} size={13} /> {KINDS[k].label}</button>)}
        </span>
        <span className="pcv-sub">{entry?.name}{src ? ` · ${src.width} × ${src.height}` : ''}</span>
        {list.length > 1 && (
          <span className="pcv-nav" role="group" aria-label="The pictures marked">
            <button className="btn small" disabled={at === 0 || !!busy} onClick={() => setAt(at - 1)} aria-label="The picture before"><Icon name="prev" size={13} /></button>
            <span>{at + 1} of {list.length}</span>
            <button className="btn small" disabled={at >= list.length - 1 || !!busy} onClick={() => setAt(at + 1)} aria-label="The next picture"><Icon name="prev" size={13} className="pcv-next" /></button>
          </span>
        )}
        <span className="grow" />
      </div>
      <div className="pcv-body">
        <div className="pcv-left">
          <div ref={viewRef} className={cx('pcv-view', beside ? 'beside' : 'below')} style={beside ? { gridTemplateColumns: `minmax(0, 1fr) ${right}px` } : undefined}>
            {problem ? <div className="pcv-problem" role="alert"><p>{problem}</p></div> : (
              <>
                <div className="pcv-src">
                  {src && entry ? (
                    <PictureArea key={entry.id} picture={src.bmp} area={area} onArea={setArea} shape={shape} lines={grid ? lines : { ...lines, x: [], y: [] }} picking={picking} esc={esc}
                      onPick={(c) => { setPicking(false); if (c) setClear(c); else toast('The picture is see-through there itself: nothing is drawn', 'info'); }}>
                      {(!follows || list.length > 1) && <div className="pca-row">
                        {!follows && <label className="pcv-check" title={`A part marked is always as wide to its height as ${shapeOf}, so all of it is drawn and all of the room is used`}><input type="checkbox" checked={prefs.keep[kind]} onChange={e => setPrefs(s => ({ ...s, keep: { ...s.keep, [kind]: e.target.checked } }))} /> Keep the shape of {shapeOf}</label>}
                        {list.length > 1 && <button type="button" className="btn tiny" title={free ? 'The same part marked in every one of the pictures, and each lying as this one over the border' : area ? 'This part marked in every one of the pictures' : 'All of every one of the pictures converted: no part marked in them'} onClick={() => { setAreas(Object.fromEntries(list.map(l => [l.id, area]))); if (free) setMoves(Object.fromEntries(list.map(l => [l.id, move]))); }}>The same in all {list.length}</button>}
                      </div>}
                      {kind !== 'picture' && (
                        <div className="pca-row pcv-clear">
                          <button type="button" className={cx('btn tiny', picking && 'on')} aria-pressed={picking} onClick={() => setPicking(!picking)} title="Click a colour in the picture, its background perhaps: nothing is drawn where the picture has it. What is see-through in the picture itself always is"><Icon name="pipette" size={12} /> See-through colour</button>
                          {clear ? (
                            <>
                              <span className="pcv-swatch" role="img" aria-label="The colour that is see-through" title={`Red ${clear[0]}, green ${clear[1]}, blue ${clear[2]}`} style={{ background: `rgb(${clear.join(',')})` }} />
                              <button type="button" className="btn tiny" onClick={() => setClear(null)} title="No colour is see-through">None</button>
                              <Slide label="Nearness" title="How near that colour others have to be to be see-through too." value={kind === 'sprites' ? prefs.sprites.near : prefs.chars.near} min={0} max={1} step={0.01} base={0.1} show={v => String(Math.round(v * 100))} onChange={near => setPrefs(s => (s.kind === 'sprites' ? { ...s, sprites: { ...s.sprites, near } } : { ...s, chars: { ...s.chars, near } }))} />
                            </>
                          ) : <span className="pcv-what">{picking ? 'Click it in the picture' : 'none: as the picture is'}</span>}
                        </div>
                      )}
                    </PictureArea>
                  ) : <p className="pcv-what">Reading {entry?.name}…</p>}
                </div>
                <div className="pcv-res">
                  <div className="pcv-res-head">
                    <span className="pcv-cap">{peek ? 'The picture it aims at' : shownLook === 'set' ? 'The charset' : moving.moving ? 'The picture moved over the screen' : free ? 'As a C64 shows it, with its border' : 'As a C64 shows it'}{kind === 'picture' && m.frames === 2 && !peek && !borders ? (prefs.flicker ? ': its two frames in turn' : ': its two frames blended') : ''}{working || !made ? <span className="pcv-working"> · converting…</span> : null}</span>
                    <span className="grow" />
                    {layers > 1 && (
                      <span className="seg" role="radiogroup" aria-label="Which layer is shown">
                        <button type="button" role="radio" aria-checked={shownLook === 'all'} className={cx(shownLook === 'all' && 'on')} onClick={() => setLook('all')}>All</button>
                        {Array.from({ length: layers }, (_, k) => <button key={k} type="button" role="radio" aria-checked={shownLook === k} aria-label={`Layer ${k + 1}`} className={cx(shownLook === k && 'on')} onClick={() => setLook(k)} title={`Layer ${k + 1} alone: ${k < lay.hires ? 'hires' : 'multicolour'}${k === 0 ? ', in front' : k === layers - 1 ? ', at the back' : ''}`}>{k + 1}</button>)}
                      </span>
                    )}
                    {kind === 'chars' && (
                      <span className="seg" role="radiogroup" aria-label="Which is shown">
                        <button type="button" role="radio" aria-checked={shownLook !== 'set'} className={cx(shownLook !== 'set' && 'on')} onClick={() => setLook('all')}>Screen</button>
                        <button type="button" role="radio" aria-checked={shownLook === 'set'} className={cx(shownLook === 'set' && 'on')} onClick={() => setLook('set')} title="The characters themselves, 32 in a row, each in the colours of the first cell it is in">Charset</button>
                      </span>
                    )}
                    {(kind !== 'picture' || borders) && <button type="button" className={cx('btn tiny', grid && 'on')} aria-pressed={grid} onClick={() => setPrefs(s => ({ ...s, grid: { ...s.grid, [kind]: !grid } }))} title={borders ? 'Lines round the sprites in the border' : free ? 'Lines round the sprites' : `Lines where the ${kind === 'sprites' ? 'sprites' : 'characters'} meet, here and over the part marked`}><Icon name="grid" size={12} /> Grid</button>}
                    <span className="seg pcv-zoom" role="group" aria-label="Size of the C64's picture">
                      {([0, 1, 2, 3] as const).map(z => <button key={z} type="button" className={cx(prefs.zoom === z && 'on')} aria-pressed={prefs.zoom === z} onClick={() => setPrefs(s => ({ ...s, zoom: z }))} title={z ? `${z} time${z === 1 ? '' : 's'} its size` : 'As large as there is room for'}>{z ? `×${z}` : 'Fit'}</button>)}
                    </span>
                  </div>
                  <div className="pcv-big-wrap">
                    <div className="pcv-big-in" style={{ width: big.width * scale, height: big.height * scale }}>
                      <canvas ref={cv} className="pcv-big" role="img" aria-label="The picture as a C64 shows it" data-fresh={fresh && !moving.moving} {...(free ? { tabIndex: 0, 'data-over': `${moving.now.x},${moving.now.y},${moving.now.size}` } : {})}
                        title={free ? 'Drag the picture to move it over the screen and its border; the arrow keys move it too (Shift: 8 times as far), Home puts it in the middle, Ctrl and the wheel or + and - make it larger and smaller. Hold the mouse button down without moving it to see the picture it aims at' : 'Hold the mouse button down to see the picture it aims at: fitted and adjusted, with none of the C64\'s limits'}
                        {...moving.on} onMouseLeave={() => { if (!free) setPeek(false); }} />
                      {free && <BorderLines sprites={grid ? zones : []} />}
                      {!free && gridPath && scale * Math.min(step!.width, step!.height) >= 6 && <svg viewBox={`0 0 ${big.width} ${big.height}`} preserveAspectRatio="none" aria-hidden><path className="pca-grid under" d={gridPath} /><path className="pca-grid" d={gridPath} /></svg>}
                    </div>
                  </div>
                  <dl className="pcv-facts" aria-label="The C64 picture">{facts()}</dl>
                </div>
              </>
            )}
          </div>
          {from ? <div className="pcv-write">
            <p className="pcv-what" data-why={noLayer ?? ''}>{noLayer ? <>No layer of {from.into}: {noLayer}. <button type="button" className="btn tiny" disabled={!!busy} onClick={() => { setPicking(false); setPrefs(s => from.like(s)); }} title={`The mode, the size, the shared colours and the palette of ${from.into}, so that what is made can be a layer of it`}>As {from.into} is</button></> : from.again ? `In the layer's own place in ${from.into}, or a picture of its own.` : `A picture of its own, or a layer of ${from.into}.`}</p>
            <div className="pcv-btns">
              {from.again && <button className="btn primary" disabled={!fresh || !!busy || !!noLayer} onClick={() => void putThere('layer')} title="What the layer was made as before gives way to this; its place, its name and the other layers stay">Make the layer again</button>}
              <button className={cx('btn', !layerFirst && 'primary')} disabled={!fresh || !!busy} onClick={() => void putThere('new')} title={`A picture of its own, in place of ${from.into}: what is not saved of that is asked about`}>New picture</button>
              {!from.again && <button className={cx('btn', layerFirst && 'primary')} disabled={!fresh || !!busy || !!noLayer} onClick={() => void putThere('layer')} title={noLayer ?? `A layer of ${from.into}, over the one that is drawn in`}>A layer</button>}
              {list.length > 1 && <button className="btn" disabled={!!busy || !src} onClick={() => void putThere('frames')} title="Every one of the pictures converted with these settings, as the frames of one picture; the colours that all of it shares are those of the first">{list.length} frames</button>}
              {resetBtn}
              <span className="grow" />
              <button className="btn" onClick={close} disabled={!!busy}>Cancel</button>
            </div>
            {busy && <p className="pcv-what" role="status">{busy}…</p>}
          </div> : <div className="pcv-write">
            <label className="pcv-pick"><span>Name</span>
              <input className="mono" aria-label="The file's name" value={name} maxLength={200} spellCheck={false} aria-invalid={!nameOk(name)} onChange={e => { typed.current = true; setName(e.target.value); }}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); convert(); } }} /></label>
            {here != null && other != null ? (
              <label className="pcv-pick"><span>Written</span>
                <select aria-label="Where it is written" value={where} onChange={e => setPrefs(s => ({ ...s, where: e.target.value === 'other' ? 'other' : 'here' }))}>
                  <option value="here">Beside the picture: {here}</option><option value="other">On the other side: {other}</option>
                </select></label>
            ) : <p className="pcv-what">Written {here != null ? `beside the picture, in ${here}` : other != null ? `on the other side, in ${other}` : 'nowhere: neither side can be written in'}.</p>}
            {names.length > 1 && <p className="pcv-what">And {names.slice(1).join(' and ')}.</p>}
            {noText && <p className="pcv-what warn">A source is a text for this computer: it cannot go into a disk image.</p>}
            {cut && <p className="pcv-what warn">In a disk image a name is 16 characters at most: this one is cut.</p>}
            <div className="pcv-btns">
              <button className="btn primary" disabled={!fresh || !!busy || !can || !nameOk(name)} onClick={convert} title={`Write ${kind === 'picture' ? 'the C64 picture' : kind === 'sprites' ? 'the sprites' : 'the characters'} as ${names.join(', ') || 'a file'} in ${target ?? 'no place'}`}>Convert</button>
              {list.length > 1 && <button className="btn" disabled={!!busy || !can || !src} onClick={() => void convertAll()} title="Every picture marked converted with these settings, each written under its own name; the part marked is each picture's own">Convert all {list.length}</button>}
              <button className="btn" disabled={!fresh || !!busy || !nameOk(name)} onClick={addToLibrary} title={kind === 'picture' ? `Put the C64 picture in the library's Bitmaps as ${info.label} (.${info.ext})${borders ? ' and the border\'s sprites in its Sprites' : ''}: the Library tab shows ${borders ? 'them' : 'it'}, in every project` : kind === 'sprites' ? 'Put the sprites in the library\'s Sprites as one file (.mspr) with all their layers and colours: the Library tab shows them as the picture they are, in every project, and exports them' : 'Put the picture in the library\'s Chars as one file (.mchr) with its charset, its screen and its colours: the Library tab shows it, in every project, and exports it'}><Icon name="library" size={13} /> Add to library</button>
              {list.length > 1 && <button className="btn" disabled={!!busy || !src} onClick={() => void addAllToLibrary()} title="Every picture marked converted with these settings and put in the library, each under its own name">Add all {list.length} to library</button>}
              {toPaint && <button className="btn" disabled={!fresh || !!busy} onClick={() => void putThere('new')} title="Open what is made in Paint, to draw on: nothing is written"><Icon name="brush" size={13} /> Open in Paint</button>}
              {toPaint && list.length > 1 && <button className="btn" disabled={!!busy || !src} onClick={() => void putThere('frames')} title="Every picture marked converted with these settings and opened in Paint, as the frames of one picture">All {list.length} as frames</button>}
              {resetBtn}
              <span className="grow" />
              <button className="btn" onClick={close} disabled={!!busy}>Close</button>
            </div>
            {busy && <p className="pcv-what" role="status">{busy}…</p>}
          </div>}
        </div>
        <PictureSettings unwritten={!!from} prefs={prefs} onPrefs={setPrefs} part={part} over={overJob ? { zones, short, missed, move: moving.now, step: overStep(overJob), onMove: v => setMove(movedTo(overJob, whole, v)) } : null} used={made && fresh ? made.used : null} tried={shownTried ? { ...shownTried, best } : null} onCompare={() => void tryAll()} />
      </div>
      {over && (
        <div className="fm-ask-back" onMouseDown={() => setOver(null)}>
          <form className="fm-ask" role="alertdialog" aria-label="There already" onMouseDown={e => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); const v = over; setOver(null); void write(v.files, v.to, 'yes', v.what).catch(failed); }}>
            <h3>{over.files.length === 1 ? `${over.files[0].name} is` : `${over.files.length} of them are`} there already</h3>
            <p>{over.files.length === 1 ? 'A file' : 'Files'} of that name {over.files.length === 1 ? 'is' : 'are'} in {placeOf(over.to) ?? 'that place'}: {over.files.slice(0, 6).map(f => f.name).join(', ')}{over.files.length > 6 ? ` and ${over.files.length - 6} more` : ''}. Write over {over.files.length === 1 ? 'it' : 'them'}?</p>
            <div className="fm-ask-btns"><button type="submit" className="btn primary" autoFocus>Write over</button><button type="button" className="btn" onClick={() => setOver(null)}>Leave {over.files.length === 1 ? 'it' : 'them'}</button></div>
          </form>
        </div>
      )}
    </div>
  );
}
