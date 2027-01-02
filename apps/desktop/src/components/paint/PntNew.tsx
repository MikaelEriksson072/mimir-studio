/* A new picture, another mode, another size, and the question before a picture is left (spec 10.12). */
import React, { useEffect, useMemo, useState } from 'react';
import {
  addLayer, changeMode, CHAR_COLS, CHAR_ROWS, CONV_FORMATS, matMaxCols, matMaxRows, NONE, PAINT_MODE_LIST, PAINT_MODES, PAINT_PALETTES, paintFormats, paintKind, paintMat, newPaint, reshapeMat, resizePaint,
  type ConvFormat, type ConvMode, type PaintDoc, type PaintMode,
} from '@mimir/core';
import { convFormatsOf } from '@mimir/core';
import { doPaint, paint, setPaint, shownFrame, usePaint } from '../../store/paint';
import { oneFrame, paintWork } from '../../lib/paint-adjust';
import { insteadOf } from '../../lib/paint-files';
import { paletteList, useLoadedPalettes } from '../../lib/paint-palettes';
import { closePnt, type LeaveAsk } from '../../lib/paint-ui';
import { Cards, PntDialog, type Card } from './PntDialog';
import { ColourButton } from './PntColours';
import { Check, Num, Seg, Sel } from './PntParts';

const SHORT: Record<PaintMode, string> = {
  mc: '160 × 200, four colours in each cell', hires: '320 × 200, two colours in each cell', fli: '160 × 200, new colours on each line of a cell', afli: '320 × 200, two colours on each line of a cell',
  ifli: '320 × 200, two FLI pictures shown in turn', mci: '320 × 200, two multicolour pictures shown in turn', mctext: '256 characters, four colours in each', text: '256 characters, two colours in each', ecm: '64 characters, four backgrounds',
  sprites: '24 × 21 each, beside each other and in layers',
};
const HEADS: Partial<Record<PaintMode, string>> = { mc: 'Bitmaps', mctext: 'Characters', sprites: 'Sprites' };
type Open = 'no' | 'ends' | 'all';
interface Made { mode: PaintMode; format: string; cols: number; rows: number; sheet: boolean; across: number; down: number; hires: number; multi: number; wide: boolean; tall: boolean; whole: boolean; over: boolean; open: Open; bg: number; border: number }
const FIRST: Made = { mode: 'mc', format: '', cols: CHAR_COLS, rows: CHAR_ROWS, sheet: false, across: 3, down: 2, hires: 1, multi: 1, wide: false, tall: false, whole: false, over: false, open: 'no', bg: 0, border: 0 };
function last(): Made {
  const k = paint().made as Partial<Made>, n = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : or);
  return {
    mode: PAINT_MODE_LIST.includes(k.mode as PaintMode) ? k.mode! : FIRST.mode, format: typeof k.format === 'string' ? k.format : '', cols: n(k.cols, 1, CHAR_COLS, CHAR_COLS), rows: n(k.rows, 1, CHAR_ROWS, CHAR_ROWS), sheet: k.sheet === true,
    across: n(k.across, 1, 8, 3), down: n(k.down, 1, 10, 2), hires: n(k.hires, 0, 8, 1), multi: n(k.multi, 0, 8, 1), wide: k.wide === true, tall: k.tall === true, whole: k.whole === true, over: k.over === true, open: k.open === 'ends' || k.open === 'all' ? k.open : 'no', bg: n(k.bg, 0, 15, 0), border: n(k.border, 0, 15, 0),
  };
}
/** the picture that is made of it */
function docOf(m: Made, palette: string, paletteName: string): PaintDoc {
  const d = newPaint({ mode: m.mode, ...(m.format ? { format: m.format as ConvFormat } : {}), cols: m.mode === 'sprites' ? m.across : m.cols, rows: m.mode === 'sprites' ? m.down : m.rows, sheet: m.sheet, hires: m.hires, multi: m.multi, wide: m.wide, tall: m.tall, whole: m.whole, bg: m.bg, border: m.border, palette: palette as PaintDoc['palette'], paletteName });
  const full = paintKind(d) !== 'sprites' && !d.sheet && d.w === 320 && d.h === 200;
  const withBorder: PaintDoc = full ? { ...d, ends: m.open !== 'no', side: m.open === 'all' } : d;
  return full && m.over ? addLayer(withBorder, { over: d.layers[0].id, sprites: { mc: false, cols: 1, rows: 1, x: 148, y: 90 } }).doc : withBorder;
}

