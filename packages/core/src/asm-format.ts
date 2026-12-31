/* =====================================================================
 * Format assist (spec 10.7): an Assembler source's lines laid out by rules the user sets, so that code can be typed
 * straight on and each line falls into place as it is left (Return), or a whole file at once.
 *
 * A line is read as its labels, its statement and its comment, nothing is assembled:
 *
 * - labels start at the label column, the code (instructions, a macro's call, data) at the code column, `rules.code`
 *   columns after it; a label with code after it stays on the code's line, gets a line of its own, or only when it
 *   does not end before the code column (`rules.label`);
 * - the operand follows the instruction after one space, or starts a set number of columns after it
 *   (`rules.operand`); a comment after code starts at the comment column (`rules.comment`), one space after code
 *   that reaches it;
 * - what is inside a block is indented `rules.nest` more: Kick Assembler's `{ }` (a block opened by a line at the
 *   label column, `.macro Name() {` or `irq: {`, has its code at the code column as it is), 64tass's `.proc` …
 *   `.pend`, `.if` … `.fi`, `.macro` … `.endm` and the others;
 * - with `rules.loops`, the code in a loop, from its label to before the jump back that ends it (asm-flow.ts), stands one
 *   such step further in; its labels and the jump stay where they are;
 * - the directives that define (`.const`, `.var`, `.label`, `.macro`, `* =`, `#import` …) are at the label column
 *   outside every block, the others with the code (`rules.directives`);
 * - instructions in lower case (both assemblers refuse them in capitals: 64tass as Mimir runs it, with -C), hex
 *   digits in one case, the values of a `.byte` row with or without a space after each comma.
 *
 * What is not a line of code is left as it is: the lines of a block comment, a line the reader does not know (a
 * statement that goes on from the line above, say). Strings and comments are never changed.
 * ===================================================================== */
import type { ScriptLang } from './types';
import { langIs } from './code-lang';
import { asmFlow, asmInLoop, type AsmFlow } from './asm-flow';
import { cutLine, lineReader, mapPlain, parseKick, parseTass, TASS_MID } from './asm-line';
import { TASS_ALL_MNEMONICS } from './verify/tass-cpu';

/** the rules a source is laid out by */
export interface AsmFormatRules {
  /** the column (from 0) instructions start at, counted from the label column */
  code: number;
  /** a label with code after it: as typed (on the code's line), on a line of its own, or on the code's line only
   *  when it ends before the code column */
  label: 'keep' | 'own' | 'fit';
  /** the operand starts this many columns after the instruction's start (0: one space after it) */
  operand: number;
  /** the column a comment after code starts at (0: as typed) */
  comment: number;
  /** a comment alone on its line: as typed, at the code column, at the label column */
  commentLine: 'keep' | 'code' | 'label';
  /** the directives: those that define at the label column and the rest with the code, all with the code, or as typed */
  directives: 'split' | 'code' | 'keep';
  /** the columns more for what is inside a block */
  nest: number;
  /** the code in a loop, between its label and the jump back to it, one step (`asmLoopStep`) further in */
  loops: boolean;
  /** instructions as typed or in lower case */
  mnemonics: 'keep' | 'lower';
  /** hex digits as typed, in lower case or in capitals */
  hex: 'keep' | 'lower' | 'upper';
  /** the values of a row of data: as typed, no space after a comma, one space after it */
  lists: 'keep' | 'tight' | 'space';
  /** the columns are reached with tab characters (of `tabSize` columns) instead of spaces */
  tabs: boolean;
  tabSize: number;
}

export const DEFAULT_ASM_FORMAT: AsmFormatRules = { code: 8, label: 'keep', operand: 0, comment: 40, commentLine: 'keep', directives: 'split', nest: 4, loops: false, mnemonics: 'lower', hex: 'keep', lists: 'keep', tabs: false, tabSize: 8 };

