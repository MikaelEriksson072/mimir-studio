/* The scripting guide (spec 10.3): docs/scripting.md says what scripts are, how they run and how to write and share
 * them, and docs/scripting-api.md is the reference of everything a JavaScript or Python script is given. The reference is MADE
 * HERE from what the editor suggests (JS_API in monaco/providers.ts, JS_MEMBERS and jsTypeOf in lib/jsmembers.ts), the
 * templates Mimir comes with and the limits core has, so that it says what the editor and a run do; a test checks
 * that the file is what `apiReference()` writes (`pnpm --filter @mimir/desktop docs:api` writes it again).
 *
 * The Scripts tab shows both beside the code (components/ScriptGuide.tsx): `renderGuide` makes the page with an id on
 * every heading and a bar on every example, `guideSections` what its search looks through, and `guideTopic` what the
 * guide says about the word at the cursor in a script's code (Shift+F1). */
import {
  ASSEMBLER_FILE_MAX, ASSEMBLER_WRITES, BUILD_REQUESTS, DEBUG_BREAKS, DEBUG_COMMANDS, GUI_CANVAS, GUI_DRAW, GUI_ROWS, GUI_TIMERS, GUI_WIDGETS, GUI_WINDOWS, JS_CALL_LIMIT, JS_RUN_LIMIT, JS_TEMPLATES, LIBRARY_REQUESTS, PY_TEMPLATES, SCRIPT_C64_CYCLES, SCRIPT_FILE_MAX,
  SCRIPT_KEYS, SCRIPT_LIMIT, SCRIPT_TEMPLATES, scriptParams, SCRIPTS_CALL_DEPTH, SCRIPTS_REQUESTS, SCRIPTS_RUN_CHAIN, SID_REQUESTS, SID_RUN_DEFAULT, SID_RUN_FRAMES,
  SINDRI_BUDGET, SINDRI_RUN_CYCLES, STRUCT_FIELDS, STRUCT_SIZE, type ScriptTemplate,
} from '@mimir/core';
import { Marked, type Token, type Tokens } from 'marked';
import { JS_API } from '../monaco/providers';
import { ELEMENT, JS_MEMBERS, jsTypeOf, LIST, pyTypeOf, tailExpression, type JsMember, type JsType } from './jsmembers';

/* ---------------------------------------------------------------------------------------------------------------
 * The values a script works with, in words
 * ------------------------------------------------------------------------------------------------------------- */

/** what each kind of value is, as the reference heads it (a list's is "a list of" what one of it is) */
export const TYPE_TITLE: Partial<Record<JsType, string>> = {
  bytes: 'Bytes', text: 'A text', file: 'A stretch of memory', list: 'A list',
  disk: 'The mounted disk', diskFile: 'A file of the mounted disk', cpu: 'The 6510', regs: 'What a call leaves in the registers',
  gui: 'Windows of the script\'s own', guiWindow: 'A window', guiBox: 'A row, a column, a group, a grid or a tab', guiTabs: 'Tabs', guiWidget: 'A label, a heading, a button, a link, a progress or an image', guiField: 'A field: a checkbox, an input, a number, an address, a text area or a slider',
  guiChoice: 'A choice: radio buttons or a select', guiList: 'A list', guiTable: 'A table', guiTree: 'A tree', guiHex: 'A hex view', guiText: 'A text of several lines', guiCanvas: 'A canvas', guiMenu: 'A menu of a window', guiMenuItem: 'A menu item',
  guiApp: 'Mimir\'s own window', guiPicture: 'A picture', guiTimer: 'A timer',
  debug: 'The debugger', dbgSession: 'A debugger session', dbgC64: 'A debugger session in a whole C64', dbgLive: 'The app\'s debugger as it stands', dbgStop: 'Why a session stopped', dbgSnap: 'A snapshot of a debugger', dbgTrace: 'An instruction that ran', dbgProfile: 'Where a run\'s time went',
  scriptBlock: 'A script block\'s inputs and outputs', scriptBlockPorts: 'What a script declares for a block', scriptBlockPort: 'An input or an output declared',
  assembler: 'The Assembler', asmChecked: 'A checked program', asmFileRow: 'A file of the Assembler project', asmProblem: 'A problem a check found', asmCycles: 'The cycles along a path',
  cartridges: 'Cartridge images', cartImage: 'A cartridge image', cartChip: 'A chip of a cartridge', cartLayout: 'A standard cartridge structure', cartStart: 'How a cartridge starts',
  tapes: 'Tape images', tapeImage: 'A tape image', tapeEntry: 'A file on a tape',
  disks: 'Disk images', diskImage: 'A disk image', diskEntry: 'A file on a disk image',
  scripts: 'The scripts', scriptOne: 'A script', scriptSetting: 'A setting of a script', scriptTemplate: 'A template',
  snapshot: 'The VICE snapshot', snapCpu: 'A CPU in the snapshot', snapPort: 'The 6510\'s port in the snapshot', snapCia: 'A CIA in the snapshot', snapSid: 'The SID in the snapshot',
  snapVic: 'The VIC-II in the snapshot', snapSprite: 'A sprite of the snapshot\'s VIC-II', snapDrive: 'The disk drive in the snapshot', snapVia: 'A VIA of the drive in the snapshot', snapModule: 'A module of the snapshot',
  blocks: 'The program\'s blocks', block: 'A block', struct: 'A struct', structField: 'A field of a struct', customType: 'A block type of your own',
  library: 'The library', libItem: 'An item of the library', libFrom: 'Where a library item came from', libColors: 'Colours',
  sid: 'SID music', tune: 'A tune of the program', tunePlays: 'What a tune plays with', sidFile: 'A .sid file read', sidRun: 'A player run frame by frame', sidPlayer: 'A player PRG',
  voices: 'The SID\'s three voices', voice: 'A voice of the SID', sidNote: 'A note',
  build: 'Building and running', lastBuild: 'The last build', builtFile: 'A built file',
  exporter: 'The export', exportFile: 'A file of the export', exportChanges: 'What the script changed in the export',
  loader: 'A loader', loaderGroup: 'A group of a loader\'s files', loaderFile: 'A file of a loader',
  brokkr: 'Brokkr, the cruncher', packed: 'A packed program', crunched: 'A crunched stream', memFile: 'A stream crunched in place', area: 'An area of a packed program',
  sindri: 'Sindri, the C64 and unpacker', machine: 'A whole C64', unpacked: 'What Sindri\'s unpacker gave', layer: 'A layer of an unpacking', ran: 'What a machine\'s run gave',
  screen: 'The C64 screen',
  pictures: 'Pictures of the C64\'s screen', picture: 'A picture', picBitmap: 'A picture made a bitmap', picCompare: 'What differs between two pictures', picSaved: 'A picture saved',
};
/** the values every part of the API gives (they are in the reference once, under Common values) */
const COMMON: readonly JsType[] = ['bytes', 'text', 'file', 'list'];
const isList = (t: JsType) => JS_MEMBERS[t] === LIST;

