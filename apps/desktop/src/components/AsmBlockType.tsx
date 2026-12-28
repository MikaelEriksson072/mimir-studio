/* The Inspector's Type in an Assembler project (spec 10.7), as in the re-assembler: the type of the block at the caret,
 * given in the sources. The lines it applies to are the Assembler's (asmlink's blockTarget: a mark's, the lines
 * selected, or the data around the caret); a type changes their mark's word, takes the mark away (code) or puts one
 * around them, in the editor (AssemblerView's setBlockType). The types are the re-assembler's Mark as, by its names:
 * text in each encoding, which the mark then says. Shown when those lines' bytes are the Inspector's block's. A sprite
 * or charset block's count is under it (AsmBlockCountRow): − takes its last sprite or char away, + puts an empty one
 * after its last, or a number typed (AssemblerView's setBlockCount, core asmBlockCountEdits). Every marked block has
 * its Script under them (AsmBlockScriptRow; music and graphics have Move in memory… before it: AsmMoveMusic, AsmMoveGfx): a script that makes its graphics, or its music, data, table, text, words
 * or fill from what it had (core asm-data-scripts.ts), its inputs, and Run (AssemblerView's gfxScriptDo, core asm-gfx-scripts.ts), with the scripts that go on with
 * what it made under it, in series (Then: spec 10.7, Skript i serie); and graphics have their frames
 * played (AsmFramePlayer), scripted or not. Data or a table has Colours (AsmColoursRow): its bytes made the C64's colours by
 * its mark's word `colours`, or by the type of the output of the script that writes it (AssemblerView's
 * setBlockColours); a block of colours has its frames played as raster bars, a colour wash and a row each frame
 * (AsmColourPlayer). */
import { useMemo, type ReactNode } from 'react';
import { ASM_TYPE_CHOICES, asmLineSpans, asmTypeChoiceOf, h4, isAsmGfxKind, isBlockGfx, madeOutType, madeWords, type Addr, type AsmTypeTarget, type ScriptLang } from '@mimir/core';
import { useAsmLink, type AsmScriptDo } from '../store/asmlink';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { STATE_ICON, STATE_WORD } from './AsmScriptsDock';
import { AsmFramePlayer } from './AsmFramePlayer';
import { kindStyle } from '../lib/kindcolor';
import { CountStepper, GfxScriptFields } from './AsmGfxScript';
import { codeWord, type ScriptPick } from '../lib/scriptpick';
import { ColorFramesPreview } from './AsmColorTable';
import type { GfxColors } from '../lib/gfxview';
import { asmColourFrames } from '../lib/asmgfx';

