/* The Inspector's Type in an Assembler project (spec 10.7), as in the re-assembler: the type of the block at the caret,
 * given in the sources. The lines it applies to are the Assembler's (asmlink's blockTarget: a mark's, the lines
 * selected, or the data around the caret); a type changes their mark's word, takes the mark away (code) or puts one
 * around them, in the editor (AssemblerView's setBlockType). The types are the re-assembler's Mark as, by its names:
 * text in each encoding, which the mark then says. Shown when those lines' bytes are the Inspector's block's. A sprite
 * or charset block's count is under it (AsmBlockCountRow): − takes its last sprite or char away, + puts an empty one
 * after its last, or a number typed (AssemblerView's setBlockCount, core asmBlockCountEdits). A block of graphics
 * (sprites, a charset, a bitmap, a screen) has its Script under them (AsmBlockScriptRow): a script that makes its
 * graphics, its inputs, and Run (AssemblerView's gfxScriptDo, core asm-gfx-scripts.ts), with the scripts that go on with
 * what it made under it, in series (Then: spec 10.7, Skript i serie); and its frames played
 * (AsmFramePlayer), scripted or not. Data or a table has Colours (AsmColoursRow): its bytes made the C64's colours by
 * its mark's word `colours`, or by the type of the output of the script that writes it (AssemblerView's
 * setBlockColours); a block of colours has its frames played as raster bars, a colour wash and a row each frame
 * (AsmColourPlayer). */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ASM_TYPE_CHOICES, BLOCK_GFX, asmLineSpans, asmTypeChoiceOf, h4, type Addr, type AsmTypeTarget, type ScriptLang } from '@mimir/core';
import { useAsmLink, type AsmBlockScript, type AsmScriptDo, type AsmScriptIn } from '../store/asmlink';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { STATE_ICON, STATE_WORD } from './AsmScriptsDock';
import { AsmFramePlayer } from './AsmFramePlayer';
import { InputChoice } from './InputChoice';
import { ColorFramesPreview } from './AsmColorTable';
import type { GfxColors } from '../lib/gfxview';
import { asmColourFrames } from '../lib/asmgfx';

