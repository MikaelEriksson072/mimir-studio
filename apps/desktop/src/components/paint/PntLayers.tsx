/* The layers at the right (spec 10.12), the one in front at the top: each shown or not, locked or not, with a small picture of what
 * it has in the frame that is seen, dragged to another place in the order, double-clicked for another name. Under the list is what
 * the chosen one is: the same in every frame or not, and for sprites how many, how large and where. */
import React, { useMemo, useState } from 'react';
import { compile, hiddenInBorder, layerOf, matRoomFor, moveLayer, OVER_ROWS_MAX, setLayer, spriteLines, type PaintDoc, type PaintLayer, type PaintSprites } from '@mimir/core';
import { atLayer, doPaint, hasPaintBorder, paint, setPaint, shownFrame, usePaint } from '../../store/paint';
import { convertAgain } from '../../lib/paint-convert';
import { newLayer, openHidden, runPaint } from '../../lib/paint-commands';
import { mayChange } from '../../lib/paint-draw';
import { overPicture, pntUi } from '../../lib/paint-ui';
import { frameThumb } from '../../lib/paint-view';
import type { MenuItem } from '../../lib/types';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { Check, Ico, NameField, Num, Panel, Pic, Seg } from './PntParts';
import { SpritePlace } from './PntPlace';

