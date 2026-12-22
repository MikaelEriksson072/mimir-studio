/* A table of the library (spec 10.6, Färgtabeller och tabeller) shown and said what it is: a colour table played as the
 * Inspector plays one, with its colours a row (a frame of an animation each), a table of values as its curve, with
 * whether they are bytes, words or a table of low and one of high bytes. The Add to library dialog and the Library
 * tab's item beside the cards both have it. */
import { useEffect, useMemo, useState } from 'react';
import { libraryColourRows, LIBRARY_ROW_MAX, type AsmDataAs } from '@mimir/core';
import { itemWhat, LIB_COLORS } from '../lib/library';
import { cx } from '../lib/util';
import { ColorFramesPreview } from './AsmColorTable';
import { LibraryThumb } from './LibraryThumb';

/** what a table is said to be: colours or values, the colours a row (null: it is one row), how values are written */
export interface TableLook { kind: 'colours' | 'tables'; row: number | null; as: AsmDataAs }

const AS: { id: AsmDataAs; label: string; title: string }[] = [
  { id: 'bytes', label: 'Bytes', title: 'A value a byte: .byte lines' },
  { id: 'words', label: 'Words', title: 'A value two bytes, the low one first: .word lines' },
  { id: 'lohi', label: 'Low/high byte tables', title: 'Values of 16 bits (kept with the low byte first), written in a source as a table of their low bytes and one of their high bytes' },
];

export function LibraryTable({ data, look, onLook, label, pickKind = false }: {
  data: Uint8Array; look: TableLook; onLook: (l: TableLook) => void;
  /** what it is called, for its picture's label */
  label: string;
  /** colours or values can be picked (Add to library; an item of the library is what its folder says) */
  pickKind?: boolean;
}) {
  const rows = useMemo(() => libraryColourRows({ data, row: look.row ?? undefined }), [data, look.row]);
  const item = useMemo(() => ({ kind: look.kind, data, as: look.as, row: look.row ?? undefined }), [data, look]);
  const over = useMemo(() => data.some(v => v > 15) && data.some(v => v & 15), [data]);
  const [text, setText] = useState(look.row ? String(look.row) : '');
  useEffect(() => setText(t => (Number(t) || null) === look.row ? t : look.row ? String(look.row) : ''), [look.row]);
  const setRow = (t: string) => {
    const d = t.replace(/[^\d]/g, ''), n = Number(d);
    setText(d);
    onLook({ ...look, row: n >= 1 && n <= LIBRARY_ROW_MAX && n < data.length ? n : null });
  };
  return (
    <div className="lib-table">
      {pickKind && <div className="lib-table-row" role="radiogroup" aria-label="What the bytes are">
        <label className="check" title="Raster bars, a colour wash, a fade: each byte one of the C64's 16 colours"><input type="radio" name="lib-table-kind" checked={look.kind === 'colours'} onChange={() => onLook({ ...look, kind: 'colours' })} /><span>A colour table</span></label>
        <label className="check" title="A sine or another curve, speeds, addresses: numbers"><input type="radio" name="lib-table-kind" checked={look.kind === 'tables'} onChange={() => onLook({ ...look, kind: 'tables' })} /><span>A table of values (a sine, a curve)</span></label>
      </div>}
      {look.kind === 'colours' ? <>
        <div className="lib-table-row">
          <label className="gfxv-field small" title="How many colours a frame of an animation has: the table is then rows of so many, a frame each. Empty: it is one table of colours">Colours a frame
            <input className="mono lib-table-n" aria-label="Colours a frame" value={text} placeholder="all" spellCheck={false} onChange={e => setRow(e.target.value)} /></label>
          <span className="muted small">{itemWhat(item)}</span>
        </div>
        <ColorFramesPreview frames={rows} label={`${label}: the colours played`} compact />
        {over && <p className="muted small lib-table-note">Some bytes are more than a colour (over 15): the colour is the low four bits, the byte is kept as it is.</p>}
      </> : <>
        <div className="lib-table-row" role="radiogroup" aria-label="Its values are">
          {AS.map(a => <label key={a.id} className={cx('check', a.id !== 'bytes' && data.length % 2 === 1 && 'muted')} title={a.title}>
            <input type="radio" name={`lib-table-as-${pickKind ? 'add' : 'item'}`} checked={look.as === a.id} disabled={a.id !== 'bytes' && data.length % 2 === 1} onChange={() => onLook({ ...look, as: a.id })} /><span>{a.label}</span></label>)}
        </div>
        <div className="lib-table-curve"><LibraryThumb item={item} per={1} mc={false} colors={LIB_COLORS} scale={0} label={`${label}: ${itemWhat(item)}`} /></div>
        <span className="muted small">{itemWhat(item)}</span>
      </>}
    </div>
  );
}
