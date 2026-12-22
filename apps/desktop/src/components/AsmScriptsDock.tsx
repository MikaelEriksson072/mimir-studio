/* =====================================================================
 * The script blocks of an Assembler project's sources at the foot of the Assembler's file list, over Macros and code
 * (spec 10.7, Skriptblocken i fillistan), as an editor's NPM Scripts are at the foot of VS Code's Explorer: folded, a
 * line with how many there are (and how many are not as their scripts and inputs make them); open, upward over the
 * files, a row a block with how it stands. A click on a row goes to the block's first line in its source; ▶ runs its
 * script and writes its lines anew (Run again, as the lens over the block does); its menu has Edit… and the script.
 * ===================================================================== */
import { useMemo, type MouseEvent } from 'react';
import { scriptBlockScripts, type ScriptBlockState, type ScriptBlockStatus } from '@mimir/core';
import { Icon, type IconName } from '../lib/icons';
import { cx } from '../lib/util';
import { useUi } from '../store/ui';

/** the name of the line at the list's foot */
export const SCRIPTS_DOCK = 'Scripts in the code';

/** how a block stands, in a word or two (the row's name for a screen reader, the chip's) */
export const STATE_WORD: Record<ScriptBlockState, string> = {
  ok: 'up to date', new: 'not run yet', stale: 'to run again', edited: 'changed by hand', broken: 'cannot run', unknown: 'not known',
};
export const STATE_ICON: Record<ScriptBlockState, IconName> = { ok: 'ok', new: 'clock', stale: 'warn', edited: 'pencil', broken: 'err', unknown: 'hint' };
/** the states a run (or the block's dialog) would change: what the folded line counts */
const NEEDS: ReadonlySet<ScriptBlockState> = new Set<ScriptBlockState>(['new', 'stale', 'edited', 'broken']);

export interface AsmScriptsDockProps {
  /** the blocks of the sources and how each stands */
  rows: readonly ScriptBlockStatus[];
  /** the project's main file: its blocks first */
  main: string | null;
  /** the block whose script runs now (`file:line` of its @script) */
  running: string | null;
  onGo: (file: string, line: number) => void;
  onRun: (file: string, line: number) => void;
  /** the row's copy button: a copy of the block, its name asked (AsmCopyBlock) */
  onCopy: (file: string, line: number) => void;
  /** the row's bin: the block deleted, after what refers to its tables is shown and it is asked (AsmDeleteBlock) */
  onDelete: (file: string, line: number) => void;
  /** the row's menu (right-click, or the keyboard's menu key) */
  onMenu: (x: number, y: number, row: ScriptBlockStatus) => void;
  /** a new block where the caret is (Insert block → Script) */
  onNew: () => void;
}

const keyOf = (r: ScriptBlockStatus) => `${r.block.file}:${r.block.line}`;

