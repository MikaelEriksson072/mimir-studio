/* The strip over the drawing field (spec 10.12): how the tool that is chosen is set, and nothing else; while something lies over
 * the picture, where that is and how it is turned. */
import React, { useEffect, useRef } from 'react';
import { BRUSH_STEPS, CONV_DITHERS, fieldsOf, GRADIENT_SHAPES, layerOf, PAINT_MODES, rectSel, TIP_SHAPES } from '@mimir/core';
import { framesInto, ontoOf, paint, selectPaint, setPaint, usePaint, usePaintLive, type PaintOnto, type PaintPrefs, type PaintTool, type PaintWhere } from '../../store/paint';
import { runPaint, toolInfo } from '../../lib/paint-commands';
import { brushOf, rowOf, setSize, sizeOf, SIZES, useBrushes, useClone } from '../../lib/paint-draw';
import { dropFloat, flipFloat, floatBox, movesSprites, placeFloat, placeSprites, putDown, quarterFloat, spritesNow, stampFloat, turnFloat, useFloat } from '../../lib/paint-float';
import { drawText, endText, fontsHere, useText } from '../../lib/paint-select';
import { usePenSeen } from '../../lib/paint-pointer';
import { heldBack, pntKeys } from '../../lib/paint-ui';
import { fitSight } from '../../lib/paint-view';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { Check, Ico, Num, Seg, Sel } from './PntParts';
import { BrushPic } from './PntBrushes';

const TIPPED: readonly PaintTool[] = ['brush', 'eraser', 'shade', 'line', 'curve', 'rect', 'ellipse', 'shape'];
const DRAWS: readonly PaintTool[] = ['brush', 'eraser', 'spray', 'shade', 'clone', 'smear', 'line', 'curve', 'rect', 'ellipse', 'shape', 'fill', 'gradient', 'text'];
/** and those that change what is in the layer without drawing */
const TAKES: readonly PaintTool[] = ['cell', 'select', 'lasso', 'wand', 'move'];
const MIRRORS: readonly PaintTool[] = ['brush', 'eraser', 'spray', 'shade', 'line', 'curve', 'rect', 'ellipse', 'shape'];
const set = <K extends keyof PaintPrefs>(k: K) => (v: PaintPrefs[K]): void => setPaint({ [k]: v });
const Sep = () => <i className="pnt-sep" />;

