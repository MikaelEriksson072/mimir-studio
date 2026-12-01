/* The Assembler's Raster time (spec 10.7), a tab of the output under the code: while the program runs in the whole C64
 * (Runs in: Whole C64, Debug and Continue), each interrupt's routine and how long it takes on the raster, the last
 * frames summed up (rasterSummary, asm-raster.ts): a frame's picture with each routine's lines in its colour (its own
 * code solid, the rest to its RTI lighter), and a row each with what asks for it, the lines it starts on, the raster
 * lines and cycles it takes, its jitter and how often it comes; then what is wrong. Stopped, it shows the run as it was
 * stopped. */
import { h4, rasterEndLine, rasterSourceText, RASTER_FRAMES, type Addr, type RasterRoutine, type RasterSummary } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';

/** what the tab shows: the raster time of the run (live: it is running now), and a routine's line and name */
export interface AsmRasterView {
  summary: RasterSummary;
  live: boolean;
  lineOf: (a: Addr) => { file: string; line: number } | null;
  name: (a: Addr) => string | null;
  /** what a routine's link says it shows (missing: the file and the line, as the Assembler's sources have them) */
  showText?: (file: string, line: number) => string;
}

/** the PAL frame's raster lines, and the lines of the screen's 25 rows (the border above and below them) */
const LINES = 312, SCREEN = [51, 251] as const;
/** a colour for each routine, in its order */
const COLOURS = ['#4f8cff', '#f5a524', '#3ecf8e', '#e5484d', '#a78bfa', '#14b8a6', '#f472b6', '#94a3b8'];
export const rasterColour = (i: number): string => COLOURS[i % COLOURS.length];

const range = (r: [number, number] | null, unit = ''): string => (!r ? '–' : r[0] === r[1] ? `${r[0].toLocaleString('en-US')}${unit}` : `${r[0].toLocaleString('en-US')}–${r[1].toLocaleString('en-US')}${unit}`);
const lineText = (l: number) => `${l} ($${l.toString(16).padStart(2, '0')})`;
const perFrame = (n: number) => (Math.abs(n - Math.round(n)) < 0.05 ? `${Math.round(n)}×` : `${n.toFixed(1)}×`);

/** The frame from raster line 0 to 311: the screen's rows, and each routine's lines of the frame shown */
function RasterFrame({ s, keyOf }: { s: RasterSummary; keyOf: (addr: Addr, kind: string) => number }) {
  const pct = (l: number) => `${(l / LINES) * 100}%`;
  const bars: React.ReactNode[] = [];
  s.lastFrame.forEach((x, i) => {
    const k = keyOf(x.handler ?? x.vector, x.kind);
    if (k < 0) return;
    const colour = rasterColour(k);
    const end = x.end != null ? rasterEndLine(x, x.end) : null, own = x.own != null ? rasterEndLine(x, x.own) : null;
    // (past the frame's last line: on from line 0)
    const piece = (from: number, to: number, cls: string, key: string) => {
      const a = Math.max(0, from), b = Math.min(LINES - 1, to);
      if (b >= a) bars.push(<span key={key} className={cls} style={{ left: pct(a), width: pct(b - a + 1), background: colour }} />);
      if (to >= LINES) piece(0, to - LINES, cls, `${key}w`);
    };
    if (end != null) piece(x.line, end, 'rt-span', `t${i}`);
    if (own != null) piece(x.line, own, 'rt-span own', `o${i}`);
    if (end == null && own == null) piece(x.line, x.line, 'rt-span own', `s${i}`);
  });
  return (
    <div className="rt-frame" role="img" aria-label={`The frame's raster lines 0-311: ${s.lastFrame.length} interrupt${s.lastFrame.length === 1 ? '' : 's'} in it`}>
      <div className="rt-lines">
        <span className="rt-screen" style={{ left: pct(SCREEN[0]), width: pct(SCREEN[1] - SCREEN[0]) }} title="The screen's 25 rows: raster lines 51-250 (the border above and below)" />
        {bars}
      </div>
      <div className="rt-ticks" aria-hidden>
        {[0, 51, 100, 150, 200, 251, 311].map(l => <span key={l} style={{ left: pct(l) }}>{l}</span>)}
      </div>
    </div>
  );
}