const change = (what: string, id: string, p: Parameters<typeof setLayer>[2], merge?: string): void => doPaint(what, s => setLayer(s.doc, id, p, shownFrame()), merge ? { merge } : {});
/** what can be done with a layer, as in the menu Layer */
function layerMenu(l: PaintLayer): MenuItem[] {
  const at = (id: string) => (): void => { atLayer(l.id); runPaint(id); }, d = paint().doc, item = (id: string, label: string, icon?: 'copy' | 'trash' | 'up' | 'down'): MenuItem => ({ label, ...(icon ? { icon } : {}), run: at(id) });
  return [item('copylayer', 'Copy the layer', 'copy'), ...(d.layers[0] !== l ? [item('merge', 'Merge with the one under it')] : []), item('drawn', 'Select what is drawn in it'), { sep: true }, item('raise', 'Move it up', 'up'), item('lower', 'Move it down', 'down'), ...(d.layers.length > 1 ? [{ sep: true } as MenuItem, item('droplayer', 'Delete the layer', 'trash')] : [])];
}
function Row({ d, l, frame, on, drag, setDrag }: { d: PaintDoc; l: PaintLayer; frame: number; on: boolean; drag: { id: string; to: number } | null; setDrag: (v: { id: string; to: number } | null) => void }) {
  const [naming, setNaming] = useState(false), i = d.layers.indexOf(l), pic = frameThumb(d, frame, l.id);
  return (
    <div role="option" aria-selected={on} aria-label={l.name} tabIndex={on ? 0 : -1} className={cx('pnt-layer', on && 'on', !l.visible && 'hid', drag?.to === i && drag.id !== l.id && (d.layers.findIndex(x => x.id === drag.id) < i ? 'above' : 'below'))} draggable={!naming}
      onClick={() => atLayer(l.id)} onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('button')) setNaming(true); }} onContextMenu={(e) => { e.preventDefault(); atLayer(l.id); pntUi.menu(e.clientX, e.clientY, layerMenu(l)); }}
      onKeyDown={(e) => { if (e.key === 'F2') { e.preventDefault(); e.stopPropagation(); setNaming(true); } }}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-pnt-layer', l.id); setDrag({ id: l.id, to: i }); }} onDragEnd={() => setDrag(null)}
      onDragOver={(e) => { if (!drag) return; e.preventDefault(); e.stopPropagation(); if (drag.to !== i) setDrag({ ...drag, to: i }); }} onDrop={(e) => { if (!drag) return; e.preventDefault(); e.stopPropagation(); const { id } = drag; setDrag(null); if (id !== l.id) doPaint('Move the layer', s => moveLayer(s.doc, id, i)); }}>
      <Ico icon={l.visible ? 'eye' : 'eye-off'} size={14} label={l.visible ? 'Hide the layer' : 'Show the layer'} title={`${l.visible ? 'Shown: press to hide it' : 'Hidden: press to show it'}. Alt: this one alone`} className={cx('pnt-eye', !l.visible && 'off')} onClick={(e) => { e.stopPropagation(); if (e.altKey) { const alone = d.layers.every(x => x.visible === (x === l)); doPaint(alone ? 'Show all the layers' : 'Show one layer', s => ({ ...s.doc, layers: s.doc.layers.map(x => ({ ...x, visible: alone || x.id === l.id })) })); } else change(l.visible ? 'Hide the layer' : 'Show the layer', l.id, { visible: !l.visible }); }} />
      <Pic of={pic} className={cx('pnt-lpic', l.sprites && 'sprites')} />
      <span className="pnt-lname">{naming ? <NameField label="The layer's name" value={l.name} onDone={(v) => { setNaming(false); if (v && v !== l.name) change('Name the layer', l.id, { name: v }); }} /> : <b title={`${l.name}. Double-click for another name`}>{l.name}</b>}<small>{l.sprites ? `${l.sprites.cols} × ${l.sprites.rows} ${l.sprites.mc ? 'multicolour' : 'hires'} sprites` : 'the picture'}{l.still && d.frames.length > 1 ? ' · in every frame' : ''}</small></span>
      <Ico icon="lock" size={13} label={l.locked ? 'Unlock the layer' : 'Lock the layer'} title={l.locked ? 'Locked: nothing is drawn in it. Press to unlock it' : 'Lock it: nothing is drawn in it'} className={cx('pnt-lock', !l.locked && 'off')} onClick={(e) => { e.stopPropagation(); change(l.locked ? 'Unlock the layer' : 'Lock the layer', l.id, { locked: !l.locked }); }} />
    </div>
  );
}
/** sprites that the border hides, and how it is opened for them */
function Hidden({ d, frame }: { d: PaintDoc; frame: number }) {
  const h = useMemo(() => hiddenInBorder(d, compile(d, frame)), [d, frame]);
  if (!h.n) return null;
  return <p className="pnt-note bad">{h.n === 1 ? 'A sprite is' : `${h.n} sprites are`} in the border, which hides {h.n === 1 ? 'it' : 'them'}. <button type="button" className="pnt-link" onClick={() => openHidden(h)} title={`The border ${h.side && h.ends ? 'all round' : h.side ? 'at the sides' : 'above and below'} opened: programs Mimir makes of the picture do it too`}>Open it</button></p>;
}
/** how many sprites there are on the lines that have the most */
function Lines({ d, frame }: { d: PaintDoc; frame: number }) {
  const n = useMemo(() => spriteLines(d, frame), [d, frame]);
  if (!n.most) return null;
  return <p className={cx('pnt-note', n.over.length > 0 && 'bad')} title="The VIC shows eight sprites on a raster line">{n.over.length ? `${n.most} sprites on line ${n.over[0].from}${n.over.length > 1 || n.over[0].to > n.over[0].from ? ' and others' : ''}: the C64 shows eight` : `${n.most} of 8 sprites on a line`}</p>;
}
function Sprites({ d, l, s }: { d: PaintDoc; l: PaintLayer; s: PaintSprites }) {
  const box = usePaint(st => st.spriteBox), put = (p: Partial<PaintSprites>, key: string): void => { if (mayChange(l)) change('Sprites', l.id, { sprites: p }, `sprites-${key}-${l.id}`); };
  return (
    <>
      <div className="pnt-lset"><Seg label="Kind" value={s.mc ? 'mc' : 'hires'} onChange={v => put({ mc: v === 'mc' }, 'mc')} of={[{ value: 'hires', label: 'Hires', what: 'One colour in each sprite, and pixels as small as the screen\'s' }, { value: 'mc', label: 'Multicolour', what: 'Three colours, two of them the same in all the sprites, and pixels two wide' }]} /></div>
      {!d.mat && <>
        <div className="pnt-lset"><Num label="Across" slider={false} value={s.cols} min={1} max={8} onChange={v => put({ cols: Math.round(v) }, 'cols')} /><Num label="Down" slider={false} value={s.rows} min={1} max={OVER_ROWS_MAX} onChange={v => put({ rows: Math.round(v) }, 'rows')} /></div>
        <div className="pnt-lset"><SpritePlace l={l} s={s} point /></div>
        <div className="pnt-lset"><Check label="Frame in the picture" on={box} onChange={v => setPaint({ spriteBox: v })} title="A frame round them in the picture, so that you see where they are, also with nothing drawn in them (Shift+S)" /><Check label="Twice as wide" on={s.wide} onChange={v => put({ wide: v }, 'wide')} /><Check label="Twice as high" on={s.tall} onChange={v => put({ tall: v }, 'tall')} /><Check label="Behind what is drawn" on={s.behind} onChange={v => put({ behind: v }, 'behind')} title="The picture's own pixels are in front of them, and they are seen where the background is ($D01B)" /></div>
      </>}
    </>
  );
}
export function PntLayers() {
  const d = usePaint(s => s.doc), id = usePaint(s => s.layer), at = usePaint(s => s.frame), frame = Math.min(d.frames.length - 1, at), [drag, setDrag] = useState<{ id: string; to: number } | null>(null), l = layerOf(d, id)!, over = hasPaintBorder(d) || !!d.mat;
  const add = (e: React.MouseEvent<HTMLButtonElement>): void => {
    if (!over) { newLayer(); return; }
    const r = e.currentTarget.getBoundingClientRect(), full = !!d.mat && matRoomFor(d) < 1;
    pntUi.menu(r.left, r.bottom + 4, [...(d.mat ? [] : [{ label: 'A layer of the picture', key: 'Shift+N', icon: 'blocks', run: () => newLayer() } as MenuItem]), { label: `Hires sprites${full ? ' (no room: eight on a line)' : ''}`, run: () => newLayer(true) }, { label: `Multicolour sprites${full ? ' (no room: eight on a line)' : ''}`, run: () => newLayer(true, true) }]);
  };
  return (
    <Panel id="layers" title="Layers" tools={<><Ico icon="plus" size={15} label="New layer" title="A new layer: of the picture (Shift+N), or of sprites on top of it" onClick={add} /><Ico icon="copy" size={13} label="Copy the layer" title="Copy the layer (Ctrl+J)" onClick={() => runPaint('copylayer')} /><Ico icon="trash" size={13} label="Delete the layer" off={d.layers.length < 2} onClick={() => runPaint('droplayer')} /></>}>
      <div className="pnt-layers" role="listbox" aria-label="Layers, the one in front first" onKeyDown={(e) => { if (!overPicture() && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); runPaint(e.key === 'ArrowUp' ? 'layerup' : 'layerdown'); requestAnimationFrame(() => document.querySelector<HTMLElement>('.pnt-layer.on')?.focus()); } }}>
        {[...d.layers].reverse().map(x => <Row key={x.id} d={d} l={x} frame={frame} on={x.id === id} drag={drag} setDrag={setDrag} />)}
      </div>
      {l.sprites && <Sprites d={d} l={l} s={l.sprites} />}
      {d.layers.some(x => x.sprites) && <><Lines d={d} frame={frame} /><Hidden d={d} frame={frame} /></>}
      {d.frames.length > 1 && <Check label="The same in every frame" on={l.still} onChange={() => runPaint('still')} title="A background that does not move: drawn in once, and seen in all the frames" />}
      {l.made && <p className="pnt-made" title={l.made.name}><Icon name="image" size={13} /><span>From {l.made.name}</span><button type="button" className="btn tiny" onClick={() => convertAgain(l)} title="The picture it was made from, in Convert picture with the settings it had">Convert again…</button></p>}
    </Panel>
  );
}
