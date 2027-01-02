/* The colours at the right (spec 10.12): the sixteen as they stand on the C64's keys, each marked when the cell under the pointer
 * has it; nothing; two of them mixed in dots; rows of shades; what two of them make together; and the colours that are the whole
 * screen's. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { backAt, blackOnly, convColors, INK_PATTERNS, inkAt, lineBacks, NONE, PAINT_MODES, paintKind, paintMixes, rampOf, setBack, type ConvPalette, type PaintDoc } from '@mimir/core';
import { doPaint, paint, setPaint, shownFrame, usePaint } from '../../store/paint';
import { oneFrame, paintWork } from '../../lib/paint-adjust';
import { rowOf } from '../../lib/paint-draw';
import { openPnt } from '../../lib/paint-ui';
import { useCellSeen } from '../../lib/paint-wrong';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { Check, colourTitle, Ico, inkOn, Num, Panel, Pic, Sel, Swatch } from './PntParts';

const SIXTEEN = Array.from({ length: 16 }, (_, i) => i);
const keyOfColour = (c: number): string => (c < 8 ? `${c + 1}` : `Shift+${c - 7}`);
/** the sixteen colours: pressed for the first colour, with the right button for the second */
function Sixteen() {
  const a = usePaint(s => s.a), b = usePaint(s => s.b), p = usePaint(s => s.doc.palette), cell = useCellSeen(s => s.r), has = new Set(cell?.slots.filter(s => s.pixels).map(s => s.colour));
  const pick = (c: number) => (e: React.MouseEvent): void => setPaint(e.shiftKey ? { b: c } : { a: c });
  const sw = (c: number, title: string) => (
    <Swatch key={c} c={c} palette={p} className={cx(a === c && 'a', b === c && 'b', has.has(c) && 'in')} title={title} label={c === NONE ? 'Nothing' : colourTitle(c)} onClick={pick(c)} onMenu={() => setPaint({ b: c })}>
      {(a === c || b === c) && <i style={{ color: inkOn(p, c) }}>{a === c && b === c ? '12' : a === c ? '1' : '2'}</i>}{has.has(c) && <u style={{ background: inkOn(p, c) }} />}
    </Swatch>
  );
  return (
    <div className="pnt-sixteen" role="group" aria-label="The sixteen colours">
      {SIXTEEN.map(c => <React.Fragment key={c}>{c === 8 && sw(NONE, 'Nothing: what is under the layer is seen. Key: 0')}{sw(c, `${colourTitle(c)}. Key: ${keyOfColour(c)}. The right button: the second colour. Double-click for the palette`)}</React.Fragment>)}
    </div>
  );
}
/** how two colours look when they are mixed */
function MixPic({ a, b, share, pattern, p, two }: { a: number; b: number; share: number; pattern: Parameters<typeof inkAt>[0]['pattern']; p: ConvPalette; two: boolean }) {
  const pic = useMemo(() => {
    const c = document.createElement('canvas'), rgb = convColors(p), f = inkAt({ a, b, share, pattern }, two), g = (c.width = 24, c.height = 12, c.getContext('2d')!);
    for (let y = 0; y < 12; y++) for (let x = 0; x < 24; x++) { const v = f(x, y, 0); if (v !== NONE) { g.fillStyle = `rgb(${rgb[v].join()})`; g.fillRect(x, y, 1, 1); } }
    return c;
  }, [a, b, share, pattern, p, two]);
  return <Pic of={pic} className="pnt-mixpic" label="How they look together" />;
}
function Mix() {
  const st = usePaint(), { a, b, mix, share, pattern } = st, two = PAINT_MODES[st.doc.mode].fields === 2;
  return (
    <div className={cx('pnt-mix', mix && 'on')}>
      <Check label="Mix the two" on={mix} onChange={v => setPaint({ mix: v })} title="Draw with both colours at once, in dots: more colours than the C64 has (Shift+X)" />
      {mix && <><MixPic a={a} b={b} share={share} pattern={pattern} p={st.doc.palette} two={two} /><Num label="Of the second" hide value={share} min={0} max={1} step={1 / 16} show={v => v * 100} unit="%" onChange={v => setPaint({ share: v })} title="How much there is of the second colour" />
        <Sel label="The dots' order" hide value={pattern} of={INK_PATTERNS} onChange={v => setPaint({ pattern: v })} title={two ? 'In which order the dots are. “In turn” has one colour in each of the two pictures' : 'In which order the dots are'} /></>}
    </div>
  );
}
/** the shades of the first colour: one is taken by pressing it; rows of the user's own come before Mimir's */
function Shades() {
  const st = usePaint(), p = st.doc.palette, own = st.rows[p] ?? [], [edit, setEdit] = useState<number | null>(null), now = st.a === NONE ? null : rowOf(st, st.a), row = st.a === NONE ? [] : now ?? rampOf(p, st.a), made = now ? own.indexOf(now as number[]) : -1;
  const put = (rows: number[][]): void => setPaint({ rows: { ...st.rows, [p]: rows } });
  const strip = (r: readonly number[], name: string, press: (c: number) => void) => <div className="pnt-row" role="group" aria-label={name}>{r.map(c => <Swatch key={c} c={c} palette={p} className={cx(st.a === c && 'a', st.b === c && 'b')} onClick={() => press(c)} onMenu={() => setPaint({ b: c })} />)}</div>;
  const e = edit != null ? own[edit] : null;
  return (
    <div className="pnt-shades">
      <div className="pnt-sub"><span title="From dark to light, as the Shade tool, gradients and the animated brushes take them">{now ? 'Your row of shades' : 'Shades'}</span><span className="grow" />
        {made >= 0 && <><Ico icon="pencil" size={13} label="Change this row" on={edit === made} onClick={() => setEdit(edit === made ? null : made)} /><Ico icon="trash" size={13} label="Take this row away" onClick={() => { setEdit(null); put(own.filter((_, i) => i !== made)); }} /></>}
        <Ico icon="plus" size={13} label="A row of your own" title={own.length >= 12 ? 'There are twelve rows, and no room for more' : 'A row of your own, from this one: the Shade tool, gradients and animated brushes go by it'} off={own.length >= 12 || row.length < 2} onClick={() => { put([...own.filter(r => r !== now), ...(now ? [now as number[]] : []), [...row]]); setEdit(own.length); }} /></div>
      {row.length > 1 ? strip(row, 'Shades', c => setPaint({ a: c })) : <small className="pnt-note">Choose a colour to see its shades</small>}
      {e && <div className="pnt-rowedit"><small>Press a colour to put it last in the row, or to take it out of it</small>{strip(SIXTEEN, 'Colours to put in the row', (c) => { const next = e.includes(c) ? e.filter(v => v !== c) : [...e, c]; if (next.length > 1) put(own.map((r, i) => (i === edit ? next : r))); if (!next.includes(st.a)) setPaint({ a: next[0] }); })}<button type="button" className="btn tiny" onClick={() => setEdit(null)}>Done</button></div>}
      {own.length > 1 && <div className="pnt-rows">{own.map((r, i) => r !== now && <React.Fragment key={i}>{strip(r, `Row ${i + 1}`, c => { put([r, ...own.filter(x => x !== r)]); setPaint({ a: c }); })}</React.Fragment>)}</div>}
    </div>
  );
}
/** what two colours make together, those that are least seen as two first */
function Mixes() {
  const st = usePaint(), p = st.doc.palette, [all, setAll] = useState(false), list = useMemo(() => paintMixes(p), [p]), shown = all ? list : list.filter(m => m.apart < 0.12).slice(0, 36), two = PAINT_MODES[st.doc.mode].fields === 2;
  const sorted = useMemo(() => [...shown].sort((x, y) => hue(x.rgb) - hue(y.rgb)), [shown.length, p]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <p className="pnt-note">Two colours as near in brightness as these are seen as one{two ? ', also shown in turn' : ''}. Press one to draw with it</p>
      <div className="pnt-mixes">{sorted.map(m => <button key={`${m.a},${m.b}`} type="button" className={cx('pnt-sw', st.mix && ((st.a === m.a && st.b === m.b) || (st.a === m.b && st.b === m.a)) && 'a')} style={{ background: `rgb(${m.rgb.join()})` }} title={`${colourTitle(m.a)} and ${colourTitle(m.b)}`} aria-label={`${colourTitle(m.a)} and ${colourTitle(m.b)}`} onClick={() => setPaint({ a: m.a, b: m.b, mix: true, share: 0.5, pattern: two ? 'fields' : 'checker' })} />)}</div>
      <button type="button" className="btn tiny" onClick={() => setAll(!all)}>{all ? 'Only those seen as one' : `All ${list.length}`}</button>
    </>
  );
}
const hue = ([r, g, b]: readonly number[]): number => { const m = Math.max(r, g, b), n = Math.min(r, g, b), c = m - n; return c < 18 ? m / 1000 - 1 : m === r ? ((g - b) / c + 6) % 6 : m === g ? (b - r) / c + 2 : (r - g) / c + 4; };

