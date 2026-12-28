/* A script block (the Assembler, spec 10.7): Insert block's eighth kind, and the dialog of a block there is. The block
 * calls a script of the project or of the library (JavaScript or Python) that declares what it takes and gives
 * (`@in name: type`, `@out name: type`): here its inputs are given their values (a number, a name of the program, a
 * table of the source by its label, values written out), its outputs their labels, the script is run and what it gave
 * is shown as the lines that go in the source. Core asm-script-blocks.ts reads the inputs, writes the lines and checks
 * the sources with them in; nothing goes in the source while anything is wrong. A block of the script colortable (a
 * colour table, Insert block → Table → Colours) has its colours here as Insert block has them (AsmColorTable.tsx): the
 * strip, the palette, the effect and its frames played, each change written in its input's field.
 * Scripts in series (spec 10.7, Skript i serie): under the script's inputs, Then puts another script after it, which
 * goes on with what the one before it gave: each of its inputs takes an output of a script before it (or an input of
 * one, as it was given), or is given a value of its own. The outputs are the last script's. The scripts are drawn as
 * the Inspector draws a block's (Färg och steg; AsmGfxScript.tsx): a framed step each, numbered, in a colour of its own,
 * with what goes from one to the next on the line between them; the outputs are framed in the last script's colour.
 * A new block whose script makes graphics first has Insert at…, as Insert block's own kinds have (AsmInsertAt.tsx): the
 * script is run, for how many bytes it makes, and is run again with the block at the place that is chosen. */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  asmBlockMarks, asmInsertAt, asmInsertOpen, BLOCK_NUMBER_FUNCS, isAsmGfxKind, type AsmGfxKind, type AsmInsertAt as Placed, COLORTABLE_JS, COLORTABLE_PY, COLOR_EFFECTS, COLOR_TABLE_DEFAULTS, JS_TEMPLATES, PY_TEMPLATES, asmWithin, blockChainMulticolor, blockChainSources, blockChainFeeds, blockChainRetake, blockChainTakes, blockChoiceOf, blockChoices, colorTableFrames, colortableFits, type ColorTable, h4, scriptBlockEdited, scriptBlockLabel, scriptBlockPrepare, scriptBlockRun, scriptBlockSpec,
  type AsmScriptBlock, type BlockInputInfo, type BlockPort, type BlockScript, type BlockStep, type BlockWorld, type ScriptBlockJob, type ScriptBlockPlan, type ScriptBlockPrepared, type ScriptBlockRan, type ScriptBlockSpec, type ScriptLang, type ScriptTemplate, type Vfs, madeWords,
} from '@mimir/core';
import type { ReactNode } from 'react';
import { Icon } from '../lib/icons';
import { ColorFramesPreview, ColorTableEditor } from './AsmColorTable';
import { AsmInsertAt } from './AsmInsertAt';
import { StepHead, StepLink, TypeWord, hue, hueFrom } from './AsmGfxScript';
import { InputChoice } from './InputChoice';
import { ScriptPickButton, ScriptPicker } from './ScriptPicker';
import { codeWord, ownPick, scriptPickInfo, templatePick, type ScriptPick } from '../lib/scriptpick';
import { GFX_THE } from '../lib/gfx-place';
import { programMemory } from '../lib/program-memory';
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
/** those templates as rows of the window a script is chosen in (`+k`: the template at k, as a list's value was) */
let templateRows: ScriptPick[] | null = null;
const templatePicks = (): ScriptPick[] => (templateRows ??= TEMPLATES.map((t, k) => templatePick(t, `+${k}`, scriptPickInfo(t))));
/** what the window a script is chosen in is open for: the block's first script, another after the last (`more`), the
 *  one at `k` of the series in place of it (`step`), or one put before that one (`between`) */
type Picking = { what: 'first' | 'more' } | { what: 'step' | 'between'; k: number };
/** what a script declares, read once for each text (the series' lists ask it of every script and template) */
const SPECS = new Map<string, ScriptBlockSpec>();
const specOf = (s: Pick<BlockScript, 'source' | 'code'>): ScriptBlockSpec => {
  const k = `${s.code ?? 'js'}:${s.source}`;
  let x = SPECS.get(k);
  if (!x) { if (SPECS.size > 400) SPECS.clear(); x = scriptBlockSpec(s.source, s.code); SPECS.set(k, x); }
  return x;
};
/** a script can take something of what the scripts before it give: an input of it can take an output of theirs */
const goesOn = (before: readonly ScriptBlockSpec[], spec: ScriptBlockSpec) => spec.inputs.some(p => blockChainSources(before, p).some(c => !c.input));
/** the scripts before give more than numbers: a table, graphics, a text, records */
const givesData = (before: readonly ScriptBlockSpec[]) => before.some(x => x.outputs.some(p => p.type.kind !== 'num'));
/** a script can go on with what the scripts before it give: it can take their table, graphics or text in, not only a
 *  number of theirs (one that takes a number alone makes its own in place of theirs); numbers when they give no more */
const carries = (before: readonly ScriptBlockSpec[], spec: ScriptBlockSpec) => (givesData(before)
  ? spec.inputs.some(p => p.type.kind !== 'num' && blockChainSources(before, p).some(c => !c.input)) : goesOn(before, spec));
/** the kind of thing an output is, for a label to go from one script's output to another's: graphics of a kind (one
 *  or a series), a table, a number, a text, records, code */
