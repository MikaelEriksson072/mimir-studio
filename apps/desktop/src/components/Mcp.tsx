/* What the window shows of the MCP server (spec 13.11): the title bar's chip (while the server is on), the activity
 * window with the calls AI clients made, the dialog that asks before a client's changes are made, and the box of
 * Settings → MCP with how a client is set up. The calls themselves are answered in lib/mcp-host.ts. */
import { useEffect, useRef, useState } from 'react';
import { mcpLibraryNot, mcpNotDone, mcpScriptChanges, mcpScriptNot, mcpWriteCheck, mcpWriteLine, type McpAsmWritePlan, type McpBlockPlan, type McpLibraryPlan, type McpScriptPlan, type Rgba } from '@mimir/core';
import { CLAUDE_INSTALL, claudeCommand, mcpJson } from '../../shared/mcp';
import { Modal } from './Modal';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { focusTerminal } from '../lib/terminal';
import { refreshMcp, useMcp, type McpAsk, type McpCall, type McpPaintAsk, type McpPaintShown, type McpTrackerAsk } from '../store/mcp';
import { stopMcpScript } from '../lib/mcp-host';
import { LIB_COLORS } from '../lib/library';
import { LibraryThumb } from './LibraryThumb';

const ACCESS_TEXT = { read: 'clients read only', ask: 'changes are asked about here first', write: 'clients change the project without asking' } as const;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** the title bar's chip, shown while the server is switched on: lit while a client is being answered, red when the
 *  server could not start; a click opens the activity window */
export function McpChip() {
  const status = useMcp(s => s.status), busy = useMcp(s => s.calls.some(c => c.state === 'running' || c.state === 'asking')), asks = useMcp(s => s.asks.length);
  if (!status?.on) return null;
  const state = status.error ? 'err' : busy ? 'busy' : 'on';
  return (
    <button className={cx('btn ghost mcp-chip', `mcp-${state}`)} data-state={state} onClick={() => useMcp.getState().set({ open: true })} aria-label="MCP server"
      title={status.error ? `MCP server: ${status.error}` : `MCP server: AI clients on this computer can connect at ${status.url} (${ACCESS_TEXT[status.access]}). Click for what they asked${asks ? `; ${plural(asks, 'request')} waiting for you` : ''}`}>
      <span className="mcp-dot" aria-hidden="true" /><span>MCP</span>
    </button>
  );
}

const STATE_TEXT: Record<McpCall['state'], string> = { running: 'Answering…', asking: 'Waiting for you', done: 'Answered', error: 'Refused', declined: 'Declined', gone: 'Given up' };
const clock = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour12: false });

