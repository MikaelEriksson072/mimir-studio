/* Import in the Library tab (spec 10.6): plain bytes (.bin, .raw, .prg) do not say whether they are sprites, a charset,
 * colours or a table. The dialog shows each such file drawn as what Mimir takes it for, to be changed or left out. */
import { useMemo, useState } from 'react';
import { CONV_FORMATS, libraryImport } from '@mimir/core';
import { itemWhat, LIB_COLORS, LIB_KIND } from '../lib/library';
import type { ImportFile } from '../lib/library-import';
import { Modal } from './Modal';
import { LibraryThumb } from './LibraryThumb';

export function LibraryImportModal({ files, onImport, onClose }: { files: readonly ImportFile[]; onImport: (files: ImportFile[]) => void; onClose: () => void }) {
  const [list, setList] = useState<readonly ImportFile[]>(files);
  const asked = files.map((f, i) => ({ f, i })).filter(({ f }) => f.kinds.length > 1), sure = files.length - asked.length;
  const n = list.filter(f => f.kind).length;
  return (
    <Modal title="Import to the library" onClose={onClose} className="lib-add lib-import">
      <div className="modal-body">
        <p className="muted small">{asked.length === 1 ? 'This file does' : 'These files do'} not say what {asked.length === 1 ? 'it is' : 'they are'}: pick the kind that looks right.{sure ? ` ${sure} other file${sure === 1 ? ' says' : 's say'} it and go${sure === 1 ? 'es' : ''} in too.` : ''}</p>
        <ul className="lib-import-list" aria-label="Files to import">
          {asked.map(({ i }) => <ImportRow key={i} file={list[i]} onKind={kind => setList(l => l.map((x, k) => (k === i ? { ...x, kind } : x)))} />)}
        </ul>
      </div>
      <div className="modal-foot"><span className="grow" /><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!n} onClick={() => onImport([...list])}>{n === 1 ? 'Import 1 file' : `Import ${n} files`}</button></div>
    </Modal>
  );
}

function ImportRow({ file, onKind }: { file: ImportFile; onKind: (k: ImportFile['kind']) => void }) {
  const { kind, name, bytes } = file;
  const item = useMemo(() => { const r = kind ? libraryImport(kind, name, bytes) : null; return r && !('problem' in r) ? { kind: r.kind, data: r.data, mc: r.mc, conv: r.conv, pic: r.pic, file: `x.${r.format ? CONV_FORMATS[r.format].ext : ''}` } : null; }, [kind, name, bytes]);
  return (
    <li className="lib-import-row">
      <div className="lib-import-pic">{item && <LibraryThumb item={item} mc={!!item.mc} colors={LIB_COLORS} per={item.kind === 'chars' ? 16 : 4} count={item.kind === 'chars' ? 64 : 8} scale={1} max={160} label={`${name}: ${itemWhat(item)}`} />}</div>
      <div className="lib-import-what"><span className="mono">{name}</span><span className="muted small">{item ? itemWhat(item) : 'not imported'}</span></div>
      <select aria-label={`What ${name} is`} value={kind ?? ''} onChange={e => onKind((e.target.value || null) as ImportFile['kind'])}>
        {file.kinds.map(k => <option key={k} value={k}>{LIB_KIND[k].folder}</option>)}
        <option value="">Leave it out</option>
      </select>
    </li>
  );
}
