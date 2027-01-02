/* The quick wheel (spec 10.12): Q opens it where the pointer is, with the tools round about it and the sixteen colours nearer.
 * Held, what the pointer is on is taken as the key is let go; pressed and let go at once it stays until something is pressed. */
import React, { useEffect, useRef, useState } from 'react';
import { NONE } from '@mimir/core';
import { setPaint, usePaint, type PaintTool } from '../../store/paint';
import { takeTool, toolInfo } from '../../lib/paint-commands';
import { keyLabel } from '../../lib/paint-keys';
import { usePntWheel } from '../../lib/paint-ui';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { colourTitle, Swatch } from './PntParts';

const TOOLS: readonly PaintTool[] = ['brush', 'eraser', 'spray', 'shade', 'fill', 'gradient', 'line', 'rect', 'ellipse', 'text', 'pick', 'select', 'move', 'cell'], R1 = 66, R2 = 124, SIZE = 300, HELD = 260;
/** what the pointer is on, by how far it is from the middle and which way */
type On = { tool: PaintTool } | { c: number } | null;
const turn = (x: number, y: number, n: number): number => ((Math.round(((Math.atan2(y, x) + Math.PI / 2) / (2 * Math.PI)) * n) % n) + n) % n;
function onOf(x: number, y: number): On { const r = Math.hypot(x, y); return r < 30 ? null : r < 95 ? { c: turn(x, y, 16) } : { tool: TOOLS[turn(x, y, TOOLS.length)] }; }
function take(o: On): void { if (o) { if ('tool' in o) takeTool(o.tool); else setPaint({ a: o.c }); } usePntWheel.setState({ at: null }); }
function Wheel({ at }: { at: { x: number; y: number } }) {
  const tool = usePaint(s => s.tool), a = usePaint(s => s.a), palette = usePaint(s => s.doc.palette), [on, setOn] = useState<On>(null), now = useRef<On>(null), began = useRef(performance.now());
  const x = Math.max(SIZE / 2 + 4, Math.min(window.innerWidth - SIZE / 2 - 4, at.x)), y = Math.max(SIZE / 2 + 4, Math.min(window.innerHeight - SIZE / 2 - 4, at.y));
  useEffect(() => {
    const move = (e: PointerEvent): void => { now.current = onOf(e.clientX - x, e.clientY - y); setOn(now.current); }, up = (e: KeyboardEvent): void => { if (e.code === 'KeyQ' && performance.now() - began.current > HELD) take(now.current); }, gone = (): void => usePntWheel.setState({ at: null });
    window.addEventListener('pointermove', move); window.addEventListener('keyup', up); window.addEventListener('blur', gone);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('keyup', up); window.removeEventListener('blur', gone); };
  }, [x, y]);
  const place = (i: number, n: number, r: number): React.CSSProperties => { const t = (i / n) * 2 * Math.PI - Math.PI / 2; return { left: SIZE / 2 + Math.cos(t) * r, top: SIZE / 2 + Math.sin(t) * r }; };
  const said = on ? ('tool' in on ? toolInfo(on.tool).label : colourTitle(on.c)) : toolInfo(tool).label;
  return (
    <div className="pnt-wheelback" onPointerDown={(e) => { if (e.target === e.currentTarget) usePntWheel.setState({ at: null }); }} onContextMenu={(e) => { e.preventDefault(); usePntWheel.setState({ at: null }); }}>
      <div className="pnt-wheel" role="group" aria-label="Tools and colours" style={{ left: x - SIZE / 2, top: y - SIZE / 2, width: SIZE, height: SIZE }} onPointerUp={e => { if (e.button === 0) take(onOf(e.clientX - x, e.clientY - y)); }}>
        {Array.from({ length: 16 }, (_, c) => <span key={c} style={place(c, 16, R1)} className={cx('pnt-wc', on && 'c' in on && on.c === c && 'hot', a === c && 'on')}><Swatch c={c} palette={palette} /></span>)}
        {TOOLS.map((t, i) => <span key={t} style={place(i, TOOLS.length, R2)} className={cx('pnt-wt', on && 'tool' in on && on.tool === t && 'hot', tool === t && 'on')}><Icon name={toolInfo(t).icon} size={19} /><kbd>{keyLabel(toolInfo(t).key)}</kbd></span>)}
        <b>{said}</b>{a === NONE && <i />}
      </div>
    </div>
  );
}
export function PntWheel() { const at = usePntWheel(s => s.at); return at && <Wheel key={`${at.x},${at.y}`} at={at} />; }
