/* Windows of a script's own (spec 10.3, `gui`): the windows and widgets a script makes as they are said to the one
 * that shows them, what is done there handled by the script's functions, the run going on until its windows are
 * closed, dialogs waited for, timers, the canvas and the pictures of the C64's graphics, Mimir's own window, and the
 * same from Python. The one that shows the windows is a stand-in here: it answers what it is told as a user would. */
import { beforeAll, describe, expect, it } from 'vitest';
import { GUI_WINDOWS, guiNumber, runJs, runPy, type GuiIn, type GuiNodeSpec, type GuiOut, type GuiWindowSpec, type ScriptEnv, type ScriptGuiHost } from '../src';
import { fromSource } from './helpers/programs';
import { loadPython } from './helpers/python';
import { all, find, stage, type Stage } from './helpers/gui-stage';

const program = fromSource('game.prg', ['.pc = $0810', 'start: lda #1', '        rts', '.pc = $0840', 'data:   .byte 1, 2, 3, 4, 5, 6, 7, 8'].join('\n'));
const env: ScriptEnv = { files: [program], names: new Map([['start', 0x0810], ['data', 0x0840], ['face', 0x0844]]) };

const js = (lines: string[], s: Stage | null) => runJs(env, { source: lines.join('\n'), pads: [] }, { gui: s?.host ?? null });

