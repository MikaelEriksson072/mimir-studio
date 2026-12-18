/* What a JavaScript script's values have (spec 10.3): after a dot, the editor suggests the properties and methods of
 * the value before it. The values are those a script is given (script-js.ts): the disk, a file of its directory, the
 * CPU, what a call gives back, a file of the program, bytes (mem, a scratchpad, a file read from the disk), a list
 * and a text. What a name is, is read from the code: `const r = cpu.call(…)`, `for (const f of disk.files)`,
 * `disk.files.map(f => …)`; in a Python script (the same values, core's script-py.ts) `r = cpu.call(…)`,
 * `for f in disk.files:` (in a comprehension and with enumerate too), `disk.files.map(lambda f: …)`. */

/** a property or a method of a value: its name, what is put in (a method with its `(`) and what it is */
export interface JsMember { label: string; insert: string; detail: string }

/** the kinds of value a script works with */
export type JsType = 'disk' | 'diskFile' | 'cpu' | 'regs' | 'file' | 'bytes' | 'text' | 'diskFiles' | 'files' | 'list'
  | 'sindri' | 'machine' | 'unpacked' | 'layers' | 'layer' | 'ranges' | 'ran' | 'texts' | 'screen' | 'brokkr' | 'packed' | 'crunched' | 'memFile' | 'areas' | 'area' | 'loader' | 'loaders' | 'loaderGroup' | 'loaderGroups' | 'loaderFile' | 'loaderFiles' | 'exporter' | 'exportFile' | 'exportFiles' | 'exportChanges' | 'build' | 'lastBuild' | 'builtFile' | 'builtFiles'
  | 'library' | 'libItem' | 'libItems' | 'libFrom' | 'libColors'
  | 'snapshot' | 'snapCpu' | 'snapPort' | 'snapCia' | 'snapSid' | 'snapVic' | 'snapSprite' | 'snapSprites' | 'snapDrive' | 'snapVia' | 'snapModule' | 'snapModules'
  | 'scripts' | 'scriptOne' | 'scriptList' | 'scriptSetting' | 'scriptSettings' | 'scriptPads' | 'scriptTemplate' | 'scriptTemplates'
  | 'tapes' | 'tapeImage' | 'tapeEntry' | 'tapeEntries'
  | 'debug' | 'dbgSession' | 'dbgC64' | 'dbgLive' | 'dbgStop' | 'dbgTrace' | 'dbgTraces' | 'dbgProfile' | 'dbgSnap' | 'dbgSnaps'
  | 'scriptBlock' | 'scriptBlockPorts' | 'scriptBlockPort' | 'scriptBlockPortList'
  | 'assembler' | 'asmChecked' | 'asmFileRow' | 'asmFileRows' | 'asmProblem' | 'asmProblems' | 'asmCycles'
  | 'pictures' | 'picture' | 'picBitmap' | 'picCompare' | 'picSaved'
  | 'cartridges' | 'cartImage' | 'cartChip' | 'cartChips' | 'cartLayout' | 'cartLayouts' | 'cartStart'
  | 'disks' | 'diskImage' | 'diskEntry' | 'diskEntries'
  | 'blocks' | 'block' | 'blockList' | 'struct' | 'structFields' | 'structField' | 'customType' | 'customTypes'
  | 'sid' | 'tune' | 'tunes' | 'tunePlays' | 'sidFile' | 'sidRun' | 'sidPlayer' | 'dump' | 'voices' | 'voice' | 'sidNote'
  | 'gui' | 'guiWindows' | 'guiWindow' | 'guiBox' | 'guiTabs' | 'guiWidget' | 'guiField' | 'guiChoice' | 'guiList' | 'guiTable' | 'guiTree' | 'guiHex' | 'guiText' | 'guiCanvas' | 'guiMenu' | 'guiMenuItem' | 'guiApp' | 'guiPicture' | 'guiTimer';

const m = (label: string, detail: string, call = false): JsMember => ({ label, insert: call ? `${label}(` : label, detail });

/** what every list has (its length, forEach, map, filter …) */
export const LIST: JsMember[] = [
  m('length', 'how many there are'),
  m('forEach', 'forEach(x => …): once for each', true), m('map', 'map(x => …): a list of what each gives', true),
  m('filter', 'filter(x => …): those for which it is true', true), m('find', 'find(x => …): the first for which it is true', true),
  m('some', 'some(x => …): whether it is true for any', true), m('every', 'every(x => …): whether it is true for all', true),
  m('findIndex', 'findIndex(x => …): where the first such one is, or -1', true), m('slice', 'slice(from, to): a part of it, as a list of its own', true),
  m('join', 'join(", "): one text of them all', true),
];

