/* The animation under the picture (spec 10.12): its frames in a strip, each as long as it is shown, with the clips as bars over them
 * and, when they are asked for, what each layer has in each of them. Frames are marked with Shift, dragged to another place, and
 * made, copied and taken away here; what plays is the clip that is chosen, or all of them. Only the frames that are in view are
 * there, so that six hundred are no slower than six. */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { celOf, isBlank, moveFrames, PAINT_TICKS_MAX, setTicks, ticksOf, withCels, type Cel, type PaintClip, type PaintDoc } from '@mimir/core';
import { atFrame, atLayer, doPaint, framesInto, framesMarked, framesOfClip, markFrames, paint, setPaint, usePaint, usePaintPlay } from '../../store/paint';
import { runPaint } from '../../lib/paint-commands';
import { mayChange } from '../../lib/paint-draw';
import { stepFrame, stopPaint, togglePaint } from '../../lib/paint-play';
import { heldBack, openPnt, overPicture, pntUi } from '../../lib/paint-ui';
import { frameThumb } from '../../lib/paint-view';
import type { MenuItem } from '../../lib/types';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { Check, Ico, Num, Pic } from './PntParts';

const W = 72, NAMES = 118, ROW = 19;
const WAYS: Record<PaintClip['way'], string> = { loop: 'round and round', back: 'backwards', pingpong: 'to and fro', once: 'once' };
const seconds = (ticks: number): string => (ticks / 50).toFixed(2);
/** how long the frames are shown: all those of the clip, or those that are marked */
function Speed() {
  const st = usePaint(), play = usePaintPlay(s => s.on), [all, setAll] = useState(true), f = st.doc.frames[st.frame], one = !!st.marked || !all, [a, b] = one ? framesMarked(st) : framesOfClip(st);
  const put = (t: number): void => { if (!heldBack()) doPaint('How long frames are shown', s => setTicks(s.doc, a, b, t), { merge: 'ticks' }); }, fps = 50 / f.ticks;
  return (
    <span className="pnt-speed">
      <Num label="Each for" value={f.ticks} min={1} max={PAINT_TICKS_MAX} slider={false} onChange={v => put(Math.round(v))} title="How long a frame is shown, in fiftieths of a second: a PAL C64 shows fifty pictures a second" /><i>/50 s</i><small>{fps >= 10 ? Math.round(fps) : Math.round(fps * 10) / 10} a second</small>
      {st.marked ? <small>{b - a + 1} marked</small> : <Check label="all" on={all} off={play} onChange={setAll} title={all ? 'All the frames get the same time' : 'Only the frame that is shown gets it'} />}
    </span>
  );
}
/** the clips, and the one that is played */
function Clips() {
  const clips = usePaint(s => s.doc.clips), now = usePaint(s => s.clip);
  return (
    <span className="pnt-clipsel">
      <label className="pnt-sel"><span>Plays</span><select aria-label="What is played" value={now} onChange={(e) => { const c = Number(e.target.value); if (heldBack()) { e.target.blur(); return; } stopPaint(); usePaint.setState({ clip: c, marked: null }); if (c >= 0) atFrame(clips[c].from); e.target.blur(); }}><option value={-1}>All the frames</option>{clips.map((c, i) => <option key={i} value={i}>{c.name}, {WAYS[c.way]}</option>)}</select></label>
      <Ico icon="plus" size={13} label="A clip of these frames" title="A clip: some of the frames, with a name of their own, played by themselves. Mark the frames first with Shift" onClick={() => openPnt('clip')} />
      {now >= 0 && <Ico icon="pencil" size={13} label="Change the clip" onClick={() => openPnt('clip', now)} />}
    </span>
  );
}
function Onion() {
  const st = usePaint();
  return (
    <span className={cx('pnt-onion', st.onion && 'on')}>
      <Ico icon="pnt-onion" label="Onion skin" title="The frames before and after seen through this one (U)" on={st.onion} onClick={() => runPaint('onion')} />
      {st.onion && <><Num label="before" slider={false} value={st.onionBack} min={0} max={4} onChange={v => setPaint({ onionBack: Math.round(v) })} /><Num label="after" slider={false} value={st.onionAhead} min={0} max={4} onChange={v => setPaint({ onionAhead: Math.round(v) })} /><input type="range" aria-label="How much they are seen" title="How much they are seen" min={0.1} max={0.9} step={0.05} value={st.onionShare} onChange={e => setPaint({ onionShare: Number(e.target.value) })} /></>}
    </span>
  );
}
/** a layer's cels put in other frames: `to` gives each of them what it gets */
const cels = (what: string, id: string, to: (d: PaintDoc) => [number, Cel][]): void => { if (!heldBack()) doPaint(what, (s) => { const l = s.doc.layers.find(x => x.id === id); return l && mayChange(l) ? withCels(s.doc, id, to(s.doc)) : null; }); };
function celMenu(d: PaintDoc, id: string, f: number): MenuItem[] {
  const l = d.layers.find(x => x.id === id)!, last = framesOfClip()[1], c = celOf(d, f, l);
  return [
    { header: `${l.name}, frame ${f + 1}` },
    ...(f < last ? [{ label: 'Copy it to the next frame', run: () => cels('Copy to the next frame', id, () => [[f + 1, c]]) }, { label: 'Copy it to all the frames after this', run: () => cels('Copy to the frames after', id, () => Array.from({ length: last - f }, (_, i): [number, Cel] => [f + 1 + i, c])) }] : []),
    ...(f > 0 ? [{ label: 'As in the frame before', run: () => cels('As in the frame before', id, x => [[f, celOf(x, f - 1, l)]]) }] : []),
    { label: 'Clear it', icon: 'trash', run: () => cels('Clear', id, () => [[f, { ...c, px: new Uint8Array(c.px.length).fill(255), ...(c.px2 ? { px2: new Uint8Array(c.px2.length).fill(255) } : {}) }]]) },
  ];
}
function frameMenu(): MenuItem[] {
  const st = paint(), [a, b] = framesMarked(), times = [1, 2, 3, 4, 5, 8, 10, 25, 50];
  return [
    { label: 'New frame, a copy', icon: 'copy', key: 'F', run: () => runPaint('frame') }, { label: 'New empty frame', run: () => runPaint('frameempty') }, { label: 'Frames from files…', run: () => runPaint('framefiles') }, { sep: true },
    { label: 'Shown for', children: times.map(t => ({ label: `${t}/50 s, ${Math.round(500 / t) / 10} a second`, checked: st.doc.frames[st.frame].ticks === t, run: () => { if (!heldBack()) doPaint('How long frames are shown', s => setTicks(s.doc, a, b, t)); } })) },
    { label: 'A clip of these…', run: () => openPnt('clip') }, ...(b > a ? [{ label: 'Turn their order round', run: () => void runPaint('reverse') }] : []), { label: 'Effects…', icon: 'effects', run: () => void runPaint('effect') }, { sep: true },
    { label: b > a ? `Delete ${b - a + 1} frames` : 'Delete the frame', icon: 'trash', run: () => void runPaint('dropframe') },
  ];
}
/** Frames dragged to before the one at `k`: one, or those that are marked, which are marked there too. */
function dropped(from: number, to: number, k: number): void {
  if (heldBack()) return;
  doPaint('Move frames', (s) => {
    const doc = moveFrames(s.doc, from, to, k), first = k > to ? k - (to - from + 1) : k, many = to > from;
    return doc === s.doc ? null : { doc, frame: first + Math.max(0, Math.min(to, s.frame) - from), marked: many ? [first, first + to - from] : null };
  });
}
function Strip() {
  const st = usePaint(), d = st.doc, play = usePaintPlay(), shown = Math.min(d.frames.length - 1, play.on ? play.frame : st.frame), box = useRef<HTMLDivElement>(null), [view, setView] = useState({ x: 0, w: 800 }), [drag, setDrag] = useState<{ from: number; to: number; at: number } | null>(null), [end, setEnd] = useState<{ i: number; from: number; to: number } | null>(null);
  const rows = st.folded.cels === false, left = rows ? NAMES : 0, [ma, mb] = framesMarked(st), [ca, cb] = framesOfClip(st), n = d.frames.length, first = Math.max(0, Math.floor(view.x / W) - 2), last = Math.min(n - 1, Math.ceil((view.x + view.w) / W) + 2), seen = Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i), into = framesInto(st, true);
  const bars = d.clips.length > 0, top = bars ? 16 : 0, strip = 62, height = top + strip + (rows ? d.layers.length * ROW : 0);
  useLayoutEffect(() => { const el = box.current!, look = () => setView(v => (v.x === el.scrollLeft && v.w === el.clientWidth ? v : { x: el.scrollLeft, w: el.clientWidth })), o = new ResizeObserver(look); o.observe(el); el.addEventListener('scroll', look, { passive: true }); return () => { o.disconnect(); el.removeEventListener('scroll', look); }; }, []);
  // (the frame that is shown is kept in view)
  useEffect(() => { const el = box.current!, x = shown * W; if (x < el.scrollLeft) el.scrollLeft = Math.max(0, x - W); else if (x + W > el.scrollLeft + el.clientWidth - left) el.scrollLeft = x + 2 * W - el.clientWidth + left; }, [shown, left]);
  const at = (clientX: number): number => (clientX - box.current!.getBoundingClientRect().left + box.current!.scrollLeft - left) / W;
  const press = (i: number) => (e: React.MouseEvent): void => { if (usePaintPlay.getState().on) stopPaint(); if (e.shiftKey) { const s = paint(); markFrames(s.marked ? s.marked[0] : s.frame, i); } else atFrame(i); };
  return (
    <div className="pnt-strip" ref={box} tabIndex={0} role="listbox" aria-label="Frames" aria-activedescendant={`pnt-frame-${shown}`} onKeyDown={(e) => { const by = overPicture() ? 0 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (by) { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) { const s = paint(), to = Math.max(0, Math.min(n - 1, s.frame + by)); markFrames(s.marked ? s.marked[0] : s.frame, to); } else atFrame(stepFrame(by)); } }}
      onWheel={(e) => { if (!e.deltaX && e.deltaY && !e.shiftKey && box.current!.scrollWidth > box.current!.clientWidth) box.current!.scrollLeft += e.deltaY; }}
      onDragOver={(e) => { if (drag) { e.preventDefault(); e.stopPropagation(); const k = Math.max(0, Math.min(n, Math.round(at(e.clientX)))); if (k !== drag.at) setDrag({ ...drag, at: k }); } }} onDrop={(e) => { if (!drag) return; e.preventDefault(); e.stopPropagation(); const { from, to, at: k } = drag; setDrag(null); dropped(from, to, k); }}>
      <div className="pnt-frames" style={{ width: left + n * W + 8, height }}>
        {bars && d.clips.map((c, i) => {
          const r = end?.i === i ? end : c;
          return (
            <div key={i} className={cx('pnt-clip', `k${i % 6}`, st.clip === i && 'on')} style={{ left: left + r.from * W + 1, width: (r.to - r.from + 1) * W - 2 }} title={`${c.name}: frames ${c.from + 1} to ${c.to + 1}, ${WAYS[c.way]}. Press to play it alone, double-click to change it`} onClick={() => { if (heldBack()) return; stopPaint(); usePaint.setState({ clip: st.clip === i ? -1 : i, marked: null }); if (st.clip !== i && (st.frame < c.from || st.frame > c.to)) atFrame(c.from); }} onDoubleClick={() => { if (heldBack()) return; usePaint.setState({ clip: i }); openPnt('clip', i); }}>
              {(['from', 'to'] as const).map(side => <i key={side} className={side} onClick={e => e.stopPropagation()} onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setEnd({ i, from: c.from, to: c.to }); }} onPointerMove={(e) => { if (end?.i !== i) return; const k = at(e.clientX); setEnd(side === 'from' ? { ...end, from: Math.max(0, Math.min(end.to, Math.round(k))) } : { ...end, to: Math.min(n - 1, Math.max(end.from, Math.round(k) - 1)) }); }} onPointerUp={() => { if (end?.i !== i) return; const { from, to } = end; setEnd(null); if ((from !== c.from || to !== c.to) && !heldBack()) doPaint('Change the clip', s => ({ ...s.doc, clips: s.doc.clips.map((x, q) => (q === i ? { ...x, from, to } : x)) })); }} />)}
              <span>{c.name}</span>
            </div>
          );
        })}
        {seen.map(i => (
          <div key={i} id={`pnt-frame-${i}`} role="option" aria-selected={i === shown} aria-label={`Frame ${i + 1}`} className={cx('pnt-frame', i === shown && 'on', st.marked && i >= ma && i <= mb && 'marked', into.length > 1 && i >= into[0] && i <= into[into.length - 1] && 'into', st.clip >= 0 && (i < ca || i > cb) && 'out')} style={{ left: left + i * W, top }} draggable
            title={`Frame ${i + 1}, shown for ${d.frames[i].ticks}/50 s. Shift marks the frames up to here; drag them to another place`} onClick={press(i)} onContextMenu={(e) => { e.preventDefault(); if (!(st.marked && i >= ma && i <= mb)) atFrame(i); pntUi.menu(e.clientX, e.clientY, frameMenu()); }}
            onDragStart={(e) => { const m = st.marked && i >= ma && i <= mb; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-pnt-frames', String(i)); setDrag({ from: m ? ma : i, to: m ? mb : i, at: i }); }} onDragEnd={() => setDrag(null)}>
            <Pic of={frameThumb(d, i)} /><span><b>{i + 1}</b><small>{d.frames[i].ticks}</small></span>
          </div>
        ))}
        {rows && [...d.layers].reverse().map((l, r) => (
          <React.Fragment key={l.id}>
            <span className={cx('pnt-celname', st.layer === l.id && 'on')} style={{ top: top + strip + r * ROW, width: NAMES - 6 }} title={l.name} onClick={() => atLayer(l.id)}>{l.name}</span>
            {seen.map((i) => {
              const c = d.frames[i].cels[l.id], before = i > 0 ? d.frames[i - 1].cels[l.id] : undefined, none = !c || (isBlank(c.px) && (!c.px2 || isBlank(c.px2)));
              return <button key={i} type="button" tabIndex={-1} className={cx('pnt-cel', none ? 'none' : l.still || (c && before && c.px === before.px && c.px2 === before.px2 && c.x === before.x && c.y === before.y) ? 'same' : 'has', i === shown && st.layer === l.id && 'on')} style={{ left: left + i * W, top: top + strip + r * ROW }} aria-label={`${l.name}, frame ${i + 1}${none ? ': nothing' : ''}`} title={none ? 'Nothing is drawn here' : undefined} onClick={(e) => { atLayer(l.id); press(i)(e); }} onContextMenu={(e) => { e.preventDefault(); atLayer(l.id); atFrame(i); pntUi.menu(e.clientX, e.clientY, celMenu(paint().doc, l.id, i)); }} />;
            })}
          </React.Fragment>
        ))}
        {drag && <i className="pnt-dropline" style={{ left: left + drag.at * W - 1, height }} />}
      </div>
    </div>
  );
}
export function PntTime() {
  const st = usePaint(), play = usePaintPlay(), n = st.doc.frames.length, shown = Math.min(n - 1, play.on ? play.frame : st.frame), [a, b] = framesOfClip(st), many = n > 1, all = ticksOf(st.doc, Array.from({ length: b - a + 1 }, (_, i) => a + i)), before = ticksOf(st.doc, Array.from({ length: Math.max(0, shown - a) }, (_, i) => a + i)), rows = st.folded.cels === false;
  return (
    <section className={cx('pnt-time', !st.time && 'closed')} aria-label="Animation">
      <div className="pnt-timebar" role="toolbar" aria-label="Animation">
        <button type="button" className="pnt-fold" aria-expanded={st.time} onClick={() => setPaint({ time: !st.time })}><Icon name="chevron" size={12} />Animation</button>
        <button type="button" className={cx('pnt-play', play.on && 'on')} disabled={!many} aria-label={play.on ? 'Stop' : 'Play'} title={many ? `${play.on ? 'Stop' : 'Play'} (Enter)` : 'An animation has two frames or more: press New frame, or F'} onClick={togglePaint}><Icon name={play.on ? 'stop' : 'play'} size={15} /></button>
        {many && <><Ico icon="prev" size={14} label="The frame before" title="The frame before (,)" onClick={() => runPaint('prev')} /><Ico icon="next" size={14} label="The frame after" title="The frame after (.)" onClick={() => runPaint('next')} />
          <span className="pnt-count"><b>{shown + 1}</b> of {n}<small>{seconds(before)} of {seconds(all)} s</small></span>
          <Ico icon="loop" size={14} label="Round and round" title="Begin again at the end" on={st.loop} onClick={() => setPaint({ loop: !st.loop })} /></>}
        <i className="pnt-sep" />
        <button type="button" className="btn tiny" onClick={() => runPaint('frame')} title="A new frame after this one, with the same in it (F)"><Icon name="plus" size={13} />Frame</button>
        <Ico icon="doc" size={14} label="New empty frame" title="A new empty frame after this one (Shift+F)" onClick={() => runPaint('frameempty')} />
        <Ico icon="folder" size={14} label="Frames from files" title="Frames from files: pictures, an animated GIF, several at once" onClick={() => runPaint('framefiles')} />
        {many && <Ico icon="trash" size={14} label="Delete the frame" title="Delete the frame, or those that are marked (Shift+Delete)" onClick={() => runPaint('dropframe')} />}
        <i className="pnt-sep" />
        <button type="button" className="btn tiny" onClick={() => runPaint('effect')} title="Colours that go round, fades, rolls and waves, made over the frames"><Icon name="effects" size={13} />Effects…</button>
        <button type="button" className="btn tiny" onClick={() => runPaint('movement')} title="What is selected, or sprites, moved from one place to another over the frames"><Icon name="moves" size={13} />Move…</button>
        <span className="grow" />
        {many && <><Onion /><Clips /><Speed /><Ico icon="rows" size={14} label="What each layer has" title="A row for each layer under the frames: what it has in each of them" on={rows} onClick={() => setPaint({ time: true, folded: { ...st.folded, cels: rows } })} /></>}
      </div>
      {st.time && <Strip />}
    </section>
  );
}