/** rules as saved, made whole: what is missing or not a rule's value is the default's */
export function asmFormatRules(saved: unknown): AsmFormatRules {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>, d = DEFAULT_ASM_FORMAT;
  const num = (k: keyof AsmFormatRules, lo: number, hi: number) => { const v = s[k]; return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : d[k] as number; };
  const one = <T extends string>(k: keyof AsmFormatRules, of: readonly T[]) => (of.includes(s[k] as T) ? s[k] as T : d[k] as T);
  return {
    code: num('code', 1, 40), label: one('label', ['keep', 'own', 'fit']), operand: num('operand', 0, 24), comment: num('comment', 0, 120),
    commentLine: one('commentLine', ['keep', 'code', 'label']), directives: one('directives', ['split', 'code', 'keep']), nest: num('nest', 0, 16), loops: s.loops === true,
    mnemonics: one('mnemonics', ['keep', 'lower']), hex: one('hex', ['keep', 'lower', 'upper']), lists: one('lists', ['keep', 'tight', 'space']),
    tabs: s.tabs === true, tabSize: num('tabSize', 1, 16),
  };
}

/** how much further in the code of a loop stands: a block's step, or four columns when blocks have none */
export const asmLoopStep = (rules: AsmFormatRules): number => rules.nest || 4;

/** a line that changes: line `line` (from 1) becomes `text` (two lines where a label gets a line of its own) */
export interface AsmFormatChange { line: number; text: string[] }
export interface AsmFormatted {
  changes: AsmFormatChange[];
  /** the white space line `indentAt` starts with by the rules (an empty line: up to the code column); null: not asked
   *  for, or the line is one that is left as it is */
  indent: string | null;
}

/** how columns are counted and reached by the rules' tabs: the column after `s`, which starts at column `at`, and the
 *  white space from column `a` to column `b` */
export function asmColumns(rules: Pick<AsmFormatRules, 'tabs' | 'tabSize'>): { width(s: string, at?: number): number; pad(a: number, b: number): string } {
  const ts = Math.max(1, rules.tabSize);
  return {
    width: (s, at = 0) => { let c = at; for (const ch of s) c = ch === '\t' ? (Math.floor(c / ts) + 1) * ts : c + 1; return c; },
    pad: (a, b) => {
      if (b <= a) return '';
      let out = '';
      if (rules.tabs) for (let stop = (Math.floor(a / ts) + 1) * ts; stop <= b; stop += ts) { out += '\t'; a = stop; }
      return out + ' '.repeat(b - a);
    },
  };
}

/** a block that is open: the column the line that ends it is at, and the label column of what is in it */
interface Block { close: number; base: number }

/**
 * The lines of a source laid out by the rules: the changes of the lines `from`..`to` (from 1; all of them when not
 * given), and with `indentAt` the white space that line starts with by the rules. The lines above are read for the
 * blocks they open, as they would be laid out themselves. `flow`: the source's, when it is read already.
 */
