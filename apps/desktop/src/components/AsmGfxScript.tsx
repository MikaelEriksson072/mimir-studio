/* What a block a script can make is asked about, the same in the Inspector (a block of the source: AsmBlockType.tsx) and in
 * Insert block (a block that is not there yet: AsmBlockDialog.tsx), spec 10.7 (Samma val i Insert block och i
 * inspektorn); the Inspector has it for every kind of block, Insert block for graphics. GfxScriptFields is the block's Script (the button that says the script and opens the window it is chosen
 * in, ✕ for none, the script's inputs each a field with how it reads under it, and the scripts that go on with what it
 * made, in series: Then, Before, Remove, Then another), and CountStepper how many sprites or chars it has (−, a number,
 * +). They draw and ask; what a choice does is the caller's: the Inspector changes the source and runs the script, Insert
 * block keeps it for the block it is about to write and runs the script for its preview. */
import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { isBlockGfx, madeOutType, madeWords, type AsmMadeKind, type BlockInputInfo } from '@mimir/core';
import type { AsmScriptIn } from '../store/asmlink';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { InputChoice } from './InputChoice';
import { ScriptPickButton, ScriptPicker } from './ScriptPicker';
import { codeWord, type ScriptPick } from '../lib/scriptpick';
import { stepColor, typeTone } from '../lib/kindcolor';

/** a step's colour, for its frame (--gfs) */
export const hue = (k: number): CSSProperties => ({ '--gfs': stepColor(k) }) as CSSProperties;
/** the colour of the step an input takes from (--gfs-from) */
export const hueFrom = (k: number): CSSProperties => ({ '--gfs-from': stepColor(k) }) as CSSProperties;

/** a step's heading: its number (or +), what it is (Script, Then) and what it does. Here, in Insert block and in a
 *  script block's own dialog (AsmScriptBlock.tsx) */
export function StepHead({ num, title, does, tip }: { num: ReactNode; title: string; does: ReactNode; tip?: string }) {
  return (
    <div className="gfs-head"><span className="gfs-num" aria-hidden="true">{num}</span><span className="gfs-title">{title}</span>{' '}
      <span className="gfs-does" title={tip}>{does}</span></div>
  );
}

/** what goes from the step `k` to the next: a line from its colour to the next one's, and what goes along it (`add`:
 *  to the step that is not there yet) */
export function StepLink({ k, add, children }: { k: number; add?: boolean; children: ReactNode }) {
  return <div className={cx('gfs-link', add && 'gfs-link-add')} style={{ '--gfs-a': stepColor(k), '--gfs-b': stepColor(k + 1) } as CSSProperties} aria-hidden="true"><i /><span>{children}</span></div>;
}

/** an input's or an output's type, in the colour of what it is */
export const TypeWord = ({ type }: { type: string }) => <span className={cx('gfs-type', typeTone(type) && `t-${typeTone(type)}`)}>{type}</span>;

/** an input of a block's script as its field shows it, from how the block reads it (scriptBlockPrepare's rows) */
export const scriptInRow = (i: BlockInputInfo): AsmScriptIn => ({
  name: i.name, type: i.type, comment: i.comment, text: i.text, given: i.given, ...(i.shown != null ? { shown: i.shown } : {}), ...(i.calc != null ? { calc: i.calc } : {}), ...(i.problem ? { problem: i.problem } : {}),
  ...(i.takes ? { takes: { from: i.takes.from, script: i.takes.script, ...(i.takes.input ? { input: true } : {}) } } : {}),
  ...(i.choices ? { choices: i.choices, own: i.own ?? '', ...(i.choice != null ? { choice: i.choice } : {}) } : {}),
});

/** a script of the block as its button says it: its name (`text`: what the button calls it, when that is not its
 *  name: a template by its title), the row of the window it is (null: none of them), its language, whether there is
 *  such a script, and its inputs */
export interface GfxScriptStep { script: string; text?: string; key: string | null; known: boolean; lang: string | null; ins: readonly AsmScriptIn[] }

