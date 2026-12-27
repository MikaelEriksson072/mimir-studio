/* What is drawn of a pattern's movements in the piano roll (SidTracker, spec 10.10): under the notes a lane for each thing
 * that the wheels and the knobs turned as it was recorded, with the line it took. A click on its name opens a menu, where it
 * is taken away. What the mouse does in it is lib/tracker-moves.ts. */
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { trkIsFilterMove, type TrkMoveKind } from '@mimir/core';
import { useTracker } from '../../store/tracker';
import { drawMove, MOVE_LANE, movesItems, MOVES, moveScale, moveY, sayMove, type MoveScale } from '../../lib/tracker-moves';
import { rollHere, useRoll } from '../../lib/tracker-roll';
import { trkUi } from '../../lib/tracker-ui';
import { cx } from '../../lib/util';

const css = (v: Record<string, string | number>) => v as React.CSSProperties;
const NONE: never[] = [];

/** the name beside a lane: a click opens the menu of the pattern's movements */
export function MoveName({ kind }: { kind: TrkMoveKind }) {
  const menu = (e: React.MouseEvent) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(), { scene, ch } = rollHere(); trkUi.menu(r.right, r.top, movesItems(scene, ch).flatMap(x => ('children' in x ? x.children : []))); };
  return <button className={cx('trk-mv-name', trkIsFilterMove(kind) && 'all')} aria-haspopup="menu" aria-label={`${MOVES[kind].name} movements`} title={`What the wheels and knobs did to ${MOVES[kind].the} as it was recorded. Click: take that away`} onClick={menu} onContextMenu={menu}>{MOVES[kind].short}</button>;
}
/** The lane: where nothing is drawn, the song has it as its notes and effects say. It is drawn MOVE_LANE high, and lower where
 *  there is little room (`high`). */
export function MoveLane({ kind, px, high, rows, beat, press }: { kind: TrkMoveKind; px: number; high: number; rows: number; beat: number; press: React.HTMLAttributes<HTMLDivElement> }) {
  const song = useTracker(s => s.song), scene = useTracker(s => s.scene), cursor = useTracker(s => s.cursor), h = rollHere({ song, scene, cursor }), list = song.patterns[h.pattern]?.moves?.[kind] ?? NONE;
  const at = useRoll(s => (s.moves?.kind === kind ? s.moves : null)), held = useRoll(s => s.held), tool = useRoll(s => s.tool), size = h.rows.length || h.long, own = moveScale(kind, list), scale: MoveScale = held && at ? at.scale : own, [lo, hi] = scale;
  const all = useMemo(() => list.map(m => drawMove(kind, m, [lo, hi], px)), [kind, list, lo, hi, px]);
  return (
    <div className={cx('trk-mv', trkIsFilterMove(kind) && 'all')} data-kind={kind} data-hand={tool === 'erase' ? 'erase' : undefined} style={css({ '--beat': `${beat * px}px` })} role="group" aria-label={`Movements of ${MOVES[kind].the}: ${list.length}`} {...press}>
      <svg width={rows * px} height={high} viewBox={`0 0 ${rows * px} ${MOVE_LANE}`} preserveAspectRatio="none" aria-hidden="true">
        {lo < 0 && <path className="mid" d={`M0 ${moveY(0, scale)}H${rows * px}`} />}
        {Array.from({ length: Math.ceil(rows / size) }, (_, k) => <g key={k} className={k ? 'again' : undefined} transform={k ? `translate(${k * size * px} 0)` : undefined}>{all.map((d, i) => <React.Fragment key={i}><path className="area" d={d.area} />{d.second && <path className="second" d={d.second} />}<path d={d.line} /></React.Fragment>)}</g>)}
        {at?.on && <ellipse cx={at.x * px} cy={moveY(at.v, scale)} rx={3} ry={3 * MOVE_LANE / high} />}
      </svg>
      {at?.on && <Says x={at.x * px} text={sayMove(kind, at, song.models[h.ch > 2 && song.sids === 2 && !h.samples ? 1 : 0])} />}
    </div>
  );
}
/** the value beside the pointer, over the lane, kept inside of what is seen */
function Says({ x, text }: { x: number; text: string }) {
  const box = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const e = box.current, view = e?.closest('.trk-rv-scroll')?.getBoundingClientRect();
    if (!e || !view) return;
    e.style.transform = '';
    const r = e.getBoundingClientRect();
    if (r.right > view.right - 6) e.style.transform = `translateX(${-(r.width + 24)}px)`;
  });
  return <b ref={box} className="trk-fx-tip trk-mv-tip" style={{ left: x + 12 }}>{text}</b>;
}