export function PntNew() {
  const [m, setM] = useState<Made>(last), now = usePaint(s => s.doc), own = useLoadedPalettes(), [pal, setPal] = useState<{ id: string; name: string }>({ id: now.palette, name: now.paletteName }), set = (p: Partial<Made>): void => setM(x => ({ ...x, ...p }));
  const info = PAINT_MODES[m.mode], full = info.kind === 'picture' || (info.kind === 'chars' && !m.sheet && m.cols === CHAR_COLS && m.rows === CHAR_ROWS), formats = info.kind === 'picture' ? convFormatsOf(m.mode as ConvMode) : [], all = paletteList(own, now.palette, now.paletteName), black = formats.length > 0 && !!CONV_FORMATS[formats.includes(m.format as ConvFormat) ? (m.format as ConvFormat) : formats[0]].black;
  const mat = info.kind === 'sprites' ? paintMat({ cols: m.across, rows: m.down, hires: m.hires, multi: m.multi, wide: m.wide, tall: m.tall, whole: m.whole }) : null;
  const make = (): void => {
    setPaint({ made: { ...m } });
    const d = docOf(m, pal.id, pal.name);
    void insteadOf('a new picture', d);
  };
  return (
    <PntDialog title="New picture" className="pnt-new" onClose={closePnt} onDone={make}>
      <div className="modal-body pnt-split2">
        <Cards label="What is drawn" value={m.mode} of={PAINT_MODE_LIST.map((v): Card<PaintMode> => ({ value: v, label: PAINT_MODES[v].label.replace(/^Characters, /, '').replace(/^./, c => c.toUpperCase()), what: SHORT[v], head: HEADS[v] }))} onChange={mode => set({ mode, format: '' })} onTwice={make} />
        <div className="pnt-form">
          <p className="pnt-note">{info.what.replace(/^./, c => c.toUpperCase())}.</p>
          {formats.length > 1 && <Sel label="File" value={m.format && formats.includes(m.format as ConvFormat) ? m.format : formats[0]} of={formats.map(f => ({ value: f as string, label: `${CONV_FORMATS[f].label} (.${CONV_FORMATS[f].ext})` }))} onChange={format => set({ format })} title="The program whose kind of file it is saved as: it can be changed later" />}
          {info.kind === 'chars' && <>
            <Seg label="What the characters are" value={m.sheet ? 'sheet' : 'screen'} of={[{ value: 'screen', label: 'A screen', what: 'A picture: Mimir makes the charset of what is drawn, and uses each character as often as it can' }, { value: 'sheet', label: 'A charset', what: `The characters themselves, 16 in a row, each in its place` }]} onChange={v => set({ sheet: v === 'sheet' })} />
            {!m.sheet && <div className="pnt-line"><Num label="Characters across" value={m.cols} min={1} max={CHAR_COLS} slider={false} onChange={v => set({ cols: Math.round(v) })} /><Num label="down" value={m.rows} min={1} max={CHAR_ROWS} slider={false} onChange={v => set({ rows: Math.round(v) })} />{(m.cols !== CHAR_COLS || m.rows !== CHAR_ROWS) && <button type="button" className="pnt-link" onClick={() => set({ cols: CHAR_COLS, rows: CHAR_ROWS })}>the whole screen</button>}</div>}
          </>}
          {mat && <>
            <Check label="The whole screen and its borders" on={m.whole} onChange={whole => set({ whole })} title="Sprites over all of the screen and its borders, used again further down: what Convert picture calls a whole screen of sprites" />
            {!m.whole && <div className="pnt-line"><Num label="Sprites across" value={m.across} min={1} max={matMaxCols(m.wide, Math.max(1, m.hires + m.multi))} slider={false} onChange={v => set({ across: Math.round(v) })} /><Num label="down" value={m.down} min={1} max={matMaxRows(m.tall)} slider={false} onChange={v => set({ down: Math.round(v) })} /></div>}
            <div className="pnt-line"><Num label="Layers, multicolour" value={m.multi} min={0} max={8} slider={false} onChange={v => set({ multi: Math.round(v) })} title="Three colours each, pixels two wide" /><Num label="hires" value={m.hires} min={0} max={8} slider={false} onChange={v => set({ hires: Math.round(v) })} title="One colour each, in front of the multicolour ones" /></div>
            <div className="pnt-line"><Check label="Twice as wide" on={m.wide} off={m.whole} onChange={wide => set({ wide })} /><Check label="Twice as high" on={m.tall} onChange={tall => set({ tall })} /></div>
            <p className="pnt-note">{`${mat.cols} × ${mat.rows} sprites in ${mat.hires + mat.multi === 1 ? 'one layer' : `${mat.hires + mat.multi} layers`}: ${mat.cols * 24 * (mat.wide ? 2 : 1)} × ${mat.rows * 21 * (mat.tall ? 2 : 1)} pixels, ${mat.cols * mat.rows * (mat.hires + mat.multi)} sprites. The VIC shows eight on a line.`}</p>
          </>}
          {full && <>
            <Check label="A layer of sprites over it" on={m.over} onChange={over => set({ over })} title="Sprites lie over the picture with colours of their own, where a cell has no room for more. More layers can be added at any time" />
            <div className="pnt-line"><span className="pnt-lab">Border</span><Seg label="Border" value={m.open} of={[{ value: 'no', label: 'Closed', what: 'As it is when nothing is done about it: sprites in it are not seen' }, { value: 'ends', label: 'Open above and below', what: 'Sprites are seen above and below the screen: one trick a frame' }, { value: 'all', label: 'Open all round', what: 'Sprites are seen at the sides too: the program does it on every line, and has little time for more' }]} onChange={open => set({ open: open as Open })} /></div>
          </>}
          <div className="pnt-line">
            <ColourButton label="Background" c={black ? 0 : m.bg} off={black} palette={pal.id as PaintDoc['palette']} title={black ? 'This format\'s file keeps no background: it is black' : 'What is seen where nothing is drawn'} onPick={c => set({ bg: c === NONE ? 0 : c })} />
            {(full || m.whole) && <ColourButton label="Border" c={m.border} palette={pal.id as PaintDoc['palette']} title="The border ($d020)" onPick={c => set({ border: c === NONE ? 0 : c })} />}
          </div>
          {all.length > PAINT_PALETTES.length && <Sel label="Palette" value={pal.id} of={all.map(p => ({ value: p.id as string, label: p.name }))} onChange={id => { const p = all.find(x => x.id === id)!; setPal({ id, name: p.own ? p.name : '' }); }} />}
        </div>
      </div>
      <div className="modal-foot"><span className="grow" /><button type="button" className="btn" onClick={closePnt}>Cancel</button><button type="button" className="btn primary" onClick={make}>Create</button></div>
    </PntDialog>
  );
}

