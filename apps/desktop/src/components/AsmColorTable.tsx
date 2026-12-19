/* A colour table made by sight (the Assembler, spec 10.7 Färgtabeller): Insert block → Table → Colours, and Edit… on a
 * block of the script colortable. The table is a strip of the C64's colours: a ramp to start from, the palette's
 * colours clicked into it (in place of the one picked in the strip, else at its end) or dragged where they go, the
 * strip's own colours dragged to another place, a picked one taken away with Delete; the tools turn it back to front,
 * mirror it there and back, make it a step darker or lighter. Each colour can be so many lines (stretch), and go in
 * the byte as it is, in the high nibble or in both. The effect animates it (cycle, ping-pong, fades, a flash, a pulse,
 * grow, sparkle, shine) as frames, played here as raster bars down the border and as a colour wash across a line,
 * with every frame drawn under them as a row: what the block will hold (core color-tables.ts colorTableFrames, which
 * the script makes too). */
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent } from 'react';
import { COLOR_EFFECTS, COLOR_NAMES, COLOR_RAMPS, COLOR_DARKER, COLOR_LIGHTER, type ColorEffect, type ColorNibble, type ColorTable } from '@mimir/core';
import { C64 } from '../lib/palette';
import { FRAME_SPEEDS } from '../lib/frames';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';

/** the most colours the strip holds (stretch, repeat and length make the table longer) */
export const STRIP_MAX = 256;
const name = (c: number) => `${COLOR_NAMES[c][0].toUpperCase()}${COLOR_NAMES[c].slice(1)}`;
/** the effects as the dialog says them: their label and what they do */
export const EFFECT_INFO: Record<ColorEffect, { label: string; title: string; step?: boolean }> = {
  none: { label: 'None', title: 'One table, as it is: a program that wants it to move moves its index' },
  cycle: { label: 'Cycle', title: 'The colours move round, a step a frame, the last coming in at the start again: raster bars rolling, a colour wash', step: true },
  pingpong: { label: 'Ping-pong', title: 'The colours move one way and back again', step: true },
  fadeout: { label: 'Fade out', title: 'Each colour a step darker a frame, down to black' },
  fadein: { label: 'Fade in', title: 'From black, each colour a step lighter a frame, up to its own' },
  fadewhite: { label: 'Fade to white', title: 'Each colour a step lighter a frame, up to white' },
  flash: { label: 'Flash', title: 'Up to white and back down to the colours' },
  pulse: { label: 'Pulse', title: 'Down to black and back up to the colours' },
  grow: { label: 'Grow', title: 'The colours come one by one from the start; where none is yet, the background colour' },
  sparkle: { label: 'Sparkle', title: 'Here and there a colour flashes to the spark colour, each frame other places (the same seed, the same sparkles)' },
  shine: { label: 'Shine', title: 'A light runs over the colours from one end to the other', step: true },
};
const NIBBLES: { id: ColorNibble; label: string; title: string }[] = [
  { id: 'low', label: 'As it is', title: 'Each byte the colour, 0 to 15: $d020, $d021, colour RAM' },
  { id: 'high', label: 'High nibble', title: 'Each colour times 16: the high nibble, as a bitmap\'s screen byte has pixel 1\'s colour' },
  { id: 'both', label: 'Both nibbles', title: 'The colour in both nibbles ($11, $66 …): both of a screen byte\'s colours' },
];

/** a ramp's or a table's colours drawn as a little strip */
export function ColorStrip({ colors, className, height = 12, max = 64 }: { colors: readonly number[]; className?: string; height?: number; max?: number }) {
  const shown = colors.slice(0, max);
  return <span className={cx('ct-mini', className)} style={{ height }} aria-hidden="true">{shown.map((c, i) => <span key={i} style={{ background: C64[c & 15] }} />)}</span>;
}

/** what the editor changes: the table's colours and what is done to them; `number` fields kept as typed */
export interface ColorTableEditorProps {
  table: ColorTable;
  onChange: (t: Partial<ColorTable>) => void;
  /** how many frames the effect has by itself (shown in the empty Frames field) */
  auto: number | null;
}