/** what a debugger session has, in the script's memory (debug.start) and in a whole C64 (debug.c64) alike */
/** a session's snapshots (debug.start's and debug.c64's: core's script-debug-snap.ts) */
const DBG_SNAPS = (whole: boolean): JsMember[] => [
  m('takeSnapshot', whole
    ? 'takeSnapshot(name): the whole C64 kept as it stands (its CPU, memory, the VIC and its picture, the CIAs, the drive and the disk under its head, the datasette); gives the snapshot. No name: "Snapshot 1" …; a name taken again takes the place of the snapshot that had it'
    : 'takeSnapshot(name): the session kept as it stands (its memory, registers and counts); gives the snapshot. No name: "Snapshot 1" …; a name taken again takes the place of the snapshot that had it', true),
  m('restoreSnapshot', whole
    ? 'restoreSnapshot(which, { replay }): the C64 set back to a snapshot (the snapshot, its name, or nothing: the one taken last), as a new run from there: what was done to it after the snapshot is not done again. replay: true keeps what the run recorded after it, as the app\'s debugger goes to one. Gives { why: "snapshot", snapshot, how, pc, … }'
    : 'restoreSnapshot(which): the session set back to a snapshot (the snapshot, its name, or nothing: the one taken last); gives { why: "snapshot", snapshot, pc, … }', true),
  m('snapshots', 'the snapshots taken, in the order taken'), m('snapshot', 'snapshot(which): one of them by its name, or the one taken last; null when there is none', true),
  m('removeSnapshot', 'removeSnapshot(which): a snapshot let go (the snapshot, or its name); true when it was there', true), m('clearSnapshots', 'clearSnapshots(): all of them let go; gives how many', true),
];
const DBG_COMMON: JsMember[] = [
  m('pc', 'the program counter (set too: an address or a name)'), m('a', 'A (set too)'), m('x', 'X (set too)'), m('y', 'Y (set too)'), m('sp', 'the stack pointer (set too)'), m('p', 'the status register (set too)'),
  m('flags', 'the flags: { n, v, b, d, i, z, c }'), m('cycles', 'the cycles it has run'), m('instructions', 'the instructions it has run'), m('entry', 'where it started'),
  m('ended', 'how the code ended: "rts", "brk", "jam", or null while it goes on'), m('stopped', 'why it stopped last: { why, pc, line, where, … }'),
  m('line', 'the line of the source at the PC: { file, line }, or null'), m('where', 'the PC in words: its address, its label, its line'), m('next', 'the instruction at the PC'),
  m('machine', 'what it runs in: "memory" (debug.start) or "c64" (debug.c64)'), m('loopAt', 'the loop the PC is in: { from, at, end } (its start, the branch back, the address after it), or null'),
  m('step', 'step(n): run one instruction (or n); gives why it stopped', true), m('over', 'over(): one instruction, a call (JSR) with all it calls', true), m('out', 'out(): on until the routine it is in returns', true),
  m('loop', 'loop(): on until the loop the PC is in is done, from anywhere in it (the debuggers\' Over does it at the loop\'s branch); null when it is in none', true),
  m('run', 'run(max): on until a breakpoint, a watch, a stop or its end (at most max instructions; in a whole C64: cycles)', true), m('runFor', 'runFor(cycles): on for so many cycles (a breakpoint stops it sooner)', true),
  m('runTo', 'runTo(address) or runTo(file, line): on until the PC is there', true),
  m('breakAt', 'breakAt(address) or breakAt(file, line), with { when, every, once }: a breakpoint; when is s => … or a condition as the debugger writes them ("a == $20 && x > 2"), every: only each n-th time; gives its id', true),
  m('watch', 'watch(address, length): stop after a byte there is written with another value; gives its id', true),
  m('stopOnAccess', 'stopOnAccess(address, length, "write", "read" or "access"): stop before the instruction that writes (reads) there; gives its id', true),
  m('stopOnWritten', 'true: stop where the code jumps into code it wrote itself (set too)'),
  m('remove', 'remove(id or address): a breakpoint, a watch or a stop taken away', true), m('clear', 'clear(): all of them taken away', true),
  m('breakpoints', 'its breakpoints: { id, address, file, line, once, hits, conditional, when, every }'), m('watches', 'its watches: { id, address, length, hits }'), m('stops', 'its stops on access: { id, address, length, on, hits }'),
  m('peek', 'peek(address): a byte of the memory it runs in', true), m('get', 'get(address, length): bytes of it', true), m('poke', 'poke(address, value or bytes): set them', true),
  m('stack', 'stack(): the stack from its top down to the stack pointer: { addr, value }', true), m('calls', 'calls(): the calls it is in, the outermost first: { from, to, returnsTo, line, name }', true),
  m('code', 'code(address, count): instructions disassembled, a line each (at the PC when no address is given)', true), m('history', 'history(count): the addresses of the last instructions run', true),
  m('trace', 'trace(count): the last instructions run with the registers they ran with: { n, pc, bytes, text, a, x, y, sp, p, interrupt }', true),
  m('profile', 'profile(): where the time went: { total, own, kernal, basic, other, routines, lines, spots }', true), m('resetProfile', 'resetProfile(): count the time anew from here', true),
  m('coverage', 'coverage(): what ran, as ranges: [{ start, end }]', true), m('ran', 'ran(address): whether the instruction there ran', true), m('written', 'written(): what the code wrote, as ranges: [{ start, end }]', true),
];
export const JS_MEMBERS: Readonly<Record<JsType, readonly JsMember[]>> = {
  // a script's windows (gui: core's script-gui.ts)
  gui: [
    m('available', 'whether windows can be shown here (false: a run with nobody to show them, as a run on files)'),
    m('window', 'window(title, { width, height, x, y, modal, resizable, closable, status, pad, gap, scroll, onClose, onKey }): a window of the script\'s own; the run goes on until its windows are closed', true),
    m('windows', 'the windows that are open'),
    m('app', 'Mimir\'s own window: the tab shown, the cursor\'s address, the selection; goto(address), select(start, end), show(tab)'),
    m('run', 'run(): what is done in the windows is handled until they are all closed (done by itself at the script\'s end)', true),
    m('update', 'update(): shows what changed and handles what was done since, without waiting; false when no window is left (for a loop of the script\'s own)', true),
    m('sleep', 'sleep(ms): waits, with the windows alive', true),
    m('after', 'after(ms, fn): fn is called once, in ms milliseconds; gives a timer with cancel()', true),
    m('every', 'every(ms, fn): fn is called every ms milliseconds until the timer\'s cancel()', true),
    m('quit', 'quit(): closes all the windows (the run ends when the code that called it returns)', true),
    m('alert', 'alert(text, { title, ok }): a message, waited for until it is closed', true),
    m('confirm', 'confirm(text, { title, yes, no }): a question; true for yes', true),
    m('prompt', 'prompt(text, value): a line of text asked for; null when it was cancelled', true),
    m('choose', 'choose(text, items): one of a list asked for; gives the item, or null', true),
    m('form', 'form(title, { key: value, … }): several values asked for at once: a text, a number, true/false, a list to choose from, or { label, value, hex, min, max, type }; gives { key: value }, or null', true),
    m('openFile', 'openFile({ title, filters, many }): a file of the user\'s choice: { name, bytes } (a list with many), or null', true),
    m('saveFile', 'saveFile(name, bytes, { title }): the bytes saved where the user chooses; gives the file\'s name, or null', true),
    m('menu', 'menu(items, { x, y }): a menu at the pointer: texts, "-" for a line, { text, checked, enabled, children }; gives the index chosen (or its value), or null', true),
    m('toast', 'toast(text, kind): a message in the corner of Mimir\'s window ("info", "ok", "warn", "err")', true),
    m('progress', 'progress(value, text): how far the script has come, 0 to 1, shown at the bottom with Stop (null: going on); progress() takes it away', true),
    m('sprite', 'sprite(bytes, { multicolor, color, mc1, mc2, background }): the 63 bytes of a sprite as a picture of 24×21', true),
    m('chars', 'chars(bytes, { columns, multicolor, color, mc1, mc2, background }): characters (8 bytes each) as a picture', true),
    m('bitmap', 'bitmap(bytes, { screen, colors, multicolor, background }): a bitmap of 8000 bytes as a picture of 320×200 (160×200 in multicolour)', true),
    m('image', 'image(width, height, pixels, { palette }): a picture of the script\'s own, a colour a pixel (255: nothing)', true),
    m('rgb', 'rgb(r, g, b): a colour as "#rrggbb"', true),
    m('color', 'color(value): which of the C64\'s 16 colours a name is ("light blue" is 14)', true),
    m('colors', 'the names of the C64\'s 16 colours, in their order: "black", "white", "red" …'),
  ],
  guiWindows: LIST,
  guiWindow: [
    m('title', 'its title'),
    m('status', 'the line at its bottom ("": none)'),
    m('width', 'its width'),
    m('height', 'its height, or null: as high as what is in it'),
    m('x', 'where it is from the left of Mimir\'s window, or null: in the middle'),
    m('y', 'where it is from the top'),
    m('modal', 'whether nothing behind it can be used while it is open'),
    m('resizable', 'whether its corner sizes it'),
    m('closable', 'whether it has a close button'),
    m('open', 'whether it is still open'),
    m('gap', 'the room between its widgets'),
    m('pad', 'the room around them'),
    m('scroll', 'whether what does not fit scrolls'),
    m('align', 'how its widgets are placed across: "stretch", "start", "center", "end"'),
    m('close', 'close(): the window is closed (the run ends when the last one is)', true),
    m('focus', 'focus(widget): it comes to the front, the keys going to the widget', true),
    m('center', 'center(): back to the middle', true),
    m('menu', 'menu(title): a menu in a row under its title: item(text, fn, { key, checked, enabled }), separator(), submenu(text)', true),
    m('find', 'find(name): the widget with the name (its option id), or null', true),
    m('values', 'values(): { name: value } of every widget with a name and a value', true),
    m('set', 'set({ name: value }): values given to the widgets with those names', true),
    m('on', 'on(event, fn): fn is told of "close", "key", "resize" or "move"', true),
    m('onClose', 'a function asked when the user closes it: giving false keeps it open'),
    m('onKey', 'a function told of the keys pressed in it: { key, shift, ctrl, alt }'),
    m('onResize', 'a function told when the user has sized it: (width, height)'),
    m('onMove', 'a function told when the user has moved it: (x, y)'),
    m('row', 'row({ gap, align, justify, wrap }): widgets beside each other', true),
    m('column', 'column({ gap, pad, scroll, align }): widgets under each other', true),
    m('group', 'group(title, { gap }): a frame with a title around widgets', true),
    m('grid', 'grid(columns, { gap }): widgets in columns (a number, or widths: ["120px", "1fr"]); span on a widget takes several', true),
    m('tabs', 'tabs({ selected, onChange }): pages with a tab each: tabs.tab(title) makes one', true),
    m('label', 'label(text, { bold, dim, mono, color, wrap }): a line of text', true),
    m('heading', 'heading(text): a heading', true),
    m('text', 'text(text, { lines, mono, wrap }): text of several lines, in a box that scrolls when it has lines; append() adds a line', true),
    m('button', 'button(text, fn, { primary, danger }): a button; fn(button) is called when it is pressed', true),
    m('link', 'link(text, fn): a text that is pressed as a button', true),
    m('checkbox', 'checkbox(text, { value, onChange }): a box to tick; value is true or false', true),
    m('radio', 'radio(label, options, { value, row, onChange }): one of several, all shown; an option is a text or { text, value }', true),
    m('select', 'select(label, options, { value, onChange }): one of several, in a list that drops down', true),
    m('input', 'input(label, { value, placeholder, password, mono, onChange, onEnter }): a line of text to type', true),
    m('number', 'number(label, { value, min, max, step, hex, digits, onChange }): a number to type, as $5a with hex; kept within min and max', true),
    m('address', 'address(label, { value, onChange }): an address to type, as hex or a name of the program\'s; value is the address or null', true),
    m('textarea', 'textarea(label, { value, lines, mono, onChange }): several lines of text to type', true),
    m('slider', 'slider(label, { value, min, max, step, show, onChange }): a number set by dragging', true),
    m('progress', 'progress(value, { text }): how far something has come, 0 to 1 (null: going on, how far is not known)', true),
    m('list', 'list(items, { selected, lines, mono, onChange, onOpen }): a list to choose a row in; an item is a text or anything with text or name', true),
    m('table', 'table(columns, rows, { selected, lines, sortable, onSelect, onOpen }): rows in columns; a column is a title or { title, key, width, align, mono }', true),
    m('tree', 'tree(nodes, { lines, onSelect, onOpen }): nodes in nodes: { text, open, children } with anything else of the script\'s own', true),
    m('hex', 'hex(start, length, { columns, text, lines, onSelect }): bytes of the program\'s memory as hex and text, shown anew as the script changes them; or bytes of the script\'s own', true),
    m('canvas', 'canvas(width, height, { scale, background, cursor, onClick, onMove, onDown, onUp, onWheel }): a picture the script draws: pixel, line, rect, circle, text, image', true),
    m('image', 'image(picture, { scale, onClick }): a picture (gui.sprite, gui.chars, gui.bitmap, gui.image)', true),
    m('separator', 'separator(): a line across', true),
    m('space', 'space(size): empty room, in pixels', true),
    m('children', 'the widgets in it, in order'),
    m('clear', 'clear(): everything in it is taken out', true),
  ],
  guiBox: [
    m('row', 'row({ gap, align, justify, wrap }): widgets beside each other', true),
    m('column', 'column({ gap, pad, scroll, align }): widgets under each other', true),
    m('group', 'group(title, { gap }): a frame with a title around widgets', true),
    m('grid', 'grid(columns, { gap }): widgets in columns (a number, or widths: ["120px", "1fr"]); span on a widget takes several', true),
    m('tabs', 'tabs({ selected, onChange }): pages with a tab each: tabs.tab(title) makes one', true),
    m('label', 'label(text, { bold, dim, mono, color, wrap }): a line of text', true),
    m('heading', 'heading(text): a heading', true),
    m('text', 'text(text, { lines, mono, wrap }): text of several lines, in a box that scrolls when it has lines; append() adds a line', true),
    m('button', 'button(text, fn, { primary, danger }): a button; fn(button) is called when it is pressed', true),
    m('link', 'link(text, fn): a text that is pressed as a button', true),
    m('checkbox', 'checkbox(text, { value, onChange }): a box to tick; value is true or false', true),
    m('radio', 'radio(label, options, { value, row, onChange }): one of several, all shown; an option is a text or { text, value }', true),
    m('select', 'select(label, options, { value, onChange }): one of several, in a list that drops down', true),
    m('input', 'input(label, { value, placeholder, password, mono, onChange, onEnter }): a line of text to type', true),
    m('number', 'number(label, { value, min, max, step, hex, digits, onChange }): a number to type, as $5a with hex; kept within min and max', true),
    m('address', 'address(label, { value, onChange }): an address to type, as hex or a name of the program\'s; value is the address or null', true),
    m('textarea', 'textarea(label, { value, lines, mono, onChange }): several lines of text to type', true),
    m('slider', 'slider(label, { value, min, max, step, show, onChange }): a number set by dragging', true),
    m('progress', 'progress(value, { text }): how far something has come, 0 to 1 (null: going on, how far is not known)', true),
    m('list', 'list(items, { selected, lines, mono, onChange, onOpen }): a list to choose a row in; an item is a text or anything with text or name', true),
    m('table', 'table(columns, rows, { selected, lines, sortable, onSelect, onOpen }): rows in columns; a column is a title or { title, key, width, align, mono }', true),
    m('tree', 'tree(nodes, { lines, onSelect, onOpen }): nodes in nodes: { text, open, children } with anything else of the script\'s own', true),
    m('hex', 'hex(start, length, { columns, text, lines, onSelect }): bytes of the program\'s memory as hex and text, shown anew as the script changes them; or bytes of the script\'s own', true),
    m('canvas', 'canvas(width, height, { scale, background, cursor, onClick, onMove, onDown, onUp, onWheel }): a picture the script draws: pixel, line, rect, circle, text, image', true),
    m('image', 'image(picture, { scale, onClick }): a picture (gui.sprite, gui.chars, gui.bitmap, gui.image)', true),
    m('separator', 'separator(): a line across', true),
    m('space', 'space(size): empty room, in pixels', true),
    m('children', 'the widgets in it, in order'),
    m('clear', 'clear(): everything in it is taken out', true),
    m('gap', 'the room between its widgets'),
    m('pad', 'the room around them (a column, a tab)'),
    m('align', 'how its widgets are placed across'),
    m('title', 'its title (a group, a tab)'),
    m('enabled', 'whether it can be used (false: shown greyed)'),
    m('visible', 'whether it is shown'),
    m('tooltip', 'the text shown when the pointer rests on it'),
    m('width', 'its width in pixels, or null: as wide as it needs or is given'),
    m('height', 'its height in pixels, or null'),
    m('grow', 'how much of the room left over in its row or column it takes (0: none)'),
    m('span', 'how many columns of a grid it takes'),
    m('name', 'its name (the option id): window.find(name) gives it, window.values() has its value under it'),
    m('kind', 'what it is: "button", "input", "list" …'),
    m('window', 'the window it is in'),
    m('parent', 'what it is in: a row, a column, a group, a grid, a tab, or the window'),
    m('focus', 'focus(): the keys go to it', true),
    m('remove', 'remove(): it is taken out of its window', true),
    m('on', 'on(event, fn): fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …)', true),
  ],
  guiTabs: [
    m('tab', 'tab(title, { pad, gap, scroll }): a new page, to put widgets in', true),
    m('selected', 'which page is shown (0 is the first)'),
    m('pages', 'its pages'),
    m('onChange', 'a function told when another page is chosen: (index)'),
    m('enabled', 'whether it can be used (false: shown greyed)'),
    m('visible', 'whether it is shown'),
    m('tooltip', 'the text shown when the pointer rests on it'),
    m('width', 'its width in pixels, or null: as wide as it needs or is given'),
    m('height', 'its height in pixels, or null'),
    m('grow', 'how much of the room left over in its row or column it takes (0: none)'),
    m('span', 'how many columns of a grid it takes'),
    m('name', 'its name (the option id): window.find(name) gives it, window.values() has its value under it'),
    m('kind', 'what it is: "button", "input", "list" …'),
    m('window', 'the window it is in'),
    m('parent', 'what it is in: a row, a column, a group, a grid, a tab, or the window'),
    m('focus', 'focus(): the keys go to it', true),
    m('remove', 'remove(): it is taken out of its window', true),
    m('on', 'on(event, fn): fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …)', true),
  ],
  guiWidget: [
    m('text', 'the text it shows (a label, a heading, a button, a link, a progress)'),
    m('value', 'what it holds, when it holds something'),
    m('onClick', 'a function called when it is pressed (a button, a link, an image)'),
    m('primary', 'a button: the one meant to be pressed'),
    m('danger', 'a button: one that removes or overwrites'),
    m('bold', 'a label: in bold'),
    m('dim', 'a label: less bright'),
    m('mono', 'a label: in the code\'s letters'),
    m('color', 'a label: its colour'),
    m('image', 'an image: its picture'),
    m('scale', 'an image: how many times enlarged'),
    m('enabled', 'whether it can be used (false: shown greyed)'),
    m('visible', 'whether it is shown'),
    m('tooltip', 'the text shown when the pointer rests on it'),
    m('width', 'its width in pixels, or null: as wide as it needs or is given'),
    m('height', 'its height in pixels, or null'),
    m('grow', 'how much of the room left over in its row or column it takes (0: none)'),
    m('span', 'how many columns of a grid it takes'),
    m('name', 'its name (the option id): window.find(name) gives it, window.values() has its value under it'),
    m('kind', 'what it is: "button", "input", "list" …'),
    m('window', 'the window it is in'),
    m('parent', 'what it is in: a row, a column, a group, a grid, a tab, or the window'),
    m('focus', 'focus(): the keys go to it', true),
    m('remove', 'remove(): it is taken out of its window', true),
    m('on', 'on(event, fn): fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …)', true),
  ],
  guiField: [
    m('value', 'what it holds; setting it shows the new value'),
    m('label', 'the text over it'),
    m('text', 'a checkbox: the text beside it'),
    m('error', 'a number or an address: why what was typed is none ("" when it is one)'),
    m('min', 'a number, a slider: the least'),
    m('max', 'the most'),
    m('step', 'how much an arrow key or a notch changes it'),
    m('hex', 'a number: shown and typed as hex'),
    m('digits', 'a number in hex: at least so many digits'),
    m('placeholder', 'the text shown while it is empty'),
    m('lines', 'a text area: how many lines high'),
    m('onChange', 'a function told when it is changed: (value, widget)'),
    m('onEnter', 'a function called when Enter is pressed in it'),
    m('enabled', 'whether it can be used (false: shown greyed)'),
    m('visible', 'whether it is shown'),
    m('tooltip', 'the text shown when the pointer rests on it'),
    m('width', 'its width in pixels, or null: as wide as it needs or is given'),
    m('height', 'its height in pixels, or null'),
    m('grow', 'how much of the room left over in its row or column it takes (0: none)'),
    m('span', 'how many columns of a grid it takes'),
    m('name', 'its name (the option id): window.find(name) gives it, window.values() has its value under it'),
    m('kind', 'what it is: "button", "input", "list" …'),
    m('window', 'the window it is in'),
    m('parent', 'what it is in: a row, a column, a group, a grid, a tab, or the window'),
    m('focus', 'focus(): the keys go to it', true),
    m('remove', 'remove(): it is taken out of its window', true),
    m('on', 'on(event, fn): fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …)', true),
  ],
  guiChoice: [
    m('value', 'the option chosen: its value (its text when it has no other), or null'),
    m('index', 'which option is chosen (-1: none)'),
    m('text', 'the text of the option chosen'),
    m('options', 'the options: texts, or { text, value }'),
    m('label', 'the text over it'),
    m('onChange', 'a function told when another is chosen: (value, widget)'),
    m('enabled', 'whether it can be used (false: shown greyed)'),
    m('visible', 'whether it is shown'),
    m('tooltip', 'the text shown when the pointer rests on it'),
    m('width', 'its width in pixels, or null: as wide as it needs or is given'),
    m('height', 'its height in pixels, or null'),
    m('grow', 'how much of the room left over in its row or column it takes (0: none)'),
    m('span', 'how many columns of a grid it takes'),
    m('name', 'its name (the option id): window.find(name) gives it, window.values() has its value under it'),
    m('kind', 'what it is: "button", "input", "list" …'),
    m('window', 'the window it is in'),
    m('parent', 'what it is in: a row, a column, a group, a grid, a tab, or the window'),
    m('focus', 'focus(): the keys go to it', true),
    m('remove', 'remove(): it is taken out of its window', true),
    m('on', 'on(event, fn): fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …)', true),
  ],
  guiList: [
    m('items', 'its items'),
    m('selected', 'which row is chosen (-1: none)'),
    m('value', 'the item chosen, or null'),
    m('add', 'add(item): one more at the end', true),
    m('lines', 'how many rows high'),
    m('onChange', 'a function told when a row is chosen: (item, index)'),
    m('onOpen', 'a function told when a row is double-clicked or Enter is pressed: (item, index)'),
    m('enabled', 'whether it can be used (false: shown greyed)'),
    m('visible', 'whether it is shown'),
    m('tooltip', 'the text shown when the pointer rests on it'),
    m('width', 'its width in pixels, or null: as wide as it needs or is given'),
    m('height', 'its height in pixels, or null'),
    m('grow', 'how much of the room left over in its row or column it takes (0: none)'),
    m('span', 'how many columns of a grid it takes'),
    m('name', 'its name (the option id): window.find(name) gives it, window.values() has its value under it'),
    m('kind', 'what it is: "button", "input", "list" …'),
    m('window', 'the window it is in'),
    m('parent', 'what it is in: a row, a column, a group, a grid, a tab, or the window'),
    m('focus', 'focus(): the keys go to it', true),
    m('remove', 'remove(): it is taken out of its window', true),
    m('on', 'on(event, fn): fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …)', true),
  ],
  guiTable: [
    m('columns', 'its columns'),
    m('rows', 'its rows: lists, or things with the columns\' keys'),
    m('selected', 'which row is chosen (-1: none)'),
    m('value', 'the row chosen, or null'),
    m('add', 'add(row): one more at the end', true),
    m('lines', 'how many rows high'),
    m('sortable', 'whether a click on a column\'s title sorts by it'),
    m('onSelect', 'a function told when a row is chosen: (row, index)'),
    m('onOpen', 'a function told when a row is double-clicked: (row, index)'),
    m('enabled', 'whether it can be used (false: shown greyed)'),
    m('visible', 'whether it is shown'),
    m('tooltip', 'the text shown when the pointer rests on it'),
    m('width', 'its width in pixels, or null: as wide as it needs or is given'),
    m('height', 'its height in pixels, or null'),
    m('grow', 'how much of the room left over in its row or column it takes (0: none)'),
    m('span', 'how many columns of a grid it takes'),
    m('name', 'its name (the option id): window.find(name) gives it, window.values() has its value under it'),
    m('kind', 'what it is: "button", "input", "list" …'),
    m('window', 'the window it is in'),
    m('parent', 'what it is in: a row, a column, a group, a grid, a tab, or the window'),
    m('focus', 'focus(): the keys go to it', true),
    m('remove', 'remove(): it is taken out of its window', true),
    m('on', 'on(event, fn): fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …)', true),
  ],
  guiTree: [
    m('nodes', 'its nodes: { text, open, children } and anything else of the script\'s own'),
    m('value', 'the node chosen, or null'),
    m('lines', 'how many rows high'),
    m('onSelect', 'a function told when a node is chosen: (node)'),
    m('onOpen', 'a function told when a node is double-clicked: (node)'),
    m('enabled', 'whether it can be used (false: shown greyed)'),
    m('visible', 'whether it is shown'),
    m('tooltip', 'the text shown when the pointer rests on it'),
    m('width', 'its width in pixels, or null: as wide as it needs or is given'),
    m('height', 'its height in pixels, or null'),
    m('grow', 'how much of the room left over in its row or column it takes (0: none)'),
    m('span', 'how many columns of a grid it takes'),
    m('name', 'its name (the option id): window.find(name) gives it, window.values() has its value under it'),
    m('kind', 'what it is: "button", "input", "list" …'),
    m('window', 'the window it is in'),
    m('parent', 'what it is in: a row, a column, a group, a grid, a tab, or the window'),
    m('focus', 'focus(): the keys go to it', true),
    m('remove', 'remove(): it is taken out of its window', true),
    m('on', 'on(event, fn): fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …)', true),
  ],
  guiHex: [
    m('show', 'show(start, length): other bytes of the program\'s memory, or bytes of the script\'s own', true),
    m('bytes', 'the bytes shown'),
    m('start', 'the address of the first'),
    m('columns', 'how many bytes a row'),
    m('text', 'the text column: "petscii", "screen", "ascii" or "none"'),
    m('selected', 'the address of the byte chosen, or null'),
    m('lines', 'how many rows high'),
    m('onSelect', 'a function told when a byte is clicked: (address)'),
    m('enabled', 'whether it can be used (false: shown greyed)'),
    m('visible', 'whether it is shown'),
    m('tooltip', 'the text shown when the pointer rests on it'),
    m('width', 'its width in pixels, or null: as wide as it needs or is given'),
    m('height', 'its height in pixels, or null'),
    m('grow', 'how much of the room left over in its row or column it takes (0: none)'),
    m('span', 'how many columns of a grid it takes'),
    m('name', 'its name (the option id): window.find(name) gives it, window.values() has its value under it'),
    m('kind', 'what it is: "button", "input", "list" …'),
    m('window', 'the window it is in'),
    m('parent', 'what it is in: a row, a column, a group, a grid, a tab, or the window'),
    m('focus', 'focus(): the keys go to it', true),
    m('remove', 'remove(): it is taken out of its window', true),
    m('on', 'on(event, fn): fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …)', true),
  ],
  guiText: [
    m('text', 'its text'),
    m('append', 'append(...values): a line more at the end, which is scrolled to', true),
    m('clear', 'clear(): no text', true),
    m('lines', 'how many lines high its box is (0: as high as its text)'),
    m('mono', 'in the code\'s letters'),
    m('wrap', 'whether long lines go on on the next'),
    m('tail', 'whether it stays scrolled to its end'),
    m('enabled', 'whether it can be used (false: shown greyed)'),
    m('visible', 'whether it is shown'),
    m('tooltip', 'the text shown when the pointer rests on it'),
    m('width', 'its width in pixels, or null: as wide as it needs or is given'),
    m('height', 'its height in pixels, or null'),
    m('grow', 'how much of the room left over in its row or column it takes (0: none)'),
    m('span', 'how many columns of a grid it takes'),
    m('name', 'its name (the option id): window.find(name) gives it, window.values() has its value under it'),
    m('kind', 'what it is: "button", "input", "list" …'),
    m('window', 'the window it is in'),
    m('parent', 'what it is in: a row, a column, a group, a grid, a tab, or the window'),
    m('focus', 'focus(): the keys go to it', true),
    m('remove', 'remove(): it is taken out of its window', true),
    m('on', 'on(event, fn): fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …)', true),
  ],
  guiCanvas: [
    m('clear', 'clear(color): everything drawn is taken away (to its background, or the colour)', true),
    m('pixel', 'pixel(x, y, color): one pixel', true),
    m('line', 'line(x1, y1, x2, y2, color, { width }): a line', true),
    m('rect', 'rect(x, y, width, height, color, { fill, width }): a rectangle', true),
    m('fill', 'fill(x, y, width, height, color): a filled rectangle', true),
    m('circle', 'circle(x, y, radius, color, { fill, width }): a circle', true),
    m('text', 'text(x, y, text, color, { size, mono, bold, align }): text', true),
    m('image', 'image(x, y, picture, { scale }): a picture (gui.sprite, gui.chars, gui.bitmap, gui.image)', true),
    m('scale', 'how many times enlarged it is shown'),
    m('background', 'its colour where nothing is drawn'),
    m('cursor', 'the pointer over it: "default", "crosshair", "pointer", "move" …'),
    m('smooth', 'whether it is smoothed when enlarged (false: sharp pixels)'),
    m('onClick', 'a function told of a click: ({ x, y, button, shift, ctrl, alt }) in the canvas\' own pixels'),
    m('onDown', 'a function told when a button goes down'),
    m('onMove', 'a function told as the pointer moves (buttons says which are held)'),
    m('onUp', 'a function told when a button is let go'),
    m('onWheel', 'a function told of the wheel: delta is -1 or 1'),
    m('enabled', 'whether it can be used (false: shown greyed)'),
    m('visible', 'whether it is shown'),
    m('tooltip', 'the text shown when the pointer rests on it'),
    m('width', 'its width in pixels, or null: as wide as it needs or is given'),
    m('height', 'its height in pixels, or null'),
    m('grow', 'how much of the room left over in its row or column it takes (0: none)'),
    m('span', 'how many columns of a grid it takes'),
    m('name', 'its name (the option id): window.find(name) gives it, window.values() has its value under it'),
    m('kind', 'what it is: "button", "input", "list" …'),
    m('window', 'the window it is in'),
    m('parent', 'what it is in: a row, a column, a group, a grid, a tab, or the window'),
    m('focus', 'focus(): the keys go to it', true),
    m('remove', 'remove(): it is taken out of its window', true),
    m('on', 'on(event, fn): fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …)', true),
  ],
  guiMenu: [
    m('item', 'item(text, fn, { key, checked, enabled }): an item; fn is called when it is chosen, or its key ("Ctrl+S") pressed in the window', true),
    m('separator', 'separator(): a line between items', true),
    m('submenu', 'submenu(text): a menu in the menu', true),
    m('clear', 'clear(): no items', true),
    m('text', 'its title'),
    m('enabled', 'whether it can be opened'),
  ],
  guiMenuItem: [
    m('text', 'its text'),
    m('key', 'the key that does the same in the window ("Ctrl+S")'),
    m('enabled', 'whether it can be chosen'),
    m('checked', 'true or false: shown with a tick (null: none)'),
    m('onClick', 'the function called when it is chosen'),
  ],
  guiApp: [
    m('tab', 'the tab Mimir shows: "listing", "source", "gfx", "mem", "scripts" …; setting it shows another'),
    m('tabs', 'the tabs\' names'),
    m('address', 'where the cursor is, or null'),
    m('selection', 'what is selected: { start, end } (end the address after the last byte), or null'),
    m('theme', '"dark" or "light"'),
    m('width', 'the width of Mimir\'s window in pixels'),
    m('height', 'its height'),
    m('project', 'the project\'s name'),
    m('file', 'the name of the program\'s first file'),
    m('show', 'show(tab): the tab is shown', true),
    m('goto', 'goto(address): the cursor goes there, in the listing', true),
    m('select', 'select(start, end): the bytes are selected in the listing', true),
  ],
  guiPicture: [
    m('width', 'its width in pixels'),
    m('height', 'its height'),
    m('pixels', 'a colour each pixel, row by row (255: nothing there)'),
    m('palette', 'the colours the pixels\' numbers stand for, or null: the C64\'s 16'),
  ],
  guiTimer: [
    m('active', 'whether it will still call its function'),
    m('cancel', 'cancel(): it calls no more', true),
  ],
  disk: [
    m('name', 'the disk\'s name, as its directory heads it'), m('id', 'the disk\'s ID (two characters) and DOS type'), m('tracks', 'how many tracks the image holds (35, or 40)'),
    m('files', 'its directory: a list of { name, type, blocks, track, sector }'),
    m('read', 'read(file or "NAME"): the file\'s bytes, its load address first', true), m('sector', 'sector(track, sector): the sector\'s 256 bytes', true),
  ],
  diskFile: [
    m('name', 'the file\'s name in the directory'), m('type', 'its type: "PRG", "SEQ", "USR", "REL" or "DEL"'), m('blocks', 'how many blocks the directory says it has'),
    m('track', 'the track its first sector is on'), m('sector', 'its first sector'),
  ],
  cpu: [
    m('call', 'call("name" or address, { a, x, y, c }): run the program\'s code until it returns; gives { a, x, y, p, c, z, n, brk }', true),
    m('limit', 'the instructions one call may take before it is stopped (50 million): set it lower for code that may not return'),
  ],
  regs: [
    m('a', 'A as the code left it'), m('x', 'X as the code left it'), m('y', 'Y as the code left it'), m('p', 'the status register (N V - B D I Z C)'),
    m('c', 'the carry flag: true or false'), m('z', 'the zero flag: true or false'), m('n', 'the negative flag: true or false'), m('brk', 'true when the code ended at a BRK, not an RTS'),
  ],
  file: [m('start', 'the address of the file\'s first byte'), m('end', 'the address after its last byte')],
  bytes: [
    m('length', 'how many bytes'),
    m('fill', 'fill(value, from, to): the same byte in each', true), m('set', 'set(bytes, at): bytes copied in, from position at', true),
    m('subarray', 'subarray(from, to): a part of it that is still the same memory', true), m('slice', 'slice(from, to): a copy of a part of it', true),
    m('indexOf', 'indexOf(value, from): where the byte first is, or -1', true), m('includes', 'includes(value): whether the byte is there', true),
    m('forEach', 'forEach((b, i) => …): once for each byte', true), m('every', 'every((b, i) => …): whether it is true for all', true), m('some', 'some((b, i) => …): whether it is true for any', true),
    m('reduce', 'reduce((sum, b) => sum + b, 0): one value of them all (a checksum)', true), m('join', 'join(" "): the bytes as one text', true),
  ],
  text: [
    m('length', 'how many characters'),
    m('padEnd', 'padEnd(width): spaces after it, up to a width', true), m('padStart', 'padStart(width, "0"): filled in front, up to a width', true),
    m('trim', 'trim(): without the spaces around it', true), m('startsWith', 'startsWith("…"): whether it begins so', true), m('includes', 'includes("…"): whether it has it', true),
    m('toLowerCase', 'toLowerCase(): in small letters', true), m('toUpperCase', 'toUpperCase(): in capitals', true), m('slice', 'slice(from, to): a part of it', true),
    m('charCodeAt', 'charCodeAt(i): the code of its character i', true), m('split', 'split(" "): a list of its parts', true),
  ],
  diskFiles: LIST, files: LIST, list: LIST, layers: LIST, ranges: LIST, texts: LIST, tunes: LIST, dump: LIST,
  libItems: LIST, blockList: LIST, structFields: LIST, customTypes: LIST, snapSprites: LIST, snapModules: LIST,
  tapeEntries: LIST, cartChips: LIST, cartLayouts: LIST,
  asmFileRows: LIST, asmProblems: LIST,
  debug: [
    m('start', 'start(where, { at, a, x, y, p, c, breakpoints, limit }): a session that steps code in the script\'s memory: where is an address or a name, a check (assembler.check(), assembler.assemble(text)), or nothing in an Assembler project (its program, with the Assembler\'s breakpoints)', true),
    m('c64', 'c64(where, { at, disk, tape, tapeAt, breakpoints, limit, rewind }): a session in a whole C64 of the script\'s own (the VIC, the SID, the CIAs, the drive, the datasette): where is nothing (the program from its start, as Debug starts it), an address or a name, or a check', true),
    m('live', 'the app\'s debugger as it stood when the script started (debug.live.on: it is debugging), and what it is asked to do: step(), over(), continue(), runTo() …'),
    m('project', 'whose debugger the app\'s is: "assembler", "reassembler", or null'),
    m('assembler', 'true in an Assembler project: its own debugger is there to ask'), m('breakpoints', 'the app\'s breakpoints: { file, line } in an Assembler project, { address, when, every } in the re-assembler'), m('machine', 'where the app\'s Debug runs: "memory" or "c64"'),
    m('accessStops', 'the re-assembler\'s stops on access: { start, end, on }'), m('watches', 'the re-assembler\'s watches: their addresses'), m('stopWritten', 'true: the re-assembler\'s Debug stops where the run jumps into code the program wrote'),
    m('requests', 'what the script has asked of the app\'s debugger so far, in words'),
    m('setBreakpoints', 'setBreakpoints([{ file, line }]) or ([address or { address, when, every }]): the app\'s breakpoints, all of them, when the run has ended well', true),
    m('addBreakpoint', 'addBreakpoint(file, line) or (address, { when, every }): one more of the app\'s breakpoints', true), m('removeBreakpoint', 'removeBreakpoint(file, line) or (address): one taken away', true), m('clearBreakpoints', 'clearBreakpoints(file): all of them (a file\'s) taken away', true),
    m('setCondition', 'setCondition(address, { when, every }): a breakpoint of the re-assembler\'s gets a condition (null: none)', true),
    m('addAccessStop', 'addAccessStop(start, end, "write", "read", "access" or "change"): a watchpoint; the re-assembler\'s Debug stops before a write (a read, any access) to those bytes, or after a write that left another value in one', true), m('removeAccessStop', 'removeAccessStop(start, end): one taken away', true), m('clearAccessStops', 'clearAccessStops(): all of them taken away', true),
    m('addWatch', 'addWatch(address): a byte the re-assembler\'s debugger shows while it debugs', true), m('removeWatch', 'removeWatch(address): one taken away', true), m('clearWatches', 'clearWatches(): all of them taken away', true),
    m('setStopWritten', 'setStopWritten(on): the re-assembler\'s Debug stops where the run jumps into code the program wrote', true),
    m('open', 'open({ go, machine, from, to }): start the app\'s Debug when the run has ended well (go: run to the first breakpoint; machine: "memory" or "c64"; from: where it starts; to: an address, or { file, line }, it runs to)', true),
    m('checkCondition', 'checkCondition(text): null when a breakpoint\'s condition can be read, else why not', true),
  ],
  dbgSession: [...DBG_COMMON, m('save', 'save(): the session as it stands (its memory, registers and counts), to go back to', true), m('restore', 'restore(state): back to what save() gave', true), ...DBG_SNAPS(false)],
  dbgC64: [
    ...DBG_COMMON,
    m('seconds', 'the C64\'s time since it was switched on, in seconds'), m('raster', 'where the beam is: { line, cycle, compare, irq }'), m('port', 'the processor port ($01)'),
    m('io', 'the chips with no read\'s side effect: { vic, sid, colour, cia1, cia2 } (peek gives 0 for a register)'), m('ram', 'the C64\'s RAM itself, under the ROMs and the I/O'),
    m('typed', 'what was typed at READY to start the program ("RUN", "SYS 2064"), or null'), m('loadFailed', 'true: the program\'s own LOAD did not find its file'),
    m('place', 'where the PC is: { kind: "listing", "copy", "live" or "rom", address, at }'), m('canFreeze', 'true: the cartridge has a freeze button'), m('frozen', 'true: the freeze button was pressed'),
    m('disk', 'true: a disk is in the drive'), m('tape', 'the datasette: { pos, length, motor }, or null with no tape'),
    m('runFrames', 'runFrames(n): on for n frames of the picture (a breakpoint stops it sooner)', true), m('runSeconds', 'runSeconds(s): on for s seconds of the C64\'s time', true), m('runToRaster', 'runToRaster(line): on until the beam is at the start of the raster line', true),
    m('memory', 'memory(): the 64 KB as the CPU sees them now, a copy', true),
    m('rasterTime', 'rasterTime(): the interrupts\' routines on the raster: { frames, routines, busy, warnings }', true), m('findings', 'findings(): what ran that the listing does not have as code', true),
    m('screen', 'screen(): the text screen\'s 25 lines', true), m('picture', 'picture(): the VIC\'s picture: { width, height, pixels }, a C64 colour a pixel', true),
    m('sprites', 'sprites(): the sprites as the VIC drew them in the last frame', true), m('vicLines', 'vicLines(): what the VIC had on each raster line of the last frame: the cycles it took (bad, sprites, waited) and what it showed (gfx: border, display, d011, d016, d018, bank, vc, rc, screen, colours, sprites)', true), m('vicWrites', 'vicWrites(): the writes to the VIC in the last frame, each with its line and cycle', true),
    m('type', 'type(text): into the keyboard buffer (10 characters at most)', true), m('keys', 'keys(["a", "space"]): the keys held down from now on (none: let go)', true), m('press', 'press(keys, frames): the keys held for so many frames (5), then let go; gives why it stopped', true),
    m('joystick', 'joystick(port, "up fire"): what the joystick in port 1 or 2 does from now on (nothing: let go)', true),
    m('insertDisk', 'insertDisk(bytes or null): another disk in the drive', true), m('insertTape', 'insertTape(bytes or null, at): another tape in the datasette', true), m('loads', 'loads(): the loads and saves the KERNAL was asked for so far', true),
    m('freeze', 'freeze(): press the cartridge\'s freeze button', true),
    m('back', 'back(n): one instruction back (or n), the whole C64 as it was then; gives { why: "back", steps, pc, … }, steps 0 when it goes no further back', true), m('backOver', 'backOver(): a step back, and over the whole routine or interrupt whose RTS or RTI it goes back over', true),
    m('backOut', 'backOut(): back to before the routine the PC is in was called: its JSR, or the instruction its interrupt was taken after', true),
    m('rewind', 'true: the run\'s past is kept, so that it can be stepped back (debug.c64(where, { rewind: false }) keeps none)'), m('canBack', 'true: a step back can be taken'), m('canBackOut', 'true: the routine the PC is in was called within the past kept'),
    ...DBG_SNAPS(true),
  ],
  dbgLive: [
    m('on', 'true: the app\'s debugger was debugging when the script started'), m('running', 'true: its run was going on (what is read is as of that moment)'),
    m('project', 'whose it is: "reassembler" or "assembler"'), m('machine', 'what it runs in: "memory" or "c64"'),
    m('pc', 'the program counter'), m('a', 'A'), m('x', 'X'), m('y', 'Y'), m('sp', 'the stack pointer'), m('p', 'the status register'), m('flags', 'the flags: { n, v, b, d, i, z, c }'),
    m('cycles', 'the cycles it has run'), m('instructions', 'the instructions it has run'), m('seconds', 'the C64\'s time in seconds (null in memory only)'), m('ended', 'how the run ended, or null while it goes on'),
    m('where', 'the PC in words'), m('place', 'where the PC is: { kind: "listing", "copy", "live" or "rom", address, at }'), m('line', 'the line of the source at the PC: { file, line } (the Assembler), or null'), m('next', 'the instruction at the PC'),
    m('raster', 'the whole C64: where the beam is, { line, cycle, compare, irq }'), m('port', 'the whole C64: the processor port ($01)'), m('io', 'the whole C64: the chips, { vic, sid, colour, cia1, cia2 }'),
    m('mem', 'the machine\'s memory as the CPU sees it, a copy'), m('peek', 'peek(address): a byte of it', true), m('get', 'get(address, length): bytes of it', true), m('word', 'word(address): two bytes of it as an address', true),
    m('stack', 'stack(): the stack from its top down to the stack pointer', true), m('calls', 'calls(): the calls it is in, the outermost first', true), m('code', 'code(address, count): the memory disassembled, a line each', true),
    m('trace', 'trace(count): the last instructions that ran, with their registers', true), m('profile', 'profile(): where the time went, or null', true), m('rasterTime', 'rasterTime(): the whole C64: the interrupts\' routines on the raster, or null', true),
    m('findings', 'findings(): the re-assembler: what ran that the listing does not have as code', true), m('coverage', 'coverage(): what ran, as ranges', true), m('ran', 'ran(address): whether the instruction there ran', true),
    m('screen', 'screen(): the whole C64\'s text screen, its 25 lines (null in memory only)', true),
    m('picture', 'picture(): the whole C64\'s screen as the debugger\'s C64 screen shows it: { width, height, pixels, x, y } (384 × 272, a C64 colour a pixel; running, the last frame drawn whole; null in memory only), for pictures.save and the rest', true), m('loads', 'loads(): the loads and saves the KERNAL was asked for', true),
    m('tape', 'the datasette: { pos, length, motor }, or null'), m('typed', 'what was typed to start the program, or null'), m('has', 'what the C64 was given: "disk", "tape", "cartridge" …'),
    m('hits', 'how many times each breakpoint was reached: { address, hits }'), m('canFreeze', 'true: the cartridge has a freeze button'), m('frozen', 'true: it was pressed'),
    m('step', 'step(n): the debugger steps one instruction (or n), when the run has ended well', true), m('over', 'over(): steps over a call, and at the branch or JMP that closes a loop runs the loop to its end: Over', true), m('out', 'out(): runs out of the routine', true), m('loop', 'loop(): runs the loop it is in to its end, from anywhere in it', true),
    m('back', 'back(n): Debug in the whole C64 (the re-assembler\'s or the Assembler\'s) steps one instruction back (or n): Back', true), m('backOver', 'backOver(): a step back, and over the routine whose RTS it goes back over: Back over', true), m('backOut', 'backOut(): back to before the call of the routine the PC is in: Back out', true),
    m('canBack', 'true: a step back can be taken (the whole C64, with its past kept)'), m('canBackOut', 'true: the routine the PC is in was called within the past kept'),
    m('continue', 'continue(): runs on (to a breakpoint)', true), m('pause', 'pause(): stops a run that goes on', true), m('stop', 'stop(): ends debugging', true),
    m('runTo', 'runTo(address) or runTo(file, line): runs until the PC is there', true), m('runToRaster', 'runToRaster(line): the whole C64 runs until the beam is at the raster line', true),
    m('set', 'set("a", value): a register set (pc, a, x, y, sp, p)', true), m('poke', 'poke(address, value or bytes): the machine\'s memory set', true), m('freeze', 'freeze(): the cartridge\'s freeze button pressed', true), m('resetProfile', 'resetProfile(): the time counted anew', true),
    m('commands', 'what the script has asked it to do so far, in words'),
    m('snapshots', 'the snapshots the debugger has (its Snapshots box), in the order taken, as they stood when the script started: there after Stop too in the re-assembler'), m('snapshot', 'snapshot(which): one of them by its name, or the one taken last; null when there is none', true),
    m('takeSnapshot', 'takeSnapshot(name): the debugger takes a snapshot of the whole C64 as it stands, running or stopped, when the run has ended well. A name a snapshot has already: that one is let go', true),
    m('restoreSnapshot', 'restoreSnapshot(which): the debugger sets the C64 back to a snapshot (one of snapshots, a name, or nothing: the one taken last); one of an earlier Debug takes that Debug up again', true),
    m('renameSnapshot', 'renameSnapshot(which, name): a snapshot of the debugger\'s gets another name', true), m('removeSnapshot', 'removeSnapshot(which): the debugger lets a snapshot go', true), m('clearSnapshots', 'clearSnapshots(): the debugger lets all of them go', true),
  ],
  dbgSnap: [
    m('name', 'its name'), m('where', 'where the run stood, in words'), m('pc', 'the program counter then'), m('a', 'A then'), m('x', 'X then'), m('y', 'Y then'), m('sp', 'the stack pointer then'), m('p', 'the status register then'), m('flags', 'the flags then: { n, v, b, d, i, z, c }'),
    m('cycles', 'the cycles the run had run'), m('instructions', 'the instructions it had run'), m('seconds', 'the C64\'s time then, in seconds (null in memory only)'),
    m('raster', 'where the beam was: { line, cycle } (null in memory only)'), m('port', 'the processor port ($01) then (null in memory only)'), m('io', 'the chips then: { vic, sid, colour, cia1, cia2 } (null in memory only)'),
    m('mem', 'the 64 KB as the machine had them: the RAM, with a cartridge\'s ROM where it was mapped'), m('peek', 'peek(address): a byte of it', true), m('get', 'get(address, length): bytes of it, a copy', true), m('word', 'word(address): two bytes of it as an address', true),
    m('screen', 'screen(): the text screen\'s 25 lines then (null in memory only)', true), m('picture', 'picture(): the VIC\'s picture then: { width, height, pixels }, a C64 colour a pixel (null in memory only)', true),
    m('diff', 'diff(other, start, end): the bytes that are not the same as in another snapshot, a session as it stands, debug.live or 64 KB of bytes (mem), as ranges { start, end }; start and end keep it to a part of memory', true),
    m('earlier', 'true: it is of a Debug of the app\'s that was stopped since; going to it takes that Debug up again'),
  ],
  dbgStop: [m('why', '"step", "reached", "loop", "raster", "cycles", "breakpoint", "watch", "access", "written", "ended", "limit", "back" or "snapshot"'), m('pc', 'where it stopped'), m('line', 'the line there: { file, line }, or null'), m('where', 'the place in words'), m('ended', 'how the code ended (when it did)'), m('id', 'the breakpoint\'s, the watch\'s or the stop\'s id'), m('hits', 'how many times it has stopped the run'), m('address', 'the byte written or read (a watch, a stop on access)'), m('value', 'what was written'), m('old', 'what was there'), m('by', 'the instruction that wrote it'), m('on', '"write" or "read" (a stop on access)'), m('from', 'where the jump into written code came from'), m('raster', 'the raster line (a whole C64)'), m('cycle', 'the cycle of the line (a whole C64)'), m('seconds', 'the C64\'s time (a whole C64)'), m('steps', 'the instructions gone back (a step back in a whole C64)'), m('snapshot', 'the name of the snapshot gone back to (restoreSnapshot)'), m('how', 'a whole C64 set back to a snapshot: "new" (the run is a new one from it) or "line" (what was recorded after it stays)')],
  dbgTrace: [m('n', 'which instruction of the run it was'), m('pc', 'where it is'), m('bytes', 'its bytes'), m('text', 'the instruction'), m('a', 'A before it ran'), m('x', 'X'), m('y', 'Y'), m('sp', 'the stack pointer'), m('p', 'the status register'), m('interrupt', '"irq" or "nmi" when an interrupt was taken before it, else null')],
  dbgTraces: LIST, dbgSnaps: LIST,
  dbgProfile: [m('total', 'all the cycles counted'), m('own', 'those in the program\'s own code'), m('kernal', 'those in the KERNAL'), m('basic', 'those in BASIC'), m('other', 'those anywhere else'), m('routines', 'the routines, the heaviest first: { address, name, cycles, runs, calls, share, file, line }'), m('lines', 'the lines of the source, the heaviest first: { file, line, cycles, runs, share }'), m('spots', 'the hottest instructions: { address, cycles, runs, share }')],
  // what a script block of an Assembler project gives a script and takes from it (block: core's script-block.ts)
  // pictures of the C64's screen (core's script-pictures.ts)
  pictures: [
    m('save', 'save(picture, "title.png", { format, mode }): the picture as a file the run made, listed under Last run, in the format its name\'s extension says (.png, .kla, .ocp, .art, .dd, .bin, .prg, .asm) or format; gives { name, format, size, off }', true),
    m('file', 'file(picture, format, { mode, load, label }): the picture as a file\'s bytes: "png", "koala", "ocp", "art", "doodle", "bin", "prg" (at load, $2000 when not said) or "asm" (Kick Assembler source under label\'s labels)', true),
    m('bitmap', 'bitmap(picture, { mode }): the picture made a C64 bitmap as the camera of the C64 screen makes it: { mc, bitmap, screen, colorRam, background, off } (mode "auto", "multicolour" or "hires"; off: the pixels that came out another colour); library.add("bitmaps", …) takes it', true),
    m('compare', 'compare(a, b): what differs between two pictures of the same size: { same, pixels, box, cells, border }', true),
    m('crop', 'crop(picture, x, y, width, height): a part of a picture; with no part said the 40 × 25 characters\' 320 × 200', true),
    m('read', 'read(bytes, format): a paint program\'s file (Koala, Advanced Art Studio, Art Studio, Doodle) as a picture of 320 × 200, its bitmap\'s parts with it; its format by its length and load address when not said', true),
    m('draw', 'draw(bitmap): a bitmap\'s parts ({ mc, bitmap, screen, colorRam, background }) drawn as a picture of 320 × 200', true),
    m('formats', 'the formats file() writes: "png", "koala", "ocp", "art", "doodle", "bin", "prg", "asm"'),
  ],
  picture: [
    m('width', 'how many pixels wide'), m('height', 'how many pixels high'), m('pixels', 'a C64 colour (0-15) a pixel, row by row'),
    m('x', 'where the 40 × 25 characters start: the column of their first pixel'), m('y', 'the row of their first pixel'),
    m('mc', 'read and draw: true for a multicolour bitmap'), m('bitmap', 'read and draw: its 8000 bytes of bitmap'), m('screen', 'read and draw: its 1000 bytes of screen'),
    m('colorRam', 'read and draw: its 1000 bytes of colour RAM'), m('background', 'read and draw: its background colour'), m('format', 'read: the paint program\'s format it was in'),
  ],
  picBitmap: [
    m('mc', 'true for a multicolour bitmap, false for a hires one'), m('bitmap', 'its 8000 bytes of bitmap'), m('screen', 'its 1000 bytes of screen (the colours of each cell)'),
    m('colorRam', 'its 1000 bytes of colour RAM (multicolour: each cell\'s %11 colour)'), m('background', 'the background ($d021; a hires picture\'s: the border)'), m('off', 'how many of its 64,000 pixels came out another colour than the picture\'s'),
  ],
  picCompare: [
    m('same', 'true when no pixel differs'), m('pixels', 'how many pixels differ'), m('box', 'the box round them: { x, y, width, height }, or null'),
    m('cells', 'the characters they are in: { col, row } of the 40 × 25'), m('border', 'how many of them are outside the characters'),
  ],
  picSaved: [m('name', 'the file\'s name'), m('format', 'the format it was written in'), m('size', 'its size in bytes'), m('off', 'how many pixels came out another colour (a bitmap\'s format)')],
  scriptBlock: [
    m('run', 'true when a script block runs the script, false when it is run by itself (the inputs are then the values its declarations give)'),
    m('about', 'what the script says it does: its // @about line'),
    m('inputs', 'the inputs\' values by name (block.inputs.count): a number, a text, a list of them, a record { x, y }, as each one\'s type says'),
    m('input', 'input("name"): an input\'s value', true),
    m('output', 'output("name", value): an output given; the value is checked against the output\'s type at once, and what is wrong with it stops the run. An output of the type code takes lines of source (a text, or a list of them), bytes (a list of numbers, written as the instructions they are) or a list of both', true),
    m('writes', 'writes("name"): whether the block writes the output (gives it a label), so a script can make only what is written; true for every one when the script is run by itself', true),
    m('assembler', 'the assembler of the source the block is in: "kickass" or "64tass" (a script that gives code writes its lines for it; "kickass" when the script is run by itself)'),
    m('room', 'how many bytes the block\'s lines can be where it is in the program: from where its bytes start (after the .align of a block of graphics) up to the next bytes that stay where they are, else $ffff, less those of the lines after it that move with it; a script can make less when there is not room for more. null when the script is run by itself, or the block is where nothing is assembled'),
    m('outputs', 'the outputs given so far, by name'),
    m('declared', 'what the script declares: { inputs, outputs }, each { name, type, comment, default }'),
  ],
  scriptBlockPorts: [m('inputs', 'the inputs declared: { name, type, comment, default }'), m('outputs', 'the outputs declared: { name, type, comment }')],
  scriptBlockPort: [m('name', 'its name'), m('type', 'its type as written: "byte[]", "{ x: byte, name: textsc[8] }[]"'), m('comment', 'what its line says it is'), m('default', 'the value its declaration gives it (an input)')],
  scriptBlockPortList: LIST,
  assembler: [
    m('open', 'true in an Assembler project (the project\'s things here are null or empty outside one; assemble() works in any)'),
    m('name', 'the project\'s name'), m('lang', 'its assembler: "kickass" or "64tass"'), m('main', 'its main file, which Run and Build build'), m('args', 'the arguments the build gives the assembler'),
    m('files', 'the folder\'s files: { path, kind, size, lines, main, read, changed }'), m('sources', 'the paths of its sources'), m('outside', 'the files its sources import from outside the folder (read-only)'),
    m('caret', 'the caret in the editor: { file, line }, or null'), m('selection', 'the lines selected: { file, from, to }, or null'), m('selectedText', 'their text, or null'),
    m('has', 'has(path): whether the project has the file', true), m('read', 'read(path): a text file\'s text', true), m('lines', 'lines(path): its lines', true), m('bytes', 'bytes(path): a file\'s bytes', true),
    m('write', 'write(path, text or bytes): a file written (a new one, or all of one there is), in the script\'s copy: the Assembler takes it when the run has ended well', true),
    m('append', 'append(path, text): text after a file\'s last line', true), m('insert', 'insert(path, line, text): lines put in before a line (1 is the first)', true),
    m('replaceLines', 'replaceLines(path, from, to, text): lines from to to replaced ("" takes them out)', true),
    m('remove', 'remove(path): a file taken out (the Recycle Bin, when the run has ended well)', true), m('rename', 'rename(path, to): a file under another name or in another folder', true),
    m('setMain', 'setMain(path): the main file', true), m('setLang', 'setLang("kickass" or "64tass"): the project\'s assembler', true),
    m('changes', 'what the run has asked for so far, a line each'),
    m('check', 'check(): the program the sources make, as the script has them now, checked with Mimir\'s own assembler', true),
    m('assemble', 'assemble(text or { path: text }, { lang, main, args }): a source of the script\'s own assembled; gives a check', true),
    m('patch', 'patch(address, bytes) or patch([{ addr, value }]): bytes of the program written back into the .byte lines (or the data file) that write them', true),
    m('names', 'names(path): the names the sources define, where they are defined and used: { file, name, line, col, def, how }', true), m('refs', 'refs(name): where a name is, in every source', true),
    m('renameName', 'renameName(name, to): a name renamed in every source; gives how many places', true),
    m('marks', 'the blocks marked in the sources (@block … @end): { file, line, end, kind }'), m('blockKinds', 'the kinds of block: sprite, charset, bitmap, screen, music, data, table, text, fill'),
    m('blockText', 'blockText(kind, bytes, { name, at, mc, lang, as, enc, end }): the lines of a block with these bytes, as Insert block writes them (data and table as: bytes, words or lohi; text enc: petscii, screen, petscii-mixed or screen-mixed, and end: none, zero, length or bit7; fill: bytes of one value)', true),
    m('template', 'template(lang, name): the program a new Assembler project starts with', true), m('oneSource', 'oneSource(): the program as one source, its imports put in: { text, inlined, problems }', true),
    m('build', 'build(): build the main file when the run has ended well', true), m('run', 'run(): build it and start it in VICE', true), m('show', 'show(path, line): show a line in the editor', true),
    m('langs', 'the assemblers: "kickass" and "64tass"'),
  ],
  asmChecked: [
    m('ok', 'it assembles and has code to run'), m('problems', 'what is wrong: { file, line, message, text }'), m('warnings', 'what is likely a mistake but assembles'), m('prints', 'what .print printed'),
    m('lang', 'the assembler it was checked as'), m('main', 'the file it starts from'), m('entry', 'where a run starts'), m('entryFrom', '"basic" (the SYS of its BASIC line), "label" (start, main …) or "first"'),
    m('start', 'its first byte\'s address'), m('end', 'the address after its last byte'), m('size', 'how many bytes it writes'), m('ranges', 'the memory its bytes are in: { start, end, size }'),
    m('prg', 'the PRG the build writes (load address and bytes), or null'), m('memory', 'the 64 KB it is assembled into, a copy'), m('names', 'its labels and constants: { name: value }'),
    m('files', 'the sources whose lines write its bytes'), m('outputs', 'the other files its segments and disks make: { name, type, segments, bytes }'), m('programFile', 'the file the program is when the sources say (segments), or null'),
    m('cpus', 'the processors other than the 6502 it is written for (64tass)'), m('missing', 'the files the sources name that are not there'), m('exports', 'the formats export() takes: { kind, label, ext, what }'),
    m('written', 'written(address): whether the program writes that byte', true), m('get', 'get(address, length): its bytes from an address (a name of its own is an address too)', true),
    m('name', 'name(n): a name\'s value, or null', true), m('nameAt', 'nameAt(address): the label there, or null', true),
    m('lineAt', 'lineAt(address): the line that writes the byte: { file, line }, or null', true), m('addrOf', 'addrOf(file, line): where the line\'s first byte goes, or null', true), m('lineBytes', 'lineBytes(file, line): the bytes the line writes', true),
    m('lineCycles', 'lineCycles(file): the cycles of the instruction on each line: { line, addr, cycles, taken, page }', true),
    m('cycles', 'cycles(file, from, to, taken): the cycles of the lines\' code along one path, the branches at the addresses in taken taken', true),
    m('export', 'export(kind, { file, from, to, name }): the program (a source\'s bytes, or a range) as "prg", "bin" (bytes) or "bytes", "vs", "sym", "c", "bas", "hex", "lst", "one" (text)', true),
    m('release', 'release("d64", "d81", "tap", "crt" or "prg", { name, disk, id }): the image of a release of it', true), m('releaseStarts', 'releaseStarts(kind): null when LOAD and RUN start such a release, else why not', true),
    m('load', 'load(): its bytes put in the script\'s memory (cpu.call runs them); gives how many', true),
  ],
  asmFileRow: [m('path', 'its path in the project\'s folder'), m('kind', '"source", "text" or "data"'), m('size', 'its size in bytes'), m('lines', 'a text file\'s lines, else null'), m('main', 'whether it is the main file'), m('read', 'whether the Assembler has read it (a data file no source loads is not)'), m('changed', 'whether the script has changed it')],
  asmProblem: [m('file', 'the file it is in'), m('line', 'its line (0: none known)'), m('message', 'what is wrong'), m('text', 'the file, the line and the message in one')],
  asmCycles: [m('start', 'where the code starts'), m('end', 'the address after it'), m('total', 'the cycles along the path'), m('straight', 'the cycles with no branch taken'), m('calls', 'the calls on the path: their subroutines are not counted'), m('pageMax', 'instructions that can take a cycle more across a page'), m('steps', 'the instructions on the path'), m('branches', 'its branches: { addr, line, taken, onPath, back, other, pass }')],
  cartridges: [
    m('create', 'create(structure, { name, size, fill, data }): a new cartridge with a standard structure ("normal", "ulti", "ocean", "md", "easy", … or a hardware type\'s number), its chips filled with data in the image\'s order; create("custom", { name, hw, exrom, game }) is one with no chips yet', true),
    m('fromProgram', 'fromProgram(bytes, { load, start, basic, name }): a Magic Desk cartridge that copies the program to where it loads and starts it (RUN at $0801, else a jump)', true),
    m('open', 'open(bytes): a cartridge image\'s bytes to work on (a .crt)', true),
    m('project', 'the project\'s cartridge to work on, a copy, or null'),
    m('layouts', 'the standard structures: { key, id, name, sizes }'), m('layout', 'layout(key, size): a structure with its EXROM and GAME lines, banks and chips', true),
    m('types', 'the hardware types: { id, name }'), m('structs', 'the fields of a cartridge\'s structures for blocks.struct: cbm80, vectors, header, chip'),
    m('cbm80', 'cbm80(cold, warm): the nine bytes a cartridge starts with at $8000 (the vectors and "CBM80")', true),
  ],
  cartImage: [
    m('name', 'the cartridge\'s name in the header, 32 characters at most (set too)'), m('fileName', 'the name its file has'), m('hw', 'the hardware type\'s number (set too)'), m('type', 'the hardware type\'s name'),
    m('revision', 'the hardware revision (set too)'), m('version', 'the header\'s version, "1.0"'), m('exrom', 'the EXROM line at reset: 0 active, 1 inactive (set too)'), m('game', 'the GAME line at reset: 0 active, 1 inactive (set too)'),
    m('mode', 'the memory map the lines give: "8k", "16k", "ultimax" or "none"'), m('chips', 'the chips, in the image\'s order'), m('banks', 'the bank numbers, in order'), m('bootBank', 'the bank the C64 starts in'),
    m('total', 'the bytes in the chips'), m('size', 'the image\'s size in bytes'), m('bytes', 'the image as it is now, a copy'), m('start', 'how the C64 starts it: { kind: "cbm80", cold, warm }, { kind: "vectors", nmi, reset, irq } or null'),
    m('chip', 'chip(number): a chip', true), m('find', 'find(bank, address): the chip of a bank at an address (the bank\'s first without one), or null', true),
    m('read', 'read(chip): a chip\'s bytes, a copy', true), m('write', 'write(chip, bytes, at): bytes into a chip, from its start or from at', true), m('fill', 'fill(chip, value): every byte of a chip ($ff)', true),
    m('peek', 'peek(bank, address): the byte a bank has at an address', true), m('poke', 'poke(bank, address, value): set it', true),
    m('get', 'get(bank, address, length): bytes of a bank from an address', true), m('put', 'put(bank, address, bytes): bytes into a bank from an address, over its chips', true),
    m('add', 'add(bank, load, bytes or size, { type, fill, at }): a new chip (a CHIP packet); type "rom", "ram", "flash" or "eeprom"', true),
    m('remove', 'remove(chip): take a chip out', true), m('resize', 'resize(chip, size, fill): make a chip another size', true), m('set', 'set(chip, { bank, load, type }): a chip\'s bank, address and type', true),
    m('setStart', 'setStart(cold, warm, bank): the CBM80 vectors and signature at $8000 (warm: $fe5e when left out)', true), m('setVectors', 'setVectors({ nmi, reset, irq }, bank): the CPU\'s vectors at $fffa of an Ultimax cartridge', true),
    m('list', 'list(): the header and the chips, a line each', true), m('file', 'file(): the image\'s bytes', true),
    m('save', 'save(fileName): the image as a file of the run (Last run: Save…); gives the name', true), m('run', 'run(fileName): start the cartridge in VICE when the run has ended well', true),
  ],
  cartChip: [m('number', 'its number among the chips, from 0'), m('bank', 'its bank'), m('load', 'the address the image maps it at'), m('address', 'the address the CPU sees it at'), m('size', 'its size in bytes'), m('end', 'the address after its last byte'), m('type', '"rom", "ram", "flash" or "eeprom"'), m('typeId', 'its type\'s number')],
  cartLayout: [m('key', 'its key, cartconv\'s: "normal", "md", "easy", …'), m('id', 'the hardware type\'s number'), m('name', 'the hardware type\'s name'), m('sizes', 'the sizes it comes in, in bytes (in cartridges.layouts)'), m('size', 'its bytes of ROM (of layout(key, size))'), m('exrom', 'the EXROM line at reset'), m('game', 'the GAME line at reset'), m('banks', 'how many banks'), m('chips', 'its chips: { bank, load, size, type }')],
  cartStart: [m('kind', '"cbm80" or "vectors"'), m('cold', 'the cold start (cbm80)'), m('warm', 'the warm start, where RESTORE goes (cbm80)'), m('reset', 'the reset vector (vectors)'), m('nmi', 'the NMI vector (vectors)'), m('irq', 'the IRQ vector (vectors)')],
  tapes: [
    m('create', 'create("tap" or "t64", { name }): a new, empty tape (a tape\'s pulses, or a tape archive)', true),
    m('open', 'open(bytes): a tape image\'s bytes to work on (a TAP or a T64)', true),
    m('mounted', 'the tape in the datasette to work on, a copy, or null'), m('kinds', 'the kinds of tape: "tap" and "t64"'),
  ],
  tapeImage: [
    m('kind', '"tap" or "t64"'), m('name', 'a T64\'s name (set: up to 24 characters); a TAP\'s file name'), m('files', 'its files: a list of { number, name, format, type, load, end, size, seconds, errors }'),
    m('find', 'find("name" or a number): a file, or null', true), m('has', 'has("name"): whether a file is on it', true),
    m('read', 'read("name" or a number): a file\'s bytes, without a load address', true), m('prg', 'prg("name" or a number): a file\'s bytes with its load address first', true),
    m('add', 'add("name", bytes, { load, basic, header }): a file after the last one; on a TAP in the KERNAL\'s format, as SAVE writes it', true),
    m('remove', 'remove("name" or a number): a file taken off the tape', true), m('rename', 'rename("name" or a number, "new name"): the file under a new name', true),
    m('list', 'list(): the files, a line each', true), m('size', 'how many bytes the image is'), m('bytes', 'the image as it is now, a copy'), m('file', 'file(): the image\'s bytes', true),
    m('save', 'save("name.tap"): the image a file of the run (Last run: Save…)', true), m('insert', 'insert(): the image in the datasette when the run has ended well', true),
    m('toT64', 'toT64("name"): a TAP\'s files (turbo ones too) as a T64', true), m('toTap', 'toTap(): a T64\'s files written as a TAP in the KERNAL\'s format', true),
    m('version', 'a TAP: its version (1)'), m('seconds', 'a TAP: how long it plays'), m('pulses', 'a TAP: its pulses\' lengths in cycles, a copy'),
    m('unknown', 'a TAP: the stretches no format reads: a list of { from, to, pulses, seconds, short, long }'),
    m('pause', 'pause(seconds): silence at its end (a TAP)', true), m('addPulses', 'addPulses([cycles, …]): pulses of your own at its end (a TAP)', true),
    m('cut', 'cut(from, to): the pulses from one up to another taken out; gives how many (a TAP)', true), m('endOfTape', 'endOfTape(): the KERNAL\'s end-of-tape marker at its end (a TAP)', true),
  ],
  tapeEntry: [m('number', 'its number on the tape, from 0'), m('name', 'its name'), m('format', 'the loader it is in: "cbm" (the KERNAL\'s), "t64", "turbotape", "freeload", …'), m('type', '"prg", "basic", "seq", "end" or "data"'), m('load', 'where it loads, or null'), m('end', 'the address after its last byte, or null'), m('size', 'how many bytes it is'), m('seconds', 'a TAP: when it starts'), m('errors', 'what went wrong reading it, a text each')],
  diskEntries: LIST,
  disks: [
    m('create', 'create("d64" or "d81", { name, id }): a new, formatted disk (a 1541 disk or a 1581 disk)', true),
    m('open', 'open(bytes): a disk image\'s bytes to work on (a D64, a G64\'s sectors, a D81)', true),
    m('mounted', 'the mounted disk to work on, a copy (a D81 that was mounted is kept for scripts), or null'),
    m('kinds', 'the kinds of disk: "d64" and "d81"'), m('blocksFor', 'blocksFor(bytes or a length): how many blocks they take as a file', true),
  ],
  diskImage: [
    m('kind', '"d64" or "d81"'), m('name', 'the disk\'s name (set: up to 16 characters)'), m('id', 'the disk\'s ID (set: two characters)'), m('dosType', 'its DOS type: "2A", "3D"'),
    m('tracks', 'how many tracks it has'), m('sectors', 'how many sectors it has'), m('size', 'how many bytes the image is'), m('free', 'blocks free, as the drive counts them'),
    m('files', 'its directory: a list of { name, type, blocks, size, track, sector, locked, closed }'),
    m('find', 'find("name"): a file\'s entry, or null', true), m('has', 'has("name"): whether a file is on it', true), m('read', 'read("name"): a file\'s bytes (a PRG\'s with its load address first)', true),
    m('add', 'add("name", bytes, { type, load, replace }): a file added in free sectors; type "prg", "seq", "usr" or "del"; load: a load address put in front', true),
    m('remove', 'remove("name"): a file taken off, its sectors free again', true), m('rename', 'rename("name", "new name"): the file under a new name', true),
    m('lock', 'lock("name", on): the file locked (< in a listing) or not', true), m('setType', 'setType("name", "seq"): the file\'s type', true),
    m('sector', 'sector(track, sector): its 256 bytes in the image: what is written there is on the disk', true), m('sectorsOn', 'sectorsOn(track): how many sectors a track has', true),
    m('isFree', 'isFree(track, sector): whether the BAM has it as free', true), m('allocate', 'allocate(track, sector): taken in the BAM', true), m('release', 'release(track, sector): free in the BAM', true),
    m('chain', 'chain("name"): a file\'s sectors in order, a list of { track, sector }', true),
    m('validate', 'validate(): the BAM worked out again from the files, as the drive\'s V command; gives what was wrong, a text each', true),
    m('format', 'format("name", "id"): everything off the disk', true), m('list', 'list(): the directory as LOAD"$" lists it, a line each', true),
    m('bytes', 'the image, as it is now'), m('file', 'file(): the image\'s bytes, a copy', true),
    m('save', 'save("name.d64"): the image a file of the run (Last run: Save…)', true),
    m('mount', 'mount(): the image mounted when the run has ended well (a D81: kept for scripts)', true),
  ],
  diskEntry: [m('name', 'its name'), m('type', '"prg", "seq", "usr", "del", "rel" or "cbm"'), m('blocks', 'its size in blocks'), m('size', 'its size in bytes'), m('track', 'the track of its first sector'), m('sector', 'its first sector'), m('locked', 'true when it is locked'), m('closed', 'false for a file that was never closed')],
  scriptList: LIST, scriptSettings: LIST, scriptPads: LIST, scriptTemplates: LIST,
  scripts: [
    m('all', 'the project\'s scripts: a list of { name, code, source, settings, … }'), m('names', 'their names'), m('self', 'the script that runs'),
    m('find', 'find("name"): a script of the project, or null', true),
    m('library', 'the scripts of the library folder: a list, as all'), m('templates', 'the templates: a list of { name, title, about, code, source, safe, settings }'),
    m('call', 'call("name", { setting: value }): another script\'s code run here, in this run (the same mem and print); gives what its code returns. A JavaScript script calls JavaScript scripts, a Python script both', true),
    m('use', 'use("name"): as call: a script that ends with return { … } is a library', true),
    m('add', 'add("name", source, { code, safe, when, key }): a new script in the project, when the run has ended well; code "js", "py" or "asm" (left out: the language of the script that adds it)', true),
    m('edit', 'edit("name", { source, settings, safe, when, key, name }): a script of the project changed, when the run has ended well', true),
    m('run', 'run("name", { settings }): another script run when this run has ended, as Run runs it', true),
    m('requests', 'what the script has asked for so far, a text each'),
  ],
  scriptOne: [
    m('name', 'its name'), m('code', 'what it is written in: "js", "py" or "asm"'), m('lang', 'the assembler its assembler code is for: "kickass" or "64tass"'), m('source', 'its code'), m('lines', 'how many lines its code is'),
    m('safe', 'true when it runs in safe mode'), m('when', 'when it runs by itself: "build", "load" or null'), m('key', 'the key that runs it, or null'), m('machine', '"c64" when it runs in the whole C64, else null'),
    m('pads', 'its scratchpads: a list of { name, start, end, size }'), m('settings', 'its settings: a list of { name, value, line, comment }'), m('self', 'true for the script that runs'),
    m('setting', 'setting("name"): a setting\'s value as its code writes it, or null', true),
    m('withSettings', 'withSettings({ setting: value }): its code with settings set, a text', true),
    m('call', 'call({ setting: value }): its code run here, in this run; gives what it returns (JavaScript only)', true),
  ],
  scriptSetting: [m('name', 'its name'), m('value', 'its value as the code writes it'), m('line', 'the line it is on'), m('comment', 'what its line says it is')],
  scriptTemplate: [m('name', 'the name a copy gets'), m('title', 'what the list of templates shows'), m('about', 'what it does, in a line'), m('code', '"js", "py" or "asm"'), m('source', 'its code'), m('lines', 'how many lines'), m('safe', 'true when a copy starts in safe mode'), m('settings', 'its settings: a list of { name, value, line, comment }')],
  snapshot: [
    m('name', 'the snapshot\'s file'), m('machine', 'the machine VICE ran: "C64SC" (x64sc) or "C64"'), m('vice', 'the VICE version that wrote it'), m('format', 'the snapshot format, "2.0"'), m('size', 'how many bytes the .vsf is'),
    m('cpu', 'the 6510 as it was: { pc, a, x, y, sp, status, flags }, read and set'), m('port', 'the 6510 port: { data ($01), dir ($00), config }'),
    m('ram', 'all 64 KB of RAM as saved: the zero page, the stack and the RAM under ROM and I/O too'),
    m('cia1', 'CIA 1: { pra, prb, ddra, ddrb, timerA, timerB, latchA, latchB, tod, sdr, mask, cra, crb, flags }'), m('cia2', 'CIA 2 (its port A has the VIC bank): as cia1'),
    m('sid', 'the SID: { regs ($d400-$d418 as last written), volume }'), m('vic', 'the VIC-II: its registers, colour RAM and raster, and what they come to (mode, screenAt, sprites, …)'),
    m('drive', 'drive 8 as it was: { type, model, halfTrack, track, cpu, ram, via1, via2, motor, led }, or null'),
    m('modules', 'the modules the snapshot is made of: a list of { name, version, size, offset }'), m('module', 'module("MAINCPU"): a module\'s bytes, to read and to write', true), m('has', 'has("REU"): whether it has a module', true),
    m('changes', 'what the script has changed so far, a text a module'), m('changed', 'true when it has changed something'),
    m('file', 'file(): the snapshot as the script has it now, the bytes of a .vsf', true), m('reset', 'reset(): the script\'s changes taken back', true),
    m('write', 'write(): the project keeps the snapshot as the script has it now, when the run has ended well; Build & Run restarts that one', true),
  ],
  snapCpu: [m('pc', 'where it was (set: an address or a name)'), m('a', 'the accumulator'), m('x', 'the X register'), m('y', 'the Y register'), m('sp', 'the stack pointer'), m('status', 'the status register'), m('flags', 'the status as a text: "N.-..I.C"')],
  snapPort: [m('data', '$01: the port\'s data'), m('dir', '$00: its direction'), m('config', 'the memory configuration it gives, 0-7 (7: BASIC, KERNAL and I/O)')],
  snapCia: [
    m('pra', 'port A'), m('prb', 'port B'), m('ddra', 'port A\'s direction'), m('ddrb', 'port B\'s direction'), m('timerA', 'timer A as it counts now'), m('timerB', 'timer B as it counts now'),
    m('latchA', 'timer A\'s latch'), m('latchB', 'timer B\'s latch'), m('tod', 'the time of day: tenths, seconds, minutes, hours (4 bytes)'), m('sdr', 'the serial register'),
    m('mask', 'the interrupts that are on'), m('cra', 'control register A'), m('crb', 'control register B'), m('flags', 'the interrupts that are waiting'),
  ],
  snapSid: [m('regs', 'the registers $d400-$d418 as last written: 25 bytes'), m('volume', 'the volume, 0-15')],
  snapVic: [
    m('regs', 'the registers $d000-$d03f as last written: 64 bytes, read and set'), m('colorRam', 'the colour RAM ($d800-$dbff): 1024 bytes, read and set'),
    m('border', 'the border colour, 0-15'), m('background', 'the background colour, 0-15'), m('displayOn', 'true when the screen is on ($d011 bit 4)'),
    m('mode', 'the mode: "text", "mc-text", "ecm-text", "bitmap", "mc-bitmap" or "invalid"'), m('bank', 'the VIC bank, 0-3 (from CIA 2)'),
    m('screenAt', 'where the screen is in memory'), m('charsetAt', 'where the character set is'), m('bitmapAt', 'where the bitmap is'), m('charRom', 'true when the characters come from the ROM'),
    m('rows', '24 or 25'), m('cols', '38 or 40'), m('sprites', 'the 8 sprites: a list of { n, on, x, y, color, mc, wide, tall, behind, pointer, dataAt }'),
    m('line', 'the raster line the VIC was at'), m('cycle', 'the cycle in that line'), m('irqLine', 'the raster interrupt\'s line'), m('irqFlags', 'the interrupts that are waiting ($d019)'), m('model', 'VICE\'s model number (0: 6569 PAL, 3: 6567 NTSC), or null'),
  ],
  snapSprite: [m('n', 'which sprite, 0-7'), m('on', 'true when it is shown'), m('x', 'its x, 0-511'), m('y', 'its y'), m('color', 'its colour, 0-15'), m('mc', 'true when it is multicolour'), m('wide', 'true when it is twice as wide'), m('tall', 'true when it is twice as tall'), m('behind', 'true when it is behind the graphics'), m('pointer', 'its pointer (in the screen\'s last bytes)'), m('dataAt', 'where its 64 bytes are')],
  snapDrive: [
    m('unit', '8'), m('type', 'the drive\'s type as VICE numbers it: 1541, 1542 (a 1541-II), 1571, 1581'), m('model', 'the type\'s name: "1541-II"'),
    m('track', 'the track the head is on, in halves (18.5): read and set'), m('halfTrack', 'the half track the head is on (track 18 is 36)'),
    m('cpu', 'the drive\'s 6502: { pc, a, x, y, sp, status, flags }'), m('ram', 'the drive\'s 2 KB of RAM ($0000-$07ff), read and set; null for a drive it is not read from'),
    m('via1', 'VIA 1 ($1800, the serial bus): { pra, ddra, prb, ddrb, latch1, timer1, timer2, sr, acr, pcr, ifr, ier }'), m('via2', 'VIA 2 ($1c00, the head and the motor): as via1'),
    m('motor', 'true when the motor is on'), m('led', 'true when the LED is on'),
  ],
  snapVia: [m('pra', 'port A'), m('ddra', 'port A\'s direction'), m('prb', 'port B'), m('ddrb', 'port B\'s direction'), m('latch1', 'timer 1\'s latch'), m('timer1', 'timer 1 as it counts now'), m('timer2', 'timer 2 as it counts now'), m('sr', 'the shift register'), m('acr', 'the auxiliary control register'), m('pcr', 'the peripheral control register'), m('ifr', 'the interrupt flags'), m('ier', 'the interrupts that are on')],
  snapModule: [m('name', 'its name: "MAINCPU", "C64MEM", "VIC-II", "DRIVECPU0", …'), m('version', 'its version, "1.4"'), m('size', 'how many bytes it has'), m('offset', 'where its bytes start in the file')],
  blocks: [
    m('all', 'every block of the program, in address order: a list of blocks (as they were when the run started)'), m('count', 'how many blocks there are'),
    m('at', 'at(address): the block that has an address, or null', true), m('in', 'in(start, end): the blocks in a range', true),
    m('of', 'of("type"): the blocks of a type ("code", "bytes", "text", "struct", …) or of a custom type', true), m('find', 'find("label"): the block with a label, or null', true),
    m('mark', 'mark(start, end, type, { fmt, row, mc, colors, init, play, label, comment }): as Mark as; type a type\'s name, a custom type or a struct', true),
    m('struct', 'struct("name", ["x: byte", "hp: byte dec", "handler: addr", "name: text[8]"]): a struct, a series of fields; it reads records and marks them', true),
    m('define', 'define("name", { as: "bytes", row: 40, fmt: "dec" }) or define("name", fields): a custom block type; mark takes its name', true),
    m('split', 'split(address): the block there cut in two at the address', true), m('auto', 'auto(start, end): what was marked there taken away: as the analysis reads it', true),
    m('comment', 'comment(address, "text"): the comment above the block there ("" takes it away)', true),
    m('exclude', 'exclude(address, on): the block there left out of the build (false: in it again)', true), m('binary', 'binary(address, on): the block there saved as a binary file (false: written in the source)', true),
    m('text', 'text(start, end, "textsc"): the bytes of a range as text, in a text type\'s encoding', true), m('encode', 'encode("HELLO", "textsc"): a text\'s bytes in a text type\'s encoding', true),
    m('types', 'the types mark takes: a list of names'), m('defined', 'the custom types the script has defined so far'),
  ],
  block: [
    m('start', 'the address of its first byte'), m('end', 'the address after its last byte'), m('size', 'how many bytes it is'),
    m('type', 'what it is: "code", "data", "text", "words", "table", "lohi", "sprite", "charset", "bitmap", "screen", "music", "fill", "basic", "reloc"'),
    m('as', 'the type mark takes for it: "bytes", "textsc", …, or "struct"'), m('custom', 'the name of its custom type, or null'), m('label', 'the label at its start, or null'),
    m('comment', 'the comment above it, or null'), m('file', 'the program\'s file it is in'), m('user', 'true when it was marked (by you or a script), false as the analysis found it'),
    m('confidence', 'how sure the analysis is, 0 to 1'), m('why', 'what the analysis found it by'), m('entropy', 'bits a byte'),
    m('excluded', 'true when it is left out of the build'), m('binary', 'true when it is saved as a binary file'),
    m('fmt', 'how its numbers are written: "hex", "dec", "bin", or null'), m('row', 'how many go on a line, or null'), m('enc', 'a text\'s encoding, else null'),
    m('mc', 'graphics: true multicolour, false hires, null as the VIC registers say'), m('colors', 'sprites: the colours they are drawn in, or null'),
    m('init', 'music: its init routine, else null'), m('play', 'music: its play routine, else null'),
    m('struct', 'a struct block\'s struct, else null'), m('records', 'a struct block\'s records: a list of { field: value }, else null'),
    m('bytes', 'its bytes, as mem has them now'), m('text', 'a text block\'s text, else null'), m('words', 'its bytes as 16-bit values, low byte first'),
    m('next', 'the block after it, or null'), m('prev', 'the block before it, or null'),
    m('mark', 'mark(type, { fmt, row, … }): the block marked as a type, a custom type or a struct', true),
    m('format', 'format({ fmt, row, mc, colors }): how it is written changed, its type kept', true),
    m('setLabel', 'setLabel("name"): the label at its start', true), m('setComment', 'setComment("text"): the comment above it ("" takes it away)', true),
    m('split', 'split(address): cut in two at an address inside it', true), m('auto', 'auto(): what was marked taken away: as the analysis reads it', true),
    m('exclude', 'exclude(on): left out of the build (false: in it again)', true), m('asBinary', 'asBinary(on): saved as a binary file (false: written in the source)', true),
    m('junk', 'junk(): its bytes are junk, left out of everything', true),
  ],
  struct: [
    m('name', 'its name, or null'), m('size', 'how many bytes a record is'), m('fields', 'its fields: a list of { name, type, count, fmt, enc, offset, size, text }'), m('text', 'its fields in a line: "x: byte, name: text[8]"'),
    m('read', 'read(address): the record there: { field: value }, a text field a text, a field with a count a list', true),
    m('records', 'records(address, count): that many records from there, a list', true),
    m('write', 'write(address, { field: value }): the fields given written into mem; gives the address after the record', true),
    m('offset', 'offset("field"): where a field is in the record', true),
    m('mark', 'mark(start, end, { label, comment }): the range marked as records of the struct, a line a field in the listing', true),
    m('markRecords', 'markRecords(start, count, { label, comment }): that many records marked', true),
  ],
  structField: [m('name', 'its name'), m('type', '"byte", "word", "addr" or "text"'), m('count', 'how many'), m('fmt', 'the number format, when it has one'), m('enc', 'a text\'s encoding'), m('offset', 'where it is in the record'), m('size', 'how many bytes it is'), m('text', 'its type as it is written: "byte[40] dec"')],
  customType: [
    m('name', 'its name'), m('as', 'the type it is: "bytes", "textsc", …'), m('struct', 'its struct, or null'), m('size', 'a struct\'s record size, else null'),
    m('mark', 'mark(start, end, { label, comment }): the range marked as this type', true),
  ],
  library: [
    m('items', 'everything in the library: a list of items'), m('sids', 'its SID music'), m('sprites', 'its sprites'), m('chars', 'its charsets'), m('bitmaps', 'its pictures'),
    m('find', 'find("name", kind): an item by its name or its file\'s name, or null', true), m('search', 'search("text", kind): the items whose name, file or source has the text', true),
    m('same', 'same(kind, bytes): the item that holds these bytes already, or null', true),
    m('add', 'add(kind, bytes, { name, from, mc, colors, load, format, author }): added when the run has ended well; kind "sid", "sprites", "chars" or "bitmaps"', true),
    m('folder', 'the library\'s folder on the PC'), m('requests', 'what the script has asked to be added so far, a text each'),
  ],
  libItem: [
    m('kind', 'its kind: "sid", "sprites", "chars" or "bitmaps"'), m('name', 'its name'), m('file', 'its file\'s name in its kind\'s folder'),
    m('bytes', 'its bytes: a .sid whole, sprites and a charset without a load address, a picture as bitmap, screen, colour RAM and background'), m('size', 'how many bytes'),
    m('load', 'the load address its file has, or null'), m('count', 'how many sprites or characters it has (else 1)'),
    m('mc', 'true when it is multicolour'), m('colors', 'the colours it is drawn in: { bg, fg, mc1, mc2 }, or null'),
    m('from', 'where it was taken from: { text, project, file, disk, start, end }, or null'), m('added', 'when it was added (ms, for new Date)'), m('hash', 'its bytes\' hash'), m('own', 'true for a file put in the folder by hand'),
    m('put', 'put(at): its bytes copied into mem (a SID and a charset with a load address where they load; a picture with put({ bitmap, screen, colorRam })); gives { start, end }', true),
    m('asFile', 'asFile(format): it as a file: the .sid, the sprites, the charset with its load address, the picture in a format', true),
    m('tune', 'a SID: { name, author, released, start, end, size, init, play, songs, song, rsid, bytes }'),
    m('sprite', 'sprite(i): one sprite\'s 64 bytes (sprites)', true), m('char', 'char(i): one character\'s 8 bytes (a charset)', true),
    m('bitmap', 'a picture: its 8000 bytes of bitmap'), m('screen', 'a picture: its 1000 bytes of screen'), m('colorRam', 'a picture: its 1000 bytes of colour RAM'), m('background', 'a picture: its background colour'),
  ],
  libFrom: [m('text', 'what its name says about where it is from'), m('project', 'the project'), m('file', 'the file the bytes were in'), m('disk', 'the disk or tape the file was on'), m('start', 'where the bytes were in memory'), m('end', 'the address after their last byte')],
  libColors: [m('bg', 'the background, a C64 colour 0-15'), m('fg', 'a set pixel (hires), or the pair 11'), m('mc1', 'the pair 01'), m('mc2', 'the pair 10')],
  sid: [
    m('tunes', 'the program\'s music blocks: a list of tunes (empty when it has none)'), m('tune', 'the first tune, or null'),
    m('at', 'at(address): the tune that covers an address, or null', true),
    m('parse', 'parse(file): a .sid file read: { name, author, released, start, end, size, init, play, songs, song, rsid, bytes }', true),
    m('make', 'make(bytes, { load, init, play, name, author, released, song, songs, rsid }): a .sid file of bytes', true),
    m('load', 'load(file, at): a .sid file\'s bytes copied into mem where they load (or at an address)', true),
    m('run', 'run({ init, play, song, a, x, y, frames }): a player run in a copy of mem: init, then play once a frame; gives what it wrote to the SID', true),
    m('player', 'player(tune, .sid file or { bytes, load, init, play }, { song, title }): the PRG that plays it in VICE', true),
    m('play', 'play(tune, .sid file or { bytes, load, init, play }, { song, in }): played when the run has ended well, in Mimir\'s SID player, VICE or DeepSID (in: "mimir", "vice", "deepsid")', true),
    m('note', 'note(frequency, { ntsc }): a voice\'s frequency value as { name, octave, hz, cents }, or null for 0', true),
    m('voices', 'voices(registers): a dump\'s 25 registers read: the three voices, with volume, cutoff, resonance and filtered', true),
    m('noteTables', 'noteTables(): where note frequency tables are in mem: a list of { start, end }', true),
    m('musicPlayer', 'where music plays (Settings → Toolchain): "Mimir", "VICE" or "DeepSID"'), m('requests', 'what the script has asked to be played so far, a text each'),
  ],
  tune: [
    m('name', 'the block\'s label'), m('file', 'the program\'s file it is in'), m('start', 'the address of the block\'s first byte'), m('end', 'the address after its last byte'), m('size', 'how many bytes the block is'),
    m('bytes', 'the block\'s bytes'), m('init', 'the player\'s init routine'), m('play', 'the player\'s play routine (0: a sample player, nothing is called each frame)'),
    m('song', 'the song the program starts (0: the first)'), m('songs', 'how many songs its .sid says it has'), m('samples', 'a sample player\'s { nmi, hz }, else null'),
    m('why', 'what the analysis found it by, a text each'), m('score', 'how sure the analysis is'),
    m('plays', 'what it plays with in Mimir, in VICE, in DeepSID and as a .sid: { start, end, bytes, init, play, parts, routine, problem, alone }'),
    m('sid', 'sid({ name, author, released }): its .sid file, as the export writes it', true),
    m('player', 'player({ song, title }): the PRG that plays it in VICE: { prg, port, driver, screen, warnings }', true),
    m('run', 'run({ song, frames }): it run on its own: init, then play once a frame; gives what it wrote to the SID', true),
  ],
  tunePlays: [
    m('start', 'where the bytes that play go'), m('end', 'the address after their last byte'), m('bytes', 'the bytes that play: the block, and a routine of Mimir\'s next to it when it needs one'),
    m('init', 'what is called to start a song: the player\'s init, or Mimir\'s routine that calls it'), m('play', 'what is called each frame (0: nothing)'),
    m('parts', 'a sample player\'s bytes outside the block (its samples and song): a list of { start, end, bytes }'),
    m('routine', 'what Mimir\'s routine next to the block does, a text; null when init is the player\'s own'),
    m('problem', 'why it may not play as the program plays it, or null'), m('alone', 'why it does not play with only these bytes in memory, or null'),
  ],
  sidFile: [
    m('name', 'the tune\'s name'), m('author', 'its author'), m('released', 'the year and who released it'),
    m('start', 'where its bytes load'), m('end', 'the address after their last byte'), m('size', 'how many bytes'),
    m('init', 'its init routine'), m('play', 'its play routine (0: init starts the interrupts that play)'), m('songs', 'how many songs it has'), m('song', 'the song it starts with (0: the first)'),
    m('rsid', 'true for an RSID: it runs as on a real C64'), m('bytes', 'its bytes, without the header and the load address'),
  ],
  sidRun: [
    m('plays', 'true when it ran as music does: init and every play call returned, and the SID was written'), m('samples', 'true for a sample player\'s run (from its timer interrupt)'),
    m('init', 'true when init returned'), m('played', 'the play calls (frames) that returned'), m('frames', 'the frames asked for'), m('stop', 'why the run stopped early, or null'),
    m('registers', 'how many SID registers were written (a sample player: a list of { register, writes, values })'), m('notes', 'the notes started (a voice\'s gate switched on)'), m('heard', 'the notes started that can be heard'),
    m('dump', 'the SID\'s 25 registers after init (dump[0]) and after each play call: a list of bytes'),
    m('used', 'the bytes the player ran or read: a list of { start, end }'), m('ran', 'the bytes it ran as code: a list of { start, end }'),
    m('initCycles', 'the cycles init took'), m('maxCycles', 'the most cycles one play call took'), m('hz', 'a sample player: samples a second'),
  ],
  sidPlayer: [
    m('prg', 'the PRG that plays the tune when it is run: start it with build.start(prg) or save it'), m('port', 'the processor port ($01) while it plays'),
    m('driver', 'where the player\'s own code runs: { start, end }'), m('screen', 'true when its screen shows the addresses and the song'), m('warnings', 'what may not play as on the C64 the program ran on, a text each'),
  ],
  voices: [...LIST, m('volume', 'the volume, 0-15'), m('cutoff', 'the filter\'s cutoff, 0-2047'), m('resonance', 'the filter\'s resonance, 0-15'), m('filtered', 'which voices go through the filter: true or false for each')],
  voice: [
    m('note', 'the note its frequency is, such as "A-4" ("---" for 0)'), m('frequency', 'its frequency value (registers 0 and 1)'), m('pulse', 'its pulse width, 0-4095'),
    m('wave', 'its waveform: "triangle", "sawtooth", "pulse", "noise", or several with +'), m('gate', 'true while its note is held'), m('control', 'its control register'),
    m('attack', 'attack, 0-15'), m('decay', 'decay, 0-15'), m('sustain', 'sustain, 0-15'), m('release', 'release, 0-15'),
  ],
  sidNote: [m('name', 'the note, such as "A-4"'), m('octave', 'its octave'), m('hz', 'the frequency in Hz'), m('cents', 'how far from the note it is, in cents')],
  build: [
    m('last', 'the last build, or null before one: { ok, fresh, by, files, log }'),
    m('verify', 'verify(): the round-trip check when the run has ended well, as F7', true),
    m('run', 'run({ debugger }): Build & Run when the run has ended well, as F5 (debugger: true as Shift+F5)', true),
    m('start', 'start(prg, { name, start, debugger }): a PRG of the script\'s own started in the emulator: RUN, or SYS at start', true),
    m('requests', 'what the script has asked for so far, a text each'),
    m('assembler', 'the assembler the project builds with: "kickass" or "64tass"'), m('emulator', 'the emulator Build & Run starts'), m('debugger', 'the debugger Build & Run in a debugger starts'),
  ],
  lastBuild: [
    m('ok', 'true when every file came out byte for byte'), m('fresh', 'true when it is of the project as it is now'), m('by', 'what built it: "built-in" (Verify) or the assembler'),
    m('files', 'the built files: a list of { name, source, ok, same, total, start, end, bytes, prg, errors }'), m('log', 'the build log, a text'),
  ],
  builtFile: [
    m('name', 'the built file\'s name'), m('source', 'the source it was built from'), m('ok', 'true when it came out byte for byte'),
    m('same', 'how many of its bytes are as in the original'), m('total', 'how many bytes were compared'),
    m('start', 'where it loads (null when it did not assemble)'), m('end', 'the address after its last byte'),
    m('bytes', 'its bytes, without the load address'), m('prg', 'it as a PRG, its load address first'), m('errors', 'what the assembler said, a text each'),
  ],
  builtFiles: LIST,
  exporter: [
    m('files', 'every file the export writes: a list of { name, kind, size, text, bytes }'), m('names', 'the names of the export\'s files'),
    m('sources', 'the names of the sources, in the order they are built'), m('main', 'the name of the first source'),
    m('read', 'read("name"): a file\'s text (a binary\'s bytes)', true), m('has', 'has("name"): whether the export has a file', true),
    m('add', 'add("name", content): a file added, or put in place of one: a text or bytes', true),
    m('edit', 'edit("name", text => …): a text file changed: the function gets the text and gives the new one', true),
    m('replace', 'replace("name", from, to): every place a text (or a regular expression) is found in a text file, replaced; gives how many', true),
    m('remove', 'remove("name"): a file left out of the export', true), m('rename', 'rename("from", "to"): a file under another name', true),
    m('write', 'write({ elsewhere }): the export written when the run has ended well, verified first; elsewhere: true asks for the folder', true),
    m('changes', 'what the script has done to the export so far: { added, changed, removed }'),
    m('name', 'the project\'s name'), m('assembler', 'the assembler the sources are for: "kickass" or "64tass"'),
    m('folder', 'where the export goes (the project\'s source folder, else the last one); null when a folder will be asked for'), m('outDir', 'the folder of the built PRGs in the export'),
  ],
  exportFile: [
    m('name', 'the file\'s name in the export\'s folder (folders with /)'), m('kind', 'what it is: "source", "script", "text" or "binary"'), m('size', 'its size in bytes'),
    m('text', 'its text; null for a binary'), m('bytes', 'its bytes'),
  ],
  exportChanges: [m('added', 'the names of the files the script added'), m('changed', 'the names of the export\'s files it changed'), m('removed', 'the names of the files it left out')],
  exportFiles: LIST,
  loader: [
    m('name', 'which loader: "Spindle", "Sparkle", "Krill\'s loader", "Tape", …'), m('disk', 'the name of the disk image or tape it is on'),
    m('files', 'every file the loader loads, in the order they load: a list of { name, group, index, start, end, size, bytes, prg }'),
    m('groups', 'what one call of the loader loads together (a job, a bundle, a part; else a file each): a list of { name, what, files, start, end, size }'),
    m('find', 'find("name" or number): a file by its name (with or without its extension) or its number; null when there is none', true),
    m('group', 'group("name" or number): a group by its name or its number; null when there is none', true),
    m('load', 'load(file or group, at): its bytes copied into mem where it loads (a file elsewhere with at); gives { start, end }', true),
    m('at', 'at(address): the files that cover an address when they are loaded', true),
    m('script', 'the loader script as the tab writes it, one text'), m('lines', 'the loader script, a line each'),
  ],
  loaderGroup: [
    m('name', 'the group\'s name: "job03", "bundle01", a file\'s name'), m('what', 'what it is, in words'), m('files', 'its files: a list of { name, start, end, size, bytes, prg }'),
    m('start', 'the lowest address its files load at'), m('end', 'the address after the highest byte they load'), m('size', 'its files\' bytes together'),
  ],
  loaderFile: [
    m('name', 'the file\'s name, as the loader tab names it'), m('group', 'the name of the group it is in'), m('index', 'its number in loader.files'),
    m('start', 'where it loads'), m('end', 'the address after its last byte'), m('size', 'how many bytes'),
    m('bytes', 'its bytes, without a load address (unpacked where the tab unpacks it)'), m('prg', 'it as a PRG, its load address first'),
  ],
  loaders: LIST, loaderGroups: LIST, loaderFiles: LIST,
  brokkr: [
    m('pack', 'pack(prg, { format, start, effect, effort, port, irq }): a PRG (the program\'s first file when none is given) as a file that unpacks itself; gives { prg, bytes, load, end, size, from, saved, format, entry, … }', true),
    m('crunch', 'crunch(bytes, { format, backward, effort }): a bare stream of the bytes; gives { bytes, size, from, saved, format }', true),
    m('decrunch', 'decrunch(stream, { format, backward }): the bytes of a bare stream again', true),
    m('mem', 'mem(bytes, start, { format, forward, load, effort }): a stream with the data\'s address, loaded where it decrunches in place; gives { bytes, start, end, inPlace, size, … }', true),
    m('decruncher', 'decruncher({ format, zp, at }): the 6510 source (Kick Assembler) of the routine that decrunches a mem file', true),
    m('formats', 'the formats: "exomizer" (Exomizer 3\'s), "brokkr" (smaller, slower to unpack) and "fast" (a little larger, quick)'),
  ],
  packed: [
    m('prg', 'the packed file as a PRG, its load address first'), m('bytes', 'the packed file\'s bytes, without the load address'),
    m('load', 'where the packed file loads ($0801)'), m('end', 'the address after its last byte'),
    m('size', 'the packed file\'s size in bytes, with its load address'), m('from', 'the size of the file it was made from'), m('saved', 'how much smaller it is, in per cent'),
    m('format', 'the format it is in: "exomizer", "brokkr" or "fast"'), m('entry', 'where the program starts when it is unpacked'), m('basic', 'true when the program starts with RUN'),
    m('port', 'the value of $01 the program starts with'), m('cycles', 'the cycles the C64 takes to unpack it'), m('seconds', 'the seconds a PAL C64 takes to unpack it'),
    m('areas', 'where everything is while it unpacks: a list of { name, start, end }'), m('warnings', 'what Brokkr warns of, a text each'),
  ],
  crunched: [
    m('bytes', 'the stream'), m('size', 'its size in bytes'), m('from', 'the size of the bytes it was made from'), m('saved', 'how much smaller it is, in per cent'), m('format', 'the format it is in'),
  ],
  memFile: [
    m('bytes', 'the file: its load address first, unless load was "none"'), m('start', 'where the file lies when it is loaded (null without a load address)'), m('end', 'the address after its last byte there'),
    m('inPlace', 'where it decrunches in place: { start, end }'), m('size', 'the file\'s size in bytes'), m('from', 'the size of the bytes it was made from'),
    m('saved', 'how much smaller it is, in per cent'), m('format', 'the format it is in'), m('warnings', 'what Brokkr warns of, a text each'),
  ],
  area: [m('name', 'what is there: "Crunched data", "Decruncher", …'), m('start', 'its first address'), m('end', 'the address after its last')],
  areas: LIST,
  sindri: [
    m('unpack', 'unpack(prg, { disk, entry, port }): Sindri\'s unpacker run on a PRG (the program\'s first file when none is given); gives { unpacked, packer, start, end, entry, bytes, prg, layers, … }', true),
    m('c64', 'c64({ disk, program }): a whole C64 at READY, the program in its RAM and the disk in its 1541 (the ROMs are needed)', true),
    m('disassemble', 'disassemble(at, count, bytes): so many instructions of mem (or of bytes) from an address, a line each', true),
    m('basic', 'basic(at): the BASIC program at an address ($0801 when none is given) as its lines', true),
    m('sys', 'sys(at): the address the BASIC program\'s SYS goes to, or null', true),
    m('prg', 'prg(start, end): the bytes of mem from start up to end as a PRG, its load address first', true),
    m('roms', 'where the C64\'s ROMs are from, or "stand-ins" when there are none'),
  ],
  machine: [
    m('mem', 'the C64\'s RAM (64 KB): its own, not the script\'s mem'),
    m('run', 'run({ until, cycles }): run on from its PC until an address (or one of several), or for so many cycles; gives { reason, pc, cycles }', true),
    m('call', 'call("name" or address, { a, x, y, c }): call a routine with the ROMs, the I/O and the interrupts there; gives { a, x, y, p, c, z, n }', true),
    m('type', 'type("RUN\\r"): keys into the keyboard buffer (at most 10; \\r is RETURN)', true),
    m('screen', 'screen(): the text screen as its 25 lines', true),
    m('picture', 'picture(): its screen as the VIC shows it now, the border with it: { width, height, pixels, x, y } (384 × 272, a C64 colour a pixel; pictures.save(pic, "shot.png") and the rest take it)', true),
    m('load', 'load(bytes, at): bytes into its RAM', true), m('loadPrg', 'loadPrg(prg): a PRG into its RAM; gives its load address', true),
    m('peek', 'peek(address): a byte as the CPU reads it (a ROM where one is mapped in)', true),
    m('pc', 'the program counter, read and set'), m('a', 'A, read and set'), m('x', 'X, read and set'), m('y', 'Y, read and set'),
    m('s', 'the stack pointer, read and set'), m('p', 'the status register (N V - B D I Z C), read and set'), m('cycles', 'the cycles it has run'),
  ],
  unpacked: [
    m('unpacked', 'true when Sindri got to a program under a packer'), m('packer', 'the packers it went through, by name ("" when it knew none)'),
    m('start', 'the address of the unpacked program\'s first byte'), m('end', 'the address after its last byte'),
    m('entry', 'where the unpacked program starts'), m('port', 'the value of $01 it starts with'), m('basic', 'true when it starts with RUN, not at an address'),
    m('bytes', 'the unpacked program\'s bytes, from start'), m('prg', 'the unpacked program as a PRG, its load address first'),
    m('layers', 'what ran, layer by layer: a list of { index, entry, kind, packer, instructions, written, what }'),
    m('listing', 'the BASIC lines the file starts with'), m('stop', 'why Sindri stopped, as a text'), m('drive', 'what the 1541 did, when the disk was used'),
    m('cycles', 'the cycles the run took'), m('ms', 'the milliseconds the run took'),
  ],
  layer: [
    m('index', 'its number, from 0'), m('entry', 'where it started'), m('kind', 'what it is: a packer\'s stage, a loader, the program …'), m('packer', 'the packer\'s name, or null'),
    m('instructions', 'how many instructions it ran'), m('written', 'the memory it wrote: a list of { start, end }'), m('what', 'what it did, as a sentence'),
  ],
  screen: [
    m('print', 'print(...values): a line on the C64 screen, then RETURN (the cursor goes to the next row; the screen scrolls)', true),
    m('write', 'write(...values): text on the C64 screen where the cursor is, without RETURN', true),
    m('chrout', 'chrout(byte or bytes): PETSCII as CHROUT prints it: colour codes, RVS ON $12/OFF $92, CLR $93, HOME $13, cursor moves', true),
    m('at', 'at(col, row): the cursor to a column and a row, from 0', true),
    m('clear', 'clear(): CLR, the screen in the cursor\'s colour, the cursor home', true), m('home', 'home(): the cursor to the top left', true),
    m('poke', 'poke(col, row, code, color): a screen code (and its colour) into a cell, as POKE does', true),
    m('peek', 'peek(col, row): the screen code in a cell', true),
    m('show', 'show(at, colorsAt): 1000 screen codes of the program (an address, a name or bytes) and their colours at the top left; show(c64) the screen of a C64 of sindri.c64()', true),
    m('charset', 'charset(at): the program\'s own character set (2 KB) in place of the ROM\'s; charset(null) for the ROM\'s', true),
    m('color', 'the colour text is printed in: 0-15 or a name ("light blue"), read and set'),
    m('border', 'the border\'s colour: 0-15 or a name, read and set (also mem[0xd020])'), m('background', 'the background\'s colour: 0-15 or a name, read and set (also mem[0xd021])'),
    m('reverse', 'RVS ON: true or false'), m('lower', 'the lower case character set: true or false'),
    m('cols', 'how many columns it has (40; more in extended mode)'), m('rows', 'how many rows it has (25; more in extended mode)'),
    m('col', 'the cursor\'s column, read and set'), m('row', 'the cursor\'s row, read and set'),
    m('codes', 'every cell\'s screen code, a row after another (cols bytes a row); the top left 40×25 are also mem at $0400'), m('colors', 'every cell\'s colour, a row after another; the top left 40×25 are also mem at $d800'),
  ],
  ran: [m('reason', 'why it stopped: "until" (it got to the address), "cycles" or "jam"'), m('pc', 'where it is'), m('cycles', 'the cycles this run took')],
};