/** the tip: its size and its shape */
function Tip({ tool }: { tool: PaintTool }) {
  const st = usePaint(), n = sizeOf(st, tool), own = tool === 'brush' ? brushOf(st.brush) : null;
  if (SIZES[tool] == null) return null;
  return own ? <Num label="Times as large" value={st.brushScale} min={1} max={8} onChange={set('brushScale')} /> : (
    <>
      <Num label="Size" value={n} min={1} max={tool === 'spray' ? 128 : 64} onChange={v => setSize(v, tool)} title="How large it is, in the screen's pixels: [ and ], or Alt and the wheel" />
      {TIPPED.includes(tool) && n > 1 && <span className="pnt-tips" role="radiogroup" aria-label="The tip's shape">{TIP_SHAPES.map(t => <button key={t.value} type="button" role="radio" aria-checked={st.tip === t.value} className={cx('pnt-tipbtn', st.tip === t.value && 'on')} title={t.label} aria-label={t.label} onClick={() => setPaint({ tip: t.value })}><i className={`pnt-tip-${t.value}`} /></button>)}</span>}
    </>
  );
}
const WHERES: readonly { value: PaintWhere; label: string; what: string }[] = [
  { value: 'all', label: 'Everywhere', what: 'It draws over all there is in the layer' }, { value: 'lock', label: 'On what is drawn', what: 'Only where the layer has something already: shade a figure without going outside it' },
  { value: 'under', label: 'Where nothing is', what: 'Only where the layer has nothing: draw behind what is there' }, { value: 'only', label: 'On the second colour', what: 'Only where the second colour is: a colour changed to another' },
];
const ONTO: readonly { value: PaintOnto; label: string; what: string }[] = [
  { value: 'this', label: 'This frame', what: 'What is drawn, moved, cut or pasted is in the frame that is shown' }, { value: 'clip', label: 'Every frame', what: 'It is in all the frames of the clip: a brush that moves leaves another of its pictures in each, so that what is drawn moves, and what is cut and pasted keeps its movement' },
  { value: 'along', label: 'Along the frames', what: 'The stroke goes on from frame to frame: a line draws itself, and a brush goes the way that is drawn' },
];
/** in which frames (an animation's alone; a layer that is the same in all of them has no choice) */
function Onto({ tool }: { tool: PaintTool }) {
  const st = usePaint();
  return st.doc.frames.length > 1 && !layerOf(st.doc, st.layer)?.still ? <Sel label="Into" value={ontoOf(st)} of={tool === 'brush' ? ONTO : ONTO.slice(0, 2)} onChange={set('onto')} /> : null;
}
/** where it draws, in which of two pictures, in which frames, and how it is mirrored */
function Into({ tool }: { tool: PaintTool }) {
  const st = usePaint(), l = layerOf(st.doc, st.layer), { sym } = st, mid = { cx: st.doc.w / 2, cy: st.doc.h / 2 };
  return (
    <>
      {tool !== 'eraser' && <Sel label="Draws" value={st.where} of={WHERES} onChange={set('where')} />}
      {fieldsOf(st.doc) === 2 && !l?.sprites && <Sel label="In" value={st.into} onChange={set('into')} of={[{ value: 'both', label: 'both pictures' }, { value: 'first', label: 'the first picture' }, { value: 'second', label: 'the second picture' }]} title="This mode shows two pictures in turn, the second a pixel to the right: draw in both, or in one of them for a colour between two" />}
      <Onto tool={tool} />
      {MIRRORS.includes(tool) && (
        <span className="pnt-sym" role="group" aria-label="Mirrored">
          <Ico icon="pnt-mirror" label="Mirror left and right" title="What is drawn at one side is drawn at the other too (Y)" on={sym.x} onClick={() => runPaint('symx')} />
          <Ico icon="pnt-mirror" label="Mirror up and down" title="What is drawn above is drawn below too (Shift+Y)" on={sym.y} onClick={() => runPaint('symy')} className="turned" />
          <Ico icon="pnt-turns" label="Turned around the middle" title="What is drawn is drawn again around the middle, so many times" on={sym.turns > 1} onClick={() => setPaint({ sym: { ...sym, turns: sym.turns > 1 ? 1 : 6 } })} />
          {sym.turns > 1 && <Num label="Times around" hide slider={false} value={sym.turns} min={2} max={12} onChange={v => setPaint({ sym: { ...sym, turns: Math.round(v) } })} />}
          {(sym.x || sym.y || sym.turns > 1) && <><Num label="around" slider={false} value={sym.cx} min={-32} max={352} onChange={v => setPaint({ sym: { ...sym, cx: v } })} title="The middle it is mirrored around, across" /><Num label="," slider={false} value={sym.cy} min={-35} max={237} onChange={v => setPaint({ sym: { ...sym, cy: v } })} title="The middle it is mirrored around, down" />
            <button type="button" className="btn tiny" title={st.sel ? 'Around the middle of what is selected' : 'Around the middle of the picture'} onClick={() => setPaint({ sym: { ...sym, ...(st.sel ? { cx: st.sel.x + st.sel.w / 2, cy: st.sel.y + st.sel.h / 2 } : mid) } })}>Middle</button></>}
          <Ico icon="pnt-tile" label="Over the edges" title="What goes out at one side comes in at the other: for a pattern laid edge to edge (Shift+T)" on={st.tile} onClick={() => runPaint('tile')} />
        </span>
      )}
    </>
  );
}
function BrushOptions() {
  const st = usePaint(), own = brushOf(st.brush), pen = usePenSeen(s => s.seen), last = useRef<string | null>(null);
  useBrushes(s => s.own);
  if (st.brush) last.current = st.brush;
  return (
    <>
      <button type="button" className={cx('pnt-brushnow', own && 'on')} title={own ? `${own.name}. Press for a plain tip` : 'A plain tip. Press for the brush that was drawn with last; all of them are at the right'} onClick={() => setPaint({ brush: own ? null : last.current ?? 'm:fire' })}>{own ? <BrushPic b={own} now /> : <i className="pnt-tip-round" />}<span>{own ? own.name : 'Tip'}</span></button>
      <Tip tool="brush" />
      {own && <><Check label="In my colours" on={st.brushInk} onChange={set('brushInk')} title={own.ink != null ? 'In the first colour and its shades, and not in its own. It is so as soon as you choose a colour for it' : 'All of it in the first colour, and not in those it was drawn with'} />{own.frames.length > 1 && <small className="pnt-note" title={BRUSH_STEPS.find(s => s.value === own.step)?.what}>{BRUSH_STEPS.find(s => s.value === own.step)?.label}</small>}</>}
      {!own && <Check label="Even line" on={st.exact} onChange={set('exact')} title="A line a pixel wide without corners that are two pixels thick" />}
      <Num label="Steady" slider={false} value={st.smooth} min={0} max={10} onChange={set('smooth')} title="How much a shaky hand is evened out: the line comes after the pointer" />
      {pen && !own && <Check label="Pressure" on={st.pressure} onChange={set('pressure')} title="The harder the pen is pressed, the larger the tip" />}
    </>
  );
}
function ShapeOptions({ tool }: { tool: PaintTool }) {
  const st = usePaint();
  return (
    <>
      {tool === 'shape' && <Sel label="Shape" hide value={st.shape} onChange={set('shape')} of={[{ value: 'polygon', label: 'Polygon' }, { value: 'star', label: 'Star' }, { value: 'arrow', label: 'Arrow' }, { value: 'free', label: 'Corner by corner', what: 'Click at each corner, and twice at the last one' }]} />}
      {tool === 'shape' && (st.shape === 'polygon' || st.shape === 'star') && <Num label={st.shape === 'star' ? 'Points' : 'Corners'} slider={false} value={st.corners} min={3} max={12} onChange={v => setPaint({ corners: Math.round(v) })} />}
      {tool === 'shape' && st.shape === 'star' && <Num label="Inner" value={st.inner} min={0.1} max={0.95} step={0.01} show={v => v * 100} unit="%" onChange={set('inner')} />}
      <Seg label="Drawn as" value={st.shapeFill} onChange={set('shapeFill')} of={[{ value: 'line', label: 'Line' }, { value: 'fill', label: 'Filled' }, { value: 'both', label: 'Both', what: 'The line in the first colour, and filled with the second' }]} />
      {st.shapeFill !== 'fill' && <Tip tool={tool} />}
      {tool === 'rect' && <Num label="Round corners" value={st.round} min={0} max={60} onChange={set('round')} />}
    </>
  );
}
const HOWS = [{ value: 'new', label: 'New' }, { value: 'add', label: 'Add', what: 'Shift does it too' }, { value: 'less', label: 'Less', what: 'Alt does it too' }, { value: 'both', label: 'Shared', what: 'Only what is in both' }] as const;
function SelectOptions({ tool }: { tool: PaintTool }) {
  const st = usePaint(), s = st.sel, num = (k: 'x' | 'y' | 'w' | 'h', v: number) => { if (s && !heldBack()) selectPaint(rectSel(k === 'x' ? v : s.x, k === 'y' ? v : s.y, k === 'w' ? v : s.w, k === 'h' ? v : s.h)); }, whole = !!s && s.on.every(v => v);
  return (
    <>
      {tool === 'select' && <Seg label="Shape" value={st.selShape} onChange={set('selShape')} of={[{ value: 'rect', label: 'Rectangle', icon: 'select' }, { value: 'ellipse', label: 'Ellipse', icon: 'pnt-ellipse' }]} />}
      <Seg label="What is selected already" value={st.selHow} onChange={set('selHow')} of={HOWS} />
      {tool === 'select' && <Check label="Whole cells" on={st.snap} onChange={set('snap')} title="Keep to the cells of the C64 (Shift+M)" />}
      {tool === 'wand' && <><Check label="Everywhere" on={st.wandAll} onChange={set('wandAll')} title="Every pixel of the colour, and not only those that hang together" /><Check label="Over corners" on={st.wandCorners} onChange={set('wandCorners')} title="Pixels that only touch at a corner hang together too" /><Check label="All layers" on={st.wandSeen} onChange={set('wandSeen')} title="The colours as they are seen, and not as this layer has them" /></>}
      <Sep />
      {s && whole && <><Num label="X" slider={false} value={s.x} min={-32} max={352} onChange={v => num('x', v)} /><Num label="Y" slider={false} value={s.y} min={-35} max={237} onChange={v => num('y', v)} /><Num label="W" slider={false} value={s.w} min={1} max={384} onChange={v => num('w', v)} /><Num label="H" slider={false} value={s.h} min={1} max={272} onChange={v => num('h', v)} /></>}
      {s ? <><button type="button" className="btn tiny" onClick={() => runPaint('none')} title="Ctrl+D">Nothing</button><button type="button" className="btn tiny" onClick={() => runPaint('rest')} title="Ctrl+Shift+I">The rest</button><button type="button" className="btn tiny" onClick={() => runPaint('brush')} title="Draw with what is selected (Ctrl+B)">Brush of it</button></> : <button type="button" className="btn tiny" onClick={() => runPaint('all')} title="Ctrl+A">All</button>}
    </>
  );
}
function TextOptions() {
  const st = usePaint(), t = useText(), box = useRef<HTMLTextAreaElement>(null), { font, textSize, textBold, textCells, a, b, mix } = st, c64 = font === 'c64' || font === 'c64low';
  useEffect(() => { if (t.at) box.current?.focus(); }, [t.at]);
  useEffect(() => { void drawText(); }, [font, textSize, textBold, textCells, a, b, mix]);
  return (
    <>
      <textarea ref={box} className="pnt-text" rows={1} spellCheck={false} disabled={!t.at} value={t.text} aria-label="The text" placeholder={t.at ? 'Type here. Shift+Enter: a new line' : 'Click in the picture where the text begins'}
        onChange={e => { useText.setState({ text: e.target.value }); void drawText(); }} onKeyDown={(e) => { const end = (keep: boolean): void => { e.preventDefault(); e.stopPropagation(); endText(keep); pntKeys(); }; if (e.key === 'Escape') end(false); else if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey) end(true); else if (!t.text && e.ctrlKey && !e.altKey && /^[zy]$/i.test(e.key)) { end(false); runPaint(/z/i.test(e.key) ? 'undo' : 'redo'); } }} />
      <Sel label="Font" value={font} of={fontsHere()} width={150} onChange={(v) => { const to = v === 'c64' || v === 'c64low'; setPaint({ font: v, ...(to && !c64 ? { textSize: 8 } : !to && c64 ? { textSize: 16 } : {}) }); box.current?.focus(); }} />
      {c64 ? <><Num label="Size" value={Math.max(1, Math.round(textSize / 8))} min={1} max={8} unit="×" onChange={v => setPaint({ textSize: Math.round(v) * 8 })} />{!layerOf(st.doc, st.layer)?.sprites && <Check label="In the cells" on={textCells} onChange={set('textCells')} title="Each letter in a cell of its own, as on the C64's screen" />}</> : <><Num label="Size" value={textSize} min={6} max={120} onChange={v => setPaint({ textSize: Math.round(v) })} /><Check label="Bold" on={textBold} onChange={set('textBold')} /></>}
      {t.at && <><button type="button" className="btn tiny primary" onClick={() => { endText(true); pntKeys(); }} title="Enter">Put it down</button><button type="button" className="btn tiny" onClick={() => { endText(false); pntKeys(); }} title="Esc">Leave</button></>}
    </>
  );
}
/** something lies over the picture: where, how large, how it is turned */
function FloatOptions() {
  const f = useFloat(s => s.now);
  if (!f) return null;
  const c = floatBox(f).corners, x = Math.min(...c.map(p => p[0])), y = Math.min(...c.map(p => p[1])), t = f.turn;
  return (
    <>
      <span className="pnt-optname"><Icon name="pnt-move" size={15} />{f.kind === 'paste' ? 'Pasted' : 'Moved'}{f.frames.length > 1 && <small>in {f.frames.length} frames</small>}</span>
      <Num label="X" slider={false} value={Math.round(x)} min={-400} max={700} onChange={v => placeFloat(f.box.x + f.dx + v - x, null)} /><Num label="Y" slider={false} value={Math.round(y)} min={-400} max={600} onChange={v => placeFloat(null, f.box.y + f.dy + v - y)} />
      <Num label="Width" slider={false} value={Math.abs(t.sx)} min={0.05} max={16} step={0.01} show={v => v * 100} unit="%" onChange={v => turnFloat({ sx: v * Math.sign(t.sx || 1) })} /><Num label="Height" slider={false} value={Math.abs(t.sy)} min={0.05} max={16} step={0.01} show={v => v * 100} unit="%" onChange={v => turnFloat({ sy: v * Math.sign(t.sy || 1) })} />
      <Num label="Turn" value={Math.round((t.turn * 180) / Math.PI)} min={-180} max={180} unit="°" onChange={v => turnFloat({ turn: (v * Math.PI) / 180 })} />
      <Num label="Slant" slider={false} value={Math.round((t.slant * 180) / Math.PI)} min={-80} max={80} unit="°" onChange={v => turnFloat({ slant: (v * Math.PI) / 180 })} />
      <Ico icon="pnt-mirror" label="Flip across" title="Flip across (Shift+H)" onClick={() => flipFloat(true)} /><Ico icon="pnt-mirror" label="Flip upside down" title="Flip upside down (Shift+V)" className="turned" onClick={() => flipFloat(false)} />
      <Ico icon="undo" label="Turn left" title="A quarter of a turn left" onClick={() => quarterFloat(-1)} /><Ico icon="redo" label="Turn right" title="A quarter of a turn right" onClick={() => quarterFloat(1)} />
      <Sep />
      <button type="button" className="btn tiny" onClick={stampFloat} title="A copy is left where it lies, and it can be put in more places">Stamp</button>
      <button type="button" className="btn tiny primary" onClick={putDown} title="Enter">Put it down</button>
      <button type="button" className="btn tiny" onClick={dropFloat} title="Esc">Leave</button>
    </>
  );
}
function MoveOptions() {
  const st = usePaint(), l = layerOf(st.doc, st.layer), s = l?.sprites;
  if (s && movesSprites(st)) {
    const [x, y] = spritesNow(st, l), n = framesInto(st).length;
    return <><span className="pnt-note">The sprites of {l.name} are moved{st.doc.frames.length < 2 ? '' : l.still ? ', in every frame' : n > 1 ? `, in ${n} frames` : ', in this frame'}</span><Num label="X" slider={false} value={x} min={-32} max={344} onChange={v => placeSprites(Math.round(v), null)} title={`$D000: ${x + 24}`} /><Num label="Y" slider={false} value={y} min={-50} max={232} onChange={v => placeSprites(null, Math.round(v))} title={`$D001: ${y + 50}`} /></>;
  }
  return <><span className="pnt-note">{st.sel ? 'What is selected' : 'All that is drawn in the layer'} is moved: drag it, or its handles</span><Check label="Whole cells" on={st.snap} onChange={set('snap')} title="Keep to the cells of the C64 (Shift+M)" /><Ico icon="pnt-mirror" label="Flip across" title="Flip across (Shift+H)" onClick={() => runPaint('flipx')} /><Ico icon="pnt-mirror" label="Flip upside down" title="Flip upside down (Shift+V)" className="turned" onClick={() => runPaint('flipy')} /></>;
}
function Rest({ tool }: { tool: PaintTool }) {
  const st = usePaint(), clone = useClone(s => s.from);
  switch (tool) {
    case 'brush': return <BrushOptions />;
    case 'eraser': case 'smear': return <Tip tool={tool} />;
    case 'spray': return <><Tip tool={tool} /><Num label="Dots" value={st.flow} min={1} max={100} onChange={set('flow')} title="How many dots it draws for as long as it is held" /></>;
    case 'shade': return <><Tip tool={tool} /><span className="pnt-note">{rowOf(st, st.a) ? 'Along your row of shades' : 'Left: lighter. Right: darker'}</span></>;
    case 'clone': return <><Tip tool={tool} /><Check label="All layers" on={st.cloneSeen} onChange={set('cloneSeen')} title="What is seen is taken, and not what this layer has" /><span className="pnt-note">{clone ? 'Alt and a click takes it from another place' : 'Alt and a click says where it takes from'}</span></>;
    case 'line': case 'curve': return <Tip tool={tool} />;
    case 'rect': case 'ellipse': case 'shape': return <ShapeOptions tool={tool} />;
    case 'fill': return <><Check label="Everywhere" on={st.fillAll} onChange={set('fillAll')} title="Every pixel of the colour in the layer, and not only those that hang together (Ctrl does it too)" /><Check label="Over corners" on={st.fillCorners} onChange={set('fillCorners')} title="Through pixels that only touch at a corner" /><Check label="To what is seen" on={st.fillSeen} onChange={set('fillSeen')} title="It stops at what all the layers show, and not only this one" />{st.brush && <Seg label="Filled with" value={st.fillWith} onChange={set('fillWith')} of={[{ value: 'ink', label: 'Colour' }, { value: 'brush', label: 'The brush', what: 'The brush\'s picture over and over, edge to edge' }]} />}</>;
    case 'gradient': return <><Sel label="Shape" hide value={st.gradShape} of={GRADIENT_SHAPES} onChange={set('gradShape')} /><Sel label="Dither" value={st.gradDither} of={CONV_DITHERS} onChange={set('gradDither')} /><Check label="Through shades" on={st.gradRow} onChange={set('gradRow')} title="By the colours between the two, and not straight from one to the other" /><Check label="The area alone" on={st.gradArea} onChange={set('gradArea')} title="Only the area of one colour it begins in, and not all of the layer" /></>;
    case 'text': return <TextOptions />;
    case 'cell': return <span className="pnt-note">Press on a colour: it becomes the first colour in {st.doc.mat || layerOf(st.doc, st.layer)?.sprites ? 'that sprite' : 'that cell'} alone. With the right button the second</span>;
    case 'pick': return <Seg label="Taken from" value={st.pickSeen ? 'seen' : 'layer'} onChange={v => setPaint({ pickSeen: v === 'seen' })} of={[{ value: 'seen', label: 'What is seen' }, { value: 'layer', label: 'This layer' }]} />;
    case 'select': case 'lasso': case 'wand': return <SelectOptions tool={tool} />;
    case 'move': return <MoveOptions />;
    case 'zoom': case 'hand': return <><button type="button" className="btn tiny" onClick={fitSight} title="Home">Fit in the window</button><button type="button" className="btn tiny" onClick={() => runPaint('one')}>One to one</button></>;
    default: return null;
  }
}
export function PntOptions() {
  const tool = usePaint(s => s.tool), floating = usePaintLive(s => s.floating), typed = useText(s => !!s.at), info = toolInfo(tool), sprites = usePaint(s => PAINT_MODES[s.doc.mode].kind === 'sprites');
  const over = floating && !typed;
  return (
    <div className="pnt-options" role="toolbar" aria-label={`${info.label}: how it draws`}>
      {over ? <FloatOptions /> : <><span className="pnt-optname" title={info.what}><Icon name={info.icon} size={15} />{info.label}</span><Rest tool={tool} />{DRAWS.includes(tool) && <><Sep /><Into tool={tool} /></>}{TAKES.includes(tool) && <Onto tool={tool} />}</>}
      {!over && tool === 'move' && !sprites && paint().sel == null && <button type="button" className="btn tiny" onClick={() => runPaint('movement')} title="From one frame to another, with the frames between made">Over the frames…</button>}
    </div>
  );
}