export interface GfxScriptFieldsProps {
  gfx: AsmMadeKind;
  /** the assembler's comment mark, for what a script declares */
  cm: string;
  /** a script runs: nothing can be changed meanwhile */
  busy?: boolean;
  /** the rows of the window: the scripts and templates that make the block's graphics, and those that can go on with
   *  what a script before them made */
  first: readonly ScriptPick[];
  movers: readonly ScriptPick[];
  /** the block's script (null: none) and the scripts after it, in series */
  script: GfxScriptStep | null;
  then: readonly GfxScriptStep[];
  /** the series cannot be changed now (the block is broken) */
  stuck?: boolean;
  /** a value goes as it is typed (Insert block: its preview follows); else with Enter or when the field is left (the
   *  Inspector: the script runs with it) */
  typing?: boolean;
  /** Enter in a field that goes as it is typed */
  onEnter?: () => void;
  onScript: (row: ScriptPick) => void;
  onNoScript: () => void;
  onNew: (code: 'js' | 'py') => void;
  /** a script chosen for the series: after the last one, (`step`, from 1) in place of that one, or (`insert`) before it */
  onThen: (row: ScriptPick, step?: number, insert?: boolean) => void;
  onThenRemove: (step: number) => void;
  /** an input given a value (`step`: which script's, 0 the first) */
  onInput: (step: number, name: string, value: string) => void;
  /** under the script's button: how the block stands and its buttons (the Inspector), what the script does (Insert block) */
  status?: ReactNode;
  /** more buttons of a step of the series (`k` from 0), before Before */
  stepButtons?: (k: number) => ReactNode;
  /** said when the block has no script */
  none?: ReactNode;
  /** after the scripts: the frames and what is said last */
  children?: ReactNode;
}

type Picking = { what: 'first' | 'more' } | { what: 'step' | 'between'; k: number };

