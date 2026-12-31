/* The sample of Settings → Format assist: a source as the rules lay it out, with the lines of the scope trace beside it
 * when that is on, drawn as the editor draws them (lib/scopetrace.ts). */
import { useLayoutEffect, useRef, useState } from 'react';
import { asmColumns, asmFlow, asmFormatText, type AsmFormatRules, type ScriptLang } from '@mimir/core';
import { tracePlan, traceRoom, traceShapes } from '../lib/scopetrace';

/** the height of a line (styles/app.css, .set-sample) and what is round the text */
const ROW = 17, TOP = 8, SIDE = 10;
const NONE = new Set<number>();

export function FormatSample({ source, rules, lang, trace }: { source: string; rules: AsmFormatRules; lang: ScriptLang; trace: boolean }) {
  const pre = useRef<HTMLPreElement>(null), [ch, setCh] = useState(6.9);
  useLayoutEffect(() => {
    const c = document.createElement('canvas').getContext('2d');
    if (!c || !pre.current) return;
    c.font = getComputedStyle(pre.current).font;
    setCh(c.measureText('0'.repeat(20)).width / 20 || 6.9);
  }, []);
  const text = asmFormatText(source, rules, lang), lines = text.split('\n'), flow = asmFlow(lines, lang), plan = tracePlan(flow), room = trace ? traceRoom(plan.lanes) : 0;
  const { width } = asmColumns({ tabs: rules.tabs, tabSize: 8 }), height = lines.length * ROW;
  const shapes = trace ? traceShapes(flow, plan, { top: n => (n - 1) * ROW, text: n => room + width(/^\s*/.exec(lines[n - 1])![0]) * ch, lineHeight: ROW, left: room, height }, NONE) : [];
  return <pre ref={pre} className="set-sample" aria-label="A sample laid out by the rules" style={trace ? { paddingLeft: SIDE + room } : undefined}>
    {trace && <span className="asm-trace" aria-hidden="true" style={{ left: SIDE, right: 0, top: TOP, height }}><svg>
      {shapes.map((s, i) => <g key={i} className={`${s.way} ${s.state}`}><path d={s.path} /><path className="head" d={s.heads} /></g>)}</svg></span>}
    {text}</pre>;
}
