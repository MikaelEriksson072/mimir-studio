/* The Inspector's Type in an Assembler project (spec 10.7), as in the re-assembler: the type of the block at the caret,
 * given in the sources. The lines it applies to are the Assembler's (asmlink's blockTarget: a mark's, the lines
 * selected, or the data around the caret); a type changes their mark's word, takes the mark away (code) or puts one
 * around them, in the editor (AssemblerView's setBlockType). The types are the re-assembler's Mark as, by its names:
 * text in each encoding, which the mark then says. Shown when those lines' bytes are the Inspector's block's. A sprite
 * or charset block's count is under it (AsmBlockCountRow): − takes its last sprite or char away, + puts an empty one
 * after its last, or a number typed (AssemblerView's setBlockCount, core asmBlockCountEdits). */
import { useEffect, useMemo, useState } from 'react';
import { ASM_TYPE_CHOICES, asmLineSpans, asmTypeChoiceOf, h4, type Addr, type AsmTypeTarget, type ScriptLang } from '@mimir/core';
import { useAsmLink } from '../store/asmlink';

export function AsmBlockType({ blk, lang }: { blk: { start: Addr; end: Addr }; lang: ScriptLang }) {
  const t = useAsmLink(s => s.blockTarget), check = useAsmLink(s => s.check);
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
  return (
    <div className="insp-asm-type">
      <label className="field"><span>Type</span>
        <select aria-label="Type" value={now.id} onChange={e => { const c = ASM_TYPE_CHOICES.find(x => x.id === e.target.value); if (c) useAsmLink.getState().request('blockType', { markKind: c.kind, ...(c.enc ? { markEnc: c.enc } : {}) }); }}>
          {/* (a mark Mark as has no choice for: a lo/hi table the analysis found) */}
          {!ASM_TYPE_CHOICES.some(c => c.id === now.id) && <option value={now.id}>{now.label}</option>}
          {ASM_TYPE_CHOICES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      <p className="muted small">{t.markLine != null
        ? <>{t.file} {lines}, marked on line {t.markLine}: another type changes the mark's word, Code takes the mark away.</>
        : <>{t.file} {lines}: a type puts <span className="mono">{cm} @block …</span> and <span className="mono">{cm} @end</span> around them.</>}</p>
      <AsmBlockCountRow t={t} />
    </div>
  );
}

/** How many sprites or chars a sprite or charset block marked in the sources has, and +/− (or a number typed) to give
 *  it more or fewer: the count asked for is shown until the check has the edit (asmlink's blockCountWant), so a second
 *  click right after the first counts from it. */
function AsmBlockCountRow({ t }: { t: AsmTypeTarget }) {
  const c = useAsmLink(s => s.blockCount), want = useAsmLink(s => s.blockCountWant);
  const [draft, setDraft] = useState<string | null>(null);
  const mine = !!c && c.file === t.file && c.markLine === t.markLine && t.markLine != null;
  const n = mine ? want ?? c!.count : 0;
  // (a number typed is dropped when the block or its count changes)
  useEffect(() => setDraft(null), [n, t.file, t.markLine]);
  if (!mine || !c) return null;
  const one = c.kind === 'sprite' ? 'sprite' : 'char', label = c.kind === 'sprite' ? 'Sprites' : 'Chars', off = !!c.problem;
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
      <p className="muted small">{off ? c.problem : <>{c.unit} bytes each{c.extra ? <> (the last one {c.extra})</> : null}: + puts an empty {one} after the last, − takes the last one away, in the source. The bytes after the block move with it unless a <span className="mono">* =</span> puts them where they are.</>}</p>
    </div>
  );
}