const outClass = (p: BlockPort): string => {
  const t = p.type;
  if (t.kind === 'gfx') return `gfx:${t.of}`;
  if (t.kind === 'list') return t.of.kind === 'gfx' ? `gfx:${t.of.of}` : t.lohi ? 'lohi' : `list:${t.of.kind}`;
  return t.kind;
};
/** what a script gives, as it is said: sprites: sprite[], count: number */
const givesText = (spec: ScriptBlockSpec | undefined) => spec?.outputs.map(p => `${p.name}: ${p.typeText}`).join(', ') || 'no output';
/** outputs in words: graphics by what they are (sprites), the rest by their names (sine, length) */
const outWords = (list: readonly BlockPort[]): string => {
  const words = [...new Set(list.map(p => { const c = outClass(p); return c.startsWith('gfx:') ? madeWords(c.slice(4) as 'sprite').many : p.name; }))];
  return words.length > 3 ? `${words.slice(0, 2).join(', ')} and ${words.length - 2} more` : words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0] ?? '';
};
/** what a number in a value's field can be, as the field's tip says it */
const CALC_TIP = `A number ($7f, %1010, 127, 1.5), a name of the program, or arithmetic with them: + - * / % (the remainder) ** (to the power of) and brackets, & | ^ ~ << >> for the bits, < or > first for the low or the high byte, and ${BLOCK_NUMBER_FUNCS.join(', ')}. A division keeps its fraction: floor, round and int make a whole number.`;
const TABLE_TIP = 'A table of the source by its label (ramp, ramp[16] for 16 values, ramp+4 from its fifth byte), or the values written out: [1, 2*8, $ff], { x: 1, y: 2 }, "HELLO".';
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** a script after the first of the dialog's series: its name, the values its inputs are given, and what they take
 *  from the scripts before it (`key` tells its row from the others) */
