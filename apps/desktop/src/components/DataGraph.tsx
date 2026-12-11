/* The box of a data block's graph (lib/datagraph.ts), in the listing under the block's header and in the Assembler's
 * editor above the block's lines: the highest and lowest value at its left, the curve, and at its right what it draws
 * and the value under the pointer (or at the cursor). The selection's values are tinted and the cursor's marked, as a
 * picture marks them. What a click or a drag does is its host's: it finds the value under the pointer by the plot
 * (`.dgraph-plot`, `data-i` its line in the listing) and lib/datagraph's graphIndexAt. */
import { useMemo, useState } from 'react';
import { h4, type Addr } from '@mimir/core';
import { GRAPH_H, graphIndexAt, graphIndexOf, graphPaths, graphPointText, graphValueText, graphWhat, graphWidth, graphX, graphY, type Series } from '../lib/datagraph';

export interface DataGraphProps {
  s: Series;
  /** drawn in the colour of a table (the block's type is one) or of data */
  table?: boolean;
  /** the window's selection and cursor: the values they take in are marked */
  sel?: { start: Addr; end: Addr } | null;
  cur?: Addr | null;
  /** the plot's line in the listing (its host finds the series by it) */
  i?: number;
  /** what a click does, for the tooltip */
  tip?: string;
}

export function DataGraph({ s, table, sel, cur, i, tip }: DataGraphProps) {
  const n = s.values.length, w = graphWidth(n), h = GRAPH_H;
  const p = useMemo(() => graphPaths(s, w, h), [s, w, h]);
  const [hover, setHover] = useState<number | null>(null);
  const kOf = (a: Addr) => graphIndexOf(s, a);
  // the selection's values (only when it takes in more than one, or one by itself picked) and the cursor's
  const s0 = sel && sel.end > s.start && sel.start < s.start + n * s.unit ? Math.max(0, kOf(Math.max(sel.start, s.start)) ?? 0) : null;
  const s1 = s0 != null && sel ? kOf(Math.min(sel.end, s.start + n * s.unit) - 1) ?? n - 1 : null;
  const ck = cur != null ? kOf(cur) : null;
  const shown = hover ?? ck;
  const slot = w / n;
  const at = (e: React.MouseEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); return graphIndexAt(s, ((e.clientX - r.left) / r.width) * w, w); };
  const mark = (k: number, cls: string) => {
    const x = graphX(s, k, w), y = graphY(s, s.values[k], h);
    return <g className={cls}><line x1={x} x2={x} y1={0} y2={h} /><circle cx={x} cy={y} r={2.5} /></g>;
  };
  return (
    <div className="dgraph" style={table ? { '--gc': 'var(--g-table)' } as React.CSSProperties : undefined} aria-label={`Graph of ${graphWhat(s)}, $${h4(s.start)}`}>
      <div className="dgraph-axis" aria-hidden="true"><span>{graphValueText(s, s.max)}</span><span>{graphValueText(s, s.min)}</span></div>
      <svg className="dgraph-plot" data-i={i} width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none"
        onMouseMove={e => { const k = at(e); setHover(x => (x === k ? x : k)); }} onMouseLeave={() => setHover(null)}>
        <title>{`${graphWhat(s)}: the lowest ${graphValueText(s, s.min)}, the highest ${graphValueText(s, s.max)}${tip ? `. ${tip}` : ''}`}</title>
        {s0 != null && s1 != null && s1 >= s0 && <rect className="dgraph-sel" x={s0 * slot} width={(s1 - s0 + 1) * slot} y={0} height={h} />}
        {p.zero != null && <line className="dgraph-zero" x1={0} x2={w} y1={p.zero} y2={p.zero} />}
        <path className="dgraph-area" d={p.area} />
        <path className="dgraph-line" d={p.line} />
        {p.dots && Array.from(s.values, (v, k) => <circle key={k} className="dgraph-dot" cx={graphX(s, k, w)} cy={graphY(s, v, h)} r={1.6} />)}
        {ck != null && mark(ck, 'dgraph-cur')}
        {hover != null && hover !== ck && mark(hover, 'dgraph-hover')}
      </svg>
      <div className="dgraph-info">
        <span className="dgraph-what">{graphWhat(s)}</span>
        <span className="dgraph-val" data-testid="graph-value">{shown != null ? graphPointText(s, shown) : ' '}</span>
      </div>
    </div>
  );
}
