/* The library's tables (spec 10.6, Färgtabeller och tabeller): colour tables (raster bars, a colour wash, a fade; one
 * row, or rows of so many colours, a frame of an animation each) and tables of values (a sine, a curve, speeds, the
 * addresses of a screen's rows), taken from a program in the re-assembler, from the memory of the machine being debugged
 * or from the lines of an Assembler source, and put in an Assembler source again. Their files are the bytes as they are
 * (.bin: other tools read them, and a source can import them); what they are is in library.json: a colour table's
 * colours a row, and whether a table's values are bytes, words, or words to be written as a table of their low bytes and
 * one of their high bytes (the data is words then, the low byte first). Pure. */
import type { ScriptLang } from './types';
import { asmBlockText, asmLabel, libraryLabel, type AsmBlockRequest, type AsmDataAs } from './asm-blocks';
import { LIBRARY_ROW_MAX, type LibraryItem, type LibraryKind } from './library';

export type LibraryTableKind = 'colours' | 'tables';
export const isLibraryTable = (k: LibraryKind): k is LibraryTableKind => k === 'colours' || k === 'tables';

/** a table of the library: its bytes and what library.json keeps of them */
export interface LibraryTable { kind: LibraryKind; data: Uint8Array; row?: number; as?: AsmDataAs }

/** whether bytes read as the C64's colours: each 0 to 15, more than one colour among them */
export const looksLikeColours = (b: Uint8Array): boolean => b.length > 1 && b.every(v => v < 16) && b.some(v => v !== b[0]);

/** The colours of a colour table (0 to 15), a list each row; a colour is its byte's low nibble, or the high one when
 *  every low nibble is 0 and a high one is not (as the listing and the Assembler's editor draw them). */
export function libraryColourRows(t: Pick<LibraryTable, 'data' | 'row'>): number[][] {
  const d = t.data, n = Math.max(1, t.row ?? d.length), rows: number[][] = [];
  const high = d.every(v => !(v & 15)) && d.some(v => v >> 4);
  for (let i = 0; i < d.length; i += n) rows.push(Array.from(d.subarray(i, i + n), v => (high ? v >> 4 : v & 15)));
  return rows;
}

/** A table's values: its bytes, or its words (a byte left over is no value). */
export function libraryTableValues(t: Pick<LibraryTable, 'data' | 'as'>): number[] {
  const d = t.data;
  return (t.as ?? 'bytes') === 'bytes' ? Array.from(d) : Array.from({ length: d.length >> 1 }, (_, i) => d[i * 2] | (d[i * 2 + 1] << 8));
}

/** the bytes of a table of low bytes and one of high bytes as words, as the library keeps them */
export function lohiWords(lo: Uint8Array, hi: Uint8Array): Uint8Array {
  const n = Math.min(lo.length, hi.length), out = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) { out[i * 2] = lo[i]; out[i * 2 + 1] = hi[i]; }
  return out;
}

/** How a table of the library is written as a block of a source (Insert block's Table): a colour table marked as
 *  colours in rows of its row (64 colours a line at most), a table as bytes, words or low/high tables. */
export function libraryTableBlock(t: LibraryTable): Pick<AsmBlockRequest, 'kind' | 'bytes' | 'as' | 'per' | 'colours'> {
  if (t.kind !== 'colours') return { kind: 'table', bytes: t.data, as: t.as ?? 'bytes' };
  const row = Math.max(1, t.row ?? t.data.length);
  return { kind: 'table', bytes: t.data, as: 'bytes', per: Math.min(64, row), colours: row <= LIBRARY_ROW_MAX ? row : true };
}

/** The lines of a table of the library for a source of `lang`, to paste: the block with its marks, its label the
 *  table's name. */
export const libraryTableText = (t: LibraryTable & Pick<LibraryItem, 'name'>, lang: ScriptLang): string =>
  asmBlockText({ ...libraryTableBlock(t), lang, name: asmLabel(libraryLabel(t.name), 'table'), at: null }).text;
