/* The settings of Convert picture (spec 13.5w), in groups that fold: first what is made (a C64 picture's mode and file; with sprites
 * in its borders; how many sprites, in how many layers; the characters' mode, how many cells and how many characters), then what all of them
 * have: the colours that are shared, how the picture is fitted and adjusted, the dither, and the colours it may use. */
import { useState, type ReactNode } from 'react';
import {
  borderMode, C64_COLOR_NAMES, CHAR_COLS, CHAR_DEFAULTS, CHAR_MODE_LIST, CHAR_MODES, CHAR_ROWS, CONV_DEFAULTS, CONV_DITHERS, CONV_FORMATS, CONV_METRICS, CONV_MODE_LIST, CONV_MODES, convColors, convFormatsOf, MAT_LINE, matMaxCols, matMaxRows, matRowColours, matShape,
  matSize, SPRITE_DEFAULTS, type BorderAsk, type BorderMove, type BorderZone, type CharMode, type ConvDither, type ConvFormat, type ConvMode,
} from '@mimir/core';
import { BORDER_OUTS, CHAR_OUTS, fitShown, fitsOf, hasBorder, liesFree, madeShape, MOVE_SIZES, outOf, SPRITE_OUTS, type BorderOut, type BorderSet, type CharOut, type CharSet, type ConvPrefs, type ConvTone, type MadeFit, type PictureSet, type SpriteOut, type SpriteSet } from '../lib/picconv';
import { paletteList, useLoadedPalettes } from '../lib/paint-palettes';
import { cx } from '../lib/util';

const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
const hundred = (v: number) => String(Math.round(v * 100));
/** the modes with a background colour of their own ($d021) */
export const HAS_BG: readonly ConvMode[] = ['mc', 'mci', 'fli', 'ifli'];
const GREYS = (1 << 0) | (1 << 1) | (1 << 11) | (1 << 12) | (1 << 15);

export function Slide({ label, title, value, min, max, step, base, show, disabled, onChange }: {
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

/** a number changed one at a time (`by`: more), or typed; it can be less than 0 where `min` is */
function Step({ label, name = label, title, value, min, max, by = 1, onChange }: { label: string; name?: string; title: string; value: number; min: number; max: number; by?: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const ask = (v: number) => { setDraft(null); const n = Math.max(min, Math.min(max, Math.round(v))); if (Number.isFinite(n) && n !== value) onChange(n); };
  return (
    <div className="pcv-step" title={title}>
      <span>{label}</span>
      <button type="button" className="btn tiny" aria-label={`${name}: one less`} disabled={value <= min} onClick={() => ask(value - by)}>−</button>
      <input className="mono" aria-label={name} inputMode="numeric" disabled={min >= max} value={draft ?? String(value)} {...(draft != null ? { 'data-draft': '' } : {})} onChange={e => setDraft(e.target.value.replace(min < 0 ? /[^0-9-]/g : /[^0-9]/g, '').slice(0, min < 0 ? 4 : 3))} onBlur={() => { if (draft) ask(Number(draft)); else setDraft(null); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); if (draft) ask(Number(draft)); else setDraft(null); } else if (e.key === 'Escape' && draft != null) { e.stopPropagation(); setDraft(null); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); ask(value + (e.key === 'ArrowUp' ? by : -by)); }
        }} />
      <button type="button" className="btn tiny" aria-label={`${name}: one more`} disabled={value >= max} onClick={() => ask(value + by)}>+</button>
    </div>
  );
}

/** a colour chosen, or left to Mimir */
function Colour({ label, name, title, value, auto, disabled, onChange }: { label: ReactNode; name: string; title: string; value: number | null; auto: string; disabled?: boolean; onChange: (v: number | null) => void }) {
  return (
    <label className="pcv-pick"><span>{label}</span>
      <select aria-label={name} value={value == null ? '' : String(value)} disabled={disabled} title={title} onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">{auto}</option>
        {C64_COLOR_NAMES.map((n, c) => <option key={c} value={c}>{c}: {n}</option>)}
      </select></label>
  );
}

