/* The Assembler's Delete of several files chosen in the list (spec 10.7, Flera filer valda): what goes is listed first, each
 * file and folder (with how many files it holds) and the main file said, and it asks. They go to the Recycle Bin. */
import { Modal } from './Modal';
import { fileIcon } from './AsmTree';
import { Icon } from '../lib/icons';
import type { AsmEntry } from '../../shared/ipc';

export function AsmDeleteFiles({ items, entries, main, onDelete, onClose }: {
  /** what is deleted: no entry is in a folder that is among them */
  items: readonly AsmEntry[];
  entries: readonly AsmEntry[];
  main: string | null;
  onDelete: () => void; onClose: () => void;
}) {
  const what = pickedText(items);
  const mainGoes = main != null && items.some(e => e.path === main || main.startsWith(`${e.path}/`));
  return (
    <Modal title={`Delete ${what}?`} onClose={onClose} className="asm-delete-block">
      <div className="modal-body">
        <p>{items.length === 1 ? 'It goes' : 'They go'} to the Recycle Bin, where {items.length === 1 ? 'it' : 'they'} can be restored from.</p>
        <ul className="adb-refs adb-files" aria-label="What is deleted">
          {items.map(e => {
            const n = e.dir ? entries.filter(x => !x.dir && x.path.startsWith(`${e.path}/`)).length : 0;
            return <li key={e.path}><Icon name={e.dir ? 'folder' : fileIcon(e.path)} size={13} /><span className="mono">{e.path}</span>
              {e.dir && <span className="muted small">{n ? `with all in it: ${n} file${n === 1 ? '' : 's'}` : 'a folder'}</span>}
              {e.path === main && <span className="asm-main">main</span>}</li>;
          })}
        </ul>
        {mainGoes && <p className="warn-text small" role="note">{main} is the main file, the one Run and Build build.</p>}
      </div>
      <div className="modal-foot">
        <span className="grow" />
        <button className="btn" onClick={onClose} autoFocus>Cancel</button>
        <button className="btn danger" onClick={onDelete}><Icon name="trash" size={13} />Delete</button>
      </div>
    </Modal>
  );
}

/** what is chosen, counted: `3 files`, `1 folder`, `2 files and 1 folder` */
export function pickedText(items: readonly AsmEntry[]): string {
  const dirs = items.filter(e => e.dir).length, files = items.length - dirs;
  return [files ? `${files} file${files === 1 ? '' : 's'}` : '', dirs ? `${dirs} folder${dirs === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
}
