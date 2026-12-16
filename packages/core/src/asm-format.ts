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
 * - the directives that define (`.const`, `.var`, `.label`, `.macro`, `* =`, `#import` …) are at the label column
 *   outside every block, the others with the code (`rules.directives`);
 * - instructions in lower case (both assemblers refuse them in capitals: 64tass as Mimir runs it, with -C), hex
 *   digits in one case, the values of a `.byte` row with or without a space after each comma.
 *
 * What is not a line of code is left as it is: the lines of a block comment, a line the reader does not know (a
 * statement that goes on from the line above, say). Strings and comments are never changed.
 * ===================================================================== */
import type { ScriptLang } from './types';
import { OPC, TASS_NAMES } from './cpu/opcodes';
import { langIs } from './code-lang';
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

export const DEFAULT_ASM_FORMAT: AsmFormatRules = { code: 8, label: 'keep', operand: 0, comment: 40, commentLine: 'keep', directives: 'split', nest: 4, mnemonics: 'lower', hex: 'keep', lists: 'keep', tabs: false, tabSize: 8 };

/** rules as saved, made whole: what is missing or not a rule's value is the default's */
export function asmFormatRules(saved: unknown): AsmFormatRules {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>, d = DEFAULT_ASM_FORMAT;
  const num = (k: keyof AsmFormatRules, lo: number, hi: number) => { const v = s[k]; return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : d[k] as number; };
  const one = <T extends string>(k: keyof AsmFormatRules, of: readonly T[]) => (of.includes(s[k] as T) ? s[k] as T : d[k] as T);
  return {
    code: num('code', 1, 40), label: one('label', ['keep', 'own', 'fit']), operand: num('operand', 0, 24), comment: num('comment', 0, 120),
    commentLine: one('commentLine', ['keep', 'code', 'label']), directives: one('directives', ['split', 'code', 'keep']), nest: num('nest', 0, 16),
    mnemonics: one('mnemonics', ['keep', 'lower']), hex: one('hex', ['keep', 'lower', 'upper']), lists: one('lists', ['keep', 'tight', 'space']),
    tabs: s.tabs === true, tabSize: num('tabSize', 1, 16),
  };
}

/** a line that changes: line `line` (from 1) becomes `text` (two lines where a label gets a line of its own) */
export interface AsmFormatChange { line: number; text: string[] }
export interface AsmFormatted {
  changes: AsmFormatChange[];
  /** the white space line `indentAt` starts with by the rules (an empty line: up to the code column); null: not asked
   *  for, or the line is one that is left as it is */
  indent: string | null;
}

const MN = new Set(OPC.map(o => o.mn.toLowerCase()));
/** 64tass's instructions of the 6502 with its undocumented ones (a source with a `.cpu` line: every processor's) */
const TASS_MN = new Set([...MN, ...Object.values(TASS_NAMES).map(m => m.toLowerCase())]);

/** Kick Assembler's directives that write a row of values */
const KICK_DATA = new Set(['byte', 'by', 'word', 'wo', 'dword', 'dw', 'text', 'te', 'fill', 'fillword', 'lohifill', 'import']);
/** Kick Assembler's directives that define, or say something of the whole source: at the label column outside every block */
const KICK_DEF = new Set(['const', 'var', 'label', 'enum', 'macro', 'function', 'pseudocommand', 'namespace', 'filenamespace', 'segment', 'segmentdef', 'segmentout', 'file', 'disk',
  'importonce', 'encoding', 'cpu', 'plugin', 'pc', 'struct', 'define', 'memblock', 'modify', 'filemodify', 'zp', 'assert', 'asserterror', 'print', 'printnow', 'eval', 'error', 'errorif']);
const TASS_DATA = new Set(['byte', 'char', 'word', 'sint', 'addr', 'rta', 'long', 'lint', 'dword', 'dint', 'text', 'null', 'shift', 'shiftl', 'ptext', 'fill', 'binary']);
/** 64tass's directives that start a block, end one, and those between a block's parts */
const TASS_OPEN = new Set(['proc', 'block', 'macro', 'segment', 'function', 'struct', 'union', 'if', 'ifne', 'ifeq', 'ifpl', 'ifmi', 'for', 'bfor', 'rept', 'brept', 'while', 'bwhile',
  'switch', 'logical', 'virtual', 'weak', 'namespace', 'page', 'section', 'encode', 'with', 'comment']);
