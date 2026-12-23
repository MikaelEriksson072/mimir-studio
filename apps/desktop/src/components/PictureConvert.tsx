/* Convert picture (spec 13.5w): a picture of this computer's (a PNG, a JPEG, a GIF, an IFF …) made a C64 picture,
 * shown in the file manager in place of its two sides. On the left the picture as a C64 shows it, drawn again for
 * every setting that is moved, and the picture it aims at (fitted to the screen and adjusted); on the right the
 * settings: the C64's graphics mode and the file it is written as, how the picture is fitted and adjusted, the colours
 * it may use, and the dither. Convert writes the file beside the picture or on the other side; with several pictures
 * marked, Convert all writes each of them with the same settings. Add to library puts the picture, or all of them, in
 * the library's Bitmaps (spec 10.6) with nothing written beside it.
 *
 * The conversion itself is the core's (c64/picture-convert.ts), run in a worker of its own. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Comlink from 'comlink';
import { C64_COLOR_NAMES, CONV_DEFAULTS, CONV_DITHERS, CONV_FITS, CONV_FORMATS, CONV_METRICS, CONV_MODES, CONV_MODE_LIST, CONV_PALETTES, convFileName, convFormatsOf, fileStem, libraryStem, readLibraryFile, type ConvDither, type ConvFormat, type ConvMode, type ConvOptions } from '@mimir/core';
import type { FmResult } from '../../shared/ipc';
import { Icon } from '../lib/icons';
import { keepConvPrefs, keptConvPrefs, readPcPicture, type ConvPrefs } from '../lib/picconv';
import type { ToastKind } from '../lib/types';
import { sameInLibrary } from '../lib/library';
import { useLibrary } from '../store/library';
import { choosePicture, offerPicture } from '../store/pictures';
import { cx, errorText } from '../lib/util';
import type { PictureApi, PictureMade } from '../workers/picture.worker';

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
}

const W = 320, H = 200;
const h4 = (n: number) => n.toString(16).padStart(4, '0').toUpperCase();
const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
const nameOk = (n: string) => n.trim().length > 0 && !/[\\/:*?"<>|]/.test(n) && n.trim() !== '.' && n.trim() !== '..';
/** the modes with a background colour of their own ($d021) */
const HAS_BG: readonly ConvMode[] = ['mc', 'mci', 'fli', 'ifli'];
const GREYS = (1 << 0) | (1 << 1) | (1 << 11) | (1 << 12) | (1 << 15);
const image = (d: Uint8ClampedArray) => new ImageData(d as Uint8ClampedArray<ArrayBuffer>, W, H);

function Slide({ label, title, value, min, max, step, base, show, disabled, onChange }: {
  label: string; title: string; value: number; min: number; max: number; step: number; base: number; show: (v: number) => string; disabled?: boolean; onChange: (v: number) => void;
}) {
  return (
    <label className={cx('pcv-slide', value !== base && 'set')} title={`${title} Double-click puts it back.`}>
      <span>{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} disabled={disabled} onChange={e => onChange(Number(e.target.value))} onDoubleClick={() => onChange(base)} />
      <output>{show(value)}</output>
    </label>
  );
}