/** what one of a list is */
/** what one of a list is (the list of a disk's files: a file of it) */
export const ELEMENT: Partial<Record<JsType, JsType>> = { guiWindows: 'guiWindow', dbgTraces: 'dbgTrace', dbgSnaps: 'dbgSnap', asmFileRows: 'asmFileRow', asmProblems: 'asmProblem', cartChips: 'cartChip', cartLayouts: 'cartLayout', diskFiles: 'diskFile', files: 'file', layers: 'layer', ranges: 'file', texts: 'text', areas: 'area', loaders: 'loader', loaderGroups: 'loaderGroup', loaderFiles: 'loaderFile', exportFiles: 'exportFile', builtFiles: 'builtFile', libItems: 'libItem', tapeEntries: 'tapeEntry', diskEntries: 'diskEntry', scriptList: 'scriptOne', scriptSettings: 'scriptSetting', scriptPads: 'file', scriptTemplates: 'scriptTemplate', snapSprites: 'snapSprite', snapModules: 'snapModule', blockList: 'block', scriptBlockPortList: 'scriptBlockPort', structFields: 'structField', customTypes: 'customType', tunes: 'tune', dump: 'bytes', voices: 'voice' };
/** what each of a window's (a row's, a group's …) methods makes */
const GUI_MAKES: Readonly<Record<string, JsType>> = {
  row: 'guiBox', column: 'guiBox', group: 'guiBox', grid: 'guiBox', tabs: 'guiTabs', text: 'guiText', canvas: 'guiCanvas', list: 'guiList', table: 'guiTable', tree: 'guiTree', hex: 'guiHex',
  radio: 'guiChoice', select: 'guiChoice', checkbox: 'guiField', input: 'guiField', number: 'guiField', address: 'guiField', textarea: 'guiField', slider: 'guiField',
  label: 'guiWidget', heading: 'guiWidget', button: 'guiWidget', link: 'guiWidget', progress: 'guiWidget', image: 'guiWidget', separator: 'guiWidget', space: 'guiWidget',
};
const LIST_GIVES_ONE = /^(find|at)$/, LIST_GIVES_LIST = /^(filter|slice)$/, CALLBACKS = 'map|forEach|filter|find|some|every|findIndex';
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** whether the code read is Python (set for the time of one look-up: pyTypeOf) */
let python = false;
/** whether the code gives `name` a value of its own, in place of the one a script is given */
const ownName = (name: string, source: string): boolean => (python ? new RegExp(`(?:^|\\n)[ \\t]*${name}\\s*=[^=]`).test(source) : new RegExp(`\\b(?:const|let|var)\\s+${name}\\b`).test(source));