function Row({ r, i, v, onGo }: { r: RasterRoutine; i: number; v: AsmRasterView; onGo: (file: string, line: number) => void }) {
  const at = v.lineOf(r.addr), n = v.name(r.addr);
  const who = <><span className="rt-swatch" style={{ background: rasterColour(i) }} /><span className="mono">{n ?? `$${h4(r.addr)}`}</span>{!r.own && <span className="muted small"> the ROM&apos;s</span>}</>;
  return (
    <tr>
      <td>{at ? <button className="linkish rt-who" onClick={() => onGo(at.file, at.line)} title={v.showText?.(at.file, at.line) ?? `Show ${at.file} line ${at.line}`}>{who}</button> : <span className="rt-who" title={r.own ? undefined : 'No code of the program runs in it: the ROM\'s handler alone (the KERNAL\'s IRQ for CIA 1\'s timer)'}>{who}</span>}</td>
      <td>{rasterSourceText(r)}</td>
      <td className="mono">{r.lines.slice(0, 4).map(lineText).join(', ')}{r.lines.length > 4 ? ' …' : ''}</td>
      <td className="mono num">{range(r.spanLines)}</td>
      <td className="mono num">{r.own ? range(r.ownCycles) : '–'}</td>
      <td className="mono num">{range(r.cycles)}</td>
      <td className="mono num" title={`It started in cycles ${r.cycle[0]}-${r.cycle[1]} of its line`}>{r.cycle[1] - r.cycle[0]}</td>
      <td className="mono num">{perFrame(r.perFrame)}</td>
    </tr>
  );
}

export function RasterPane({ view, onGo }: { view: AsmRasterView | null; onGo: (file: string, line: number) => void }) {
  if (!view) return <section className="scr-pane" aria-label="Raster time"><p className="muted small asm-out-p">Raster time is measured while the program runs in the whole C64: choose Runs in: Whole C64 beside Debug, then Debug (F8) and Continue (Ctrl+Enter). Each interrupt&apos;s routine shows here as it runs, with the raster line it starts on and the raster lines and cycles it takes.</p></section>;
  const s = view.summary;
  const keys = s.routines.map(r => `${r.kind}:${r.addr}`);
  const keyOf = (addr: Addr, kind: string) => keys.indexOf(`${kind}:${addr}`);
  const go = (a: Addr) => { const l = view.lineOf(a); if (l) onGo(l.file, l.line); };
  return (
    <section className="scr-pane asm-raster" aria-label="Raster time">
      <div className="scr-pane-bar">
        <span className={cx('pill', view.live ? 'hi' : 'mid')} role="status">{view.live ? 'Running' : 'Stopped'} · the last {s.frames || 0} frame{s.frames === 1 ? '' : 's'}{s.frames >= RASTER_FRAMES ? ' (a second)' : ''}</span>
        {s.routines.length > 0 && <span className="muted small">The interrupts take {Math.round(s.busy * 1000) / 10}% of each frame</span>}
      </div>
      <div className="scr-pane-body asm-pane-scroll">
        {!s.routines.length ? <p className="muted small asm-out-p">No interrupt has come in the last frames: the program runs with the I flag set (SEI), or sets none up.</p> : <>
          <RasterFrame s={s} keyOf={keyOf} />
          <table className="rt-table" aria-label="Interrupts">
            <thead><tr>
              <th>Routine</th><th>Asked for by</th><th title="The raster lines its first instruction started on">Starts on line</th>
              <th className="num" title="The raster lines it spans to its RTI, its start's line and its end's both counted">Raster lines</th>
              <th className="num" title="The cycles of the program's own code in it, from its start">Own cycles</th>
              <th className="num" title="The cycles from its start to the end of its RTI (the KERNAL's $ea31 after it too)">To RTI</th>
              <th className="num" title="How many cycles its start moves within its line">Jitter</th>
              <th className="num" title="How many times it comes a frame">A frame</th>
            </tr></thead>
            <tbody>{s.routines.map((r, i) => <Row key={keys[i]} r={r} i={i} v={view} onGo={onGo} />)}</tbody>
          </table>
        </>}
        {s.warnings.length > 0 && <ul className="asm-problem-list" aria-label="What the raster time warns of">{s.warnings.map((w, i) => (
          <li key={i} className="asm-problem warning">
            <button className="asm-problem-go" onClick={() => go(w.addr)} disabled={!view.lineOf(w.addr)}>
              <Icon name="warn" size={13} /><span className="asm-problem-msg">{w.msg}</span>
            </button>
          </li>))}</ul>}
      </div>
    </section>
  );
}