export function AsmBlockType({ blk, look, lang }: { blk: { start: Addr; end: Addr }; look: { mc: boolean; colors: GfxColors }; lang: ScriptLang }) {
  const t = useAsmLink(s => s.blockTarget), check = useAsmLink(s => s.check), bs = useAsmLink(s => s.blockScript);
  // the bytes the lines write: the block's (else the caret is elsewhere)
  const span = useMemo(() => {
    if (!t || !check) return null;
    const m = asmLineSpans(check).get(t.file);
    let start = Infinity, end = -1;
    for (let l = t.from; l <= t.to; l++) { const s = m?.get(l); if (s) { if (s.start < start) start = s.start; if (s.end > end) end = s.end; } }
    return end > start ? { start, end } : null;
  }, [t, check]);
  if (!t || !span || span.start >= blk.end || span.end <= blk.start) {
    return <p className="muted small insp-asm-hint">Put the caret on the block's lines in the Assembler (or select them) to give them a type.</p>;
  }
  const cm = lang === '64tass' ? ';' : '//', now = asmTypeChoiceOf(t.kind, t.enc);
  const lines = t.from === t.to ? `line ${t.from}` : `lines ${t.from}–${t.to}`;
  // (a block a script makes: its lines are the script's, its mark with them)
  const made = !!bs?.sb && bs.file === t.file && bs.markLine === t.markLine;
  // (as it is called: its script, or its scripts in the order they run)
  const by = made ? [bs!.sb!.script, ...bs!.sb!.then.map(x => x.script)] : [], byWord = `the script${by.length > 1 ? 's' : ''} ${by.join(' → ')}`;
  return (
    <div className="insp-asm-type">
      <label className="field"><span>Type</span>
        <select aria-label="Type" value={now.id} disabled={made} title={made ? `${byWord[0].toUpperCase()}${byWord.slice(1)} ${by.length > 1 ? 'write' : 'writes'} the block's lines, its mark too: take the script away (Script → No script) to give it another type` : undefined} onChange={e => { const c = ASM_TYPE_CHOICES.find(x => x.id === e.target.value); if (c) useAsmLink.getState().request('blockType', { markKind: c.kind, ...(c.enc ? { markEnc: c.enc } : {}) }); }}>
          {/* (a mark Mark as has no choice for: a lo/hi table the analysis found) */}
          {!ASM_TYPE_CHOICES.some(c => c.id === now.id) && <option value={now.id}>{now.label}</option>}
          {ASM_TYPE_CHOICES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      <p className="muted small">{made ? <>{t.file} {lines}, marked on line {t.markLine}: {byWord} {by.length > 1 ? 'write' : 'writes'} them.</> : t.markLine != null
        ? <>{t.file} {lines}, marked on line {t.markLine}: another type changes the mark's word, Code takes the mark away.</>
        : <>{t.file} {lines}: a type puts <span className="mono">{cm} @block …</span> and <span className="mono">{cm} @end</span> around them.</>}</p>
      {(t.kind === 'table' || t.kind === 'data') && t.markLine != null && <AsmColoursRow t={t} />}
      <AsmBlockCountRow t={t} made={made ? by.join(' → ') : null} />
      <AsmBlockScriptRow t={t} lang={lang} span={span} look={look} />
      {t.colours && (t.kind === 'table' || t.kind === 'data') && <AsmColourPlayer t={t} />}
    </div>
  );
}

/**
 * The Inspector's Colours of a data or table block (spec 10.7, Färgtabeller → Spelaren i Inspektorn): ticked, its bytes
 * are the C64's colours, drawn as colours in the editor and played here. A mark of the source's own gets the word
 * `colours` (or loses it); a block a script writes gets it from the type of the script's output that writes it, which
 * Colours changes in the project's script (`byte[] colours`, or `table` again), and the script's blocks run again.
 */
function AsmColoursRow({ t }: { t: AsmTypeTarget }) {
  const c = useAsmLink(s => s.blockColours);
  if (!c || c.file !== t.file || c.markLine !== t.markLine) return null;
  const on = !!t.colours, m = c.made, mono = (x: string) => <span className="mono">{x}</span>;
  const can = !m || (m.out != null && m.mine && m.colours != null);
  let say: ReactNode;
  if (!m) say = on ? <>Its mark says {mono(t.colours?.row ? `colours=${t.colours.row}` : 'colours')}: the bytes are drawn as colours in the editor and played below. Untick it to take the word off.</>
    : <>Tick it when the bytes are the C64's colours: the mark gets the word {mono('colours')}, and they are drawn as colours in the editor and played here.</>;
  else if (!m.out) say = <>The script {m.script} writes the block, but none of its outputs has this table's label: Edit… over the block.</>;
  else if (!m.mine) say = <>The library's script {m.script} writes the block: give its output {mono(m.out)} the type {mono('byte[] colours')} there, or in a copy of it in the project.</>;
  else if (m.colours != null && m.colours !== on) say = <>The script {m.script} gives {mono(m.out)} as {m.colours ? 'colours' : 'a table'} now, its block not yet: {m.colours ? 'tick' : 'untick'} it to run its blocks again.</>;
  else say = on ? <>The script {m.script} gives {mono(m.out)} as {mono('byte[] colours')}. Untick it to make it a table in the script again; its blocks run again with it.</>
    : <>The script {m.script} gives {mono(m.out)} as a table. Tick it to make it {mono('byte[] colours')} in the project's script: its blocks run again with it, drawn as colours in the editor and played here.</>;
  return (
    <div className="insp-asm-colours-row">
      <label className="check"><input type="checkbox" aria-label="Colours" checked={on} disabled={!can} onChange={e => useAsmLink.getState().request('blockColours', { colours: e.target.checked })} /><span>Colours</span></label>
      <p className="muted small" aria-label="What Colours does">{say}</p>
    </div>
  );
}

/**
 * The Inspector's player of a block of colours (spec 10.7, Färgtabeller → Spelaren i Inspektorn): its bytes as the last
 * check has them, in frames as the editor draws them (rows of as many as the mark says, `colours=14`, else a row each
 * line), played as the dialog plays them: raster bars, a colour wash and every frame as a row. The colour is the low
 * nibble, or the high one when every low nibble is 0. A script's new frames play as soon as it has run.
 */
function AsmColourPlayer({ t }: { t: AsmTypeTarget }) {
  const check = useAsmLink(s => s.check);
  const frames = useMemo(() => {
    if (!check || !t.colours) return [];
    const spans = asmLineSpans(check).get(t.file), mem = check.asm.mem;
    const lines: number[][] = [];
    for (let l = t.from; l <= t.to; l++) { const s = spans?.get(l); if (s && s.end > s.start) lines.push([...mem.subarray(s.start, s.end)]); }
    return asmColourFrames(lines, t.colours.row);
  }, [check, t]);
  if (!frames.length) return null;
  const n = frames.length, size = frames[0].length, row = t.colours?.row;
  return (
    <div className="insp-asm-colours">
      <div className="sec-sub">Played</div>
      <ColorFramesPreview frames={frames} label="The colours played" compact />
      <p className="muted small" aria-label="What the colours are">{n > 1 ? `${n} ${row ? 'frames' : 'rows'} of ${size} colour${size === 1 ? '' : 's'}` : `${size} colour${size === 1 ? '' : 's'}`}{row ? `, ${row} a frame (colours=${row})` : ', a row each line'}: as the program has them now.</p>
    </div>
  );
}

/** what a script that makes graphics declares, as the Inspector's Script says it to one who has none yet */
const OUT_TYPE: Record<string, string> = { sprite: 'sprite[]', char: 'char[]', bitmap: 'bitmap', screen: 'screen' };

/**
 * The Inspector's Script of a block of graphics (spec 10.7, Grafik ur ett skript): the script that makes its graphics,
 * chosen from those of the project and the library that make graphics of its kind, or a new one to start from. With
 * one: how the block stands, ▶ Run, Edit… (the script block's dialog), and the script's inputs, each a field: a value
 * typed (Enter) runs the script with it, and the block's lines grow or shrink with what it makes.
 */
function AsmBlockScriptRow({ t, lang, span, look }: { t: AsmTypeTarget; lang: ScriptLang; span: { start: Addr; end: Addr }; look: { mc: boolean; colors: GfxColors } }) {
  const b = useAsmLink(s => s.blockScript);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // (the script of the series a script is being put before: the list of scripts shown above it)
  const [between, setBetween] = useState<number | null>(null);
  const mine = !!b && b.file === t.file && b.markLine === t.markLine;
  const sb = mine ? b!.sb : null;
  // (what is typed goes when the block's inputs or its scripts change)
  const insKey = sb ? JSON.stringify([sb.script, sb.ins.map(i => [i.name, i.text, i.given]), sb.then.map(x => [x.script, x.ins.map(i => [i.name, i.text, i.given])])]) : '';
  useEffect(() => setDrafts({}), [insKey]);
  if (!mine || !b) return null;
  const g = BLOCK_GFX[b.gfx], cm = lang === '64tass' ? ';' : '//', ask = (d: AsmScriptDo) => useAsmLink.getState().request('blockScript', { scriptDo: d });
  const listed = new Set(b.choices.map(c => c.name)), project = b.choices.filter(c => c.from === 'project'), library = b.choices.filter(c => c.from === 'library');
  const word = (c: 'js' | 'py') => (c === 'py' ? 'Python' : 'JavaScript');
  // (`step`: which of the block's scripts the input is of, 0 the first; what is typed is kept by both)
  const commit = (step: number, name: string, given: boolean, text: string) => {
    const k = `${step}:${name}`, v = drafts[k];
    if (v == null) return;
    setDrafts(d => { const n = { ...d }; delete n[k]; return n; });
    if (v.trim() !== (given ? text : '').trim()) ask({ do: 'input', name, value: v, ...(step ? { step } : {}) });
  };
  /** a script's inputs, each a field; one that takes what a script before it gave says so in place of its field */
  const inputs = (list: readonly AsmScriptIn[], step: number, whose: string) => list.length > 0 && (
    <div className="insp-asm-script-ins" role="group" aria-label={step ? `The inputs of ${whose}` : 'The script\'s inputs'}>
      {list.map(i => {
        const k = `${step}:${i.name}`, label = step ? `Input ${i.name} of ${whose}` : `Input ${i.name}`;
        return (
          <div key={i.name} className="insp-asm-in">
            {i.takes ? <div className="field"><span className="mono" title={`${i.type}${i.comment ? ` · ${i.comment}` : ''}`}>{i.name}</span>
              <span className="insp-asm-takes mono" aria-label={`${label} takes`} title={`It takes what the script ${i.takes.script || 'before it'} ${i.takes.input ? `was given as its input ${i.takes.from}` : `gives as its output ${i.takes.from}`}. Edit… gives it something else, or a value of its own`}>← {i.takes.from}{i.takes.script ? <span className="muted"> of {i.takes.script}</span> : null}</span>
            </div> : <label className="field"><span className="mono" title={`${i.type}${i.comment ? ` · ${i.comment}` : ''}`}>{i.name}</span>
              {/* (keyed by what the block has: a value typed after Another value… and run is shown in the list again) */}
              <InputChoice key={i.given ? i.text : ''} choices={i.choices} value={i.given ? i.text : ''} chosen={i.given ? i.choice : null} own={i.own ?? ''} label={label} disabled={b!.busy} bad={!!i.problem}
                title={`${i.type}${i.comment ? `: ${i.comment}` : ''}. A value chosen runs the script with it; the first line is the script's own value, Another value… gives a field to type one in`}
                onPick={v => { if (v.trim() !== (i.given ? i.text : '').trim()) ask({ do: 'input', name: i.name, value: v, ...(step ? { step } : {}) }); }}>
                <input className={cx('mono', i.problem && 'bad')} aria-label={label} spellCheck={false} disabled={b!.busy} value={drafts[k] ?? (i.given ? i.text : '')} placeholder={i.given ? '' : i.text}
                  title={`${i.type}${i.comment ? `: ${i.comment}` : ''}. A number, a name of the program or arithmetic; a table of the source by its label. Enter runs the script with it; empty: the script's own value`}
                  onChange={e => { const v = e.target.value; setDrafts(d => ({ ...d, [k]: v })); }} onBlur={() => commit(step, i.name, i.given, i.text)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(step, i.name, i.given, i.text); } else if (e.key === 'Escape') setDrafts(d => { const n = { ...d }; delete n[k]; return n; }); }} />
              </InputChoice>
            </label>}
            <p className={cx('small', i.problem ? 'warn-text' : 'muted')} aria-label={`${label} reads`}>{i.problem ?? (i.takes ? <>{i.takes.input ? 'as that script was given it' : 'what that script gives'}{i.comment ? ` · ${i.comment}` : ''}</>
              : <>{i.shown != null ? <span className="mono">{i.calc != null && i.calc !== i.shown ? `= ${i.calc} (${i.shown})` : i.shown}</span> : null}{!i.given ? ' · the script\'s own value' : ''}{i.comment ? ` · ${i.comment}` : ''}</>)}</p>
          </div>
        );
      })}
    </div>
  );
  /** the scripts that can go on with what the ones before made, as a list's choices: those of the project and the
   *  library, and the templates (a copy is added to the project) */
  const moverGroups = (b: AsmBlockScript) => {
    const mp = b.movers.filter(c => c.from === 'project'), ml = b.movers.filter(c => c.from === 'library');
    return <>
      {mp.length > 0 && <optgroup label="The project's scripts">{mp.map(c => <option key={c.name} value={c.name}>{c.name} · {word(c.code)}</option>)}</optgroup>}
      {ml.length > 0 && <optgroup label="The library's scripts">{ml.map(c => <option key={c.name} value={c.name}>{c.name} · {word(c.code)}</option>)}</optgroup>}
      {(['js', 'py'] as const).map(code => { const ts = b.moverStarters.filter(x => x.code === code); return ts.length > 0 && <optgroup key={code} label={`Templates to start from · ${word(code)}`}>{ts.map(x => <option key={x.name} value={`+tpl:${code}:${x.name}`}>{x.title} · {word(code)}</option>)}</optgroup>; })}
    </>;
  };
  /** a choice of such a list asked for: after the last script, (`step`) in place of that one, or (`insert`) before
   *  that one, between it and the script before it */
  const then = (v: string, step?: number, insert = false) => {
    const at = step == null ? {} : { step, ...(insert ? { insert } : {}) };
    if (v.startsWith('+tpl:')) { const [code, name] = v.slice(5).split(':'); ask({ do: 'thenTemplate', name, code: code as 'js' | 'py', ...at }); }
    else if (v) ask({ do: 'then', script: v, ...at });
  };
  return (
    <div className="insp-asm-script">
      <label className="field"><span>Script</span>
        <select aria-label="Script" value={sb?.script ?? ''} disabled={b.busy} title={`A script that makes the block's ${g.many}: its lines in the source are then what the script gives, as many as it gives`} onChange={e => {
          const v = e.target.value;
          if (v === '') { if (sb) ask({ do: 'remove' }); }
          else if (v === '+js' || v === '+py') ask({ do: 'new', code: v.slice(1) as 'js' | 'py' });
          else if (v.startsWith('+tpl:')) { const [code, name] = v.slice(5).split(':'); ask({ do: 'template', name, code: code as 'js' | 'py' }); }
          else ask({ do: sb ? 'switch' : 'add', script: v });
        }}>
          <option value="">{sb ? 'No script (keep its lines as they are)' : 'No script'}</option>
          {sb && !listed.has(sb.script) && <option value={sb.script}>{sb.script || '(no name)'} (no such script)</option>}
          {project.length > 0 && <optgroup label="The project's scripts">{project.map(c => <option key={c.name} value={c.name}>{c.name} · {word(c.code)}</option>)}</optgroup>}
          {library.length > 0 && <optgroup label="The library's scripts">{library.map(c => <option key={c.name} value={c.name}>{c.name} · {word(c.code)}</option>)}</optgroup>}
          <optgroup label="A new script to start from"><option value="+js">New script · JavaScript</option><option value="+py">New script · Python</option></optgroup>
          {(['js', 'py'] as const).map(code => { const ts = b.starters.filter(x => x.code === code); return ts.length > 0 && <optgroup key={code} label={`Templates to start from · ${word(code)}`}>{ts.map(x => <option key={x.name} value={`+tpl:${code}:${x.name}`}>{x.title} · {word(code)}</option>)}</optgroup>; })}
        </select>
      </label>
      {!sb && <p className="muted small">{b.choices.length
        ? <>A script can make the block's {g.many}: its lines are then what the script makes, as many as it makes (the label stays). What the block has now is replaced, one step to undo.</>
        : <>No script of the project or the library makes {g.many} yet: one says so with <span className="mono">{cm} @out frames: {OUT_TYPE[b.gfx]}</span> and gives them with <span className="mono">block.output("frames", …)</span>. New script starts from one{b.starters.length > 0 ? <>, and a template to start from is one ready made ({new Set(b.starters.map(x => x.name)).size} animations, in JavaScript and Python, added to the project)</> : null}.</>}</p>}
      {!sb && <AsmFramePlayer b={b} span={span} look={look} />}
      {sb && <>
        <div className="insp-asm-script-state" role="status" aria-label="How the block stands">
          <Icon name={STATE_ICON[sb.state]} size={13} className={cx('asd-state', sb.state)} />
          <span><b>{STATE_WORD[sb.state]}</b>: {sb.msg}</span>
        </div>
        <div className="insp-asm-script-btns">
          <button type="button" className="btn small" disabled={b.busy || sb.state === 'broken' || !listed.has(sb.script)} onClick={() => ask({ do: 'run' })}
            title={sb.edited ? 'Run the script and write its lines in place of the block\'s lines, which are not the script\'s now' : sb.then.length ? 'Run the scripts one after the other with these inputs and write the block\'s lines anew' : 'Run the script with these inputs and write the block\'s lines anew'}>
            {b.busy ? <span className="spinner" aria-hidden /> : <Icon name="play" size={12} />}{sb.edited ? 'Run (writes over the lines)' : 'Run'}
          </button>
          <button type="button" className="btn small" onClick={() => ask({ do: 'edit' })} title="The script block's dialog: every input and output, Try it, the lines it makes">Edit…</button>
          {sb.from === 'project' && <button type="button" className="btn small" onClick={() => ask({ do: 'show' })} title="Show the script in the Scripts tab">Show the script</button>}
        </div>
        {inputs(sb.ins, 0, sb.script)}
        {/* the scripts after it, in series: each goes on with what the ones before it made */}
        {sb.then.map((st, k) => {
          const known = b.movers.some(c => c.name === st.script), prev = k ? sb.then[k - 1].script : sb.script;
          return (<Fragment key={k}>
            {between === k && <label className="field insp-asm-then-add insp-asm-between"><span>Between</span>
              <select autoFocus aria-label={`A script between ${prev} and ${st.script}`} value="" disabled={b.busy} title={`A script put into the series here: it takes the ${g.many} ${prev} made and goes on with them, and ${st.script} then goes on with what it gives`}
                onChange={e => { const v = e.target.value; setBetween(null); then(v, k + 1, true); }} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setBetween(null); } }}>
                <option value="">{b.movers.length || b.moverStarters.length ? `A script between ${prev} and ${st.script}…` : `No script takes ${g.many} in yet`}</option>
                {moverGroups(b)}
              </select>
            </label>}
            <div className="insp-asm-then" role="group" aria-label={`Step ${k + 2} of the series`}>
              <label className="field"><span>Then</span>
                <select aria-label={`Then ${k + 2}`} value={st.script} disabled={b.busy} title={`The script that goes on with what ${k ? sb.then[k - 1].script : sb.script} made: it takes that in and gives the block's ${g.many}${k === sb.then.length - 1 ? '' : ' to the next'}`} onChange={e => {
                  const v = e.target.value;
                  if (v === '') ask({ do: 'thenRemove', step: k + 1 }); else if (v !== st.script) then(v, k + 1);
                }}>
                  <option value="">Take it out of the series</option>
                  {!known && <option value={st.script}>{st.script || '(no name)'}{st.from ? '' : ' (no such script)'}</option>}
                  {moverGroups(b)}
                </select>
              </label>
              <div className="insp-asm-script-btns">
                {st.from === 'project' && <button type="button" className="btn small" onClick={() => ask({ do: 'show', step: k + 1 })} title="Show the script in the Scripts tab">Show {st.script}</button>}
                <button type="button" className="btn small" disabled={b.busy || sb.state === 'broken'} aria-label={`Put a script before step ${k + 2}`} aria-pressed={between === k} title={`Put a script into the series between ${prev} and ${st.script}: it goes on with the ${g.many} ${prev} made, and ${st.script} with what it gives`} onClick={() => setBetween(v => (v === k ? null : k))}><Icon name="plus" size={12} />Before</button>
              </div>
              {inputs(st.ins, k + 1, st.script)}
            </div>
          </Fragment>);
        })}
        <label className="field insp-asm-then-add"><span>Then</span>
          <select aria-label="Then another" value="" disabled={b.busy || sb.state === 'broken'} title={`Another script after ${sb.then.length ? sb.then[sb.then.length - 1].script : sb.script}, in series: it takes the ${g.many} that one made and goes on with them (turns them round, flips them, dissolves them). The block's lines are then what the last script gives`} onChange={e => then(e.target.value)}>
            <option value="">{b.movers.length || b.moverStarters.length ? 'Another script goes on with them…' : `No script takes ${g.many} in yet`}</option>
            {moverGroups(b)}
          </select>
        </label>
        <AsmFramePlayer b={b} span={span} look={look} />
        <p className="muted small">{sb.then.length ? <>The scripts run in series, each with what the one before it made, and the last one writes {sb.outs.map(o => o.label).join(', ') || 'nothing'} ({[sb.script, ...sb.then.map(x => x.script)].join(' → ')}, line {sb.line}).</> : <>The script writes {sb.outs.map(o => o.label).join(', ') || 'nothing'} ({sb.script} line {sb.line}).</>} Its lines grow and shrink with what {sb.then.length ? 'they make' : 'it makes'}: change them in the script or its inputs, not by hand.</p>
      </>}
    </div>
  );
}