/** the modes this picture can be made one of, with how many of its cells have no room in each */
export function PntMode() {
  const st = usePaint(), d = st.doc, [mode, setMode] = useState<PaintMode>(d.mode), [format, setFormat] = useState<string>(d.format ?? ''), [tried, setTried] = useState<Map<PaintMode, { bad: number; lost: number }> | null>(null);
  useEffect(() => { let here = true; const f = shownFrame(); void paintWork().modes(oneFrame(d, f), 0).then(r => { if (here) setTried(new Map(r.map(t => [t.mode, t]))); }, () => undefined); return () => { here = false; }; }, [d]);
  const whole = d.w === 320 && d.h === 200, modes = PAINT_MODE_LIST.filter(m => m !== 'sprites' && (PAINT_MODES[m].kind === 'chars' || whole)), info = PAINT_MODES[mode], formats = info.kind === 'picture' ? convFormatsOf(mode as ConvMode) : [], own = useMemo(() => changeMode(oneFrame(d, 0), mode).format ?? '', [d, mode]), chosen = formats.includes(format as ConvFormat) ? format : own, same = mode === d.mode && (chosen || null) === d.format;
  const go = (): void => { closePnt(); if (!same) doPaint(`Change the mode to ${info.label}`, s => changeMode(s.doc, mode, (chosen || null) as ConvFormat | null)); };
  const side = (m: PaintMode): React.ReactNode => { const t = tried?.get(m); return m === d.mode ? <em>now</em> : !t ? <em className="wait">…</em> : t.bad ? <em className="bad" title={`Places with more colours than there is room for${t.lost ? `; ${t.lost} lose detail too` : ''}`}>{t.bad} {t.bad === 1 ? 'place' : 'places'} too full</em> : t.lost ? <em className="bad" title="Places where something is drawn that is finer than this mode's pixels, or that it does not show">{t.lost} {t.lost === 1 ? 'place loses' : 'places lose'} detail</em> : <em className="good">all of it fits</em>; };
  return (
    <PntDialog title="Another mode" className="pnt-modes" onClose={closePnt} onDone={go}>
      <div className="modal-body">
        <p className="pnt-note">What is drawn stays as it is, as far as the other mode&apos;s pixels allow{d.frames.length > 1 ? ', in all the frames' : ''}. How well frame {shownFrame() + 1} fits is at the right.</p>
        <Cards label="Mode" value={mode} className="rows" of={modes.map((v): Card<PaintMode> => ({ value: v, label: PAINT_MODES[v].label, what: SHORT[v], side: side(v) }))} onChange={setMode} onTwice={go} />
        {formats.length > 1 && <Sel label="File" value={chosen} of={formats.map(f => ({ value: f as string, label: `${CONV_FORMATS[f].label} (.${CONV_FORMATS[f].ext})` }))} onChange={setFormat} />}
      </div>
      <div className="modal-foot"><span className="grow" /><button type="button" className="btn" onClick={closePnt}>Cancel</button><button type="button" className="btn primary" disabled={same} onClick={go}>Change</button></div>
    </PntDialog>
  );
}

