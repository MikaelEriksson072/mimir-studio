/* Mimir's own file picker (spec 13.5v): where Mimir opens or mounts a file, the main process asks the window for the
 * files in place of Windows' dialog (picker.ts there), and the window shows them as the Files window lists a folder
 * (components/FilePicker.tsx), with the dialog's filter set and in the folder last used for that kind of file. What
 * both sides share: the question, the answer, and how a filter is read. */

/** a filter as Electron's dialogs have it: a name and the extensions it takes (`*`: every file) */
export interface PickerFilter { name: string; extensions: string[] }

/** main -> the window: files (or a folder) to pick */
export interface PickerAskEvent {
  id: number;
  title: string;
  /** a folder is picked, not files */
  folder: boolean;
  /** several files may be picked */
  many: boolean;
  /** the filters, the first one set as the picker opens */
  filters: PickerFilter[];
  /** the folder it opens in (the kind's last, else any dialog's last); null: the drives of this computer */
  start: string | null;
  /** a file in that folder the cursor goes to (the dialog's defaultPath was a file); to save, the name suggested */
  name: string | null;
  /** a file to save as (Windows' Save dialog's place): a name typed or a file picked to write over, not files to open */
  save?: boolean;
  /** Auto Run offered (Mount disk, Smart attach in the re-assembler): the disk images picked with it are mounted and
   *  the first program of the one in drive 8 is loaded and run */
  run?: boolean;
}

/** the window -> main: the paths picked; null: cancelled; `windows`: Windows' own dialog asked for in its place */
export interface PickerAnswerRequest { id: number; paths: string[] | null; windows?: boolean; run?: boolean }

/** a disk image Auto Run takes: a .d64 or a .g64, the disks drive 8 runs (a .d81 is for scripts) */
export const runnableDisk = (name: string): boolean => /\.(d64|g64)$/i.test(name);

/** the most files one pick gives (Electron's dialog has no such limit; the requests that read them have their own) */
export const PICKER_MAX = 256;

/** a filter's extensions in lower case, once each; null: it takes every file */
export function filterExtensions(f: PickerFilter | undefined): string[] | null {
  if (!f || !f.extensions.length || f.extensions.some(x => x === '*' || x === '')) return null;
  return [...new Set(f.extensions.map(x => x.replace(/^\*?\./, '').toLowerCase()))];
}

/** whether a file of this name is shown with the filter */
export function filterTakes(f: PickerFilter | undefined, name: string): boolean {
  const ext = filterExtensions(f);
  if (!ext) return true;
  const m = /\.([^.\\/]+)$/.exec(name);
  return !!m && ext.includes(m[1].toLowerCase());
}

/** a filter as the picker's list of filters names it: "C64 disk images (*.d64, *.g64, *.d81)" */
export function filterLabel(f: PickerFilter): string {
  const ext = filterExtensions(f);
  if (!ext) return f.name;
  const shown = ext.length > 8 ? [...ext.slice(0, 8).map(x => `*.${x}`), '…'] : ext.map(x => `*.${x}`);
  // (a name that says its kinds in brackets already, as "C64 tape images (TAP, T64)", is left as it is)
  return /\(.*\)\s*$/.test(f.name) ? f.name : `${f.name} (${shown.join(', ')})`;
}