/** How many sprites or chars a sprite or charset block marked in the sources has, and +/− (or a number typed) to give
 *  it more or fewer: the count asked for is shown until the check has the edit (asmlink's blockCountWant), so a second
 *  click right after the first counts from it. */
function AsmBlockCountRow({ t, made }: { t: AsmTypeTarget; made: string | null }) {
  const c = useAsmLink(s => s.blockCount), want = useAsmLink(s => s.blockCountWant);
  const [draft, setDraft] = useState<string | null>(null);
  const mine = !!c && c.file === t.file && c.markLine === t.markLine && t.markLine != null;
  const n = mine ? want ?? c!.count : 0;
  // (a number typed is dropped when the block or its count changes)
  useEffect(() => setDraft(null), [n, t.file, t.markLine]);
  if (!mine || !c) return null;
  const one = c.kind === 'sprite' ? 'sprite' : 'char', label = c.kind === 'sprite' ? 'Sprites' : 'Chars';
  // (a block a script makes: as many as the script makes, which its inputs say)
  const problem = made ? `The script ${made} makes the ${one}s: as many as it makes, which it or its inputs say.` : c.problem, off = !!problem;
  const ask = (v: number) => { if (Number.isInteger(v) && v >= 1 && v <= c.max && v !== n) useAsmLink.getState().request('blockCount', { count: v }); };
  const typed = () => { if (draft != null) { const v = Number(draft.trim()); setDraft(null); ask(v); } };
  return (
    <div className="insp-asm-count">
      <div className="field"><span>{label}</span>
      <div className="insp-asm-count-row" role="group" aria-label={`${label} in the block`}>
        <button type="button" className="btn small" aria-label={`One ${one} less`} title={`Take the last ${one} away (its lines in the source)`} disabled={off || n <= 1} onClick={() => ask(n - 1)}>−</button>
        <input className="mono" aria-label={label} inputMode="numeric" disabled={off} value={draft ?? String(n)} title={`1 to ${c.max}: Enter gives the block as many`}
          onChange={e => setDraft(e.target.value.replace(/[^0-9]/g, ''))} onBlur={typed}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); typed(); } else if (e.key === 'Escape') setDraft(null); else if (e.key === 'ArrowUp') { e.preventDefault(); ask(n + 1); } else if (e.key === 'ArrowDown') { e.preventDefault(); ask(n - 1); } }} />
        <button type="button" className="btn small" aria-label={`One ${one} more`} title={`Put an empty ${one} after the last`} disabled={off || n >= c.max} onClick={() => ask(n + 1)}>+</button>
        <span className="muted small mono">${h4(c.start)}–${h4(c.start + (want ?? c.count) * c.unit - 1)}</span>
      </div>
      </div>
      <p className="muted small">{off ? problem : <>{c.unit} bytes each{c.extra ? <> (the last one {c.extra})</> : null}: + puts an empty {one} after the last, − takes the last one away, in the source. The bytes after the block move with it unless a <span className="mono">* =</span> puts them where they are.</>}</p>
    </div>
  );
}
