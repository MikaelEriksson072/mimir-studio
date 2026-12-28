/* Hover (registers, labels, opcodes) and go-to-definition (Ctrl+click, F12) for the sources of both assemblers, and
 * a script's suggestions and light bulb in its language (Kick Assembler or 64tass). In the Assembler (spec 10.7) also a
 * name's references in all the folder's sources (Shift+F12), its rename in all of them (F2) and a file's outline
 * (Ctrl+Shift+O). */
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { jsMembers } from '../lib/jsmembers';
import { asmSuggest, asmNameRefs, asmNames, asmRenameProblem, driveSymbol, findBlock, h4, kindInfo, OPC, padName, padStoreAt, padStoreLine, SYM, TASS_ALL_MNEMONICS, asmPriorIns, cyclesWords, flagStrip, mnemonicInfo, MODE_NAMES, modeShape, opcodeInfo, opcodesOf, operandMode, type Cycles, type InstructionInfo, type ZpByte, hwContext, hwInfo, hwInfoAt, hwMarkdown, type HwContext, type AnalysisResult, type RenderResult, type ScriptLang, type ScriptPad } from '@mimir/core';
import { KICKASS } from './kickass-language';
import { asmDrawing } from '../lib/asmdrawing';
import { HIDE_HEAT_CMD, LINT_SOURCE } from '../lib/assembler';
import { TASS64 } from './tass-language';

/** The analysis shown in the editor; SourceView keeps it current. */
export const monacoContext: { A: AnalysisResult | null; R: RenderResult | null } = { A: null, R: null };

/** The script shown in the Scripts tab (models of the `script:` scheme): the names its code may use (the program's,
 *  and a 6510 script's own: its labels, constants and .vars, which come before the program's of the same name), its
 *  scratchpads, the names of its links (UserScript.links), what kind of block each of the program's labels is on and
 *  what each of the script's own names is, and which names are the script's own (`own`). */
export const scriptContext: { names: ReadonlyMap<string, number>; pads: readonly ScriptPad[]; links: ReadonlySet<string>; kinds: ReadonlyMap<string, string>; own: ReadonlySet<string>;
  /** a store's line written into a scratchpad too (its index; -1: a new one): ScriptsView's, null while the code cannot
   *  be changed (debugging) */
  padStore: ((line: number, pad: number) => void) | null } = { names: new Map(), pads: [], links: new Set(), kinds: new Map(), own: new Set(), padStore: null };

/** a macro of the macro library as the Assembler's editor suggests it (spec 10.8): its name and kind, its call as the
 *  list shows it and as a snippet (its parameters places to type in), its description, its file, and what
 *  choosing it does to the project (it goes in macros.asm) */
export interface AsmLibMacro { name: string; how: 'macro' | 'pseudocommand' | 'function' | 'segment' | 'sfunction'; sig: string; snippet: string; description: string; in: string | null; note: string }

/** a name's value as the suggestions and the hover say it: an address in hex, a whole number that is none with the
 *  number too, and a number that is not whole (a .var's: `.var speed = 1.5`) as it is */
export const nameValue = (a: number): string => (Number.isInteger(a) ? `$${h4(a)}${a > 0xffff || a < 0 ? ` (${a})` : ''}` : String(a));

/** The Assembler's files (models of the `asm` scheme, spec 10.7): the names the program defines (its labels and
 *  constants, and Kick Assembler's .vars of the top level, as Mimir's check of it last found them) and what each is. */
export const asmContext: { names: ReadonlyMap<string, number>; kinds: ReadonlyMap<string, string>;
  /** says why a rename was not done (Monaco's standalone editor shows a rename's refusal nowhere) */
  notify: (msg: string) => void;
  /** the macro library's macros of the project's assembler (those the project defines itself left out), and a macro of
   *  them chosen in the suggestions: the project gets it (its macro file) */
  macros: readonly AsmLibMacro[]; useMacro: (name: string) => void;
  /** the Profile's heat in the code hidden (the link in a heated line's hover) */
  hideHeat: () => void;
  /** the instructions a line of a file assembled to in the last check, in order (their opcodes and cycles): the hover's */
  opsAt: (file: string, line: number) => readonly { op: number; cycles: Cycles }[];
  /** the zero page's bytes free for the program (asm-zp.ts), suggested where a name is given an address */
  zpFree: readonly ZpByte[];
  /** what most likely comes next at the caret is suggested (asmSuggest; Settings → General) */
  suggestNext: boolean;
  /** the script blocks of a file (spec 10.7): the line of each one's @script and how it stands; a lens over that line
   *  runs the block again, shows its dialog, or asks to delete it, its references shown first (the Assembler sets
   *  these, and says when the blocks have changed) */
  scriptBlocks: (file: string) => readonly { line: number; state: string; msg: string; series?: boolean }[];
  runScriptBlock: (file: string, line: number) => void;
  editScriptBlock: (file: string, line: number) => void;
  copyScriptBlock: (file: string, line: number) => void;
  libraryScriptBlock: (file: string, line: number) => void;
  deleteScriptBlock: (file: string, line: number) => void;
  /** the marked blocks of a file that are in no script block, the lines of their @block: a lens over each copies it or
   *  asks to delete it */
  markedBlocks: (file: string) => readonly number[];
  /** the marked blocks and the script blocks that can be moved in memory (music with no script, graphics): their lens has
   *  that too */
  movableBlocks: (file: string) => readonly number[];
  moveBlock: (file: string, line: number) => void;
  copyMarkedBlock: (file: string, line: number) => void;
  deleteMarkedBlock: (file: string, line: number) => void;
  scriptBlocksChanged: () => void } = { names: new Map(), kinds: new Map(), notify: () => { }, macros: [], useMacro: () => { }, hideHeat: () => { }, opsAt: () => [], zpFree: [], suggestNext: true, scriptBlocks: () => [], runScriptBlock: () => { }, editScriptBlock: () => { }, copyScriptBlock: () => { }, libraryScriptBlock: () => { }, deleteScriptBlock: () => { }, markedBlocks: () => [], movableBlocks: () => [], moveBlock: () => { }, copyMarkedBlock: () => { }, deleteMarkedBlock: () => { }, scriptBlocksChanged: () => { } };
/** the commands of a script block's lens */
const BLOCK_RUN_CMD = 'mimir.asm.scriptBlockRun', BLOCK_EDIT_CMD = 'mimir.asm.scriptBlockEdit', BLOCK_COPY_CMD = 'mimir.asm.scriptBlockCopy', BLOCK_LIBRARY_CMD = 'mimir.asm.scriptBlockLibrary', BLOCK_DELETE_CMD = 'mimir.asm.scriptBlockDelete';
/** and of a marked block's with no script */
const MARK_MOVE_CMD = 'mimir.asm.blockMove', MARK_COPY_CMD = 'mimir.asm.markedBlockCopy', MARK_DELETE_CMD = 'mimir.asm.markedBlockDelete';
/** how a script block stands, in the few words its lens has room for */
const BLOCK_SAID: Record<string, string> = { ok: 'as its script and inputs make it', new: 'not run yet', stale: 'its script or an input has changed: run it again', edited: 'its lines were changed by hand', unknown: 'the program does not assemble' };
/** and of a block whose scripts run in series */
const SERIES_SAID: Record<string, string> = { ok: 'as its scripts and their inputs make it', stale: 'a script or an input has changed: run it again' };

/** A name given an address on the line before the caret (Kick Assembler's `.label ptr = `, `.const`, `.var`; 64tass's
 *  `ptr = `, `ptr := `): where the value typed so far starts (a column, 1-based); null: none. */
function zpAssignAt(before: string, lang: ScriptLang): number | null {
  const m = (lang === '64tass' ? /^(\s*[A-Za-z_][\w.]*\s*(?:=|:=|\.var)\s*)\$?[0-9a-fA-F]*$/ : /^(\s*\.(?:label|const|var)\s+[A-Za-z_]\w*\s*=\s*)\$?[0-9a-fA-F]*$/).exec(before);
  return m ? m[1].length + 1 : null;
}

/** the zero page's free bytes as suggestions for a name's address: the free ones first, then the tape's and BASIC's,
 *  each with whom it is free from, and whether the byte after it is free too (a pointer's two bytes) */