const TASS_CLOSE = new Set(['pend', 'endproc', 'bend', 'endblock', 'endm', 'endmacro', 'endsegment', 'endf', 'endfunction', 'ends', 'endstruct', 'endu', 'endunion', 'fi', 'endif',
  'next', 'endfor', 'endrept', 'endwhile', 'endswitch', 'here', 'endlogical', 'endv', 'endvirtual', 'endweak', 'endn', 'endnamespace', 'endp', 'endpage', 'send', 'endsection',
  'endencode', 'endwith', 'endc', 'endcomment']);
const TASS_MID = new Set(['else', 'elsif', 'elif', 'case', 'default']);

/** where the string that starts at `i` ends (the index after it), -1: no string starts there */
function stringEnd(s: string, i: number, tass: boolean): number {
  const c = s[i];
  if (c === '"' || (tass && c === '\'')) {
    // (Kick Assembler: `\` escapes only in a string with @ before it; 64tass: a quote doubled is the quote, which
    // reads as one string after another)
    const esc = !tass && s[i - 1] === '@';
    let j = i + 1;
    while (j < s.length && s[j] !== c) j += esc && s[j] === '\\' ? 2 : 1;
    return Math.min(s.length, j + 1);
  }
  if (!tass && c === '\'' && s[i + 2] === '\'') return i + 3;
  return -1;
}

/** `f` on what of `s` is not in a string */
function mapPlain(s: string, tass: boolean, f: (plain: string) => string): string {
  let out = '', from = 0, i = 0;
  while (i < s.length) {
    const end = stringEnd(s, i, tass);
    if (end < 0) { i++; continue; }
    out += f(s.slice(from, i)) + s.slice(i, end);
    from = i = end;
  }
  return out + f(s.slice(from));
}

/** a line cut into its code and its comment */
interface Cut {
  /** the code, without the white space around it */
  code: string;
  /** the white space the line starts with, and that between the code and the comment */
  lead: string; gap: string;
  comment: string;
  /** a block comment is left open at the line's end */
  open: boolean;
  /** code after a block comment's end: the line is left as it is */
  odd: boolean;
}

function cutLine(raw: string, tass: boolean): Cut {
  let k = raw.length, open = false, odd = false;
  for (let i = 0; i < raw.length; i++) {
    const end = stringEnd(raw, i, tass);
    if (end >= 0) { i = end - 1; continue; }
    const c = raw[i];
    if (tass ? c === ';' : c === '/' && raw[i + 1] === '/') { k = i; break; }
    if (!tass && c === '/' && raw[i + 1] === '*') {
      const e = raw.indexOf('*/', i + 2);
      if (e < 0) open = true; else if (raw.slice(e + 2).trim()) odd = true;
      k = i; break;
    }
  }
  const before = raw.slice(0, k), code = before.trim();
  return { code, lead: /^\s*/.exec(before)![0], gap: code ? /\s*$/.exec(before)![0] : '', comment: raw.slice(k).replace(/\s+$/, ''), open, odd };
}

type Kind = 'none' | 'ins' | 'data' | 'def' | 'flow' | 'call' | 'pre' | 'star' | 'assign' | 'open' | 'close' | 'other';
/** a line's code as it is read */
interface Parsed {
  labels: string[];
  kind: Kind;
  /** the instruction or the directive, and what comes after it */
  head: string; rest: string;
  /** the white space between them as typed; none: `lda#0`, `.for(` */
  sep: string;
  /** a directive's name, in lower case */
  dir: string;
  /** the statement as written, for the kinds laid out as they are */
  stmt: string;
}

