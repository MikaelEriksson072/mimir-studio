/* The Inspector's Type in an Assembler project (spec 10.7), as in the re-assembler: the type of the block at the caret,
 * given in the sources. The lines it applies to are the Assembler's (asmlink's blockTarget: a mark's, the lines
 * selected, or the data around the caret); a type changes their mark's word, takes the mark away (code) or puts one
 * around them, in the editor (AssemblerView's setBlockType). Shown when those lines' bytes are the Inspector's block's. */
import { useMemo } from 'react';
import { ASM_MARK_CHOICES, asmLineSpans, kindInfo, type Addr, type BlockKind, type ScriptLang } from '@mimir/core';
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
  const cm = lang === '64tass' ? ';' : '//';
  const lines = t.from === t.to ? `line ${t.from}` : `lines ${t.from}–${t.to}`;
  return (
    <div className="insp-asm-type">
      <label className="field"><span>Type</span>
        <select aria-label="Type" value={t.kind ?? 'code'} onChange={e => useAsmLink.getState().request('blockType', { markKind: e.target.value as BlockKind })}>
          {ASM_MARK_CHOICES.map(k => <option key={k} value={k}>{k === 'code' ? 'Code (no mark)' : kindInfo(k).label}</option>)}
        </select>
      </label>
      <p className="muted small">{t.markLine != null
        ? <>{t.file} {lines}, marked on line {t.markLine}: another type changes the mark's word, Code takes the mark away.</>
        : <>{t.file} {lines}: a type puts <span className="mono">{cm} @block …</span> and <span className="mono">{cm} @end</span> around them.</>}</p>
    </div>
  );
}
