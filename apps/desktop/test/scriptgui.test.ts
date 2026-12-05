/* A script's windows in the app (spec 10.3, `gui`): what is done in them on its way to the worker through the memory
 * the two share, what the run says kept as the windows to show, what a window shows as text, and what the editor
 * suggests after `gui.`. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { GuiIn, GuiWindowSpec } from '@mimir/core';
import { emptyGui, guiMemory, readGui, writeGui } from '../src/lib/scriptgui-wire';
import { guiByteChar, guiColor, guiKeyMatches, guiNumberText } from '../src/lib/scriptgui-text';
import { canvasLog, useScriptGui, watchCanvas } from '../src/store/scriptgui';
import { answerGui, guiEnd, guiLive, guiSaid, guiStart, guiTook, sendGui, setGuiHandlers } from '../src/lib/scriptgui';
import { JS_MEMBERS, jsMembers, jsTypeOf, pyTypeOf } from '../src/lib/jsmembers';

const click = (node: number): GuiIn => ({ t: 'event', win: 1, node, name: 'click' });

describe('the memory a script\'s windows share with its worker', () => {
  it('carries what was done, in order, once, and a file\'s bytes beside it', () => {
    const sab = guiMemory()!;
    expect(sab).not.toBeNull();
    expect(readGui(sab, 0)).toBeNull();
    const bytes = Uint8Array.from({ length: 300 }, (_, i) => i & 255);
    expect(writeGui(sab, [click(3), { t: 'answer', id: 7, value: [{ name: 'a.bin', bytes }] }, { t: 'key', win: 1, key: 'å', shift: false, ctrl: true, alt: false }])).toBe('ok');
    // the worker has not taken them yet: the next wait
    expect(writeGui(sab, [click(4)])).toBe('busy');
    const got = readGui(sab, 0)!;
    expect(got).toHaveLength(3);
    expect(got[0]).toEqual(click(3));
    const file = (got[1] as { value: { name: string; bytes: Uint8Array }[] }).value[0];
    expect(file.name).toBe('a.bin');
    expect(file.bytes).toBeInstanceOf(Uint8Array);
    expect([...file.bytes]).toEqual([...bytes]);
    expect(got[2]).toMatchObject({ t: 'key', key: 'å', ctrl: true });
    // taken: nothing is there, and the next can be written
    expect(readGui(sab, 0)).toBeNull();
    expect(readGui(sab, 5)).toBeNull();
    expect(writeGui(sab, [click(4)])).toBe('ok');
    expect(readGui(sab, null)).toEqual([click(4)]);
  });

  it('grows for a large file, and says when something does not fit at all', () => {
    const sab = guiMemory()!;
    const before = sab.byteLength, big = new Uint8Array(3 * 1024 * 1024).fill(0x5a);
    expect(writeGui(sab, [{ t: 'answer', id: 1, value: [{ name: 'big.bin', bytes: big }] }])).toBe('ok');
    expect(sab.byteLength).toBeGreaterThan(before);
    const got = readGui(sab, 0)!;
    const b = (got[0] as { value: { bytes: Uint8Array }[] }).value[0].bytes;
    expect(b.length).toBe(big.length);
    expect(b[b.length - 1]).toBe(0x5a);
    expect(writeGui(sab, [{ t: 'answer', id: 2, value: new Uint8Array(100 * 1024 * 1024) }])).toBe('big');
    // a run that starts finds nothing left from one that was stopped
    expect(writeGui(sab, [click(1)])).toBe('ok');
    emptyGui(sab);
    expect(readGui(sab, 0)).toBeNull();
  });
});

const frame = { id: 1, title: 'Tool', width: 300, height: null, x: null, y: null, modal: false, resizable: true, closable: true, status: '', menus: [], keys: false };
const win = (over: Partial<GuiWindowSpec> = {}): GuiWindowSpec => ({
  ...frame,
  root: { id: 10, kind: 'column', props: {}, children: [{ id: 11, kind: 'label', props: { text: 'a' } }, { id: 12, kind: 'canvas', props: { width: 8, height: 8 }, draw: { epoch: 1, cmds: [['clear', null]] } }] },
  ...over,
});

describe('a script\'s windows as the app keeps them', () => {
  let sab: SharedArrayBuffer;
  beforeEach(() => { guiEnd(); sab = guiMemory()!; guiStart(sab); });

  it('keeps the windows the run says, changes a widget, and forgets them when the run ends', () => {
    guiSaid({ t: 'window', win: win() });
    let s = useScriptGui.getState();
    expect(s.wins).toHaveLength(1);
    expect(s.wins[0]).toMatchObject({ width: 300, height: null });
    expect(s.wins[0].x).toBeGreaterThan(0);
    // a canvas' drawing is kept beside the state, and one that watches it is told of more
    expect(canvasLog(12)).toEqual({ epoch: 1, cmds: [['clear', null]] });
    let told = 0;
    const off = watchCanvas(12, () => { told++; });
    guiSaid({ t: 'draw', win: 1, node: 12, epoch: 1, cmds: [['rect', 0, 0, 1, 1, 1, true, 1]] });
    expect(canvasLog(12)!.cmds).toHaveLength(2);
    guiSaid({ t: 'draw', win: 1, node: 12, epoch: 2, cmds: [['clear', 6]] });
    expect(canvasLog(12)).toEqual({ epoch: 2, cmds: [['clear', 6]] });
    expect(told).toBe(2);
    off();
    const root = s.wins[0].root;
    guiSaid({ t: 'set', win: 1, node: 11, props: { text: 'b' } });
    s = useScriptGui.getState();
    expect(s.wins[0].root.children![0].props.text).toBe('b');
    // (what did not change is the same thing as before: it is not drawn anew)
    expect(s.wins[0].root).not.toBe(root);
    expect(s.wins[0].root.children![1]).toBe(root.children![1]);
    guiSaid({ t: 'close', win: 1 });
    expect(useScriptGui.getState().wins).toEqual([]);
    expect(canvasLog(12)).toBeUndefined();
    guiSaid({ t: 'window', win: win() });
    guiSaid({ t: 'progress', on: true, value: 0.5, text: 'half' });
    expect(useScriptGui.getState().progress).toEqual({ value: 0.5, text: 'half' });
    guiEnd();
    expect(useScriptGui.getState()).toMatchObject({ wins: [], asks: [], progress: null });
    expect(guiLive()).toBe(false);
    // said after the run's end: nothing is shown
    guiSaid({ t: 'window', win: win() });
    expect(useScriptGui.getState().wins).toEqual([]);
  });

  it('leaves a window where the user moved it unless the script says a new place, and brings the one asked to the front', () => {
    guiSaid({ t: 'window', win: win() });
    guiSaid({ t: 'window', win: win({ id: 2, title: 'Other', x: 40, y: 50 }) });
    const st = useScriptGui.getState();
    expect(st.wins[1]).toMatchObject({ x: 40, y: 50 });
    expect(st.wins[1].z).toBeGreaterThan(st.wins[0].z);
    st.place(2, { x: 200, y: 120, width: 420 });
    // the script changes its title only: it stays where the user put it
    guiSaid({ t: 'frame', frame: { ...frame, id: 2, title: 'Renamed', x: 40, y: 50 } });
    expect(useScriptGui.getState().wins[1]).toMatchObject({ x: 200, y: 120, width: 420, frame: { title: 'Renamed' } });
    guiSaid({ t: 'frame', frame: { ...frame, id: 2, title: 'Renamed', x: 10, y: 50, width: 500 } });
    expect(useScriptGui.getState().wins[1]).toMatchObject({ x: 10, y: 120, width: 500 });
    // what the user chooses in a widget is kept with the window, among what the widget has
    useScriptGui.getState().chose(1, 11, { selected: 3 });
    expect(useScriptGui.getState().wins[0].root.children![0].props).toEqual({ text: 'a', selected: 3 });
    // and what the script then says of the widget is all it has
    guiSaid({ t: 'set', win: 1, node: 11, props: { text: 'a', selected: 0 } });
    expect(useScriptGui.getState().wins[0].root.children![0].props).toEqual({ text: 'a', selected: 0 });
    useScriptGui.getState().raise(1);
    const now = useScriptGui.getState();
    expect(now.wins[0].z).toBeGreaterThan(now.wins[1].z);
    guiSaid({ t: 'focus', win: 2, node: 11 });
    const then = useScriptGui.getState();
    expect(then.wins[1].z).toBeGreaterThan(then.wins[0].z);
    expect(then.wins[1].focus).toEqual({ node: 11, n: 1 });
  });

  it('sends what is done in order, the next when the worker has taken the last, a pointer\'s moves as the newest only', () => {
    sendGui(click(1));
    // the worker has not taken the first: these wait, and of the moves only the last is kept
    sendGui({ t: 'event', win: 1, node: 12, name: 'move', at: { x: 1, y: 1, button: 0, buttons: 0, shift: false, ctrl: false, alt: false } }, 'move:12');
    sendGui(click(2));
    sendGui({ t: 'event', win: 1, node: 12, name: 'move', at: { x: 5, y: 6, button: 0, buttons: 0, shift: false, ctrl: false, alt: false } }, 'move:12');
    expect(readGui(sab, 0)).toEqual([click(1)]);
    expect(readGui(sab, 0)).toBeNull();
    guiTook();
    const rest = readGui(sab, 0)!;
    expect(rest).toHaveLength(2);
    expect(rest[0]).toMatchObject({ name: 'move', at: { x: 5, y: 6 } });
    expect(rest[1]).toEqual(click(2));
  });

  it('shows a dialog until it is answered, and does a toast and a question about Mimir\'s window itself', () => {
    const toasts: string[] = [];
    setGuiHandlers({ toast: (t, k) => { toasts.push(`${k}: ${t}`); }, app: (ask, args) => { if (ask === 'goto') throw new Error('$c000 is not part of any loaded file'); return { tab: 'listing', args }; } });
    guiSaid({ t: 'toast', text: 'hello', kind: 'ok' });
    expect(toasts).toEqual(['ok: hello']);
    guiSaid({ t: 'dialog', id: 5, dialog: { kind: 'confirm', title: 'Script', text: 'Sure?', yes: 'Yes', no: 'No' } });
    expect(useScriptGui.getState().asks).toHaveLength(1);
    answerGui(5, true);
    expect(useScriptGui.getState().asks).toEqual([]);
    expect(readGui(sab, 0)).toEqual([{ t: 'answer', id: 5, value: true }]);
    guiTook();
    guiSaid({ t: 'app', id: 6, ask: 'state', args: [] });
    expect(readGui(sab, 0)).toEqual([{ t: 'answer', id: 6, value: { tab: 'listing', args: [] } }]);
    guiTook();
    // what the app cannot do is said to the script as an error
    guiSaid({ t: 'app', id: 7, ask: 'goto', args: [0xc000] });
    expect(readGui(sab, 0)).toEqual([{ t: 'answer', id: 7, error: '$c000 is not part of any loaded file' }]);
    setGuiHandlers(null);
  });
});

describe('what a script\'s window shows as text', () => {
  it('a colour, a number, a byte and a menu item\'s key', () => {
    expect(guiColor(1)).toBe('#ffffff');
    expect(guiColor('c6')).toBe(guiColor(6));
    expect(guiColor('#ff8800')).toBe('#ff8800');
    expect(guiNumberText(0x5a, true, 2)).toBe('$5a');
    expect(guiNumberText(5, true, 4)).toBe('$0005');
    expect(guiNumberText(-3, true)).toBe('-$3');
    expect(guiNumberText(1.5, false)).toBe('1.5');
    expect(guiNumberText(null, true)).toBe('');
    expect([0x48, 0xc8, 0x05, 0x20].map(b => guiByteChar(b, 'petscii')).join('')).toBe('HH. ');
    expect([0x08, 0x00, 0x31, 0x80].map(b => guiByteChar(b, 'screen')).join('')).toBe('H@1.');
    expect([0x68, 0x7f].map(b => guiByteChar(b, 'ascii')).join('')).toBe('h.');
    const key = (k: string, mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: k, ctrlKey: false, shiftKey: false, altKey: false, ...mods });
    expect(guiKeyMatches('Ctrl+S', key('s', { ctrlKey: true }))).toBe(true);
    expect(guiKeyMatches('Ctrl+S', key('S', { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(guiKeyMatches('Ctrl+Shift+S', key('S', { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(guiKeyMatches('F5', key('F5'))).toBe(true);
    expect(guiKeyMatches('Del', key('Delete'))).toBe(true);
    expect(guiKeyMatches('Alt+Left', key('ArrowLeft', { altKey: true }))).toBe(true);
    expect(guiKeyMatches('S', key('s', { ctrlKey: true }))).toBe(false);
    expect(guiKeyMatches('', key('s'))).toBe(false);
  });
});

describe('what the editor suggests for a script\'s windows', () => {
  const SOURCE = ['const w = gui.window("Tool");', 'const row = w.row();', 'const key = row.number("Key");', 'const c = w.canvas(8, 8);', 'const list = w.list([]);',
    'const file = w.menu("File");', 'const save = file.item("Save");', 'const tabs = w.tabs();', 'const page = tabs.tab("One");', 'const pic = gui.sprite(0x2000);', 'const t = gui.every(100, () => {});', 'const g = w.group("G");', 'const inner = g.row();', 'const deep = inner.button("Go");'].join('\n');
  const labels = (before: string) => jsMembers(before, '', SOURCE)?.map(m => m.label) ?? [];

  it('knows what each thing is, and what it has', () => {
    expect(jsTypeOf('gui', SOURCE)).toBe('gui');
    expect(jsTypeOf('w', SOURCE)).toBe('guiWindow');
    expect(jsTypeOf('row', SOURCE)).toBe('guiBox');
    expect(jsTypeOf('key', SOURCE)).toBe('guiField');
    expect(jsTypeOf('c', SOURCE)).toBe('guiCanvas');
    expect(jsTypeOf('c.clear().rect(0, 0, 1, 1, 1)', SOURCE)).toBe('guiCanvas');
    expect(jsTypeOf('list', SOURCE)).toBe('guiList');
    expect(jsTypeOf('file', SOURCE)).toBe('guiMenu');
    expect(jsTypeOf('save', SOURCE)).toBe('guiMenuItem');
    expect(jsTypeOf('page', SOURCE)).toBe('guiBox');
    expect(jsTypeOf('pic.pixels', SOURCE)).toBe('bytes');
    expect(jsTypeOf('t', SOURCE)).toBe('guiTimer');
    expect(jsTypeOf('gui.app', SOURCE)).toBe('guiApp');
    expect(jsTypeOf('gui.windows[0]', SOURCE)).toBe('guiWindow');
    expect(jsTypeOf('key.window', SOURCE)).toBe('guiWindow');
    // a widget in a row in a group in the window
    expect(jsTypeOf('deep', SOURCE)).toBe('guiWidget');
    expect(labels('gui')).toEqual(expect.arrayContaining(['window', 'alert', 'confirm', 'form', 'openFile', 'every', 'sprite', 'app', 'toast']));
    expect(labels('w')).toEqual(expect.arrayContaining(['button', 'table', 'hex', 'canvas', 'menu', 'status', 'close', 'onClose', 'values']));
    expect(labels('key')).toEqual(expect.arrayContaining(['value', 'error', 'onChange', 'enabled', 'focus']));
    expect(labels('c')).toEqual(expect.arrayContaining(['pixel', 'line', 'image', 'onClick', 'onMove']));
    expect(labels('gui.app')).toEqual(expect.arrayContaining(['tab', 'address', 'selection', 'goto', 'select']));
    // a script's own gui is not Mimir's
    expect(jsTypeOf('gui', 'const gui = 1;')).toBeNull();
    // every kind has members, each with a description
    for (const [t, list] of Object.entries(JS_MEMBERS)) if (t.startsWith('gui')) { expect(list.length, t).toBeGreaterThan(1); for (const m of list) expect(m.detail.length, `${t}.${m.label}`).toBeGreaterThan(4); }
  });

  it('reads a Python script the same', () => {
    const py = ['w = gui.window("Tool", width=300)', 'key = w.number("Key", hex=True)', 'c = w.canvas(8, 8, scale=4)'].join('\n');
    expect(pyTypeOf('w', py)).toBe('guiWindow');
    expect(pyTypeOf('key', py)).toBe('guiField');
    expect(pyTypeOf('c', py)).toBe('guiCanvas');
    expect(jsMembers('w', '', py, true)?.map(m => m.label)).toEqual(expect.arrayContaining(['button', 'onClose']));
  });
});