describe('a script\'s windows', () => {
  it('makes a window with widgets, is told of a click, shows what it then changes, and runs until the window is closed', () => {
    let step = 0;
    const s = stage((msg, st) => {
      // the window is there: the user presses Try; the text changes: the user closes the window
      if (msg.t === 'window' && step === 0) { step = 1; st.click('Try'); }
      else if (msg.t === 'set' && step === 1) { step = 2; st.close(); }
    });
    const run = js([
      'const w = gui.window("XOR key", { width: 400 });',
      'const key = w.number("Key", { value: 0x5a, min: 0, max: 255, hex: true });',
      'const out = w.text("nothing yet");',
      'w.button("Try", () => { out.text = "key " + hex(key.value, 2); mem[addr("data")] ^= key.value; });',
      'print("built", gui.windows.length, gui.available);',
    ], s);
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['built 1 true']);
    const first = s.said[0];
    expect(first.t).toBe('window');
    if (first.t !== 'window') return;
    expect(first.win).toMatchObject({ title: 'XOR key', width: 400, height: null, modal: false, resizable: true, closable: true });
    expect(first.win.root.kind).toBe('column');
    expect(first.win.root.children!.map(c => c.kind)).toEqual(['number', 'text', 'button']);
    expect(first.win.root.children![0].props).toMatchObject({ label: 'Key', value: 0x5a, min: 0, max: 255, hex: true, enabled: true, visible: true });
    // the click's function ran: the text is said anew, and nothing else
    const sets = s.said.filter(m => m.t === 'set');
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ t: 'set', props: { text: 'key $5a' } });
    expect(s.said[s.said.length - 1]).toEqual({ t: 'close', win: first.win.id });
    // what the click changed in the program is the run's result
    expect(run.changes).toHaveLength(1);
    expect(run.changes[0]).toMatchObject({ start: 0x0840, end: 0x0841 });
    expect(run.changes[0].bytes[0]).toBe(1 ^ 0x5a);
    expect(run.end).toBe('rts');
  });

  it('keeps what is typed and chosen in the widgets: numbers, addresses by name, choices, lists, tables and trees', () => {
    let done = false;
    const s = stage((msg, st) => {
      if (msg.t !== 'window' || done) return;
      done = true;
      st.change('Key', '$ff'); st.change('Count', '300'); st.change('Bad', 'zz');
      st.change('At', 'data'); st.change('Hexname', 'face'); st.change('Bare', '1000'); st.change('Nowhere', 'nosuch');
      st.change('Fast', true); st.change('Name', 'hello'); st.change('Mode', 1); st.change('Kind', 2); st.change('Level', 7);
      st.change('list', 1); st.push({ t: 'event', win: msg.win.id, node: find(msg.win, 'list').id, name: 'open', value: 0 });
      st.push({ t: 'event', win: msg.win.id, node: find(msg.win, 'table').id, name: 'select', value: 1 });
      st.push({ t: 'event', win: msg.win.id, node: find(msg.win, 'tree').id, name: 'select', value: 2 });
      st.push({ t: 'event', win: msg.win.id, node: find(msg.win, 'tabs').id, name: 'change', value: 1 });
      st.push({ t: 'event', win: msg.win.id, node: find(msg.win, 'hex').id, name: 'select', value: 0x0842 });
      st.click('Done');
    });
    const run = js([
      'const w = gui.window("Values");',
      'const key = w.number("Key", { value: 1, hex: true, digits: 2 });',
      'const count = w.number("Count", { value: 5, max: 100, onChange: v => print("count", v) });',
      'const bad = w.number("Bad", { value: 3 });',
      'const at = w.address("At"), hexname = w.address("Hexname"), bare = w.address("Bare"), nowhere = w.address("Nowhere", { value: "start" });',
      'const fast = w.checkbox("Fast"), name = w.input("Name", { id: "who" });',
      'const mode = w.select("Mode", ["plain", "rolling", { text: "chained", value: 99 }]);',
      'const kind = w.radio("Kind", ["a", "b", "c"], { value: "b" });',
      'const level = w.slider("Level", { min: 1, max: 5 });',
      'const files = [{ text: "one", size: 1 }, { text: "two", size: 2 }];',
      'const list = w.list(files, { onOpen: (item, i) => print("open", item.text, i) });',
      'const table = w.table(["Name", { title: "Size", key: "size", align: "right" }], [["x", 1], { 0: "y", size: 2 }], { onSelect: (row, i) => print("row", i, JSON.stringify(row)) });',
      'const tree = w.tree([{ text: "disk", open: true, children: [{ text: "file", load: 0x801 }] }], { onSelect: n => print("node", n.text, n.load) });',
      'const tabs = w.tabs(); const one = tabs.tab("One"); one.label("in one"); tabs.tab("Two").label("in two");',
      'const view = w.hex("data", 8, { onSelect: a => print("byte", hex(a)) });',
      'w.button("Done", () => {',
      '  print(key.value, count.value, bad.value, bad.error, hex(at.value), hex(hexname.value), hex(bare.value), hex(nowhere.value), nowhere.error !== "");',
      '  print(fast.value, name.value, mode.value, mode.index, mode.text, kind.value, level.value);',
      '  print(list.selected, list.value.size, table.selected, tree.value.text, tabs.selected, view.selected);',
      '  print(JSON.stringify(w.values()), w.find("who") === name);',
      '  w.close();',
      '});',
    ], s);
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual([
      'count 100',
      'open one 0',
      'row 1 {"0":"y","size":2}',
      'node file 2049',
      'byte $0842',
      '255 100 3 not a number $0840 $0844 $1000 $0810 true',
      'true hello rolling 1 rolling c 5',
      '1 2 1 file 1 2114',
      '{"who":"hello"} true',
    ]);
    const w = s.said[0];
    if (w.t !== 'window') throw new Error('no window');
    expect(find(w.win, 'Mode').props).toMatchObject({ options: ['plain', 'rolling', 'chained'], index: 0 });
    expect(find(w.win, 'Kind').props).toMatchObject({ options: ['a', 'b', 'c'], index: 1 });
    expect(find(w.win, 'table').props).toMatchObject({ columns: [{ title: 'Name', align: 'left' }, { title: 'Size', align: 'right' }], rows: [['x', 1], ['y', 2]] });
    expect(find(w.win, 'tree').props.nodes).toEqual([{ id: 1, text: 'disk', open: true, children: [{ id: 2, text: 'file', open: false, children: [] }] }]);
    expect([...find(w.win, 'hex').props.bytes as Uint8Array]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(find(w.win, 'hex').props.start).toBe(0x0840);
    expect(find(w.win, 'tabs').children!.map(t => t.props.title)).toEqual(['One', 'Two']);
  });

  it('reads a number as it is typed', () => {
    expect([guiNumber('12'), guiNumber('$1f'), guiNumber('0x1F'), guiNumber('%101'), guiNumber('-3'), guiNumber('1.5'), guiNumber('1f'), guiNumber('1f', true), guiNumber(''), guiNumber('x')])
      .toEqual([12, 31, 31, 5, -3, 1.5, null, 31, null, null]);
  });

  it('asks in dialogs and waits for each answer', () => {
    const answers: Record<string, unknown> = {
      alert: true, confirm: true, prompt: 'typed', choose: 1, form: { key: '$7f', name: 'x', fast: true, mode: 'b', big: '999' },
      open: [{ name: 'a.bin', bytes: Uint8Array.of(1, 2, 3) }], save: 'out.prg',
    };
    const s = stage((msg, st) => {
      if (msg.t !== 'dialog') return;
      const d = msg.dialog;
      st.push({ t: 'answer', id: msg.id, value: d.kind === 'menu' ? d.items[2].id : answers[d.kind] });
    });
    const run = js([
      'gui.alert("Hello");',
      'print(gui.confirm("Sure?", { yes: "Do it" }), gui.prompt("Name?", "start"));',
      'print(gui.choose("Which?", ["a", "b", "c"]));',
      'const f = gui.form("Settings", { key: { label: "Key byte", value: 0x5a, hex: true }, name: "n", fast: false, mode: ["a", "b"], big: { value: 1, max: 100 } });',
      'print(f.key, f.name, f.fast, f.mode, f.big);',
      'const file = gui.openFile({ filters: [{ name: "Binary", extensions: ["bin", "*.prg"] }] });',
      'print(file.name, file.bytes.length, gui.saveFile("out.prg", file.bytes));',
      'print(gui.menu(["Cut", "-", "Paste"]));',
    ], s);
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['true typed', 'b', '127 x true b 100', 'a.bin 3 out.prg', 'Paste']);
    const dialogs = s.said.flatMap(m => (m.t === 'dialog' ? [m.dialog] : []));
    expect(dialogs.map(d => d.kind)).toEqual(['alert', 'confirm', 'prompt', 'choose', 'form', 'open', 'save', 'menu']);
    expect(dialogs[1]).toMatchObject({ text: 'Sure?', yes: 'Do it', no: 'No' });
    expect(dialogs[2]).toMatchObject({ text: 'Name?', value: 'start' });
    expect(dialogs[4]).toMatchObject({ title: 'Settings', fields: [
      { key: 'key', label: 'Key byte', type: 'number', value: 0x5a, hex: true }, { key: 'name', label: 'Name', type: 'text', value: 'n' },
      { key: 'fast', type: 'check', value: false }, { key: 'mode', type: 'select', options: ['a', 'b'], value: 'a' }, { key: 'big', type: 'number', value: 1, max: 100 },
    ] });
    expect(dialogs[5]).toMatchObject({ filters: [{ name: 'Binary', extensions: ['bin', 'prg'] }], many: false });
    // a dialog that is cancelled gives nothing
    const none = stage((msg, st) => { if (msg.t === 'dialog') st.push({ t: 'answer', id: msg.id, value: msg.dialog.kind === 'confirm' ? false : null }); });
    expect(js(['print(gui.confirm("?"), gui.prompt("?"), gui.choose("?", ["a"]), gui.form("f", { a: 1 }), gui.openFile(), gui.saveFile("x", [1]), gui.menu(["a"]));'], none).prints).toEqual(['false null null null null null null']);
  });

  it('handles what was done while it waited for an answer after the answer', () => {
    const s = stage((msg, st) => {
      if (msg.t === 'window') st.click('Ask');
      if (msg.t === 'dialog') { st.click('Other'); st.push({ t: 'answer', id: msg.id, value: true }); st.close(); }
    });
    const run = js([
      'const w = gui.window("Order");',
      'w.button("Ask", () => { print("asked", gui.confirm("?")); });',
      'w.button("Other", () => print("other"));',
    ], s);
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['asked true', 'other']);
  });

  it('has timers, and a loop of the script\'s own with gui.update() and gui.sleep()', () => {
    const s = stage();
    const run = js([
      'const w = gui.window("Clock");',
      'const label = w.label("0");',
      'let n = 0;',
      'const tick = gui.every(100, () => { n++; label.text = String(n); if (n === 3) tick.cancel(); });',
      'gui.after(250, () => print("after", n));',
      'gui.sleep(1000);',
      'print("ticks", n, tick.active);',
      'let rounds = 0;',
      'while (gui.update() && rounds < 5) rounds++;',
      'print("rounds", rounds);',
      'w.close();',
      'print(gui.update(), w.open, String(w));',
    ], s);
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['after 2', 'ticks 3 false', 'rounds 5', 'false false [window "Clock", closed]']);
    expect(s.said.filter(m => m.t === 'set').map(m => (m.t === 'set' ? m.props.text : ''))).toEqual(['1', '2', '3']);
  });

  it('ends when there is nobody left to do anything, and with gui.quit()', () => {
    // nobody answers: the run ends with its windows closed
    const s = stage();
    const run = js(['gui.window("One").label("x");', 'gui.window("Two");'], s);
    expect(run.error).toBeUndefined();
    expect(s.said.map(m => m.t)).toEqual(['window', 'window', 'close', 'close']);
    const q = stage((msg, st) => { if (msg.t === 'window' && msg.win.title === 'Two') { st.window(); st.push({ t: 'event', win: msg.win.id, node: find(msg.win, 'Quit').id, name: 'click' }); } });
    const quit = js(['gui.window("One");', 'gui.window("Two").button("Quit", () => gui.quit());', 'gui.run();', 'print("after", gui.windows.length);'], q);
    expect(quit.prints).toEqual(['after 0']);
  });

  it('lets a window say no to being closed, tells of keys and of its size, and has menus', () => {
    let step = 0;
    const s = stage((msg, st) => {
      if (msg.t === 'window' && step === 0) {
        step = 1;
        const save = msg.win.menus[0].children![0];
        expect(msg.win.menus).toMatchObject([{ text: 'File', children: [{ text: 'Save', key: 'Ctrl+S', enabled: true }, { sep: true }, { text: 'More', children: [{ text: 'Deep', checked: true }] }] }]);
        expect(msg.win.keys).toBe(true);
        st.push({ t: 'menu', win: msg.win.id, item: save.id }, { t: 'key', win: msg.win.id, key: 'F5', shift: true, ctrl: false, alt: false },
          { t: 'frame', win: msg.win.id, x: 10, y: 20, width: 500, height: 300 }, { t: 'close', win: msg.win.id }, { t: 'close', win: msg.win.id });
      }
    });
    const run = js([
      'const w = gui.window("Doc", { status: "ready" });',
      'const file = w.menu("File");',
      'const save = file.item("Save", () => { print("saved"); save.enabled = false; }, { key: "Ctrl+S" });',
      'file.separator();',
      'file.submenu("More").item("Deep", null, { checked: true });',
      'w.onKey = e => print("key", e.key, e.shift);',
      'w.onResize = (width, height) => { print("size", width, height, w.x, w.y); w.status = width + " wide"; };',
      'let asked = 0;',
      'w.onClose = () => { asked++; print("close?", asked); return asked > 1; };',
    ], s);
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['saved', 'key F5 true', 'size 500 300 10 20', 'close? 1', 'close? 2']);
    const frames = s.said.flatMap(m => (m.t === 'frame' ? [m.frame] : []));
    expect(frames[0].menus[0].children![0].enabled).toBe(false);
    expect(frames[frames.length - 1].status).toBe('500 wide');
  });

  it('draws on a canvas, a command at a time, and makes pictures of sprites, characters and bitmaps', () => {
    let step = 0;
    const s = stage((msg, st) => {
      if (msg.t === 'window' && step === 0) { step = 1; st.push({ t: 'event', win: msg.win.id, node: find(msg.win, 'canvas').id, name: 'click', at: { x: 3, y: 4, button: 0, buttons: 1, shift: false, ctrl: true, alt: false } }); }
      else if (msg.t === 'draw' && step === 1) { step = 2; st.close(); }
    });
    const run = js([
      'const w = gui.window("Draw");',
      'const c = w.canvas(48, 21, { scale: 4, background: "blue" });',
      'c.clear("black").line(0, 0, 47, 20, "white").rect(1, 1, 5, 5, 2, { fill: true }).circle(10, 10, 4, "#ff8800").text(0, 0, "HI", "yellow", { size: 8 });',
      'const sprite = gui.sprite([0x80, 0, 1].concat(new Array(60).fill(0)), { color: "red" });',
      'c.image(24, 0, sprite, { scale: 1 });',
      'c.onClick = e => { c.pixel(e.x, e.y, e.ctrl ? 7 : 1); };',
      'c.onMove = () => {};',
      'print(sprite.width, sprite.height, sprite.pixels[0], sprite.pixels[1], sprite.pixels[23]);',
      'const mc = gui.sprite([0b00011011].concat(new Array(62).fill(0)), { multicolor: true, color: 2, mc1: 5, mc2: 6, background: 0 });',
      'print(Array.from(mc.pixels.subarray(0, 8)).join(" "));',
      'const font = gui.chars([0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x01], { columns: 2, color: 1, background: 6 });',
      'print(font.width, font.height, font.pixels[0], font.pixels[8], font.pixels[7 * 16 + 15]);',
      'const bm = gui.bitmap(new Uint8Array(8000).fill(0x80), { screen: new Uint8Array(1000).fill(0x12) });',
      'print(bm.width, bm.height, bm.pixels[0], bm.pixels[1]);',
      'const own = gui.image(2, 1, [0, 1], { palette: ["#ff0000", "white"] });',
      'print(own.palette.join(" "));',
      'w.image(sprite, { scale: 2 });',
    ], s);
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['24 21 2 255 2', '0 0 5 5 2 2 6 6', '16 8 1 6 1', '320 200 1 2', '#ff0000 c1']);
    const w = s.said[0];
    if (w.t !== 'window') throw new Error('no window');
    const canvas = find(w.win, 'canvas');
    expect(canvas.props).toMatchObject({ width: 48, height: 21, scale: 4, background: 6, moves: true, wheels: false });
    expect(canvas.draw!.cmds.map(c => c[0])).toEqual(['clear', 'line', 'rect', 'circle', 'text', 'image']);
    expect(canvas.draw!.cmds[1]).toEqual(['line', 0, 0, 47, 20, 1, 1]);
    expect(canvas.draw!.cmds[3]).toEqual(['circle', 10, 10, 4, '#ff8800', false, 1]);
    // the click's pixel is the only thing said after the window: the new command, not the picture anew
    const draws = s.said.filter(m => m.t === 'draw');
    expect(draws).toHaveLength(1);
    expect(draws[0]).toMatchObject({ epoch: canvas.draw!.epoch, cmds: [['rect', 3, 4, 1, 1, 7, true, 1]] });
    expect(find(w.win, 'image').props).toMatchObject({ scale: 2, image: { width: 24, height: 21 } });
  });

  it('shows the program\'s memory in a hex view as it is after each thing the script does', () => {
    let step = 0;
    const s = stage((msg, st) => {
      if (msg.t === 'window' && step === 0) { step = 1; st.click('Poke'); }
      else if (msg.t === 'set' && step === 1) { step = 2; st.close(); }
    });
    const run = js(['const w = gui.window("Mem");', 'w.hex("data", 4);', 'w.button("Poke", () => { mem[addr("data") + 1] = 0xee; });'], s);
    expect(run.error).toBeUndefined();
    const sets = s.said.filter(m => m.t === 'set');
    expect(sets).toHaveLength(1);
    expect([...(sets[0] as Extract<GuiOut, { t: 'set' }>).props.bytes as Uint8Array]).toEqual([1, 0xee, 3, 4]);
  });

  it('reads and steers Mimir\'s own window', () => {
    const s = stage((msg, st) => {
      if (msg.t !== 'app') return;
      st.push({ t: 'answer', id: msg.id, ...(msg.ask === 'state' ? { value: { tab: 'listing', address: 0x0810, selection: { start: 0x0840, end: 0x0848 }, theme: 'dark', width: 1480, height: 920, project: 'game', file: 'game.prg' } } : msg.ask === 'goto' && msg.args[0] === 0x0811 ? { error: '$0811 is not there' } : { value: true }) });
    });
    const run = js([
      'print(gui.app.tab, hex(gui.app.address), gui.app.selection.end - gui.app.selection.start, gui.app.theme, gui.app.project);',
      'gui.app.goto("data"); gui.app.select("data", addr("data") + 8); gui.app.tab = "graphics"; gui.app.show("memory");',
      'try { gui.app.tab = "nowhere"; } catch (e) { print(e.message.slice(0, 39)); }',
      'gui.app.goto(0x0811);',
    ], s);
    expect(run.prints).toEqual(['listing $0810 8 dark game', 'gui.app: "nowhere" is no tab of Mimir\'s']);
    expect(run.error).toEqual({ msg: 'Error: gui.app.goto: $0811 is not there', line: 4 });
    expect(s.said.flatMap(m => (m.t === 'app' && m.ask !== 'state' ? [[m.ask, ...m.args]] : []))).toEqual([['goto', 0x0840], ['select', 0x0840, 0x0848], ['tab', 'gfx'], ['tab', 'mem'], ['goto', 0x0811]]);
  });

  it('says toasts and progress, and takes the progress away when the run ends', () => {
    const s = stage();
    const run = js(['gui.toast("Done", "ok");', 'gui.progress(0.5, "Half");', 'gui.progress(null, "Busy");'], s);
    expect(run.error).toBeUndefined();
    expect(s.said).toEqual([{ t: 'toast', text: 'Done', kind: 'ok' }, { t: 'progress', on: true, value: 0.5, text: 'Half' }, { t: 'progress', on: true, value: null, text: 'Busy' }, { t: 'progress', on: false, value: null, text: '' }]);
  });

  it('ends the run with an error of a function of its own, with its line, and closes its windows', () => {
    const s = stage((msg, st) => { if (msg.t === 'window') st.click('Boom'); });
    const run = js(['const w = gui.window("Err");', 'w.button("Boom", () => {', '  mem[0x0840] = 9;', '  nothing.here();', '});'], s);
    expect(run.end).toBe('error');
    expect(run.error).toEqual({ msg: 'ReferenceError: nothing is not defined', line: 4 });
    expect(s.said[s.said.length - 1].t).toBe('close');
    // what it did until then is still its result
    expect(run.changes[0].bytes[0]).toBe(9);
  });

  it('says what a widget does not have, and what is no widget, colour or number', () => {
    const s = stage();
    const err = (line: string) => js(['const w = gui.window("E");', line], s).error?.msg ?? '';
    expect(err('w.button("B", { colour: 1 });')).toMatch(/^TypeError: \[button "B"\] has no "colour" \(it has enabled, visible, .*onClick\)$/);
    expect(err('w.label("L").on("click", () => 0);')).toBe('TypeError: [label "L"] tells of nothing, not of "click"');
    expect(err('w.canvas(10, 10).pixel(0, 0, "mauve");')).toMatch(/"mauve" is no colour of the C64's/);
    expect(err('w.number("N", { value: "x" });')).toBe('TypeError: gui: number: value: x is no number');
    expect(err('w.select("S", ["a"]).value = "b";')).toBe('RangeError: [select "S"]: b is none of its choices');
    expect(err('w.address("A", { value: "nosuch" });')).toMatch(/"nosuch" is not a name of the program/);
    expect(err('gui.window("W", { colour: 1 });')).toMatch(/^TypeError: gui.window has no "colour"/);
    expect(err(`for (let i = 0; i < ${GUI_WINDOWS}; i++) gui.window("w" + i);`)).toBe(`RangeError: gui.window: a run has ${GUI_WINDOWS} windows open at most`);
    expect(err('const b = w.button("B"); w.close(); w.label("late");')).toBe('Error: gui: [column] is not in a window any more');
  });

  it('has no windows in a run that is not shown: gui.available says so, and a window is an error', () => {
    const run = js(['print(gui.available, gui.windows.length, gui.update());', 'gui.run(); gui.sleep(10); gui.progress(0.5);', 'gui.window("W");'], null);
    expect(run.prints).toEqual(['false 0 false']);
    expect(run.error).toEqual({ msg: 'Error: gui.window: this run has no window to show it in (gui.available is false: it is not run in Mimir\'s window)', line: 3 });
  });

  it('changes widgets, takes them away, and says the window anew when what is in it changed', () => {
    let step = 0;
    const s = stage((msg, st) => {
      if (msg.t === 'window' && step === 0) { step = 1; st.click('More'); }
      else if (msg.t === 'window' && step === 1) { step = 2; st.click('Less'); }
      else if (msg.t === 'window' && step === 2) { step = 3; st.close(); }
    });
    const run = js([
      'const w = gui.window("Change");',
      'const row = w.row({ gap: 4 });',
      'const extra = [];',
      'row.button("More", () => { extra.push(w.group("Extra").label("more")); w.title = "Changed"; });',
      'row.button("Less", () => { extra[0].parent.remove(); print(w.children.length, row.children.length, String(extra[0])); });',
    ], s);
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['1 2 [label "more"]']);
    const wins = s.said.flatMap(m => (m.t === 'window' ? [m.win] : []));
    expect(wins.map(w => [w.title, w.root.children!.map(c => c.kind).join(' ')])).toEqual([['Change', 'row'], ['Changed', 'row group'], ['Changed', 'row']]);
  });
});