export function PictureConvert({ list, read, here, other, otherInside, put, toast, onClose }: PictureConvertProps) {
  const [prefs, setPrefs] = useState<ConvPrefs>(keptConvPrefs);
  const [at, setAt] = useState(0);
  const [src, setSrc] = useState<{ name: string; width: number; height: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<(PictureMade & { opts: ConvOptions }) | null>(null);
  const [working, setWorking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [peek, setPeek] = useState(false);
  const [name, setName] = useState(() => convFileName(list[0]?.name ?? '', prefs.opts.format));
  const [over, setOver] = useState<{ files: { name: string; bytes: Uint8Array }[]; to: 'here' | 'other' } | null>(null);
  const [tried, setTried] = useState<{ key: string; diffs: Partial<Record<ConvDither, number>>; going: boolean } | null>(null);
  const wrote = useRef<{ to: 'here' | 'other'; name: string } | null>(null);

  const o = prefs.opts, info = CONV_FORMATS[o.format], mode = info.mode, m = CONV_MODES[mode];
  const set = (p: Partial<ConvOptions>) => setPrefs(s => ({ ...s, opts: { ...s.opts, ...p } }));
  useEffect(() => { keepConvPrefs(prefs); }, [prefs]);
  const where: 'here' | 'other' = here == null ? 'other' : other == null ? 'here' : prefs.where;
  const inC64 = where === 'other' && otherInside;

  /* ---- the worker: one conversion at a time, the latest asked for ---- */
  const remote = useRef<Comlink.Remote<PictureApi> | null>(null);
  const alive = useRef(true);
  const run = useRef<{ busy: boolean; next: ConvOptions | null; gen: number }>({ busy: false, next: null, gen: 0 });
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
    const opts = r.next, gen = r.gen;
    r.next = null; r.busy = true; setWorking(true);
    api.convert(opts).then(
      (got) => { if (alive.current && gen === run.current.gen && got) setMade({ ...got, opts }); },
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
  const entry = list[at];
  useEffect(() => {
    let on = true;
    run.current.gen++; run.current.next = null;
    setSrc(null); setProblem(null); setMade(null); setTried(null);
    void (async () => {
      if (!entry) return;
      const bytes = await reader.current(entry.id);
      if (!on) return;
      if (!bytes) { setProblem(`${entry.name} could not be read`); return; }
      const img = await readPcPicture(bytes, entry.name);
      if (!on) return;
      if ('problem' in img) { setProblem(`${entry.name}: ${img.problem}`); return; }
      const size = { name: entry.name, width: img.width, height: img.height };
      await remote.current?.source(Comlink.transfer(img, [img.data.buffer as ArrayBuffer]));
      if (on) setSrc(size);
    })().catch((e) => { if (on) setProblem(`${entry?.name ?? 'The picture'}: ${errorText(e)}`); });
    return () => { on = false; };
  }, [entry]);
  useEffect(() => { if (!src) return; run.current.next = o; pump(); }, [src, o, pump]);

  // (the file's name follows the picture and the format, until it is typed over)
  const typed = useRef(false);
  useEffect(() => { typed.current = false; }, [entry]);
  useEffect(() => { if (entry && !typed.current) setName(convFileName(entry.name, o.format)); }, [entry, o.format]);

  /* ---- the two pictures drawn ---- */
  const big = useRef<HTMLCanvasElement | null>(null), small = useRef<HTMLCanvasElement | null>(null);
  const rgb = CONV_PALETTES[made?.opts.palette ?? o.palette].rgb;
  const flicker = prefs.flicker && !!made && made.frames.length === 2 && !peek;
  useEffect(() => {
    const cv = big.current, ctx = cv?.getContext('2d');
    if (!ctx || !made) return;
    if (!flicker) { ctx.putImageData(image(peek ? made.aim : made.c64), 0, 0); return; }
    const two = made.frames.map((f) => {
      const d = new Uint8ClampedArray(W * H * 4);
      for (let i = 0; i < W * H; i++) { const c = rgb[f[i]]; d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255; }
      return image(d);
    });
    // (a frame of each for 20 ms, as a PAL C64 shows them)
    let raf = 0, shown = -1;
    const tick = (t: number) => { const k = Math.floor(t / 20) & 1; if (k !== shown) { shown = k; ctx.putImageData(two[k], 0, 0); } raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [made, flicker, peek, rgb]);
  useEffect(() => { const ctx = small.current?.getContext('2d'); if (ctx && made) ctx.putImageData(image(made.aim), 0, 0); }, [made]);

  /* ---- the dithers compared ---- */
  const triedKey = useMemo(() => JSON.stringify({ ...o, dither: '', n: src?.name, w: src?.width, h: src?.height, at }), [o, src, at]);
  const triedRef = useRef(triedKey);
  triedRef.current = triedKey;
  const tryAll = async () => {
    const api = remote.current, key = triedKey, opts = o;
    if (!api || !src) return;
    const diffs: Partial<Record<ConvDither, number>> = {};
    setTried({ key, diffs, going: true });
    for (const d of CONV_DITHERS) {
      const v = await api.diff({ ...opts, dither: d.value }).catch(() => null);
      if (!alive.current || triedRef.current !== key) return;
      if (v != null) diffs[d.value] = v;
      setTried({ key, diffs: { ...diffs }, going: true });
    }
    setTried({ key, diffs: { ...diffs }, going: false });
  };
  const shownTried = tried && tried.key === triedKey ? tried : null;
  const best = shownTried ? CONV_DITHERS.map(d => d.value).filter(d => shownTried.diffs[d] != null).sort((a, b) => shownTried.diffs[a]! - shownTried.diffs[b]!)[0] : undefined;

  /* ---- written ---- */
  const target = where === 'other' ? other : here;
  const done = (to: 'here' | 'other', n: string) => { wrote.current = { to, name: n }; };
  /** files written; those that are there already are asked about, all at once */
  const write = async (files: { name: string; bytes: Uint8Array }[], to: 'here' | 'other', ow: 'ask' | 'yes') => {
    const there: typeof files = [], did: string[] = [], not: string[] = [];
    for (const [k, f] of files.entries()) {
      setBusy(`Writing ${f.name}${files.length > 1 ? ` (${k + 1} of ${files.length})` : ''}`);
      const r = await put(to, f.name, f.bytes, ow);
      if (!r.ok) { not.push(`${f.name}: ${r.error}`); continue; }
      if (r.exists?.length) { there.push(f); continue; }
      did.push(r.made ?? f.name);
      done(to, r.made ?? f.name);
      // (the Assembler's templates show it: Macros and code → Templates)
      offerPicture(f.name, f.bytes, (to === 'other' ? other : here) ?? '');
      if (r.not?.length) not.push(...r.not);
    }
    setBusy(null);
    const fmt = CONV_FORMATS[o.format];
    if (did.length) toast(did.length === 1 ? `${did[0]} is written in ${(to === 'other' ? other : here) ?? 'its place'}: ${fmt.label}, ${fmt.size} bytes, loads at $${h4(fmt.load)}` : `${did.length} pictures are written in ${(to === 'other' ? other : here) ?? 'their place'} as ${fmt.label}`, 'ok');
    if (not.length) toast(not.slice(0, 3).join('; ') + (not.length > 3 ? `; and ${not.length - 3} more` : ''), did.length || there.length ? 'warn' : 'err');
    if (there.length) setOver({ files: there, to });
  };
  const fresh = !!made && made.opts === o && !working;
  const convert = () => {
    if (!made || !fresh || busy || !target || !nameOk(name)) return;
    void write([{ name: name.trim(), bytes: made.file }], where, 'ask');
  };
  /** every picture of the list converted with the settings as they are, each under its own name (null: the view was
   *  closed meanwhile); what was not converted is said */
  const eachConverted = async (): Promise<{ name: string; source: string; bytes: Uint8Array }[] | null> => {
    const api = remote.current;
    if (!api) return null;
    const files: { name: string; source: string; bytes: Uint8Array }[] = [], not: string[] = [];
    for (const [k, e] of list.entries()) {
      setBusy(`Converting ${e.name} (${k + 1} of ${list.length})`);
      try {
        if (k === at && made && fresh) { files.push({ name: nameOk(name) ? name.trim() : convFileName(e.name, o.format), source: e.name, bytes: made.file }); continue; }
        const bytes = await reader.current(e.id);
        if (!alive.current) return null;
        if (!bytes) { not.push(`${e.name}: not read`); continue; }
        const img = await readPcPicture(bytes, e.name);
        if ('problem' in img) { not.push(`${e.name}: ${img.problem}`); continue; }
        files.push({ name: convFileName(e.name, o.format), source: e.name, bytes: await api.once(Comlink.transfer(img, [img.data.buffer as ArrayBuffer]), o) });
      } catch (err) { not.push(`${e.name}: ${errorText(err)}`); }
      if (!alive.current) return null;
    }
    if (not.length) toast(`Not converted: ${not.slice(0, 3).join('; ')}${not.length > 3 ? `; and ${not.length - 3} more` : ''}`, 'warn');
    return files;
  };
  const convertAll = async () => {
    if (busy || !target) return;
    const files = await eachConverted();
    if (files?.length) await write(files, where, 'ask'); else if (files) setBusy(null);
  };
  /** pictures put in the library's Bitmaps, each in its format and under its name; one it has already is left as it is */
  const toLibrary = async (files: { name: string; source: string; bytes: Uint8Array }[]) => {
    const lib = useLibrary.getState(), did: string[] = [], had: string[] = [], not: string[] = [];
    try {
      if (!lib.listing) await lib.load();
      for (const [k, f] of files.entries()) {
        setBusy(`Adding ${f.name} to the library${files.length > 1 ? ` (${k + 1} of ${files.length})` : ''}`);
        try {
          const r = readLibraryFile('bitmaps', `x.${info.ext}`, f.bytes);
          if ('problem' in r) throw new Error(r.problem);
          let item = sameInLibrary(useLibrary.getState().listing?.items ?? [], 'bitmaps', r.data);
          if (item) had.push(item.file);
          else {
            // (the extension typed or not: the name is what comes before it)
            const own = f.name.toLowerCase().endsWith(`.${info.ext}`) ? f.name.slice(0, -info.ext.length - 1).trim() || 'picture' : f.name;
            const from = { text: fileStem(f.source), file: f.source };
            item = (await lib.add({ kind: 'bitmaps', stem: libraryStem(own, from), format: o.format, bytes: f.bytes, entry: { name: own, from } })).item;
            did.push(item.file);
          }
          // (the Assembler's template of its mode has it chosen, as one that is written)
          choosePicture(item.file, f.bytes, `l:${item.file}`);
        } catch (e) { not.push(`${f.name}: ${errorText(e)}`); }
      }
    } finally { if (alive.current) setBusy(null); }
    if (did.length) toast(did.length === 1 ? `Added to the library: Bitmaps\\${did[0]}` : `${did.length} pictures are added to the library's Bitmaps as ${info.label}`, 'ok');
    if (had.length) toast(had.length === 1 ? `The library has this picture already: Bitmaps\\${had[0]}` : `The library has ${had.length} of them already`, 'info');
    if (not.length) toast(`Not added to the library: ${not.slice(0, 3).join('; ')}${not.length > 3 ? `; and ${not.length - 3} more` : ''}`, 'err');
  };
  const addToLibrary = () => { if (made && fresh && !busy && nameOk(name) && entry) void toLibrary([{ name: name.trim(), source: entry.name, bytes: made.file }]); };
  const addAllToLibrary = async () => {
    if (busy) return;
    const files = await eachConverted();
    if (files?.length) await toLibrary(files); else if (files) setBusy(null);
  };

  const close = useCallback(() => onClose(wrote.current), [onClose]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      if (over) setOver(null); else if (!busy) close();
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [over, busy, close]);

  const formats = convFormatsOf(mode);
  const noBg = !HAS_BG.includes(mode), blackOnly = !!info.black;
  const allowed = (o.colors & 0xffff) || 0xffff;
  const toggle = (c: number) => { const n = allowed ^ (1 << c); let bits = 0; for (let k = 0; k < 16; k++) bits += (n >> k) & 1; if (bits >= 2) set({ colors: n }); };
  const changed = (Object.keys(CONV_DEFAULTS) as (keyof ConvOptions)[]).some(k => k !== 'format' && o[k] !== CONV_DEFAULTS[k]);
  const usedN = made ? Array.from({ length: 16 }, (_, c) => (made.used >> c) & 1).reduce<number>((a, b) => a + b, 0) : 0;
  const cut = inC64 && [...name.trim()].length > 16;

  return (
    <div className="pcv" role="group" aria-label="Convert picture">
      <div className="pcv-head">
        <button className="btn small" onClick={close} disabled={!!busy} title="Back to the files (Esc)"><Icon name="left" size={13} /> Files</button>
        <Icon name="image" size={15} /><b>Convert to a C64 picture</b>
        <span className="pcv-sub">{entry?.name}{src ? ` · ${src.width} × ${src.height}` : ''}</span>
        {list.length > 1 && (
          <span className="pcv-nav" role="group" aria-label="The pictures marked">
            <button className="btn small" disabled={at === 0 || !!busy} onClick={() => setAt(at - 1)} aria-label="The picture before"><Icon name="prev" size={13} /></button>
            <span>{at + 1} of {list.length}</span>
            <button className="btn small" disabled={at >= list.length - 1 || !!busy} onClick={() => setAt(at + 1)} aria-label="The next picture"><Icon name="prev" size={13} className="pcv-next" /></button>
          </span>
        )}
        <span className="grow" />
        <span className="pcv-zoom" role="group" aria-label="Size of the C64's picture">
          {([1, 2, 3] as const).map(z => <button key={z} className={cx('btn small', prefs.zoom === z && 'on')} aria-pressed={prefs.zoom === z} onClick={() => setPrefs(s => ({ ...s, zoom: z }))} title={`The C64's picture ${z} time${z === 1 ? '' : 's'} its size`}>×{z}</button>)}
        </span>
      </div>
      <div className="pcv-body">
        <div className="pcv-left">
          <div className="pcv-view">
            {problem ? <div className="pcv-problem" role="alert"><p>{problem}</p></div> : (
              <>
                <div className="pcv-big-wrap">
                  <figure className="pcv-fig">
                    <figcaption>{peek ? 'The picture it aims at' : 'As a C64 shows it'}{m.frames === 2 && !peek ? (prefs.flicker ? ': its two frames in turn' : ': its two frames blended') : ''}{working || !made ? <span className="pcv-working"> · converting…</span> : null}</figcaption>
                    <canvas ref={big} className="pcv-big" width={W} height={H} style={{ width: W * prefs.zoom, height: H * prefs.zoom }} role="img" aria-label="The picture as a C64 shows it" data-fresh={fresh}
                      title="Hold the mouse button down to see the picture it aims at" onMouseDown={() => setPeek(true)} onMouseUp={() => setPeek(false)} onMouseLeave={() => setPeek(false)} />
                  </figure>
                </div>
                <div className="pcv-under">
                  <figure className="pcv-fig">
                    <figcaption>The picture it aims at: fitted and adjusted</figcaption>
                    <canvas ref={small} className="pcv-small" width={W} height={H} role="img" aria-label="The picture it aims at" />
                  </figure>
                  <dl className="pcv-facts" aria-label="The C64 picture">
                    <div><dt>File</dt><dd>{info.label} (.{info.ext}), {info.size} bytes, loads at ${h4(info.load)}</dd></div>
                    <div><dt>Mode</dt><dd>{m.label}: {m.what}</dd></div>
                    {made && fresh && <div><dt>Colours</dt><dd>{usedN} of the 16 used{noBg ? '' : `, background ${made.bg} (${C64_COLOR_NAMES[made.bg]})`}</dd></div>}
                    {made && fresh && <div><dt>Off by</dt><dd title="How far what the C64 shows is from the picture aimed at, as the eye sees it from a little away: 0 the same, 100 black for white"><b data-diff>{made.diff.toFixed(2)}</b> (0: the same picture)</dd></div>}
                    {m.frames === 2 && <div><dt>Frames</dt><dd><label className="pcv-check"><input type="checkbox" checked={prefs.flicker} onChange={e => setPrefs(s => ({ ...s, flicker: e.target.checked }))} /> Shown in turn, as a C64 does (it flickers)</label></dd></div>}
                  </dl>
                </div>
              </>
            )}
          </div>
          <div className="pcv-write">
            <label className="pcv-pick"><span>Name</span>
              <input className="mono" aria-label="The file's name" value={name} maxLength={200} spellCheck={false} aria-invalid={!nameOk(name)} onChange={e => { typed.current = true; setName(e.target.value); }}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); convert(); } }} /></label>
            {here != null && other != null ? (
              <label className="pcv-pick"><span>Written</span>
                <select aria-label="Where it is written" value={where} onChange={e => setPrefs(s => ({ ...s, where: e.target.value === 'other' ? 'other' : 'here' }))}>
                  <option value="here">Beside the picture: {here}</option><option value="other">On the other side: {other}</option>
                </select></label>
            ) : <p className="pcv-what">Written {here != null ? `beside the picture, in ${here}` : other != null ? `on the other side, in ${other}` : 'nowhere: neither side can be written in'}.</p>}
            {cut && <p className="pcv-what warn">In a disk image a name is 16 characters at most: this one is cut.</p>}
            <div className="pcv-btns">
              <button className="btn primary" disabled={!fresh || !!busy || !target || !nameOk(name)} onClick={convert} title={`Write the C64 picture as ${name.trim() || 'a file'} in ${target ?? 'no place'}`}>Convert</button>
              {list.length > 1 && <button className="btn" disabled={!!busy || !target || !src} onClick={() => void convertAll()} title="Every picture marked converted with these settings, each written under its own name">Convert all {list.length}</button>}
              <button className="btn" disabled={!fresh || !!busy || !nameOk(name)} onClick={addToLibrary} title={`Put the C64 picture in the library's Bitmaps as ${info.label} (.${info.ext}): the Library tab shows it, in every project`}><Icon name="library" size={13} /> Add to library</button>
              {list.length > 1 && <button className="btn" disabled={!!busy || !src} onClick={() => void addAllToLibrary()} title="Every picture marked converted with these settings and put in the library, each under its own name">Add all {list.length} to library</button>}
              <button className="btn" disabled={!changed} onClick={() => setPrefs(s => ({ ...s, opts: { ...CONV_DEFAULTS, format: s.opts.format } }))} title="Every setting as it was at first; the mode and the file stay"><Icon name="reset" size={13} /> Reset</button>
              <span className="grow" />
              <button className="btn" onClick={close} disabled={!!busy}>Close</button>
            </div>
            {busy && <p className="pcv-what" role="status">{busy}…</p>}
          </div>
        </div>
        <div className="pcv-set">
          <fieldset>
            <legend>C64 picture</legend>
            <label className="pcv-pick"><span>Mode</span>
              <select aria-label="Graphics mode" value={mode} onChange={e => { const f = convFormatsOf(e.target.value as ConvMode)[0]; if (f) set({ format: f }); }}>
                {CONV_MODE_LIST.map(k => <option key={k} value={k}>{CONV_MODES[k].label}</option>)}
              </select></label>
            <label className="pcv-pick"><span>File</span>
              <select aria-label="File format" value={o.format} onChange={e => set({ format: e.target.value as ConvFormat })}>
                {formats.map(f => <option key={f} value={f}>{CONV_FORMATS[f].label} (.{CONV_FORMATS[f].ext})</option>)}
              </select></label>
            {m.bug && <p className="pcv-what">A FLI picture cannot draw its first three columns (24 pixels): they are left empty, as on a C64.</p>}
          </fieldset>
          <fieldset>
            <legend>The picture</legend>
            <label className="pcv-pick"><span>Fit</span>
              <select aria-label="How the picture is fitted" value={o.fit} title={CONV_FITS.find(f => f.value === o.fit)?.what} onChange={e => set({ fit: e.target.value as ConvOptions['fit'] })}>
                {CONV_FITS.map(f => <option key={f.value} value={f.value} title={f.what}>{f.label}</option>)}
              </select></label>
            <Slide label="Brightness" title="Brighter or darker." value={o.brightness} min={-1} max={1} step={0.02} base={0} show={pct} onChange={v => set({ brightness: v })} />
            <Slide label="Contrast" title="More or less between dark and bright." value={o.contrast} min={-1} max={1} step={0.02} base={0} show={pct} onChange={v => set({ contrast: v })} />
            <Slide label="Saturation" title="More or less colour: all the way down is a grey picture." value={o.saturation} min={-1} max={1} step={0.02} base={0} show={pct} onChange={v => set({ saturation: v })} />
            <Slide label="Gamma" title="The middle tones brighter (above 1) or darker, black and white left where they are." value={o.gamma} min={0.4} max={2.5} step={0.02} base={1} show={v => v.toFixed(2)} onChange={v => set({ gamma: v })} />
            <Slide label="Sharpen" title="Edges made clearer before the picture is converted: fine detail survives the C64's large pixels better." value={o.sharpen} min={0} max={1} step={0.02} base={0} show={v => String(Math.round(v * 100))} onChange={v => set({ sharpen: v })} />
            <Slide label="Smooth" title="Noise and grain taken away before the picture is converted: fewer stray pixels and colour clashes." value={o.smooth} min={0} max={1} step={0.02} base={0} show={v => String(Math.round(v * 100))} onChange={v => set({ smooth: v })} />
            <label className="pcv-check" title="The darkest of the picture made black and the brightest white: a flat picture uses all of the C64's brightness"><input type="checkbox" checked={o.levels} onChange={e => set({ levels: e.target.checked })} /> Stretch its levels: darkest to black, brightest to white</label>
          </fieldset>
          <fieldset>
            <legend>Dither</legend>
            <div className="pcv-pick"><span>Method</span>
              <select aria-label="Dither" value={o.dither} title={CONV_DITHERS.find(d => d.value === o.dither)?.what} onChange={e => set({ dither: e.target.value as ConvDither })}>
                {CONV_DITHERS.map(d => <option key={d.value} value={d.value} title={d.what}>{d.label}{shownTried?.diffs[d.value] != null ? `: off by ${shownTried.diffs[d.value]!.toFixed(2)}${best === d.value && !shownTried.going ? ' (the nearest)' : ''}` : ''}</option>)}
              </select>
              <button className="btn small" disabled={!src || !!shownTried?.going} onClick={() => void tryAll()} title="Every dither tried with the settings as they are: the list says how far off each is (lower is nearer the picture)">{shownTried?.going ? 'Comparing…' : 'Compare'}</button>
            </div>
            <p className="pcv-what">{CONV_DITHERS.find(d => d.value === o.dither)?.what}.{shownTried && !shownTried.going && best && best !== o.dither ? <> <button className="pcv-link" onClick={() => set({ dither: best })}>Take the nearest: {CONV_DITHERS.find(d => d.value === best)?.label}</button></> : null}</p>
            <Slide label="Strength" title="How much of the dither: none of it is the nearest colour for each pixel." value={o.strength} min={0} max={1} step={0.05} base={CONV_DEFAULTS.strength} disabled={o.dither === 'none'} show={v => String(Math.round(v * 100))} onChange={v => set({ strength: v })} />
            {m.frames === 2 && <Slide label="Interlace" title="How much the second frame makes up for what the first is off by: more gives more mixed colours, and more flicker." value={o.mix} min={0} max={1} step={0.05} base={CONV_DEFAULTS.mix} show={v => String(Math.round(v * 100))} onChange={v => set({ mix: v })} />}
          </fieldset>
          <fieldset>
            <legend>Colours</legend>
            <label className="pcv-pick"><span>Palette</span>
              <select aria-label="Palette" value={o.palette} title="The colours a C64 is taken to show: what the picture's colours are matched to" onChange={e => set({ palette: e.target.value as ConvOptions['palette'] })}>
                {(Object.keys(CONV_PALETTES) as ConvOptions['palette'][]).map(k => <option key={k} value={k}>{CONV_PALETTES[k].label}</option>)}
              </select></label>
            <label className="pcv-pick"><span>Compare as</span>
              <select aria-label="How colours are compared" value={o.metric} title={CONV_METRICS.find(x => x.value === o.metric)?.what} onChange={e => set({ metric: e.target.value as ConvOptions['metric'] })}>
                {CONV_METRICS.map(x => <option key={x.value} value={x.value} title={x.what}>{x.label}: {x.what}</option>)}
              </select></label>
            <Slide label="Brightness first" title="How much brightness counts beside colour when two colours are compared: more keeps the picture's shapes, less its colours." value={o.luma} min={0.25} max={4} step={0.05} base={1} show={v => `×${v.toFixed(2)}`} onChange={v => set({ luma: v })} />
            <label className="pcv-pick"><span>Background</span>
              <select aria-label="Background colour" value={noBg || blackOnly ? (blackOnly ? '0' : '') : o.bg == null ? '' : String(o.bg)} disabled={noBg || blackOnly}
                title={noBg ? 'This mode has no background colour of its own' : blackOnly ? `${info.label}'s file has no place for the background: it is black` : 'The background ($d021): the one colour all the cells share'}
                onChange={e => set({ bg: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">{noBg ? 'None in this mode' : 'The one it is drawn best with'}</option>
                {C64_COLOR_NAMES.map((n, c) => <option key={c} value={c}>{c}: {n}</option>)}
              </select></label>
            <div className="pcv-cols" role="group" aria-label="The colours the picture may use">
              {rgb.map((c, k) => (
                <button key={k} className={cx('pcv-col', (allowed >> k) & 1 ? 'on' : 'out', made && fresh && !!((made.used >> k) & 1) && 'used')} aria-pressed={!!((allowed >> k) & 1)} aria-label={`${C64_COLOR_NAMES[k]}`}
                  title={`${k}: ${C64_COLOR_NAMES[k]}${(allowed >> k) & 1 ? '' : ' (not used)'}`} style={{ background: `rgb(${c[0]},${c[1]},${c[2]})` }} onClick={() => toggle(k)} />
              ))}
            </div>
            <div className="pcv-col-btns">
              <span className="pcv-what">The colours the picture may use: click one to leave it out.</span>
              <button className="btn tiny" disabled={allowed === 0xffff} onClick={() => set({ colors: 0xffff })}>All</button>
              <button className="btn tiny" disabled={allowed === GREYS} onClick={() => set({ colors: GREYS })} title="Black, white and the three greys">Greys</button>
            </div>
          </fieldset>
        </div>
      </div>
      {over && (
        <div className="fm-ask-back" onMouseDown={() => setOver(null)}>
          <form className="fm-ask" role="alertdialog" aria-label="There already" onMouseDown={e => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); const v = over; setOver(null); void write(v.files, v.to, 'yes'); }}>
            <h3>{over.files.length === 1 ? `${over.files[0].name} is` : `${over.files.length} of them are`} there already</h3>
            <p>{over.files.length === 1 ? 'A file' : 'Files'} of that name {over.files.length === 1 ? 'is' : 'are'} in {(over.to === 'other' ? other : here) ?? 'that place'}: {over.files.slice(0, 6).map(f => f.name).join(', ')}{over.files.length > 6 ? ` and ${over.files.length - 6} more` : ''}. Write over {over.files.length === 1 ? 'it' : 'them'}?</p>
            <div className="fm-ask-btns"><button type="submit" className="btn primary" autoFocus>Write over</button><button type="button" className="btn" onClick={() => setOver(null)}>Leave {over.files.length === 1 ? 'it' : 'them'}</button></div>
          </form>
        </div>
      )}
    </div>
  );
}
