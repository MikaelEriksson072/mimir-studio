/* Adjust and dither (spec 10.12): what is drawn in the layer, or the selected part of it, lighter, with more contrast, in fewer
 * colours and with a dither, by the engine that Convert picture has. And what the C64 has no room for put right: in the colours the
 * cells have, with other colours shared by the whole screen, in another mode, or as sprites on top. Both stand beside the picture,
 * which shows what comes of it. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  colourName, compile, CONV_DITHERS, CONV_METRICS, hiddenInBorder, layerOf, liftRest, PAINT_ADJUST, PAINT_MODES, putRight, setBack, troubles, withCel, wrongPlaces,
  type Cel, type ConvDither, type PaintAdjust, type PaintDoc, type PaintMode, type PaintSel,
} from '@mimir/core';
import { doPaint, paint, putLive, shownFrame, usePaint, usePaintLive } from '../../store/paint';
import { adjustIn, keepAdjust, keptAdjust, oneFrame, paintWork } from '../../lib/paint-adjust';
import { framesToSave } from '../../lib/paint-files';
import { closePnt, openPnt, pntUi } from '../../lib/paint-ui';
import { openHidden } from '../../lib/paint-commands';
import { nextWrong } from '../../lib/paint-wrong';
import { sightOn } from '../../lib/paint-view';
import { cx, errorText } from '../../lib/util';
import { Group, PntDock } from './PntDialog';
import { Check, Num, rgbCss, Sel, Swatch } from './PntParts';

const hundred = (v: number): number => v * 100;
/** what came of the settings, and for what: in another frame, layer or part of it, or set otherwise, it is another */
interface Made { doc: PaintDoc; f: number; layer: string; sel: PaintSel | null; how: PaintAdjust; cel: Cel | null }
export function PntAdjust() {
  const st = usePaint(), d = st.doc, f = st.frame, l = layerOf(d, st.layer), several = framesToSave(), many = several.length > 1 && !l?.still, [how, setHow] = useState<PaintAdjust>(keptAdjust), [state, setState] = useState<'work' | 'none' | 'done'>('work'), before = useRef(false), made = useRef<Made | null>(null), turn = useRef(0), going = useRef(false), again = useRef(false);
  const set = (p: Partial<PaintAdjust>): void => setHow((h) => { const n = { ...h, ...p }; keepAdjust(n); return n; });
  const show = (): void => { const m = made.current, c = before.current ? null : m?.cel; putLive({ over: m && c ? frame => (frame === m.f ? { id: m.layer, cel: c } : null) : null }); }, hold = (v: boolean): void => { if (before.current !== v) { before.current = v; show(); } };
  // (one at a time in the thread: what was asked while it worked is asked once more, as it is then)
  const want = useRef<() => void>(() => undefined);
  want.current = () => {
    if (going.current) { again.current = true; return; }
    going.current = true;
    const mine = ++turn.current, of = { doc: d, f, layer: st.layer, sel: st.sel, how };
    void paintWork().adjusted(oneFrame(d, f), 0, st.layer, st.sel, how).then((cel) => { if (turn.current !== mine) return; made.current = { ...of, cel }; setState(cel ? 'done' : 'none'); show(); }, (e: unknown) => pntUi.toast(`It could not be adjusted: ${errorText(e)}`, 'err')).finally(() => { going.current = false; if (again.current) { again.current = false; want.current(); } });
  };
  useEffect(() => { want.current(); }, [how, d, f, st.layer, st.sel]);
  useEffect(() => () => { turn.current = -1; again.current = false; putLive({ over: null }); }, []);
  const apply = (all: boolean): void => {
    const { doc, layer, sel } = paint(), m = made.current;
    closePnt();
    // (what is shown is what is taken when it is made of all that is set now: else it is made first)
    if (all || !m || m.doc !== doc || m.f !== f || m.layer !== layer || m.sel !== sel || m.how !== how) void adjustIn(all ? several : [f], layer, sel, how);
    else if (m.cel) { const c = m.cel; doPaint('Adjust', s => withCel(s.doc, f, layer, c)); }
  };
  const num = (k: 'brightness' | 'contrast' | 'saturation' | 'sharpen' | 'smooth', label: string, lo: number, title: string) => <Num label={label} title={title} value={how[k]} min={lo} max={1} step={0.01} show={hundred} onChange={v => set({ [k]: v })} />;
  return (
    <PntDock title="Adjust and dither" icon="sliders" onLeave={closePnt} foot={<><button type="button" className="btn small" onClick={closePnt}>Cancel</button><span className="grow" />{many && <button type="button" className="btn small" onClick={() => apply(true)} title={`Frames ${several[0] + 1} to ${several[several.length - 1] + 1}`}>All {several.length} frames</button>}<button type="button" className="btn small primary" disabled={state !== 'done'} onClick={() => apply(false)}>{many ? 'This frame' : 'Apply'}</button></>}>
      <p className="pnt-note">{state === 'none' ? <span className="bad">{st.sel ? 'Nothing is drawn in what is selected' : `Nothing is drawn in ${l?.name ?? 'the layer'}`}.</span> : `${st.sel ? 'What is selected in' : 'All of'} ${l?.name ?? 'the layer'}.`} <button type="button" className="pnt-link" onPointerDown={() => hold(true)} onPointerUp={() => hold(false)} onPointerLeave={() => hold(false)} title="Hold it: the picture as it was">As it was</button></p>
      <Group title="Dither">
        <div className="pnt-line"><Sel label="Dither" hide width={190} value={how.dither} of={CONV_DITHERS} onChange={dither => set({ dither })} /></div>
        {how.dither !== 'none' && <div className="pnt-sliders"><Num label="Strength" value={how.strength} min={0} max={1} step={0.01} show={hundred} onChange={strength => set({ strength })} /></div>}
        <Check label="Within the colours a cell has room for" on={how.limits} onChange={limits => set({ limits })} title="On: each cell in the colours the C64 can show there, chosen for what is in it, as Convert picture does. Off: every pixel in the colour that is nearest, and the cells that get too many are marked" />
      </Group>
      <Group title="Light and colour" tools={JSON.stringify([how.brightness, how.contrast, how.saturation, how.gamma, how.sharpen, how.smooth, how.levels]) !== '[0,0,0,1,0,0,false]' && <button type="button" className="pnt-link" onClick={() => set({ brightness: 0, contrast: 0, saturation: 0, gamma: 1, sharpen: 0, smooth: 0, levels: false })}>as it was</button>}>
        <div className="pnt-sliders">
          {num('brightness', 'Brightness', -1, 'Lighter or darker')}{num('contrast', 'Contrast', -1, 'Dark and light further apart')}{num('saturation', 'Colour', -1, 'More colour, or less: all the way down it is grey')}
          <Num label="Middle tones" title="Those between black and white lighter (above 1) or darker" value={Math.log2(how.gamma)} min={-1.3} max={1.3} step={0.01} show={hundred} onChange={v => set({ gamma: Math.pow(2, v) })} />
          {num('sharpen', 'Sharper', 0, 'Edges made clearer')}{num('smooth', 'Smoother', 0, 'Small dots evened out: for a picture that is dithered already')}
        </div>
        <Check label="From black to white" on={how.levels} onChange={levels => set({ levels })} title="The darkest there is made black, and the lightest white" />
      </Group>
      <Group title="Colours it may use" tools={how.colors !== 0xffff && <button type="button" className="pnt-link" onClick={() => set({ colors: 0xffff })}>all</button>}>
        <div className="pnt-sixteen plain">{Array.from({ length: 16 }, (_, c) => { const on = (how.colors & (1 << c)) !== 0; return <button key={c} type="button" className={cx('pnt-sw', !on && 'not')} style={{ background: rgbCss(d.palette, c) }} aria-pressed={on} aria-label={colourName(c)} title={`${colourName(c)}: ${on ? 'it may be used' : 'left out'}. A double click: this one and black and white alone`} onClick={() => set({ colors: how.colors ^ (1 << c) })} onDoubleClick={() => set({ colors: (1 << c) | 3 })} />; })}</div>
        <Sel label="Compared as" value={how.metric} of={CONV_METRICS} onChange={metric => set({ metric })} />
      </Group>
      {JSON.stringify(how) !== JSON.stringify(PAINT_ADJUST) && <button type="button" className="pnt-link" onClick={() => { keepAdjust(PAINT_ADJUST); setHow(PAINT_ADJUST); }}>Everything as Mimir has it</button>}
    </PntDock>
  );
}