/** the anchors of the reference: a value's section, one of its members, a global name, a list's member */
export const typeAnchor = (t: JsType) => (isList(t) ? 'api-t-list' : `api-t-${t}`);
export const memberAnchor = (t: JsType, member: string) => (isList(t) ? `api-t-list-${member}` : `api-t-${t}-${member}`);
export const globalAnchor = (name: string) => `api-g-${name}`;

/** how a member is written and what it is: its detail split where the signature ends (`read(file): the file's bytes`) */
export function memberSig(m: Pick<JsMember, 'label' | 'insert' | 'detail'>): { sig: string; what: string } {
  const call = m.insert.endsWith('('), d = m.detail;
  let depth = 0, quote = '';
  for (let i = 0; i < d.length - 1; i++) {
    const ch = d[i];
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === '\'') { quote = ch; continue; }
    if ('([{'.includes(ch)) depth++; else if (')]}'.includes(ch)) depth--;
    else if (depth === 0 && ch === ':' && d[i + 1] === ' ') {
      const sig = d.slice(0, i);
      if (sig.startsWith(m.label) && (!call || sig.includes('('))) return { sig, what: d.slice(i + 2) };
      break;
    }
  }
  return { sig: call ? `${m.label}()` : m.label, what: d };
}

export interface ApiMember { name: string; sig: string; what: string; call: boolean; gives: JsType | null }
export interface ApiType {
  type: JsType; title: string;
  /** the global name whose section has it ('' for the common values) */
  owner: string;
  /** how a script gets one (`disks.create(…)`, `disks.mounted`); empty for the common values and a global's own */
  from: string[];
  members: ApiMember[];
}

/** a value an expression gives, a list's being what one of it is */
const one = (t: JsType | null): JsType | null => (t && isList(t) && ELEMENT[t] ? ELEMENT[t]! : t);
/** the order the reference has the names a script is given in: the functions, then what works on the program and its
 *  media, then Mimir's tools, then the project (a name not here comes last) */
export const API_ORDER: readonly string[] = ['mem', 'files', 'addr', 'pad', 'word', 'setWord', 'print', 'hex', 'save', 'mark', 'name', 'note', 'junk', 'cpu', 'screen',
  'disk', 'disks', 'tapes', 'cartridges', 'blocks', 'sid', 'library', 'loader', 'loaders', 'sindri', 'brokkr', 'debug', 'pictures', 'assembler', 'build', 'exporter', 'scripts', 'snapshot'];
/** the names a script is given, as the reference lists them (cpu.call is cpu) */
export const apiGlobals = (): { name: string; detail: string; call: boolean; type: JsType | null }[] => {
  const out: { name: string; detail: string; call: boolean; type: JsType | null }[] = [];
  const at = (name: string) => { const i = API_ORDER.indexOf(name); return i < 0 ? API_ORDER.length : i; };
  for (const g of [...JS_API].sort((a, b) => at(a.label.split('.')[0]) - at(b.label.split('.')[0]))) {
    const name = g.label.split('.')[0];
    if (out.some(x => x.name === name)) continue;
    const call = g.insert.includes('(') && !g.label.includes('.');
    const detail = name === 'cpu' ? 'the 6510: cpu.call("name", { a, x, y, c }) runs the program\'s own code until it returns; cpu.limit is how many instructions one call may take' : g.detail;
    out.push({ name, detail, call, type: call ? jsTypeOf(`${name}()`, '') : jsTypeOf(name, '') });
  }
  return out;
};

/**
 * Every kind of value a script meets, each once: what it has (its members, with what each gives), how a script gets
 * one, and the global name whose section it goes in (the first that reaches it, going from each name to what its
 * members give before the next name).
 */
