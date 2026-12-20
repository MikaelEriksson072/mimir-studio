/* Mimir's own file picker (spec 13.5v), the main process' side. Where a request opens a file dialog (ipc.ts pickPaths)
 * or a save dialog (ipc.ts savePath), the window that asked is sent the question (picker:ask) and shows its picker; its
 * answer (picker:answer) is the paths picked, a cancel, or Windows' own dialog asked for in its place. What the window
 * answers is checked here as Windows' dialog would have it: paths of this computer that are there, files or a folder as
 * asked, one unless several may be picked; to save, one file in a folder that is there, not a folder itself. A window
 * that goes away, or loads its page again, while it is asked has cancelled.
 *
 * The picker goes through the folders as the Files window does (files:call, any folder of this computer); what is
 * picked is then allowed as a folder picked in Windows' dialog is (PathPolicy, by the request that asked). */
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, resolve } from 'node:path';
import type { OpenDialogOptions, SaveDialogOptions, WebContents } from 'electron';
import { CHANNELS } from '../../shared/ipc';
import { PICKER_MAX, runnableDisk, type PickerAnswerRequest, type PickerAskEvent, type PickerFilter } from '../../shared/picker';

/** what the window answered, checked: the paths, or Windows' own dialog to be shown in its place */
export type PickerOutcome = { paths: string[]; run?: true } | { windows: true };

/** the question for the window from a dialog's options: a defaultPath that is a file opens in its folder with the
 *  cursor on it; one that is not there, in the nearest folder above it that is. `save`: a save dialog's, whose
 *  defaultPath's name is the name suggested, there or not (a name alone: the folder `near`, else none). `run`: Auto Run
 *  is offered (files to open only) */
export function pickerQuestion(id: number, o: OpenDialogOptions | SaveDialogOptions, save = false, near: string | null = null, run = false): PickerAskEvent {
  const props: string[] = save ? [] : (o as OpenDialogOptions).properties ?? [];
  const folder = !save && props.includes('openDirectory') && !props.includes('openFile');
  let start: string | null = null, name: string | null = null;
  const given = o.defaultPath ? (isAbsolute(o.defaultPath) ? o.defaultPath : save && near ? resolve(near, o.defaultPath) : null) : null;
  if (save && o.defaultPath && !given) name = basename(o.defaultPath);
  if (given) {
    let p = resolve(given);
    const kind = statOf(p);
    // (to save, a path that is not a folder is the name suggested in its folder; to open, a file there is the cursor's)
    if (save ? kind !== 'dir' : kind === 'file') { name = basename(p); p = dirname(p); }
    while (p !== dirname(p) && statOf(p) !== 'dir') p = dirname(p);
    start = statOf(p) === 'dir' ? p : null;
  }
  if (!start && save && near && statOf(near) === 'dir') start = resolve(near);
  const filters: PickerFilter[] = folder ? [] : (o.filters ?? []).map(f => ({ name: f.name, extensions: [...f.extensions] }));
  return {
    id, title: o.title ?? (save ? 'Save' : folder ? 'Choose a folder' : 'Open'), folder, many: !folder && !save && props.includes('multiSelections'),
    filters, start, name, ...(save ? { save: true } : {}), ...(run && !save && !folder ? { run: true } : {}),
  };
}

function statOf(p: string): 'file' | 'dir' | null {
  try { if (!existsSync(p)) return null; return statSync(p).isDirectory() ? 'dir' : 'file'; } catch { return null; }
}

/** the window's answer checked against its question: what is not a path of this computer that is there, or not of the
 *  kind asked for, is left out; a folder or one file alone is kept as asked */
export function pickerChecked(q: PickerAskEvent, a: PickerAnswerRequest): PickerOutcome {
  if (a.windows) return { windows: true };
  if (!a.paths) return { paths: [] };
  if (q.save) {
    // (a file to write: its folder there, the file not a folder; a file there is written over, as the picker asked)
    const raw = a.paths[0];
    if (typeof raw !== 'string' || !raw || !isAbsolute(raw)) return { paths: [] };
    const p = resolve(raw);
    return basename(p) && statOf(dirname(p)) === 'dir' && statOf(p) !== 'dir' ? { paths: [p] } : { paths: [] };
  }
  const out: string[] = [];
  for (const raw of a.paths) {
    if (typeof raw !== 'string' || !raw || !isAbsolute(raw)) continue;
    const p = resolve(raw), kind = statOf(p);
    if (kind !== (q.folder ? 'dir' : 'file') || out.some(o => o.toLowerCase() === p.toLowerCase())) continue;
    out.push(p);
  }
  const paths = out.slice(0, q.many ? PICKER_MAX : 1);
  // (Auto Run: only where it was offered, and only for disk images; else the files are opened as Open opens them)
  return a.run && q.run && paths.length && paths.every(p => runnableDisk(p)) ? { paths, run: true } : { paths };
}

interface Waiting { q: PickerAskEvent; wc: WebContents; done: (o: PickerOutcome) => void }

export class FilePicker {
  private next = 1;
  private readonly waiting = new Map<number, Waiting>();

  /** the window asked for files as `options` say (`save`: a file to save as, with `near` the folder of a name
   *  given alone; `run`: Auto Run offered); it answers through `answer` */
  ask(wc: WebContents, options: OpenDialogOptions | SaveDialogOptions, save = false, near: string | null = null, run = false): Promise<PickerOutcome> {
    const q = pickerQuestion(this.next++, options, save, near, run);
    return new Promise<PickerOutcome>((done) => {
      if (wc.isDestroyed()) { done({ paths: [] }); return; }
      // (the window gone, or its page loaded again: nothing will answer)
      const gone = () => this.settle(q.id, { paths: [] });
      wc.once('destroyed', gone);
      wc.once('did-start-loading', gone);
      this.waiting.set(q.id, {
        q, wc, done: (o) => {
          if (!wc.isDestroyed()) { wc.removeListener('destroyed', gone); wc.removeListener('did-start-loading', gone); }
          done(o);
        },
      });
      wc.send(CHANNELS.pickerAsk, q);
    });
  }

  /** the window's answer: only the window asked answers its question, once */
  answer(from: WebContents, a: PickerAnswerRequest): void {
    const w = this.waiting.get(a.id);
    if (!w || w.wc !== from) return;
    this.settle(a.id, pickerChecked(w.q, a));
  }

  /** questions not answered yet (for the tests) */
  get open(): number { return this.waiting.size; }

  private settle(id: number, o: PickerOutcome): void {
    const w = this.waiting.get(id);
    if (!w) return;
    this.waiting.delete(id);
    w.done(o);
  }
}
