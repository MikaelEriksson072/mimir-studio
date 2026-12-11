/* The Scratchpads window of the Scripts tab (spec 10.3, Scratchpad-fönstret): a small window over the code that shows
 * what the script's scratchpads hold, opened by the button beside Run that a script with scratchpads has. It follows
 * the scratchpads: as a run tells of them while it goes on, as it leaves them, a step at a time while debugging, and
 * what a run starts them with when that is set. The bytes the last update changed are marked. */
import React, { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { h2, h4, monitorChar } from '@mimir/core';
import { cx } from '../lib/util';
import { Icon } from '../lib/icons';
import { useScripts } from '../store/scripts';

/** a scratchpad as the window shows it: its bytes now and where they are from (`debug`: the run being debugged, `run`:
 *  the run going on, `last`: what the last run left, `start`: what a run starts it with) */
export interface PadShown { name: string; start: number; size: number; bytes: Uint8Array; from: 'debug' | 'run' | 'last' | 'start' }

const FROM: Record<PadShown['from'], { text: string; tip: string; live: boolean }> = {
  debug: { text: 'now, as the run has it', tip: 'Debugging: the scratchpad as the run has it now. Each step shows here', live: true },
  run: { text: 'now, as the run has it', tip: 'The script is running: the scratchpad as the run last told of it (before it waits for its windows, and as it prints)', live: true },
  last: { text: 'as the last run left it', tip: 'What the last run left in the scratchpad', live: false },
  start: { text: 'at the start', tip: 'What a run starts the scratchpad with: it has not run since that was set', live: false },
};
const differs = (a: Uint8Array, b: Uint8Array) => { if (a.length !== b.length) return true; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true; return false; };

interface Seen { now: Uint8Array; before: Uint8Array | null; from: PadShown['from'] }

export function ScriptPadsWindow({ scriptId, scriptName, pads, onInTab }: {
  scriptId: string; scriptName: string; pads: readonly PadShown[];
  /** the scratchpad shown in the output's Scratchpads tab (its index) */
  onInTab: (i: number) => void;
}) {
  const win = useScripts(s => s.padsWin), setWin = useScripts(s => s.setPadsWin), screen = useScripts(s => s.screen), set = useScripts(s => s.set);
  const el = useRef<HTMLDivElement>(null);
  const i = pads[win.pad] ? win.pad : 0, shown = pads[i];
  // what each scratchpad held before its last update (the bytes that changed are marked). A run or a debugging that
  // starts shows the scratchpads as it starts them, with nothing marked
  const seen = useRef(new Map<string, Seen>());
  const before = pads.map(p => {
    const key = `${scriptId}/${p.name}`, s = seen.current.get(key);
    if (!s || s.now.length !== p.bytes.length || (s.from !== p.from && p.from !== 'last')) { seen.current.set(key, { now: p.bytes, before: null, from: p.from }); return null; }
    if (s.now !== p.bytes && differs(s.now, p.bytes)) s.before = s.now;
    s.now = p.bytes; s.from = p.from;
    return s.before;
  });
  const was = before[i] ?? null;
  // 16 bytes a row where they fit, else 8
  const [wide, setWide] = useState(false);
  const [body, setBody] = useState<HTMLPreElement | null>(null);
  useEffect(() => {
    if (!body || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setWide(body.clientWidth >= 560)); ro.observe(body); setWide(body.clientWidth >= 560);
    return () => ro.disconnect();
  }, [body]);
  const bytes = shown?.bytes ?? null, at = shown?.start ?? 0;
  const changed = useMemo(() => { if (!bytes || !was) return 0; let n = 0; for (let k = 0; k < bytes.length; k++) if (bytes[k] !== was[k]) n++; return n; }, [bytes, was]);
  const dump = useMemo(() => {
    if (!bytes) return null;
    const per = wide ? 16 : 8, out: React.ReactNode[] = [];
    for (let k = 0; k < bytes.length; k += per) {
      const row = Array.from(bytes.subarray(k, k + per)), chars = row.map(b => monitorChar(b, screen)?.ch ?? '.').join('');
      if (!was || !row.some((b, j) => b !== was[k + j])) { out.push(`$${h4(at + k)}  ${row.map(b => h2(b)).join(' ').padEnd(per * 3 - 1)}  ${chars}\n`); continue; }
      out.push(<span key={k}>{`$${h4(at + k)}  `}{row.flatMap((b, j) => [j ? ' ' : '', <span key={j} className={b !== was[k + j] ? 'pad-chg' : undefined}>{h2(b)}</span>])}{' '.repeat(per * 3 - 1 - (row.length * 3 - 1))}{`  ${chars}\n`}</span>);
    }
    return out;
  }, [bytes, was, at, screen, wide]);
  /** the head dragged moves the window, the corner sizes it */
  const drag = (e: RPointerEvent<HTMLElement>, size: boolean) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const box = el.current!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    const move = (m: PointerEvent) => {
      const dx = m.clientX - x0, dy = m.clientY - y0;
      if (size) setWin({ width: Math.max(280, Math.round(box.width + dx)), height: Math.max(150, Math.round(box.height + dy)) });
      else setWin({ x: Math.max(-box.width + 60, Math.min(window.innerWidth - 60, Math.round(box.left + dx))), y: Math.max(0, Math.min(window.innerHeight - 30, Math.round(box.top + dy))) });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  // (where it comes by itself: at the window's right edge, under the toolbar)
  const x = win.x ?? Math.max(8, window.innerWidth - win.width - 28), y = win.y ?? 132;
  const from = shown ? FROM[shown.from] : null;
  return (
    <div ref={el} className="sg-win front spw-win" role="dialog" aria-label="Scratchpads" tabIndex={-1}
      style={{ left: x, top: y, width: win.width, height: win.height, maxHeight: `calc(100vh - ${Math.max(0, y)}px - 4px)` }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setWin({ open: false }); } }}>
      <div className="sg-head" onPointerDown={e => drag(e, false)}>
        <Icon name="chip" size={13} /><span className="sg-title">Scratchpads · {scriptName}</span>
        <button className="icon-btn sg-x" aria-label="Close the Scratchpads window" title="Close the window (the button beside Run opens it again)" onClick={() => setWin({ open: false })}><Icon name="x" size={13} /></button>
      </div>
      {pads.length > 1 && <div className="spw-tabs" role="tablist" aria-label="Scratchpad shown">
        {pads.map((p, j) => <button key={p.name} role="tab" aria-selected={j === i} className={cx('spw-tab', j === i && 'on')} onClick={() => setWin({ pad: j })}
          title={`${p.name} · $${h4(p.start)}-$${h4(p.start + p.size - 1)} · ${p.size} bytes`}>{p.name}{before[j] && differs(before[j]!, p.bytes) ? <span className="spw-dot" title="Its last update changed bytes of it" /> : null}</button>)}
      </div>}
      {shown && from ? <>
        <div className="spw-info">
          <span className="mono spw-where">{shown.name} · ${h4(shown.start)}-${h4(shown.start + shown.size - 1)} · {shown.size} bytes</span>
          <span className={cx('pill spw-from', from.live && 'mid')} role="status" aria-label="The content is" title={from.tip}>{from.text}</span>
          <span className="grow" />
          <div className="seg" role="group" aria-label="Text as"><button className={cx(!screen && 'on')} aria-pressed={!screen} onClick={() => set({ screen: false })} title="The bytes as PETSCII">PETSCII</button><button className={cx(screen && 'on')} aria-pressed={screen} onClick={() => set({ screen: true })} title="The bytes as screen codes">Screen</button></div>
        </div>
        <pre ref={setBody} className="scr-dump mono spw-dump" aria-label={`${shown.name} now`}>{dump}</pre>
        <div className="spw-foot">
          <span className="muted small" role="status" aria-label="Changed">{changed ? `${changed} byte${changed === 1 ? '' : 's'} changed by the last update` : was ? 'The last update changed nothing here' : 'The window follows the scratchpad: what an update changes is marked'}</span>
          <span className="grow" />
          <button className="btn small ghost" onClick={() => onInTab(i)} title="Show this scratchpad in the Scratchpads tab under the code: there it is edited, compared, copied and saved">In the tab</button>
        </div>
      </> : <p className="scr-empty">The script has no scratchpad now.</p>}
      <div className="sg-grip" onPointerDown={e => drag(e, true)} aria-hidden="true" />
    </div>
  );
}