export function AsmScriptsDock({ rows, main, running, onGo, onRun, onCopy, onDelete, onMenu, onNew }: AsmScriptsDockProps) {
  const open = useUi(s => s.scriptsDock);
  const name = SCRIPTS_DOCK;
  // by file (the main file first, then by path), each file's blocks in the order of their lines
  const groups = useMemo(() => {
    const by = new Map<string, ScriptBlockStatus[]>();
    for (const r of rows) by.set(r.block.file, [...(by.get(r.block.file) ?? []), r]);
    return [...by.entries()].sort(([a], [b]) => (a === main ? -1 : b === main ? 1 : a.localeCompare(b, 'sv'))).map(([file, list]) => ({ file, list: [...list].sort((a, b) => a.block.line - b.block.line) }));
  }, [rows, main]);
  const needs = rows.filter(r => NEEDS.has(r.state)), bad = needs.some(r => r.state === 'broken');
  const many = groups.length > 1;
  const n = `${rows.length} script block${rows.length === 1 ? '' : 's'}`;
  const needsSay = needs.length ? `${needs.length} of them ${needs.length === 1 ? 'is' : 'are'} not as ${needs.length === 1 ? 'its script and inputs make it' : 'their scripts and inputs make them'}` : '';
  const menu = (e: MouseEvent, r: ScriptBlockStatus) => {
    e.preventDefault();
    const t = e.currentTarget.getBoundingClientRect();
    // (the keyboard's menu key: under the row)
    onMenu(e.clientX || t.left + 24, e.clientY || t.bottom, r);
  };
  return (
    <section className={cx('cl-dock asd-dock', open && 'open')} aria-label={name}>
      <div className="cl-dock-head">
        <button className="cl-dock-toggle" aria-expanded={open} aria-label={name} onClick={() => useUi.getState().set({ scriptsDock: !open })}
          title={open ? `Fold ${name} down to this line: the files have the list again` : `Open ${name} upward over the files: the script blocks of the sources (${n}${needsSay ? `; ${needsSay}` : ''}). A click on one goes to it in its source, ▶ runs it`}>
          <Icon name="down" size={13} /><span className="cl-dock-name">{name}</span>
          {!open && needs.length > 0 && <span className={cx('asd-need', bad && 'bad')} aria-label={needsSay}>{needs.length}</span>}
          <span className="lib-n">{rows.length}</span>
        </button>
        {open && <span className="cl-dock-tools">
          <button className="icon-btn" onClick={onNew} aria-label="New script block" title="New script block where the caret is: Insert block → Script, a script of the project or the library with its inputs and outputs"><Icon name="plus" size={14} /></button>
        </span>}
      </div>
      {open && <div className="asd-list" role="list" aria-label="The script blocks">
        {groups.map(g => (
          <div key={g.file} role="group" aria-label={g.file}>
            {many && <div className="asd-file" aria-hidden title={g.file}><Icon name="doc" size={12} /><span>{g.file}</span></div>}
            {g.list.map(r => {
              // (scripts in series: all of them, in the order they run)
              const b = r.block, k = keyOf(r), busy = running === k, script = scriptBlockScripts(b).map(n => n || '(no script)').join(' → ');
              const outs = b.outs.map(o => o.label).join(', ');
              const tip = [`${script} · ${b.file} line ${b.line}: ${r.msg}`, ...b.ins.map(i => `@in  ${i.name} = ${i.value}`), ...b.then.flatMap(x => [`@then ${x.script}`, ...x.takes.map(i => `@in  ${i.name} <- ${i.from}`), ...x.ins.map(i => `@in  ${i.name} = ${i.value}`)]), ...b.outs.map(o => `@out ${o.name} = ${o.label}`), 'A click goes to the block in its source; ▶ runs its script; the two sheets copy it (a name is asked); the bin deletes it (what refers to it is shown first); right-click: Edit…, the script'].join('\n');
              return (
                <div key={k} role="listitem" className={cx('asm-row asd-row', busy && 'busy')} onContextMenu={e => menu(e, r)}>
                  <button type="button" className="asd-go" onClick={() => onGo(b.file, b.line)} aria-label={`${script}, ${b.file} line ${b.line}: ${STATE_WORD[r.state]}`} title={tip}>
                    <Icon name={STATE_ICON[r.state]} size={13} className={cx('asd-state', r.state)} />
                    <span className="asd-name">{script}</span>
                    {outs && <span className="asd-outs">{outs}</span>}
                    <span className="asd-line" aria-hidden>{b.line}</span>
                  </button>
                  <button type="button" className="icon-btn asd-run" disabled={!!running && !busy} onClick={() => onRun(b.file, b.line)} aria-label={`Run the script block ${script} (${b.file} line ${b.line})`}
                    title={busy ? `${script} runs` : `Run ${script} with the block's inputs as the source has them now, and write its lines anew (Run again)${r.state === 'edited' ? ': its lines were changed by hand, so its dialog asks first' : ''}`}>
                    {busy ? <span className="spinner" aria-hidden /> : <Icon name="play" size={12} />}
                  </button>
                  <button type="button" className="icon-btn asd-copy" disabled={!!running} onClick={() => onCopy(b.file, b.line)} aria-label={`Copy the script block ${script} (${b.file} line ${b.line})…`}
                    title={`Copy ${script}: a new block right after this one, with the same script and inputs. It asks for the copy's name`}>
                    <Icon name="copy" size={12} />
                  </button>
                  <button type="button" className="icon-btn asd-del" disabled={busy} onClick={() => onDelete(b.file, b.line)} aria-label={`Delete the script block ${script} (${b.file} line ${b.line})…`}
                    title={`Delete ${script}: the block and the lines it wrote taken out of the source. What refers to its tables is shown first, and it asks`}>
                    <Icon name="trash" size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        ))}
        {!rows.length && <div className="side-hint asd-empty">
          <p><b>No script blocks in the sources yet.</b></p>
          <p>A script block calls a JavaScript or Python script from the source and holds the tables (or code) it gives. <button type="button" className="linkish" onClick={onNew}>Insert block → Script</button> puts one where the caret is.</p>
        </div>}
      </div>}
    </section>
  );
}
