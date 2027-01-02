/* What is made over several frames (spec 10.12): an effect, and something that moves from one place to another, both seen as they
 * are set, in the picture itself and as it plays; a clip, which is some of the frames with a name; and a brush of what is
 * selected. */
import React, { useEffect, useRef, useState } from 'react';
import {
  addFrame, celOf, colourName, EASES, effectFrames, isBlank, layerGrid, layerOf, NONE, PAINT_EFFECTS, PAINT_FRAMES_MAX, PAINT_NAME_MAX, PAINT_TICKS_MAX, rampOf, setTicks, tweenPiece, tweenSprites, withCel, BRUSH_STEPS,
  type BrushStep, type Cel, type Ease, type PaintBrush, type PaintClip, type PaintDoc, type PaintEffect,
} from '@mimir/core';
import { doPaint, framesMarked, framesOfClip, paint, putLive, settled, settleWith, trialOf, usePaint, usePaintPlay, type PaintTrial, type Unsettled } from '../../store/paint';
import { addBrush, brushFromSel, type NewBrush } from '../../lib/paint-brushes';
import { rowOf } from '../../lib/paint-draw';
import { startPaint, stopPaint } from '../../lib/paint-play';
import { closePnt, pntDrag, pntUi, usePntDialog } from '../../lib/paint-ui';
import { cx } from '../../lib/util';
import { BrushPic } from './PntBrushes';
import { Group, PntDialog, PntDock } from './PntDialog';
import { Check, Num, rgbCss, Seg, Sel } from './PntParts';

type Over = 'marked' | 'clip' | 'new';
const isFull = (d: PaintDoc): boolean => d.frames.length >= PAINT_FRAMES_MAX;
const hasInk = (c: Cel): boolean => !isBlank(c.px) || (!!c.px2 && !isBlank(c.px2));
/** the frames something is made over: those marked, those of the clip (or all), or new ones after the one that is shown, where there is room for more */
function useOver(base: PaintTrial['base'], first: number): { over: Over; setOver: (o: Over) => void; n: number; setN: (n: number) => void; choices: { value: Over; label: string; what?: string }[] } {
  const [a, b] = framesMarked(base), [ca, cb] = framesOfClip(base), choices: { value: Over; label: string; what?: string }[] = [
    ...(b > a ? [{ value: 'marked' as const, label: `${a + 1} to ${b + 1}`, what: 'The frames that are marked' }] : []),
    ...(cb > ca && (ca !== a || cb !== b) ? [{ value: 'clip' as const, label: base.doc.clips[base.clip] ? base.doc.clips[base.clip].name : `All ${cb - ca + 1}`, what: `Frames ${ca + 1} to ${cb + 1}` }] : []),
    ...(isFull(base.doc) ? [] : [{ value: 'new' as const, label: 'New frames', what: 'Copies of the frame that is shown, after it' }]),
  ];
  const [over, setOver] = useState<Over>(usePntDialog.getState().of === 'frames' && !isFull(base.doc) ? 'new' : choices[0]?.value ?? 'new'), [n, setN] = useState(first);
  return { over, setOver, n, setN, choices };
}
/** the document with those frames, and which they are; of several frames that are made anew there is a clip, as they are seen by themselves then (null: there is no room for them) */
function framesFor(base: PaintTrial['base'], over: Over, n: number, name: string): { doc: PaintDoc; from: number; to: number } | null {
  if (over === 'new' && isFull(base.doc)) return null;
  if (over === 'marked') { const [from, to] = framesMarked(base); return { doc: base.doc, from, to }; }
  if (over === 'clip') { const [from, to] = framesOfClip(base); return { doc: base.doc, from, to }; }
  const f = base.frame, count = Math.max(2, Math.min(PAINT_FRAMES_MAX - base.doc.frames.length + 1, n)), doc = addFrame(base.doc, f + 1, f, count - 1), many = base.doc.frames.length > 1;
  const clip: PaintClip = { name: free(doc, name), from: f, to: f + count - 1, way: 'loop' };
  return { doc: many ? { ...doc, clips: [...doc.clips, clip] } : doc, from: f, to: f + count - 1 };
}
const free = (d: PaintDoc, name: string): string => { const has = (v: string): boolean => d.clips.some(c => c.name === v); let v = name, n = 2; while (has(v)) v = `${name} ${n++}`; return v; };
function Frames({ o, max }: { o: ReturnType<typeof useOver>; max: number }) {
  return <Group title="Over the frames">{!o.choices.length && <p className="pnt-note bad">There is no room for new frames: a picture has {PAINT_FRAMES_MAX} at most.</p>}{o.choices.length > 1 && <Seg label="Over the frames" value={o.over} of={o.choices} onChange={o.setOver} />}{o.over === 'new' && o.choices.length > 0 && <div className="pnt-sliders"><Num label="How many" value={o.n} min={2} max={Math.min(64, max)} onChange={v => o.setN(Math.round(v))} title="With the one that is shown" /></div>}</Group>;
}
/** the change that is tried for as long as the part is open: Done keeps it, and however else the part is left the picture is as it was (Undo leaves it, and so does all that changes the picture) */
function useTrial(): { t: PaintTrial; leave: () => void; keep: () => void } {
  const [t] = useState(trialOf), kept = useRef(false), playing = useRef(usePaintPlay.getState().on);
  const end = (): void => { putLive({ guide: null }); if (!playing.current) stopPaint(true); if (!kept.current) t.drop(); }, leave = (): void => { end(); closePnt(); }, mine = useRef<Unsettled>({ put: leave, drop: leave, tried: t.base });
  useEffect(() => { settleWith(mine.current); return () => { settled(mine.current); end(); }; }, []);
  return { t, leave, keep: () => { kept.current = true; settled(mine.current); t.keep(); closePnt(); } };
}
const play = (): void => { if (!usePaintPlay.getState().on) startPaint(); };

