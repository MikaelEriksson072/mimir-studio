/* A script's windows, between its run and the window of Mimir (spec 10.3, `gui`): what the run says (core's GuiOut,
 * messages from the worker: lib/scriptrun.ts) goes to the store that shows the windows, or is done here (a toast, a
 * file dialog, a question about Mimir's own window); what is done in the windows (core's GuiIn) is put where the
 * worker waits for it (lib/scriptgui-wire.ts), in order, the next when the worker has taken the last. */
import type { GuiDialogSpec, GuiIn, GuiOut } from '@mimir/core';
import { useScriptGui } from '../store/scriptgui';
import { emptyGui, writeGui } from './scriptgui-wire';
import type { ToastKind } from './types';
import type { KrApi } from '../../shared/ipc';

/** what the app does for a script's windows: a toast, and Mimir's own window read and steered (gui.app: `ask` is
 *  "state", "tab", "goto" or "select"; what it gives is the answer, what it throws is said to the script) */
export interface GuiAppHandlers { toast(text: string, kind: ToastKind): void; app(ask: string, args: unknown[]): unknown }
let handlers: GuiAppHandlers | null = null;
export const setGuiHandlers = (h: GuiAppHandlers | null): void => { handlers = h; };

/** the memory of the run going on, what waits to be written there (`key`: a newer one with the same key takes its
 *  place: a pointer's moves, a slider dragged), and which run it is (an answer that comes late is not another run's) */
let memory: SharedArrayBuffer | null = null, pending: { ev: GuiIn; key?: string }[] = [], run = 0;

export function guiStart(sab: SharedArrayBuffer): void { memory = sab; pending = []; run++; emptyGui(sab); useScriptGui.getState().clear(); }
export function guiEnd(): void { memory = null; pending = []; run++; useScriptGui.getState().clear(); }
/** whether a script's run can be told of anything now */
export const guiLive = (): boolean => !!memory;

function pump(): void {
  while (memory && pending.length) {
    const n = Math.min(pending.length, 200), r = writeGui(memory, pending.slice(0, n).map(p => p.ev));
    if (r === 'ok') { pending.splice(0, n); return; }
    if (r === 'busy') return;
    // it does not fit: one at a time, and one that is too large by itself is not sent (an answer says so)
    const one = pending.shift()!;
    const alone = n > 1 ? writeGui(memory, [one.ev]) : 'big';
    if (alone === 'ok') return;
    if (one.ev.t === 'answer') { pending.unshift({ ev: { t: 'answer', id: one.ev.id, error: 'it is too large to give to a script' } }); continue; }
  }
}
/** Something done in a script's window, on its way to the script. */
export function sendGui(ev: GuiIn, key?: string): void {
  if (!memory) return;
  const i = key ? pending.findIndex(p => p.key === key) : -1;
  if (i >= 0) pending[i] = { ev, key }; else pending.push({ ev, key });
  pump();
}
/** the worker took what was written: the next goes there */
export function guiTook(): void { pump(); }
/** An answer to a question of the script's (a dialog's); the question is not shown any more. */
export function answerGui(id: number, value: unknown): void { useScriptGui.getState().answered(id); sendGui({ t: 'answer', id, value }); }

const errorOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');

async function openFiles(id: number, d: Extract<GuiDialogSpec, { kind: 'open' }>): Promise<void> {
  const mine = run, kr = (globalThis as { kr?: KrApi }).kr;
  try {
    if (!kr?.pickFiles) throw new Error('files are opened in the app (there is no file dialog here)');
    const r = await kr.pickFiles({ title: d.title.slice(0, 200), many: d.many, filters: d.filters.slice(0, 20).map(f => ({ name: f.name, extensions: f.extensions.slice(0, 40) })) });
    if (mine !== run) return;
    if (r?.skipped.length) handlers?.toast(`Not given to the script (larger than 16 MB, or too much at once): ${r.skipped.join(', ')}`, 'warn');
    sendGui({ t: 'answer', id, value: r ? r.files.map(f => ({ name: f.name, bytes: f.bytes })) : null });
  } catch (e) { if (mine === run) sendGui({ t: 'answer', id, error: errorOf(e) }); }
}
async function saveFile(id: number, d: Extract<GuiDialogSpec, { kind: 'save' }>): Promise<void> {
  const mine = run, kr = (globalThis as { kr?: KrApi }).kr;
  try {
    if (!kr?.saveFile) throw new Error('files are saved in the app (there is no file dialog here)');
    if (!d.bytes.length) throw new Error('there is nothing to save (no bytes)');
    if (d.bytes.length > 4 * 1024 * 1024) throw new Error('a file saved this way is 4 MB at most');
    const r = await kr.saveFile({ name: d.name, bytes: d.bytes, title: d.title.slice(0, 200) });
    if (mine !== run) return;
    sendGui({ t: 'answer', id, value: r ? r.path.split(/[\\/]/).pop() ?? d.name : null });
  } catch (e) { if (mine === run) sendGui({ t: 'answer', id, error: errorOf(e) }); }
}

/** What a script's run says about its windows. */
export function guiSaid(msg: GuiOut): void {
  if (!memory) return;
  switch (msg.t) {
    case 'toast': handlers?.toast(msg.text, msg.kind); return;
    case 'app':
      try {
        if (!handlers) throw new Error('Mimir\'s window is not there to ask');
        sendGui({ t: 'answer', id: msg.id, value: handlers.app(msg.ask, msg.args) ?? null });
      } catch (e) { sendGui({ t: 'answer', id: msg.id, error: errorOf(e) }); }
      return;
    case 'dialog':
      if (msg.dialog.kind === 'open') { void openFiles(msg.id, msg.dialog); return; }
      if (msg.dialog.kind === 'save') { void saveFile(msg.id, msg.dialog); return; }
      break;
    default: break;
  }
  useScriptGui.getState().said(msg);
}