describe('a Python script\'s windows', () => {
  beforeAll(async () => { await loadPython(); });
  const py = (lines: string[], s: Stage | null) => runPy(env, { source: lines.join('\n'), pads: [] }, { gui: s?.host ?? null });

  it('makes a window, with what is given by name as the options, and functions of Python\'s told of what is done', () => {
    let step = 0;
    const s = stage((msg, st) => {
      if (msg.t === 'window' && step === 0) { step = 1; st.change('Key', '$0f'); st.change('Fast', true); st.click('Try'); }
      else if (msg.t === 'set' && step === 1 && msg.props.text === 'key 15 True') { step = 2; st.close(); }
    });
    const run = py([
      'w = gui.window("XOR key", width=400, on_close=lambda: print("closing"))',
      'key = w.number("Key", value=0x5a, min=0, max=255, hex=True)',
      'fast = w.checkbox("Fast", on_change=lambda v: print("fast", v))',
      'out = w.text("nothing yet")',
      'def tried(button):',
      '    out.text = f"key {key.value} {fast.value}"',
      '    mem[addr("data")] ^= key.value',
      '    print(button.text, str(button))',
      'b = w.button("Try")',
      'b.on_click = tried',
      'print(gui.available, len(gui.windows), w.title, w.width)',
    ], s);
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['True 1 XOR key 400', 'fast True', 'Try [button "Try"]', 'closing']);
    const first = s.said[0];
    if (first.t !== 'window') throw new Error('no window');
    expect(first.win.root.children![0].props).toMatchObject({ label: 'Key', value: 0x5a, min: 0, max: 255, hex: true });
    expect(run.changes[0].bytes[0]).toBe(1 ^ 0x0f);
  });

  it('asks in dialogs with Python\'s values, draws on a canvas and has timers', () => {
    const s = stage((msg, st) => {
      if (msg.t === 'dialog') st.push({ t: 'answer', id: msg.id, value: msg.dialog.kind === 'form' ? { key: '10', mode: 'b' } : msg.dialog.kind === 'choose' ? 0 : msg.dialog.kind === 'open' ? [{ name: 'a.bin', bytes: Uint8Array.of(7, 8) }] : true });
    });
    const run = py([
      'f = gui.form("Settings", {"key": {"value": 1, "hex": True}, "mode": ["a", "b"]})',
      'print(f.key, f["mode"], gui.confirm("ok?"), gui.choose("which", ["x", "y"]))',
      'file = gui.open_file(title="Pick")',
      'print(file.name, bytes(file.bytes))',
      'w = gui.window("Draw")',
      'c = w.canvas(8, 8, scale=2)',
      'c.clear(0).pixel(1, 1, "white").line(0, 0, 7, 7, 2, width=2)',
      'pic = gui.sprite(bytes([255] + [0] * 62), color=7)',
      'c.image(0, 0, pic)',
      'n = 0',
      'def tick(t):',
      '    global n',
      '    n += 1',
      '    if n == 2:',
      '        t.cancel()',
      '        w.close()',
      'gui.every(50, tick)',
      'gui.run()',
      'print("ticks", n, pic.width, pic.pixels[0], pic.pixels[8])',
    ], s);
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['16 b True x', 'a.bin b\'\\x07\\x08\'', 'ticks 2 24 7 255']);
    const w = s.said.find(m => m.t === 'window');
    if (w?.t !== 'window') throw new Error('no window');
    expect(find(w.win, 'canvas').draw!.cmds.map(c => c[0])).toEqual(['clear', 'rect', 'line', 'image']);
    expect(find(w.win, 'canvas').draw!.cmds[2]).toEqual(['line', 0, 0, 7, 7, 2, 2]);
  });

  it('ends with the error a function of its own raises, with its line', () => {
    const s = stage((msg, st) => { if (msg.t === 'window') st.click('Boom'); });
    const run = py(['w = gui.window("Err")', 'def boom():', '    mem[0x0840] = 9', '    raise ValueError("no good")', 'w.button("Boom", boom)'], s);
    expect(run.end).toBe('error');
    expect(run.error).toEqual({ msg: 'ValueError: no good', line: 4 });
    expect(run.changes[0].bytes[0]).toBe(9);
    // and Mimir's own errors are Python's
    const none = py(['try:', '    gui.window("W")', 'except RuntimeError as e:', '    print(str(e)[:42])', 'print(gui.available)'], null);
    expect(none.prints).toEqual(['gui.window: this run has no window to show', 'False']);
  });
});