export function apiTypes(): ApiType[] {
  const out = new Map<JsType, ApiType & { expr: string }>();
  const shown = (expr: string) => expr.replace(/\(\)/g, '(…)').replace(/\[0\]/g, '[i]');
  const add = (t: JsType, expr: string, owner: string, from: string | null) => {
    const have = out.get(t);
    if (have) { if (from && !COMMON.includes(t) && have.from.length < 4 && !have.from.includes(from)) have.from.push(from); return false; }
    out.set(t, { type: t, title: TYPE_TITLE[t] ?? t, owner: COMMON.includes(t) ? '' : owner, from: from && !COMMON.includes(t) ? [from] : [], members: [], expr });
    return true;
  };
  const walk = (t: JsType, expr: string, owner: string) => {
    const me = out.get(t)!;
    for (const m of JS_MEMBERS[t]) {
      const call = m.insert.endsWith('('), e = `${expr}.${m.label}${call ? '()' : ''}`;
      const gives = jsTypeOf(e, ''), el = one(gives);
      const { sig, what } = memberSig(m);
      me.members.push({ name: m.label, sig, what, call, gives });
      if (!el || isList(el)) continue;
      const at = gives && isList(gives) ? `${e}[0]` : e;
      if (add(el, at, owner, shown(at))) walk(el, at, owner);
    }
  };
  for (const t of COMMON) if (add(t, t === 'list' ? 'x' : t, '', null)) {
    // (the common values' own members are what a list, bytes and a text have; nothing past them is walked from here)
    out.get(t)!.members = JS_MEMBERS[t].map(m => ({ name: m.label, ...memberSig(m), call: m.insert.endsWith('('), gives: null }));
  }
  for (const g of apiGlobals()) {
    const t = one(g.type);
    if (!t || isList(t) || COMMON.includes(t)) continue;
    const expr = g.call ? `${g.name}()` : g.name;
    if (add(t, expr, g.name, null)) walk(t, expr, g.name);
  }
  return [...out.values()].map(({ expr: _e, ...t }) => t);
}

/* ---------------------------------------------------------------------------------------------------------------
 * The reference, as markdown
 * ------------------------------------------------------------------------------------------------------------- */

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const code = (s: string) => `\`${cell(s).replace(/`/g, '\'')}\``;
const n = (v: number) => v.toLocaleString('en-US');
const MB = (v: number) => `${v / (1024 * 1024)} MB`;

/** the limits of a run, as numbers core has them */
export const LIMITS: readonly [string, string][] = [
  ['An assembler script\'s run in memory', `${n(SCRIPT_LIMIT)} instructions (about 2.5 seconds)`],
  ['An assembler script\'s run in the whole C64', `${n(SCRIPT_C64_CYCLES)} cycles (ten minutes of C64 time)`],
  ['One `cpu.call` (`cpu.limit`)', `${n(JS_CALL_LIMIT)} instructions`],
  ['All the 6510 code a JavaScript or Python run calls (`cpu.call`, `debug`)', `${n(JS_RUN_LIMIT)} instructions`],
  ['One run of a Sindri machine (`machine.run()`) or of a debugger session in a whole C64 (`debug.c64`)', `${n(SINDRI_RUN_CYCLES)} cycles unless it says more`],
  ['All a run does in Sindri and in `debug.c64` together', `${n(SINDRI_BUDGET)} cycles (twenty minutes of C64 time)`],
  ['Files a run makes with `save` (and images saved)', '64'],
  ['Scripts calling scripts (`scripts.call`)', `${SCRIPTS_CALL_DEPTH} deep`],
  ['Scripts a run asks for (`scripts.add`, `edit`, `run`)', `${SCRIPTS_REQUESTS}`],
  ['Scripts running scripts after each other (`scripts.run`)', `${SCRIPTS_RUN_CHAIN} in a chain`],
  ['Builds and starts a run asks for (`build`)', `${BUILD_REQUESTS}`],
  ['Tunes a run asks to play (`sid.play`)', `${SID_REQUESTS}`],
  ['Frames of `sid.run`', `${n(SID_RUN_FRAMES)} at most, ${n(SID_RUN_DEFAULT)} when it does not say`],
  ['Items a run adds to the library (`library.add`)', `${LIBRARY_REQUESTS}`],
  ['Files a run writes in an Assembler project (`assembler.write`)', `${ASSEMBLER_WRITES} new files, ${MB(ASSEMBLER_FILE_MAX)} each`],
  ['Breakpoints, watches and stops on access of a debugger session', `${DEBUG_BREAKS}`],
  ['Commands a run gives the app\'s debugger (`debug.live`)', `${DEBUG_COMMANDS}, each waiting 30 seconds at most for the run before it to stop`],
  ['Windows a script has open at once (`gui.window`), and widgets in one', `${GUI_WINDOWS} windows, ${n(GUI_WIDGETS)} widgets`],
  ['Rows of a list, a table or a tree, and timers going (`gui.every`)', `${n(GUI_ROWS)} rows, ${GUI_TIMERS} timers`],
  ['A canvas: its sides, and what is drawn on it before the next `clear()`', `${n(GUI_CANVAS)} pixels a side, ${n(GUI_DRAW)} drawing commands`],
  ['A file a script opens (`gui.openFile`) or saves (`gui.saveFile`)', '16 MB opened, 4 MB saved'],
  ['Fields of a struct, and its size', `${STRUCT_FIELDS} fields, ${n(STRUCT_SIZE)} bytes a record`],
  ['A script\'s file in the library', MB(SCRIPT_FILE_MAX)],
  ['Keys a script can have', `${SCRIPT_KEYS[0]} to ${SCRIPT_KEYS[SCRIPT_KEYS.length - 1]}`],
];

