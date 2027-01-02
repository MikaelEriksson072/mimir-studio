/* Paint (spec 10.12): the tab where pictures, characters, sprites and animations are drawn. The bar, the tools, the strip that sets
 * the tool, the field and what is under it, and the column at the right; what they do is in lib/paint-*.ts, and the picture itself
 * in store/paint.ts, so that it is there when another tab is shown in between. */
import React, { useEffect, useRef } from 'react';
import { loadPaint, paint, setPaint, usePaint } from '../../store/paint';
import { loadBrushes } from '../../lib/paint-brushes';
import { readKeyNames, takePaintKey, watchKeys } from '../../lib/paint-keys';
import { inTerminal, pntTight, usePntMcp } from '../../lib/paint-mcp';
import { loadPalettes } from '../../lib/paint-palettes';
import { stopPaint } from '../../lib/paint-play';
import '../../lib/paint-convert';
import { PNT_DOCKS, pntUi, usePntDialog } from '../../lib/paint-ui';
import { watchCell } from '../../lib/paint-wrong';
import { tabKeys } from '../../lib/tab-keys';
import type { ContextMenuState, ToastKind } from '../../lib/types';
import { cx } from '../../lib/util';
import { Splitter } from '../Splitter';
import { PntBar } from './PntBar';
import { PntBrushes } from './PntBrushes';
import { PntCell } from './PntCell';
import { PntColours } from './PntColours';
import { PntAsk, PntBeside, PntDialogs } from './PntDialogs';
import { PntLayers } from './PntLayers';
import { PntMcp } from './PntMcp';
import { PntOptions } from './PntOptions';
import { PntSight, PntStage } from './PntStage';
import { PntTime } from './PntTime';
import { PntTools } from './PntTools';
import { PntWheel } from './PntWheel';

const SIDE = 276, SIDE_MIN = 236, SIDE_MAX = 520;
/** `menu`: which of the window's menus is open, by what opened it; `onManual`: the manual opened where it is about Paint; `mcp`: the
 *  terminal with the AI client, drawn by the window that knows its settings (none in a browser) */
export function Paint({ toast, onMenu, menu, onManual, mcp }: { mcp?: () => React.ReactNode; toast: (msg: string, kind?: ToastKind) => void; onMenu: (m: ContextMenuState | null) => void; menu: string | null; onManual?: () => void }) {
  const dock = usePntDialog(s => !!s.name && PNT_DOCKS.includes(s.name));
  const root = useRef<HTMLDivElement>(null), ready = usePaint(s => s.ready), alone = usePaint(s => !!s.folded.all), side = usePaint(s => Math.max(SIDE_MIN, Math.min(SIDE_MAX, s.parts.side ?? SIDE))), unkept = usePaint(s => s.unkept), problem = usePaint(s => s.problem);
  const talks = usePntMcp(), beside = talks.on && !!mcp, tight = beside && !alone && !dock && pntTight(side, talks), folded = tight && !talks.kept;
  pntUi.toast = toast;
  pntUi.menu = (x, y, items, of) => onMenu({ x, y, items, ...of }); pntUi.noMenu = () => onMenu(null); pntUi.manual = onManual;
  useEffect(() => {
    void loadPaint(); void loadBrushes(); void loadPalettes(); void readKeyNames();
    const stops = [watchKeys(), watchCell()];
    tabKeys.take = takePaintKey;
    // (not from the MCP terminal beside it, which was opened with the tab)
    if (!inTerminal()) root.current?.focus({ preventScroll: true });
    return () => { stops.forEach(f => f()); if (tabKeys.take === takePaintKey) tabKeys.take = null; stopPaint(); };
  }, []);
  return (
    <div className={cx('pnt', alone && 'alone')} ref={root} tabIndex={-1} data-ready={ready}>
      <PntBar menu={menu} mcp={!!mcp} />
      {(unkept || problem) && <p className="pnt-problem" role="alert">{unkept ? `Mimir cannot keep this picture for the next start: ${unkept}. Save it in a file` : problem}{!unkept && <button type="button" className="btn tiny" onClick={() => usePaint.setState({ problem: null })}>OK</button>}</p>}
      <div className="pnt-main">
        {!alone && <PntTools />}
        <div className="pnt-mid">
          {!alone && <PntOptions />}
          <PntStage />
          <PntSight />
          {!alone && <PntTime />}
        </div>
        {tight && <button type="button" className="pnt-sidefold" aria-expanded={!folded} title={folded ? 'Show the colours and layers: they are folded while the terminal needs the room' : 'Fold the colours and layers'} onClick={() => usePntMcp.setState({ kept: folded })}><span>Colours and layers</span></button>}
        {(!alone || dock) && !folded && <>
          <Splitter dir="v" className="pnt-split" label="The width of the column" title="Drag: the width of the column. Double-click: as it was" onDrag={d => setPaint({ parts: { ...paint().parts, side: Math.max(SIDE_MIN, Math.min(SIDE_MAX, (paint().parts.side ?? SIDE) - d)) } })} onReset={() => setPaint({ parts: { ...paint().parts, side: SIDE } })} />
          <aside className="pnt-side" style={{ width: side }} aria-label="Colours and layers"><PntBeside><PntColours /><PntCell /><PntLayers /><PntBrushes /></PntBeside></aside>
        </>}
        {beside && <PntMcp>{mcp()}</PntMcp>}
      </div>
      <PntWheel />
      <PntDialogs />
      <PntAsk />
    </div>
  );
}