// ---- what there is no room for ------------------------------------------------------------------------------------
interface Tried { back: { c: number; bad: number } | null; ext: { ext: [number, number, number]; bad: number } | null; shared: { mc: [number, number]; bad: number } | null; modes: { mode: PaintMode; bad: number; lost: number }[] | null; lift: { doc: PaintDoc; id: string; left: number } | null; done: boolean }
const NOT: Tried = { back: null, ext: null, shared: null, modes: null, lift: null, done: false };
/** how many places have no room then, and how many lose something finer than the other mode's pixels */
const places = (n: number, lost: number): string => (n ? `${n === 1 ? 'one place left' : `${n} places left`}${lost ? `, ${lost} lose detail` : ''}` : lost ? (lost === 1 ? 'one place loses detail' : `${lost} places lose detail`) : 'everything fits');
/** the dithers that put a pixel by where it is: dots of two colours in a cell need no more */
const DOTS = CONV_DITHERS.filter(x => ['bayer2', 'bayer4', 'bayer8', 'checker', 'lines', 'noise'].includes(x.value));
export function PntFix() {
  const st = usePaint(), d = st.doc, f = shownFrame(), c = useMemo(() => compile(d, f), [d, f]), bad = wrongPlaces(d, c).length, hid = hiddenInBorder(d, c), [dither, setDither] = useState<ConvDither>('bayer4'), [all, setAll] = useState(false), [t, setT] = useState<Tried>(NOT), many = d.frames.length > 1;
  usePaintLive(s => s.over);
  useEffect(() => {
    let here = true;
    setT(NOT);
    if (!bad) { setT({ ...NOT, done: true }); return; }
    const w = paintWork(), one = oneFrame(d, f), put = (p: Partial<Tried>): void => { if (here) setT(x => ({ ...x, ...p })); };
    // (while it is drawn in, only what it came to be is tried)
    const wait = window.setTimeout(() => void (async () => {
      const b = await w.backs(one, 0);
      if (!here) return;
      if (b) { const least = Math.min(...b), at = b[d.bg] === least ? d.bg : b.indexOf(least); put({ back: at === d.bg ? null : { c: at, bad: least } }); }
      const e = await w.ext(one, 0);
      if (!here) return;
      if (e && e.bad < e.now) put({ ext: e });
      if (d.layers.some(l => l.sprites?.mc)) { const s = await w.shared(one, [0]); if (!here) return; if (s && s.bad < s.now) put({ shared: s }); }
      put({ lift: d.mat ? null : await w.lift(one, 0) });
      if (!here) return;
      const m = await w.modes(one, 0), much = (x: { bad: number; lost: number }): number => x.bad + x.lost, as = m.find(x => x.mode === d.mode), now = as ? much(as) : bad;
      put({ modes: m.filter(x => x.mode !== d.mode && much(x) < now && PAINT_MODES[x.mode].kind === PAINT_MODES[d.mode].kind).sort((x, y) => much(x) - much(y)).slice(0, 3), done: true });
    })().catch(() => put({ done: true })), 250);
    return () => { here = false; window.clearTimeout(wait); };
  }, [d, f]);
  const right = (how: 'near' | ConvDither, what: string): void => doPaint(what, s => (all ? s.doc.frames.reduce((n, _, i) => putRight(n, i, how), s.doc) : putRight(s.doc, f, how)));
  const back = (to: number): void => doPaint('Background', s => setBack(s.doc, to));
  const more = t.back || t.ext || t.shared || t.lift || t.modes?.length;
  return (
    <PntDock title="Room for the colours" icon="check" onLeave={closePnt} foot={<><span className="grow" /><button type="button" className="btn small primary" onClick={closePnt}>Done</button></>}>
      <p className={cx('pnt-note', bad || hid.n ? 'bad' : 'good')} role="status">{bad || hid.n ? `${troubles(d, c).join('; ').replace(/^./, x => x.toUpperCase())}${many ? `, in frame ${f + 1}` : ''}.` : `Everything in ${many ? `frame ${f + 1}` : 'the picture'} is as the C64 can show it.`}{bad > 0 && <> <button type="button" className="pnt-link" onClick={() => { const b = nextWrong(); if (b) sightOn({ x: b.x - 24, y: b.y - 16, w: b.w + 48, h: b.h + 32 }); }}>Show the next</button></>}</p>
      {hid.n > 0 && <Group title="Sprites in the border"><div className="pnt-line"><button type="button" className="btn tiny" onClick={() => openHidden(hid)}>Open the border {hid.side && hid.ends ? 'all round' : hid.side ? 'at the sides' : 'above and below'}</button></div></Group>}
      <p className="pnt-note">The C64 shows such a place in the colours that suit it best. Here it can be drawn so, or given more room.</p>
      <Group title="Draw it in the colours there are">
        <div className="pnt-line"><button type="button" className="btn tiny" disabled={!bad && !all} onClick={() => right('near', 'Nearest colours')} title="Each pixel that has no room in the nearest of the cell's colours">Nearest colours</button></div>
        <div className="pnt-line"><button type="button" className="btn tiny" disabled={!bad && !all} onClick={() => right(dither, 'Dots of two colours')} title="As dots of two of the cell's colours, which look like the one that is missing">As dots</button><Sel label="Dither" hide width={150} value={dither} of={DOTS} onChange={setDither} /></div>
        {many && <Check label="In all the frames" on={all} onChange={setAll} />}
      </Group>
      {bad > 0 && <Group title="Give it more room">
        {t.back && <Advice text={<>Background <Swatch c={t.back.c} palette={d.palette} /> {colourName(t.back.c)}</>} bad={t.back.bad} label="Use it" onClick={() => back(t.back!.c)} title="What is not drawn on is seen in it too" />}
        {t.ext && <Advice text={<>{d.mode === 'ecm' ? 'Backgrounds' : 'Shared'} {(d.mode === 'ecm' ? [0, 1, 2] : [0, 1]).map(i => <Swatch key={i} c={t.ext!.ext[i]} palette={d.palette} />)}</>} bad={t.ext.bad} label="Use them" onClick={() => doPaint('Shared colours', s => ({ ...s.doc, ext: t.ext!.ext }))} title="The colours all the characters share ($D022–$D024)" />}
        {t.shared && <Advice text={<>The sprites share <Swatch c={t.shared.mc[0]} palette={d.palette} /> <Swatch c={t.shared.mc[1]} palette={d.palette} /></>} bad={t.shared.bad} label="Use them" onClick={() => doPaint('Sprites\' shared colours', s => ({ ...s.doc, mc: t.shared!.mc }))} title="$D025 and $D026" />}
        {t.lift && <Advice text="Sprites on top, with what has no room" bad={t.lift.left} was={bad} label="Lift it" onClick={() => doPaint('What has no room as sprites', (s) => { const r = liftRest(s.doc, f); return r ? { doc: r.doc, layer: r.id } : null; })} title="A new layer of hires sprites over the picture, in the colour that is missed most in each" />}
        {t.modes?.map(m => <Advice key={m.mode} text={PAINT_MODES[m.mode].label} bad={m.bad} lost={m.lost} label="Change…" onClick={() => openPnt('mode')} title={PAINT_MODES[m.mode].what} />)}
        {!t.done ? <p className="pnt-note pnt-busy">Trying what helps…</p> : !more && <p className="pnt-note">No other background, mode or sprites make it better: draw it in the colours there are.</p>}
      </Group>}
    </PntDock>
  );
}
/** `was`: how many places there are now, for what may be no better */
function Advice({ text, bad, lost = 0, was, label, onClick, title }: { text: React.ReactNode; bad: number; lost?: number; was?: number; label: string; onClick: () => void; title: string }) {
  return <div className="pnt-advice" title={title}><span>{text}<small className={bad || lost ? undefined : 'good'}>{was != null && bad >= was ? 'no better' : places(bad, lost)}</small></span><button type="button" className="btn tiny" onClick={onClick}>{label}</button></div>;
}