const WAYS: readonly { value: string; label: string; what: string; dx: number; dy: number }[] = [{ value: 'l', label: '←', what: 'To the left', dx: -1, dy: 0 }, { value: 'r', label: '→', what: 'To the right', dx: 1, dy: 0 }, { value: 'u', label: '↑', what: 'Up', dx: 0, dy: -1 }, { value: 'd', label: '↓', what: 'Down', dx: 0, dy: 1 }];
let lastEffect: PaintEffect = 'cycle';
export function PntEffect() {
  const { t, leave, keep } = useTrial(), { base } = t, d = base.doc, l = layerOf(d, base.layer), o = useOver(base, 8), [effect, setEffect] = useState<PaintEffect>(lastEffect), info = PAINT_EFFECTS.find(e => e.value === effect)!;
  const [amount, setAmount] = useState<Partial<Record<PaintEffect, number>>>({}), [way, setWay] = useState('r'), [rounds, setRounds] = useState(1), [ease, setEase] = useState<Ease>('even'), [colours, setColours] = useState<number[]>(() => { const a = base.a === NONE ? 14 : base.a; return [...(rowOf(base, a) ?? rampOf(d.palette, a))]; });
  const much = amount[effect] ?? info.amount?.start ?? 0, { dx, dy } = WAYS.find(w => w.value === way)!;
  // (each of the frames has its own drawing that changes)
  const r0 = framesFor(base, o.over, o.n, info.label), drawn = !!l && !!r0 && r0.doc.frames.slice(r0.from, r0.to + 1).some((_, i) => hasInk(celOf(r0.doc, r0.from + i, l)));
  const nothing = effect === 'cycle' && colours.length < 2;
  useEffect(() => {
    lastEffect = effect;
    const r = framesFor(base, o.over, o.n, info.label);
    if (!l || !r || nothing) { t.drop(); return; }
    const doc = effectFrames(r.doc, l.id, r.from, r.to, effect, { amount: much, dx, dy, rounds, colours: effect === 'flash' ? [base.a === NONE ? 1 : base.a] : colours, ease }, base.sel);
    t.show(info.label, { doc, frame: r.from });
    if (r.doc.clips.length > d.clips.length) usePaint.setState({ clip: r.doc.clips.length - 1 });
    play();
  }, [effect, much, way, rounds, ease, colours, o.over, o.n]);
  return (
    <PntDock title="Effects over the frames" icon="effects" onLeave={leave} foot={<><button type="button" className="btn small" onClick={leave}>Cancel</button><span className="grow" /><button type="button" className="btn small primary" disabled={!l || !r0 || nothing} onClick={keep}>Done</button></>}>
      {r0 && !drawn && <p className="pnt-note bad">Nothing is drawn in {l?.name ?? 'the layer'} in {o.over === 'new' ? 'this frame' : 'these frames'}.</p>}
      <div className="pnt-effects" role="radiogroup" aria-label="Effect">{PAINT_EFFECTS.map(e => <button key={e.value} type="button" role="radio" aria-checked={e.value === effect} className={cx(e.value === effect && 'on')} title={e.what} onClick={() => setEffect(e.value)}>{e.label}</button>)}</div>
      <p className="pnt-note">{info.what.replace(/^./, c => c.toUpperCase())}. {base.sel ? 'What is selected' : `All of ${l?.name ?? 'the layer'}`}.</p>
      <Frames o={o} max={PAINT_FRAMES_MAX - d.frames.length + 1} />
      <Group title="How">
        {info.colours && effect === 'cycle' && <>
          <div className="pnt-row" aria-label="The colours that go round, in order">{colours.map(c => <button key={c} type="button" className="pnt-sw" style={{ background: rgbCss(d.palette, c) }} aria-label={`${colourName(c)}, taken out`} title={`${colourName(c)}: press to take it out`} onClick={() => setColours(colours.filter(x => x !== c))} />)}</div>
          <div className="pnt-sixteen plain">{Array.from({ length: 16 }, (_, c) => { const i = colours.indexOf(c); return <button key={c} type="button" className={cx('pnt-sw', i < 0 && 'not')} style={{ background: rgbCss(d.palette, c) }} aria-pressed={i >= 0} aria-label={colourName(c)} title={i < 0 ? `${colourName(c)}: put it last in the row` : `${colourName(c)}: number ${i + 1}`} onClick={() => setColours(i < 0 ? [...colours, c] : colours.filter(x => x !== c))} />; })}</div>
        </>}
        {effect === 'flash' && <p className="pnt-note">In the first colour: {colourName(base.a === NONE ? 1 : base.a)}.</p>}
        {info.way && <Seg label="Which way" value={way} of={WAYS} onChange={setWay} />}
        <div className="pnt-sliders">
          {info.amount && <Num label={info.amount.label} value={much} min={info.amount.min} max={info.amount.max} step={info.amount.step} onChange={v => setAmount({ ...amount, [effect]: v })} />}
          {info.rounds && <Num label="Times round" value={rounds} min={1} max={8} onChange={v => setRounds(Math.round(v))} title="Over all the frames" />}
        </div>
        {info.ease && <Sel label="Speed" value={ease} of={EASES} onChange={setEase} />}
      </Group>
      <p className="pnt-note">{info.round ? 'The last frame goes into the first: it can play round and round.' : 'It has a beginning and an end: a clip of its own can play it once.'}</p>
    </PntDock>
  );
}