export function asmFormat(lines: readonly string[], rules: AsmFormatRules, lang: ScriptLang, o: { from?: number; to?: number; indentAt?: number; flow?: AsmFlow } = {}): AsmFormatted {
  const tass = langIs(lang) === '64tass';
  const from = o.from ?? 1, to = Math.min(o.to ?? lines.length, lines.length), last = Math.min(lines.length, Math.max(to, o.indentAt ?? 0));
  const { width, pad } = asmColumns(rules);
  const hex = (s: string) => (rules.hex === 'keep' ? s : mapPlain(s, tass, t => t.replace(/\$[0-9A-Fa-f]+\b/g, h => (rules.hex === 'upper' ? h.toUpperCase() : h.toLowerCase()))));
  const list = (s: string) => (rules.lists === 'keep' ? s : mapPlain(s, tass, t => t.replace(/\s*,\s*/g, rules.lists === 'space' ? ', ' : ',')).replace(/\s+$/, ''));

  const read = lineReader(lines, lang);
  /** the columns more for the code of a line in the loops of its own block (a block in a loop takes them on) */
  let flow: AsmFlow | null = o.flow ?? (rules.loops ? asmFlow(lines, lang) : null);
  const depth = rules.loops ? flow?.depth : undefined, step = asmLoopStep(rules);
  // A comment alone on its line, as typed, goes along with the code of a loop it stands over: when it is at that code's
  // column, and the code goes in (or, without `loops`, out again by whole steps).
  interface Code { n: number; at: number; col: number }
  let over: { n: number; raw: string; at: number; comment: string }[] = [], above: Code | null = null;
  const along = (code: Code | null) => {
    if (!over.length) return;
    const goes = !!code && code.at !== code.col && (!!depth || (code.at > code.col && (code.at - code.col) % step === 0)) && asmInLoop(flow ??= asmFlow(lines, lang), code.n);
    for (const c of over) {
      const lead = goes && c.at === code.at ? pad(0, code.col) : /^\s*/.exec(c.raw)![0];
      if (c.n === o.indentAt) indent = lead;
      if (c.n >= from && c.n <= to && lead + c.comment !== c.raw) changes.push({ line: c.n, text: [lead + c.comment] });
    }
    over = [];
  };

  const stack: Block[] = [];
  const changes: AsmFormatChange[] = [];
  let indent: string | null = null;

  // (on past the last line asked for while a comment there waits for the code under it)
  for (let i = 0; i < last || (over.length > 0 && i < lines.length); i++) {
    const raw = lines[i].replace(/\r$/, ''), n = i + 1;
    const give = (out: string[] | null, lead: string | null) => {
      if (n === o.indentAt) indent = lead;
      if (out && n >= from && n <= to && (out.length !== 1 || out[0] !== raw)) changes.push({ line: n, text: out });
    };
    const line = read(raw);
    if (!line) { give(null, null); continue; }
    const cut = line.cut, p = line.code;
    const top = stack[stack.length - 1], L = top?.base ?? 0, loop = depth ? depth[i] * step : 0, C = L + rules.code + loop;
    if (!p) {
      // an empty line, or a comment alone
      if (!cut.comment) { give([''], pad(0, C)); continue; }
      if (rules.commentLine === 'keep' && !cut.open && width(cut.lead) > L) { over.push({ n, raw, at: width(cut.lead), comment: cut.comment }); continue; }
      const lead = rules.commentLine === 'keep' ? cut.lead : pad(0, rules.commentLine === 'code' ? C : L);
      give([lead + cut.comment], lead); continue;
    }
    if (p.kind === 'other') { give([raw.replace(/\s+$/, '')], cut.lead); continue; }

    // ---- the column the statement starts at ----
    const directive = p.kind === 'data' || p.kind === 'def' || p.kind === 'flow' || p.kind === 'pre' || p.kind === 'star' || (tass && (p.kind === 'open' || p.kind === 'close'));
    const asTyped = directive && rules.directives === 'keep';
    let col = C, ends: Block | undefined;
    if (p.kind === 'close') {
      // (the line that ends a block, or is between its parts: where the line that opened it is)
      const mid = tass && TASS_MID.has(p.dir);
      ends = mid ? top : stack.pop();
      col = ends?.close ?? (tass ? C : 0);
    } else if (p.kind === 'open' && !tass) col = p.labels.length ? L : L + loop;
    else if (p.kind === 'pre') col = 0;
    else if (p.kind === 'assign') col = L;
    else if ((p.kind === 'def' || (p.kind === 'star' && !tass)) && rules.directives === 'split' && !stack.length && !p.labels.length) col = L;

    // ---- the statement ----
    const ins = (at: number, typed: boolean) => {
      const head = p.kind === 'ins' && rules.mnemonics === 'lower' ? p.head.toLowerCase() : p.head;
      if (!p.rest) return head;
      const rest = p.kind === 'data' ? list(hex(p.rest)) : hex(p.rest);
      const field = (p.kind === 'ins' || p.kind === 'data') && rules.operand > 0;
      const gap = typed ? p.sep : field ? pad(at + head.length, at + rules.operand) || ' ' : !p.sep && p.kind !== 'ins' && p.kind !== 'data' ? '' : ' ';
      return head + gap + rest;
    };
    const stmtAt = (at: number, typed = false) => (p.kind === 'none' ? '' : p.head ? ins(at, typed) : hex(p.stmt));

    let out: string[];
    const labelText = p.labels.join(' ');
    if (asTyped) {
      // (a directive as typed: where it is, only its values by the rules)
      const body = cut.lead + cut.code, before = body.slice(0, body.length - p.stmt.length);
      col = width(before);
      out = [before + stmtAt(col, true)];
    } else if (!labelText) out = [pad(0, col) + stmtAt(col)];
    else if (p.kind === 'none') out = [pad(0, L) + labelText];
    else {
      const lab = pad(0, L) + labelText, at = width(lab);
      const can = p.kind === 'ins' || p.kind === 'data' || (p.kind === 'call' && !tass);
      if (can && (rules.label === 'own' || (rules.label === 'fit' && at + 1 > col))) out = [lab, pad(0, col) + stmtAt(col)];
      else if (p.kind === 'open' && !tass) out = [`${lab} ${p.stmt}`];
      else { const start = at < col ? col : at + 1; out = [lab + (at < col ? pad(at, col) : ' ') + stmtAt(start)]; col = start; }
    }
    // ---- the comment ----
    if (cut.comment) {
      const k = out.length - 1, at = width(out[k]);
      out[k] += (rules.comment > 0 ? (at < rules.comment ? pad(at, rules.comment) : ' ') : cut.gap || ' ') + cut.comment;
    }
    give(out, /^\s*/.exec(out[0])![0]);
    // (the comments over this line, or, when it ends the block they are in, under the code before them)
    if (p.kind === 'close') { along(above); above = null; }
    else if (p.kind !== 'none') { above = { n, at: width(cut.code.slice(0, cut.code.length - p.stmt.length), width(cut.lead)), col }; along(above); }

    // ---- the blocks this line opens and ends ----
    if (tass) {
      if (p.kind === 'open') { stack.push({ close: col, base: L + rules.nest + loop }); above = null; }
    } else {
      // (the } a line starts with has ended its block above)
      let opens = 0, first = p.kind === 'close';
      mapPlain(cut.code, tass, t => {
        for (const ch of t) {
          if (ch === '{') opens++;
          else if (ch === '}') { if (first) first = false; else if (opens) opens--; else stack.pop(); }
        }
        return t;
      });
      // (a block opened by a line at the label column has its code at the code column as it is; one opened in the code
      // is indented more; `} else {` goes on as the block it ends)
      const inner: Block = p.kind === 'close' ? { close: col, base: ends?.base ?? 0 } : { close: col, base: (col <= L + (p.kind === 'open' ? loop : 0) ? L : L + rules.nest) + loop };
      if (opens > 0) above = null;
      for (; opens > 0; opens--) stack.push(inner);
    }
  }
  along(above);
  return { changes: changes.sort((a, b) => a.line - b.line), indent };
}