/** The expression that ends a text: names, dots, and whole (…) and […] groups, read from its end back. */
export function tailExpression(text: string): string {
  let i = text.length;
  for (;;) {
    const ch = text[i - 1];
    if (ch === ')' || ch === ']') {
      const open = ch === ')' ? '(' : '[';
      let depth = 0, k = i - 1;
      for (; k >= 0; k--) { if (text[k] === ch) depth++; else if (text[k] === open && --depth === 0) break; }
      if (k < 0) break;
      i = k;
    } else if (ch != null && /[\w$.]/.test(ch)) i--;
    else break;
  }
  return text.slice(i);
}

/** a text up to the first `stop` character that is not inside brackets or quotes (all of it when there is none) */
function firstPart(text: string, stop: string): string {
  let depth = 0, quote = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (depth === 0 && ch === stop) return text.slice(0, i);
    if (ch === '(' || ch === '[' || ch === '{') depth++; else if (ch === ')' || ch === ']' || ch === '}') depth--;
  }
  return text;
}

/** a Python expression a loop goes over, from what follows its `in`: up to the colon, the `if` or the bracket that
 *  ends it; of `enumerate(xs)` it is xs */
function loopOver(text: string): string {
  let t = firstPart(firstPart(text, ':'), '#').replace(/\s+if\s.*$/, '').trim();
  // (a comprehension ends with its bracket, or with that of the call it is in)
  for (let depth = 0, i = 0; i < t.length; i++) {
    if (t[i] === '(' || t[i] === '[') depth++;
    else if ((t[i] === ')' || t[i] === ']') && --depth < 0) { t = t.slice(0, i); break; }
  }
  const en = /^enumerate\((.*)\)$/.exec(t.trim());
  return (en ? firstPart(en[1], ',') : t).trim();
}

