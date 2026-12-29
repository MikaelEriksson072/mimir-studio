/* The Library tab's Import (spec 10.6): files picked in a dialog, of every kind the library keeps. What each file is
 * comes from the core (library-import.ts); here the files are sorted into those that say what they are and those the
 * user is asked about, put in the library, and what came of it is said. */
import { LIBRARY_IMPORT_EXT, LIBRARY_KINDS, LIBRARY_READS, libraryImport, libraryImportKinds, type LibraryImport, type LibraryItem, type LibraryKind } from '@mimir/core';
import { LIBRARY_IMPORT_MAX, type FilePickRequest, type LibraryAddRequest, type LibraryFileRequest, type LibraryImportResult } from '../../shared/ipc';
import { insBody, LIB_KIND, sameInLibrary } from './library';

/** a file picked: the kinds it can be, the likeliest first, and the one it goes in as (null: it is left out) */
export interface ImportFile { name: string; bytes: Uint8Array; kinds: LibraryKind[]; kind: LibraryKind | null }
export interface ImportProblem { name: string; problem: string }

/** the dialog's question: every file the library reads, then a kind at a time (the one the tab lists first) */
export function importPick(want: LibraryKind | null): FilePickRequest {
  const one = (k: LibraryKind) => ({ name: LIB_KIND[k].folder, extensions: [...LIBRARY_READS[k]] });
  const all = { name: 'Files the library keeps', extensions: [...LIBRARY_IMPORT_EXT] };
  return { title: 'Import files into the library', many: true, from: 'library', filters: [all, ...(want ? [one(want)] : []), ...LIBRARY_KINDS.filter(k => k !== want).map(one)] };
}

/** the files picked, and those that are nothing the library keeps; `want`: the kind the tab lists (null: all) */
export function importFiles(picked: readonly { name: string; bytes: Uint8Array }[], want: LibraryKind | null): { files: ImportFile[]; problems: ImportProblem[] } {
  const files: ImportFile[] = [], problems: ImportProblem[] = [];
  for (const { name, bytes } of picked) {
    const r = libraryImportKinds(name, bytes, want);
    if ('problem' in r) problems.push({ name, problem: r.problem });
    else files.push({ name, bytes, kinds: r.kinds, kind: r.kinds[0] });
  }
  return { files, problems };
}

/** the bytes a file is known again by: those of a picture of characters or sprites are all of it */
const known = (r: LibraryImport): Uint8Array => (r.pic ? r.bytes : r.data);
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export interface ImportOutcome { added: LibraryFileRequest[]; /** in the library already, by name */ same: string[]; problems: ImportProblem[] }

/** The files put in the library as what they are said to be, those whose bytes it has already (or an earlier one of them
 *  has) left out. */
export async function importRun(files: readonly ImportFile[], items: readonly LibraryItem[], send: (items: LibraryAddRequest[]) => Promise<LibraryImportResult>): Promise<ImportOutcome> {
  const out: ImportOutcome = { added: [], same: [], problems: [] }, todo: LibraryImport[] = [];
  for (const f of files) {
    if (!f.kind) continue;
    const r = libraryImport(f.kind, f.name, f.bytes);
    if ('problem' in r) out.problems.push({ name: f.name, problem: r.problem });
    else if (sameInLibrary(items, r.kind, known(r)) || todo.some(t => t.kind === r.kind && (r.kind === 'instruments' ? insBody(t.data) === insBody(r.data) : sameBytes(known(t), known(r))))) out.same.push(f.name);
    else todo.push(r);
  }
  for (let i = 0; i < todo.length; i += LIBRARY_IMPORT_MAX) {
    const r = await send(todo.slice(i, i + LIBRARY_IMPORT_MAX).map(({ kind, stem, folder, format, bytes, entry }) => ({ kind, stem, bytes, entry, ...(folder ? { folder } : {}), ...(format ? { format } : {}) })));
    out.added.push(...r.added);
    out.problems.push(...r.failed);
  }
  return out;
}

const names = (l: readonly string[]) => (l.length > 3 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : l.join(', '));

/** what came of it, for the message: "Imported to the library: 2 SID tunes, 1 charset. In the library already: a.sid" */
export function importText(o: ImportOutcome): string {
  const kinds = LIBRARY_KINDS.map(k => ({ k, n: o.added.filter(a => a.kind === k).length })).filter(x => x.n).map(({ k, n }) => `${n} ${n === 1 ? LIB_KIND[k].one : LIB_KIND[k].many}`);
  return [
    kinds.length ? `Imported to the library: ${kinds.join(', ')}` : 'Nothing was imported',
    o.same.length ? `In the library already: ${names(o.same)}` : '',
    o.problems.length ? `Not imported: ${names(o.problems.map(p => `${p.name} (${p.problem})`))}` : '',
  ].filter(Boolean).join('. ');
}