const gives = (t: JsType | null, types: ReadonlyMap<JsType, ApiType>): string => {
  if (!t) return '';
  if (isList(t)) { const el = ELEMENT[t]; return el && el !== 'text' && el !== 'bytes' && el !== 'file' && types.has(el) ? `a list of [${types.get(el)!.title.replace(/^(A|An|The) /, '').toLowerCase()}](#${typeAnchor(el)})` : el === 'text' ? '[a list](#api-t-list) of [texts](#api-t-text)' : el === 'bytes' ? '[a list](#api-t-list) of [bytes](#api-t-bytes)' : el === 'file' ? '[a list](#api-t-list) of [stretches of memory](#api-t-file)' : '[a list](#api-t-list)'; }
  const x = types.get(t);
  return x ? `[${x.title.replace(/^(A|An|The) /, '').toLowerCase()}](#${typeAnchor(t)})` : '';
};
const memberTable = (t: ApiType, types: ReadonlyMap<JsType, ApiType>): string[] => [
  '| Member | What it is | Gives |', '|---|---|---|',
  ...t.members.map(m => `| <a id="${memberAnchor(t.type, m.name)}"></a>${code(m.sig)} | ${cell(m.what)} | ${gives(m.gives, types)} |`),
];
const templateRows = (ts: readonly ScriptTemplate[]): string[] => [
  '| Template | Added as | What it does | Settings |', '|---|---|---|---|',
  ...ts.map(t => `| ${cell(t.title)} | ${code(t.name)} | ${cell(t.about)}${t.safe ? ' (starts in safe mode)' : ''} | ${scriptParams(t.source, t.code ? { code: t.code } : { lang: 'kickass' }).map(p => code(p.name)).join(', ')} |`),
];

/** The reference of everything a JavaScript or Python script is given, as docs/scripting-api.md has it. */
export function apiReference(): string {
  const all = apiTypes(), types = new Map(all.map(t => [t.type, t])), globals = apiGlobals();
  const L: string[] = [
    '# Script API reference',
    '',
    '<!-- Made by apps/desktop/src/lib/guide.ts from what the script editor suggests (monaco/providers.ts JS_API, lib/jsmembers.ts) and from core\'s',
    '     templates and limits. Do not edit it by hand: `pnpm --filter @mimir/desktop docs:api` writes it again, and a test says when it is out of date. -->',
    '',
    'Everything a JavaScript or a Python script is given, with what each value has. The editor suggests the same as you type (after a dot, the members of the value before it). For what scripts are, how a run works and how to share them, read the [scripting guide](scripting.md).',
    '',
    'The members are written as JavaScript writes them. A Python script has the same names and the same members: what is given in a last `{ … }` is given by name (`cpu.call("decrypt", a=1)`), a name may be written the way Python writes names (`set_word` for `setWord`), a stretch of bytes is a slice (`mem[a:b]`), and `hex` is `mimir.hex`. [Python scripts](scripting.md#g-python) says the rest.',
    '',
    'Addresses are numbers (`0xc000`) or names in quotes (`"tbl_001"`, a label, a variable, a hardware register or a scratchpad); an `end` is always the address after the last byte. **Ask** in a description means the thing is done when the run has ended well, not during it (see [What a run asks for](scripting.md#g-requests)); in safe mode it is only listed.',
    '',
    '## What a script is given',
    '',
    '| Name | What it is |', '|---|---|',
    ...globals.map(g => {
      const link = `#${globalAnchor(g.name)}`;
      const { sig, what } = g.call ? memberSig({ label: g.name, insert: `${g.name}(`, detail: g.detail }) : { sig: g.name, what: g.detail };
      return `| [${code(sig)}](${link}) | ${cell(what)} |`;
    }),
    '',
    '## Functions',
    '',
    'Called by name, anywhere in the code.',
    '',
    '| Function | What it does | Gives |', '|---|---|---|',
    ...globals.filter(g => g.call).map(g => { const { sig, what } = memberSig({ label: g.name, insert: `${g.name}(`, detail: g.detail }); return `| <a id="${globalAnchor(g.name)}"></a>${code(sig)} | ${cell(what)} | ${gives(g.type, types)} |`; }),
    '',
    '## Common values',
    '',
    'What the rest of the API gives most: bytes (a `Uint8Array`, as `mem` is), texts, stretches of memory and lists. These have more than is listed (they are JavaScript\'s own); the editor suggests these.',
    '',
  ];
  for (const t of COMMON) {
    const x = types.get(t)!;
    L.push(`### <a id="${typeAnchor(t)}"></a>${x.title}`, '');
    if (t === 'bytes') L.push(`<a id="${globalAnchor('mem')}"></a>\`mem\` is bytes: the program's 64 KB with the scratchpads in it. So are a scratchpad (\`pad("pad1")\`, a view of \`mem\`), a file read from a disk and most of what makes or reads a file.`, '');
    if (t === 'file') L.push(`<a id="${globalAnchor('files')}"></a>\`files\` is a list of them: the program's files in memory.`, '');
    L.push(...memberTable(x, types), '');
  }
  for (const g of globals) {
    if (g.call) continue;
    const own = all.filter(t => t.owner === g.name);
    if (!own.length) continue;
    const [first, ...rest] = own;
    L.push(`## <a id="${globalAnchor(g.name)}"></a>${g.name}`, '', `${g.detail.charAt(0).toUpperCase()}${g.detail.slice(1)}.`, '');
    if (first.type !== one(g.type)) L.push(`<a id="${typeAnchor(first.type)}"></a>`, '');
    else L.push(`<a id="${typeAnchor(first.type)}"></a>${isList(g.type!) ? `\`${g.name}\` is a list of these.` : ''}`, '');
    // a name that is a list of what this section has (loaders: a list of loaders)
    for (const x of globals) {
      if (x.call || x.name === g.name || !x.type || !isList(x.type) || one(x.type) !== first.type) continue;
      L.push(`<a id="${globalAnchor(x.name)}"></a>\`${x.name}\` is a list of these: ${x.detail}.`, '');
    }
    L.push(...memberTable(first, types), '');
    for (const t of rest) {
      L.push(`### <a id="${typeAnchor(t.type)}"></a>${t.title}`, '');
      if (t.from.length) L.push(`From ${t.from.map(f => code(f)).join(', ')}.`, '');
      L.push(...memberTable(t, types), '');
    }
  }
  L.push(
    '## <a id="api-templates"></a>Templates',
    '',
    'The scripts Mimir comes with, under **Templates** in the Scripts tab\'s list: `+` adds a copy to the project, with its settings on the Settings tab. Each starts with a comment that says what it does.',
    '',
    '### Assembler',
    '',
    'Written in Kick Assembler (a 64tass project gets them in 64tass). The decryptions that games in the reference archive were found to do (`docs/encryption.md`).',
    '',
    ...templateRows(SCRIPT_TEMPLATES),
    '',
    '### JavaScript',
    '',
    ...templateRows(JS_TEMPLATES),
    '',
    '### Python',
    '',
    'The JavaScript templates written in Python, one for one: each does what the JavaScript one does. Their settings are names in capitals.',
    '',
    ...templateRows(PY_TEMPLATES),
    '',
    '## <a id="api-limits"></a>Limits',
    '',
    '| What | The most |', '|---|---|',
    ...LIMITS.map(([w, v]) => `| ${w} | ${v} |`),
    '',
  );
  return L.join('\n');
}