/** the activity window: how the server stands and the calls the clients made, the newest first */
export function McpActivity({ onSettings }: { onSettings: () => void }) {
  const open = useMcp(s => s.open), status = useMcp(s => s.status), calls = useMcp(s => s.calls);
  useEffect(() => { if (open) void refreshMcp(); }, [open]);
  if (!open) return null;
  const close = () => useMcp.getState().set({ open: false });
  const rows = calls.slice().reverse();
  return (
    <Modal title="MCP: what AI clients asked" onClose={close} wide className="mcp-activity">
      <div className="modal-body">
        <p className={cx('small', status?.error ? 'warn-text' : 'muted')} role="status">
          {!status ? 'The MCP server is in the desktop app only.'
            : status.error ? `The server is not running: ${status.error}`
            : status.running ? <>Listening at <span className="mono">{status.url}</span>: {ACCESS_TEXT[status.access]}.</>
            : 'The server is switched off (Settings → MCP).'}
        </p>
        {rows.length ? (
          <table className="mcp-calls" aria-label="Calls">
            <thead><tr><th>Time</th><th>Client</th><th>Call</th><th>Result</th></tr></thead>
            <tbody>
              {rows.map(c => (
                <tr key={c.id} className={`mcp-call-${c.state}`} data-state={c.state}>
                  <td className="mono">{clock(c.at)}</td>
                  <td>{c.client}</td>
                  <td className="mono">{c.text}</td>
                  <td title={c.note}><b>{STATE_TEXT[c.state]}</b>{c.state === 'running' && c.tool === 'run_script' && <button className="btn tiny mcp-stop" onClick={() => stopMcpScript()} title="Stop the script this client is running: nothing is changed">Stop</button>}{c.ms != null && <span className="muted"> · {c.ms < 1000 ? `${c.ms} ms` : `${(c.ms / 1000).toFixed(1)} s`}</span>}{c.note && <div className="mcp-note">{c.note}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="muted small">No client has called yet. Settings → MCP shows how to connect one.</p>}
      </div>
      <div className="modal-foot">
        <button className="btn" onClick={() => { close(); onSettings(); }}><Icon name="sliders" size={13} />Settings…</button>
        <button className="btn" onClick={() => useMcp.getState().clear()} disabled={!rows.length}>Clear</button>
        <span className="grow" />
        <button className="btn" onClick={close} autoFocus>Close</button>
      </div>
    </Modal>
  );
}

/** the dialog that asks before a client's changes are made (What clients may do: Ask before each change): the changes
 *  as they would be made, what cannot be made, and the client's reason. Decline has the focus; Esc declines. It is
 *  over every other dialog, and its Esc closes none of them. */
export function McpApprove() {
  const ask = useMcp(s => s.asks[0]), more = useMcp(s => s.asks.length - 1);
  const id = ask?.id;
  // (asked while the terminal had the keys, where one talks to the client: they are its again once all is answered. In
  // SidTracker what is typed next would be played, and written, as notes)
  const was = useRef(false), typing = useRef(false);
  if (ask && !was.current) typing.current = !!document.activeElement?.closest('.mcp-term-host');
  was.current = !!ask;
  useEffect(() => { if (id == null && typing.current) { typing.current = false; focusTerminal(); } }, [id]);
  useEffect(() => {
    if (id == null) return undefined;
    const k = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); useMcp.getState().asks.find(a => a.id === id)?.answer(false); };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [id]);
  if (!ask) return null;
  if (ask.write) return <McpApproveWrite ask={ask} plan={ask.write} more={more} />;
  if (ask.block) return <McpApproveWrite ask={ask} plan={ask.block.write} more={more} block={ask.block} />;
  if (ask.script) return <McpApproveScript ask={ask} plan={ask.script} more={more} />;
  if (ask.library) return <McpApproveLibrary ask={ask} plan={ask.library} more={more} />;
  if (ask.tracker) return <McpApproveTracker ask={ask} of={ask.tracker} more={more} />;
  if (ask.paint) return <McpApprovePaint ask={ask} of={ask.paint} more={more} />;
  const plan = ask.plan;
  if (!plan) return null;
  const made = plan.plan.done, not = mcpNotDone(plan);
  return (
    <div className="modal-back mcp-back">
      <div className="modal wide mcp-approve" role="alertdialog" aria-modal="true" aria-label="An AI client asks to change the project">
        <div className="modal-head"><span><Icon name="warn" size={14} /> {ask.client} asks to change the project</span></div>
        <div className="modal-body">
          <p>An AI client connected to Mimir's MCP server asks for {plural(made.length, 'change')}. Nothing is changed until you apply {made.length === 1 ? 'it' : 'them'}, and Ctrl+Z undoes {made.length === 1 ? 'it' : 'them all in one step'}.</p>
          {plan.reason && <p className="mcp-reason"><span className="muted">Its reason, in its own words:</span> <q>{plan.reason}</q></p>}
          <div className="mcp-sub">{plural(made.length, 'change')}</div>
          <ul className="mcp-changes" aria-label="Changes">{made.map((d, i) => <li key={i} className="mono">{d}</li>)}</ul>
          {not.length > 0 && <>
            <div className="mcp-sub">Not possible ({not.length})</div>
            <ul className="mcp-changes mcp-not" aria-label="Not possible">{not.map((d, i) => <li key={i}>{d}</li>)}</ul>
          </>}
          {more > 0 && <p className="muted small" role="status">{plural(more, 'more request')} {more === 1 ? 'is' : 'are'} waiting after this one.</p>}
        </div>
        <div className="modal-foot">
          <span className="grow">Apply {made.length === 1 ? 'this change' : `these ${made.length} changes`}?</span>
          <button className="btn" onClick={() => ask.answer(false)} autoFocus>Decline</button>
          <button className="btn primary" onClick={() => ask.answer(true)}>Apply</button>
        </div>
      </div>
    </div>
  );
}

/** the lines of a script and of its changes shown at most (the rest is counted) */
const SCRIPT_SHOWN = 400, CHANGES_SHOWN = 200;
/** the same dialog for run_script: the script a client ran (it has run, in safe mode: nothing is changed yet), what
 *  its run changes in the project, and what of it cannot be made */
function McpApproveScript({ ask, plan, more }: { ask: McpAsk; plan: McpScriptPlan; more: number }) {
  const made = mcpScriptChanges(plan), not = mcpScriptNot(plan), code = plan.ask.code.replace(/\r\n?/g, '\n').split('\n');
  return (
    <div className="modal-back mcp-back">
      <div className="modal wide mcp-approve" role="alertdialog" aria-modal="true" aria-label="An AI client asks to change the project">
        <div className="modal-head"><span><Icon name="warn" size={14} /> {ask.client} asks to change the project with a script</span></div>
        <div className="modal-body">
          <p>An AI client connected to Mimir's MCP server ran a {plan.ask.lang === 'py' ? 'Python' : 'JavaScript'} script in safe mode and asks for the {made.length === 1 ? 'change' : `${made.length} changes`} its run came to. Nothing is changed until you apply {made.length === 1 ? 'it' : 'them'}, and Ctrl+Z undoes {made.length === 1 ? 'it' : 'them all in one step'}.</p>
          {plan.ask.reason && <p className="mcp-reason"><span className="muted">Its reason, in its own words:</span> <q>{plan.ask.reason}</q></p>}
          <div className="mcp-sub">{plural(made.length, 'change')}</div>
          <ul className="mcp-changes" aria-label="Changes">
            {made.slice(0, CHANGES_SHOWN).map((d, i) => <li key={i} className="mono">{d}</li>)}
            {made.length > CHANGES_SHOWN && <li className="muted">… and {plural(made.length - CHANGES_SHOWN, 'more change')}</li>}
          </ul>
          {not.length > 0 && <>
            <div className="mcp-sub">Not possible ({not.length})</div>
            <ul className="mcp-changes mcp-not" aria-label="Not possible">{not.slice(0, CHANGES_SHOWN).map((d, i) => <li key={i}>{d}</li>)}</ul>
          </>}
          <details className="mcp-script">
            <summary>The script ({plural(code.length, 'line')})</summary>
            <pre className="mono" aria-label="The script">{code.slice(0, SCRIPT_SHOWN).join('\n')}{code.length > SCRIPT_SHOWN ? `\n… and ${plural(code.length - SCRIPT_SHOWN, 'more line')}` : ''}</pre>
          </details>
          {more > 0 && <p className="muted small" role="status">{plural(more, 'more request')} {more === 1 ? 'is' : 'are'} waiting after this one.</p>}
        </div>
        <div className="modal-foot">
          <span className="grow">Apply {made.length === 1 ? 'this change' : `these ${made.length} changes`}?</span>
          <button className="btn" onClick={() => ask.answer(false)} autoFocus>Decline</button>
          <button className="btn primary" onClick={() => ask.answer(true)}>Apply</button>
        </div>
      </div>
    </div>
  );
}

/** the same dialog for library_add: the files a client asks to add to the library, taken from the open program, each
 *  drawn as the library will keep it (a tune: what it is), and what of the call is not added */
function McpApproveLibrary({ ask, plan, more }: { ask: McpAsk; plan: McpLibraryPlan; more: number }) {
  const n = plan.adds.length, not = mcpLibraryNot(plan);
  return (
    <div className="modal-back mcp-back">
      <div className="modal wide mcp-approve" role="alertdialog" aria-modal="true" aria-label="An AI client asks to add to the library">
        <div className="modal-head"><span><Icon name="warn" size={14} /> {ask.client} asks to add to the library</span></div>
        <div className="modal-body">
          <p>An AI client connected to Mimir's MCP server asks to add {plural(n, 'file')} to your library, taken from the program that is open. Nothing is added until you say so, and nothing of the project is changed. A file can be removed again in the Library tab.</p>
          {plan.reason && <p className="mcp-reason"><span className="muted">Its reason, in its own words:</span> <q>{plan.reason}</q></p>}
          <div className="mcp-sub">{plural(n, 'file')}</div>
          <ul className="mcp-changes mcp-lib" aria-label="Files to add">
            {plan.adds.map(a => (
              <li key={a.line}>
                <span className="mcp-lib-pic">
                  {a.kind === 'sid' ? <Icon name="music" size={22} />
                    : a.kind === 'bitmaps' ? <LibraryThumb item={a} mc={!!a.mc} colors={LIB_COLORS} per={1} scale={1} max={160} label={`${a.name} as it goes in the library`} />
                      : <LibraryThumb item={a} mc={!!a.mc} colors={a.colors ?? LIB_COLORS} per={a.kind === 'chars' ? 32 : 8} count={a.kind === 'chars' ? 128 : 16} scale={2} max={160} label={`${a.name} as it goes in the library`} />}
                </span>
                <span className="mono">{a.text}</span>
              </li>
            ))}
          </ul>
          {not.length > 0 && <>
            <div className="mcp-sub">Not added ({not.length})</div>
            <ul className="mcp-changes mcp-not" aria-label="Not added">{not.map((d, i) => <li key={i}>{d}</li>)}</ul>
          </>}
          {more > 0 && <p className="muted small" role="status">{plural(more, 'more request')} {more === 1 ? 'is' : 'are'} waiting after this one.</p>}
        </div>
        <div className="modal-foot">
          <span className="grow">Add {n === 1 ? 'this file' : `these ${n} files`} to the library?</span>
          <button className="btn" onClick={() => ask.answer(false)} autoFocus>Decline</button>
          <button className="btn primary" onClick={() => ask.answer(true)}>Add</button>
        </div>
      </div>
    </div>
  );
}

/** the same dialog for SidTracker's song: what a client asks to make in it, a line for each instrument, pattern and scene,
 *  or what it asks to do with its files */
function McpApproveTracker({ ask, of, more }: { ask: McpAsk; of: McpTrackerAsk; more: number }) {
  const lines = of.plan?.lines ?? [], n = lines.length;
  return (
    <div className="modal-back mcp-back">
      <div className={cx('modal mcp-approve', n > 0 && 'wide')} role="alertdialog" aria-modal="true" aria-label="An AI client asks to change the song in SidTracker">
        <div className="modal-head"><span><Icon name="music" size={14} /> {ask.client} asks {n ? 'to change the song in SidTracker' : 'something of SidTracker'}</span></div>
        <div className="modal-body">
          {n ? <p>An AI client connected to Mimir's MCP server asks for {plural(n, 'change')} to <b>{of.song}</b>. Nothing is changed until you apply {n === 1 ? 'it' : 'them'}, and Ctrl+Z in SidTracker undoes {n === 1 ? 'it' : 'them all in one step'}.</p>
            : <p>An AI client connected to Mimir's MCP server asks to {of.text}</p>}
          {of.reason && <p className="mcp-reason"><span className="muted">Its reason, in its own words:</span> <q>{of.reason}</q></p>}
          {n > 0 && <>
            <div className="mcp-sub">{plural(n, 'change')}</div>
            <ul className="mcp-changes" aria-label="Changes">
              {lines.slice(0, CHANGES_SHOWN).map((d, i) => <li key={i}>{d}</li>)}
              {n > CHANGES_SHOWN && <li className="muted">… and {plural(n - CHANGES_SHOWN, 'more change')}</li>}
            </ul>
          </>}
          {more > 0 && <p className="muted small" role="status">{plural(more, 'more request')} {more === 1 ? 'is' : 'are'} waiting after this one.</p>}
        </div>
        <div className="modal-foot">
          <span className="grow">{n ? `Apply ${n === 1 ? 'this change' : `these ${n} changes`}?` : ''}</span>
          <button className="btn" onClick={() => ask.answer(false)} autoFocus>Decline</button>
          <button className="btn primary" onClick={() => ask.answer(true)}>{of.yes ?? 'Apply'}</button>
        </div>
      </div>
    </div>
  );
}

/** a picture of Paint's as it was, or as it would be: its frames one after the other, the part of it that is changed */
function AskedPicture({ of, ms, part, label }: { of: readonly Rgba[]; ms: readonly number[]; part: McpPaintShown['part']; label: string }) {
  const box = useRef<HTMLCanvasElement>(null), at = part ?? { x: 0, y: 0, w: of[0].width, h: of[0].height };
  useEffect(() => {
    const ctx = box.current?.getContext('2d');
    if (!ctx) return undefined;
    let i = 0, timer = 0;
    const draw = () => { const p = of[i]; ctx.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), -at.x, -at.y); };
    const next = () => { timer = window.setTimeout(() => { i = (i + 1) % of.length; draw(); next(); }, Math.max(20, ms[i] ?? 100)); };
    draw();
    // (one who wants nothing to move by itself sees the first of them)
    if (of.length > 1 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) next();
    return () => window.clearTimeout(timer);
  }, [of, ms, part]);
  return <figure><canvas ref={box} width={at.w} height={at.h} role="img" aria-label={label} /><figcaption>{label}</figcaption></figure>;
}
/** the same dialog for Paint's picture: what a client asks to draw in it or to change, a line for each step, with the picture as it
 *  is and as it would be; or what it asks to do with its files */
function McpApprovePaint({ ask, of, more }: { ask: McpAsk; of: McpPaintAsk; more: number }) {
  const lines = of.plan?.lines ?? [], n = lines.length, notes = of.plan?.notes ?? [], s = of.shown;
  return (
    <div className="modal-back mcp-back">
      <div className={cx('modal mcp-approve', n > 0 && 'wide')} role="alertdialog" aria-modal="true" aria-label="An AI client asks to change the picture in Paint">
        <div className="modal-head"><span><Icon name="brush" size={14} /> {ask.client} asks {n ? 'to change the picture in Paint' : 'something of Paint'}</span></div>
        <div className="modal-body">
          {n ? <p>An AI client connected to Mimir's MCP server asks for {plural(n, 'change')} to <b>{of.picture}</b>. Nothing is changed until you apply {n === 1 ? 'it' : 'them'}{s ? <>, and Ctrl+Z in Paint undoes {n === 1 ? 'it' : 'them all in one step'}</> : ''}.</p>
            : <p>An AI client connected to Mimir's MCP server asks to {of.text}</p>}
          {of.reason && <p className="mcp-reason"><span className="muted">Its reason, in its own words:</span> <q>{of.reason}</q></p>}
          {s && <>
            <div className="mcp-paint"><AskedPicture of={s.before} ms={s.ms} part={s.part} label="As it is" /><AskedPicture of={s.after} ms={s.ms} part={s.part} label="As it would be" /></div>
            {(s.part || s.where) && <p className="muted small mcp-paint-at">{s.part ? `The part of the picture that is changed, larger${s.where ? `; it is changed ${s.where}` : ''}.` : `It is changed ${s.where}.`}</p>}
          </>}
          {n > 0 && <>
            <div className="mcp-sub">{plural(n, 'change')}</div>
            <ul className="mcp-changes" aria-label="Changes">
              {lines.slice(0, CHANGES_SHOWN).map((d, i) => <li key={i}>{d}</li>)}
              {n > CHANGES_SHOWN && <li className="muted">… and {plural(n - CHANGES_SHOWN, 'more change')}</li>}
            </ul>
          </>}
          {notes.length > 0 && <p className="muted small mcp-paint-notes">{notes.slice(0, 6).join('. ')}.</p>}
          {more > 0 && <p className="muted small" role="status">{plural(more, 'more request')} {more === 1 ? 'is' : 'are'} waiting after this one.</p>}
        </div>
        <div className="modal-foot">
          <span className="grow">{n ? `Apply ${n === 1 ? 'this change' : `these ${n} changes`}?` : ''}</span>
          <button className="btn" onClick={() => ask.answer(false)} autoFocus>Decline</button>
          <button className="btn primary" onClick={() => ask.answer(true)}>{of.yes ?? 'Apply'}</button>
        </div>
      </div>
    </div>
  );
}

/** the lines of a change shown at most (the rest is counted) */
const DIFF_SHOWN = 30;
/** the same dialog for asm_write: the files of an Assembler project a client asks to write, each with the lines taken
 *  away and put in, and whether the sources assemble with them */
/** (`block`: script_block's: the lines are what a script block's run gave, said over them) */
function McpApproveWrite({ ask, plan, more, block }: { ask: McpAsk; plan: McpAsmWritePlan; more: number; block?: McpBlockPlan }) {
  const n = plan.writes.length, check = mcpWriteCheck(plan);
  const rows = (lines: string[], at: number, sign: '-' | '+') => [
    ...lines.slice(0, DIFF_SHOWN).map((l, i) => <div key={`${sign}${i}`} className={sign === '-' ? 'mcp-del' : 'mcp-add'}><span className="mcp-ln">{sign} {at + i}</span>{l || ' '}</div>),
    ...(lines.length > DIFF_SHOWN ? [<div key={`${sign}more`} className="mcp-more">… and {plural(lines.length - DIFF_SHOWN, 'more line')} {sign === '-' ? 'taken away' : 'put in'}</div>] : []),
  ];
  return (
    <div className="modal-back mcp-back">
      <div className="modal wide mcp-approve" role="alertdialog" aria-modal="true" aria-label="An AI client asks to change the project">
        <div className="modal-head"><span><Icon name="warn" size={14} /> {ask.client} asks to change the project's files</span></div>
        <div className="modal-body">
          {block
            ? <p>An AI client connected to Mimir's MCP server asks to {block.isNew ? 'put a script block in' : 'update a script block of'} <span className="mono">{block.file}</span>. Mimir has run its {block.name.includes(' → ') ? 'scripts' : 'script'}, and the lines below are what {block.name.includes(' → ') ? 'they' : 'it'} gave. Nothing is written until you apply it, and Ctrl+Z in the file's editor undoes the change.</p>
            : <p>An AI client connected to Mimir's MCP server asks to write {plural(n, 'file')} of the Assembler project. Nothing is written until you apply {n === 1 ? 'it' : 'them'}, and Ctrl+Z in a file's editor undoes its change.</p>}
          {block && <div className="mcp-block" aria-label="The script block">
            <div><span className="muted">Script block:</span> <span className="mono">{block.name}</span>{block.isNew ? ' (a new block)' : ` (the block on line ${block.line})`}</div>
            <div><span className="muted">It writes:</span> {block.outputs.map(o => `${o.label} (${o.what})`).join(', ')}</div>
            {block.adds.length > 0 && <div><span className="muted">Added to the project's scripts with it:</span> <span className="mono">{block.adds.join(', ')}</span> ({block.adds.length > 1 ? 'copies of templates' : 'a copy of the template'})</div>}
            {block.warnings.length > 0 && <div className="warn-text">{block.warnings[0]}</div>}
            {block.prints.length > 0 && <div className="muted small">The {block.name.includes(' → ') ? 'scripts' : 'script'} printed: {block.prints.slice(-3).join(' · ').slice(0, 400)}</div>}
          </div>}
          {plan.reason && <p className="mcp-reason"><span className="muted">Its reason, in its own words:</span> <q>{plan.reason}</q></p>}
          {plan.shown.map(f => (
            <div key={f.path} className="mcp-file">
              <div className="mcp-sub">{mcpWriteLine(f)}</div>
              <div className="mcp-diff mono" aria-label={`Changes to ${f.path}`}>
                {f.hunks.map((h, i) => <div key={i} className="mcp-hunk">{rows(h.del, h.at, '-')}{rows(h.add, h.at, '+')}</div>)}
              </div>
            </div>
          ))}
          {check && <p className={cx('small', plan.check?.ok ? 'ok-text' : 'warn-text')} id="mcp-write-check">{check}</p>}
          {more > 0 && <p className="muted small" role="status">{plural(more, 'more request')} {more === 1 ? 'is' : 'are'} waiting after this one.</p>}
        </div>
        <div className="modal-foot">
          <span className="grow">{block ? (block.isNew ? 'Put the block in?' : 'Update the block?') : `Write ${n === 1 ? 'this file' : `these ${n} files`}?`}</span>
          <button className="btn" onClick={() => ask.answer(false)} autoFocus>Decline</button>
          <button className="btn primary" onClick={() => ask.answer(true)}>Apply</button>
        </div>
      </div>
    </div>
  );
}

/** Settings → MCP, under its settings: how the server stands as saved, and how a client is set up for it: the command
 *  for Claude Code (and the one that installs Claude Code's `claude`, which the Claude desktop app alone does not
 *  have: the user met "The term 'claude' is not recognized"), the same as JSON for a .mcp.json file and for other
 *  clients, and the key. `on`, `port`: as the dialog has them now (not yet
 *  saved when they differ from the server's) */
export function McpSetup({ on, port }: { on: boolean; port: number }) {
  const status = useMcp(s => s.status);
  const [sure, setSure] = useState(false), [said, setSaid] = useState('');
  useEffect(() => { void refreshMcp(); }, []);
  if (!status) return <p className="muted small">The MCP server is in the desktop app only.</p>;
  const unsaved = on !== status.on || (on && port !== status.port);
  const copy = (text: string, what: string) => void navigator.clipboard.writeText(text).then(() => setSaid(what));
  const short = status.token ? `${status.token.slice(0, 6)}…` : '';
  return (
    <div className="mcp-setup">
      <p className={cx('small', status.error ? 'warn-text' : status.running ? 'ok-text' : 'muted')} role="status" id="mcp-status">
        {status.error ? `Not running: ${status.error}.` : status.running ? <>Running: clients connect at <span className="mono">{status.url}</span>.</> : 'The server is off.'}
        {unsaved && ' Save settings makes it as set here.'}
      </p>
      {status.on && status.token && <>
        <div className="mcp-sub">Connect Claude Code</div>
        <p className="small">Run this once in a terminal; Copy takes it with the whole key. Then <span className="mono">claude</span> starts it, and <span className="mono">claude mcp list</span> says Connected.</p>
        <div className="field-row">
          <code className="mcp-cmd mono" id="mcp-command">{claudeCommand({ url: status.url, token: short })}</code>
          <button type="button" className="btn small" onClick={() => copy(claudeCommand(status), 'Copied the command for Claude Code')}><Icon name="copy" size={13} />Copy</button>
        </div>
        <p className="small">The terminal does not know <span className="mono">claude</span>? The Claude app alone does not install it: run this in PowerShell, then open a new terminal.</p>
        <div className="field-row">
          <code className="mcp-cmd mono" id="mcp-install">{CLAUDE_INSTALL}</code>
          <button type="button" className="btn small" aria-label="Copy the install command" onClick={() => copy(CLAUDE_INSTALL, 'Copied the command that installs Claude Code')}><Icon name="copy" size={13} />Copy</button>
        </div>
        <div className="mcp-sub">A .mcp.json file, and other clients</div>
        <p className="small"><b>Copy as JSON</b>: the server as an <span className="mono">mcpServers</span> entry, for a file named <span className="mono">.mcp.json</span> in the folder you work in (Claude Code and the Claude app's Code sessions there) and for Codex, Cursor and VS Code.</p>
        <div className="field-row">
          <button type="button" className="btn small" onClick={() => copy(mcpJson(status), 'Copied the server as JSON (mcpServers)')}><Icon name="copy" size={13} />Copy as JSON</button>
          <button type="button" className="btn small" onClick={() => copy(status.token, 'Copied the key')}><Icon name="copy" size={13} />Copy the key</button>
          <button type="button" className={cx('btn small', sure && 'danger')} onBlur={() => setSure(false)} title="Another key: every client set up with the old one is refused until it is given the new one"
            onClick={() => { if (!sure) { setSure(true); return; } setSure(false); void window.kr?.mcpNewKey().then(s => { useMcp.getState().set({ status: s }); setSaid('A new key is made: the clients need it'); }); }}>{sure ? 'Click again: the old key stops working' : 'New key'}</button>
        </div>
        {said && <small className="ok-text" role="status" id="mcp-said">{said}</small>}
      </>}
    </div>
  );
}
