/* =====================================================================
 * What most likely comes next where the caret is in an Assembler source (spec 10.7), so that it can be taken with one
 * key instead of typed. A small analysis of the lines above the caret, nothing assembled:
 *
 * - a branch's target: the loop the code above is in. After `bne ` (any branch) the nearest label above that nothing
 *   branches back to yet, written as the source refers to it: `loop`, Kick Assembler's `!-` and `!loop-` for `!:` and
 *   `!loop:`, 64tass's `-`. A label a branch above it skips to (`beq skip` … `skip:`) is not a loop's start, nor is one
 *   on the other side of an rts, rti, jmp or data. After `jmp ` the same, when the label has code before it that runs
 *   into it (a main loop: a routine's first label is not jumped back to);
 * - after `#` a `$`: the number is most likely written in hex (unless the source writes few of its values so);
 * - the other half of an address: after `lda #<irq` / `sta $0314`, `lda #` is `#>irq`, and the `sta ` after it
 *   `$0315`;
 * - the next address of a row of stores: after `sta $0400,x` / `sta $0500,x`, `sta ` is `$0600,x`;
 * - in a row of data (`.byte $01,`) the `$` or `%` of the value before.
 *
 * Only at the end of a line's code (white space or a comment after the caret), never in a comment.
 * ===================================================================== */
import type { ScriptLang } from './types';
import { BRANCHES, OPC } from './cpu/opcodes';
import { langIs } from './code-lang';
import { TASS_ALL_MNEMONICS } from './verify/tass-cpu';

/** what is suggested at the caret */
export interface AsmSuggestion {
  /** the text from column `from` (from 1) on: it starts with what is written there already, up to the caret */
  text: string; from: number;
  /** a branch's target, a `$` (or `%`), the other half of an address, the next address */
  kind: 'target' | 'hex' | 'half' | 'next';
  /** why, in a few words */
  why: string;
}

/** the lines above the caret that are read for a branch's target */
const WINDOW = 80;
/** the bytes a branch reaches back, by the sizes guessed from how the operands are written (a name counts as three
 *  bytes, so a loop with names of the zero page is guessed longer than it is: some room for those) */
const REACH = 140;

const MN = new Set(OPC.map(o => o.mn.toLowerCase()));
const IMM = new Set(OPC.filter(o => o.mode === 'imm').map(o => o.mn.toLowerCase()));
const BR = new Set([...BRANCHES].map(m => m.toLowerCase()));
/** a count stepped, and what compares */
const STEPS = new Set(['dex', 'dey', 'inx', 'iny', 'dec', 'inc']), COMPARES = new Set(['cmp', 'cpx', 'cpy', 'bit']);
/** the instructions of a loop short enough to be one whatever is in it */
const TIGHT = 3;
/** what ends a path */
const ENDS = new Set(['rts', 'rti', 'jmp']);
const LOADS: Readonly<Record<string, string>> = { lda: 'sta', ldx: 'stx', ldy: 'sty' };
const STORES = new Set(['sta', 'stx', 'sty']);
/** directives after which the code above is not what runs here: data, another address, a macro's or a function's start */
const APART = /^\.(byte|by|word|wo|dword|dw|text|te|fill|fillword|lohifill|import|binary|null|shift|shiftl|ptext|char|sint|long|lint|dint|addr|rta|align|pc|pseudopc|logical|macro|function|pseudocommand|segment|segmentdef|sfunction|proc|namespace|filenamespace|disk|file|struct|union|encoding|enc)\b|^\*\s*=|^:?BasicUpstart2?\b/i;
/** directives whose values are numbers in a row */
const DATA = /^\s*(?:(?:![A-Za-z_]\w*|!|[A-Za-z_]\w*)\s*:?\s*)?\.(?:byte|by|word|wo|dword|dw|char|sint|long|lint|dint|addr|rta)\b(.*)$/i;

/** where a line's comment starts (its length: none), strings left alone */
function codeEnd(s: string, tass: boolean): number {
  let q = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
    if (c === '"' || (c === '\'' && s[i + 2] === '\'')) { q = c; continue; }
    if (tass ? c === ';' : c === '/' && (s[i + 1] === '/' || s[i + 1] === '*')) return i;
  }
  return s.length;
}