/* ---------------------------------------------------------------------------------------------------------------
 * The page: the guide and the reference rendered, its sections, and the word at the cursor
 * ------------------------------------------------------------------------------------------------------------- */

/** a heading's id as GitHub makes it (so that a link in the files works there and here), or the anchor it holds */
export function headingId(raw: string, taken: Map<string, number>): string {
  const own = /<a id="([^"]+)"><\/a>/.exec(raw)?.[1];
  if (own) return own;
  const base = raw.replace(/<[^>]+>/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
  const k = taken.get(base) ?? 0;
  taken.set(base, k + 1);
  return k ? `${base}-${k}` : base;
}

/** an example of the guide: its code, its language ('js', 'py' or 'asm'; '' for one that is no script), the scratchpads it
 *  wants (` ```js pads=result:1024 `) and whether the test of the examples leaves it out (`norun`: one that needs
 *  a disk, Sindri's ROMs, the export, another script) */
export interface GuideExample { code: string; lang: 'js' | 'py' | 'asm' | ''; pads: { name: string; size: number }[]; norun?: true }
export const exampleInfo = (info: string | undefined): Omit<GuideExample, 'code'> => {
  const [lang = '', ...rest] = (info ?? '').trim().split(/\s+/);
  const pads = rest.filter(w => w.startsWith('pads=')).flatMap(w => w.slice(5).split(',')).flatMap(p => {
    const [name, size] = p.split(':'), s = Number(size);
    return /^[A-Za-z_]\w*$/.test(name) && Number.isInteger(s) && s > 0 && s <= 0x10000 ? [{ name, size: s }] : [];
  });
  return { lang: lang === 'js' || lang === 'javascript' ? 'js' : lang === 'py' || lang === 'python' ? 'py' : lang === 'asm' || lang === 'kickass' ? 'asm' : '', pads, ...(rest.includes('norun') ? { norun: true as const } : {}) };
};
/** a guide example as a template: what `+` on a template does adds it (its scratchpads placed away from the code) */
export const exampleTemplate = (x: GuideExample): ScriptTemplate => ({
  name: 'example', title: 'An example from the guide', about: 'An example from the scripting guide', source: x.code.endsWith('\n') ? x.code : `${x.code}\n`, pads: x.pads, ...(x.lang === 'js' || x.lang === 'py' ? { code: x.lang } : {}),
});

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The guide's page: the markdown as HTML (an id on each heading, a bar with Copy and New script on each example),
 *  and its examples by index (`data-x` on the bar's buttons). `print`: the bars say only the language (a PDF). */
export function renderGuide(md: string, { print = false } = {}): { html: string; examples: GuideExample[] } {
  const examples: GuideExample[] = [], taken = new Map<string, number>();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading(text: string, level: number, raw: string) {
        const id = headingId(raw, taken);
        return `<h${level} id="${id}">${text.replace(/<a id="[^"]+"><\/a>/, '')}</h${level}>\n`;
      },
      code(text: string, info: string | undefined) {
        const x: GuideExample = { code: text, ...exampleInfo(info) }, i = examples.push(x) - 1;
        const lang = `<span class="gd-code-lang">${x.lang === 'js' ? 'JavaScript' : x.lang === 'py' ? 'Python' : x.lang === 'asm' ? 'Kick Assembler' : esc((info ?? '').split(/\s+/)[0] || 'text')}</span>`;
        if (print) return `<div class="gd-code"><div class="gd-code-bar">${lang}</div><pre><code>${esc(text)}</code></pre></div>\n`;
        const bar = `<div class="gd-code-bar">${lang}`
          + `<button type="button" class="gd-code-btn" data-act="copy" data-x="${i}" title="Copy the example">Copy</button>`
          + (x.lang ? `<button type="button" class="gd-code-btn" data-act="new" data-x="${i}" title="Add the example to the project as a new script${x.pads.length ? `, with the scratchpad${x.pads.length > 1 ? 's' : ''} ${x.pads.map(p => p.name).join(', ')}` : ''}">New script</button>` : '') + '</div>';
        return `<div class="gd-code">${bar}<pre><code>${esc(text)}</code></pre></div>\n`;
      },
    },
  });
  return { html: marked.parse(md, { async: false }) as string, examples };
}