/** How many sprites across and down, picked in a small picture of them. (The keyboard has the two numbers beside it.) */
function MatPicker({ cols, rows, maxCols, maxRows, onPick }: { cols: number; rows: number; maxCols: number; maxRows: number; onPick: (cols: number, rows: number) => void }) {
  const [at, setAt] = useState<[number, number] | null>(null);
  const of = (e: { target: EventTarget }): [number, number] | null => { const d = (e.target as HTMLElement).dataset; return d.c ? [Number(d.c), Number(d.r)] : null; };
  const c0 = at ? at[0] : cols, r0 = at ? at[1] : rows;
  return (
    <div className="pcv-mat" aria-hidden title={at ? `${at[0]} × ${at[1]} sprites` : undefined} onPointerMove={(e) => { const n = of(e); if (n && (n[0] !== at?.[0] || n[1] !== at?.[1])) setAt(n); }} onPointerLeave={() => setAt(null)} onClick={(e) => { const n = of(e); if (n) onPick(...n); }}>
      {Array.from({ length: 10 * MAT_LINE }, (_, i) => {
        const c = (i % MAT_LINE) + 1, r = Math.floor(i / MAT_LINE) + 1, can = c <= maxCols && r <= maxRows;
        return <i key={i} className={cx(!can ? 'no' : c <= c0 && r <= r0 ? (at ? 'at' : 'on') : undefined)} {...(can ? { 'data-c': c, 'data-r': r } : {})} />;
      })}
    </div>
  );
}

export interface PictureSettingsProps {
  prefs: ConvPrefs;
  onPrefs: (change: (p: ConvPrefs) => ConvPrefs) => void;
  /** the part marked, how many pixels it is (all of the picture's, else); null: no picture yet */
  part: { w: number; h: number } | null;
  /** a picture with sprites in its borders, or a mat over the whole screen: the sprites it gets, how many pixels of its width the
   *  rows above and below do not reach, how it lies over the screen, and the pixels it is moved by at a time, across and down
   *  (null: it lies on the screen) */
  over: { zones: readonly BorderZone[]; short: number; /** the borders nothing of it lies over */ missed: { side: boolean; ends: boolean }; move: BorderMove; step: readonly [number, number]; onMove: (m: BorderMove) => void } | null;
  /** the colours what is shown uses (bit n), as long as it is of the settings as they are */
  used: number | null;
  /** the dithers compared: how far off each is, and which is the nearest */
  tried: { diffs: Partial<Record<ConvDither, number>>; going: boolean; best?: ConvDither } | null;
  onCompare: () => void;
  /** nothing is written of it: what it is written as is not asked */
  unwritten?: boolean;
}