function zpSuggestions(monaco: typeof Monaco, line: number, from: number, to: number): Monaco.languages.CompletionItem[] {
  const free = asmContext.zpFree, has = new Set(free.map(f => f.addr));
  const owner = { free: 'free', tape: 'free without tape and RS-232', basic: 'free without BASIC', kernal: 'the KERNAL\'s', cpu: 'the 6510\'s' } as const;
  return free.slice(0, 40).map((f, i) => {
    const a = `$${f.addr.toString(16).padStart(2, '0')}`, pair = f.addr < 0xff && has.has(f.addr + 1);
    return {
      label: a, kind: monaco.languages.CompletionItemKind.Constant, insertText: a, filterText: a, sortText: String(i).padStart(3, '0'),
      range: new monaco.Range(line, from, line, to),
      detail: `zero page, ${owner[f.owner]}${f.name ? ` (${f.name})` : ''}${pair ? ' · a pointer\'s two bytes' : ''}`,
      documentation: { value: `${f.desc[0].toUpperCase()}${f.desc.slice(1)}.${pair ? `  \n$${(f.addr + 1).toString(16).padStart(2, '0')} after it is free too: it can hold a pointer.` : ''}  \nThe program does not use it (the Zero page tab has the map).` },
    };
  });
}

/** The instruction a mnemonic in a source is (null: the word is none): in the Assembler the opcode its line assembled
 *  to, the k-th with that mnemonic as the word is the k-th on the line (a `.byte` line's first byte: the re-assembler
 *  writes an undocumented opcode so, with its mnemonic in the comment), unless the line was edited since into another
 *  mode; else the mode its operand is written in (`valueOf` the names known: zero page or absolute by them), else the
 *  mnemonic alone. */
