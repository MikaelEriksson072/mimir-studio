/* The Assembler's Delete… of a script block (spec 10.7, Skriptblock → Ta bort): asked from the lens over the block
 * (✕ Delete…), from its row in Scripts in the code (the bin, or right-click → Delete…). Before anything goes, every
 * place in the sources that names what the block's lines define is shown (core scriptBlockRemoval: code, and the inputs
 * of the other script blocks), each a click away, and it asks whether to delete it. Delete takes its lines out of the
 * editor, one step to undo (AssemblerView's deleteBlock). */
import type { ReactNode } from 'react';
import type { AsmScriptBlock, ScriptBlockRef, ScriptBlockRemoval } from '@mimir/core';
import { Modal } from './Modal';
import { Icon } from '../lib/icons';

/** a reference's line with the name it names marked */
function RefText({ r }: { r: ScriptBlockRef }): ReactNode {
  const m = new RegExp(`(^|[^\\w])(${r.name})(?!\\w)`).exec(r.text);
  if (!m) return r.text;
  const at = m.index + m[1].length;
  return <>{r.text.slice(0, at)}<mark>{r.name}</mark>{r.text.slice(at + r.name.length)}</>;
}

export function AsmDeleteBlock({ block: b, removal: r, onGo, onDelete, onClose }: {
  block: AsmScriptBlock; removal: ScriptBlockRemoval;
  /** a reference clicked: shown in its source (the block stays) */
  onGo: (file: string, line: number) => void;
  onDelete: () => void; onClose: () => void;
}) {
  const script = b.script || '(no script)', n = r.refs.length, names = r.names.join(', ');
  const them = r.names.length === 1 ? 'it' : 'them';
  return (
    <Modal title={`Delete the script block ${script}?`} onClose={onClose} className="asm-delete-block">
      <div className="modal-body">
        <p>
          {b.file} lines {r.from}–{r.to}: the block's head (<span className="mono">@script</span>, its inputs and outputs)
          {b.made ? ' and the lines its script wrote' : ''}{names ? <>, which define <span className="mono">{names}</span></> : null}.
          Ctrl+Z in the editor puts it back.
        </p>
        <div className="sec-sub">{n ? `${n} reference${n === 1 ? '' : 's'}` : 'References'}</div>
        {n > 0
          ? <ul className="adb-refs" aria-label="References">
            {r.refs.map(x => (
              <li key={`${x.file}:${x.line}:${x.col}:${x.name}`}>
                <button type="button" className="adb-ref" onClick={() => onGo(x.file, x.line)} title={`Go to ${x.file} line ${x.line} (the block is not deleted)`}>
                  <span className="mono adb-at">{x.file}:{x.line}</span>
                  <span className="mono adb-text"><RefText r={x} /></span>
                  {x.input && <span className="muted small adb-in">the input {x.input.name} of the script block {x.input.script} (line {x.input.block})</span>}
                </button>
              </li>
            ))}
          </ul>
          : <p className="muted small" role="status">{names ? <>Nothing else in the sources names <span className="mono">{names}</span>: the program does not miss {them}.</> : 'The block defines no names yet: it has not been run.'}</p>}
        {n > 0 && <p className="warn-text small" role="status">With the block gone, {n === 1 ? 'this place names' : `these ${n} places name`} what is no more: the program does not assemble until {n === 1 ? 'it is' : 'they are'} changed.</p>}
      </div>
      <div className="modal-foot">
        <span className="grow">Are you sure you want to delete it?</span>
        <button className="btn" onClick={onClose} autoFocus>Cancel</button>
        <button className="btn danger" onClick={onDelete}><Icon name="trash" size={13} />Delete</button>
      </div>
    </Modal>
  );
}