/* ---------------------------------------------------------------------------------------------------------------
 * The guide as one document to print: Save as PDF… (the main process prints it, electron/main/print-pdf.ts)
 * ------------------------------------------------------------------------------------------------------------- */

/** the printed guide's look: A4 (the margins and the page numbers are printToPDF's), light, the code in Consolas */
const PRINT_CSS = `
html { font: 9.6pt/1.45 "Segoe UI", system-ui, sans-serif; color: #1c232c; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; }
h1, h2, h3, h4 { color: #16325a; line-height: 1.25; break-after: avoid; }
h1 { font-size: 21pt; margin: 0 0 10pt; padding-bottom: 5pt; border-bottom: 2px solid #3a6cb4; break-before: page; }
h2 { font-size: 14.5pt; margin: 18pt 0 6pt; padding-bottom: 2pt; border-bottom: 1px solid #d3dae4; }
h3 { font-size: 11.5pt; margin: 14pt 0 4pt; }
h4 { font-size: 10pt; margin: 11pt 0 3pt; }
p, li { orphans: 3; widows: 3; }
p { margin: 0 0 6pt; }
ul, ol { margin: 0 0 6pt; padding-left: 18pt; }
li { margin: 1.5pt 0; }
a { color: #1d5cbd; text-decoration: none; }
a:not([href]) { color: inherit; }
code, kbd { font-family: Consolas, "Cascadia Mono", monospace; font-size: 8.6pt; }
code { background: #edf1f6; padding: 0 2pt; border-radius: 2pt; overflow-wrap: anywhere; }
kbd { border: 1px solid #c3cbd6; border-bottom-width: 2px; border-radius: 3pt; padding: 0 3pt; background: #f7f9fb; }
.gd-code { margin: 5pt 0 9pt; border: 1px solid #d3dae4; border-radius: 4pt; background: #f6f8fb; break-inside: avoid; }
.gd-code-bar { padding: 2pt 7pt; border-bottom: 1px solid #d3dae4; color: #5a6676; font-size: 7pt; letter-spacing: .05em; text-transform: uppercase; }
.gd-code pre { margin: 0; padding: 5pt 8pt; white-space: pre-wrap; overflow-wrap: anywhere; }
.gd-code pre code { background: none; padding: 0; font-size: 8.1pt; line-height: 1.38; }
table { width: 100%; margin: 5pt 0 10pt; border-collapse: collapse; font-size: 8.6pt; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { padding: 2.5pt 5pt; border: 1px solid #d3dae4; text-align: left; vertical-align: top; }
th { background: #edf1f6; }
td code { font-size: 8.1pt; }
blockquote { margin: 7pt 0; padding: 3pt 10pt; border-left: 3px solid #3a6cb4; background: #f3f6fa; color: #39424e; }
blockquote p:last-child { margin-bottom: 0; }
hr { border: 0; border-top: 1px solid #d3dae4; margin: 12pt 0; }
.cover { display: flex; flex-direction: column; justify-content: center; height: 225mm; text-align: center; }
.cover-brand { color: #3a6cb4; font-size: 13pt; font-weight: 600; letter-spacing: .32em; text-transform: uppercase; }
.cover-title { margin: 10pt 0 8pt; color: #16325a; font-size: 34pt; font-weight: 600; }
.cover-sub { color: #46505c; font-size: 12pt; }
.cover-date { margin-top: 26pt; color: #6a7482; font-size: 10pt; }
.toc-part { margin: 14pt 0 5pt; font-size: 12.5pt; font-weight: 600; }
.toc ol { margin: 0; padding-left: 20pt; }
.toc ol.toc-cols { columns: 2; column-gap: 22pt; }
.toc li { margin: 0; padding: 1.5pt 0; break-inside: avoid; }
`;

/**
 * The guide and the reference as one HTML document to print as a PDF: a title page, the contents (each chapter a link),
 * the guide, then the reference. A link between the two files goes to its place in it (an id the reference has as
 * the guide does gets `api--` there), a link to another file is left as its text, and the examples' bars say only the
 * language. `date`: the day it is made, as the title page says it. Nothing in it loads anything (no script, no file).
 */