function instructionAt(model: Monaco.editor.ITextModel, line: number, w: Monaco.editor.IWordAtPosition, lang: ScriptLang, valueOf: (n: string) => number | undefined): InstructionInfo | null {
  const ops = opcodesOf(w.word, lang);
  if (!ops.length) return null;
  const text = model.getLineContent(line);
  // (Kick Assembler's extension on a mnemonic: lda.abs)
  const ext = lang === 'kickass' ? /^\.\w+/.exec(text.slice(w.endColumn - 1))?.[0] ?? '' : '';
  const mode = operandMode(w.word + ext, text.slice(w.endColumn - 1 + ext.length), lang, valueOf);
  if (model.uri.scheme === 'asm') {
    const mn = ops[0].mn, done = asmContext.opsAt(model.uri.path.replace(/^\//, ''), line).filter(x => OPC[x.op].mn === mn);
    const k = (text.slice(0, w.startColumn - 1).match(new RegExp(`\\b${w.word}\\b`, 'gi')) ?? []).length;
    const x = done[Math.min(k, done.length - 1)];
    if (x && (!mode || modeShape(mode) === modeShape(OPC[x.op].mode))) return opcodeInfo(x.op, x.cycles);
  }
  return mnemonicInfo(w.word, lang, mode);
}

/** an instruction as the hover says it: its name and opcode, what it does, the flags it changes (each with how) and
 *  reads, its notes */
function instructionContents(word: string, i: InstructionInfo): Monaco.IMarkdownString[] {
  const head = `**${word.toLowerCase()}** — ${i.name}${i.also.length ? `, also called ${i.also.join(', ').toLowerCase()}` : ''}`;
  const at = i.op != null && i.mode && i.cycles ? `  \n\`$${i.op.toString(16).padStart(2, '0')}\` ${MODE_NAMES[i.mode]} · ${i.bytes} byte${i.bytes === 1 ? '' : 's'} · cycles ${cyclesWords(i.cycles, i.cyclesKnown)}` : '';
  const does = `${i.does[0].toUpperCase()}${i.does.slice(1)}.${i.formula ? `  \n\`${i.formula}\`` : ''}`;
  const detailed = i.flags.some(f => f.how);
  const flags = !i.flags.length ? '**Flags:** none change'
    : detailed ? `**Flags:** \`${flagStrip(i)}\`${i.flags.map(f => `  \n**${f.flag}** ${f.how}`).join('')}`
    : `**Flags:** ${i.flags.map(f => f.flag).join(' ')} \`${flagStrip(i)}\``;
  const reads = i.reads.length ? `  \n**Reads:** ${i.reads.join(' ')}` : '';
  const notes = [...i.notes, ...(i.unstable ? [`⚠ Unstable: ${i.unstable}.`] : [])];
  return [{ value: head + at }, { value: does }, { value: flags + reads }, ...(notes.length ? [{ value: notes.join('  \n') }] : [])];
}

/** the command a library macro chosen in the suggestions runs (asmContext.useMacro) */
export const USE_MACRO_CMD = 'mimir.codeLib.useMacro';

/**
 * The macro library's macros the Assembler's editor suggests where the cursor is: where an instruction goes the macros
 * (Kick Assembler's pseudo commands too) whose names start with what is typed (from two letters on, also a part after a
 * `_`), their call put in with its parameters to type; in 64tass after a `#` there the call without it. In an operand
 * the functions. Nothing in a comment or after an instruction's comma. `label` is what is matched, `insert` the snippet.
 */
export function asmMacroSuggestions(before: string, typed: string, macros: readonly AsmLibMacro[], lang: ScriptLang): { m: AsmLibMacro; label: string; insert: string }[] {
  const tass = lang === '64tass';
  if ((tass ? before.includes(';') : /\/\//.test(before)) || (tass ? TASS_AT_INDEX : AT_INDEX).test(before)) return [];
  const t = typed.toLowerCase();
  const fits = (n: string) => { const l = n.toLowerCase(); return (l.startsWith(t) && l !== t) || (t.length >= 2 && l.split('_').slice(1).some(p => p.startsWith(t))); };
  const call = (m: AsmLibMacro) => m.how === 'macro' || m.how === 'segment' || m.how === 'pseudocommand';
  const atStatement = tass ? TASS_AT_MNEMONIC : AT_MNEMONIC;
  // 64tass: `#` typed where an instruction goes, the call without it
  if (tass && before.endsWith('#') && atStatement.test(before.slice(0, -1))) return macros.filter(m => call(m) && fits(m.name)).map(m => ({ m, label: m.name, insert: m.snippet.replace(/^#/, '') }));
  if (!typed) return [];
  if (atStatement.test(before)) return macros.filter(m => call(m) && fits(m.name)).map(m => ({ m, label: m.name, insert: m.snippet }));
  // an operand: the functions (a name with a dot before it is a scope's, not one)
  if (/[\w.]$/.test(before)) return [];
  return macros.filter(m => !call(m) && fits(m.name)).map(m => ({ m, label: m.name, insert: m.snippet }));
}

/** the command a store's code actions run (scriptContext.padStore) */
export const PAD_STORE_CMD = 'mimir.script.padStore';

/** what a script's code may write besides names: Kick Assembler's directives and functions, and 64tass's */
const TASS_WORDS = ['.mark', '.name', '.note', '.junk', '.byte', '.word', '.text', '.null', '.fill', '.if', '.elsif', '.else', '.endif', '.warn', '.error', '.cerror', '.cwarn', '.enc', '.cpu', '.logical', '.here',
  '.block', '.bend', '.namespace', '.endnamespace', '.comment', '.endc', 'len', 'format', 'true', 'false'];
const SCRIPT_WORDS = ['.mark', '.name', '.note', '.junk', '.byte', '.word', '.text', '.fill', '.const', '.var', '.label', '.eval', '.for', '.while', '.if', 'else', '.print', '.error', '.encoding', '.align', '.pseudopc',
  'round', 'floor', 'ceil', 'abs', 'min', 'max', 'mod', 'pow', 'sqrt', 'sin', 'cos', 'tan', 'toRadians', 'toDegrees', 'toIntString', 'toHexString', 'toBinaryString', 'PI', 'true', 'false'];

/** the hardware's names (the include file's): they come after the program's own */
let HW: Set<string> | null = null;
const isHardware = (n: string) => (HW ??= new Set([...[...SYM.exact.values()].map(s => s.name), ...SYM.regions.map(r => r.name)])).has(n);

/** the start of a line up to where an instruction's mnemonic goes: nothing, or a label (`loop:`, `!:`) */
const AT_MNEMONIC = /^\s*(?:(?:![A-Za-z_]\w*|!|[A-Za-z_]\w*)\s*:\s*)?$/;
/** an instruction's operand after a comma: `,x` or `,y` (the index register), never a name */
const AT_INDEX = /^\s*(?:(?:![A-Za-z_]\w*|!|[A-Za-z_]\w*)\s*:\s*)?[A-Za-z]{3}(?:\.[A-Za-z]+)?\s+[^/]*,\s*$/;

/** the same for 64tass: a label first on the line, indented or not, with or without its colon (`loop`, `+`), then the
 *  mnemonic (a word that is a mnemonic itself is the instruction: its operand comes next) */
const TASS_AT_MNEMONIC = { test: (s: string) => { const m = /^\s*(?:([A-Za-z_]\w*)(:?)\s+|[+-]\s+)?$/.exec(s); return !!m && !(m[1] && !m[2] && TASS_ALL_MNEMONICS.has(m[1].toLowerCase())); } };
const TASS_AT_INDEX = /^\s*(?:(?:[A-Za-z_]\w*:?|[+-])\s+)?[A-Za-z]{3}\s+[^;]*,\s*$/;
/** a name's value in a suggestion's detail: its address, or the number a .var has that is not whole */
const nameDetail = (a: number): string => (Number.isInteger(a) ? `$${h4(a)}` : String(a));

export interface ScriptSuggestion { label: string; kind: 'link' | 'pad' | 'name' | 'hardware' | 'mnemonic' | 'word'; detail?: string }

/**
 * What a script's code may write where the cursor is. First on a line the mnemonics and directives that start with
 * what is typed; in an operand the names: the script's links first, then its scratchpads, the program's labels and
 * variables, the hardware's names and the functions, each that starts with what is typed or, from two letters on, has
 * a part (after a `_`) that does (`tab` finds my_table); with nothing typed (Ctrl+Space) all of them. After a name and
 * a dot the rest of the names that start so (`music.` → `.location`, `.init`, `.play`, `.size`). After an
 * instruction's comma nothing (the index register: `x` is not SID_POT_X), nor in a comment.
 */
export function scriptSuggestions(before: string, typed: string, names: ReadonlyMap<string, number>, pads: readonly Pick<ScriptPad, 'name'>[], more: { links?: ReadonlySet<string>; kinds?: ReadonlyMap<string, string>; lang?: ScriptLang } = {}): ScriptSuggestion[] {
  const tass = more.lang === '64tass', words = tass ? TASS_WORDS : SCRIPT_WORDS, atMnemonic = tass ? TASS_AT_MNEMONIC : AT_MNEMONIC;
  if ((tass ? before.includes(';') : /\/\//.test(before)) || (tass ? TASS_AT_INDEX : AT_INDEX).test(before)) return [];
  const dot = before.endsWith('.');
  const t = (dot ? '.' : '') + typed.toLowerCase();
  // a word that starts with what is typed and is more than it (a word typed in full needs no box)
  const starts = (s: string) => { const l = s.toLowerCase(); return l.startsWith(t) && l !== t; };
  // a part of a name after a `_` that starts with what is typed (two letters at least: `x` finds no SID_POT_X)
  const inPart = (s: string) => t.length >= 2 && /^[a-z_]/.test(t) && s.toLowerCase().split('_').slice(1).some(p => p.startsWith(t));
  // a directive where a mnemonic goes (not `music.init` or a number)
  if (dot && atMnemonic.test(before.slice(0, -1))) return words.filter(x => x[0] === '.' && starts(x)).map(label => ({ label, kind: 'word' as const }));
  // after a name and its dot the rest of the names that start with them (`music.` → `.location`)
  if (dot) {
    const head = /(?<![\w.$%!])([A-Za-z_]\w*)\.$/.exec(before)?.[1];
    if (!head) return [];
    return [...names].filter(([n]) => n.startsWith(`${head}.`) && starts(n.slice(head.length)))
      .map(([n, a]) => ({ label: n.slice(head.length), kind: 'name' as const, detail: `${nameDetail(a)} · ${more.kinds?.get(n) ?? 'label'}` }));
  }
  if (atMnemonic.test(before)) return typed ? [...new Set(OPC.filter(o => !o.ill).map(o => o.mn.toLowerCase()))].filter(starts).map(label => ({ label, kind: 'mnemonic' as const })) : [];
  const fits = (s: string) => !typed || starts(s) || inPart(s);
  const own = new Set(pads.flatMap(p => [p.name, `${p.name}_end`]));
  const out: ScriptSuggestion[] = [];
  for (const n of more.links ?? []) if (fits(n)) {
    const base = n.replace(/\+\d+$/, ''), a = names.get(base), off = n === base ? 0 : +n.slice(base.length + 1);
    out.push({ label: n, kind: 'link', detail: `${a != null ? `$${h4(a + off)} · ` : ''}linked${more.kinds?.get(base) ? ` · ${more.kinds.get(base)}` : ''}` });
  }
  for (const [n, a] of names) {
    if (more.links?.has(n) || !fits(n)) continue;
    const kind = own.has(n) ? 'pad' : isHardware(n) ? 'hardware' : 'name';
    out.push({ label: n, kind, detail: `${nameDetail(a)} · ${kind === 'pad' ? 'scratchpad' : kind === 'hardware' ? 'hardware' : more.kinds?.get(n) ?? 'label'}` });
  }
  for (const x of words) if (x[0] !== '.' && fits(x)) out.push({ label: x, kind: 'word' });
  return out;
}

/** what a JavaScript script is given (script-js.ts), as its editor suggests them: the text put in, and what it is */
export const JS_API: readonly { label: string; insert: string; detail: string }[] = [
  { label: 'mem', insert: 'mem', detail: 'the program\'s memory, with the scratchpads in it: a Uint8Array of 65536 bytes' },
  { label: 'addr', insert: 'addr("', detail: 'addr("name"): the address of a label, a variable or a scratchpad' },
  { label: 'pad', insert: 'pad("', detail: 'pad("pad1"): a scratchpad\'s bytes, a view of mem' },
  { label: 'cpu.call', insert: 'cpu.call("', detail: 'cpu.call("name", { a, x, y, c }): run the program\'s 6510 code until it returns; gives { a, x, y, p, c, z, n }' },
  { label: 'print', insert: 'print(', detail: 'print(...): a line under Last run' },
  { label: 'hex', insert: 'hex(', detail: 'hex(value, digits): "$1a2b"' },
  { label: 'word', insert: 'word(', detail: 'word(address): the 16-bit value there, low byte first' },
  { label: 'setWord', insert: 'setWord(', detail: 'setWord(address, value): a 16-bit value, low byte first' },
  { label: 'mark', insert: 'mark(', detail: 'mark(start, end, "text"): the bytes are of this type, as Mark as makes them' },
  { label: 'name', insert: 'name(', detail: 'name(address, "label"): the address gets this label' },
  { label: 'note', insert: 'note(', detail: 'note(address, "text"): the line at the address gets this comment' },
  { label: 'junk', insert: 'junk(', detail: 'junk(start, end): the bytes are junk, left out of everything' },
  { label: 'files', insert: 'files', detail: 'the program\'s files in memory: [{ start, end }], end the address after the last byte' },
  { label: 'disk', insert: 'disk', detail: 'the mounted disk, or null: disk.files, disk.read("NAME"), disk.sector(track, sector)' },
  { label: 'disks', insert: 'disks', detail: 'disk images made and changed: disks.create("d64" or "d81", { name, id }), disks.open(bytes), disks.mounted (a copy of the mounted disk); a disk\'s files, add("name", bytes), remove, rename, sector(t, s), validate(), save("name.d64") and mount()' },
  { label: 'debug', insert: 'debug', detail: 'a debugger: debug.start(address, a name or a check) gives a session that steps code in the script\'s memory, debug.c64() one in a whole C64 of the script\'s own (the raster, the screen, keys, joystick, disk and tape, and steps back: back(), backOver(), backOut()); a session is kept as it stands and set back to with takeSnapshot(name) and restoreSnapshot(which): step(), over(), out(), loop(), run(), runTo(), breakAt(address or file, line, { when, every }), watch(address), stopOnAccess(address), the registers (pc, a, x, y, sp, p, flags), line, calls(), stack(), code(), trace(), profile(), coverage(); debug.live is the app\'s debugger as it stood (the re-assembler\'s, or the Assembler\'s) with step(), continue(), runTo() … for it to do, and its snapshots (debug.live.snapshots, takeSnapshot(name), restoreSnapshot(which)); debug.breakpoints, setBreakpoints, addBreakpoint, addAccessStop, addWatch and debug.open({ go, machine, from, to }) are the app\'s own, done when the run has ended well' },
  { label: 'block', insert: 'block', detail: 'what a script block of an Assembler project\'s source gives the script and takes from it. The script declares it in comments: @in name: type = value and @out name: type (byte, sbyte, word, sword, bool, number, text, textsc, a series type[], type[8], type[input], word[] lohi, a record { x: byte, name: textsc[8] }; an output can be code: lines of source and bytes the block writes as assembler code; an input or output can be graphics: sprite, char, bitmap or screen, multicolor or hires after it, alone or a series sprite[frames], given as bytes or as rows of pixels, and written as a block of sprites, a charset, a bitmap or a screen). block.inputs.name is an input\'s value (the declaration\'s own when the script is run by itself: block.run says which), block.output("name", value) gives an output, checked against its type; the block writes the outputs into the source as tables' },
  { label: 'assembler', insert: 'assembler', detail: 'the Assembler: in an Assembler project its files (assembler.files, read, lines), changed in the script\'s copy and written when the run has ended well (write, insert, replaceLines, remove, rename, setMain), the program they make (assembler.check(): problems, names, lineAt, addrOf, cycles, export, release), patch(), names and refs, build() and run(); in any project assembler.assemble(text) assembles a source of the script\'s own' },
  { label: 'cartridges', insert: 'cartridges', detail: 'cartridge images made and changed: cartridges.create("normal", { name, size, data }) with the standard structures as templates (cartridges.layouts), cartridges.fromProgram(bytes), cartridges.open(bytes), cartridges.project (a copy of the project\'s cartridge); a cartridge\'s chips, add(bank, load, bytes), read, write, peek and poke by bank, setStart(cold), save("name.crt") and run()' },
  { label: 'tapes', insert: 'tapes', detail: 'tape images made and changed: tapes.create("tap" or "t64", { name }), tapes.open(bytes), tapes.mounted (a copy of the tape in the datasette); a tape\'s files, add("name", bytes, { load }), remove, rename, toT64(), toTap(), save("name.tap") and insert(); a TAP\'s pulses, pause() and cut()' },
  { label: 'scripts', insert: 'scripts', detail: 'the scripts: scripts.all, scripts.library and scripts.templates; scripts.call("name", { setting: value }) runs another JavaScript script\'s code here and gives what it returns (a library); scripts.add, scripts.edit and scripts.run are done when the run has ended' },
  { label: 'snapshot', insert: 'snapshot', detail: 'the VICE snapshot the project was opened from, or null: snapshot.cpu, port, ram, cia1, cia2, sid, vic (registers, colour RAM, sprites) and drive (its CPU, RAM, VIAs and head) as they were saved, read and set; snapshot.write() has the project keep it as changed' },
  { label: 'blocks', insert: 'blocks', detail: 'the program\'s blocks: blocks.all, blocks.at(address), blocks.mark(start, end, type, { fmt, row }), blocks.struct("name", ["x: byte", "name: text[8]"]) for records of fields, blocks.define("name", …) for a custom type, a block\'s bytes, records, format() and split()' },
  { label: 'library', insert: 'library', detail: 'the library of SIDs, sprites, charsets and bitmaps: library.items (and sids, sprites, chars, bitmaps), library.find("name"), an item\'s bytes, put(at) and asFile(), library.add(kind, bytes, { name })' },
  { label: 'sid', insert: 'sid', detail: 'SID music: sid.tunes (the program\'s music, each with sid(), player() and run()), sid.parse(file), sid.make(bytes, { load, init, play }), sid.run({ init, play }) frame by frame, sid.play(tune) in Mimir, VICE or DeepSID' },
  { label: 'build', insert: 'build', detail: 'building and running: build.last (the last build), build.verify(), build.run({ debugger }), build.start(prg) for a file of the script\'s own in the emulator' },
  { label: 'exporter', insert: 'exporter', detail: 'the export: exporter.files, exporter.read("name"), exporter.add("name", content), exporter.edit("name", text => …), exporter.remove("name"), exporter.write() to have it written' },
  { label: 'loader', insert: 'loader', detail: 'the loader of the mounted disk or tape, as its loader tab shows it, or null: loader.files, loader.groups, loader.find("name"), loader.load("name"), loader.script' },
  { label: 'loaders', insert: 'loaders', detail: 'the loaders of the mounted disk and the tape: a list (empty when Mimir knows none)' },
  { label: 'brokkr', insert: 'brokkr', detail: 'Brokkr, Mimir\'s cruncher: brokkr.pack(prg) for a file that unpacks itself, brokkr.crunch(bytes), brokkr.decrunch(stream), brokkr.mem(bytes, start)' },
  { label: 'sindri', insert: 'sindri', detail: 'Sindri, Mimir\'s C64 and unpacker: sindri.unpack(prg), sindri.c64(), sindri.disassemble(at), sindri.basic()' },
  { label: 'screen', insert: 'screen', detail: 'the script\'s C64 screen (Scripts → C64 screen): screen.print("HELLO"), screen.at(col, row), screen.color = "white", screen.poke(col, row, code); also in mem at $0400 (characters), $d800 (colours), $d020/$d021 (border, background)' },
  { label: 'gui', insert: 'gui', detail: 'windows of the script\'s own in Mimir: gui.window("Title") with buttons, fields, lists, tables, a hex view and a canvas (w.button("Go", () => …)); the run goes on until the windows are closed. Dialogs the script waits for: gui.alert, confirm, prompt, choose, form, openFile, saveFile, menu. Timers (gui.every), gui.toast, gui.progress, pictures of sprites, characters and bitmaps, and Mimir\'s own window (gui.app)' },
  { label: 'pictures', insert: 'pictures', detail: 'pictures of the C64\'s screen, as the camera of the C64 screen takes them: pictures.save(pic, "title.png") (or .kla, .ocp, .art, .dd, .bin, .prg, .asm), pictures.file(pic, format) for the bytes, pictures.bitmap(pic) the picture made a C64 bitmap, pictures.compare(a, b), pictures.crop, pictures.read(bytes) a paint program\'s file, pictures.draw(bitmap); a picture is what debug.live.picture(), a session\'s, a snapshot\'s or a sindri.c64() machine\'s picture() gives' },
  { label: 'save', insert: 'save(', detail: 'save("name.prg", bytes, load): a file the run made, listed under Last run (To the project…, Save…)' },
];

/** what a Python script has besides what a JavaScript script is given (core's script-py.ts) */
export const PY_API: readonly { label: string; insert: string; detail: string }[] = [
  { label: 'mimir', insert: 'mimir', detail: 'the module of everything Mimir gives a script (mimir.mem, mimir.addr …: the same as the names without it; import mimir works too), and mimir.hex(value, digits)' },
  { label: 'mimir.hex', insert: 'mimir.hex(', detail: 'mimir.hex(value, digits): "$1a2b" (hex alone is Python\'s own: "0x1a2b")' },
  { label: 'set_word', insert: 'set_word(', detail: 'set_word(address, value): a 16-bit value, low byte first (setWord, as Python writes it)' },
  { label: 'py', insert: 'py(', detail: 'py(value): a value of Mimir\'s as plain Python, all the way down: bytes, lists and dicts (a copy)' },
];

/**
 * What a JavaScript script's code may write where the cursor is: inside the quotes of addr("…"), cpu.call("…") and the
 * others that take an address, the program's names that start with what is typed (a scratchpad's inside pad("…"));
 * after a dot the properties and methods of the value before it (lib/jsmembers.ts); elsewhere what the script is
 * given (JS_API) that starts with what is typed. `source`: the script's code, where a name's value is looked up.
 */
export function jsSuggestions(before: string, typed: string, names: ReadonlyMap<string, number>, pads: readonly Pick<ScriptPad, 'name'>[], source = '', py = false): { label: string; insert: string; detail: string; kind: 'name' | 'pad' | 'api' | 'member' }[] {
  const starts = (s: string) => s.toLowerCase().startsWith(typed.toLowerCase()) && s.length > typed.length;
  if (/\bpad\(\s*["'][^"']*$/.test(before)) return pads.filter(p => starts(p.name)).map(p => ({ label: p.name, insert: p.name, detail: 'scratchpad', kind: 'pad' as const }));
  if (/\b(?:addr|call|word|setWord|set_word|mark|name|note|junk)\((?:[^()"']*,)?\s*["'][^"']*$/.test(before))
    return [...names].filter(([n]) => starts(n)).slice(0, 200).map(([n, a]) => ({ label: n, insert: n, detail: `$${h4(a)}`, kind: 'name' as const }));
  if (/["'][^"']*$/.test(before.replace(/"[^"]*"|'[^']*'/g, ''))) return [];
  // after a dot: what the value before it has (disk., cpu., mem., a call's result, one of disk.files …); nothing for a
  // value Mimir does not know
  if (before.endsWith('.')) {
    // (Python: Mimir's own module has what the script is given, and its hex)
    if (py && /(?:^|[^\w.])mimir\.$/.test(before)) return [...PY_API.filter(x => x.label.startsWith('mimir.')).map(x => ({ ...x, label: x.label.slice(6), insert: x.insert.slice(6) })), ...JS_API.filter(x => x.label !== 'hex' && !x.label.includes('.'))]
      .filter(x => x.label.toLowerCase().startsWith(typed.toLowerCase()) && x.label.length > typed.length).map(x => ({ ...x, kind: 'member' as const }));
    return (jsMembers(before.slice(0, -1), typed, source, py) ?? []).map(x => ({ ...x, kind: 'member' as const }));
  }
  if (!typed) return [];
  // (cpu.call is listed as cpu: its call comes after the dot)
  // (Python: hex is Python's own; Mimir's is mimir.hex)
  return [...(py ? JS_API.filter(x => x.label !== 'hex') : JS_API), ...(py ? PY_API.filter(x => !x.label.includes('.')) : [])].filter(x => starts(x.label.split('.')[0]))
    .map(x => (x.label.includes('.') ? { label: 'cpu', insert: 'cpu', detail: 'the 6510: cpu.call("name", { a, x, y }) runs the program\'s code', kind: 'api' as const } : { ...x, kind: 'api' as const }));
}

/** the name with a dot in it (`music.location`) that the character at `at` of a line is in, or null */
export function dottedNameAt(line: string, at: number): string | null {
  for (const m of line.matchAll(/(?<![\w$%!])[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+/g)) if (at >= m.index! && at < m.index! + m[0].length) return m[0];
  return null;
}

/** whether what comes at the end of `before` is an instruction's operand (`sta `, `loop: lda.zp `): a number or a name
 *  there is an address, not a count, a flag or a `.byte` */
export const atOperand = (before: string): boolean => operandMn(before) != null;

/** the mnemonic whose operand comes at the end of `before` (lowercase), or null */
export const operandMn = (before: string): string | null => {
  const m = /(?:^|[\s:])([A-Za-z]{3})(?:\.[A-Za-z]+)?\s+$/.exec(before);
  return m && OPC.some(o => o.mn.toLowerCase() === m[1].toLowerCase()) ? m[1].toLowerCase() : null;
};

/** A hardware address written at column `at` (0-based) of a line (hwInfoAt): an I/O register (the 6510's port, the
 *  VIC-II's, the SID's or a CIA's), a vector or a ROM routine, `$d011`, `$ffd2` or `53265` (not a number after `#`, `<`
 *  or `>`); `$00` and `$01` (`$0001`) only as an instruction's operand, CHRGET (`$73`) only as a jsr's or a jmp's.
 *  Where it is written; or null. */
export function hwNumberAt(line: string, at: number): { addr: number; start: number; end: number } | null {
  for (const m of line.matchAll(/(?<![\w$%#<>.])(?:\$([0-9a-fA-F]{4}|[0-9a-fA-F]{2})|(\d{5}))(?!\w)/g)) {
    if (at < m.index! || at >= m.index! + m[0].length) continue;
    const addr = m[1] ? parseInt(m[1], 16) : parseInt(m[2], 10);
    return hwInfoAt(addr, operandMn(line.slice(0, m.index!))) ? { addr, start: m.index!, end: m.index! + m[0].length } : null;
  }
  return null;
}

/** What the instruction on line `ln` and those before it say when column `at` (0-based) is in its operand (not indexed,
 *  indirect or a number after #): a store's load (storedLoad) and a call's registers and carry (callRegs); else nothing.
 *  `valueOf`: a name's value (the program's constants). */
export function hwContextAt(lines: (n: number) => string, ln: number, at: number, lang: ScriptLang, valueOf: (name: string) => number | undefined): HwContext {
  const text = lines(ln), code = lang === '64tass' ? text.replace(/;.*$/, '') : text.replace(/\/\/.*$/, '');
  const m = /\b([a-z]{3})(?:\.[a-z]+)?\s+([^\s,(#][^,]*?)\s*$/i.exec(code);
  if (!m || !OPC.some(o => o.mn.toLowerCase() === m[1].toLowerCase())) return {};
  const start = m.index + m[0].lastIndexOf(m[2]);
  if (at < start || at >= start + m[2].length) return {};
  const from = Math.max(1, ln - 40), src: string[] = [];
  for (let i = from; i <= ln; i++) src.push(lines(i));
  const { before, storeTarget } = asmPriorIns(src, ln - from + 1, lang, valueOf);
  return hwContext({ mn: m[1].toLowerCase(), before, target: storeTarget });
}

/** the hover's sections for a hardware address (hwMarkdown) */
const hwContents = (addr: number, ctx: HwContext) => hwMarkdown(hwInfo(addr)!, ctx).map(v => ({ value: v }));

export function registerProviders(monaco: typeof Monaco): void {
  // a script's code: what fits where the cursor is (scriptSuggestions); Tab takes one, Enter always ends the line
  // (a library macro chosen: the project gets it)
  monaco.editor.registerCommand(USE_MACRO_CMD, (_: unknown, name: string) => asmContext.useMacro(name));
  monaco.editor.registerCommand(HIDE_HEAT_CMD, () => asmContext.hideHeat());
  // a script block of an Assembler project's source (spec 10.7): over its first line, Run again, Edit…, Copy…, Add to library…, Delete… and how
  // it stands
  monaco.editor.registerCommand(BLOCK_RUN_CMD, (_: unknown, file: string, line: number) => asmContext.runScriptBlock(file, line));
  monaco.editor.registerCommand(BLOCK_EDIT_CMD, (_: unknown, file: string, line: number) => asmContext.editScriptBlock(file, line));
  monaco.editor.registerCommand(BLOCK_COPY_CMD, (_: unknown, file: string, line: number) => asmContext.copyScriptBlock(file, line));
  monaco.editor.registerCommand(BLOCK_LIBRARY_CMD, (_: unknown, file: string, line: number) => asmContext.libraryScriptBlock(file, line));
  monaco.editor.registerCommand(BLOCK_DELETE_CMD, (_: unknown, file: string, line: number) => asmContext.deleteScriptBlock(file, line));
  // (a marked block with no script: Copy… and Delete…)
  monaco.editor.registerCommand(MARK_MOVE_CMD, (_: unknown, file: string, line: number) => asmContext.moveBlock(file, line));
  monaco.editor.registerCommand(MARK_COPY_CMD, (_: unknown, file: string, line: number) => asmContext.copyMarkedBlock(file, line));
  monaco.editor.registerCommand(MARK_DELETE_CMD, (_: unknown, file: string, line: number) => asmContext.deleteMarkedBlock(file, line));
  const lenses = new monaco.Emitter<Monaco.languages.CodeLensProvider>();
  /** the lenses each file has: they stay while a picture is drawn in (lib/asmdrawing: one that came moved the picture) */
  const lensesNow = new WeakMap<Monaco.editor.ITextModel, Monaco.languages.CodeLens[]>();
  const lensProvider: Monaco.languages.CodeLensProvider = {
    onDidChange: lenses.event,
    provideCodeLenses(model) {
      if (model.uri.scheme !== 'asm') return { lenses: [], dispose() { } };
      if (asmDrawing.on) return { lenses: lensesNow.get(model) ?? [], dispose() { } };
      const file = model.uri.path.replace(/^\//, ''), n = model.getLineCount();
      const moveLens = (l: number, range: Monaco.IRange): Monaco.languages.CodeLens[] => (asmContext.movableBlocks(file).includes(l) ? [{ range, command: { id: MARK_MOVE_CMD, title: '⇄ Move…', tooltip: 'The block to another place in memory: a map shows what the program has where, and what is free', arguments: [file, l] } }] : []);
      const list: Monaco.languages.CodeLens[] = [...asmContext.markedBlocks(file).filter(l => l >= 1 && l <= n).flatMap(l => {
          const range = new monaco.Range(l, 1, l, 1);
          return [
            ...moveLens(l, range),
            { range, command: { id: MARK_COPY_CMD, title: '⧉ Copy…', tooltip: 'The same block once more right after this one: it asks for the copy\'s name', arguments: [file, l] } },
            { range, command: { id: MARK_DELETE_CMD, title: '✕ Delete…', tooltip: 'Take the block out of the source: what refers to it is shown first, and it asks', arguments: [file, l] } },
          ];
        }), ...asmContext.scriptBlocks(file).filter(b => b.line >= 1 && b.line <= n).flatMap(b => {
          const range = new monaco.Range(b.line, 1, b.line, 1), said = (b.series ? SERIES_SAID[b.state] : undefined) ?? BLOCK_SAID[b.state] ?? b.msg;
          return [
            { range, command: { id: BLOCK_RUN_CMD, title: b.state === 'new' ? '▶ Run' : '▶ Run again', tooltip: b.series ? 'Run the block\'s scripts one after the other with the inputs as the source has them now, and write its tables anew' : 'Run the block\'s script with the inputs as the source has them now, and write its tables anew', arguments: [file, b.line] } },
            { range, command: { id: BLOCK_EDIT_CMD, title: 'Edit…', tooltip: b.series ? 'The block\'s scripts, what each takes from the ones before it, and its outputs' : 'The block\'s script, its inputs and its outputs', arguments: [file, b.line] } },
            ...moveLens(b.line, range),
            { range, command: { id: BLOCK_COPY_CMD, title: '⧉ Copy…', tooltip: 'A new block right after this one with the same script and inputs: it asks for the copy\'s name', arguments: [file, b.line] } },
            { range, command: { id: BLOCK_LIBRARY_CMD, title: '+ Add to library…', tooltip: 'Keep what the block has written (its sprites, chars, bitmap, tables or colours) in the library, for every project', arguments: [file, b.line] } },
            { range, command: { id: BLOCK_DELETE_CMD, title: '✕ Delete…', tooltip: 'Take the block and the tables it wrote out of the source: what refers to them is shown first, and it asks', arguments: [file, b.line] } },
            { range, command: { id: BLOCK_EDIT_CMD, title: said.length > 90 ? `${said.slice(0, 88)}…` : said, tooltip: b.msg, arguments: [file, b.line] } },
          ];
        })];
      lensesNow.set(model, list);
      return { lenses: list, dispose() { } };
    },
  };
  asmContext.scriptBlocksChanged = () => lenses.fire(lensProvider);
  asmDrawing.onEnd(() => lenses.fire(lensProvider));
  for (const lang of [KICKASS, TASS64]) monaco.languages.registerCodeLensProvider(lang, lensProvider);
  // the suggestions' details (a library macro's description and what choosing it does, a name's address) open from the
  // start, not only after Ctrl+Space: Monaco keeps that in its storage, one for all its editors, so it is set once, by
  // the first editor's suggestion box (Ctrl+Space still closes them, and they stay closed then)
  let detailsOpen = false;
  monaco.editor.onDidCreateEditor(ed => {
    if (detailsOpen) return;
    // (an editor closed before then is not touched: its contributions cannot be made any more)
    let gone = false;
    const sub = ed.onDidDispose(() => { gone = true; });
    setTimeout(() => {
      sub.dispose();
      if (detailsOpen || gone) return;
      try {
        const c = ed.getContribution('editor.contrib.suggestController') as unknown as { widget?: { value?: { _isDetailsVisible?: () => boolean; _setDetailsVisible?: (on: boolean) => void } } } | null;
        const w = c?.widget?.value;
        if (w?._setDetailsVisible) { if (!w._isDetailsVisible?.()) w._setDetailsVisible(true); detailsOpen = true; }
      } catch { /* (another Monaco: the details open with Ctrl+Space as before) */ }
    }, 0);
  });
  for (const lang of [KICKASS, TASS64]) monaco.languages.registerCompletionItemProvider(lang, {
    // (`#`: a 64tass macro's call starts with it; `=`, a space and `$`: a name given an address, the zero page's free
    // bytes suggested)
    triggerCharacters: lang === TASS64 ? ['.', '#', '=', ' ', '$'] : ['.', '=', ' ', '$'],
    provideCompletionItems(model, pos, cx) {
      const asm = model.uri.scheme === 'asm';
      if (model.uri.scheme !== 'script' && !asm) return { suggestions: [] };
      const w = model.getWordUntilPosition(pos), line = model.getLineContent(pos.lineNumber);
      // a name given an address: the zero page's bytes free for the program (the Assembler's sources)
      const zpFrom = asm ? zpAssignAt(line.slice(0, pos.column - 1), lang === TASS64 ? '64tass' : 'kickass') : null;
      if (zpFrom != null && asmContext.zpFree.length) return { suggestions: zpSuggestions(monaco, pos.lineNumber, zpFrom, pos.column) };
      // (the characters that ask only for those, elsewhere nothing)
      if (cx.triggerCharacter === '=' || cx.triggerCharacter === ' ' || cx.triggerCharacter === '$') return { suggestions: [] };
      const before = line.slice(0, w.startColumn - 1), dot = before.endsWith('.');
      const range = new monaco.Range(pos.lineNumber, w.startColumn - (dot ? 1 : 0), pos.lineNumber, w.endColumn);
      const K = monaco.languages.CompletionItemKind;
      const kind = { link: K.Reference, pad: K.Struct, name: K.Variable, hardware: K.Constant, mnemonic: K.Keyword, word: K.Function } as const;
      const order = { link: '0', pad: '1', name: '2', hardware: '3', mnemonic: '4', word: '5' } as const;
      const ctx = asm ? { names: asmContext.names, pads: [], kinds: asmContext.kinds } : scriptContext;
      const l = lang === TASS64 ? '64tass' : 'kickass';
      // the macro library's macros (the Assembler's sources only): their calls, with what they are and do
      const lib = asm && !dot ? asmMacroSuggestions(before, w.word, asmContext.macros, l).map(({ m, label, insert }) => ({
        label, kind: m.how === 'function' || m.how === 'sfunction' ? K.Function : K.Module, insertText: insert, insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
        range: new monaco.Range(pos.lineNumber, w.startColumn, pos.lineNumber, w.endColumn), sortText: `35${label}`, filterText: label,
        detail: `${m.sig} — ${m.in ? `from ${m.in}, ` : ''}macro library`,
        // (its call is the details' first line: the detail)
        documentation: { value: `${m.description ? m.description.replace(/\n/g, '  \n') : '_No description._'}\n\n_${m.note}_` },
        command: { id: USE_MACRO_CMD, title: 'Use the library macro', arguments: [m.name] },
      })) : [];
      // (a `#` typed: only the macros, never every name for an immediate operand)
      if (cx.triggerCharacter === '#') return { suggestions: lib };
      const list: Monaco.languages.CompletionItem[] = [...scriptSuggestions(before, w.word, ctx.names, ctx.pads, { ...(asm ? { kinds: asmContext.kinds } : scriptContext), lang: l }).map(s => ({ label: s.label, kind: kind[s.kind], insertText: s.label, range, sortText: order[s.kind] + s.label, ...(s.detail ? { detail: s.detail } : {}) })), ...lib];
      // the label a branch most likely goes back to (asmSuggest), with its first letters typed: first in the list and
      // the one chosen, so that Tab takes it here as it takes the grey text (a label not checked yet is added)
      const next = asm && asmContext.suggestNext && w.word && !dot ? asmSuggest(model.getLinesContent(), pos.lineNumber, pos.column, l) : null;
      if (next?.kind === 'target' && next.from === w.startColumn) {
        const k = list.findIndex(s => s.label === next.text);
        const had = k >= 0 ? list.splice(k, 1)[0] : { label: next.text, kind: K.Variable, insertText: next.text, range };
        list.unshift({ ...had, sortText: ' ', preselect: true, detail: had.detail ? `${next.why} · ${had.detail}` : next.why });
      }
      return { suggestions: list };
    },
  });
  // what most likely comes next at the caret of an Assembler source (asmSuggest: a branch's target, a `$`, the other
  // half of an address, the next address of a row): grey text after the caret, which Tab takes
  for (const lang of [KICKASS, TASS64]) monaco.languages.registerInlineCompletionsProvider(lang, {
    provideInlineCompletions(model, pos) {
      if (model.uri.scheme !== 'asm' || !asmContext.suggestNext) return { items: [] };
      const s = asmSuggest(model.getLinesContent(), pos.lineNumber, pos.column, lang === TASS64 ? '64tass' : 'kickass');
      return { items: s ? [{ insertText: s.text, range: new monaco.Range(pos.lineNumber, s.from, pos.lineNumber, pos.column) }] : [] };
    },
    freeInlineCompletions() { },
  });
  // a script in JavaScript or Python: what it is given, and the program's names inside addr("…")
  for (const lang of ['javascript', 'python']) monaco.languages.registerCompletionItemProvider(lang, {
    triggerCharacters: ['.', '"'],
    provideCompletionItems(model, pos) {
      if (model.uri.scheme !== 'script') return { suggestions: [] };
      const w = model.getWordUntilPosition(pos), before = model.getLineContent(pos.lineNumber).slice(0, w.startColumn - 1);
      const range = new monaco.Range(pos.lineNumber, w.startColumn, pos.lineNumber, w.endColumn);
      const K = monaco.languages.CompletionItemKind, kind = { name: K.Variable, pad: K.Struct, api: K.Function } as const;
      return { suggestions: jsSuggestions(before, w.word, scriptContext.names, scriptContext.pads, model.getValue(), lang === 'python').map((s, i) => ({ label: s.label, kind: s.kind === 'member' ? (s.insert.endsWith('(') ? K.Method : K.Property) : kind[s.kind], insertText: s.insert, detail: s.detail, sortText: String(i).padStart(3, '0'), range })) };
    },
  });
  // (the hover and go-to-definition serve both assemblers' sources: Kick Assembler's and 64tass's, spec 11.8)
  for (const lang of [KICKASS, TASS64]) monaco.languages.registerHoverProvider(lang, {
    provideHover(model, pos) {
      // a hardware address (spec 14.3): an I/O register (the 6510's port, the VIC-II's, the SID's or a CIA's) and what
      // each of its bits controls, a vector, a ROM routine and what it is called with; on a store's operand what it
      // writes, on a call's the registers it is made with (not in the drive code: the 1541 has its own I/O and ROM)
      const lang: ScriptLang = model.getLanguageId() === TASS64 ? '64tass' : 'kickass';
      const ownNames = model.uri.scheme === 'asm' ? asmContext.names : model.uri.scheme === 'script' ? scriptContext.names : null;
      const hwCtx = () => hwContextAt(n => model.getLineContent(n), pos.lineNumber, pos.column - 1, lang, n => ownNames?.get(n));
      const hwNum = model.uri.scheme === 'drive' ? null : hwNumberAt(model.getLineContent(pos.lineNumber), pos.column - 1);
      if (hwNum) return { range: new monaco.Range(pos.lineNumber, hwNum.start + 1, pos.lineNumber, hwNum.end + 1), contents: hwContents(hwNum.addr, hwCtx()) };
      const w = model.getWordAtPosition(pos); if (!w) return null;
      const name = w.word;
      // in a script: a name with a dot in it, as a whole (`music.location`: LoadSid's music)
      if (model.uri.scheme === 'script') {
        // a name of the script's own (a label, a constant, a .var): what it is and the line that gives it, and for one
        // that is no label what the hardware has at its address, as for a constant of an Assembler project
        const o = scriptContext.own.has(name) ? scriptContext.names.get(name) : undefined;
        if (o != null) {
          const kind = scriptContext.kinds.get(name) ?? 'a name of the script';
          const more = kind.startsWith('a .var') ? '  \nthe value it has as the assembly ends' : '';
          const lineText = model.getLineContent(pos.lineNumber);
          const io = !kind.startsWith('a label') && Number.isInteger(o) && hwInfoAt(o, o < 0x100 ? operandMn(lineText.slice(0, w.startColumn - 1)) : '') ? hwContents(o, hwCtx()) : [];
          return { contents: [{ value: `**${name}** — ${nameValue(o)}  \n${kind}${more}` }, ...io] };
        }
        const d = dottedNameAt(model.getLineContent(pos.lineNumber), pos.column - 1), a = d != null ? scriptContext.names.get(d) : undefined;
        if (d != null && a != null) return { contents: [{ value: `**${d}** — $${h4(a)}` }, { value: scriptContext.kinds.get(d) ?? 'a name of the program' }] };
      }
      // in the Assembler: a name the program defines (dotted ones whole: a label in a scope)
      if (model.uri.scheme === 'asm') {
        const d = dottedNameAt(model.getLineContent(pos.lineNumber), pos.column - 1) ?? name, a = asmContext.names.get(d) ?? asmContext.names.get(name);
        if (a != null) {
          const kind = asmContext.kinds.get(asmContext.names.has(d) ? d : name) ?? 'a label of the program';
          // (a constant at a hardware address is one; a label of the program's code there is code under the I/O area or
          // the program's own; a constant 0 or 1 is the 6510's port only as an instruction's operand, not a count or a flag,
          // and one of $73 CHRGET only as a jsr's or a jmp's)
          const lineText = model.getLineContent(pos.lineNumber);
          const io = !kind.startsWith('a label') && hwInfoAt(a, a < 0x100 ? operandMn(lineText.slice(0, w.startColumn - 1)) : '') ? hwContents(a, hwCtx()) : [];
          // (a .var has the value the assembly ended with: one that is given another value on the way is said so)
          const more = kind.startsWith('a .var') ? '  \nthe value it has as the assembly ends' : '';
          return { contents: [{ value: `**${asmContext.names.has(d) ? d : name}** — ${nameValue(a)}  \n${kind}${more}` }, ...io] };
        }
      }
      // a script's scratchpad
      const pad = model.uri.scheme === 'script' ? scriptContext.pads.find(p => p.name === name || `${p.name}_end` === name) : undefined;
      if (pad) return { contents: [{ value: `**${name}** — $${h4(name === pad.name ? pad.start : pad.start + pad.size)}` }, { value: `scratchpad ${pad.name}: $${h4(pad.start)}-$${h4(pad.start + pad.size - 1)}, ${pad.size} bytes${name === pad.name ? '' : ' (the address after it)'}` }] };
      // the drive code (its own model): the 1541's registers, and none of the listing's labels
      const drive = model.uri.scheme === 'drive';
      const via = drive ? driveSymbol(name) : null;
      if (via) return { contents: [{ value: `**${name}** — $${h4(via.addr)}` }, { value: `1541 VIA · ${via.desc}` }] };
      const sym = drive ? undefined : [...SYM.exact.values()].find(s => s.name === name);
      const region = drive ? undefined : SYM.regions.find(r => r.name === name);
      if (sym && hwInfo(sym.addr)) return { contents: hwContents(sym.addr, hwCtx()) };
      if (sym) return { contents: [{ value: `**${name}** — $${h4(sym.addr)}` }, { value: `${sym.cat} · ${sym.desc}` }] };
      if (region) return { contents: [{ value: `**${name}** — $${h4(region.start)}` }, { value: `${region.cat} · ${region.desc}` }] };
      const { R, A } = monacoContext;
      // (the names the source has: with a view offset the listing's differ, spec 10.4)
      if (R && A && !drive && model.uri.scheme !== 'asm') for (const [a, l] of R.fileLabels ?? R.labels) if (l.name === name) {
        const xs = A.xrefs.get(a) || [];
        const b = findBlock(A.blocks, a);
        return { contents: [{ value: `**${name}** — $${h4(a)}` }, { value: `${b ? kindInfo(b.type).label : 'label'} · ${xs.length} reference${xs.length === 1 ? '' : 's'}${l.user ? ' · renamed by you' : ''}` }] };
      }
      // in a script: any name its code may use (a zero-page variable, or a label before the source tab was opened)
      const known = model.uri.scheme === 'script' ? scriptContext.names.get(name) : undefined;
      if (known != null) return { contents: [{ value: `**${name}** — $${h4(known)}` }, { value: 'a name of the program' }] };
      // an instruction (spec 7.2): what it does, each flag it changes and how, the flags it reads; as the opcode the line
      // assembled to (the Assembler's last check, as the re-assembler's listing has the byte) with its mode, bytes and
      // cycles, else as the mode its operand is written in (an undocumented one also in a `.byte` line's comment; an
      // `lax` is never the unstable `lax #` unless written so); 64tass's names too (isb is ISC, asr ALR, sbx AXS …)
      // (the operand's names: the program's, the source tab's labels, the hardware's)
      const valueOf = (n: string) => ownNames?.get(n)
        ?? (R && !drive && model.uri.scheme !== 'asm' ? [...(R.fileLabels ?? R.labels)].find(([, l]) => l.name === n)?.[0] : undefined)
        ?? (drive ? undefined : [...SYM.exact.values()].find(s => s.name === n)?.addr);
      const ins = instructionAt(model, pos.lineNumber, w, lang, valueOf);
      if (ins) return { contents: instructionContents(name, ins) };
      return null;
    },
  });
  // a script's store (sta $ff40,x) written into a scratchpad too: the light bulb on its line, a click or Ctrl+. gives a
  // scratchpad of the script's or a new one, and the line that writes into it goes in after it (ScriptsView)
  monaco.editor.registerCommand(PAD_STORE_CMD, (_: unknown, line: number, pad: number) => scriptContext.padStore?.(line, pad));
  for (const lang of [KICKASS, TASS64]) monaco.languages.registerCodeActionProvider(lang, {
    provideCodeActions(model, range) {
      const none = { actions: [], dispose() { } };
      if (model.uri.scheme !== 'script' || !scriptContext.padStore) return none;
      const pads = scriptContext.pads, st = padStoreAt(model.getLinesContent(), range.startLineNumber, pads, lang === TASS64 ? '64tass' : 'kickass');
      if (!st || 'why' in st) return none;
      const done = new Set(st.into.map(i => i.pad));
      const act = (title: string, pad: number) => ({ title, kind: 'quickfix', isPreferred: false, command: { id: PAD_STORE_CMD, title, arguments: [st.line, pad] } });
      return {
        actions: [
          ...pads.flatMap((p, i) => done.has(p.name) ? [] : [act(`Also write into ${p.name}: ${padStoreLine(st, p.name).trim()}`, i)]),
          act(`Also write into a new scratchpad: ${padStoreLine(st, padName(pads)).trim()}`, -1),
        ],
        dispose() { },
      };
    },
  }, { providedCodeActionKinds: ['quickfix'] });
  // the Assembler's likely mistakes (asm-lint.ts): a value read as an address gets its #; any of them can be marked as
  // meant with @ok in the line's comment, which leaves the line alone from then on
  for (const lang of [KICKASS, TASS64]) monaco.languages.registerCodeActionProvider(lang, {
    provideCodeActions(model, _range, ctx) {
      const none = { actions: [], dispose() { } };
      if (model.uri.scheme !== 'asm') return none;
      const actions: Monaco.languages.CodeAction[] = [];
      for (const mk of ctx.markers.filter(x => x.source === LINT_SOURCE)) {
        const line = mk.startLineNumber, text = model.getLineContent(line), code = typeof mk.code === 'string' ? mk.code : mk.code?.value;
        if (code === 'immediate') actions.push({
          title: 'Put # before the value: read the value itself, not the byte at that address', kind: 'quickfix', diagnostics: [mk], isPreferred: true,
          edit: { edits: [{ resource: model.uri, versionId: model.getVersionId(), textEdit: { range: new monaco.Range(line, mk.startColumn, line, mk.startColumn), text: '#' } }] },
        });
        // (after the comment the line has, else a comment of the language's own)
        const c = lang === TASS64 ? ';' : '//', has = lang === TASS64 ? text.includes(';') : text.includes('//');
        const end = model.getLineMaxColumn(line), add = has ? ' @ok' : `${/\s$/.test(text) || !text ? '' : ' '}${c} @ok`;
        actions.push({
          title: 'It is meant: mark the line // @ok', kind: 'quickfix', diagnostics: [mk],
          edit: { edits: [{ resource: model.uri, versionId: model.getVersionId(), textEdit: { range: new monaco.Range(line, end, line, end), text: add } }] },
        });
      }
      return { actions, dispose() { } };
    },
  }, { providedCodeActionKinds: ['quickfix'] });
  // the Assembler's names (spec 10.7): where one is written in any of the folder's sources, its rename in all of them,
  // and the names a file defines
  // (`asmx:` the files the sources import from outside the folder, read only: found, never renamed in)
  const ownOrOutside = (m: Monaco.editor.ITextModel) => m.uri.scheme === 'asm' || m.uri.scheme === 'asmx';
  const asmModels = (outsideToo = false) => monaco.editor.getModels().filter(m => (m.uri.scheme === 'asm' || (outsideToo && m.uri.scheme === 'asmx')) && (m.getLanguageId() === KICKASS || m.getLanguageId() === TASS64));
  const langOf = (m: Monaco.editor.ITextModel) => (m.getLanguageId() === TASS64 ? '64tass' as const : 'kickass' as const);
  /** the name the position is on (a name of the code: not in a comment, a string or a number) */
  const nameAt = (model: Monaco.editor.ITextModel, pos: Monaco.Position) => asmNames(model.getLineContent(pos.lineNumber), langOf(model))
    .find(n => pos.column >= n.col && pos.column <= n.col + n.name.length) ?? null;
  const refsOf = (name: string, outsideToo = false) => asmModels(outsideToo).flatMap(m => asmNameRefs(m.getValue(), langOf(m), name).map(r => ({ m, r })));
  for (const lang of [KICKASS, TASS64]) monaco.languages.registerReferenceProvider(lang, {
    provideReferences(model, pos, ctx) {
      if (!ownOrOutside(model)) return null;
      const n = nameAt(model, pos); if (!n) return null;
      return refsOf(n.name, true).filter(x => ctx.includeDeclaration || !x.r.def).map(({ m, r }) => ({ uri: m.uri, range: new monaco.Range(r.line, r.col, r.line, r.col + r.name.length) }));
    },
  });
  for (const lang of [KICKASS, TASS64]) monaco.languages.registerRenameProvider(lang, {
    resolveRenameLocation(model, pos) {
      const here = new monaco.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column);
      if (model.uri.scheme === 'asmx') return { range: here, text: '', rejectReason: 'This file is outside the project\'s folder and read only: names are renamed in the project\'s own sources' };
      if (model.uri.scheme !== 'asm') return { range: here, text: '', rejectReason: 'Names are renamed in the Assembler\'s sources (a script uses the program\'s names)' };
      const n = nameAt(model, pos);
      if (!n) return { range: here, text: '', rejectReason: 'Not a name of the code' };
      const range = new monaco.Range(pos.lineNumber, n.col, pos.lineNumber, n.col + n.name.length);
      if (!refsOf(n.name).some(x => x.r.def)) return { range, text: n.name, rejectReason: `${n.name} is not defined in the project's sources: a name of the assembler's, or of a file outside the folder` };
      return { range, text: n.name };
    },
    provideRenameEdits(model, pos, to) {
      const n = nameAt(model, pos); if (!n) return { edits: [], rejectReason: 'Not a name of the code' };
      const problem = asmRenameProblem(to, x => asmContext.names.has(x) || refsOf(x).length > 0);
      if (problem) { asmContext.notify(`${n.name} was not renamed: ${problem}`); return { edits: [], rejectReason: problem }; }
      return { edits: refsOf(n.name).map(({ m, r }) => ({ resource: m.uri, versionId: m.getVersionId(), textEdit: { range: new monaco.Range(r.line, r.col, r.line, r.col + r.name.length), text: to } })) };
    },
  });
  for (const lang of [KICKASS, TASS64]) monaco.languages.registerDocumentSymbolProvider(lang, {
    provideDocumentSymbols(model) {
      if (!ownOrOutside(model)) return [];
      const K = monaco.languages.SymbolKind;
      return asmNames(model.getValue(), langOf(model)).filter(n => n.def).map(n => {
        const range = new monaco.Range(n.line, n.col, n.line, n.col + n.name.length), a = asmContext.names.get(n.name);
        return { name: n.name, detail: a != null ? nameDetail(a) : '', kind: n.how === 'value' ? K.Constant : n.how === 'macro' ? K.Function : K.Field, tags: [], range, selectionRange: range };
      });
    },
  });
  for (const lang of [KICKASS, TASS64]) monaco.languages.registerDefinitionProvider(lang, {
    provideDefinition(model, pos) {
      const w = model.getWordAtPosition(pos); if (!w) return null;
      // `name:`; in 64tass the name first on its line, indented too (`loop lda #1`, `  x = 5`, `name .macro`), that is
      // not a mnemonic or a call, as asmNames finds it
      const word = w.word.replace(/[^\w]/g, '');
      // the Assembler's (spec 10.7): also in the folder's other sources and the files imported from outside it, the
      // file shown first (Kick Assembler's labels may be indented there, constants are `.label`, `.const` or `.var`
      // lines, and macros, functions and pseudo commands are named after their directive)
      const asm = ownOrOutside(model);
      const kick = new RegExp(asm ? `^\\s*(?:${word}:|\\.(?:label|const|var)\\s+${word}\\s*=|\\.(?:macro|function|pseudocommand)\\s+${word}\\b)` : `^${word}:`, 'm');
      const defIn = (x: Monaco.editor.ITextModel): Monaco.IPosition | null => {
        if (lang === TASS64) { const n = asmNames(x.getValue(), '64tass').find(a => a.def && a.name === word); return n ? { lineNumber: n.line, column: n.col } : null; }
        const m = kick.exec(x.getValue());
        return m ? x.getPositionAt(m.index + m[0].indexOf(word)) : null;
      };
      for (const x of asm ? [model, ...monaco.editor.getModels().filter(o => o !== model && ownOrOutside(o))] : [model]) {
        const p = defIn(x); if (!p) continue;
        return { uri: x.uri, range: new monaco.Range(p.lineNumber, p.column, p.lineNumber, p.column + word.length) };
      }
      return null;
    },
  });
}