/** the last part of an expression and what is before it: `disk.files[0]` → [`disk.files`, `[0]`] */
function lastPart(expr: string): [string, string] | null {
  const end = expr[expr.length - 1];
  if (end === ')' || end === ']') {
    const open = end === ')' ? '(' : '[';
    let depth = 0, k = expr.length - 1;
    for (; k >= 0; k--) { if (expr[k] === end) depth++; else if (expr[k] === open && --depth === 0) break; }
    return k > 0 ? [expr.slice(0, k), expr.slice(k)] : null;
  }
  const dot = expr.lastIndexOf('.');
  return dot > 0 ? [expr.slice(0, dot), expr.slice(dot)] : null;
}

/**
 * What kind of value an expression is, in the script `source`: one of the things a script is given, what a member or
 * a call of one gives, or a name the code gave such a value (a `const`, the variable of a `for … of`, the parameter
 * of a list's callback). null: not one Mimir knows.
 */
export function jsTypeOf(expr: string, source: string, depth = 0): JsType | null {
  const e = expr.trim();
  // (a widget in a row in a group in a window is several names deep, each two steps)
  if (!e || depth > 14) return null;
  if (e === 'disk') return 'disk';
  if (e === 'cpu') return 'cpu';
  if (e === 'mem') return 'bytes';
  if (e === 'files') return 'files';
  if (e === 'sindri') return 'sindri';
  if (e === 'brokkr') return 'brokkr';
  if (e === 'loader') return 'loader';
  if (e === 'exporter') return 'exporter';
  if (e === 'build') return 'build';
  if (e === 'sid') return 'sid';
  if (e === 'library') return 'library';
  if (e === 'blocks') return 'blocks';
  if (e === 'snapshot') return 'snapshot';
  if (e === 'scripts') return 'scripts';
  if (e === 'disks') return 'disks';
  if (e === 'tapes') return 'tapes';
  if (e === 'cartridges') return 'cartridges';
  if (e === 'assembler') return 'assembler';
  if (e === 'block' && !ownName('block', source)) return 'scriptBlock';
  if (e === 'debug' && !ownName('debug', source)) return 'debug';
  if (e === 'gui' && !ownName('gui', source)) return 'gui';
  if (e === 'loaders') return 'loaders';
  if (e === 'screen' && !ownName('screen', source)) return 'screen';
  if (e === 'pictures' && !ownName('pictures', source)) return 'pictures';
  if (python && /^[A-Za-z_]\w*$/.test(e)) {
    const n = esc(e), V = String.raw`[\w.()\[\]"']+`;
    // r = cpu.call(…)
    const decl = new RegExp(String.raw`(?:^|\n)[ \t]*${n}\s*=(?!=)\s*([^\n]+)`).exec(source);
    if (decl) { const t = jsTypeOf(firstPart(decl[1], '#').trim(), source, depth + 1); if (t) return t; }
    // for f in disk.files:   [f.name for f in disk.files]   for i, f in enumerate(disk.files):
    const loop = new RegExp(String.raw`\bfor\s+(?:[A-Za-z_]\w*\s*,\s*)?${n}\s+in\s+([^\n]+)`).exec(source);
    if (loop) { const t = jsTypeOf(loopOver(loop[1]), source, depth + 1); if (t && ELEMENT[t]) return ELEMENT[t]!; }
    // disk.files.map(lambda f: …)
    const cb = new RegExp(String.raw`(${V})\.(?:${CALLBACKS})\(\s*lambda\s+${n}\b`).exec(source);
    if (cb) { const t = jsTypeOf(tailExpression(cb[1]), source, depth + 1); if (t && ELEMENT[t]) return ELEMENT[t]!; }
    // sorted(disk.files, key=lambda f: …), filter(lambda f: …, disk.files)
    const key = new RegExp(String.raw`\b(?:sorted|max|min|filter|map)\(\s*(?:lambda\s+${n}\b[^,\n]*,\s*(${V})|(${V})\s*,\s*(?:key\s*=\s*)?lambda\s+${n}\b)`).exec(source);
    if (key) { const t = jsTypeOf(tailExpression(key[1] ?? key[2]), source, depth + 1); if (t && ELEMENT[t]) return ELEMENT[t]!; }
    return null;
  }
  if (/^[A-Za-z_$][\w$]*$/.test(e)) {
    const n = esc(e);
    // const r = cpu.call(…)
    const decl = new RegExp(`\\b(?:const|let|var)\\s+(?:[^;\\n]*?,\\s*)?${n}\\s*=\\s*([^;\\n]+)`).exec(source);
    if (decl) { const t = jsTypeOf(firstPart(decl[1], ',').trim(), source, depth + 1); if (t) return t; }
    // for (const f of disk.files)
    const loop = new RegExp(`\\bfor\\s*\\(\\s*(?:const|let|var)\\s+${n}\\s+of\\s+([^\\n]+)`).exec(source);
    if (loop) { const t = jsTypeOf(firstPart(loop[1], ')').trim(), source, depth + 1); if (t && ELEMENT[t]) return ELEMENT[t]!; }
    // disk.files.map(f => …), disk.files.forEach((f, i) => …)
    const cb = new RegExp(`([\\w$.()\\[\\]"']+)\\.(?:${CALLBACKS})\\(\\s*\\(?\\s*${n}\\b\\s*[,)=]`).exec(source);
    if (cb) { const t = jsTypeOf(tailExpression(cb[1]), source, depth + 1); if (t && ELEMENT[t]) return ELEMENT[t]!; }
    return null;
  }
  const parts = lastPart(e);
  if (!parts) return /^pad\(/.test(e) ? 'bytes' : /^hex\(/.test(e) ? 'text' : null;
  const [head, tail] = parts;
  if (tail[0] === '(') {
    // a call: pad("x"), cpu.call(…), disk.read(…), list.find(…)
    if (head === 'pad') return 'bytes';
    if (head === 'hex') return 'text';
    const callee = lastPart(head);
    if (!callee || callee[1][0] !== '.') return null;
    const on = jsTypeOf(callee[0], source, depth + 1), name = callee[1].slice(1);
    if (on === 'cpu' && name === 'call') return 'regs';
    if (on === 'gui') return name === 'window' ? 'guiWindow' : name === 'sprite' || name === 'chars' || name === 'bitmap' || name === 'image' ? 'guiPicture' : name === 'after' || name === 'every' ? 'guiTimer' : name === 'prompt' || name === 'rgb' || name === 'color' ? 'text' : null;
    if (on === 'guiWindow' || on === 'guiBox') {
      if (on === 'guiWindow' && name === 'menu') return 'guiMenu';
      if (on === 'guiWindow' && (name === 'find' || name === 'center' || name === 'focus')) return name === 'find' ? 'guiWidget' : 'guiWindow';
      return GUI_MAKES[name] ?? null;
    }
    if (on === 'guiTabs') return name === 'tab' ? 'guiBox' : null;
    if (on === 'guiMenu') return name === 'item' ? 'guiMenuItem' : name === 'submenu' || name === 'separator' || name === 'clear' ? 'guiMenu' : null;
    if (on === 'guiCanvas') return /^(clear|pixel|line|rect|fill|circle|text|image)$/.test(name) ? 'guiCanvas' : null;
    if (on === 'guiText') return name === 'append' || name === 'clear' ? 'guiText' : null;
    if (on === 'guiList' || on === 'guiTable') return name === 'add' ? on : null;
    if (on === 'exporter') return name === 'write' ? 'texts' : null;
    if (on === 'sid') return name === 'at' ? 'tune' : name === 'parse' || name === 'load' ? 'sidFile' : name === 'make' ? 'bytes' : name === 'run' ? 'sidRun' : name === 'player' ? 'sidPlayer' : name === 'note' ? 'sidNote' : name === 'voices' ? 'voices' : name === 'noteTables' ? 'ranges' : null;
    if (on === 'library') return name === 'find' || name === 'same' ? 'libItem' : name === 'search' ? 'libItems' : null;
    if (on === 'libItem') return name === 'asFile' || name === 'sprite' || name === 'char' ? 'bytes' : name === 'put' ? 'file' : null;
    if (on === 'blocks') return name === 'at' || name === 'find' ? 'block' : name === 'in' || name === 'of' ? 'blockList' : name === 'struct' ? 'struct' : name === 'define' ? 'customType' : name === 'text' ? 'text' : name === 'encode' ? 'bytes' : name === 'mark' ? 'file' : null;
    if (on === 'block') return name === 'mark' || name === 'format' ? 'file' : null;
    if (on === 'snapshot') return name === 'module' || name === 'file' ? 'bytes' : name === 'write' ? 'texts' : null;
    if (on === 'scripts') return name === 'find' ? 'scriptOne' : null;
    if (on === 'disks') return name === 'create' || name === 'open' ? 'diskImage' : null;
    if (on === 'tapes') return name === 'create' || name === 'open' ? 'tapeImage' : null;
    if (on === 'debug') return name === 'start' ? 'dbgSession' : name === 'c64' ? 'dbgC64' : name === 'checkCondition' ? 'text' : null;
    if (on === 'dbgSession' || on === 'dbgC64') {
      if (/^(?:step|over|out|loop|run|runFor|runTo|runFrames|runSeconds|runToRaster|press|back|backOver|backOut|restoreSnapshot)$/.test(name)) return 'dbgStop';
      if (name === 'takeSnapshot' || name === 'snapshot') return 'dbgSnap';
      if (name === 'picture') return 'picture';
      return name === 'get' || name === 'memory' ? 'bytes' : name === 'code' || name === 'screen' ? 'texts' : name === 'trace' ? 'dbgTraces' : name === 'profile' ? 'dbgProfile' : name === 'coverage' || name === 'written' ? 'ranges'
        : name === 'stack' || name === 'calls' || name === 'history' || name === 'findings' || name === 'sprites' || name === 'vicLines' || name === 'vicWrites' || name === 'loads' ? 'list' : null;
    }
    if (on === 'dbgSnap') return name === 'get' ? 'bytes' : name === 'screen' ? 'texts' : name === 'diff' ? 'ranges' : name === 'picture' ? 'picture' : null;
    if (on === 'dbgLive') return name === 'snapshot' ? 'dbgSnap' : name === 'picture' ? 'picture' : name === 'get' ? 'bytes' : name === 'code' || name === 'screen' ? 'texts' : name === 'trace' ? 'dbgTraces' : name === 'profile' ? 'dbgProfile' : name === 'coverage' ? 'ranges' : name === 'stack' || name === 'calls' || name === 'findings' || name === 'loads' ? 'list' : null;
    if (on === 'assembler') return name === 'check' || name === 'assemble' ? 'asmChecked' : name === 'read' || name === 'blockText' || name === 'template' || name === 'rename' || name === 'write' ? 'text' : name === 'lines' ? 'texts' : name === 'bytes' ? 'bytes' : null;
    if (on === 'asmChecked') return name === 'get' || name === 'lineBytes' || name === 'release' ? 'bytes' : name === 'cycles' ? 'asmCycles' : name === 'nameAt' ? 'text' : null;
    if (on === 'cartridges') return name === 'create' || name === 'open' || name === 'fromProgram' ? 'cartImage' : name === 'layout' ? 'cartLayout' : name === 'cbm80' ? 'bytes' : null;
    if (on === 'cartImage') return name === 'read' || name === 'get' || name === 'file' ? 'bytes' : name === 'chip' || name === 'find' || name === 'add' ? 'cartChip' : name === 'list' ? 'texts' : name === 'save' ? 'text' : null;
    if (on === 'tapeImage') return name === 'read' || name === 'prg' || name === 'file' ? 'bytes' : name === 'find' || name === 'add' ? 'tapeEntry' : name === 'toT64' || name === 'toTap' ? 'tapeImage' : name === 'list' ? 'texts' : name === 'save' ? 'text' : null;
    if (on === 'diskImage') return name === 'read' || name === 'sector' || name === 'file' ? 'bytes' : name === 'find' || name === 'add' ? 'diskEntry' : name === 'list' || name === 'validate' ? 'texts' : name === 'save' ? 'text' : name === 'chain' ? 'list' : null;
    if (on === 'scriptOne') return name === 'withSettings' || name === 'setting' ? 'text' : null;
    if (on === 'struct' || on === 'customType') return name === 'mark' || name === 'markRecords' ? 'file' : null;
    if (on === 'tune') return name === 'sid' ? 'bytes' : name === 'run' ? 'sidRun' : name === 'player' ? 'sidPlayer' : null;
    if (on === 'loader') return name === 'find' ? 'loaderFile' : name === 'group' ? 'loaderGroup' : name === 'load' ? 'file' : name === 'at' ? 'loaderFiles' : null;
    if (on === 'brokkr') return name === 'pack' ? 'packed' : name === 'crunch' ? 'crunched' : name === 'mem' ? 'memFile' : name === 'decrunch' ? 'bytes' : name === 'decruncher' ? 'text' : null;
    if (on === 'sindri') return name === 'unpack' ? 'unpacked' : name === 'c64' ? 'machine' : name === 'prg' ? 'bytes' : name === 'disassemble' || name === 'basic' ? 'texts' : null;
    if (on === 'machine') return name === 'call' ? 'regs' : name === 'run' ? 'ran' : name === 'screen' ? 'texts' : name === 'picture' ? 'picture' : null;
    if (on === 'pictures') return name === 'bitmap' ? 'picBitmap' : name === 'file' ? 'bytes' : name === 'save' ? 'picSaved' : name === 'compare' ? 'picCompare' : name === 'crop' || name === 'read' || name === 'draw' ? 'picture' : null;
    if (on === 'disk' && (name === 'read' || name === 'sector')) return 'bytes';
    if (on === 'bytes' && (name === 'subarray' || name === 'slice')) return 'bytes';
    if (on === 'bytes' && name === 'join') return 'text';
    if (on && ELEMENT[on] && LIST_GIVES_ONE.test(name)) return ELEMENT[on]!;
    if (on && (ELEMENT[on] || on === 'list') && LIST_GIVES_LIST.test(name)) return on;
    if (on && (ELEMENT[on] || on === 'list') && name === 'map') return 'list';
    if (on && (ELEMENT[on] || on === 'list') && name === 'join') return 'text';
    if (on === 'text' && /^(padEnd|padStart|trim|toLowerCase|toUpperCase|slice)$/.test(name)) return 'text';
    if (on === 'text' && name === 'split') return 'list';
    return null;
  }
  const on = jsTypeOf(head, source, depth + 1);
  // one of a list: disk.files[0]
  if (tail[0] === '[') return on && ELEMENT[on] ? ELEMENT[on]! : null;
  const name = tail.slice(1);
  if (on === 'gui') return name === 'app' ? 'guiApp' : name === 'windows' ? 'guiWindows' : name === 'colors' ? 'texts' : null;
  if (on === 'guiApp') return name === 'tab' || name === 'theme' || name === 'project' || name === 'file' ? 'text' : name === 'tabs' ? 'texts' : null;
  if (on === 'guiPicture') return name === 'pixels' ? 'bytes' : null;
  if (on === 'guiHex') return name === 'bytes' ? 'bytes' : null;
  if (on && on.startsWith('gui') && name === 'window') return 'guiWindow';
  if (on === 'guiWindow') return name === 'title' || name === 'status' ? 'text' : null;
  if (on === 'guiText' || on === 'guiChoice') return name === 'text' ? 'text' : null;
  if (on === 'disk') return name === 'files' ? 'diskFiles' : name === 'name' || name === 'id' ? 'text' : null;
  if (on === 'diskFile') return name === 'name' || name === 'type' ? 'text' : null;
  if (on === 'sindri') return name === 'roms' ? 'text' : null;
  if (on === 'brokkr') return name === 'formats' ? 'texts' : null;
  if (on === 'build') return name === 'last' ? 'lastBuild' : name === 'requests' ? 'texts' : name === 'assembler' || name === 'emulator' || name === 'debugger' ? 'text' : null;
  if (on === 'library') return name === 'items' || name === 'sids' || name === 'sprites' || name === 'chars' || name === 'bitmaps' ? 'libItems' : name === 'requests' ? 'texts' : name === 'folder' ? 'text' : null;
  if (on === 'libItem') return name === 'bytes' || name === 'bitmap' || name === 'screen' || name === 'colorRam' ? 'bytes' : name === 'tune' ? 'sidFile' : name === 'from' ? 'libFrom' : name === 'colors' ? 'libColors' : name === 'name' || name === 'file' || name === 'kind' || name === 'hash' ? 'text' : null;
  if (on === 'tapes') return name === 'mounted' ? 'tapeImage' : name === 'kinds' ? 'texts' : null;
  if (on === 'debug') return name === 'live' ? 'dbgLive' : name === 'breakpoints' || name === 'accessStops' || name === 'watches' ? 'list' : name === 'requests' ? 'texts' : name === 'machine' || name === 'project' ? 'text' : null;
  if (on === 'dbgSnap') return name === 'name' || name === 'where' ? 'text' : name === 'mem' ? 'bytes' : null;
  if ((on === 'dbgSession' || on === 'dbgC64' || on === 'dbgLive') && name === 'snapshots') return 'dbgSnaps';
  if (on === 'dbgSession' || on === 'dbgC64') return name === 'stopped' ? 'dbgStop' : name === 'where' || name === 'next' || name === 'ended' || name === 'machine' || name === 'typed' ? 'text' : name === 'breakpoints' || name === 'watches' || name === 'stops' ? 'list' : name === 'ram' ? 'bytes' : null;
  if (on === 'dbgLive') return name === 'where' || name === 'next' || name === 'ended' || name === 'machine' || name === 'project' || name === 'typed' ? 'text' : name === 'mem' ? 'bytes' : name === 'has' || name === 'commands' ? 'texts' : name === 'hits' ? 'list' : null;
  if (on === 'dbgStop') return name === 'why' || name === 'where' || name === 'ended' || name === 'on' ? 'text' : null;
  if (on === 'dbgTrace') return name === 'text' || name === 'interrupt' ? 'text' : null;
  if (on === 'dbgProfile') return name === 'routines' || name === 'lines' || name === 'spots' ? 'list' : null;
  if (on === 'assembler') return name === 'files' ? 'asmFileRows' : name === 'sources' || name === 'outside' || name === 'changes' || name === 'langs' || name === 'blockKinds' || name === 'args' ? 'texts' : name === 'name' || name === 'lang' || name === 'main' || name === 'selectedText' ? 'text' : name === 'marks' ? 'list' : null;
  if (on === 'asmChecked') return name === 'problems' || name === 'warnings' ? 'asmProblems' : name === 'prg' || name === 'memory' ? 'bytes' : name === 'prints' || name === 'files' || name === 'cpus' || name === 'missing' ? 'texts' : name === 'ranges' || name === 'outputs' || name === 'exports' ? 'list' : name === 'lang' || name === 'main' || name === 'entryFrom' ? 'text' : null;
  if (on === 'asmFileRow') return name === 'path' || name === 'kind' ? 'text' : null;
  if (on === 'asmProblem') return name === 'file' || name === 'message' || name === 'text' ? 'text' : null;
  if (on === 'asmCycles') return name === 'branches' ? 'list' : null;
  if (on === 'cartridges') return name === 'project' ? 'cartImage' : name === 'layouts' ? 'cartLayouts' : name === 'types' ? 'list' : null;
  if (on === 'cartImage') return name === 'chips' ? 'cartChips' : name === 'bytes' ? 'bytes' : name === 'start' ? 'cartStart' : name === 'name' || name === 'fileName' || name === 'type' || name === 'mode' || name === 'version' ? 'text' : name === 'banks' ? 'list' : null;
  if (on === 'cartChip') return name === 'type' ? 'text' : null;
  if (on === 'cartLayout') return name === 'key' || name === 'name' ? 'text' : name === 'chips' || name === 'sizes' ? 'list' : null;
  if (on === 'tapeImage') return name === 'files' ? 'tapeEntries' : name === 'bytes' ? 'bytes' : name === 'unknown' ? 'list' : name === 'name' || name === 'kind' ? 'text' : null;
  if (on === 'tapeEntry') return name === 'name' || name === 'format' || name === 'type' ? 'text' : name === 'errors' ? 'texts' : null;
  if (on === 'disks') return name === 'mounted' ? 'diskImage' : name === 'kinds' ? 'texts' : null;
  if (on === 'diskImage') return name === 'files' ? 'diskEntries' : name === 'bytes' ? 'bytes' : name === 'name' || name === 'id' || name === 'kind' || name === 'dosType' ? 'text' : null;
  if (on === 'diskEntry') return name === 'name' || name === 'type' ? 'text' : null;
  if (on === 'scripts') return name === 'all' || name === 'library' ? 'scriptList' : name === 'self' ? 'scriptOne' : name === 'templates' ? 'scriptTemplates' : name === 'names' || name === 'requests' ? 'texts' : null;
  if (on === 'scriptOne') return name === 'settings' ? 'scriptSettings' : name === 'pads' ? 'scriptPads' : name === 'name' || name === 'code' || name === 'lang' || name === 'source' || name === 'when' || name === 'key' ? 'text' : null;
  if (on === 'scriptTemplate') return name === 'settings' ? 'scriptSettings' : name === 'safe' || name === 'lines' ? null : 'text';
  if (on === 'scriptSetting') return name === 'line' ? null : 'text';
  if (on === 'snapshot') return name === 'cpu' ? 'snapCpu' : name === 'port' ? 'snapPort' : name === 'ram' ? 'bytes' : name === 'cia1' || name === 'cia2' ? 'snapCia' : name === 'sid' ? 'snapSid' : name === 'vic' ? 'snapVic' : name === 'drive' ? 'snapDrive'
    : name === 'modules' ? 'snapModules' : name === 'changes' ? 'texts' : name === 'name' || name === 'machine' || name === 'vice' || name === 'format' ? 'text' : null;
  if (on === 'snapVic') return name === 'regs' || name === 'colorRam' ? 'bytes' : name === 'sprites' ? 'snapSprites' : name === 'mode' ? 'text' : null;
  if (on === 'snapDrive') return name === 'cpu' ? 'snapCpu' : name === 'ram' ? 'bytes' : name === 'via1' || name === 'via2' ? 'snapVia' : name === 'model' ? 'text' : null;
  if (on === 'snapCia') return name === 'tod' ? 'bytes' : null;
  if (on === 'snapSid') return name === 'regs' ? 'bytes' : null;
  if (on === 'snapCpu') return name === 'flags' ? 'text' : null;
  if (on === 'snapModule') return name === 'name' || name === 'version' ? 'text' : null;
  if (on === 'blocks') return name === 'all' ? 'blockList' : name === 'types' ? 'texts' : name === 'defined' ? 'customTypes' : null;
  if (on === 'scriptBlock') return name === 'declared' ? 'scriptBlockPorts' : name === 'about' ? 'text' : null;
  if (on === 'scriptBlockPorts') return name === 'inputs' || name === 'outputs' ? 'scriptBlockPortList' : null;
  if (on === 'scriptBlockPort') return name === 'name' || name === 'type' || name === 'comment' || name === 'default' ? 'text' : null;
  if (on === 'block') return name === 'bytes' ? 'bytes' : name === 'struct' ? 'struct' : name === 'next' || name === 'prev' ? 'block' : name === 'records' || name === 'words' ? 'list' : name === 'type' || name === 'as' || name === 'label' || name === 'comment' || name === 'file' || name === 'why' || name === 'custom' || name === 'text' ? 'text' : name === 'colors' ? 'libColors' : null;
  if (on === 'struct') return name === 'fields' ? 'structFields' : name === 'name' || name === 'text' ? 'text' : null;
  if (on === 'structField') return name === 'name' || name === 'type' || name === 'text' ? 'text' : null;
  if (on === 'customType') return name === 'struct' ? 'struct' : name === 'name' || name === 'as' ? 'text' : null;
  if (on === 'libFrom') return name === 'start' || name === 'end' ? null : 'text';
  if (on === 'sid') return name === 'tunes' ? 'tunes' : name === 'tune' ? 'tune' : name === 'requests' ? 'texts' : name === 'musicPlayer' ? 'text' : null;
  if (on === 'tune') return name === 'plays' ? 'tunePlays' : name === 'bytes' ? 'bytes' : name === 'why' ? 'texts' : name === 'name' || name === 'file' ? 'text' : null;
  if (on === 'tunePlays') return name === 'bytes' ? 'bytes' : name === 'routine' || name === 'problem' || name === 'alone' ? 'text' : null;
  if (on === 'sidFile') return name === 'bytes' ? 'bytes' : name === 'name' || name === 'author' || name === 'released' ? 'text' : null;
  if (on === 'sidRun') return name === 'dump' ? 'dump' : name === 'used' || name === 'ran' ? 'ranges' : name === 'stop' ? 'text' : null;
  if (on === 'sidPlayer') return name === 'prg' ? 'bytes' : name === 'warnings' ? 'texts' : name === 'driver' ? 'file' : null;
  if (on === 'voice') return name === 'note' || name === 'wave' ? 'text' : null;
  if (on === 'sidNote') return name === 'name' ? 'text' : null;
  if (on === 'lastBuild') return name === 'files' ? 'builtFiles' : name === 'log' || name === 'by' ? 'text' : null;
  if (on === 'builtFile') return name === 'bytes' || name === 'prg' ? 'bytes' : name === 'errors' ? 'texts' : name === 'name' || name === 'source' ? 'text' : null;
  if (on === 'exporter') return name === 'files' ? 'exportFiles' : name === 'names' || name === 'sources' ? 'texts' : name === 'changes' ? 'exportChanges' : name === 'name' || name === 'assembler' || name === 'main' || name === 'outDir' ? 'text' : null;
  if (on === 'exportFile') return name === 'bytes' ? 'bytes' : name === 'name' || name === 'kind' || name === 'text' ? 'text' : null;
  if (on === 'exportChanges') return 'texts';
  if (on === 'loader') return name === 'files' ? 'loaderFiles' : name === 'groups' ? 'loaderGroups' : name === 'lines' ? 'texts' : name === 'name' || name === 'disk' || name === 'script' ? 'text' : null;
  if (on === 'loaderGroup') return name === 'files' ? 'loaderFiles' : name === 'name' || name === 'what' ? 'text' : null;
  if (on === 'loaderFile') return name === 'bytes' || name === 'prg' ? 'bytes' : name === 'name' || name === 'group' ? 'text' : null;
  if (on === 'packed') return name === 'prg' || name === 'bytes' ? 'bytes' : name === 'areas' ? 'areas' : name === 'warnings' ? 'texts' : name === 'format' ? 'text' : null;
  if (on === 'crunched') return name === 'bytes' ? 'bytes' : name === 'format' ? 'text' : null;
  if (on === 'memFile') return name === 'bytes' ? 'bytes' : name === 'inPlace' ? 'file' : name === 'warnings' ? 'texts' : name === 'format' ? 'text' : null;
  if (on === 'area') return name === 'name' ? 'text' : null;
  if (on === 'machine') return name === 'mem' ? 'bytes' : null;
  if (on === 'screen') return name === 'codes' || name === 'colors' ? 'bytes' : null;
  if (on === 'pictures') return name === 'formats' ? 'texts' : null;
  if (on === 'picture' || on === 'picBitmap') return name === 'pixels' || name === 'bitmap' || name === 'screen' || name === 'colorRam' ? 'bytes' : name === 'format' ? 'text' : null;
  if (on === 'picCompare') return name === 'cells' ? 'list' : null;
  if (on === 'picSaved') return name === 'name' || name === 'format' ? 'text' : null;
  if (on === 'unpacked') return name === 'bytes' || name === 'prg' ? 'bytes' : name === 'layers' ? 'layers' : name === 'listing' ? 'texts' : name === 'packer' || name === 'stop' ? 'text' : null;
  if (on === 'layer') return name === 'written' ? 'ranges' : name === 'what' || name === 'kind' || name === 'packer' ? 'text' : null;
  return null;
}

/** What a value has, by the text before the dot the cursor is after: the members of its kind that start with what is
 *  typed after the dot (all of them with nothing typed). null: the value before the dot is not one Mimir knows. */
export function jsMembers(beforeDot: string, typed: string, source: string, py = false): JsMember[] | null {
  const t = py ? pyTypeOf(tailExpression(beforeDot), source) : jsTypeOf(tailExpression(beforeDot), source);
  if (!t) return null;
  const want = typed.toLowerCase();
  return JS_MEMBERS[t].filter(x => x.label.toLowerCase().startsWith(want) && x.label.length > typed.length);
}

/** What kind of value an expression is in a Python script's code: as jsTypeOf, with a name's value read the way
 *  Python gives it one (an assignment, a `for … in`, a lambda's parameter). */
export function pyTypeOf(expr: string, source: string): JsType | null {
  python = true;
  try { return jsTypeOf(expr, source); } finally { python = false; }
}
