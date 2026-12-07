/* The KERNAL tab of the Assembler's output (spec 10.7): every KERNAL routine a program calls — the jump table at
 * $ff81-$fff3, then those programs call where they are in the ROM — with what each does, is called with and gives back
 * (the hover's), found by a name, an address or words; a double-click, Enter or Insert puts the call in the code at the
 * caret: `jsr CHROUT` (kernal.asm names it, the main file imports that) or `jsr $ffd2`, with the loads of what it is
 * called with before it when asked (core asm-calls.ts). */
import { useEffect, useMemo, useRef, useState } from 'react';
import { asmCallLines, h4, inJumpTable, kernalCalls, type HwRoutine, type ScriptLang } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { useAssembler } from '../store/assembler';

export interface AsmCallInsert { name: boolean; regs: boolean }

export function AsmKernalPane({ lang, onInsert }: { lang: ScriptLang; onInsert: (r: HwRoutine, o: AsmCallInsert) => void }) {
  const calls = useMemo(() => kernalCalls(), []);
  const callName = useAssembler(s => s.callName), callRegs = useAssembler(s => s.callRegs), set = useAssembler(s => s.set);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<number>(0xffd2);
  // (found by a name first, then by an address, then by words in what it does; in the list's order within each)
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase().replace(/^\$/, '');
    if (!t) return calls;
    const rank = (c: HwRoutine) => (c.name.toLowerCase().startsWith(t) ? 0 : c.name.toLowerCase().includes(t) ? 1 : h4(c.addr).includes(t) ? 2 : `${c.title} ${c.desc}`.toLowerCase().includes(t) ? 3 : 9);
    return calls.map((c, i) => ({ c, i, k: rank(c) })).filter(x => x.k < 9).sort((a, b) => a.k - b.k || a.i - b.i).map(x => x.c);
  }, [calls, q]);
  const cur = shown.find(c => c.addr === sel) ?? shown[0] ?? null;
  const lines = cur ? asmCallLines(cur, lang, { name: callName, regs: callRegs, indent: '' }) : [];
  const insert = (r: HwRoutine | null) => { if (r) onInsert(r, { name: callName, regs: callRegs }); };
  const list = useRef<HTMLDivElement>(null);
  // (the call chosen in view as the arrows step through the list)
  useEffect(() => { list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [cur?.addr]);
  const step = (by: number) => { if (!shown.length) return; const i = Math.max(0, shown.findIndex(c => c.addr === cur?.addr)); setSel(shown[Math.max(0, Math.min(shown.length - 1, i + by))].addr); };
  const row = (c: HwRoutine) => (
    <div key={c.addr} role="option" aria-selected={c.addr === cur?.addr} aria-label={c.name} className={cx('ak-row', c.addr === cur?.addr && 'on')}
      onClick={() => setSel(c.addr)} onDoubleClick={() => insert(c)} title={`${c.title}: a double-click puts the call in the code at the caret`}>
      <span className="mono ak-name">{c.name}</span><span className="mono muted ak-addr">${h4(c.addr)}</span><span className="ak-title">{c.title}</span>
    </div>
  );
  // (the groups only when nothing is looked for: a search lists the best found first)
  const table = q.trim() ? shown : shown.filter(inJumpTable), rom = q.trim() ? [] : shown.filter(c => !inJumpTable(c));
  return (
    <div className="ak">
      <div className="ak-bar">
        <input className="ak-find" aria-label="Find a KERNAL call" placeholder="Find a call: a name, an address or words (chrout, $ffd2, cursor)" value={q} spellCheck={false}
          onChange={e => { setQ(e.target.value); setSel(-1); }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); insert(cur); } else if (e.key === 'ArrowDown') { e.preventDefault(); step(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); } }} />
        <div className="seg" role="radiogroup" aria-label="Put in as">
          <button role="radio" aria-checked={callName} className={cx(callName && 'on')} onClick={() => set({ callName: true })} title="By its name: kernal.asm beside the main file names it (written as calls are put in), and the main file imports that. The tab starts as Settings → Assembler project says">jsr CHROUT</button>
          <button role="radio" aria-checked={!callName} className={cx(!callName && 'on')} onClick={() => set({ callName: false })} title="By its address, its name in a comment after it. The tab starts as Settings → Assembler project says">jsr $ffd2</button>
        </div>
        <label className="check small" title="Before the call the loads of what it is called with (lda #$00, ldx #< / ldy #>, clc …), each with what it is for, and after it what it gives back"><input type="checkbox" checked={callRegs} onChange={e => set({ callRegs: e.target.checked })} /><span>With its registers</span></label>
        <span className="muted small grow">{shown.length} of {calls.length}</span>
      </div>
      <div className="ak-body">
        <div className="ak-list" role="listbox" aria-label="The KERNAL's calls" ref={list}>
          {table.length > 0 && !q.trim() && <div className="ak-group muted small">The jump table, $ff81-$fff3: the same in every KERNAL</div>}
          {table.map(row)}
          {rom.length > 0 && <div className="ak-group muted small">In the ROM, called where they are</div>}
          {rom.map(row)}
          {!shown.length && <p className="muted small ak-none">No call has "{q}" in it.</p>}
        </div>
        {cur && <div className="ak-detail" aria-label="The call chosen">
          <div className="ak-head"><b className="mono">{cur.name}</b><span className="mono muted">${h4(cur.addr)}</span><span>{cur.title}</span><span className="grow" />
            <button className="btn primary small" onClick={() => insert(cur)} title="Put the lines in the code at the caret (Enter in the find box, or a double-click on a call, does too)"><Icon name="plus" size={13} />Insert at the caret</button></div>
          <pre className="ak-preview mono small" aria-label="The lines put in">{lines.join('\n')}</pre>
          <p className="small">{cur.desc}</p>
          <dl className="kv small">
            {cur.inputs.length > 0 && <><dt>Call with</dt><dd>{cur.inputs.map(i => <div key={i.reg}><span className="mono">{i.reg}</span> {i.desc}</div>)}</dd></>}
            {cur.outputs.length > 0 && <><dt>Gives back</dt><dd>{cur.outputs.map(i => <div key={i.reg}><span className="mono">{i.reg}</span> {i.desc}</div>)}</dd></>}
            <dt>Changes</dt><dd>{cur.changes || 'nothing'}</dd>
            {cur.first && <><dt>Call first</dt><dd>{cur.first}</dd></>}
            {cur.errors && <><dt>Errors</dt><dd>{cur.errors}</dd></>}
            {cur.via != null && <><dt>Through</dt><dd className="mono">${h4(cur.via)}</dd></>}
          </dl>
        </div>}
      </div>
    </div>
  );
}
