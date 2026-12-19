/* A script block (the Assembler, spec 10.7): Insert block's eighth kind, and the dialog of a block there is. The block
 * calls a script of the project or of the library (JavaScript or Python) that declares what it takes and gives
 * (`@in name: type`, `@out name: type`): here its inputs are given their values (a number, a name of the program, a
 * table of the source by its label, values written out), its outputs their labels, the script is run and what it gave
 * is shown as the lines that go in the source. Core asm-script-blocks.ts reads the inputs, writes the lines and checks
 * the sources with them in; nothing goes in the source while anything is wrong. A block of the script colortable (a
 * colour table, Insert block → Table → Colours) has its colours here as Insert block has them (AsmColorTable.tsx): the
 * strip, the palette, the effect and its frames played, each change written in its input's field. */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BLOCK_NUMBER_FUNCS, COLORTABLE_JS, COLORTABLE_PY, COLOR_EFFECTS, COLOR_TABLE_DEFAULTS, JS_TEMPLATES, PY_TEMPLATES, asmWithin, colorTableFrames, colortableFits, type ColorTable, h4, scriptBlockEdited, scriptBlockLabel, scriptBlockPrepare, scriptBlockRun, scriptBlockSpec,
  type AsmScriptBlock, type BlockScript, type BlockWorld, type ScriptBlockJob, type ScriptBlockPlan, type ScriptBlockPrepared, type ScriptBlockRan, type ScriptLang, type ScriptTemplate, type Vfs,
} from '@mimir/core';
import type { ReactNode } from 'react';
import { Icon } from '../lib/icons';
import { ColorFramesPreview, ColorTableEditor } from './AsmColorTable';
import { cx, errorText } from '../lib/util';

/** a script a block can call: the project's own, or the library's */
export interface BlockScriptChoice extends BlockScript { from: 'project' | 'library' }
/** what a run of a block's script gave, with what it printed and what it asked for that a block's run does not do */
export interface BlockRan extends ScriptBlockRan { prints?: string[]; notes?: string[] }

/** what the dialog works on: the source the block is in or goes in, the program as the last check has it, the scripts,
 *  and how a script is run */
export interface AsmScriptBlockHost {
  lang: ScriptLang;
  /** the source (its path in the folder), its text as the editor has it, the line a new block goes before */
  file: string; text: string; at: number;
  /** the block to change (null: a new one) */
  block: AsmScriptBlock | null;
  world: BlockWorld;
  scripts: readonly BlockScriptChoice[];
  /** everything the check reads, the main file and the assembler's arguments: the sources are assembled with the block in */
  sources: { vfs: Vfs; main: string; args: readonly string[] };
  /** (`outputs`: those the block writes, which the script is told: block.writes) */
  /** `room`: how many bytes the block can be where it is (block.room; null: not known) */
  run: (script: BlockScript, inputs: Record<string, unknown>, outputs: readonly string[], room?: number | null) => Promise<BlockRan>;
  stop: () => void;
  /** a template's copy added to the project: gives the name it got */
  addTemplate: (t: ScriptTemplate) => string;
  /** the script shown in the Scripts tab */
  openScript: (name: string) => void;
}