export function guidePrintPage(guideMd: string, apiMd: string, date: string): string {
  const guide = renderGuide(guideMd, { print: true }).html, api0 = renderGuide(apiMd, { print: true }).html;
  const guideIds = new Set([...guide.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
  const apiId = (id: string) => (guideIds.has(id) ? `api--${id}` : id);
  const api = api0.replace(/\sid="([^"]+)"/g, (_all, id: string) => ` id="${apiId(id)}"`);
  const links = (html: string, from: 'guide' | 'api') => html.replace(/<a href="([^"]*)"/g, (all, href: string) => {
    if (/^(?:https?|mailto):/i.test(href)) return all;
    const m = /^(?:\.\/)?(?:(scripting-api|scripting)\.md)?(?:#(.*))?$/.exec(href);
    if (!m || (!m[1] && m[2] == null)) return '<a';
    const doc = m[1] === 'scripting-api' ? 'api' : m[1] === 'scripting' ? 'guide' : from, id = m[2] ? decodeURIComponent(m[2]) : '';
    return `<a href="#${!id ? `part-${doc}` : doc === 'api' ? apiId(id) : id}"`;
  });
  // (the guide's chapters with their sections under them; the reference's chapters, a name a script is given each)
  const chapters = (md: string, doc: 'guide' | 'api') => {
    const link = (s: GuideSection) => `<a href="#${doc === 'api' ? apiId(s.id) : s.id}">${esc(s.title)}</a>`;
    const all = guideSections(md).filter(s => s.level === 2 || (doc === 'guide' && s.level === 3));
    return all.flatMap((s, i) => {
      if (s.level !== 2) return [];
      const end = all.findIndex((k, j) => j > i && k.level === 2), kids = all.slice(i + 1, end < 0 ? undefined : end);
      return [`<li>${link(s)}${kids.length ? `<ol>${kids.map(k => `<li>${link(k)}</li>`).join('')}</ol>` : ''}</li>`];
    }).join('');
  };
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Scripting Mimir Studio</title>
<style>${PRINT_CSS}</style>
</head><body>
<section class="cover">
<div class="cover-brand">Mimir Studio</div>
<div class="cover-title">Scripting guide</div>
<div class="cover-sub">Scripts in assembler, JavaScript and Python, sharing them, and the API reference</div>
<div class="cover-date">${esc(date)}</div>
</section>
<nav class="toc">
<h1 id="contents">Contents</h1>
<div class="toc-part"><a href="#part-guide">The scripting guide</a></div>
<ol>${chapters(guideMd, 'guide')}</ol>
<div class="toc-part"><a href="#part-api">The API reference</a></div>
<ol class="toc-cols">${chapters(apiMd, 'api')}</ol>
</nav>
<section class="part" id="part-guide">
${links(guide, 'guide')}</section>
<section class="part" id="part-api">
${links(api, 'api')}</section>
</body></html>
`;
}

/** a part of the guide its search looks through: the heading's id, level and text, and the words under it */
export interface GuideSection { id: string; level: number; title: string; text: string }
const plain = (s: string) => s.replace(/<a id="[^"]+"><\/a>/g, '').replace(/<[^>]+>/g, ' ').replace(/[`*_]+/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\\\|/g, '|').replace(/\s+/g, ' ').trim();
/** The guide's sections (each heading with what is under it until the next), with the ids renderGuide gives them;
 *  a table row with an anchor (a member of the reference) is a section of its own, so that it can be found. */
export function guideSections(md: string): GuideSection[] {
  const out: GuideSection[] = [], taken = new Map<string, number>();
  const tokens = new Marked({ gfm: true }).lexer(md);
  let cur: GuideSection | null = null;
  const walk = (ts: Token[]) => {
    for (const t of ts) {
      if (t.type === 'heading') {
        const h = t as Tokens.Heading;
        cur = { id: headingId(h.text, taken), level: h.depth, title: plain(h.text), text: '' };
        out.push(cur);
      } else if (t.type === 'table') {
        const tb = t as Tokens.Table;
        for (const row of tb.rows) {
          const id = /<a id="([^"]+)"><\/a>/.exec(row[0]?.text ?? '')?.[1], text = row.map(c => plain(c.text)).join(' — ');
          if (id) out.push({ id, level: 9, title: plain(row[0].text), text: `${cur ? `${cur.title}: ` : ''}${row.slice(1).map(c => plain(c.text)).join(' — ')}` });
          else if (cur) cur.text += ` ${text}`;
        }
      } else if (cur && 'raw' in t) cur.text += ` ${plain(t.type === 'code' ? (t as Tokens.Code).text : t.raw)}`;
    }
  };
  walk(tokens);
  return out.map(s => ({ ...s, text: s.text.trim() }));
}

/** The sections a search finds: those with every word of it, the ones whose heading has them first. */
export function searchGuide(sections: readonly GuideSection[], query: string, max = 40): GuideSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored = sections.flatMap(s => {
    const title = s.title.toLowerCase(), all = `${title} ${s.text.toLowerCase()}`;
    if (!words.every(w => all.includes(w))) return [];
    const inTitle = words.filter(w => title.includes(w)).length, exact = title === words.join(' ') || title.replace(/[^\w.]/g, '') === words.join('');
    return [{ s, score: (exact ? 100 : 0) + inTitle * 10 + (s.level <= 3 ? 2 : 0) }];
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, max).map(x => x.s);
}