/** a number field: what is typed kept until it is a number of [lo, hi], given on as one */
function NumField({ label, value, lo, hi, empty, onValue, title, aria }: { label: string; value: number; lo: number; hi: number; empty?: { value: number; text: string }; onValue: (v: number) => void; title: string; aria: string }) {
  const [text, setText] = useState(empty && value === empty.value ? '' : String(value));
  useEffect(() => { const v = text.trim() === '' && empty ? empty.value : Number(text); if (v !== value) setText(empty && value === empty.value ? '' : String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = !(text.trim() === '' && empty) && !(/^-?\d+$/.test(text.trim()) && +text >= lo && +text <= hi);
  return (
    <label className="gfxv-field small" title={title}>{label}
      <input className={cx('mono ab-num', bad && 'bad')} aria-label={aria} value={text} placeholder={empty?.text} spellCheck={false}
        onChange={e => { const t = e.target.value.replace(/[^\d-]/g, ''); setText(t); const v = t.trim() === '' && empty ? empty.value : Number(t); if ((t.trim() !== '' || empty) && Number.isInteger(v) && v >= lo && v <= hi) onValue(v); }} />
    </label>
  );
}

/** a colour chosen from the 16 */
function ColorSelect({ value, onValue, aria, title }: { value: number; onValue: (c: number) => void; aria: string; title: string }) {
  return (
    <span className="ct-select" title={title}>
      <span className="ct-dot" style={{ background: C64[value] }} aria-hidden="true" />
      <select aria-label={aria} value={value} onChange={e => onValue(Number(e.target.value))}>{COLOR_NAMES.map((_, c) => <option key={c} value={c}>{c} {name(c)}</option>)}</select>
    </span>
  );
}

export function ColorTableEditor({ table, onChange, auto }: ColorTableEditorProps) {
  const colors = table.colors;
  const [sel, setSel] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ from: 'strip' | 'palette'; i: number } | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { if (sel != null && sel >= colors.length) setSel(colors.length ? colors.length - 1 : null); }, [colors.length, sel]);
  const set = (next: number[], pick: number | null = sel) => { onChange({ colors: next.slice(0, STRIP_MAX) }); setSel(pick); };
  const full = colors.length >= STRIP_MAX;
  /** a colour of the palette: in place of the one picked, else at the end (Shift: after the one picked) */
  const put = (c: number, after: boolean) => {
    if (sel != null && !after) { const n = [...colors]; n[sel] = c; set(n); return; }
    if (full) return;
    const at = sel != null ? sel + 1 : colors.length, n = [...colors];
    n.splice(at, 0, c);
    set(n, sel != null ? at : null);
  };
  const remove = () => { if (sel == null) return; const n = colors.filter((_, i) => i !== sel); set(n, n.length ? Math.min(sel, n.length - 1) : null); };
  const move = (by: number) => { if (sel == null) return; const to = sel + by; if (to < 0 || to >= colors.length) return; const n = [...colors]; [n[sel], n[to]] = [n[to], n[sel]]; set(n, to); };
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const by = e.key === 'ArrowLeft' ? -1 : 1; if (e.altKey) move(by); else setSel(s => Math.max(0, Math.min(colors.length - 1, (s ?? (by < 0 ? colors.length : -1)) + by))); }
    else if (e.key === 'Escape' && sel != null) { e.stopPropagation(); setSel(null); }
    else if (/^[0-9a-f]$/i.test(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); put(parseInt(e.key, 16), e.shiftKey); }
  };
  // (dragged: a colour of the strip to another place, one of the palette in between two)
  const dropAt = (e: DragEvent, i: number) => {
    e.preventDefault();
    const d = drag;
    setDrag(null); setOver(null);
    if (!d) return;
    if (d.from === 'palette') { if (full) return; const n = [...colors]; n.splice(i, 0, d.i); set(n, i); return; }
    if (d.i === i || d.i + 1 === i) return;
    const n = [...colors], [c] = n.splice(d.i, 1), to = d.i < i ? i - 1 : i;
    n.splice(to, 0, c);
    set(n, to);
  };
  const slotOf = (e: DragEvent<HTMLElement>, i: number) => { const r = e.currentTarget.getBoundingClientRect(); return e.clientX > r.left + r.width / 2 ? i + 1 : i; };
  const effect = EFFECT_INFO[table.effect];
  return (
    <div className="ct-edit" role="group" aria-label="The colour table">
      <div className="ab-row ct-ramps" role="group" aria-label="Start from">
        <span className="ab-head">Start from</span>
        {COLOR_RAMPS.map(r => (
          <button key={r.id} type="button" className="btn small ct-ramp" title={`${r.title}: ${r.colors.length} colours`} onClick={() => set([...r.colors], null)}>
            <ColorStrip colors={r.colors} height={10} />{r.label}</button>
        ))}
      </div>
      <div className="ab-row ct-pal-row">
        <span className="ab-head">Palette</span>
        <div className="ct-palette" role="group" aria-label="The palette">
          {C64.map((rgb, c) => (
            <button key={c} type="button" className="ct-sw ct-pal" style={{ '--sw': rgb } as CSSProperties} aria-label={`${name(c)} (${c})`} draggable
              title={`${c} ${name(c)} ($${c.toString(16)}). Click: ${sel != null ? 'in place of the colour picked in the table (Shift: after it)' : 'at the end of the table'}; or drag it where it goes. Keys 0-9 and a-f do the same in the table`}
              onClick={e => { put(c, e.shiftKey); if (sel != null) strip.current?.focus(); }} onDragStart={e => { e.dataTransfer.setData('text/plain', String(c)); e.dataTransfer.effectAllowed = 'copy'; setDrag({ from: 'palette', i: c }); }} onDragEnd={() => { setDrag(null); setOver(null); }}>
              <span className="ct-pal-n">{c.toString(16)}</span></button>
          ))}
        </div>
      </div>
      <div className="ab-row ct-strip-row">
        <span className="ab-head">The table</span>
        <div ref={strip} className={cx('ct-strip', drag && 'dragging')} role="listbox" aria-label="Its colours" tabIndex={0} onKeyDown={keys}
          aria-activedescendant={sel != null ? `ct-c-${sel}` : undefined}
          onDragOver={e => { if (drag && !colors.length) { e.preventDefault(); setOver(0); } }} onDrop={e => { if (!colors.length) dropAt(e, 0); }}>
          {!colors.length && <span className="muted small ct-empty">No colours: click the palette's, or start from a ramp</span>}
          {colors.map((c, i) => (
            <span key={i} id={`ct-c-${i}`} role="option" aria-selected={sel === i} aria-label={`Colour ${i + 1}: ${COLOR_NAMES[c]}`}
              className={cx('ct-sw ct-cell', sel === i && 'on', over === i && 'drop-before', over === i + 1 && i === colors.length - 1 && 'drop-after', drag?.from === 'strip' && drag.i === i && 'moving')}
              style={{ '--sw': C64[c] } as CSSProperties} title={`${i + 1}: ${c} ${name(c)}. Click to pick it (then a colour of the palette goes in its place); drag it to move it; Delete takes it away, Alt+← → moves it`}
              draggable onDragStart={e => { e.dataTransfer.setData('text/plain', String(c)); e.dataTransfer.effectAllowed = 'move'; setDrag({ from: 'strip', i }); setSel(i); }} onDragEnd={() => { setDrag(null); setOver(null); }}
              onDragOver={e => { if (!drag) return; e.preventDefault(); setOver(slotOf(e, i)); }} onDrop={e => dropAt(e, slotOf(e, i))}
              onClick={() => { setSel(s => (s === i ? null : i)); strip.current?.focus(); }} />
          ))}
        </div>
        <span className="muted small mono ct-count" aria-label="How many colours">{colors.length}</span>
      </div>
      <div className="ab-row ct-tools" role="group" aria-label="Tools">
        <span className="ab-head" />
        <button type="button" className="btn small" disabled={colors.length < 2} title="Back to front" onClick={() => set([...colors].reverse(), sel != null ? colors.length - 1 - sel : null)}>Reverse</button>
        <button type="button" className="btn small" disabled={colors.length < 2 || colors.length * 2 - 1 > STRIP_MAX} title="There and back: the colours, then the same back without the last (a raster bar from one half)" onClick={() => set([...colors, ...colors.slice(0, -1).reverse()])}>Mirror</button>
        <button type="button" className="btn small" disabled={!colors.length} title="Each colour a step darker, its hue kept where the palette has one (black stays black)" onClick={() => set(colors.map(c => COLOR_DARKER[c]))}>Darker</button>
        <button type="button" className="btn small" disabled={!colors.length} title="Each colour a step lighter (white stays white)" onClick={() => set(colors.map(c => COLOR_LIGHTER[c]))}>Lighter</button>
        <button type="button" className="btn small" disabled={sel == null} title="Take the colour picked away (Delete)" onClick={remove}><Icon name="x" size={12} />Remove</button>
        <button type="button" className="btn small" disabled={!colors.length} title="No colours" onClick={() => set([], null)}>Clear</button>
      </div>
      <div className="ab-row">
        <span className="ab-head">Each colour</span>
        <NumField label="Lines" aria="Each colour so many times" value={table.stretch} lo={1} hi={64} onValue={v => onChange({ stretch: v })} title="Each colour so many times in the table: a raster bar's lines for each colour (stretch)" />
        <div className="seg" role="radiogroup" aria-label="In the byte">
          {NIBBLES.map(x => <button key={x.id} type="button" role="radio" aria-checked={table.nibble === x.id} className={cx(table.nibble === x.id && 'on')} title={x.title} onClick={() => onChange({ nibble: x.id })}>{x.label}</button>)}
        </div>
      </div>
      <div className="ab-row ct-effects" role="radiogroup" aria-label="Effect">
        <span className="ab-head">Effect</span>
        <div className="ct-effect-list">
          {COLOR_EFFECTS.map(e => <label key={e} className="check" title={EFFECT_INFO[e].title}><input type="radio" name="ct-effect" checked={table.effect === e} onChange={() => onChange({ effect: e })} /><span>{EFFECT_INFO[e].label}</span></label>)}
        </div>
      </div>
      {table.effect !== 'none' && <div className="ab-row">
        <span className="ab-head" />
        <NumField label="Frames" aria="Frames" value={table.frames} lo={0} hi={4096} empty={{ value: 0, text: auto != null ? `${auto}` : 'auto' }} onValue={v => onChange({ frames: v })}
          title={`How many frames the effect has; empty: as many as it needs to come round${auto != null ? ` (${auto})` : ''}`} />
        {effect.step && <NumField label="Step" aria="Step" value={table.step} lo={-128} hi={127} onValue={v => onChange({ step: v })} title="How many places the colours move a frame; below 0 the other way" />}
        {table.effect === 'grow' && <ColorSelect aria="Background colour" title="Where no colour is yet" value={table.back} onValue={v => onChange({ back: v })} />}
        {table.effect === 'sparkle' && <>
          <ColorSelect aria="Spark colour" title="The colour that flashes" value={table.spark} onValue={v => onChange({ spark: v })} />
          <NumField label="Seed" aria="Seed" value={table.seed} lo={0} hi={65535} onValue={v => onChange({ seed: v })} title="Where the sparkles' chance starts: the same seed, the same sparkles" />
        </>}
      </div>}
    </div>
  );
}