/** the templates that are scripts for a block: those that declare an output */
const TEMPLATES: readonly ScriptTemplate[] = [...JS_TEMPLATES, ...PY_TEMPLATES].filter(t => t.code && scriptBlockSpec(t.source, t.code).outputs.length > 0);
const codeWord = (c: BlockScript['code']) => (c === 'py' ? 'Python' : 'JavaScript');
/** what a number in a value's field can be, as the field's tip says it */
const CALC_TIP = `A number ($7f, %1010, 127, 1.5), a name of the program, or arithmetic with them: + - * / % (the remainder) ** (to the power of) and brackets, & | ^ ~ << >> for the bits, < or > first for the low or the high byte, and ${BLOCK_NUMBER_FUNCS.join(', ')}. A division keeps its fraction: floor, round and int make a whole number.`;
const TABLE_TIP = 'A table of the source by its label (ramp, ramp[16] for 16 values, ramp+4 from its fifth byte), or the values written out: [1, 2*8, $ff], { x: 1, y: 2 }, "HELLO".';
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** a colour table as a block's inputs read it (what an input does not say: the script's own value) */
function colorTableOf(inputs: Readonly<Record<string, unknown>>): ColorTable {
  const d = COLOR_TABLE_DEFAULTS, num = (k: keyof ColorTable, v: number) => (typeof inputs[k] === 'number' && Number.isFinite(inputs[k] as number) ? inputs[k] as number : v);
  const list = Array.isArray(inputs.colors) ? (inputs.colors as unknown[]).filter((c): c is number => typeof c === 'number') : null;
  const word = (k: string) => String(inputs[k] ?? '').trim().toLowerCase();
  return {
    colors: list ?? [...d.colors], effect: (COLOR_EFFECTS as readonly string[]).includes(word('effect')) ? word('effect') as ColorTable['effect'] : d.effect,
    frames: num('frames', d.frames), step: num('step', d.step), stretch: num('stretch', d.stretch), repeat: num('repeat', d.repeat), length: num('length', d.length),
    back: num('back', d.back), spark: num('spark', d.spark), seed: num('seed', d.seed), mirror: typeof inputs.mirror === 'boolean' ? inputs.mirror : d.mirror,
    reverse: typeof inputs.reverse === 'boolean' ? inputs.reverse : d.reverse, nibble: ['low', 'high', 'both'].includes(word('nibble')) ? word('nibble') as ColorTable['nibble'] : d.nibble,
  };
}
/** a colour table's value as its input's field writes it */
const colorInputText = (k: keyof ColorTable, v: ColorTable[keyof ColorTable]) => (k === 'colors' ? `[${(v as readonly number[]).join(', ')}]` : k === 'effect' || k === 'nibble' ? JSON.stringify(v) : String(v));