/** the whole text of a source laid out by the rules (its line ends kept) */
export function asmFormatText(text: string, rules: AsmFormatRules, lang: ScriptLang): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n', lines = text.split(/\r?\n/);
  const { changes } = asmFormat(lines, rules, lang);
  for (let k = changes.length - 1; k >= 0; k--) lines.splice(changes[k].line - 1, 1, ...changes[k].text);
  return lines.join(eol);
}

/** a line of a source cut where its statement is: what comes before it (the white space the line starts with and its
 *  labels, as written), the statement, and what comes after it (the white space before its comment, the comment) */
export interface AsmLineStatement { lead: string; stmt: string; tail: string }

/**
 * A line of a source cut where its statement is, so that the statement can be written over and its labels and comment
 * kept (the drive's code written over in its source, spec 10.7). `macros`: 64tass's macros the source defines (a word
 * alone on a line is a label unless it is one). Null: a line that has a block comment in it or open at its end.
 */
export function asmLineStatement(raw: string, lang: ScriptLang, macros: ReadonlySet<string> = new Set()): AsmLineStatement | null {
  const tass = langIs(lang) === '64tass', line = raw.replace(/\r$/, '');
  const c = cutLine(line, tass);
  if (c.open || c.odd || (!tass && /\/\*/.test(c.comment))) return null;
  const p = tass ? parseTass(c.code, TASS_ALL_MNEMONICS, macros) : parseKick(c.code);
  const start = c.lead.length + c.code.length - p.stmt.length;
  return { lead: line.slice(0, start), stmt: p.stmt, tail: line.slice(c.lead.length + c.code.length) };
}