export function PictureSettings({ prefs, onPrefs, part, over, used, tried, onCompare, unwritten }: PictureSettingsProps) {
  const { kind, tone } = prefs, own = prefs[kind], d = kind === 'sprites' ? SPRITE_DEFAULTS : kind === 'chars' ? CHAR_DEFAULTS : CONV_DEFAULTS;
  const setTone = (p: Partial<ConvTone>) => onPrefs(s => ({ ...s, tone: { ...s.tone, ...p } }));
  const setPic = (p: Partial<PictureSet>) => onPrefs(s => ({ ...s, picture: { ...s.picture, ...p } }));
  const setBorder = (p: Partial<BorderSet>) => onPrefs(s => ({ ...s, picture: { ...s.picture, border: { ...s.picture.border, ...p } } }));
  const setSpr = (p: Partial<SpriteSet>) => onPrefs(s => ({ ...s, sprites: { ...s.sprites, ...p } }));
  const setChr = (p: Partial<CharSet>) => onPrefs(s => ({ ...s, chars: { ...s.chars, ...p } }));
  /** what all three have, changed in the one that is made */
  const set = (p: Partial<Pick<PictureSet, 'dither' | 'strength' | 'luma' | 'colors'> & { fit: MadeFit }>) => onPrefs(s => ({ ...s, [s.kind]: { ...s[s.kind], ...p } }));
  // (a function, not a component: the settings in it are the same ones when the view is drawn again)
  const group = (name: string, children: ReactNode) => {
    const closed = prefs.closed.includes(name);
    return (
      <fieldset key={name} className={cx(closed && 'folded')}>
        <legend><button type="button" aria-expanded={!closed} onClick={() => onPrefs(s => ({ ...s, closed: closed ? s.closed.filter(n => n !== name) : [...s.closed, name] }))} title={closed ? 'Show these settings' : 'Fold these settings away'}>{name}</button></legend>
        {!closed && children}
      </fieldset>
    );
  };
  const out = outOf(prefs);
  const written = out && !unwritten && (
    <>
      <label className="pcv-pick"><span>Written as</span>
        <select aria-label="What is written" value={out.value} title={out.what} onChange={e => onPrefs(s => ({ ...s, out: { ...s.out, [kind === 'picture' ? 'border' : kind]: e.target.value as SpriteOut & CharOut & BorderOut } }))}>
          {(kind === 'sprites' ? SPRITE_OUTS : kind === 'chars' ? CHAR_OUTS : BORDER_OUTS).map(x => <option key={x.value} value={x.value} title={x.what}>{x.label}</option>)}
        </select></label>
      <p className="pcv-what">{out.what[0].toUpperCase()}{out.what.slice(1)}.</p>
    </>
  );
  /** how many there are now; a number set by hand is one the part marked does not change any more */
  const now = kind === 'picture' ? null : madeShape(kind, prefs, part ?? { w: 320, h: 200 });
  const count = (p: { cols?: number; rows?: number }) => { if (kind !== 'picture' && now) onPrefs(s => ({ ...s, [kind]: { ...s[kind], cols: now.cols, rows: now.rows, ...p, follow: false } })); };
  const follow = kind !== 'picture' && (
    <label className="pcv-check" title={`As many ${kind === 'sprites' ? 'sprites' : 'characters'} as the part marked needs, for its shape and its size: mark another part and there are others. Without this the number is yours, and the part is fitted to it`}>
      <input type="checkbox" checked={prefs[kind].follow} onChange={(e) => { if (e.target.checked) onPrefs(s => ({ ...s, [kind]: { ...s[kind], follow: true } })); else count({}); }} /> Follow the part marked</label>
  );

  /** how a picture lies over the screen with its borders */
  const lying = (o: NonNullable<typeof over>) => {
    const move = (m: Partial<BorderMove>) => o.onMove({ ...o.move, ...m });
    return (
      <>
        <Slide label="Size" title="How large the picture lies over the screen and its border: 100 is as it is fitted to all that is open." value={o.move.size} min={MOVE_SIZES[0]} max={2} step={0.01} base={1} show={v => `${Math.round(v * 100)} %`} onChange={size => move({ size })} />
        <div className="pcv-pair pcv-moved">
          <Step label="Right" name="Moved to the right" title="How many pixels the picture is moved to the right from the middle; less than 0: to the left. It can be dragged over the screen too" value={o.move.x} min={-999} max={999} by={o.step[0]} onChange={x => move({ x })} />
          <Step label="Down" name="Moved down" title="How many pixels the picture is moved down from the middle; less than 0: up. It can be dragged over the screen too" value={o.move.y} min={-999} max={999} by={o.step[1]} onChange={y => move({ y })} />
        </div>
        <div className="pcv-tiny"><span className="pcv-what">Drag the picture over the screen to move it.</span><span className="grow" /><button type="button" className="btn tiny" disabled={!o.move.x && !o.move.y} onClick={() => move({ x: 0, y: 0 })} title="The picture in the middle again (Home)">Centre</button></div>
      </>
    );
  };

  /* ---- a C64 picture ---- */
  const picture = () => {
    const o = prefs.picture, info = CONV_FORMATS[o.format], m = CONV_MODES[info.mode];
    return group('C64 picture', <>
      <label className="pcv-pick"><span>Mode</span>
        <select aria-label="Graphics mode" value={info.mode} title={m.what} onChange={(e) => { const f = convFormatsOf(e.target.value as ConvMode)[0]; if (f) setPic({ format: f }); }}>
          {CONV_MODE_LIST.map(k => <option key={k} value={k} title={CONV_MODES[k].what}>{CONV_MODES[k].label}</option>)}
        </select></label>
      <label className="pcv-pick"><span>File</span>
        <select aria-label="File format" value={o.format} onChange={e => setPic({ format: e.target.value as ConvFormat })}>
          {convFormatsOf(info.mode).map(f => <option key={f} value={f}>{CONV_FORMATS[f].label} (.{CONV_FORMATS[f].ext})</option>)}
        </select></label>
      {m.bug && <p className="pcv-what">A FLI picture cannot draw its first three columns (24 pixels): they are left empty, as on a C64.</p>}
    </>);
  };

  /* ---- sprites in its borders ---- */
  const borders = () => {
    const o = prefs.picture, b = o.border, mode = CONV_FORMATS[o.format].mode, can = borderMode(mode), on = hasBorder(prefs), zones = over?.zones ?? [];
    const kindOf = (what: 'side' | 'ends', name: string, a: BorderAsk, set: (a: BorderAsk) => void) => {
      const z = zones.find(k => k.what === what), two = what === 'side' && a.layers === 'both', all = z ? z.cols * (z.hires + z.multi) : 0, size = (wide: boolean, tall: boolean) => `${wide ? 48 : 24} × ${tall ? 42 : 21}`;
      return (
        <div className="pcv-border">
          <label className="pcv-pick"><span>Sprites</span>
            <select aria-label={`${name}: kind of sprites`} value={a.layers} title="Multicolour: three colours and the background in each sprite. Hires: finer, with one colour. Both: a hires layer in front of a multicolour one, which takes twice as many of the C64's eight" onChange={e => set({ ...a, layers: e.target.value as BorderAsk['layers'] })}>
              <option value="mc">Multicolour</option><option value="hires">Hires</option><option value="both">Hires over multicolour</option>
            </select></label>
          <label className="pcv-pick"><span>Their size</span>
            <select aria-label={`${name}: size of the sprites`} value={a.wide == null && !a.tall && !two ? '' : size(two || !!a.wide, a.tall)} title={two ? 'With two layers at the sides a C64 has the time for twice as wide ones only' : 'Sprites twice as wide reach further, and those twice as high are half as many. Their pixels are twice as wide or high too: the picture is converted to such pixels there'}
              onChange={(e) => { const v = e.target.value; set({ ...a, wide: v === '' ? null : v.startsWith('48'), tall: v.endsWith('42') }); }}>
              <option value="" disabled={two}>{z && a.wide == null && !a.tall ? `As it suits: ${size(z.wide, false)}` : 'As it suits'}</option>
              {([[false, false, ''], [true, false, ': twice as wide'], [false, true, ': twice as high'], [true, true, ': twice both ways']] as const).map(([w, h, say]) => <option key={size(w, h)} value={size(w, h)} disabled={two && !w}>{size(w, h)}{say}</option>)}
            </select></label>
          {z && <p className="pcv-what">{what === 'side' ? `${all} of the C64's 8 sprites on each line, used ${z.rows} times over.` : `${all} sprites on each line, ${z.cols * (z.wide ? 48 : 24)} pixels across, in ${z.tall ? 'a row above and one' : 'two rows above and two'} below.`}</p>}
          {what === 'ends' && !!over?.short && <p className="pcv-what warn">{over.short} pixels of the picture's width are not reached there: a C64 has eight sprites on a line. {a.layers === 'both' || b.sideAs.layers === 'both' ? 'One layer instead of two reaches further.' : z && !z.wide ? 'Twice as wide ones reach further.' : ''}</p>}
        </div>
      );
    };
    return group('Border sprites', <>
      {!can && <p className="pcv-what">{CONV_MODES[mode].label} leaves a C64 no time for sprites in the border: Multicolour and Hires do.</p>}
      <label className="pcv-check" title="The border at the left and at the right is opened, and the picture goes on there: 32 pixels on each side, drawn with sprites"><input type="checkbox" checked={b.side} disabled={!can} onChange={e => setBorder({ side: e.target.checked })} /> Side borders</label>
      {can && b.side && kindOf('side', 'Side borders', b.sideAs, sideAs => setBorder({ sideAs }))}
      <label className="pcv-check" title="The border above and below the screen is opened, and the picture goes on there: 35 lines above and 37 below, drawn with sprites"><input type="checkbox" checked={b.ends} disabled={!can} onChange={e => setBorder({ ends: e.target.checked })} /> Upper and lower border</label>
      {can && b.ends && kindOf('ends', 'Upper and lower border', b.endsAs, endsAs => setBorder({ endsAs }))}
      {on && over && <>
        {(over.missed.side || over.missed.ends) && <p className="pcv-what warn">The picture does not reach the {over.missed.side && over.missed.ends ? 'borders' : over.missed.side ? 'side borders' : 'upper and the lower border'}: make it larger, or {own.fit === 'fill' ? 'move it' : <button type="button" className="pcv-link" title="All that is open filled, the picture's shape kept: what does not fit is cut off" onClick={() => set({ fit: 'fill' })}>fill all that is open</button>}.</p>}
        <label className="pcv-pick"><span>Border <code>$d020</code></span>
          <select aria-label="Border colour" value={b.color} disabled={b.side && b.ends} title={b.side && b.ends ? 'All of the border is open: its colour is not seen' : 'The colour of the border that is closed ($d020)'} onChange={e => setBorder({ color: Number(e.target.value) })}>
            {C64_COLOR_NAMES.map((n, c) => <option key={c} value={c}>{c}: {n}</option>)}
          </select></label>
        {lying(over)}
        {written}
      </>}
    </>);
  };

  /* ---- sprites ---- */
  const sprites = () => {
    const o = prefs.sprites, s = matShape({ ...o, ...now! }), n = s.hires + s.multi, size = matSize(s), busy = s.cols * n, colours = n + (s.multi ? 2 : 0), layers = (hires: number, multi: number) => { if (hires + multi >= 1) setSpr({ hires, multi }); };
    const everywhere = (
      <label className="pcv-check" title="A mat over all of the screen and the borders around it, which are opened: eight sprites side by side, each twice as wide, and seven rows of them twice as high. The picture is dragged over the screen to choose how it lies">
        <input type="checkbox" checked={o.whole} onChange={e => setSpr(e.target.checked ? { whole: true, wide: true, tall: true } : { whole: false })} /> Over the whole screen and its borders</label>
    );
    const twice = (
      <div className="pcv-checks">
        <label className="pcv-check" title={o.whole ? 'Eight sprites cover the width of the screen and its borders only when each is twice as wide' : 'X-expanded: each pixel two wide, so seven columns cover the screen\'s width'}><input type="checkbox" checked={o.wide} disabled={o.whole} onChange={e => setSpr({ wide: e.target.checked })} /> Twice as wide</label>
        <label className="pcv-check" title={o.whole ? 'Y-expanded: each pixel two high, and seven rows. Without this there are fourteen rows, finer pixels and twice as many bytes' : 'Y-expanded: each pixel two high, so five rows cover the screen\'s height'}><input type="checkbox" checked={o.tall} onChange={e => setSpr({ tall: e.target.checked })} /> Twice as high</label>
      </div>
    );
    if (o.whole) return group('Sprites', <>
      {everywhere}
      <label className="pcv-pick"><span>Sprites</span>
        <select aria-label="Kind of sprites" value={s.multi ? 'mc' : 'hires'} title="All eight sprites of a line lie side by side: there is one layer of them" onChange={e => setSpr(e.target.value === 'mc' ? { multi: Math.max(1, o.multi) } : { hires: Math.max(1, o.hires), multi: 0 })}>
          <option value="mc">Multicolour: three colours in each</option><option value="hires">Hires: finer, one colour in each</option>
        </select></label>
      {twice}
      <p className="pcv-what">{s.cols * s.rows} sprites of 48 × {s.tall ? 42 : 21} pixels, {s.cols} × {s.rows}. Each of their pixels is {(s.multi ? 2 : 1) * 2} of the screen&rsquo;s wide and {s.tall ? 2 : 1} high.</p>
      {over && lying(over)}
      {written}
    </>);
    return group('Sprites', <>
      {everywhere}
      <div className="pcv-matrow">
        <MatPicker cols={s.cols} rows={s.rows} maxCols={matMaxCols(s.wide, n)} maxRows={matMaxRows(s.tall)} onPick={(cols, rows) => count({ cols, rows })} />
        <div>
          <Step label="Columns" title="Sprites side by side: with more layers there is room for fewer" value={s.cols} min={1} max={matMaxCols(s.wide, n)} onChange={cols => count({ cols })} />
          <Step label="Rows" title="Rows of sprites under each other: the C64's eight sprites used again for each row (a multiplexer), one row after the other" value={s.rows} min={1} max={matMaxRows(s.tall)} onChange={rows => count({ rows })} />
          {follow}
          <p className="pcv-what">{size.width} × {size.height} pixels{!o.follow && o.cols > s.cols ? `: ${o.cols} columns were asked for, and there is room for ${s.cols}` : ''}</p>
        </div>
      </div>
      <Step label="Hires layers, in front" name="Hires layers" title="Layers of hires sprites: one colour in each, 24 × 21 fine pixels. One in front draws outlines and detail over the multicolour ones" value={s.hires} min={s.multi ? 0 : 1} max={MAT_LINE - s.multi} onChange={v => layers(v, s.multi)} />
      <Step label="Multicolour layers, behind" name="Multicolour layers" title="Layers of multicolour sprites: each has a colour of its own and two that all of them share, in 12 × 21 wide pixels" value={s.multi} min={s.hires ? 0 : 1} max={MAT_LINE - s.hires} onChange={v => layers(s.hires, v)} />
      <div className="pcv-line" title="A C64 has eight sprites on each raster line: columns × layers of them are used, a colour for each layer">
        <span className="boxes" aria-hidden>{Array.from({ length: MAT_LINE }, (_, i) => <i key={i} className={cx(i < busy && 'on')} style={i < busy ? { '--l': Math.floor(i / s.cols) } as React.CSSProperties : undefined} />)}</span>
        <span>{busy} of 8 on each line</span>
      </div>
      <p className="pcv-what">{colours === 1 ? 'One colour' : `Up to ${colours} colours`} in each sprite&rsquo;s place, and the background&rsquo;s. More layers give more colours and leave room for fewer columns.</p>
      {twice}
      {written}
    </>);
  };
  const spriteColours = () => {
    const o = prefs.sprites, s = matShape({ ...o, ...now! }), can = matRowColours(s), auto = 'The one it is drawn best with';
    return group('Shared colours', <>
      <Colour label="Background" name="Background colour" title="The colour behind the sprites, and of the screen around them ($d021)" value={o.bg} auto={auto} onChange={bg => setSpr({ bg })} />
      <label className="pcv-check" title="The background is a colour more for the picture. Without this the sprites are drawn whole, and can be moved over anything"><input type="checkbox" checked={o.holes} onChange={e => setSpr({ holes: e.target.checked })} /> Seen through the sprites where it is the nearest colour</label>
      <Colour label={<>First <code>$d025</code></>} name="First multicolour" title="The first of the two colours every multicolour sprite has ($d025)" value={o.mc1} auto={auto} disabled={!s.multi} onChange={mc1 => setSpr({ mc1 })} />
      <Colour label={<>Second <code>$d026</code></>} name="Second multicolour" title="The second of the two colours every multicolour sprite has ($d026)" value={o.mc2} auto={auto} disabled={!s.multi} onChange={mc2 => setSpr({ mc2 })} />
      <label className="pcv-check" title={!s.multi ? 'Only multicolour sprites have the two' : !can ? 'Between two rows there is no time to change them with this many sprites' : 'The two are changed between the rows, as the multiplexer runs: more colours in all'}>
        <input type="checkbox" checked={o.byRow && can} disabled={!can || s.rows < 2 || (o.mc1 != null && o.mc2 != null)} onChange={e => setSpr({ byRow: e.target.checked })} /> Two of its own for each row of sprites</label>
      {s.multi > 0 && !can && s.rows > 1 && <p className="pcv-what">With this many layers a C64 has no time to change the two between two rows: all of the sprites share one pair.</p>}
    </>);
  };

  /* ---- characters ---- */
  const chars = () => {
    const o = prefs.chars, m = CHAR_MODES[o.mode], { cols, rows } = now!;
    return group('Chars', <>
      <label className="pcv-pick"><span>Mode</span>
        <select aria-label="Character mode" value={o.mode} title={m.what} onChange={e => setChr({ mode: e.target.value as CharMode })}>
          {CHAR_MODE_LIST.map(k => <option key={k} value={k} title={CHAR_MODES[k].what}>{CHAR_MODES[k].label}</option>)}
        </select></label>
      <p className="pcv-what">{m.what[0].toUpperCase()}{m.what.slice(1)}.</p>
      <div className="pcv-pair">
        <Step label="Columns" title="Cells side by side, 8 pixels each: 40 is all of the screen" value={cols} min={1} max={CHAR_COLS} onChange={v => count({ cols: v })} />
        <Step label="Rows" title="Cells under each other, 8 pixels each: 25 is all of the screen" value={rows} min={1} max={CHAR_ROWS} onChange={v => count({ rows: v })} />
      </div>
      <div className="pcv-tiny">
        {follow}
        <span className="grow" />
        <button type="button" className="btn tiny" disabled={!o.follow && cols === CHAR_COLS && rows === CHAR_ROWS} onClick={() => count({ cols: CHAR_COLS, rows: CHAR_ROWS })} title="40 × 25 cells, whatever part is marked">Whole screen</button>
      </div>
      <Slide label="Chars at most" title={`The most characters the set may have (${m.max} in this mode). When the picture asks for more, those that are missed least go, and the others are drawn anew to suit all the cells they are in.`} value={Math.min(o.max, m.max)} min={2} max={m.max} step={1} base={m.max} show={v => String(v)} onChange={max => setChr({ max: max >= m.max ? 256 : max })} />
      {written}
    </>);
  };
  const charColours = () => {
    const o = prefs.chars, regs = CHAR_MODES[o.mode].regs;
    return group('Shared colours', <>
      {regs.map((r, k) => <Colour key={r} label={k ? <>Colour {k + 1} <code>{r}</code></> : 'Background'} name={k ? `Shared colour ${k + 1}` : 'Background colour'} title={`${r}: a colour every cell of the screen can have`} value={o.bgs[k]} auto="The one it is drawn best with"
        onChange={v => setChr({ bgs: o.bgs.map((b, i) => (i === k ? v : b)) })} />)}
    </>);
  };

  /* ---- what all of them have ---- */
  const fits = fitsOf(kind, liesFree(prefs)), fit = fitShown(prefs), dither = CONV_DITHERS.find(x => x.value === own.dither);
  const fitting = () => group('The picture', <>
    <label className="pcv-pick"><span>Fit</span>
      <select aria-label="How the picture is fitted" value={fit} title={fits.find(f => f.value === fit)?.what} onChange={e => set({ fit: e.target.value as MadeFit })}>
        {fits.map(f => <option key={f.value} value={f.value} title={f.what}>{f.label}</option>)}
      </select></label>
    <Slide label="Brightness" title="Brighter or darker." value={tone.brightness} min={-1} max={1} step={0.02} base={0} show={pct} onChange={v => setTone({ brightness: v })} />
    <Slide label="Contrast" title="More or less between dark and bright." value={tone.contrast} min={-1} max={1} step={0.02} base={0} show={pct} onChange={v => setTone({ contrast: v })} />
    <Slide label="Saturation" title="More or less colour: all the way down is a grey picture." value={tone.saturation} min={-1} max={1} step={0.02} base={0} show={pct} onChange={v => setTone({ saturation: v })} />
    <Slide label="Gamma" title="The middle tones brighter (above 1) or darker, black and white left where they are." value={tone.gamma} min={0.4} max={2.5} step={0.02} base={1} show={v => v.toFixed(2)} onChange={v => setTone({ gamma: v })} />
    <Slide label="Sharpen" title="Edges made clearer before the picture is converted: fine detail survives the C64's large pixels better." value={tone.sharpen} min={0} max={1} step={0.02} base={0} show={hundred} onChange={v => setTone({ sharpen: v })} />
    <Slide label="Smooth" title="Noise and grain taken away before the picture is converted: fewer stray pixels and colour clashes." value={tone.smooth} min={0} max={1} step={0.02} base={0} show={hundred} onChange={v => setTone({ smooth: v })} />
    <label className="pcv-check" title="The darkest of the picture made black and the brightest white: a flat picture uses all of the C64's brightness"><input type="checkbox" checked={tone.levels} onChange={e => setTone({ levels: e.target.checked })} /> Stretch its levels: darkest to black, brightest to white</label>
  </>);
  const dithers = () => group('Dither', <>
    <div className="pcv-pick"><span>Method</span>
      <select aria-label="Dither" value={own.dither} title={dither?.what} onChange={e => set({ dither: e.target.value as ConvDither })}>
        {CONV_DITHERS.map(x => <option key={x.value} value={x.value} title={x.what}>{x.label}{tried?.diffs[x.value] != null ? `: off by ${tried.diffs[x.value]!.toFixed(2)}${tried.best === x.value && !tried.going ? ' (the nearest)' : ''}` : ''}</option>)}
      </select>
      <button type="button" className="btn small" disabled={!part || !!tried?.going} onClick={onCompare} title="Every dither tried with the settings as they are: the list says how far off each is (lower is nearer the picture)">{tried?.going ? 'Comparing…' : 'Compare'}</button>
    </div>
    <p className="pcv-what">{dither?.what}.{tried && !tried.going && tried.best && tried.best !== own.dither ? <> <button type="button" className="pcv-link" onClick={() => set({ dither: tried.best! })}>Take the nearest: {CONV_DITHERS.find(x => x.value === tried.best)?.label}</button></> : null}</p>
    <Slide label="Strength" title="How much of the dither: none of it is the nearest colour for each pixel." value={own.strength} min={0} max={1} step={0.05} base={d.strength} disabled={own.dither === 'none'} show={hundred} onChange={v => set({ strength: v })} />
    {kind === 'picture' && CONV_MODES[CONV_FORMATS[prefs.picture.format].mode].frames === 2 && <Slide label="Interlace" title="How much the second frame makes up for what the first is off by: more gives more mixed colours, and more flicker." value={prefs.picture.mix} min={0} max={1} step={0.05} base={CONV_DEFAULTS.mix} show={hundred} onChange={v => setPic({ mix: v })} />}
  </>);
  const allowed = (own.colors & 0xffff) || 0xffff, rgb = convColors(tone.palette), palettes = paletteList(useLoadedPalettes(), tone.palette);
  const toggle = (c: number) => { const n = allowed ^ (1 << c); let bits = 0; for (let k = 0; k < 16; k++) bits += (n >> k) & 1; if (bits >= 2) set({ colors: n }); };
  const background = () => {
    const o = prefs.picture, info = CONV_FORMATS[o.format], noBg = !HAS_BG.includes(info.mode), black = !!info.black;
    return (
      <Colour label="Background" name="Background colour" title={noBg ? 'This mode has no background colour of its own' : black ? `${info.label}'s file has no place for the background: it is black` : 'The background ($d021): the one colour all the cells share'}
        value={black ? 0 : noBg ? null : o.bg} auto={noBg ? 'None in this mode' : 'The one it is drawn best with'} disabled={noBg || black} onChange={bg => setPic({ bg })} />
    );
  };
  const colours = () => group('Colours', <>
    <label className="pcv-pick"><span>Palette</span>
      <select aria-label="Palette" value={tone.palette} title="The colours a C64 is taken to show: what the picture's colours are matched to" onChange={e => setTone({ palette: e.target.value as ConvTone['palette'] })}>
        {palettes.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
    <label className="pcv-pick"><span>Compare as</span>
      <select aria-label="How colours are compared" value={tone.metric} title={CONV_METRICS.find(x => x.value === tone.metric)?.what} onChange={e => setTone({ metric: e.target.value as ConvTone['metric'] })}>
        {CONV_METRICS.map(x => <option key={x.value} value={x.value} title={x.what}>{x.label}: {x.what}</option>)}
      </select></label>
    <Slide label="Brightness first" title="How much brightness counts beside colour when two colours are compared: more keeps the picture's shapes, less its colours." value={own.luma} min={0.25} max={4} step={0.05} base={d.luma} show={v => `×${v.toFixed(2)}`} onChange={v => set({ luma: v })} />
    {kind === 'picture' && background()}
    <div className="pcv-cols" role="group" aria-label="The colours the picture may use">
      {rgb.map((c, k) => (
        <button type="button" key={k} className={cx('pcv-col', (allowed >> k) & 1 ? 'on' : 'out', used != null && !!((used >> k) & 1) && 'used')} aria-pressed={!!((allowed >> k) & 1)} aria-label={C64_COLOR_NAMES[k]}
          title={`${k}: ${C64_COLOR_NAMES[k]}${(allowed >> k) & 1 ? '' : ' (not used)'}`} style={{ background: `rgb(${c[0]},${c[1]},${c[2]})` }} onClick={() => toggle(k)} />
      ))}
    </div>
    <div className="pcv-col-btns">
      <span className="pcv-what">The colours the picture may use: click one to leave it out.</span>
      <button type="button" className="btn tiny" disabled={allowed === 0xffff} onClick={() => set({ colors: 0xffff })}>All</button>
      <button type="button" className="btn tiny" disabled={allowed === GREYS} onClick={() => set({ colors: GREYS })} title="Black, white and the three greys">Greys</button>
    </div>
  </>);
  return (
    <div className="pcv-set">
      {kind === 'picture' ? <>{picture()}{borders()}</> : kind === 'sprites' ? <>{sprites()}{spriteColours()}</> : <>{chars()}{charColours()}</>}
      {fitting()}
      {dithers()}
      {colours()}
    </div>
  );
}