export function AsmScriptBlockPane({ host, kinds, onApply, onClose }: { host: AsmScriptBlockHost; kinds: ReactNode; onApply: (plan: ScriptBlockPlan, what: string) => void; onClose: () => void }) {
  const { world, block } = host;
  // (only scripts that declare an output can be a block's; the block's own is listed whatever it declares)
  const scripts = useMemo(() => host.scripts.filter(s => s.name === block?.script || scriptBlockSpec(s.source, s.code).outputs.length > 0), [host.scripts, block]);
  const [name, setName] = useState<string>(block?.script ?? scripts[0]?.name ?? '');
  const script = scripts.find(s => s.name === name) ?? null;
  const spec = useMemo(() => (script ? scriptBlockSpec(script.source, script.code) : null), [script]);
  // the inputs as written, the outputs' labels, and which outputs are written
  const [ins, setIns] = useState<Record<string, string>>(() => Object.fromEntries((block?.ins ?? []).map(i => [i.name, i.value])));
  const [outs, setOuts] = useState<Record<string, string>>(() => Object.fromEntries((block?.outs ?? []).map(o => [o.name, o.label])));
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [over, setOver] = useState(false);
  // a script chosen: its outputs get labels the sources do not have (the block's own are kept)
  const labelled = useRef<string | null>(null);
  useEffect(() => {
    if (!spec || !script || labelled.current === script.name) return;
    const first = labelled.current == null;
    labelled.current = script.name;
    const mine = first && block && block.script === script.name;
    const taken = new Set<string>(), next: Record<string, string> = {};
    for (const p of spec.outputs) {
      const lohi = p.type.kind === 'list' && !!p.type.lohi;
      const l = mine && block!.outs.find(o => o.name === p.name)?.label || scriptBlockLabel(world, p.name, lohi, taken);
      next[p.name] = l;
      for (const x of lohi ? [`${l}_lo`, `${l}_hi`] : [l]) taken.add(x);
    }
    setOuts(next);
    setOff(mine ? new Set(spec.outputs.filter(p => !block!.outs.some(o => o.name === p.name)).map(p => p.name)) : new Set());
    if (!mine) setIns({});
  }, [spec, script]); // eslint-disable-line react-hooks/exhaustive-deps

  const job = useMemo((): ScriptBlockJob | null => (script && spec ? {
    world, file: host.file, text: host.text, block, at: host.at, script,
    ins: Object.fromEntries(Object.entries(ins).filter(([k, v]) => v.trim() !== '' && spec.inputs.some(p => p.name === k))),
    outs: Object.fromEntries(spec.outputs.filter(p => !off.has(p.name)).map(p => [p.name, outs[p.name] ?? ''])),
  } : null), [script, spec, ins, outs, off, world, host.file, host.text, host.at, block]);
  const prep = useMemo((): ScriptBlockPrepared | { problems: string[]; info: never[] } | null => {
    if (!job) return null;
    try { return scriptBlockPrepare(job); } catch (e) { return { problems: [errorText(e)], info: [] }; }
  }, [job]);
  const infoOf = (n: string) => prep?.info.find(i => i.name === n);
  // where the block is or goes, and what of the source that line is inside (a scope, a macro, an .if): said before a run
  const place = useMemo(() => {
    const lines = host.text.split(/\r?\n/), line = block ? block.line : Math.max(1, Math.min(host.at, lines.length + 1));
    return { line, within: asmWithin(lines, line, block ? block.last + 1 : line, host.lang) };
  }, [host.text, host.at, host.lang, block]);

  // the tables of the source an input can be read from: the labels with bytes after them (a series that is lohi: the
  // pairs name_lo / name_hi), the block's own left out
  const tables = useMemo(() => {
    const own = (a: number) => { const l = world.where(a); return !!block && !!l && l.file === block.file && l.line >= block.line && l.line <= block.last; };
    const all = [...world.names].filter(([, v]) => v >= 0 && v <= 0xffff && world.end(v) > v && !own(v)).map(([n, v]) => ({ name: n, at: v, bytes: world.end(v) - v })).sort((a, b) => a.at - b.at || a.name.localeCompare(b.name));
    const by = new Map(all.map(t => [t.name, t]));
    return { all, pairs: all.filter(t => t.name.endsWith('_lo') && by.has(`${t.name.slice(0, -3)}_hi`)).map(t => ({ ...t, name: t.name.slice(0, -3) })) };
  }, [world, block]);

  // a run: the script run with the inputs, its outputs made lines and checked in the sources
  const key = useMemo(() => JSON.stringify([script?.name, script?.source, job?.ins, job?.outs, host.text]), [script, job, host.text]);
  const [ran, setRan] = useState<{ key: string; plan: ScriptBlockPlan; prints: string[]; notes: string[]; runs: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const fresh = ran && ran.key === key ? ran : null;
  const edited = !!block && scriptBlockEdited(host.text, block);
  const runIt = async (): Promise<ScriptBlockPlan | null> => {
    if (!job || !script || busy) return null;
    setBusy(true);
    const prints: string[] = [], notes: string[] = [];
    try {
      const r = await scriptBlockRun(job, host.sources, async (inputs, prep) => {
        const x = await host.run(script, inputs, Object.keys(job.outs), prep.room?.bytes ?? null);
        prints.splice(0, prints.length, ...(x.prints ?? [])); notes.splice(0, notes.length, ...(x.notes ?? []));
        return x;
      });
      if (!alive.current) return null;
      setRan({ key, plan: r.plan, prints, notes, runs: r.runs });
      return r.plan;
    } catch (e) {
      if (alive.current) setRan({ key, plan: { ok: false, problems: [`the block could not be run: ${errorText(e)}`], warnings: [], text: '', edit: null, at: host.at, newText: host.text, outputs: [], bytes: 0, code: 0, lines: 0, verified: null, edited }, prints, notes, runs: 0 });
      return null;
    } finally { if (alive.current) setBusy(false); }
  };
  const what = () => `script block ${script?.name ?? ''}`;
  const apply = async () => {
    if (edited && !over) return;
    const plan = fresh?.plan.ok ? fresh.plan : await runIt();
    if (plan?.ok && alive.current) onApply(plan, what());
  };

  // a colour table: its colours by sight, each change in its input's field (the script's own value: the field empty)
  const colorBlock = !!script && colortableFits(script);
  const colorNow = useMemo(() => (colorBlock && prep ? colorTableOf('inputs' in prep ? prep.inputs : {}) : null), [colorBlock, prep]);
  const colorFrames = useMemo(() => { if (!colorNow) return null; const r = colorTableFrames(colorNow); return 'problem' in r ? null : r; }, [colorNow]);
  const changeColors = (t: Partial<ColorTable>) => {
    if (!spec) return;
    setIns(x => {
      const next = { ...x };
      for (const [k, v] of Object.entries(t) as [keyof ColorTable, ColorTable[keyof ColorTable]][]) {
        const text = colorInputText(k, v), own = spec.inputs.find(i => i.name === k)?.default?.trim();
        next[k] = own != null && own === text ? '' : text;
      }
      return next;
    });
  };
  const ownTemplate = !!script && (script.source === COLORTABLE_JS.source || script.source === COLORTABLE_PY.source);
  const problems = fresh ? fresh.plan.problems : prep?.problems ?? [];
  const canRun = !!job && !!prep && !prep.problems.length && !busy;
  const shownLines = fresh?.plan.ok ? fresh.plan.text.replace(/\n$/, '').split('\n') : null;

  return (<>
    <div className="modal-body">
      {kinds}
      <div className="ab-row">
        <span className="ab-head">Script</span>
        <select aria-label="Script" className="scb-script" value={script ? name : ''} onChange={e => {
          const v = e.target.value;
          if (v.startsWith('+')) { const t = TEMPLATES[Number(v.slice(1))]; if (t) setName(host.addTemplate(t)); } else setName(v);
        }}>
          {!script && <option value="">{block?.script ? `${block.script} (no such script)` : 'Choose a script'}</option>}
          {scripts.some(s => s.from === 'project') && <optgroup label="The project's scripts">{scripts.filter(s => s.from === 'project').map(s => <option key={s.name} value={s.name}>{s.name} · {codeWord(s.code)}</option>)}</optgroup>}
          {scripts.some(s => s.from === 'library') && <optgroup label="The library's scripts">{scripts.filter(s => s.from === 'library').map(s => <option key={s.name} value={s.name}>{s.name} · {codeWord(s.code)}</option>)}</optgroup>}
          <optgroup label="A new script from a template">{TEMPLATES.map((t, k) => <option key={`${t.name}-${t.code}`} value={`+${k}`}>{t.title} · {codeWord(t.code)}</option>)}</optgroup>
        </select>
        {script?.from === 'project' && <button className="btn small" onClick={() => host.openScript(script.name)} title="Close this and show the script in the Scripts tab">Show the script</button>}
        {script?.from === 'library' && <span className="muted small">from the script library</span>}
      </div>
      {!scripts.length && <p className="muted small scb-none">No script of the project or the library declares an output yet. A script for a block says what it takes and gives in comments (<span className="mono">@in count: word = 256</span>, <span className="mono">@out sine: byte[count]</span>) and gives its outputs with <span className="mono">block.output("sine", values)</span>: choose a template above to start from one.</p>}
      {spec?.about && <p className="small scb-about">{spec.about}</p>}
      {colorNow && <div className="scb-colors" role="group" aria-label="The colours">
        <ColorTableEditor table={colorNow} onChange={changeColors} auto={colorFrames?.auto ?? null} />
        <ColorFramesPreview frames={colorFrames?.frames ?? []} />
        <p className="muted small">{ownTemplate ? 'The frames as the script makes them.' : 'The frames as the template colortable makes them: the script has been changed, Try it shows what it makes.'} Each change is written in its input's field below.</p>
      </div>}
      {spec && script && <>
        {spec.inputs.length > 0 && <div className="scb-ports" role="table" aria-label="Inputs">
          <div className="scb-ports-head muted small">Inputs <span>· a number, a name of the program or arithmetic with them (<span className="mono">255+23*2-(3+4)</span>, <span className="mono">STEPS*2</span>); a series, a record or a text from a table of the source (its label, <span className="mono">label[16]</span> for so many values) or written out (<span className="mono">[1, 2, $ff]</span>)</span></div>
          {spec.inputs.map(p => {
            const i = infoOf(p.name), isNum = p.type.kind === 'num', lohi = p.type.kind === 'list' && !!p.type.lohi, list = lohi ? tables.pairs : tables.all;
            return (
              <div key={p.name} className="scb-port" role="row">
                <div className="scb-port-name"><span className="mono">{p.name}</span><span className="muted small mono scb-type" title={p.typeText}>{p.typeText}</span></div>
                <div className="scb-port-value">
                  <div className="scb-port-field">
                    <input className={cx('mono', i?.problem && 'bad')} aria-label={`Input ${p.name}`} value={ins[p.name] ?? ''} spellCheck={false} placeholder={p.default ?? (isNum ? 'a number, a name or arithmetic' : 'a table\'s label')} title={isNum ? CALC_TIP : `${TABLE_TIP} ${CALC_TIP}`}
                      onChange={e => setIns(s => ({ ...s, [p.name]: e.target.value }))} />
                    {!isNum && <select aria-label={`A table for ${p.name}`} className="scb-pick" value="" title="The tables of the source: a label with bytes after it, to the next label or the end of its block" onChange={e => { if (e.target.value) setIns(s => ({ ...s, [p.name]: e.target.value })); }}>
                      <option value="">{list.length ? 'From a table…' : 'The source has no table'}</option>
                      {list.map(t => <option key={t.name} value={t.name}>{t.name} · ${h4(t.at)} · {plural(t.bytes, 'byte')}{lohi ? ' each' : ''}</option>)}
                    </select>}
                  </div>
                  <div className={cx('small scb-port-said', i?.problem ? 'warn-text' : 'muted')} aria-label={`Input ${p.name} reads`}>
                    {i?.problem ?? (i?.shown != null ? <><span className="mono">{i.calc == null ? i.shown : i.calc === i.shown ? `= ${i.shown}` : `= ${i.calc} (${i.shown})`}</span>{i.from ? ` · read from ${i.from.label} ($${h4(i.from.at)}, ${plural(i.from.bytes, 'byte')})` : !i.given ? ' · the script\'s own value' : ''}</> : null)}
                    {p.comment && !i?.problem ? <span className="scb-cmt"> · {p.comment}</span> : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>}
        <div className="scb-ports" role="table" aria-label="Outputs">
          <div className="scb-ports-head muted small">Outputs <span>· the block writes each ticked one into the source itself, under the label given here, which must be a new name (not one the sources have): a table with <span className="mono">.byte</span>, <span className="mono">.word</span> or <span className="mono">.text</span> lines, a number a constant, code its instructions</span></div>
          {!spec.outputs.length && <p className="small warn-text scb-none">The script declares no output: a line <span className="mono">{script.code === 'py' ? '#' : '//'} @out name: type</span> in its code says what it gives.</p>}
          {spec.outputs.map(p => {
            const on = !off.has(p.name), made = fresh?.plan.outputs.find(o => o.name === p.name), lohi = p.type.kind === 'list' && !!p.type.lohi;
            const wrong = on && problems.some(x => x.startsWith(`the output ${p.name}: `));
            return (
              <div key={p.name} className="scb-port" role="row">
                <div className="scb-port-name">
                  <label className="check" title="Written into the source, or left out"><input type="checkbox" aria-label={`Write ${p.name}`} checked={on} onChange={e => setOff(s => { const n = new Set(s); if (e.target.checked) n.delete(p.name); else n.add(p.name); return n; })} /><span className="mono">{p.name}</span></label>
                  <span className="muted small mono scb-type" title={p.typeText}>{p.typeText}</span>
                </div>
                <div className="scb-port-value">
                  <div className="scb-port-field">
                    <input className={cx('mono', wrong && 'bad')} aria-label={`Label of ${p.name}`} disabled={!on} value={outs[p.name] ?? ''} spellCheck={false} onChange={e => setOuts(s => ({ ...s, [p.name]: e.target.value }))} />
                    {lohi && on && <span className="muted small mono">{(outs[p.name] ?? '').trim()}_lo, {(outs[p.name] ?? '').trim()}_hi</span>}
                  </div>
                  <div className="small muted scb-port-said">{made ? <span className="scb-made">{made.what}</span> : null}{p.comment ? <span className="scb-cmt">{made ? ' · ' : ''}{p.comment}</span> : null}</div>
                </div>
              </div>
            );
          })}
        </div>
      </>}
      {spec && script && <p className="small muted scb-where" aria-label="Where the block goes">{block ? `The block is at ${host.file} line ${place.line}` : `The block goes in ${host.file} above line ${place.line}, the caret's line`}{place.within
        ? <>, inside the {host.lang === '64tass' ? 'part' : '{ }'} that line {place.within.line} starts (<span className="mono">{place.within.text}</span>){place.within.close != null ? ` and line ${place.within.close} ends` : ''}: its names are known there, and outside it only where that part has a name (<span className="mono">name.label</span>)</>
        : ', at the top level of the source'}.</p>}
      {edited && <label className="check scb-over"><input type="checkbox" checked={over} onChange={e => setOver(e.target.checked)} /><span>The block's lines were changed by hand since the script wrote them: write over them</span></label>}
      {shownLines && <div className="ab-preview">
        <div className="muted small">{plural(shownLines.length, 'line')} {block ? `go in ${host.file} in place of the block's ${plural(block.last - block.line + 1, 'line')}` : `go in ${host.file} above the caret's line`}{fresh!.plan.bytes ? `, ${plural(fresh!.plan.bytes, 'byte')} of tables` : ''}{fresh!.plan.code ? `, ${plural(fresh!.plan.code, 'byte')} of code` : ''}:</div>
        <pre className="mono small" aria-label="The lines">{shownLines.slice(0, 16).join('\n')}{shownLines.length > 16 ? `\n… ${shownLines.length - 16} more` : ''}</pre>
      </div>}
      {fresh?.plan.verified && <p className="small ok-text scb-verified" aria-label="Checked">Checked: {fresh.plan.verified}{fresh.runs > 1 ? ` (the script ran ${fresh.runs} times: the block's own lines moved what an input reads)` : ''}.</p>}
      {fresh?.prints.length ? <pre className="mono small scb-prints" aria-label="The script printed">{fresh.prints.slice(0, 8).join('\n')}{fresh.prints.length > 8 ? `\n… ${fresh.prints.length - 8} more` : ''}</pre> : null}
      {[...(fresh?.plan.warnings ?? []), ...(fresh?.notes ?? [])].map((w, k) => <p key={k} className="small muted scb-note">{w}</p>)}
      {problems.length > 0 && <div className="small warn-text scb-problems" role="alert">{problems.slice(0, 6).map((x, k) => <p key={k}>{x}</p>)}{problems.length > 6 ? <p>… and {problems.length - 6} more</p> : null}</div>}
    </div>
    <div className="modal-foot">
      <span className="muted small grow">{busy ? 'The script is running…' : 'Nothing goes in the source until the script\'s values fit their types and the sources assemble with the block in them.'}</span>
      {busy && <button className="btn" onClick={host.stop}><Icon name="x" size={13} />Stop</button>}
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn" disabled={!canRun} onClick={() => void runIt()} title="Run the script with these inputs and show the lines it makes; the source is not changed"><Icon name="play" size={13} />Try it</button>
      <button className="btn primary" disabled={!canRun || (edited && !over) || (!!fresh && !fresh.plan.ok)} onClick={() => void apply()}>{block ? 'Run and update' : 'Run and insert'}</button>
    </div>
  </>);
}