export function AsmBlockType({ blk, look, lang, onLibrary }: { blk: { start: Addr; end: Addr }; look: { mc: boolean; colors: GfxColors }; lang: ScriptLang; /** the data or table block kept in the library, as a colour table or a table */ onLibrary?: () => void }) {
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
    <div className="insp-asm-type" style={kindStyle(t.kind)}>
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
      {isAsmGfxKind(t.kind) && t.markLine != null && <div className="merge-row"><button type="button" className="btn small" onClick={() => useAsmLink.getState().request('moveBlock')}
        title={`To another place in memory: a map shows what the program has where, what is free and the VIC can show, and how $dd00, $d018 and $01 are set there${made ? '. All that the script writes goes with it' : ''}`}><Icon name={t.kind === 'sprite' ? 'sprite' : t.kind === 'charset' ? 'grid' : t.kind === 'bitmap' ? 'image' : 'screen'} size={13} />Move in memory…</button></div>}
      {t.kind === 'music' && t.markLine != null && <div className="merge-row"><button type="button" className="btn small" disabled={made} onClick={() => useAsmLink.getState().request('moveBlock')}
        title={made ? `${byWord[0].toUpperCase()}${byWord.slice(1)} ${by.length > 1 ? 'write' : 'writes'} the music: take the script away (Script → No script) to move it` : 'The player and its data to another place in memory: a map shows what the program has where, and what is free'}><Icon name="music" size={13} />Move in memory…</button></div>}
      <AsmBlockCountRow t={t} made={made ? by.join(' → ') : null} />
      <AsmBlockScriptRow t={t} lang={lang} span={span} look={look} />
      {t.colours && (t.kind === 'table' || t.kind === 'data') && <AsmColourPlayer t={t} />}
      {onLibrary && (t.kind === 'table' || t.kind === 'data' || t.kind === 'words') && <div className="merge-row"><button type="button" className="btn small" onClick={onLibrary}
        title={`Keep the ${t.colours ? 'colour table' : 'table'} in the library (the Library tab), for every project: Insert block puts it in a source from there`}><Icon name="library" size={13} />Add to library</button></div>}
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
      <label className="check"><input type="checkbox" aria-label="Colours" checked={on} disabled={!can} onChange={e => useAsmLink.getState().request('blockColours', { colours: e.target.checked })} /><span>Colours<i className="c64-strip" aria-hidden="true" /></span></label>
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

/**
 * The Inspector's Script of a block (spec 10.7, Grafik ur ett skript, Skript för alla blocktyper): the script that makes
 * its graphics or its data, chosen from those of the project and the library that make its kind, or a new one to start from. With
 * one: how the block stands, ▶ Run, Edit… (the script block's dialog), and the script's inputs, each a field: a value
 * typed (Enter) runs the script with it, and the block's lines grow or shrink with what it makes. The fields are
 * GfxScriptFields, which Insert block has too (AsmGfxScript.tsx): here each choice changes the source and runs.
 */
function AsmBlockScriptRow({ t, lang, span, look }: { t: AsmTypeTarget; lang: ScriptLang; span: { start: Addr; end: Addr }; look: { mc: boolean; colors: GfxColors } }) {
  const b = useAsmLink(s => s.blockScript);
  const mine = !!b && b.file === t.file && b.markLine === t.markLine;
  const rows = useMemo(() => (b ? { first: [...b.choices.map(c => c.row), ...b.starters.map(x => x.row)], movers: [...b.movers.map(c => c.row), ...b.moverStarters.map(x => x.row)] } : { first: [], movers: [] }), [b?.choices, b?.starters, b?.movers, b?.moverStarters]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!mine || !b) return null;
  const sb = b.sb;
  const g = madeWords(b.gfx), gfx = isBlockGfx(b.gfx) ? b.gfx : null, dataIn = sb?.data ? sb.ins.find(i => i.name === sb.data) ?? null : null, cm = lang === '64tass' ? ';' : '//', ask = (d: AsmScriptDo) => useAsmLink.getState().request('blockScript', { scriptDo: d });
  const listed = new Set(b.choices.map(c => c.name));
  /** a script's language, as a button says it after its name (a script that is not there: nothing) */
  const langOf = (name: string) => { const c = b.choices.find(x => x.name === name) ?? b.movers.find(x => x.name === name); return c ? codeWord(c.code) : null; };
  /** a row of the window chosen for the series: a script by its name, or a template (a copy is added to the project) */
  const then = (row: ScriptPick, step?: number, insert = false) => {
    const at = step == null ? {} : { step, ...(insert ? { insert } : {}) };
    if (row.from === 'template') ask({ do: 'thenTemplate', name: row.name, code: row.code, ...at });
    else ask({ do: 'then', script: row.name, ...at });
  };
  const mono = (x: string) => <span className="mono">{x}</span>;
  return (
    <GfxScriptFields gfx={b.gfx} cm={cm} busy={b.busy} first={rows.first} movers={rows.movers} stuck={sb?.state === 'broken'}
      script={sb ? { script: sb.script, key: listed.has(sb.script) ? sb.script : null, known: listed.has(sb.script), lang: langOf(sb.script), ins: sb.ins } : null}
      then={sb ? sb.then.map(st => { const known = b.movers.some(c => c.name === st.script); return { script: st.script, key: known ? st.script : null, known: known || !!st.from, lang: known ? langOf(st.script) : null, ins: st.ins }; }) : []}
      onScript={row => { if (row.from === 'template') ask({ do: 'template', name: row.name, code: row.code }); else ask({ do: sb ? 'switch' : 'add', script: row.name }); }}
      onNoScript={() => ask({ do: 'remove' })} onNew={code => ask({ do: 'new', code })} onThen={then} onThenRemove={step => ask({ do: 'thenRemove', step })}
      onInput={(step, name, value) => ask({ do: 'input', name, value, ...(step ? { step } : {}) })}
      none={<>
        <p className="muted small">{!gfx
          ? <>A script can make the block's {g.many} from the ones it has: it is given them as its input {mono('data')} ({mono('block.inputs.data')}) and gives the block's lines with {mono('block.output("data", …)')} ({mono(`${cm} @out data: ${madeOutType(b.gfx)}`)}). The ones the block has now stay in the source beside it, so every run starts from them. New script starts from one that gives them back as they are{b.choices.length + b.starters.length ? '; a script that takes nothing in makes its own in their place' : ''}.</>
          : b.choices.length
          ? <>A script can make the block's {g.many}: its lines are then what the script makes, as many as it makes (the label stays). What the block has now is replaced, one step to undo.</>
          : <>No script of the project or the library makes {g.many} yet: one says so with <span className="mono">{cm} @out frames: {madeOutType(b.gfx)}</span> and gives them with <span className="mono">block.output("frames", …)</span>. New script starts from one{b.starters.length > 0 ? <>, and a template to start from is one ready made ({new Set(b.starters.map(x => x.name)).size} animations, in JavaScript and Python, added to the project)</> : null}.</>}</p>
        {gfx && <AsmFramePlayer b={b} gfx={gfx} span={span} look={look} />}
      </>}
      status={sb && <>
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
      </>}
      stepButtons={k => { const st = sb?.then[k]; return st?.from === 'project' ? <button type="button" className="btn small" onClick={() => ask({ do: 'show', step: k + 1 })} title="Show the script in the Scripts tab">Show {st.script}</button> : null; }}>
      {sb && <>
        {gfx && <AsmFramePlayer b={b} gfx={gfx} span={span} look={look} />}
        {dataIn?.given && <p className="small" aria-label="The block's own data">{/^[["']/.test(dataIn.text) ? <>The block's own {g.many} are written in the input {mono(dataIn.name)}: change them there.</> : <>The block's own {g.many} are {mono(dataIn.text)} in the source: change them there, then Run.</>} The script has them in {mono(`block.inputs.${dataIn.name}`)}.</p>}
        <p className="muted small">{sb.then.length ? <>The scripts run in series, each with what the one before it made, and the last one writes {sb.outs.map(o => o.label).join(', ') || 'nothing'} ({[sb.script, ...sb.then.map(x => x.script)].join(' → ')}, line {sb.line}).</> : <>The script writes {sb.outs.map(o => o.label).join(', ') || 'nothing'} ({sb.script} line {sb.line}).</>} Its lines grow and shrink with what {sb.then.length ? 'they make' : 'it makes'}: change them in the script or its inputs, not by hand.</p>
      </>}
    </GfxScriptFields>
  );
}

/** How many sprites or chars a sprite or charset block marked in the sources has, and +/− (or a number typed) to give
 *  it more or fewer: the count asked for is shown until the check has the edit (asmlink's blockCountWant), so a second
 *  click right after the first counts from it. The stepper is CountStepper, which Insert block has too. */
function AsmBlockCountRow({ t, made }: { t: AsmTypeTarget; made: string | null }) {
  const c = useAsmLink(s => s.blockCount), want = useAsmLink(s => s.blockCountWant);
  const mine = !!c && c.file === t.file && c.markLine === t.markLine && t.markLine != null;
  if (!mine || !c) return null;
  const n = want ?? c.count;
  const one = c.kind === 'sprite' ? 'sprite' : 'char', label = c.kind === 'sprite' ? 'Sprites' : 'Chars';
  // (a block a script makes: as many as the script makes, which its inputs say)
  const problem = made ? `The script ${made} makes the ${one}s: as many as it makes, which it or its inputs say.` : c.problem, off = !!problem;
  return (
    <div className="insp-asm-count">
      <CountStepper label={label} one={one} n={n} max={c.max} off={off} onAsk={v => useAsmLink.getState().request('blockCount', { count: v })}
        after={<span className="muted small mono">${h4(c.start)}–${h4(c.start + n * c.unit - 1)}</span>} />
      <p className="muted small">{off ? problem : <>{c.unit} bytes each{c.extra ? <> (the last one {c.extra})</> : null}: + puts an empty {one} after the last, − takes the last one away, in the source. The bytes after the block move with it unless a <span className="mono">* =</span> puts them where they are.</>}</p>
    </div>
  );
}
