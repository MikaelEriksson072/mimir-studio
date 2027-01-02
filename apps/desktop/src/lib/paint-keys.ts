/* Paint's keys (spec 10.12): one for each tool, and one for most of what is in the menus. A tool's key pressed takes the tool; held
 * down while something is drawn it is that tool only for so long, and the one before comes back. 1 to 8, with Shift too, are the
 * C64's sixteen colours as they stand on its own keys. */
import { layerOf } from '@mimir/core';
import { create } from 'zustand';
import { paint, setPaint, usePaintPlay, type PaintTool } from '../store/paint';
import { COMMANDS, runPaint, takeTool, toolOfKey } from './paint-commands';
import { isFloating, liftNow, movesSprites, nudgeFloat, nudgeSprites } from './paint-float';
import { handNow } from './paint-hands';
import { stopPaint } from './paint-play';
import { inTerminal } from './paint-mcp';
import { cancelPointer, heldChanged, pointerBusy, usePntHeld, whenLetGo } from './paint-pointer';
import { docked, inField, leaveDock, onlyLooking, overPicture, usePntAsk, usePntDialog, usePntWheel } from './paint-ui';
import { panSight, sight } from './paint-view';
import { selectNone } from './paint-select';

/** a key as the commands say it: letters as they are typed, digits and the two keys right of P by their places */
export function keyName(e: KeyboardEvent): string {
  const c = e.code, k = /^Digit\d$/.test(c) ? c.slice(5) : c === 'BracketLeft' ? '[' : c === 'BracketRight' ? ']' : c === 'Backquote' ? '§' : c === 'Comma' ? ',' : c === 'Period' ? '.' : c === 'NumpadAdd' ? '+' : c === 'NumpadSubtract' ? '-' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.shiftKey && k !== '+' && k !== '-' ? 'Shift+' : ''}${e.altKey ? 'Alt+' : ''}${k}`;
}
const byKey = new Map(COMMANDS.filter(c => c.key).map(c => [c.key!, c.id]));
byKey.set('Ctrl+Shift+Z', 'redo'); byKey.set('Backspace', 'clear'); byKey.set('Ctrl++', 'in'); byKey.set('Ctrl+-', 'out'); byKey.set('Ctrl+0', 'fit');
/** the tool whose key is down: the one there was before it, and when it was pressed */
let down: { key: string; was: PaintTool; at: number } | null = null;
const HELD_MS = 350;

/** the window's keys while the tab is shown (lib/tab-keys.ts) */
export function takePaintKey(e: KeyboardEvent): void {
  if ((usePntDialog.getState().name && !docked()) || usePntAsk.getState().ask || e.isComposing || inTerminal(e.target)) return;
  const key = keyName(e), take = (): void => { e.preventDefault(); e.stopPropagation(); };
  if (e.key === 'Alt') { usePntHeld.setState({ alt: true }); heldChanged(e); e.preventDefault(); return; }
  if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta') { heldChanged(e); return; }
  // (the keys that are typed in a field are its own; those of the files take what is typed in it first)
  if (inField(e)) { const id = byKey.get(key); if (id && FILES.has(id)) { take(); (e.target as HTMLElement).blur(); if (!e.repeat) runPaint(id); } return; }
  // (the window's menu has it too, and would begin all of Mimir anew)
  if (key === 'Ctrl+R') { take(); return; }
  // (while something is drawn: Esc and Undo leave it, and every other key waits for it)
  if (pointerBusy()) { take(); if (key === 'Escape' || key === 'Ctrl+Z') cancelPointer(); else if (key === '[' || key === ']') runPaint(byKey.get(key)!); return; }
  if (usePntWheel.getState().at) { if (key === 'Escape' || (key === 'Q' && !e.repeat)) { take(); usePntWheel.setState({ at: null }); } return; }
  if (key === ' ') { take(); if (!usePntHeld.getState().space) { usePntHeld.setState({ space: true }); heldChanged(e); } return; }
  // (a part beside the picture is open: Esc leaves it, and the picture is only looked at meanwhile)
  if (docked() && key === 'Escape') { take(); leaveDock(); return; }
  // (a button that has the focus is pressed by Enter)
  const onButton = key === 'Enter' && e.target instanceof HTMLElement && !!e.target.closest('button, [role=button], a');
  if (onlyLooking()) {
    const id = onButton ? undefined : byKey.get(key);
    if (id) { take(); if (!e.repeat || REPEATS.has(id)) runPaint(id); return; }
    // (a tool and a colour are taken all the same, as with their buttons: for when it is left)
    if (key === 'Q' || !/^([A-Z]|(Shift\+)?[1-8])$/.test(key)) return;
  }
  const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }, arrow = arrows[e.key];
  if (arrow && !e.ctrlKey && !e.altKey && (overPicture() || !(e.target instanceof HTMLElement && e.target.closest('[role=listbox], [role=tablist], [role=slider], input[type=range]')))) {
    const [dx, dy] = arrow, k = e.shiftKey ? 8 : 1, st = paint();
    take();
    // (what lies over the picture, the sprites of a layer, or what is selected is moved; else the view)
    if (isFloating()) { nudgeFloat(dx * k, dy * k); return; }
    if (st.tool === 'move' && movesSprites(st)) { nudgeSprites(dx * k, dy * k); return; }
    // (with nothing selected the move tool has all that is drawn in the layer, by the keys as by the pointer)
    if (st.tool === 'move' || (st.sel && ['select', 'lasso', 'wand'].includes(st.tool))) { if (liftNow()) nudgeFloat(dx * k, dy * k); return; }
    panSight(-dx * k * Math.max(8, sight().z * 2), -dy * k * Math.max(8, sight().z * 2));
    return;
  }
  if (key === 'Escape') {
    if (handNow()?.cancel?.()) { take(); return; }
    if (usePaintPlay.getState().on) { take(); stopPaint(true); return; }
    if (paint().sel) { take(); selectNone(); return; }
    if (paint().folded.all) { take(); setPaint({ folded: { ...paint().folded, all: false } }); }
    return;
  }
  if (key === 'Enter' && handNow()?.finish?.()) { take(); return; }
  if (onButton) return;
  if (key === 'Q' && !e.repeat) { take(); const at = pointer ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 }; usePntWheel.setState({ at }); return; }
  const digit = /^(Shift\+)?([1-8])$/.exec(key);
  if (digit) { take(); setPaint({ a: Number(digit[2]) - 1 + (digit[1] ? 8 : 0) }); return; }
  const id = byKey.get(key);
  if (id) { take(); if (!e.repeat || REPEATS.has(id)) runPaint(id); return; }
  if (/^[A-Z]$/.test(key)) {
    const st = paint(), to = toolOfKey(key);
    if (!to) return;
    take();
    if (e.repeat || down?.key === e.code) return;
    down = { key: e.code, was: st.tool, at: e.timeStamp };
    takeTool(to); heldChanged(e);
  }
}
/** the commands a key that is held goes on with */
const REPEATS = new Set(['undo', 'redo', 'prev', 'next', 'in', 'out', 'smaller', 'larger', 'layerup', 'layerdown']);
/** and those whose keys are theirs while something is typed in a field too */
const FILES = new Set(['new', 'open', 'save', 'saveas', 'export']);
let pointer: { x: number; y: number } | null = null;
function up(e: KeyboardEvent): void {
  if (e.key === 'Alt') { usePntHeld.setState({ alt: false }); heldChanged(e); return; }
  if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta') { heldChanged(e); return; }
  if (e.key === ' ') { usePntHeld.setState({ space: false }); heldChanged(e); return; }
  if (down?.key === e.code) { letGo(e.timeStamp); heldChanged(e); }
}
/** A tool's key is let go: pressed shortly it was chosen; held, it was only for as long as that, and for what is being drawn. */
function letGo(at: number): void { const d = down; down = null; if (d && at - d.at > HELD_MS && paint().tool !== d.was) whenLetGo(() => setPaint({ tool: d.was })); }
/** the keys let go, and where the pointer is on the screen, followed while the tab is shown */
export function watchKeys(): () => void {
  const moved = (e: PointerEvent): void => { pointer = { x: e.clientX, y: e.clientY }; }, gone = (): void => { letGo(performance.now()); usePntHeld.setState({ space: false, alt: false }); };
  window.addEventListener('keyup', up, true); window.addEventListener('pointermove', moved, true); window.addEventListener('blur', gone);
  return () => { window.removeEventListener('keyup', up, true); window.removeEventListener('pointermove', moved, true); window.removeEventListener('blur', gone); gone(); };
}
/** what the two keys right of P are called on this keyboard, and the others that are said by their places */
export const useKeyNames = create<Record<string, string>>(() => ({}));
export async function readKeyNames(): Promise<void> {
  try {
    const map = await (navigator as unknown as { keyboard: { getLayoutMap(): Promise<ReadonlyMap<string, string>> } }).keyboard.getLayoutMap(), out: Record<string, string> = {};
    for (const [sign, code] of [['[', 'BracketLeft'], [']', 'BracketRight'], ['§', 'Backquote'], [',', 'Comma'], ['.', 'Period']]) { const v = map.get(code); if (v) out[sign] = v.toUpperCase(); }
    useKeyNames.setState(out);
  } catch { /* (a browser without it: as they are on an American keyboard) */ }
}
/** a command's key as this keyboard has it */
export const keyLabel = (key: string, names = useKeyNames.getState()): string => { const at = key.lastIndexOf('+', key.length - 2), last = key.slice(at + 1); return key.slice(0, at + 1) + (names[last] ?? last); };
export const layerNow = (): ReturnType<typeof layerOf> => layerOf(paint().doc, paint().layer);
