/* The Assembler's Profile (spec 10.7), a tab of the output under the code: where the time of a run goes (Debug and
 * Continue, in memory only or in the whole C64), counted at each address (asm-profile.ts) and summed up by routine and
 * by line, the hottest first, each with its share of the run's cycles; the share of the program's own code, the
 * KERNAL's ROM, BASIC's and other code. Heat in the code colours the lines that ran in the editor's margin, the hottest
 * the hottest; Reset counts again from where the run is. */
import { profileShare, type ProfileSummary } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';

/** what the tab shows: the profile of the run (live: it is running now), the C64's time it covers (null: memory only,
 *  no clock), a line's code, and Reset (null: the run has ended) */
export interface AsmProfileView {
  summary: ProfileSummary;
  live: boolean;
  seconds: number | null;
  code: (file: string, line: number) => string;
  onReset: (() => void) | null;
  /** how a line is named and what its link says it shows (missing: the file and the line, as the Assembler's sources
   *  have them), and the heading over the lines (missing: Line) */
  lineLabel?: (file: string, line: number) => string;
  showText?: (file: string, line: number) => string;
  lineHead?: string;
}

/** the heat's eight steps, from a cool yellow to the hottest red (the margin's bars are these, styles/app.css .asm-heat) */
export const HEAT_COLOURS = ['#e8d35a', '#ebc14f', '#eeae45', '#f09a3e', '#ef8439', '#ec6c38', '#e75439', '#e03c3c'];

/** the command the link in a heated line's hover runs (Monaco's, registered with the providers): the heat hidden until
 *  the next run (asmContext.hideHeat) */
export const HIDE_HEAT_CMD = 'mimir.asm.hideHeat';

/** how many routines and lines the tab lists */
const SHOWN = 40;

const num = (n: number) => Math.round(n).toLocaleString('en-US');

/** a share as a bar and its number */
function Share({ cycles, total }: { cycles: number; total: number }) {
  const w = total ? Math.max(0.5, (cycles / total) * 100) : 0;
  return <span className="pf-share"><span className="pf-bar"><span style={{ width: `${w}%` }} /></span><span className="mono">{profileShare(cycles, total)}</span></span>;
}

/** `heat` null: there is no margin to colour (the re-assembler's listing), and no box for it */
export function ProfilePane({ view, heat, onHeat, onGo }: { view: AsmProfileView | null; heat: boolean | null; onHeat: (v: boolean) => void; onGo: (file: string, line: number) => void }) {
  const heatBox = heat == null ? null : <label className="pf-heat" title="The lines that ran coloured in the editor's margin, the hottest the hottest (a line's hover says its cycles)"><input type="checkbox" checked={heat} onChange={e => onHeat(e.target.checked)} />Heat in the code</label>;
  if (!view) return <section className="scr-pane" aria-label="Profile"><div className="scr-pane-bar"><span className="grow" />{heatBox}</div><p className="muted small asm-out-p">The profile counts where the time goes while the program runs: Debug (F8) and Continue (Ctrl+Enter), in memory only or in the whole C64. The routines and lines that take the most cycles show here, and the lines that ran are coloured in the code&apos;s margin.</p></section>;
  const s = view.summary, t = s.total;
  const parts: [string, number, string][] = [['The program', s.own, 'own'], ['KERNAL ROM', s.kernal, 'kernal'], ['BASIC ROM', s.basic, 'basic'], ['Other code', s.other, 'other']];
  return (
    <section className="scr-pane asm-profile" aria-label="Profile">
      <div className="scr-pane-bar">
        <span className={cx('pill', view.live ? 'hi' : 'mid')} role="status">{view.live ? 'Running' : 'Stopped'} · {num(t)} cycles{view.seconds != null ? ` (${view.seconds.toFixed(2)} s of the C64's time)` : ''}</span>
        <span className="grow" />
        {view.onReset && <button className="btn small" onClick={view.onReset} title="Count again from where the run is now (what ran before is left out)"><Icon name="undo" size={12} />Reset</button>}
        {heatBox}
      </div>
      <div className="scr-pane-body asm-pane-scroll">
        {!t ? <p className="muted small asm-out-p">Nothing has run since the count started.</p> : <>
          <p className="pf-parts small" aria-label="Where the time went">{parts.filter(([, c]) => c > 0).map(([label, c, k]) => <span key={k} className={cx('pf-part', k)}>{label} <b className="mono">{profileShare(c, t)}</b></span>)}</p>
          <div className="pf-tables">
            <table className="pf-table" aria-label="Routines">
              <thead><tr><th>Routine</th><th>Time</th><th className="num" title="Cycles in it (not in what it calls)">Cycles</th><th className="num" title="Instructions it ran">Ran</th><th className="num" title="JSRs to it">Calls</th></tr></thead>
              <tbody>{s.routines.slice(0, SHOWN).map(r => (
                <tr key={r.addr}>
                  <td>{r.file && r.line ? <button className="linkish mono" onClick={() => onGo(r.file!, r.line!)} title={view.showText?.(r.file!, r.line!) ?? `Show ${r.file} line ${r.line}`}>{r.name ?? `$${r.addr.toString(16).padStart(4, '0')}`}</button> : <span className="mono">{r.name ?? `$${r.addr.toString(16).padStart(4, '0')}`}</span>}</td>
                  <td><Share cycles={r.cycles} total={t} /></td>
                  <td className="mono num">{num(r.cycles)}</td>
                  <td className="mono num">{num(r.runs)}</td>
                  <td className="mono num">{r.calls ? num(r.calls) : '–'}</td>
                </tr>))}</tbody>
            </table>
            <table className="pf-table" aria-label="Lines">
              <thead><tr><th>{view.lineHead ?? 'Line'}</th><th>Code</th><th>Time</th><th className="num" title="Cycles on the line">Cycles</th><th className="num" title="Times it ran">Ran</th></tr></thead>
              <tbody>{s.lines.slice(0, SHOWN).map(l => (
                <tr key={`${l.file}:${l.line}`}>
                  <td><button className="linkish mono" onClick={() => onGo(l.file, l.line)} title={view.showText?.(l.file, l.line) ?? `Show ${l.file} line ${l.line}`}>{view.lineLabel?.(l.file, l.line) ?? `${l.file}:${l.line}`}</button></td>
                  <td className="mono pf-code">{view.code(l.file, l.line).trim()}</td>
                  <td><Share cycles={l.cycles} total={t} /></td>
                  <td className="mono num">{num(l.cycles)}</td>
                  <td className="mono num">{num(l.runs)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </>}
      </div>
    </section>
  );
}