export function GfxScriptFields(p: GfxScriptFieldsProps) {
  const { gfx, cm, script: sb, then } = p, g = madeWords(gfx), busy = !!p.busy;
  // (what a script that goes on with them does, and how a script says that it makes them)
  const such = isBlockGfx(gfx) ? ' (turns them round, flips them, dissolves them)' : '', declares = isBlockGfx(gfx) ? `@out frames: ${madeOutType(gfx)}` : `@out data: ${madeOutType(gfx)}`;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // (the window a script is chosen in, and what it is open for: the block's script, another after the last (`more`),
  // the one at `k` of the series in place of it (`step`), or one put before that one (`between`))
  const [picking, setPicking] = useState<Picking | null>(null);
  // (what is typed goes when the block's inputs or its scripts change)
  const insKey = sb && !p.typing ? JSON.stringify([sb.script, sb.ins.map(i => [i.name, i.text, i.given]), then.map(x => [x.script, x.ins.map(i => [i.name, i.text, i.given])])]) : '';
  useEffect(() => setDrafts({}), [insKey]);
  const anyMover = p.movers.length > 0;
  const commit = (step: number, name: string, given: boolean, text: string) => {
    const k = `${step}:${name}`, v = drafts[k];
    if (v == null) return;
    setDrafts(d => { const n = { ...d }; delete n[k]; return n; });
    if (v.trim() !== (given ? text : '').trim()) p.onInput(step, name, v);
  };
  /** a script's inputs, each a field; one that takes what a script before it gave says so in place of its field */
  /** the step a script's input takes from: the last one before `step` that is the script it names (the one before it, when none is) */
  const fromStep = (step: number, script: string) => { const names = [sb?.script ?? '', ...then.map(x => x.script)]; for (let k = step - 1; k >= 0; k--) if (names[k] === script) return k; return Math.max(0, step - 1); };
  const inputs = (list: readonly AsmScriptIn[], step: number, whose: string) => list.length > 0 && (
    <div className="insp-asm-script-ins" role="group" aria-label={step ? `The inputs of ${whose}` : 'The script\'s inputs'}>
      {list.map(i => {
        const k = `${step}:${i.name}`, label = step ? `Input ${i.name} of ${whose}` : `Input ${i.name}`, tip = `${i.type}${i.comment ? `: ${i.comment}` : ''}`;
        const name = <span className="mono" title={`${i.type}${i.comment ? ` · ${i.comment}` : ''}`}>{i.name}{i.type ? <> <TypeWord type={i.type} /></> : null}</span>;
        const now = i.given ? i.text : '';
        return (
          <div key={i.name} className="insp-asm-in">
            {i.takes ? <div className="field">{name}
              <span className="insp-asm-takes mono" style={hueFrom(fromStep(step, i.takes.script))} aria-label={`${label} takes`} title={`It takes what the script ${i.takes.script || 'before it'} ${i.takes.input ? `was given as its input ${i.takes.from}` : `gives as its output ${i.takes.from}`}`}>← {i.takes.from}{i.takes.script ? <span className="muted"> of {i.takes.script}</span> : null}</span>
            </div> : <label className="field">{name}
              {/* (keyed by what the block has: a value typed after Another value… and run is shown in the list again) */}
              <InputChoice key={p.typing ? 'typed' : now} choices={i.choices} value={now} chosen={i.given ? i.choice : null} own={i.own ?? ''} label={label} disabled={busy} bad={!!i.problem}
                title={`${tip}. ${p.typing ? 'The first line is the script\'s own value' : 'A value chosen runs the script with it; the first line is the script\'s own value'}, Another value… gives a field to type one in`}
                onPick={v => { if (p.typing || v.trim() !== now.trim()) p.onInput(step, i.name, v); }}>
                <input className={cx('mono', i.problem && 'bad')} aria-label={label} spellCheck={false} disabled={busy} value={p.typing ? now : drafts[k] ?? now} placeholder={i.given ? '' : i.text}
                  title={`${tip}. A number, a name of the program or arithmetic; a table of the source by its label. ${p.typing ? 'Empty' : 'Enter runs the script with it; empty'}: the script's own value`}
                  onChange={e => { const v = e.target.value; if (p.typing) p.onInput(step, i.name, v); else setDrafts(d => ({ ...d, [k]: v })); }} onBlur={() => { if (!p.typing) commit(step, i.name, i.given, i.text); }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { e.preventDefault(); if (p.typing) p.onEnter?.(); else commit(step, i.name, i.given, i.text); }
                    else if (e.key === 'Escape' && !p.typing && drafts[k] != null) { e.stopPropagation(); setDrafts(d => { const n = { ...d }; delete n[k]; return n; }); }
                  }} />
              </InputChoice>
            </label>}
            <p className={cx('small', i.problem ? 'warn-text' : 'muted')} aria-label={`${label} reads`}>{i.problem ?? (i.takes ? <>{i.takes.input ? 'as that script was given it' : 'what that script gives'}{i.comment ? ` · ${i.comment}` : ''}</>
              : <>{i.shown != null ? <span className="mono gfs-val">{i.calc != null && i.calc !== i.shown ? `= ${i.calc} (${i.shown})` : i.shown}</span> : null}{!i.given ? ' · the script\'s own value' : ''}{i.comment ? ` · ${i.comment}` : ''}</>)}</p>
          </div>
        );
      })}
    </div>
  );
  /** the window a script is chosen in, as it is open now: its name, what the script chosen is for, its rows, the row
   *  chosen now and what a row chosen asks for */
  const pickerNow = (): { title: string; hint: ReactNode; items: readonly ScriptPick[]; current: string | null; pick: (row: ScriptPick) => void; fresh?: boolean } | null => {
    if (!picking) return null;
    if (picking.what === 'first') return {
      title: 'Script', hint: <>A script that makes the block's {g.many}: its lines in the source are then what the script gives, as many as it gives.</>, current: sb?.key ?? null, fresh: true,
      items: p.first, pick: row => { if (!sb || row.key !== sb.key) p.onScript(row); },
    };
    if (!sb) return null;
    if (picking.what === 'more') {
      const last = then.length ? then[then.length - 1].script : sb.script;
      return { title: 'Then another', hint: <>Another script after {last}, in series: it takes the {g.many} that one made and goes on with them{such}. The block's lines are then what the last script gives.</>, current: null, items: p.movers, pick: row => p.onThen(row) };
    }
    if (!('k' in picking)) return null;
    const k = picking.k, st = then[k];
    if (!st) return null;
    const prev = k ? then[k - 1].script : sb.script;
    if (picking.what === 'step') return { title: `Then ${k + 2}`, hint: <>The script that goes on with what {prev} made: it takes that in and gives the block's {g.many}{k === then.length - 1 ? '' : ' to the next'}.</>, current: st.key, items: p.movers, pick: row => { if (row.key !== st.key) p.onThen(row, k + 1); } };
    return { title: `A script between ${prev} and ${st.script}`, hint: <>A script put into the series here: it takes the {g.many} {prev} made and goes on with them, and {st.script} then goes on with what it gives.</>, current: null, items: p.movers, pick: row => p.onThen(row, k + 1, true) };
  };
  const picker = pickerNow();
  const last = then.length ? then[then.length - 1].script : sb?.script ?? '';
  return (
    <div className={cx('insp-asm-script gfs', !sb && 'gfs-off')}>
      <div className="gfs-step" style={hue(0)}>
        <StepHead num={1} title="Script" tip={sb ? `It makes the block's ${g.many}` : undefined} does={sb ? `makes the ${g.many}` : 'none'} />
        <div className="gfs-body">
          <div className="field">
            <div className="spk-line">
              <ScriptPickButton label="Script" value={sb?.script ?? ''} disabled={busy} text={!sb ? 'No script' : sb.known ? sb.text ?? sb.script : `${sb.script || '(no name)'} (no such script)`} sub={sb ? sb.lang : null} bad={!!sb && !sb.known}
                title={`A script that makes the block's ${g.many}: its lines in the source are then what the script gives, as many as it gives. The window it opens has your scripts and the templates`} onOpen={() => setPicking({ what: 'first' })} />
              {sb && <button type="button" className="btn small" aria-label="No script" disabled={busy} title="No script: the script is taken away and the block keeps its lines as they are" onClick={p.onNoScript}><Icon name="x" size={12} /></button>}
            </div>
          </div>
          {!sb && p.none}
          {sb && p.status}
          {sb && inputs(sb.ins, 0, sb.script)}
        </div>
      </div>
      {picker && <ScriptPicker title={picker.title} hint={picker.hint} items={picker.items} current={picker.current} onClose={() => setPicking(null)} onPick={row => { setPicking(null); picker.pick(row); }}
        noOwn={<>No script of the project or the library {picker.fresh ? `makes ${g.many} yet: one says so with ` : `takes ${g.many} in and makes them yet: one says so with an input of them and `}<span className="mono">{cm} {declares}</span>. {p.first.some(r => r.from === 'template') || isBlockGfx(gfx) ? 'The tab Templates has ready ones' : 'No template does'}{!picker.fresh ? '' : isBlockGfx(gfx) ? ', and New script below starts an empty one' : `, and New script below starts one that has the block's ${g.many}`}.</>}
        actions={picker.fresh ? (['js', 'py'] as const).map(code => ({ label: `New script · ${codeWord(code)}`, title: `A new script to start from, in ${codeWord(code)}: it goes in the project's scripts, to write as you like`, onClick: () => { setPicking(null); p.onNew(code); } })) : undefined} />}
      {sb && <>
        {/* the scripts after it, in series: each goes on with what the ones before it made */}
        {then.map((st, k) => {
          const prev = k ? then[k - 1].script : sb.script;
          return (<Fragment key={k}>
            <StepLink k={k}>its {g.many} go on to</StepLink>
            <div className="gfs-step insp-asm-then" style={hue(k + 1)} role="group" aria-label={`Step ${k + 2} of the series`}>
              <StepHead num={k + 2} title="Then" tip={`It goes on with what ${prev} made`} does={`goes on with what ${prev} made`} />
              <div className="gfs-body">
                <div className="field">
                  <ScriptPickButton label={`Then ${k + 2}`} value={st.script} disabled={busy} text={st.known ? st.text ?? st.script : `${st.script || '(no name)'} (no such script)`} sub={st.known ? st.lang : null} bad={!st.known}
                    title={`The script that goes on with what ${prev} made: it takes that in and gives the block's ${g.many}${k === then.length - 1 ? '' : ' to the next'}`} onOpen={() => setPicking({ what: 'step', k })} />
                </div>
                <div className="insp-asm-script-btns">
                  {p.stepButtons?.(k)}
                  <button type="button" className="btn small" disabled={busy || !!p.stuck || !anyMover} aria-label={`Put a script before step ${k + 2}`} aria-haspopup="dialog" title={`Put a script into the series between ${prev} and ${st.script}: it goes on with the ${g.many} ${prev} made, and ${st.script} with what it gives`} onClick={() => setPicking({ what: 'between', k })}><Icon name="plus" size={12} />Before</button>
                  <button type="button" className="btn small" disabled={busy} aria-label={`Take step ${k + 2} out of the series`} title={`Take ${st.script} out of the series: the scripts after it go on with what the ones before it made`} onClick={() => p.onThenRemove(k + 1)}><Icon name="x" size={12} />Remove</button>
                </div>
                {inputs(st.ins, k + 1, st.script)}
              </div>
            </div>
          </Fragment>);
        })}
        <StepLink k={then.length} add>and then</StepLink>
        <div className="gfs-step gfs-add insp-asm-then-add" style={hue(then.length + 1)}>
          <StepHead num="+" title="Then" does={anyMover ? `another script after ${last}` : `no script takes ${g.many} in yet`} />
          <div className="gfs-body">
            <div className="field">
              <ScriptPickButton label="Then another" value="" disabled={busy || !!p.stuck || !anyMover} text={anyMover ? 'Another script goes on with them…' : `No script takes ${g.many} in yet`}
                title={`Another script after ${last}, in series: it takes the ${g.many} that one made and goes on with them${such}. The block's lines are then what the last script gives`} onOpen={() => setPicking({ what: 'more' })} />
            </div>
          </div>
        </div>
      </>}
      {p.children}
    </div>
  );
}

/** How many sprites or chars a block has: −, the number (typed: Enter gives it, ↑ and ↓ one more and less) and +, with
 *  what is said after them (the block's addresses). `off`: it cannot be changed (why is the caller's to say); `live`: a
 *  number typed is asked for as it is typed (Insert block: nothing is changed by it yet). */
export function CountStepper({ label, one, n, max, off, live, onAsk, after }: { label: string; one: string; n: number; max: number; off?: boolean; live?: boolean; onAsk: (n: number) => void; after?: ReactNode }) {
  const [draft, setDraft] = useState<string | null>(null);
  // (a number typed is dropped when the count changes)
  useEffect(() => setDraft(null), [n]);
  const ask = (v: number) => { if (Number.isInteger(v) && v >= 1 && v <= max && v !== n) onAsk(v); };
  const typed = () => { if (draft != null) { const v = Number(draft.trim()); setDraft(null); ask(v); } };
  return (
    <div className="field"><span>{label}</span>
      <div className="insp-asm-count-row" role="group" aria-label={`${label} in the block`}>
        <button type="button" className="btn small" aria-label={`One ${one} less`} title={`Take the last ${one} away`} disabled={off || n <= 1} onClick={() => ask(n - 1)}>−</button>
        <input className="mono" aria-label={label} inputMode="numeric" disabled={off} value={draft ?? String(n)} title={live ? `1 to ${max}` : `1 to ${max}: Enter gives the block as many`}
          onChange={e => { const t = e.target.value.replace(/[^0-9]/g, ''); setDraft(t); if (live) ask(Number(t)); }} onBlur={typed}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); typed(); } else if (e.key === 'Escape' && draft != null) { e.stopPropagation(); setDraft(null); } else if (e.key === 'ArrowUp') { e.preventDefault(); ask(n + 1); } else if (e.key === 'ArrowDown') { e.preventDefault(); ask(n - 1); } }} />
        <button type="button" className="btn small" aria-label={`One ${one} more`} title={`Put an empty ${one} after the last`} disabled={off || n >= max} onClick={() => ask(n + 1)}>+</button>
        {after}
      </div>
    </div>
  );
}