export function PntMove() {
  const { t, leave, keep } = useTrial(), { base } = t, d = base.doc, l = layerOf(d, base.layer), sprites = !!l?.sprites && !d.mat && !base.sel, o = useOver(base, 12), [dx, setDx] = useState(sprites ? 0 : 40), [dy, setDy] = useState(0), [turn, setTurn] = useState(0), [size, setSize] = useState(1), [ease, setEase] = useState<Ease>('inout'), [left, setLeft] = useState(false), to = useRef({ dx, dy, x: 0, y: 0 });
  // (what the first of the frames has is what moves; sprites that lie in different places in it and in the last go between those, until they are dragged)
  const [own, setOwn] = useState(false), r0 = framesFor(base, o.over, o.n, 'Move'), lastCel = l && r0 ? celOf(r0.doc, r0.to, l) : null, firstCel = l && r0 ? celOf(r0.doc, r0.from, l) : null, drawn = !!firstCel && hasInk(firstCel), apart = sprites && lastCel && firstCel && l ? { x: layerGrid(d, l, lastCel).x - layerGrid(d, l, firstCel).x, y: layerGrid(d, l, lastCel).y - layerGrid(d, l, firstCel).y } : { x: 0, y: 0 };
  const go = sprites && !own && (apart.x || apart.y) ? { x: apart.x, y: apart.y } : { x: dx, y: dy };
  to.current.dx = go.x; to.current.dy = go.y;
  useEffect(() => {
    const r = framesFor(base, o.over, o.n, 'Move');
    if (!l || !r) { t.drop(); return; }
    const at = layerGrid(r.doc, l, celOf(r.doc, r.from, l));
    let doc: PaintDoc;
    if (sprites) { const z = celOf(r.doc, r.to, l), still = l.still ? { ...r.doc, layers: r.doc.layers.map(x => (x.id === l.id ? { ...x, still: false } : x)) } : r.doc; doc = tweenSprites(withCel(still, r.to, l.id, { ...z, x: at.x + go.x, y: at.y + go.y }), l.id, r.from, r.to, ease); }
    else doc = tweenPiece(r.doc, l.id, r.from, r.to, base.sel, { dx, dy, turn: (turn * Math.PI) / 180, size, ease, keep: left });
    t.show('Move over the frames', { doc, frame: r.from });
    if (r.doc.clips.length > d.clips.length) usePaint.setState({ clip: r.doc.clips.length - 1 });
    // (where it goes, as a line from its middle)
    const b = base.sel ?? { x: at.x, y: at.y, w: at.w * at.pw, h: at.h * at.ph }, m = [b.x + b.w / 2, b.y + b.h / 2] as const;
    putLive({ guide: { lines: [[m[0], m[1], m[0] + go.x, m[1] + go.y]], dots: [[m[0] + go.x, m[1] + go.y]] } });
    play();
  }, [go.x, go.y, dx, dy, turn, size, ease, left, o.over, o.n]);
  useEffect(() => {
    pntDrag.to = (x, y, phase) => { if (phase === 'down') { to.current.x = to.current.dx; to.current.y = to.current.dy; return; } setOwn(true); setDx(to.current.x + x); setDy(to.current.y + y); };
    return () => { pntDrag.to = null; };
  }, []);
  return (
    <PntDock title="Move over the frames" icon="moves" onLeave={leave} foot={<><button type="button" className="btn small" onClick={leave}>Cancel</button><span className="grow" /><button type="button" className="btn small primary" disabled={!r0 || (!drawn && !sprites)} onClick={keep}>Done</button></>}>
      <p className="pnt-note">{sprites ? `The sprites of ${l!.name}` : base.sel ? 'What is selected' : `All of ${l?.name ?? 'the layer'}`}, from where {sprites ? 'they are' : 'it is'} in the first frame. Drag in the picture to where {sprites ? 'they end' : 'it ends'}.</p>
      {r0 && !drawn && <p className="pnt-note bad">Nothing is drawn in {l?.name ?? 'the layer'} in {o.over === 'new' ? 'this frame' : 'the first of them'}.</p>}
      <Frames o={o} max={PAINT_FRAMES_MAX - d.frames.length + 1} />
      <Group title="Where to">
        <div className="pnt-line"><Num label="Right" value={go.x} min={-384} max={384} slider={false} onChange={(v) => { setOwn(true); setDx(Math.round(v)); setDy(go.y); }} /><Num label="Down" value={go.y} min={-272} max={272} slider={false} onChange={(v) => { setOwn(true); setDx(go.x); setDy(Math.round(v)); }} /></div>
        {!sprites && <div className="pnt-sliders"><Num label="Turned" value={turn} min={-720} max={720} step={15} unit="°" onChange={setTurn} /><Num label="Size at the end" value={size} min={0} max={4} step={0.05} show={v => v * 100} unit="%" onChange={setSize} /></div>}
        <Sel label="Speed" value={ease} of={EASES} onChange={setEase} />
        {!sprites && <Check label="Left where it was too" on={left} onChange={setLeft} title="It is not taken away from where it began: a copy moves" />}
      </Group>
    </PntDock>
  );
}