/** The words of a section's text around the first place a search's words are, for the list of what it found. */
export function searchSnippet(s: GuideSection, query: string, width = 120): string {
  const w = query.toLowerCase().split(/\s+/).filter(Boolean)[0] ?? '', at = Math.max(0, s.text.toLowerCase().indexOf(w));
  const from = Math.max(0, at - Math.floor(width / 3));
  return `${from > 0 ? '…' : ''}${s.text.slice(from, from + width)}${from + width < s.text.length ? '…' : ''}`;
}

/** the guide's own anchors that words of a script's code lead to */
export const GUIDE_ANCHORS = {
  directives: 'g-directives', asmLanguage: 'g-asm-language', names: 'g-names', scratchpads: 'g-scratchpads', runAsm: 'g-run-asm', runJs: 'g-run-js', python: 'g-python', pythonLibraries: 'g-python-libraries',
  screen: 'g-c64-screen', settings: 'g-settings', requests: 'g-requests', init: 'g-init', libraries: 'g-script-libraries',
} as const;
const KICK_DIRECTIVES = /^\.(var|const|eval|for|while|if|else|print|printnow|error|errorif|byte|by|word|wo|dword|text|fill|fillword|align|pc|pseudopc|label|macro|function|return|enum|define|import|encoding|namespace|filenamespace|segment|segmentdef|cpu|assert|asserterror|lohifill|break|watch|zp|struct|plugin|modify|file|disk)$/i;

/**
 * What the guide says about the word at `col` (0-based) of `line` in a script's code: an anchor of the guide or the
 * reference to show, or a search for the word (one the guide has no place for), or null (no word there).
 * JavaScript: a member after a dot (`disks.create`, `d.files`: the value before the dot read from the code as the
 * editor reads it), a name a script is given (`sindri`), a function (`addr`). Assembler: Mimir's own directives
 * (`.mark`), the assembler's (`.for`), a scratchpad's name, `start`, the names of the program a script has.
 */
export function guideTopic(line: string, col: number, source: string, code: 'js' | 'py' | 'asm', pads: readonly string[] = []): { anchor: string } | { search: string } | null {
  // (Python: the same names and values as JavaScript, read from the code as Python writes it)
  const py = code === 'py', typeOf = py ? pyTypeOf : jsTypeOf;
  const re = code !== 'asm' ? /[A-Za-z_$][\w$]*/g : /\.?[A-Za-z_][\w]*/g;
  let word: RegExpExecArray | null = null;
  for (const m of line.matchAll(re)) if (col >= m.index! && col <= m.index! + m[0].length) { word = m as RegExpExecArray; break; }
  if (!word) return null;
  const w = word[0], before = line.slice(0, word.index);
  if (code !== 'asm') {
    if (before.endsWith('.')) {
      // (Python's mimir.addr is addr; mimir.hex is the hex a JavaScript script has)
      if (py && /(?:^|[^\w.])mimir\.$/.test(before)) return { anchor: apiGlobals().some(x => x.name === w) ? globalAnchor(w) : GUIDE_ANCHORS.python };
      const head = tailExpression(before.slice(0, -1)), t = typeOf(head, source);
      if (t && JS_MEMBERS[t].some(m => m.label === w)) return { anchor: memberAnchor(t, w) };
      if (t) return { anchor: typeAnchor(one(t) ?? t) };
      return { search: w };
    }
    // (what Python has of its own: the module, py(), its own hex and print; set_word is setWord)
    if (py && (w === 'mimir' || w === 'py' || w === 'hex' || w === 'import')) return { anchor: GUIDE_ANCHORS.python };
    const g = apiGlobals().find(x => x.name === (py && w === 'set_word' ? 'setWord' : w));
    if (g && !((w === 'debug' || w === 'screen') && typeOf(w, source) !== w)) {
      const t = one(g.type);
      return { anchor: g.call ? globalAnchor(g.name) : t && COMMON.includes(t) ? (w === 'mem' || w === 'files' ? globalAnchor(w) : typeAnchor(t)) : globalAnchor(w) };
    }
    if (w === 'return' && /^\s*return\s*\{/.test(line)) return { anchor: py ? GUIDE_ANCHORS.pythonLibraries : GUIDE_ANCHORS.libraries };
    if (w === 'const' && /^const\s/.test(line)) return { anchor: GUIDE_ANCHORS.settings };
    if (py && /^[A-Z][A-Z0-9_]*$/.test(w) && line.startsWith(w) && /^\s*=[^=]/.test(line.slice(w.length))) return { anchor: GUIDE_ANCHORS.settings };
    const t = typeOf(w, source);
    if (t) return { anchor: typeAnchor(one(t) ?? t) };
    return { search: w };
  }
  if (/^\.(mark|name|note|junk)$/i.test(w)) return { anchor: GUIDE_ANCHORS.directives };
  if (KICK_DIRECTIVES.test(w)) return { anchor: GUIDE_ANCHORS.asmLanguage };
  const name = w.replace(/^\./, '');
  if (pads.includes(name) || /^pad\d*$/.test(name) || pads.some(p => name === `${p}_end` || name === `${p}_load`)) return { anchor: GUIDE_ANCHORS.scratchpads };
  if (name === 'start' && /^\s*start\s*:?/.test(line)) return { anchor: GUIDE_ANCHORS.runAsm };
  if (/^music(_[0-9a-f]{4})?$/i.test(name) || /_end$/.test(name)) return { anchor: GUIDE_ANCHORS.names };
  return { search: name };
}