/** a line as it is read: its label as written (`loop`, `!`, `!loop`, `-`, `+`), its instruction, or what else it has */
interface Row { label: string | null; mn: string | null; arg: string; rest: string; open: number; close: number }

function rowOf(raw: string, tass: boolean): Row {
  let s = raw.slice(0, codeEnd(raw, tass)).replace(/\r$/, '');
  const isMn = (w: string) => MN.has(w) || (tass && TASS_ALL_MNEMONICS.has(w));
  let label: string | null = null;
  if (!tass) {
    const m = /^\s*(![A-Za-z_]\w*|!|[A-Za-z_]\w*)\s*:(?![:=])/.exec(s);
    if (m) { label = m[1]; s = s.slice(m[0].length); }
  } else {
    const m = /^\s*(?:([A-Za-z_]\w*)(:?)|([+-]))(?=\s|$)/.exec(s);
    if (m) {
      const after = s.slice(m[0].length), next = /^\s*([A-Za-z]{3})(?=\s|#|$)/.exec(after)?.[1].toLowerCase();
      // (a word without its colon is a label when it is no mnemonic and an instruction, a directive or nothing follows:
      // else it is a macro's call or a name given a value)
      if (m[3]) { label = m[3]; s = after; }
      else if (m[2] || (!isMn(m[1].toLowerCase()) && (!after.trim() || (next != null && isMn(next)) || /^\s*\.(?!macro|segment|function|sfunction|struct|union)\w/.test(after)))) { label = m[1]; s = after; }
    }
  }
  const open = tass ? 0 : (s.match(/\{/g) ?? []).length, close = tass ? 0 : (s.match(/\}/g) ?? []).length;
  // (an immediate operand may stand right after its instruction: `lda#$01`, as it is typed where format assist puts
  // the space in)
  const im = /^\s*([A-Za-z]{3})(?:\.[A-Za-z]+)?(?:\s+(.*?)|(#.*?))?\s*$/.exec(s);
  if (im && isMn(im[1].toLowerCase())) return { label, mn: im[1].toLowerCase(), arg: (im[2] ?? im[3] ?? '').trim(), rest: '', open, close };
  return { label, mn: null, arg: '', rest: s.trim(), open, close };
}

/** an instruction's size, guessed from how its operand is written */
function sizeOf(r: Row): number {
  const a = r.arg;
  if (!a || /^a$/i.test(a)) return 1;
  if (a[0] === '#' || BR.has(r.mn!) || /^\(.*\)\s*,\s*y$/i.test(a) || /^\(.*,\s*x\s*\)$/i.test(a) || /^\$[0-9a-f]{1,2}(\s*,\s*[xy])?$/i.test(a)) return 2;
  return 3;
}

/** The label a branch (or a jmp) at the end of `rows` most likely goes back to, as it is referred to: `rows` are the
 *  lines above it, the last one the branch's own line with its label alone. `typed`: what the reference starts with. */
function targetOf(rows: readonly Row[], jmp: boolean, typed: string, tass: boolean, top: boolean, taken: (name: string) => boolean): string | null {
  // up from the caret: the labels in sight, to where the path that leads here starts
  const seen: { i: number; bytes: number; n: number }[] = [], last: Row[] = [];
  let inner = 0, bytes = 0, lo = 0, above = 0, count = 0, stopped = false;
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    // (Kick Assembler's scopes: a scope closed above the caret keeps its labels to itself; the scopes the caret is in
    // see the labels around them)
    inner = Math.max(0, inner - r.open) + r.close;
    if (r.mn) {
      if (ENDS.has(r.mn)) { stopped = true; lo = i + 1; break; }
      bytes += sizeOf(r); above++; count++;
      if (last.length < 3) last.push(r);
    } else if (r.rest && APART.test(r.rest)) { stopped = true; lo = i + 1; break; }
    if (r.label && inner === 0) { seen.push({ i, bytes, n: count }); above = 0; }
  }
  if (!seen.length) return null;
  // the first label of a routine: nothing runs into it
  const start = (stopped || top) && above === 0 ? seen[seen.length - 1].i : -1;
  // down again: the labels something branches back to already (a loop that is closed), and those a branch above
  // them goes to (what is skipped to is no loop's start)
  const closed = new Set<number>(), skipped = new Set<number>(), defs: { i: number; label: string }[] = [];
  const ahead: { key: string; n: number }[] = [], aheadNames = new Set<string>();
  const back = (label: string, n: number) => { for (let k = defs.length - 1; k >= 0; k--) if (defs[k].label === label && !--n) { closed.add(defs[k].i); return true; } return false; };
  for (let i = lo; i < rows.length; i++) {
    const r = rows[i];
    if (r.label) {
      if (aheadNames.has(r.label)) skipped.add(i);
      for (let k = ahead.length - 1; k >= 0; k--) if (ahead[k].key === r.label && !--ahead[k].n) { skipped.add(i); ahead.splice(k, 1); }
      defs.push({ i, label: r.label });
    }
    if (!r.mn || !(BR.has(r.mn) || r.mn === 'jmp')) continue;
    const m = tass ? /^()(\++|-+)$/.exec(r.arg) : /^(![A-Za-z_]\w*|!)(\++|-+)$/.exec(r.arg);
    if (m) {
      const key = tass ? m[2][0] : m[1];
      if (m[2][0] === '-') back(key, m[2].length); else ahead.push({ key, n: m[2].length });
    } else if (/^[A-Za-z_][\w.]*$/.test(r.arg) && !back(r.arg, 1)) aheadNames.add(r.arg);
  }
  // what the branch closes looks like a loop: a count stepped right before it (dex; inc count / lda count / cmp #n), or
  // memory compared (a wait for a register: cmp $d012, bit $d011); else only a label a few instructions up is one
  // (lda $d012 / cmp #$80), as a branch after anything else mostly skips ahead
  const loops = last.some(r => STEPS.has(r.mn!)) || (!!last[0] && COMPARES.has(last[0].mn!) && !!last[0].arg && last[0].arg[0] !== '#');
  for (const { i, bytes: b, n: far } of seen) {
    const label = rows[i].label!;
    if (closed.has(i) || skipped.has(i) || label === '+' || (jmp ? i === start : b > REACH || !(loops || far <= TIGHT))) continue;
    // (a label whose address is taken, #<irq, is a handler or a table, not a loop)
    if (label[0] !== '!' && label !== '-' && taken(label)) continue;
    let ref = label;
    if (label[0] === '!' || label === '-') {
      // (the n-th of its kind above the caret: !-, !--)
      const n = defs.filter(d => d.label === label && d.i >= i).length;
      if (n > 2) continue;
      ref = label + (tass ? '-'.repeat(n - 1) : '-'.repeat(n));
    }
    if (ref.startsWith(typed) && ref !== typed) return ref;
  }
  return null;
}

/** an operand that is an address plain enough to count from: `$0314`, `ptr`, `ptr+1`, with `,x` or `,y` after it */
interface Place { base: string; n: number; hex: boolean; digits: number; /** its hex digits' letters are capitals (null: it has none) */ upper: boolean | null; gap: string; index: string }

/** whether hex digits are written in capitals (null: they have no letters) */
const upperOf = (digits: string): boolean | null => (/[A-F]/.test(digits) && !/[a-f]/.test(digits) ? true : /[a-f]/.test(digits) ? false : null);

function placeOf(arg: string): Place | null {
  const im = /^(.*?)(\s*,\s*[xyXY])?$/.exec(arg)!, a = im[1].trim(), index = im[2] ?? '';
  let m: RegExpExecArray | null;
  if ((m = /^\$([0-9a-fA-F]{1,4})$/.exec(a))) return { base: '', n: parseInt(m[1], 16), hex: true, digits: m[1].length, upper: upperOf(m[1]), gap: '', index };
  if ((m = /^([A-Za-z_][\w.]*)(\s*)([+-])\s*(\$[0-9a-fA-F]+|\d+)$/.exec(a))) {
    const hex = m[4][0] === '$', v = hex ? parseInt(m[4].slice(1), 16) : parseInt(m[4], 10);
    return { base: m[1], n: m[3] === '-' ? -v : v, hex, digits: hex ? m[4].length - 1 : 0, upper: hex ? upperOf(m[4]) : null, gap: m[2], index };
  }
  if (/^[A-Za-z_][\w.]*$/.test(a)) return { base: a, n: 0, hex: false, digits: 0, upper: null, gap: '', index };
  return null;
}

/** the place `d` bytes on, written as `p` is (null: it has no such address); `upper`: how hex digits are written when
 *  `p` has no letters to go by */
function placeText(p: Place, d: number, upper: () => boolean): string | null {
  const n = p.n + d;
  const num = (v: number) => { const s = p.hex ? v.toString(16).padStart(p.digits, '0') : String(v); return (p.hex ? '$' : '') + (/[a-f]/.test(s) && p.hex && (p.upper ?? upper()) ? s.toUpperCase() : s); };
  if (!p.base) return n < 0 || n >= 16 ** p.digits ? null : num(n) + p.index;
  if (n < 0) return null;
  return (n ? `${p.base}${p.gap}+${p.gap}${num(n)}` : p.base) + p.index;
}

/** a load's operand that is half of an address: `#<irq`, `#>irq` */
const halfOf = (r: Row): { half: '<' | '>'; of: string } | null => {
  const m = r.mn && LOADS[r.mn] ? /^#\s*([<>])\s*(.+)$/.exec(r.arg) : null;
  return m ? { half: m[1] as '<' | '>', of: m[2].replace(/\s+/g, '') } : null;
};

/**
 * What most likely comes next at column `col` (from 1) of line `line` (from 1) of a source's `lines`; null: nothing is
 * likely enough. The suggestion starts with what is written there already.
 */
export function asmSuggest(lines: readonly string[], line: number, col: number, lang: ScriptLang): AsmSuggestion | null {
  const tass = langIs(lang) === '64tass';
  const raw = (lines[line - 1] ?? '').replace(/\r$/, ''), end = codeEnd(raw, tass);
  if (col - 1 > end || raw.slice(col - 1, end).trim()) return null;
  const before = raw.slice(0, col - 1);
  // a row of data: the value's `$` or `%`, as the value before it is written
  const dm = DATA.exec(before);
  if (dm) {
    if ((dm[1].match(/"/g) ?? []).length % 2 || !/^\s|^$/.test(dm[1])) return null;
    const items = dm[1].split(',');
    if (items[items.length - 1].trim()) return null;
    let like = items.length > 1 ? items[items.length - 2].trim() : '';
    if (items.length === 1) {
      if (!/\s$/.test(before)) return null;
      // (the first value: as the row of data right above starts, else hex)
      like = '$';
      for (let j = line - 2; j >= 0 && j >= line - 4; j--) { const p = DATA.exec(lines[j].slice(0, codeEnd(lines[j], tass))); if (p) { like = p[1].trim(); break; } if (lines[j].trim()) break; }
    }
    const c = like[0];
    return c === '$' || c === '%' ? { text: c, from: col, kind: 'hex', why: c === '$' ? 'a hex number, as the values before' : 'a binary number, as the values before' } : null;
  }
  // (the operand after white space, or a `#` right after the instruction: `!:lda#`)
  const im = /^((?:.*?[\s:])?)([A-Za-z]{3})(?:\.[A-Za-z]+)?(?:\s+(\S*)|(#\S*))$/.exec(before);
  if (!im) return null;
  const own = rowOf(im[1], tass), mn = im[2].toLowerCase(), typed = im[3] ?? im[4], from = col - typed.length;
  if (own.mn || own.rest || !(MN.has(mn) || (tass && TASS_ALL_MNEMONICS.has(mn)))) return null;
  // a branch back to the loop above
  if (BR.has(mn) || mn === 'jmp') {
    if (!/^[!\w.+-]*$/.test(typed)) return null;
    const first = Math.max(0, line - 1 - WINDOW);
    const rows = lines.slice(first, line - 1).map(l => rowOf(l, tass));
    rows.push({ label: own.label, mn: null, arg: '', rest: '', open: 0, close: 0 });
    const ref = targetOf(rows, mn === 'jmp', typed, tass, first === 0, name => lines.some(l => l.includes(name) && new RegExp(`[<>]\\s*${name}(?![\\w.])`).test(l)));
    return ref ? { text: ref, from, kind: 'target', why: mn === 'jmp' ? 'the loop this code is in' : 'the loop above' } : null;
  }
  // (hex digits in capitals: as most of the source's hex numbers with letters are)
  const upper = () => { let up = 0, low = 0; for (const l of lines) for (const m of l.matchAll(/\$([0-9a-fA-F]+)/g)) { const u = upperOf(m[1]); if (u) up++; else if (u === false) low++; } return up > low; };
  // the instructions right above, nearest first
  const prior: Row[] = [];
  for (let j = line - 2; j >= 0 && prior.length < 8; j--) {
    const r = rowOf(lines[j], tass);
    if (r.mn) prior.push(r); else if (r.rest) break;
  }
  if (typed === '#' && IMM.has(mn)) {
    // the other half of the address whose first half was loaded and stored right above
    if (LOADS[mn]) {
      const k = prior.findIndex(r => halfOf(r)), h = k > 0 && k <= 3 ? halfOf(prior[k])! : null;
      if (h && prior.slice(0, k).some(r => STORES.has(r.mn!)) && !prior.slice(k + 1, k + 5).some(r => { const o = halfOf(r); return o && o.of === h.of && o.half !== h.half; })) {
        const [, gap, of] = /^#\s*[<>](\s*)(.+)$/.exec(prior[k].arg)!;
        return { text: `#${h.half === '<' ? '>' : '<'}${gap}${of}`, from, kind: 'half', why: `the ${h.half === '<' ? 'high' : 'low'} byte of ${of}, after its ${h.half === '<' ? 'low' : 'high'} byte` };
      }
    }
    // a hex number (not where the source writes few of its values so)
    let hex = 0, all = 0;
    for (const l of lines) { const m = /^\s*(?:[^\s:]*:\s*|\S+\s+)?[A-Za-z]{3}\s*#\s*(\S)/.exec(l); if (m) { all++; if (m[1] === '$') hex++; } }
    return all >= 6 && hex * 3 < all ? null : { text: '#$', from, kind: 'hex', why: 'a hex number' };
  }
  if (typed === '' && STORES.has(mn) && prior.length) {
    // the other half's address: lda #<irq / sta $0314 / lda #>irq / sta → $0315
    const h = LOADS[prior[0].mn!] === mn ? halfOf(prior[0]) : null;
    if (h) {
      const k = prior.findIndex((r, i) => { const o = i > 1 ? halfOf(r) : null; return !!o && o.of === h.of && o.half !== h.half; });
      const at = k > 1 && k <= 5 && STORES.has(prior[k - 1].mn!) ? placeOf(prior[k - 1].arg) : null;
      // (the high byte is the address after the low byte's; a name alone has no address before it)
      const text = at && !at.index && (h.half === '>' || at.base === '' || at.n > 0) ? placeText(at, h.half === '>' ? 1 : -1, upper) : null;
      if (text) return { text, from, kind: 'next', why: `the ${h.half === '>' ? 'high' : 'low'} byte's address, ${h.half === '>' ? 'after' : 'before'} ${prior[k - 1].arg}` };
    }
    // a row of stores: the next address, as far on as the two before are apart (the two halves of an address are a
    // pair, not a row)
    // (two stores right after each other are a row; with other instructions between them, three evenly apart are)
    const st = prior.map((r, i) => ({ r, i })).filter(({ r, i }) => STORES.has(r.mn!) && !(prior[i + 1] && halfOf(prior[i + 1]))).slice(0, 3);
    const [b, a, z] = st.map(x => placeOf(x.r.arg));
    const alike = (p: Place, q: Place) => p.base === q.base && p.hex === q.hex && p.digits === q.digits && p.index.replace(/\s/g, '').toLowerCase() === q.index.replace(/\s/g, '').toLowerCase();
    if (a && b && alike(a, b) && b.n !== a.n && (a.base === '' || b.n > a.n) && ((st[0].i === 0 && st[1].i === 1) || (!!z && alike(z, a) && a.n - z.n === b.n - a.n))) {
      const text = placeText({ ...b, upper: b.upper ?? a.upper }, b.n - a.n, upper);
      if (text) return { text, from, kind: 'next', why: `the next address after ${st[1].r.arg} and ${st[0].r.arg}` };
    }
  }
  return null;
}
