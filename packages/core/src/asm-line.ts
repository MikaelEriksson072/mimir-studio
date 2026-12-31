/* =====================================================================
 * A line of an Assembler source as it is read without assembling it (spec 10.7): cut into its code and its comment, and
 * the code into its labels, its statement's kind, its instruction or directive and what follows it. Format assist lays
 * the lines out by it (asm-format.ts) and the jumps between them are found by it (asm-flow.ts), so that both read a
 * source alike.
 * ===================================================================== */
import type { ScriptLang } from './types';
import { langIs } from './code-lang';
import { OPC, TASS_NAMES } from './cpu/opcodes';
import { TASS_ALL_MNEMONICS } from './verify/tass-cpu';

export const MN = new Set(OPC.map(o => o.mn.toLowerCase()));
/** 64tass's instructions of the 6502 with its undocumented ones (a source with a `.cpu` line: every processor's) */
const TASS_MN = new Set([...MN, ...Object.values(TASS_NAMES).map(m => m.toLowerCase())]);

/** Kick Assembler's directives that write a row of values */
const KICK_DATA = new Set(['byte', 'by', 'word', 'wo', 'dword', 'dw', 'text', 'te', 'fill', 'fillword', 'lohifill', 'import']);
/** Kick Assembler's directives that define, or say something of the whole source: at the label column outside every block */
const KICK_DEF = new Set(['const', 'var', 'label', 'enum', 'macro', 'function', 'pseudocommand', 'namespace', 'filenamespace', 'segment', 'segmentdef', 'segmentout', 'file', 'disk',
  'importonce', 'encoding', 'cpu', 'plugin', 'pc', 'struct', 'define', 'memblock', 'modify', 'filemodify', 'zp', 'assert', 'asserterror', 'print', 'printnow', 'eval', 'error', 'errorif']);
const TASS_DATA = new Set(['byte', 'char', 'word', 'sint', 'addr', 'rta', 'long', 'lint', 'dword', 'dint', 'text', 'null', 'shift', 'shiftl', 'ptext', 'fill', 'binary']);
/** 64tass's directives that start a block, end one, and those between a block's parts */
export const TASS_OPEN = new Set(['proc', 'block', 'macro', 'segment', 'function', 'struct', 'union', 'if', 'ifne', 'ifeq', 'ifpl', 'ifmi', 'for', 'bfor', 'rept', 'brept', 'while', 'bwhile',
  'switch', 'logical', 'virtual', 'weak', 'namespace', 'page', 'section', 'encode', 'with', 'comment']);
export const TASS_CLOSE = new Set(['pend', 'endproc', 'bend', 'endblock', 'endm', 'endmacro', 'endsegment', 'endf', 'endfunction', 'ends', 'endstruct', 'endu', 'endunion', 'fi', 'endif',
  'next', 'endfor', 'endrept', 'endwhile', 'endswitch', 'here', 'endlogical', 'endv', 'endvirtual', 'endweak', 'endn', 'endnamespace', 'endp', 'endpage', 'send', 'endsection',
  'endencode', 'endwith', 'endc', 'endcomment']);
export const TASS_MID = new Set(['else', 'elsif', 'elif', 'case', 'default']);

/** where the string that starts at `i` ends (the index after it), -1: no string starts there */
export function stringEnd(s: string, i: number, tass: boolean): number {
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
export function mapPlain(s: string, tass: boolean, f: (plain: string) => string): string {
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
export interface Cut {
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

export function cutLine(raw: string, tass: boolean): Cut {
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
export interface Parsed {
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

export const KICK_LABEL = /^(![A-Za-z_]\w*|!|@?[A-Za-z_]\w*)\s*:(?![:=])\s*/;
const INS = /^([A-Za-z]{3})(\.[A-Za-z0-9]+)?(?=$|\s|[#$%])/;
const DIRECTIVE = /^\.([A-Za-z_]\w*)/;

/** the head of a statement and what follows it */
const headRest = (stmt: string, head: string) => { const after = stmt.slice(head.length); return { head, rest: after.trim(), sep: /^\s*/.exec(after)![0] }; };

export function parseKick(code: string): Parsed {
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

export function parseTass(code: string, mn: ReadonlySet<string>, macros: ReadonlySet<string>): Parsed {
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

/** what a 64tass source's lines are read with: the instructions it can use (with a `.cpu` line every processor's), and
 *  the macros it defines (a word alone on a line is a label unless it is one of them) */
export function tassWords(lines: readonly string[]): { mn: ReadonlySet<string>; macros: ReadonlySet<string> } {
  const macros = new Set<string>();
  for (const l of lines) { const m = /^\s*([A-Za-z_]\w*)\s+\.(?:macro|segment|function|sfunction)\b/.exec(l); if (m) macros.add(m[1]); }
  return { mn: lines.some(l => /^\s*(?:[A-Za-z_]\w*:?\s+)?\.cpu\b/.test(l)) ? TASS_ALL_MNEMONICS : TASS_MN, macros };
}

/** a line read: cut into code and comment, and its code (null: it has none) */
export interface LineRead { cut: Cut; code: Parsed | null }

/** Reads the lines of a source, one after the other from the first: what each is. Null: a line that is left as it is
 *  (inside a block comment, or with code after one). */
export function lineReader(lines: readonly string[], lang: ScriptLang): (raw: string) => LineRead | null {
  const tass = langIs(lang) === '64tass', words = tass ? tassWords(lines) : null;
  /** in a block comment (Kick Assembler's, 64tass's .comment) */
  let inComment = false;
  return raw => {
    if (inComment) {
      if (tass) { if (/^\s*\.(?:endc|endcomment)\b/.test(raw)) inComment = false; else return null; }
      else {
        const e = raw.indexOf('*/');
        if (e >= 0) { inComment = false; if (cutLine(raw.slice(e + 2), tass).open) inComment = true; }
        return null;
      }
    }
    const cut = cutLine(raw, tass);
    if (cut.open) inComment = true;
    if (cut.odd) return null;
    if (!cut.code) return { cut, code: null };
    const code = words ? parseTass(cut.code, words.mn, words.macros) : parseKick(cut.code);
    if (tass && code.kind === 'open' && code.dir === 'comment') inComment = true;
    return { cut, code };
  };
}