/** A colour of the screen's: pressed, the sixteen are shown, each with how many cells would have too many colours with it. */
export function ColourButton({ label, c, palette, onPick, tries, title, off }: { label: string; c: number; palette: ConvPalette; onPick: (c: number) => void; tries?: () => Promise<readonly number[] | null>; title: string; off?: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number; up: boolean } | null>(null), [bad, setBad] = useState<readonly number[] | null>(null), btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const open = (): void => {
    if (at) { setAt(null); return; }
    const r = btn.current!.getBoundingClientRect(), up = r.bottom + 120 > window.innerHeight;
    setAt({ x: Math.max(8, Math.min(window.innerWidth - 252, r.left - 90)), y: up ? window.innerHeight - r.top + 4 : r.bottom + 4, up }); setBad(null);
    void tries?.().then(setBad, () => undefined);
  };
  useEffect(() => {
    if (!at) return;
    const out = (e: Event): void => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null); }, key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAt(null); btn.current?.focus(); } };
    window.addEventListener('pointerdown', out, true); window.addEventListener('keydown', key, true); window.addEventListener('blur', out); window.addEventListener('wheel', out, true);
    return () => { window.removeEventListener('pointerdown', out, true); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', out); window.removeEventListener('wheel', out, true); };
  }, [at]);
  const least = bad ? Math.min(...bad) : 0;
  return (
    <span className="pnt-slot">
      <button ref={btn} type="button" className="pnt-slotbtn" disabled={off} aria-haspopup="true" aria-expanded={!!at} title={`${title}. ${colourTitle(c)}`} aria-label={`${label}: ${colourTitle(c)}`} onClick={open}><Swatch c={c} palette={palette} /><span>{label}</span></button>
      {at && <div ref={box} className="pnt-pop" role="group" aria-label={label} style={{ left: at.x, ...(at.up ? { bottom: at.y } : { top: at.y }) }}>
        <div className="pnt-sixteen plain">{SIXTEEN.map(v => <Swatch key={v} c={v} palette={palette} className={cx(v === c && 'a')} title={`${colourTitle(v)}${bad ? `: ${bad[v] ? `${bad[v]} places too full` : 'all of it has room'}` : ''}`} onClick={() => { onPick(v); setAt(null); }}>{bad && <em className={cx(bad[v] === least && 'best')} style={{ color: inkOn(palette, v) }}>{bad[v] === 0 ? '✓' : bad[v]}</em>}</Swatch>)}</div>
        {tries && <small>{bad ? 'How many places would be too full with each of them' : 'Counting what each of them has room for…'}</small>}
      </div>}
    </span>
  );
}
const sets = (what: string, f: (d: PaintDoc, c: number) => PaintDoc) => (c: number): void => doPaint(what, s => f(s.doc, c));
/** the two colours all sprites share: one pair, or one for each row of them */
function Pairs({ d, pairs, put, name }: { d: PaintDoc; pairs: readonly number[]; put: (p: number[]) => void; name: string }) {
  const rows = pairs.length / 2, one = (i: number, label: string) => <ColourButton key={i} label={label} c={pairs[i]} palette={d.palette} title={i & 1 ? 'The sprites\' other shared colour ($D026)' : 'A colour that the multicolour sprites share ($D025)'} onPick={c => put(pairs.map((v, k) => (k === i ? c : v)))} />;
  return rows < 2 ? <>{one(0, `${name} 1`)}{one(1, `${name} 2`)}</> : <div className="pnt-pairs">{Array.from({ length: rows }, (_, r) => <span key={r}><small>Row {r + 1}</small>{one(r * 2, '1')}{one(r * 2 + 1, '2')}</span>)}</div>;
}
/** the colours that are the whole screen's, and not a cell's */
function Screen() {
  const st = usePaint(), d = st.doc, info = PAINT_MODES[d.mode], kind = paintKind(d), own = info.kind === 'picture' && (d.mode === 'hires' || d.mode === 'afli'), black = blackOnly(d), sprites = d.layers.some(l => l.sprites?.mc), l = d.layers.find(x => x.id === st.layer), bordered = !d.mat || d.mat.whole;
  const backs = (): Promise<readonly number[] | null> => paintWork().backs(oneFrame(d, shownFrame()), 0), lines = lineBacks(d), sel = st.sel;
  // (a format with a background for each raster line: the lines of what is selected, else all of them)
  const back = (c: number): void => doPaint('Background', s => setBack(s.doc, c, s.sel));
  const ext = (i: number) => sets(`Background ${i + 2}`, (x, c) => ({ ...x, ext: x.ext.map((v, k) => (k === i ? c : v)) as [number, number, number] }));
  return (
    <div className="pnt-slots">
      {own ? <ColourButton label="Paper" c={d.bg} palette={d.palette} onPick={back} title="What is seen where nothing is drawn. This mode has no background of its own: it is one of the two colours of the cell" /> : black ? <ColourButton label="Background" c={d.bg} palette={d.palette} onPick={back} off title="This format's file keeps no background: it is black. FLI Graph 2.2 and Gunpaint keep one for each line: see Another mode" /> : <ColourButton label={kind === 'sprites' ? 'Behind' : d.bgs ? 'Background, by line' : lines && sel ? 'Background, here' : info.char === 'ecm' ? 'Background 1' : 'Background'} c={sel ? backAt(d, sel.y) : d.bg} palette={d.palette} onPick={back} tries={kind === 'sprites' ? undefined : backs} title={lines ? 'The colour behind all of it ($D021). This format has one for each raster line: with something selected, only those lines get it' : 'The colour behind all of it ($D021)'} />}
      {(info.char === 'multi' || info.char === 'ecm') && <><ColourButton label={info.char === 'ecm' ? 'Background 2' : 'Shared 1'} c={d.ext[0]} palette={d.palette} onPick={ext(0)} title={info.char === 'ecm' ? 'The second background ($D022): for characters 64 to 127' : 'A colour all the characters share ($D022)'} /><ColourButton label={info.char === 'ecm' ? 'Background 3' : 'Shared 2'} c={d.ext[1]} palette={d.palette} onPick={ext(1)} title={info.char === 'ecm' ? 'The third background ($D023)' : 'The other colour all the characters share ($D023)'} /></>}
      {info.char === 'ecm' && <ColourButton label="Background 4" c={d.ext[2]} palette={d.palette} onPick={ext(2)} title="The fourth background ($D024)" />}
      {bordered && <ColourButton label="Border" c={d.border} palette={d.palette} onPick={sets('Border', (x, c) => ({ ...x, border: c }))} title="The border ($D020)" />}
      {sprites && (l?.sprites?.pairs ? <Pairs d={d} name="Sprites" pairs={l.sprites.pairs} put={pairs => doPaint('Colours of the sprites', s => ({ ...s.doc, layers: s.doc.layers.map(x => (x.id === l.id ? { ...x, sprites: { ...x.sprites!, pairs } } : x)) }))} /> : <Pairs d={d} name="Sprites" pairs={d.mc} put={mc => doPaint('Colours of the sprites', s => ({ ...s.doc, mc }))} />)}
      {d.bgs && <button type="button" className="btn tiny" onClick={() => doPaint('One background', s => ({ ...s.doc, bgs: null }))} title="The same background on every line">One for all lines</button>}
    </div>
  );
}
export function PntColours() {
  const fold = usePaint(s => s.folded.mixes ?? true);
  return (
    <>
      <Panel id="colours" title="Colours" tools={<Ico icon="palette" size={14} label="The palette" title="The palette: another, or your own colours (Ctrl+P)" onClick={() => openPnt('palette')} />}>
        <div onDoubleClick={(e) => { const c = paint().a; if (c !== NONE && (e.target as HTMLElement).closest('.pnt-sixteen')) openPnt('palette', c); }}><Sixteen /></div>
        <Mix />
        <Shades />
        <Screen />
        <div className="pnt-sub"><button type="button" className="pnt-fold" aria-expanded={!fold} onClick={() => setPaint({ folded: { ...paint().folded, mixes: !fold } })}><Icon name="chevron" size={12} />Mixed colours</button></div>
        {!fold && <Mixes />}
      </Panel>
    </>
  );
}