interface StepState { key: number; name: string; ins: Record<string, string>; takes: Record<string, string> }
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
  // the scripts after it, in series (spec 10.7, Skript i serie): each goes on with what the ones before it gave
  const stepKey = useRef(block?.then.length ?? 0);
  const [then, setThen] = useState<StepState[]>(() => (block?.then ?? []).map((x, k) => ({ key: k, name: x.script, ins: Object.fromEntries(x.ins.map(i => [i.name, i.value])), takes: Object.fromEntries(x.takes.map(i => [i.name, i.from])) })));
  // (the window a script is chosen in, and what it is open for)
  const [picking, setPicking] = useState<Picking | null>(null);
  const steps = useMemo(() => then.map(st => { const s = scripts.find(x => x.name === st.name) ?? null; return { st, script: s, spec: s ? scriptBlockSpec(s.source, s.code) : null }; }), [then, scripts]);
  // (the last script's outputs are the block's)
  const lastScript = steps.length ? steps[steps.length - 1].script : script, lastSpec = steps.length ? steps[steps.length - 1].spec : spec;
  // another first script: its inputs start empty (the block's own are kept when it opens)
  const firstWas = useRef<string | null>(null);
  useEffect(() => {
    if (!script) return;
    if (firstWas.current != null && firstWas.current !== script.name) setIns({});
    firstWas.current = script.name;
  }, [script]);
  // a script chosen (the last of them): its outputs get labels the sources do not have (the block's own are kept)
  // Another script chosen in its place (or one put after it, or taken out of the series): the labels stay with the
  // outputs they can stay with, so that what the source says of them (lda sine,x, the sprite pointer of ship) still
  // holds: an output of the same name keeps its label; and in a block that is in the source already, an output that
  // is the only one of its kind (the sprites, the table, the number) takes the label the only one of that kind had.
  const labelled = useRef<string | null>(null), labelledSpec = useRef<ScriptBlockSpec | null>(null);
  useEffect(() => {
    if (!lastSpec || !lastScript || labelled.current === lastScript.name) return;
    const first = labelled.current == null, was = first ? null : labelledSpec.current;
    labelled.current = lastScript.name;
    labelledSpec.current = lastSpec;
    const mine = first && block && (block.then.length ? block.then[block.then.length - 1].script : block.script) === lastScript.name;
    const taken = new Set<string>(), next: Record<string, string> = {}, gone = new Set<string>();
    const isLohi = (p: BlockPort) => p.type.kind === 'list' && !!p.type.lohi;
    // (the outputs the last script had that this one has none of by name: their labels are free to go to another)
    const left = was ? was.outputs.filter(q => !off.has(q.name) && (outs[q.name] ?? '').trim() && !lastSpec.outputs.some(p => p.name === q.name)) : [];
    for (const p of lastSpec.outputs) {
      const lohi = isLohi(p);
      let l = (mine && block!.outs.find(o => o.name === p.name)?.label) || '';
      if (!l && was) {
        const same = was.outputs.find(q => q.name === p.name);
        if (same && isLohi(same) === lohi && !off.has(p.name)) l = (outs[p.name] ?? '').trim();
        else if (!same && block) {
          const like = left.filter(q => outClass(q) === outClass(p) && isLohi(q) === lohi && !gone.has(q.name));
          if (like.length === 1 && lastSpec.outputs.filter(q => outClass(q) === outClass(p) && !was.outputs.some(o => o.name === q.name)).length === 1) { l = outs[like[0].name].trim(); gone.add(like[0].name); }
        }
      }
      if (!l || taken.has(l)) l = scriptBlockLabel(world, p.name, lohi, taken);
      next[p.name] = l;
      for (const x of lohi ? [`${l}_lo`, `${l}_hi`] : [l]) taken.add(x);
    }
    setOuts(next);
    setOff(mine ? new Set(lastSpec.outputs.filter(p => !block!.outs.some(o => o.name === p.name)).map(p => p.name)) : new Set([...off].filter(n => lastSpec.outputs.some(p => p.name === n))));
  }, [lastSpec, lastScript]); // eslint-disable-line react-hooks/exhaustive-deps

  const job = useMemo((): ScriptBlockJob | null => (script && spec && lastSpec ? {
    world, file: host.file, text: host.text, block, at: host.at, script,
    ins: Object.fromEntries(Object.entries(ins).filter(([k, v]) => v.trim() !== '' && spec.inputs.some(p => p.name === k))),
    outs: Object.fromEntries(lastSpec.outputs.filter(p => !off.has(p.name)).map(p => [p.name, outs[p.name] ?? ''])),
    ...(steps.length ? { then: steps.map((x): BlockStep => ({
      script: x.script ?? { name: x.st.name, source: '' }, ...(x.script ? {} : { missing: true }), takes: x.st.takes,
      ins: Object.fromEntries(Object.entries(x.st.ins).filter(([k, v]) => v.trim() !== '' && !(k in x.st.takes) && !!x.spec?.inputs.some(p => p.name === k))),
    })) } : {}),
  } : null), [script, spec, lastSpec, steps, ins, outs, off, world, host.file, host.text, host.at, block]);
  /** what the scripts before the one at `k` of the series declare (the first first), and their names */
  const before = (k: number): { specs: ScriptBlockSpec[]; names: string[] } => {
    const list = [{ spec, name: script?.name ?? '' }, ...steps.slice(0, k).map(x => ({ spec: x.spec, name: x.st.name }))].filter((x): x is { spec: ScriptBlockSpec; name: string } => !!x.spec);
    return { specs: list.map(x => x.spec), names: list.map(x => x.name) };
  };
  /** a script put in the series: after the last, (`at`) in place of that one, or (`insert`) before that one, between
   *  it and the script before it. It takes from the ones before it what blockChainTakes gives it (the series or the
   *  graphics the one before it gives, the numbers of the same name); the script after one put between goes on with
   *  what the new one gives (blockChainRetake) */
  const putStep = (name: string, s: Pick<BlockScript, 'source' | 'code'>, at?: number, insert = false) => {
    const specs = before(at ?? steps.length).specs, sp = scriptBlockSpec(s.source, s.code), takes = blockChainTakes(specs, sp);
    // (graphics that are multicolour by their type, a bitmap animation's, go on as multicolour ones)
    const ins: Record<string, string> = blockChainMulticolor(specs, sp, takes) ? { multicolor: 'true' } : {};
    if (insert && at != null) {
      const next = steps[at], retake = next?.spec ? blockChainRetake([...specs, sp], next.spec, next.st.takes) : null;
      setThen(list => [...list.slice(0, at), { key: ++stepKey.current, name, ins, takes }, ...list.slice(at).map((x, j) => (j === 0 && retake ? { ...x, takes: retake } : x))]);
      return;
    }
    setThen(list => (at == null ? [...list, { key: ++stepKey.current, name, ins, takes }] : list.map((x, k) => (k === at ? { ...x, name, ins, takes } : x))));
  };
  /** a script taken out of the series: what the one after it took of it and no script before gives now, it takes
   *  from the script that is just before it now (blockChainRetake), where that one gives something it can take */
  const dropStep = (k: number) => {
    const next = steps[k + 1], specs = before(k).specs;
    const lost = next?.spec ? Object.fromEntries(Object.entries(next.st.takes).filter(([n, f]) => { const p = next.spec!.inputs.find(q => q.name === n); return !!p && !blockChainSources(specs, p).some(c => c.from === f); })) : {};
    const takes = next?.spec && specs.length && Object.keys(lost).length ? { ...next.st.takes, ...blockChainRetake(specs, next.spec, lost) } : null;
    setThen(list => list.filter((_, j) => j !== k).map((x, j) => (j === k && takes ? { ...x, takes } : x)));
  };
  const pickStep = (v: string, at?: number, insert = false) => {
    if (v.startsWith('+')) { const t = TEMPLATES[Number(v.slice(1))]; if (t) putStep(host.addTemplate(t), t, at, insert); }
    else { const s = scripts.find(x => x.name === v); if (s) putStep(s.name, s, at, insert); }
  };
  const prep = useMemo((): ScriptBlockPrepared | { problems: string[]; info: never[] } | null => {
    if (!job) return null;
    try { return scriptBlockPrepare(job); } catch (e) { return { problems: [errorText(e)], info: [] }; }
  }, [job]);
  const infoOf = (n: string) => prep?.info.find(i => i.name === n);
  const stepInfo = (k: number, n: string): BlockInputInfo | undefined => (prep && 'then' in prep ? prep.then?.[k]?.info.find(i => i.name === n) : undefined);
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
  const key = useMemo(() => JSON.stringify([script?.name, script?.source, job?.ins, job?.outs, job?.then?.map(x => [x.script.name, x.script.source, x.ins, x.takes]), host.text]), [script, job, host.text]);
  const [ran, setRan] = useState<{ key: string; plan: ScriptBlockPlan; prints: string[]; notes: string[]; runs: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const fresh = ran && ran.key === key ? ran : null;
  const edited = !!block && scriptBlockEdited(host.text, block);
  /** the job's scripts run (in series: each in its turn; what they print is said with whose it is) */
  const runJob = (j: ScriptBlockJob, sources: AsmScriptBlockHost['sources'], prints: string[], notes: string[]) => scriptBlockRun(j, sources, async (inputs, prep, step) => {
    const x = await host.run(step.script, inputs, step.outputs, prep.room?.bytes ?? null);
    if (step.index === 0) { prints.length = 0; notes.length = 0; }
    prints.push(...(x.prints ?? []).map(l => (step.of > 1 ? `${step.script.name}: ${l}` : l))); notes.push(...(x.notes ?? []));
    return x;
  });
  const runIt = async (): Promise<ScriptBlockPlan | null> => {
    if (!job || !script || busy) return null;
    setBusy(true);
    const prints: string[] = [], notes: string[] = [];
    try {
      const r = await runJob(job, host.sources, prints, notes);
      if (!alive.current) return null;
      setRan({ key, plan: r.plan, prints, notes, runs: r.runs });
      return r.plan;
    } catch (e) {
      if (alive.current) setRan({ key, plan: { ok: false, problems: [`the block could not be run: ${errorText(e)}`], warnings: [], text: '', edit: null, at: host.at, newText: host.text, outputs: [], bytes: 0, code: 0, lines: 0, verified: null, edited }, prints, notes, runs: 0 });
      return null;
    } finally { if (alive.current) setBusy(false); }
  };
  const what = () => `script block ${[script?.name ?? '', ...then.map(x => x.name)].join(' → ')}`;
  const apply = async () => {
    if (edited && !over) return;
    const plan = fresh?.plan.ok ? fresh.plan : await runIt();
    if (plan?.ok && alive.current) onApply(plan, what());
  };

  // Insert at…: a new block that has graphics first, at a place chosen in the map (Move… moves such a block too)
  const firstOut = lastSpec?.outputs.find(o => !off.has(o.name) && o.type.kind !== 'num') ?? null, givesGfx = !block && !!firstOut && outClass(firstOut).startsWith('gfx:');
  const [placing, setPlacing] = useState<{ plan: ScriptBlockPlan; kind: AsmGfxKind; mc: boolean | null; memory: ReturnType<typeof programMemory>; failed: string | null } | null>(null);
  const atButton = useRef<HTMLButtonElement>(null);
  const askPlace = async () => {
    const plan = fresh?.plan.ok ? fresh.plan : await runIt(), mark = plan?.ok ? asmBlockMarks([{ path: host.file, text: plan.text }]).marks[0] : null;
    if (!plan?.ok || !alive.current || !mark || !isAsmGfxKind(mark.kind)) return;
    setPlacing({ plan, kind: mark.kind, mc: mark.props.mc ?? null, memory: programMemory(world, host.lang), failed: null });
  };
  const orgOf = (to: number) => `        * = $${to.toString(16).padStart(4, '0')}`;
  const placedAt = (plan: ScriptBlockPlan, kind: AsmGfxKind, to: number): Placed => asmInsertAt({ ...host.sources, lang: host.lang, check: world.check!, file: host.file, at: host.at, text: `${orgOf(to)}\n${plan.text}`, kind, to, size: plan.bytes + plan.code });
  /** the block run where it is to be (the rest of the program is where it was, and its inputs read what they read), and
   *  put in with the lines that place it */
  const applyAt = async (seen: Placed, to: number) => {
    if (!job || !placing || busy) return;
    const k = placing;
    setBusy(true); setPlacing({ ...k, failed: null });
    try {
      const tail = seen.kept == null ? '' : seen.text.trimEnd().split('\n').pop()!, open = asmInsertOpen({ ...host.sources, lang: host.lang, file: host.file, at: host.at }, orgOf(to), tail);
      const { plan } = await runJob({ ...job, text: open.text, at: open.at }, { ...host.sources, vfs: { ...host.sources.vfs, [host.file]: open.text } }, [], []);
      if (!alive.current) return;
      const r = plan.ok ? placedAt(plan, k.kind, to) : null, problem = plan.problems[0] ?? r?.problem ?? null;
      if (!r || problem) { setPlacing({ ...k, failed: problem ?? 'The block could not be made there' }); return; }
      onApply({ ...plan, text: r.text, at: host.at }, what());
    } catch (e) { if (alive.current) setPlacing({ ...k, failed: `The block could not be run: ${errorText(e)}` }); }
    finally { if (alive.current) setBusy(false); }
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
  /** whether any script or template can go on with what the scripts before give */
  const anyGoesOn = (b: { specs: ScriptBlockSpec[] }) => scripts.some(x => carries(b.specs, specOf(x))) || TEMPLATES.some(t => carries(b.specs, specOf(t)));
  /** the scripts a list of the series offers: only those that can go on with what the scripts before give (the
   *  project's, the library's, a template's copy). The ones that take none of it in are left out: they could not be
   *  used there. `now`: the script the list stands at, kept in it when it is one of those (the source has it).
   *  `next`: the list is for a script put before that one, between two: only those that also give that one something
   *  to go on with (what one that does not makes would be left out of the block). */
  const goesBetween = (b: { specs: ScriptBlockSpec[] }, next: ScriptBlockSpec | null | undefined) => (x: Pick<BlockScript, 'source' | 'code'>) => carries(b.specs, specOf(x)) && (!next || blockChainFeeds(specOf(x), next));
  const seriesRows = (b: { specs: ScriptBlockSpec[]; names: string[] }, now?: BlockScriptChoice | null, next?: ScriptBlockSpec | null): ScriptPick[] => {
    const can = goesBetween(b, next), last = b.names[b.names.length - 1] ?? 'the script before it';
    return [
      ...(now && !can(now) ? [ownPick(now, scriptPickInfo(now), `It cannot go on with what ${last} gives.`)] : []),
      ...scripts.filter(can).map(x => ownPick(x, scriptPickInfo(x))),
      ...templatePicks().filter((_, k) => can(TEMPLATES[k])),
    ];
  };
  /** what is wrong with a script of the series as it stands, said in its own frame (null: nothing): it takes no
   *  output of the scripts before it, so the block cannot run; or it takes only a number of theirs, so what it makes
   *  takes the place of what they made. A copy of a template from before the template could take theirs in is told
   *  that the template can now. */
  const stepWarn = (x: (typeof steps)[number], b: { specs: ScriptBlockSpec[]; names: string[] }): ReactNode => {
    if (!x.script || !x.spec || !b.specs.length) return null;
    const taken = x.spec.inputs.flatMap(p => { const t = x.st.takes[p.name], c = t == null ? undefined : blockChainSources(b.specs, p).find(y => y.from === t && !y.input); return c ? [c] : []; });
    const data = givesData(b.specs), able = carries(b.specs, x.spec);
    if (taken.length && (!data || able || taken.some(c => c.port.type.kind !== 'num'))) return null;
    if (able) return taken.length ? null : <>{x.st.name} takes none of what the scripts before it give yet, so it would not go on with it: choose <span className="mono">← …</span> for one of its inputs below.</>;
    const last = b.names[b.names.length - 1], lastSpec = b.specs[b.specs.length - 1], gives = givesText(lastSpec), what = lastSpec?.outputs.find(p => p.type.kind !== 'num');
    const base = x.st.name.replace(/\d+$/, ''), code = x.script.code === 'py' ? 'py' : 'js';
    const newer = TEMPLATES.find(t => t.name === base && t.code === code && t.source !== x.script!.source && carries(b.specs, specOf(t)));
    return <>{x.st.name} cannot go on with what {last} gives ({gives}): it has no input that takes {what ? <span className="mono">{what.name}</span> : 'it'} in
      {taken.length ? <>, only a number of it, so what it makes takes the place of what {last} made</> : goesOn(b.specs, x.spec) ? <>, only a number of it</> : null}.{' '}
      {newer ? <>The template <b>{newer.title}</b> as it is now takes it in: choose it with the button above (its window's tab Templates), and a new copy is added to the project.</>
        : <>A script goes on with it when it declares an input of that type, such as <span className="mono">{code === 'py' ? '#' : '//'} @in source: {(what?.typeText ?? 'byte[]').replace(/\[[^\]]*\]/, '[]').split(' ')[0]}</span>.</>}</>;
  };
  /** the window a script is chosen in, as it is open now: its name, what the script chosen is for, its rows (the
   *  project's and the library's scripts, and the templates: a template's copy goes in the project), the row chosen
   *  now, and what a row chosen does */
  const pickerNow = (): { title: string; hint: ReactNode; items: ScriptPick[]; current: string | null; pick: (key: string) => void } | null => {
    if (!picking) return null;
    if (picking.what === 'first') return {
      title: 'Script', hint: 'The script the block calls: it runs with the inputs given it, and the block holds what it gives.', current: script?.name ?? null,
      items: [...scripts.map(s => ownPick(s, scriptPickInfo(s))), ...templatePicks()],
      pick: v => { if (v.startsWith('+')) { const t = TEMPLATES[Number(v.slice(1))]; if (t) setName(host.addTemplate(t)); } else setName(v); },
    };
    if (picking.what === 'more') {
      const b = before(steps.length), last = lastScript?.name ?? 'it';
      return { title: 'Then another', hint: <>Another script after {last}, in series: it takes what that one gave (a table, graphics, a text) and goes on with it, and the block then writes what the last script gives. Here are the scripts that can take it in: one needs an input of its type.</>, current: null, items: seriesRows(b), pick: v => pickStep(v) };
    }
    if (!('k' in picking)) return null;
    const k = picking.k, x = steps[k];
    if (!x) return null;
    const b = before(k), prev = b.names[b.names.length - 1] ?? 'the script before it';
    if (picking.what === 'step') return { title: `Then ${k + 2}`, hint: <>The script that runs after {prev} and goes on with what it gave. Here are the scripts that can take that in.</>, current: x.script?.name ?? null, items: seriesRows(b, x.script), pick: v => pickStep(v, k) };
    return { title: `A script between ${prev} and ${x.st.name}`, hint: <>A script put into the series here: it takes what {prev} gave and goes on with it, and {x.st.name} then goes on with what it gives. Here are the scripts that can take the one in and give the other something it takes.</>,
      current: null, items: seriesRows(b, null, x.spec), pick: v => pickStep(v, k, true) };
  };
  const picker = pickerNow();
  /** an input's row: its name and type, its field (a number, a name, a table's label, values written out) with the
   *  tables of the source to pick from, and what it reads. `take`: of a script after the first, the list of what it
   *  can take from the scripts before it, in front of the field; one that takes has no field (`from` says whose) */
  const inputRow = (p: BlockPort, i: BlockInputInfo | undefined, value: string, onValue: (v: string) => void, label: string, pickLabel: string, take?: { select: ReactNode; taken: boolean; from: string | null; step?: number }) => {
    const isNum = p.type.kind === 'num', lohi = p.type.kind === 'list' && !!p.type.lohi, list = lohi ? tables.pairs : tables.all;
    // (an input with alternatives: a list of them in place of the field)
    const choices = blockChoices(p.type);
    return (
      // (a table or a record is written out or picked from the source's: it has the whole width)
      <div key={p.name} className={cx('scb-port', !isNum && !choices && 'wide')} role="row">
        <div className="scb-port-name mono" title={`${p.typeText}${p.comment ? ` · ${p.comment}` : ''}`}>{p.name} <TypeWord type={p.typeText} /></div>
        <div className="scb-port-value">
          <div className={cx('scb-port-field', take?.taken && 'taken')} style={take?.step != null ? hueFrom(take.step) : undefined}>
            {take?.select}
            {!take?.taken && <InputChoice choices={choices} value={value} chosen={blockChoiceOf(p.type, value)?.value} own={blockChoiceOf(p.type, p.default ?? '')?.label ?? p.default ?? ''} label={label} bad={!!i?.problem}
              title={`${p.typeText}${p.comment ? `: ${p.comment}` : ''}. The first line is the script's own value; Another value… gives a field to type one in`} onPick={onValue}>
              <input className={cx('mono', i?.problem && 'bad')} aria-label={label} value={value} spellCheck={false} placeholder={p.default ?? (isNum ? 'a number, a name or arithmetic' : 'a table\'s label')} title={isNum ? CALC_TIP : `${TABLE_TIP} ${CALC_TIP}`}
                onChange={e => onValue(e.target.value)} />
            </InputChoice>}
            {!take?.taken && !isNum && !choices && <select aria-label={pickLabel} className="scb-pick" value="" title="The tables of the source: a label with bytes after it, to the next label or the end of its block" onChange={e => { if (e.target.value) onValue(e.target.value); }}>
              <option value="">{list.length ? 'From a table…' : 'The source has no table'}</option>
              {list.map(t => <option key={t.name} value={t.name}>{t.name} · ${h4(t.at)} · {plural(t.bytes, 'byte')}{lohi ? ' each' : ''}</option>)}
            </select>}
          </div>
          <div className={cx('small scb-port-said', i?.problem ? 'warn-text' : 'muted')} aria-label={`${label} reads`}>
            {take?.taken ? (take.from ?? <span className="warn-text">no script before it gives that</span>)
              : i?.problem ?? (i?.shown != null ? <><span className="mono gfs-val">{i.calc == null ? i.shown : i.calc === i.shown ? `= ${i.shown}` : `= ${i.calc} (${i.shown})`}</span>{i.from ? ` · read from ${i.from.label} ($${h4(i.from.at)}, ${plural(i.from.bytes, 'byte')})` : !i.given ? ' · the script\'s own value' : ''}</> : null)}
            {p.comment && !(i?.problem && !take?.taken) ? <span className="scb-cmt"> · {p.comment}</span> : null}
          </div>
        </div>
      </div>
    );
  };
  const problems = fresh ? fresh.plan.problems : prep?.problems ?? [];
  const canRun = !!job && !!prep && !prep.problems.length && !busy;
  const shownLines = fresh?.plan.ok ? fresh.plan.text.replace(/\n$/, '').split('\n') : null;

  return (<>
    <div className="modal-body">
      {kinds}
      <div className="scb-steps gfs">
      <div className="gfs-step" style={hue(0)}>
      <StepHead num={1} title="Script" does={!script ? 'none chosen yet' : spec?.outputs.length ? `makes ${outWords(spec.outputs)}` : 'declares no output'} tip={spec?.outputs.length ? `It gives ${givesText(spec)}` : undefined} />
      <div className="gfs-body">
      <div className="scb-line">
        <ScriptPickButton label="Script" value={script ? name : ''} text={script ? script.name : block?.script ? `${block.script} (no such script)` : 'Choose a script…'} sub={script ? codeWord(script.code) : null} bad={!script && !!block?.script}
          title="The script the block calls. The window it opens has your scripts and the templates, each in its category (sprites, chars, bitmaps, screens, other)" onOpen={() => setPicking({ what: 'first' })} />
        {script?.from === 'project' && <button className="btn small" onClick={() => host.openScript(script.name)} title="Close this and show the script in the Scripts tab">Show the script</button>}
        {script?.from === 'library' && <span className="muted small">from the script library</span>}
      </div>
      {!scripts.length && <p className="muted small scb-none">No script of the project or the library declares an output yet. A script for a block says what it takes and gives in comments (<span className="mono">@in count: word = 256</span>, <span className="mono">@out sine: byte[count]</span>) and gives its outputs with <span className="mono">block.output("sine", values)</span>: the button above has templates to start from.</p>}
      {spec?.about && <p className="small scb-about">{spec.about}</p>}
      {colorNow && <div className="scb-colors" role="group" aria-label="The colours">
        <ColorTableEditor table={colorNow} onChange={changeColors} auto={colorFrames?.auto ?? null} />
        <ColorFramesPreview frames={colorFrames?.frames ?? []} />
        <p className="muted small">{ownTemplate ? 'The frames as the script makes them.' : 'The frames as the template colortable makes them: the script has been changed, Try it shows what it makes.'} Each change is written in its input's field below.</p>
      </div>}
      {spec && script && <>
        {spec.inputs.length > 0 && <div className="scb-ports" role="table" aria-label="Inputs">
          <div className="scb-ports-head small"><b>Inputs</b> <span>· a number, a name of the program or arithmetic with them (<span className="mono">255+23*2-(3+4)</span>, <span className="mono">STEPS*2</span>); a series, a record or a text from a table of the source (its label, <span className="mono">label[16]</span> for so many values) or written out (<span className="mono">[1, 2, $ff]</span>)</span></div>
          {spec.inputs.map(p => inputRow(p, infoOf(p.name), ins[p.name] ?? '', v => setIns(s => ({ ...s, [p.name]: v })), `Input ${p.name}`, `A table for ${p.name}`))}
        </div>}
      </>}
      </div>
      </div>
      {spec && script && <>
        {/* the scripts after it, in series: each with what it takes from the ones before it, and its own values */}
        {steps.map((x, k) => {
          const st = x.st, b = before(k), nth = k + 2;
          const change = (c: Partial<StepState>) => setThen(list => list.map((y, j) => (j === k ? { ...y, ...c } : y)));
          const prev = b.names[b.names.length - 1] ?? 'the script before it', fits = goesBetween(b, x.spec), canBetween = scripts.some(fits) || TEMPLATES.some(fits);
          // (what goes along the line to it: what it takes of the one before it, else that they run in turn)
          const takesNow = (x.spec?.inputs ?? []).flatMap(p => { const c = st.takes[p.name] == null ? undefined : blockChainSources(b.specs, p).find(y => y.from === st.takes[p.name] && !y.input); return c?.step === b.specs.length - 1 ? [c.port] : []; });
          const along = outWords(takesNow), one = new Set(takesNow.map(p => p.name)).size === 1 && !outClass(takesNow[0]).startsWith('gfx:');
          return (<Fragment key={st.key}>
            <StepLink k={k}>{along ? `its ${along} ${one ? 'goes' : 'go'} on to` : 'and then'}</StepLink>
            <div className="gfs-step scb-step" style={hue(k + 1)} role="group" aria-label={`Step ${nth} of the series`}>
              <StepHead num={nth} title="Then" does={`goes on with what ${prev} made`} tip={x.spec?.outputs.length ? `It goes on with what ${prev} made and gives ${givesText(x.spec)}` : undefined} />
              <div className="gfs-body">
              <div className="scb-line">
                <ScriptPickButton label={`Then ${nth}`} value={x.script ? st.name : ''} text={x.script ? st.name : `${st.name} (no such script)`} sub={x.script ? codeWord(x.script.code) : null} bad={!x.script}
                  title={`The script that runs after ${b.names[b.names.length - 1] ?? 'the one before it'} and goes on with what it gave`} onOpen={() => setPicking({ what: 'step', k })} />
                {x.script?.from === 'project' && <button className="btn small" onClick={() => host.openScript(st.name)} title="Close this and show the script in the Scripts tab">Show {st.name}</button>}
                <button className="btn small" aria-label={`Put a script before step ${nth}`} aria-haspopup="dialog" disabled={!canBetween} title={canBetween ? `Put a script into the series between ${prev} and ${st.name}: it goes on with what ${prev} gives, and ${st.name} with what it gives` : `No script can go between ${prev} and ${st.name}: one must take what ${prev} gives and give ${st.name} something it takes`} onClick={() => setPicking({ what: 'between', k })}><Icon name="plus" size={12} />Before</button>
                <button className="btn small" aria-label={`Take step ${nth} out of the series`} title={`Take ${st.name} out of the series: the scripts after it take what the ones before it give, where they can`} onClick={() => dropStep(k)}><Icon name="x" size={12} />Remove</button>
              </div>
              {x.spec?.about && <p className="small scb-about">{x.spec.about}</p>}
              {(() => { const w = stepWarn(x, b); return w ? <p className="small warn-text scb-step-warn" role="alert" aria-label={`What is wrong with step ${nth}`}>{w}</p> : null; })()}
              {x.spec && x.spec.inputs.length > 0 && <div className="scb-ports" role="table" aria-label={`Inputs of ${st.name}`}>
                <div className="scb-ports-head small"><b>Inputs of {st.name}</b> <span>· each takes what a script before it gave (an output of it, or an input of it as it was given), or a value of its own</span></div>
                {x.spec.inputs.map(p => {
                  const from = blockChainSources(b.specs, p), took = st.takes[p.name], known = from.find(c => c.from === took);
                  const takes = (
                    <select aria-label={`Input ${p.name} of ${st.name} takes`} className="scb-take" value={took ?? ''} title={`What ${p.name} is given: what a script before it gave (its output of a name, or its input of one as it was given), or a value written here`}
                      onChange={e => { const v = e.target.value, t = { ...st.takes }; if (v) t[p.name] = v; else delete t[p.name]; change({ takes: t }); }}>
                      <option value="">A value of its own</option>
                      {took && !known && <option value={took}>← {took} (not given by a script before it)</option>}
                      {from.map(c => <option key={c.from} value={c.from}>← {c.from} of {b.names[c.step]}{c.input ? ' (its input)' : ''} · {c.port.typeText}</option>)}
                    </select>
                  );
                  return inputRow(p, stepInfo(k, p.name), st.ins[p.name] ?? '', v => change({ ins: { ...st.ins, [p.name]: v } }), `Input ${p.name} of ${st.name}`, `A table for ${p.name} of ${st.name}`, { select: takes, taken: took != null, step: known?.step, from: known ? `${known.input ? 'as given to' : 'given by'} ${b.names[known.step]} (${known.port.typeText})` : null });
                })}
              </div>}
              </div>
            </div>
          </Fragment>);
        })}
        {spec.outputs.length > 0 && (() => { const can = anyGoesOn(before(steps.length)), last = lastScript?.name ?? 'it'; return (<>
          <StepLink k={steps.length} add>and then</StepLink>
          <div className="gfs-step gfs-add scb-then-add" style={hue(steps.length + 1)}>
            <StepHead num="+" title="Then" does={can ? `another script after ${last}` : `no script takes what ${last} gives yet`} />
            <div className="gfs-body"><div className="scb-line"><ScriptPickButton label="Then another" value="" disabled={!can} text={can ? `Another script goes on with what ${last} gives…` : `No script can go on with what ${last} gives`}
              title={`Another script after ${last}, in series: it takes what that one gave (a table, graphics, a text) and goes on with it. The block then writes what the last script gives. The window has the scripts that can take it in: one needs an input of its type`} onOpen={() => setPicking({ what: 'more' })} /></div></div>
          </div>
        </>); })()}
        {/* what the block writes: the last script's outputs, framed in its colour */}
        <div className="gfs-step scb-outs" style={hue(steps.length)} role="table" aria-label="Outputs">
          <StepHead num={<Icon name="check" size={12} />} title="Outputs" does={`${steps.length ? `of ${lastScript?.name ?? steps[steps.length - 1].st.name}, ` : ''}what the block writes in the source`} />
          <div className="gfs-body">
          <p className="scb-ports-head small">The block writes each ticked one into the source itself, under the label given here, which must be a new name (not one the sources have): a table with <span className="mono">.byte</span>, <span className="mono">.word</span> or <span className="mono">.text</span> lines, a number a constant, code its instructions.</p>
          <div className="scb-ports">
          {lastSpec && lastScript && !lastSpec.outputs.length && <p className="small warn-text scb-none">The script {steps.length ? `${lastScript.name} ` : ''}declares no output: a line <span className="mono">{lastScript.code === 'py' ? '#' : '//'} @out name: type</span> in its code says what it gives.</p>}
          {(lastSpec?.outputs ?? []).map(p => {
            const on = !off.has(p.name), made = fresh?.plan.outputs.find(o => o.name === p.name), lohi = p.type.kind === 'list' && !!p.type.lohi;
            const wrong = on && problems.some(x => x.startsWith(`the output ${p.name}: `));
            return (
              <div key={p.name} className={cx('scb-port', !on && 'off')} role="row">
                <div className="scb-port-name mono">
                  <label className="check" title="Written into the source, or left out"><input type="checkbox" aria-label={`Write ${p.name}`} checked={on} onChange={e => setOff(s => { const n = new Set(s); if (e.target.checked) n.delete(p.name); else n.add(p.name); return n; })} /><span className="mono">{p.name}</span></label>
                  <TypeWord type={p.typeText} />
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
          </div>
        </div>
      </>}
      </div>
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
    {picker && <ScriptPicker title={picker.title} hint={picker.hint} items={picker.items} current={picker.current} onClose={() => setPicking(null)} onPick={p => { setPicking(null); picker.pick(p.key); }}
      noOwn={<>No script of the project or the library {picking?.what === 'first' ? 'declares an output yet' : 'can go on with it'}. A script for a block says what it takes and gives in comments (<span className="mono">@in count: word = 256</span>, <span className="mono">@out sine: byte[count]</span>): the tab Templates has ready ones.</>} />}
    {placing && <AsmInsertAt name={`${GFX_THE[placing.kind].slice(4)} ${placing.plan.outputs.find(o => o.name === firstOut?.name)?.label ?? ''}`.trim()} file={host.file} line={host.at} lang={host.lang} parts={placing.memory.parts} shown={placing.memory.shown}
      gfx={{ kind: placing.kind, size: placing.plan.bytes + placing.plan.code, mc: placing.mc }} music={null} about={<>All of the block of the script <span className="mono">{[script?.name ?? '', ...then.map(x => x.name)].join(' → ')}</span> goes there, and it can run again there.</>}
      plan={to => placedAt(placing.plan, placing.kind, to)} dep={placing.plan} busy={busy ? 'The script is run with the block there…' : null} failed={placing.failed} onInsert={(r, to) => void applyAt(r, to)}
      onClose={() => { if (busy) host.stop(); setPlacing(null); requestAnimationFrame(() => atButton.current?.focus()); }} />}
    <div className="modal-foot">
      <span className="muted small grow">{busy ? 'The script is running…' : 'Nothing goes in the source until the script\'s values fit their types and the sources assemble with the block in them.'}</span>
      {busy && <button className="btn" onClick={host.stop}><Icon name="x" size={13} />Stop</button>}
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn" disabled={!canRun} onClick={() => void runIt()} title="Run the script with these inputs and show the lines it makes; the source is not changed"><Icon name="play" size={13} />Try it</button>
      {givesGfx && <button ref={atButton} className="btn" disabled={!canRun || !world.check || (!!fresh && !fresh.plan.ok)} onClick={() => void askPlace()} title="Run the script, and choose where in memory what it makes is to be, in a map of what is free (as Move… has)">Insert at…</button>}
      <button className="btn primary" disabled={!canRun || (edited && !over) || (!!fresh && !fresh.plan.ok)} onClick={() => void apply()}>{block ? 'Run and update' : 'Run and insert'}</button>
    </div>
  </>);
}