// ---- a clip -------------------------------------------------------------------------------------------------------
const WAY_NAMES: readonly { value: PaintClip['way']; label: string; what: string }[] = [{ value: 'loop', label: 'Round and round', what: 'From the first to the last, and again' }, { value: 'pingpong', label: 'There and back', what: 'To the last and back to the first' }, { value: 'back', label: 'Backwards', what: 'From the last to the first, round and round' }, { value: 'once', label: 'Once', what: 'To the last, and it stays there' }];
export function PntClip({ of }: { of: unknown }) {
  const st = usePaint.getState(), at = typeof of === 'number' ? of : -1, was = st.doc.clips[at] ?? null, last = st.doc.frames.length, [a, b] = was ? [was.from, was.to] : st.marked ? framesMarked(st) : [0, last - 1];
  const [name, setName] = useState(was?.name ?? free(st.doc, `Clip ${st.doc.clips.length + 1}`)), [from, setFrom] = useState(a), [to, setTo] = useState(b), [way, setWay] = useState<PaintClip['way']>(was?.way ?? 'loop'), [ticks, setTicksTo] = useState<number | null>(null), one = st.doc.frames[a].ticks, same = st.doc.frames.slice(a, b + 1).every(f => f.ticks === one);
  const done = (): void => {
    closePnt();
    doPaint(was ? 'Change the clip' : 'New clip', (s) => {
      const clip: PaintClip = { name: name.trim() || 'Clip', from: Math.min(from, to), to: Math.max(from, to), way }, clips = was ? s.doc.clips.map((c, i) => (i === at ? clip : c)) : [...s.doc.clips, clip], doc = { ...s.doc, clips };
      return ticks == null ? doc : setTicks(doc, clip.from, clip.to, ticks);
    });
    // (the clip says which frames from now on, and not the marks it was made of)
    usePaint.setState({ clip: was ? at : paint().doc.clips.length - 1, marked: null });
  };
  const drop = (): void => { closePnt(); doPaint('Delete the clip', s => ({ ...s.doc, clips: s.doc.clips.filter((_, i) => i !== at) })); usePaint.setState({ clip: -1 }); };
  return (
    <PntDialog title={was ? 'The clip' : 'A clip of these frames'} onClose={closePnt} onDone={done}>
      <div className="modal-body pnt-form">
        <label className="pnt-num"><span>Name</span><input className="pnt-wide" type="text" data-first value={name} maxLength={PAINT_NAME_MAX} aria-label="The clip's name" onFocus={e => e.target.select()} onChange={e => setName(e.target.value)} /></label>
        <div className="pnt-line"><Num label="From frame" value={from + 1} min={1} max={last} slider={false} onChange={v => setFrom(Math.round(v) - 1)} /><Num label="to" value={to + 1} min={1} max={last} slider={false} onChange={v => setTo(Math.round(v) - 1)} /></div>
        <Seg label="How it plays" value={way} of={WAY_NAMES} onChange={setWay} />
        <div className="pnt-line"><Num label="Each frame" value={ticks ?? one} min={1} max={PAINT_TICKS_MAX} slider={false} unit="/50 s" onChange={v => setTicksTo(Math.round(v))} />{!same && ticks == null && <span className="pnt-note">They are not all as long: a number here gives them the same</span>}</div>
      </div>
      <div className="modal-foot">{was && <button type="button" className="btn" onClick={drop}>Delete</button>}<span className="grow" /><button type="button" className="btn" onClick={closePnt}>Cancel</button><button type="button" className="btn primary" onClick={done}>{was ? 'Change' : 'Make the clip'}</button></div>
    </PntDialog>
  );
}
// ---- a brush of what is selected ----------------------------------------------------------------------------------
export function PntBrushNew() {
  const st = usePaint.getState(), many = st.doc.frames.length > 1, [o, setO] = useState<NewBrush>({ name: 'Own brush', of: many ? 'clip' : 'frame', across: 1, down: 1, step: many ? 'frame' : 'next', spacing: 0, scatter: 0, apart: false }), set = (p: Partial<NewBrush>): void => setO(x => ({ ...x, ...p }));
  const made = brushFromSel(o), bad = 'problem' in made ? made.problem : null, b = bad ? null : made as PaintBrush;
  const done = (): void => { if (!b) return; closePnt(); void addBrush(b).then(() => pntUi.toast(`${b.name} is among the brushes, and it is what you draw with now`, 'ok')); };
  return (
    <PntDialog title="A brush of what is selected" onClose={closePnt} onDone={done}>
      <div className="modal-body pnt-form">
        <div className="pnt-brushseen">{b ? <BrushPic b={b} moves /> : <span>?</span>}<p className="pnt-note">{bad ? <span className="bad">{bad.replace(/^./, c => c.toUpperCase())}.</span> : `${b!.w} × ${b!.h} pixels, ${b!.frames.length === 1 ? 'one picture' : `${b!.frames.length} pictures`}.`}</p></div>
        <label className="pnt-num"><span>Name</span><input className="pnt-wide" type="text" data-first value={o.name} maxLength={60} aria-label="The brush's name" onFocus={e => e.target.select()} onChange={e => set({ name: e.target.value })} /></label>
        <Seg label="Its pictures" value={o.of} of={[{ value: 'frame', label: 'This frame', what: 'One picture' }, ...(many ? [{ value: 'clip' as const, label: 'Each frame of the clip', what: 'The same place in every frame is one of its pictures' }] : []), { value: 'cells', label: 'Side by side', what: 'What is selected divided in pictures of the same size' }]} onChange={of => set({ of, step: of === 'clip' ? 'frame' : o.step, ...(of === 'cells' && o.across * o.down === 1 ? { across: 4 } : {}) })} />
        {o.of === 'cells' && <div className="pnt-line"><Num label="Across" value={o.across} min={1} max={64} slider={false} onChange={v => set({ across: Math.round(v) })} /><Num label="down" value={o.down} min={1} max={64} slider={false} onChange={v => set({ down: Math.round(v) })} /></div>}
        {o.of !== 'frame' && <Sel<BrushStep> label="Which one is drawn" value={o.step} of={BRUSH_STEPS} onChange={step => set({ step })} />}
        <div className="pnt-sliders"><Num label="Apart" value={o.spacing} min={0} max={128} onChange={v => set({ spacing: Math.round(v) })} title="How many pixels there are between two of them along a stroke. 0: as the pointer goes" /><Num label="Scattered" value={o.scatter} min={0} max={100} onChange={v => set({ scatter: Math.round(v) })} title="How far from the pointer each can land" /></div>
        {o.of !== 'frame' && o.step === 'frame' && <Check label="Each at a step of its own" on={o.apart} onChange={apart => set({ apart })} title="So that they do not all move alike" />}
      </div>
      <div className="modal-foot"><span className="grow" /><button type="button" className="btn" onClick={closePnt}>Cancel</button><button type="button" className="btn primary" disabled={!b} onClick={done}>Make the brush</button></div>
    </PntDialog>
  );
}
