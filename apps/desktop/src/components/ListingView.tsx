/**
 * The listing's view (spec 10, Listningens vy): Data as code, Offset, Cycles, the Text columns, the graphs of data
 * (spec 10, Grafer av data) and the left column,
 * in a box under an icon in the listing's top right corner, so that they are seen to be the listing's own. They were
 * buttons in the editor's tab row, beside the tabs of every view. The box is the C64 screen's Views box: a switch, a word
 * and a line of what it shows for each; a click outside or Esc closes it, Esc giving the keys back to the listing.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { useUi } from '../store/ui';
import { ViewSwitch } from './ScriptScreen';

export function ListingView({ focusList }: { focusList: () => void }) {
  const set = useUi(s => s.set);
  const dataAsCode = useUi(s => s.dataAsCode), offsets = useUi(s => s.offsets), cycles = useUi(s => s.cycles), textCols = useUi(s => s.textCols), gutter = useUi(s => s.gutter), dataGraphs = useUi(s => s.dataGraphs);
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  // (the latest, without opening the box again on every render of its host)
  const focus = useRef(focusList); focus.current = focusList;
  useEffect(() => {
    if (!at) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null); };
    // (Esc closes the box, not the listing's Back)
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAt(null); focus.current(); } };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc, true);
    box.current?.querySelector<HTMLInputElement>('input')?.focus();
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc, true); };
  }, [at]);
  const open = () => {
    if (at) { setAt(null); return; }
    const r = btn.current?.getBoundingClientRect();
    if (r) setAt({ top: r.bottom + 4, right: Math.max(4, window.innerWidth - r.right) });
  };
  return (
    <>
      <button ref={btn} className="list-view-btn" aria-label="Listing view" aria-haspopup="dialog" aria-expanded={!!at}
        title="The listing's view: Data as code, Offset, Cycles, the Text columns (V), the graphs of data and the left column (address or line)" onClick={open}>
        <Icon name="sliders" size={14} /><Icon name="down" size={11} />
      </button>
      {at && createPortal(
        <div ref={box} className="c64s-views list-view" role="dialog" aria-label="Listing view" style={{ top: at.top, right: at.right, maxHeight: `calc(100vh - ${at.top + 8}px)` }}>
          <div className="c64s-views-head" role="presentation">In the listing</div>
          <ViewSwitch label="Data as code" word="Data as code" note="Blocks that are not code disassembled, to find code marked as data" on={dataAsCode} set={v => set({ dataAsCode: v })}
            title="Data as code: show every block that is not code disassembled, to find code that is marked as data. The export does not change." />
          <ViewSwitch label="Offset" word="Offset" note="Where each byte is in the file it was opened from, left of the address" on={offsets} set={v => set({ offsets: v })}
            title="Offset: show where each byte is in the file it was opened from (+000050), left of the address, as SourceGen does: a PRG's after its load address, a cartridge's in the .crt, a snapshot's in the .vsf" />
          <ViewSwitch label="Cycles" word="Cycles" note="The 6510 cycles of every instruction; select a range to count it" on={cycles} set={v => set({ cycles: v })}
            title="Cycles: show the 6510 cycles of every instruction. Select a range, or click a block header, to count it; click a branch's cycles to mark it taken." />
          <ViewSwitch label="Text columns" word="Text" note="Each line's bytes as PETSCII and as screen codes, at its right (V)" on={textCols} set={v => set({ textCols: v })}
            title="Text: each line's bytes as PETSCII and as screen codes, in two columns at its right, so text among code (or code among text) shows on the line. With Data as code on, every block is code with its bytes and text (V)" />
          <ViewSwitch label="Data graphs" word="Graphs" note="A graph of each data block's values under its header: sine tables, curves, ramps" on={dataGraphs} set={v => set({ dataGraphs: v })}
            title="Graphs: a small box under the header of each block of data (bytes, a table, words, a lo/hi table) draws its values as a curve, so a sine table or a ramp shows at a glance; signed when that makes the curve smoother. A click on the curve picks the value's byte, a drag along it selects values. The Assembler's Graphs button is the same switch" />
          <div className="c64s-views-head" role="presentation">Left column</div>
          <div className="list-view-col">
            <div className="seg" role="group" aria-label="Left column" title="Left column of the listing: memory address or line number in the .asm file">
              {([['addr', 'Address'], ['line', 'Line']] as const).map(([k, l]) => <button key={k} className={cx(gutter === k && 'on')} aria-pressed={gutter === k} onClick={() => set({ gutter: k })}>{l}</button>)}
            </div>
            <span className="c64s-view-note">The memory address, or the line in the .asm file</span>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