/** how long a frame is shown, kept from table to table */
let lastSpeed = 4;

/**
 * A colour table's frames played: as raster bars down the border (each colour a band), as a wash across a line of
 * text, and every frame a row under them with the one shown marked. ▶/⏸, a frame back and on, and how long each is
 * shown (the C64's frames, 50 a second). The dialog's, and the Inspector's for a block of colours (AsmBlockType's
 * AsmColourPlayer), `compact`: as narrow as the Inspector (narrower bars, a smaller wash, the rows fitted to 170 pixels).
 */
export function ColorFramesPreview({ frames, label = 'The colour table played', compact = false }: { frames: readonly (readonly number[])[]; label?: string; compact?: boolean }) {
  const n = frames.length, size = frames[0]?.length ?? 0;
  const [at, setAt] = useState(0), [playing, setPlaying] = useState(true), [speed, setSpeedState] = useState(lastSpeed);
  const setSpeed = (v: number) => { lastSpeed = v; setSpeedState(v); };
  const shown = n ? at % n : 0;
  useEffect(() => { if (!playing || n < 2) return; const id = setInterval(() => setAt(a => (a + 1) % n), speed * 20); return () => clearInterval(id); }, [playing, n, speed]);
  const f = frames[shown] ?? [];
  // the bars: each colour a band, as many lines as fit 168 (1 to 8 a colour), the table again under it while there is room
  const band = size ? Math.max(1, Math.min(8, Math.floor(168 / size))) : 1;
  const bars = useRef<HTMLCanvasElement>(null), grid = useRef<HTMLCanvasElement>(null);
  const H = 168, W = compact ? 80 : 120;
  useEffect(() => {
    const g = bars.current?.getContext('2d');
    if (!g) return;
    g.fillStyle = C64[0]; g.fillRect(0, 0, W, H);
    if (!size) return;
    for (let y = 0; y < H; y += band) { g.fillStyle = C64[f[Math.floor(y / band) % size] & 15]; g.fillRect(0, y, W, band); }
    // (the screen in the middle, as the border's bars are seen round it)
    g.fillStyle = C64[6]; g.fillRect(W / 6, 24, W - W / 3, H - 48);
  }, [f, size, band, W]);
  // every frame a row: a cell each colour (1 to 16 px wide, 480 at most), a row each frame (1 to 10 px high, so that it
  // fits under the colour wash beside the bars)
  const cw = size ? Math.max(1, Math.min(16, Math.floor((compact ? 170 : 480) / size))) : 1, ch = n ? Math.max(1, Math.min(10, Math.floor(128 / n))) : 1;
  const GW = Math.max(1, size * cw), GH = Math.max(1, Math.min(n, 168) * ch);
  useEffect(() => {
    const g = grid.current?.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, GW, GH);
    frames.slice(0, 168).forEach((row, y) => row.forEach((c, x) => { g.fillStyle = C64[c & 15]; g.fillRect(x * cw, y * ch, cw, ch); }));
  }, [frames, GW, GH, cw, ch]);
  const wash = 'MIMIR COLOUR TABLE';
  return (
    <div className={cx('ct-play', compact && 'compact')} role="group" aria-label={label}>
      <div className="ct-play-pics">
        <canvas ref={bars} className="ct-bars" width={W} height={H} style={{ width: W }} aria-label={`Raster bars, frame ${shown + 1} of ${n}`} data-frame={shown} />
        <div className="ct-play-side">
          <div className="ct-wash mono" aria-label="A colour wash">{[...wash].map((x, i) => <span key={i} style={{ color: x === ' ' ? undefined : C64[(f[i % Math.max(1, size)] ?? 1) & 15] }}>{x}</span>)}</div>
          <div className="ct-grid-wrap" title="Every frame a row, the first at the top; the one shown is marked">
            <canvas ref={grid} className="ct-grid" width={GW} height={GH} aria-label={`The ${n} frames, a row each`} style={{ width: GW, height: GH }} />
            {n > 0 && shown < 168 && <span className="ct-grid-at" style={{ top: shown * ch, height: ch, width: GW }} aria-hidden="true" />}
          </div>
        </div>
      </div>
      <div className="insp-asm-frames-ctl">
        <button type="button" className="btn small" aria-label="Previous frame" title="The frame before (paused)" disabled={n < 2} onClick={() => { setPlaying(false); setAt((shown + n - 1) % n); }}>‹</button>
        <button type="button" className="btn small" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Stop on this frame' : 'Play the frames one after another, round'} disabled={n < 2} onClick={() => setPlaying(p => !p)}><Icon name={playing ? 'pause' : 'play'} size={12} /></button>
        <button type="button" className="btn small" aria-label="Next frame" title="The next frame (paused)" disabled={n < 2} onClick={() => { setPlaying(false); setAt((shown + 1) % n); }}>›</button>
        <span className="small mono" role="status" aria-label="The frame shown" style={{ width: '17ch' }}>{n ? `Frame ${shown + 1} of ${n}` : 'Frame –'}</span>
        <select aria-label="Speed" value={speed} onChange={e => setSpeed(Number(e.target.value))} title="How long each frame is shown, in the C64's frames (50 a second)">
          {FRAME_SPEEDS.map(v => <option key={v} value={v}>{v === 1 ? 'every frame' : `every ${v} frames`} ({+(50 / v).toFixed(2)}/s)</option>)}
        </select>
      </div>
    </div>
  );
}