export function PntSize() {
  const d = usePaint(s => s.doc), m = d.mat, [cols, setCols] = useState(m ? m.cols : d.w / 8), [rows, setRows] = useState(m ? m.rows : d.h / 8), [wide, setWide] = useState(!!m?.wide), [tall, setTall] = useState(!!m?.tall);
  const maxC = m ? matMaxCols(wide, d.layers.length) : CHAR_COLS, maxR = m ? matMaxRows(tall) : CHAR_ROWS, c = Math.max(1, Math.min(maxC, Math.round(cols))), r = Math.max(1, Math.min(maxR, Math.round(rows))), less = m ? c < m.cols || r < m.rows : c * 8 < d.w || r * 8 < d.h;
  const go = (): void => { closePnt(); doPaint('Change the size', s => (s.doc.mat ? reshapeMat(s.doc, s.doc.mat.whole ? { ...s.doc.mat, tall } : { ...s.doc.mat, cols: c, rows: r, wide, tall }) : resizePaint(s.doc, c, r))); };
  return (
    <PntDialog title="Another size" onClose={closePnt} onDone={go}>
      <div className="modal-body pnt-form">
        {!m?.whole && <div className="pnt-line"><Num label={m ? 'Sprites across' : 'Characters across'} value={c} min={1} max={maxC} onChange={setCols} /><Num label="down" value={r} min={1} max={maxR} onChange={setRows} /></div>}
        {m && !m.whole && <div className="pnt-line"><Check label="Twice as wide" on={wide} onChange={setWide} /><Check label="Twice as high" on={tall} onChange={setTall} /></div>}
        {m?.whole && <p className="pnt-note">These sprites cover the whole screen and its borders: how many there are goes with that.</p>}
        <p className="pnt-note">{m ? `${c * 24 * (wide ? 2 : 1)} × ${r * 21 * (tall ? 2 : 1)} pixels of the screen, ${d.layers.length === 1 ? 'one layer' : `${d.layers.length} layers`}. The VIC shows eight sprites on a line, so ${maxC} across is the most here.` : `${c * 8} × ${r * 8} pixels.`} What is drawn stays where it is{less ? ', and what is outside is cut off' : ''}.</p>
      </div>
      <div className="modal-foot"><span className="grow" /><button type="button" className="btn" onClick={closePnt}>Cancel</button><button type="button" className="btn primary" onClick={go}>Change</button></div>
    </PntDialog>
  );
}

/** before another picture takes the place of one that is not saved */
export function PntLeave({ ask }: { ask: LeaveAsk }) {
  const name = usePaint(s => s.file ?? s.doc.name);
  return (
    <PntDialog title="Save the picture first?" onClose={() => ask.answer('cancel')}>
      <div className="modal-body"><p>{name} has changes that are in no file. They are gone when {ask.what} takes its place.</p></div>
      <div className="modal-foot"><button type="button" className="btn" onClick={() => ask.answer('drop')}>Do not save</button><span className="grow" /><button type="button" className="btn" onClick={() => ask.answer('cancel')}>Cancel</button><button type="button" className="btn primary" onClick={() => ask.answer('save')}>Save</button></div>
    </PntDialog>
  );
}
/** (the formats of the picture there is, for the bar) */
export const formatName = (d: PaintDoc): string => (d.format && paintFormats(d).length ? CONV_FORMATS[d.format].label : '');