const KICK_LABEL = /^(![A-Za-z_]\w*|!|@?[A-Za-z_]\w*)\s*:(?![:=])\s*/;
const INS = /^([A-Za-z]{3})(\.[A-Za-z0-9]+)?(?=$|\s|[#$%])/;
const DIRECTIVE = /^\.([A-Za-z_]\w*)/;

/** the head of a statement and what follows it */
const headRest = (stmt: string, head: string) => { const after = stmt.slice(head.length); return { head, rest: after.trim(), sep: /^\s*/.exec(after)![0] }; };

function parseKick(code: string): Parsed {
  const labels: string[] = [];
  let s = code, m: RegExpExecArray | null;
  while ((m = KICK_LABEL.exec(s))) { labels.push(`${m[1]}:`); s = s.slice(m[0].length); }
  const p: Parsed = { labels, kind: 'none', head: '', rest: '', sep: '', dir: '', stmt: s };
  if (!s) return p;
  if (s[0] === '}') return { ...p, kind: 'close' };
  if (s === '{') return { ...p, kind: 'open' };
  if (s[0] === '#') return { ...p, kind: 'pre' };
  if (/^\*\s*=/.test(s)) return { ...p, kind: 'star' };
  if ((m = DIRECTIVE.exec(s))) {
    const dir = m[1].toLowerCase();
    const kind: Kind = dir === 'import' && /^\.import\s+source\b/i.test(s) ? 'def' : KICK_DATA.has(dir) ? 'data' : KICK_DEF.has(dir) ? 'def' : 'flow';
    return { ...p, kind, dir, ...headRest(s, m[0]) };
  }
  if ((m = INS.exec(s)) && MN.has(m[1].toLowerCase())) return { ...p, kind: 'ins', ...headRest(s, m[0]) };
  if (/^:?[A-Za-z_]\w*/.test(s)) return { ...p, kind: /^:?BasicUpstart2?\b/.test(s) ? 'def' : 'call' };
  return { ...p, kind: 'other' };
}

function parseTass(code: string, mn: ReadonlySet<string>, macros: ReadonlySet<string>): Parsed {
  const labels: string[] = [];
  let s = code;
  const lm = /^(?:([A-Za-z_]\w*)(:?)|([+-]))(?=\s|$)/.exec(s);
  if (lm) {
    const after = s.slice(lm[0].length).trim(), next = /^([A-Za-z]{3})(?=\s|$)/.exec(after)?.[1].toLowerCase();
    // (a word without its colon is a label when it is no instruction and no macro, and an instruction, a directive or
    // nothing follows it: else it is a name given a value, or a line that is not known)
    if (lm[3] || lm[2] || (!mn.has(lm[1].toLowerCase()) && (/^\.[A-Za-z_]/.test(after) || (!macros.has(lm[1]) && (!after || (next != null && mn.has(next))))))) {
      labels.push(lm[3] ?? lm[1] + lm[2]); s = after;
    }
  }
  const p: Parsed = { labels, kind: 'none', head: '', rest: '', sep: '', dir: '', stmt: s };
  if (!s) return p;
  let m: RegExpExecArray | null;
  if (/^\*\s*=/.test(s)) return { ...p, kind: 'star' };
  if ((m = DIRECTIVE.exec(s))) {
    const dir = m[1].toLowerCase();
    return { ...p, kind: TASS_DATA.has(dir) ? 'data' : TASS_OPEN.has(dir) ? 'open' : TASS_CLOSE.has(dir) || TASS_MID.has(dir) ? 'close' : 'flow', dir, ...headRest(s, m[0]) };
  }
  if ((m = INS.exec(s)) && mn.has(m[1].toLowerCase())) return { ...p, kind: 'ins', ...headRest(s, m[0]) };
  if (s[0] === '#' || macros.has(/^[A-Za-z_]\w*/.exec(s)?.[0] ?? '')) return { ...p, kind: 'call' };
  if (/^[A-Za-z_][\w.]*\s*[:?+\-*/%&|^.<>x]{0,3}=(?!=)/.test(s)) return { ...p, kind: 'assign' };
  return { ...p, kind: 'other' };
}

/** a block that is open: the column the line that ends it is at, and the label column of what is in it */
interface Block { close: number; base: number }

/**
 * The lines of a source laid out by the rules: the changes of the lines `from`..`to` (from 1; all of them when not
 * given), and with `indentAt` the white space that line starts with by the rules. The lines above are read for the
 * blocks they open, as they would be laid out themselves.
 */
export function asmFormat(lines: readonly string[], rules: AsmFormatRules, lang: ScriptLang, o: { from?: number; to?: number; indentAt?: number } = {}): AsmFormatted {
  const tass = langIs(lang) === '64tass';
  const from = o.from ?? 1, to = Math.min(o.to ?? lines.length, lines.length), last = Math.min(lines.length, Math.max(to, o.indentAt ?? 0));
  const ts = Math.max(1, rules.tabSize);
  /** the column after `s`, which starts at column `at` */
  const width = (s: string, at = 0) => { let c = at; for (const ch of s) c = ch === '\t' ? (Math.floor(c / ts) + 1) * ts : c + 1; return c; };
  /** white space from column `a` to column `b` */
  const pad = (a: number, b: number) => {
    if (b <= a) return '';
    let out = '';
    if (rules.tabs) for (let stop = (Math.floor(a / ts) + 1) * ts; stop <= b; stop += ts) { out += '\t'; a = stop; }
    return out + ' '.repeat(b - a);
  };
  const hex = (s: string) => (rules.hex === 'keep' ? s : mapPlain(s, tass, t => t.replace(/\$[0-9A-Fa-f]+\b/g, h => (rules.hex === 'upper' ? h.toUpperCase() : h.toLowerCase()))));
  const list = (s: string) => (rules.lists === 'keep' ? s : mapPlain(s, tass, t => t.replace(/\s*,\s*/g, rules.lists === 'space' ? ', ' : ',')).replace(/\s+$/, ''));

  let mn: ReadonlySet<string> = MN;
  const macros = new Set<string>();
  if (tass) {
    mn = lines.some(l => /^\s*(?:[A-Za-z_]\w*:?\s+)?\.cpu\b/.test(l)) ? TASS_ALL_MNEMONICS : TASS_MN;
    for (const l of lines) { const m = /^\s*([A-Za-z_]\w*)\s+\.(?:macro|segment|function|sfunction)\b/.exec(l); if (m) macros.add(m[1]); }
  }

  const stack: Block[] = [];
  /** in a block comment (Kick Assembler's, 64tass's .comment) */
  let inComment = false;
  const changes: AsmFormatChange[] = [];
  let indent: string | null = null;

  for (let i = 0; i < last; i++) {
    const raw = lines[i].replace(/\r$/, ''), n = i + 1;
    const give = (out: string[] | null, lead: string | null) => {
      if (n === o.indentAt) indent = lead;
      if (out && n >= from && n <= to && (out.length !== 1 || out[0] !== raw)) changes.push({ line: n, text: out });
    };
    if (inComment) {
      if (tass) { if (/^\s*\.(?:endc|endcomment)\b/.test(raw)) inComment = false; else { give(null, null); continue; } }
      else {
        const e = raw.indexOf('*/');
        if (e >= 0) { inComment = false; const c = cutLine(raw.slice(e + 2), tass); if (c.open) inComment = true; }
        give(null, null); continue;
      }
    }
    const cut = cutLine(raw, tass);
    if (cut.open) inComment = true;
    const top = stack[stack.length - 1], L = top?.base ?? 0, C = L + rules.code;
    if (cut.odd) { give(null, null); continue; }
    if (!cut.code) {
      // an empty line, or a comment alone
      if (!cut.comment) { give([''], pad(0, C)); continue; }
      const lead = rules.commentLine === 'keep' ? cut.lead : pad(0, rules.commentLine === 'code' ? C : L);
      give([lead + cut.comment], lead); continue;
    }
    const p = tass ? parseTass(cut.code, mn, macros) : parseKick(cut.code);
    if (p.kind === 'other') { give([raw.replace(/\s+$/, '')], cut.lead); continue; }
    if (tass && p.kind === 'open' && p.dir === 'comment') inComment = true;

    // ---- the column the statement starts at ----
    const directive = p.kind === 'data' || p.kind === 'def' || p.kind === 'flow' || p.kind === 'pre' || p.kind === 'star' || (tass && (p.kind === 'open' || p.kind === 'close'));
    const asTyped = directive && rules.directives === 'keep';
    let col = C, ends: Block | undefined;
    if (p.kind === 'close') {
      // (the line that ends a block, or is between its parts: where the line that opened it is)
      const mid = tass && TASS_MID.has(p.dir);
      ends = mid ? top : stack.pop();
      col = ends?.close ?? (tass ? C : 0);
    } else if (p.kind === 'open' && !tass) col = L;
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

    // ---- the blocks this line opens and ends ----
    if (tass) {
      if (p.kind === 'open') stack.push({ close: col, base: L + rules.nest });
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
      const inner: Block = p.kind === 'close' ? { close: col, base: ends?.base ?? 0 } : { close: col, base: col <= L ? L : L + rules.nest };
      for (; opens > 0; opens--) stack.push(inner);
    }
  }
  return { changes, indent };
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
