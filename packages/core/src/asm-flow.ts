/* =====================================================================
 * Where the jumps of an Assembler source go, and the loops they make (spec 10.7: Format assist's scope trace draws them
 * beside the code, its rule *loops* gives what is in a loop an extra step in). They are read from the text alone, so
 * that they follow every key typed, also while the source does not assemble.
 *
 * A jump is a branch or a JMP to a label of the same file, found as its assembler finds it (both measured with the real
 * ones, Kick Assembler 5.25 and 64tass 1.57):
 *
 * - Kick Assembler: a name in the scope the jump is in (`{ }`, the body of an .if, a .for, a macro …; a .pseudopc's is
 *   none of its own), then in those around it, `name.label` in a scope that has a name; `!loop-` and `!+` by where the
 *   multi-labels stand, those of the scope the jump is in first, the count going on in the scopes around it;
 * - 64tass: a name in the namespace the jump is in (.proc, .block, .macro, .bfor …), then in those around it; `_loop`
 *   in the same namespace after the same code label, one alone on its line or before an instruction; `-` and `+` in the
 *   namespace, and when it has not that many in the one around it, counted from the start again. The lines it skips are
 *   counted too, a macro's where it is written and a .comment's, though nothing can go to them. A macro's `-` with none
 *   of its own is where the macro is called: that is not said.
 *
 * What the text does not say, `bne *-3`, `jmp loop+2`, an address, a label of another file, has no label here
 * (`to` null): asmFlowPlaces takes it from the program as it was assembled last. So it does when the label here is a
 * guess (`maybe`): one in an .if's or an #if's lines from outside them, labels counted across an #if or the rounds of a
 * loop, and a name that is there twice.
 *
 * A loop is the code from a label to the last jump back to it in the same block, when the code holds together: an RTS,
 * an RTI, a JMP or a BRK on the way is jumped over by a branch before it in the loop, and nothing sets the program
 * counter. So a branch back to an error's routine far above makes no loop of what is between.
 * ===================================================================== */
import type { Addr, ScriptLang } from './types';
import { langIs } from './code-lang';
import { KICK_LABEL, parseTass, stringEnd, TASS_CLOSE, TASS_OPEN, tassWords } from './asm-line';

/** a label of the source: its name as it is written without its colon (`loop`, `!`, `!next`, `-`), its line (from 1) and
 *  where it is on it (columns from 0, the colon with it) */
export interface AsmFlowLabel { name: string; line: number; col: number; end: number }

/** a branch or a JMP of the source */
export interface AsmJump {
  /** its line (from 1), and where it is on it: from the instruction to after its operand (columns from 0) */
  line: number; col: number; end: number;
  /** the instruction in lower case, what it goes to as it is written, and the column that starts at */
  mn: string; ref: string; refCol: number;
  /** a JMP: the code after it is not reached from it */
  always: boolean;
  /** the label it goes to (`*`: itself); null: the text does not say */
  to: AsmFlowLabel | null;
  /** `to` is the likely one: what is assembled decides */
  maybe: boolean;
}

/** a loop: its label, and the jump back to it that ends it */
export interface AsmFlowLoop { label: AsmFlowLabel; jump: AsmJump; block: number }

/** a block of the source (`{ }`, .proc … .pend): the one around it, the line it is opened on (0: the source itself), and
 *  whether a label with only the brace after it opens it (`name: {`) */
export interface AsmFlowBlock { parent: number; line: number; named: boolean }

export interface AsmFlow {
  jumps: AsmJump[];
  loops: AsmFlowLoop[];
  /** every label of the source, in the order they stand */
  labels: AsmFlowLabel[];
  /** by line (index 0 is line 1): how many loops of the block it starts in the line's code is in */
  depth: number[];
  /** by line: the block it starts in, a number in `blocks` */
  block: number[];
  blocks: AsmFlowBlock[];
}

/** a label as it is found: its statement's number, the block, whether it is first on its line, the part of the source it
 *  is in that may be left out or run many times (`part`), and whether it is counted only (`skipped`) */
interface Lab extends AsmFlowLabel { at: number; block: number; first: boolean; part: number; skipped?: boolean }
/** where names are looked up. `row`: the labels that are counted (`!`, `-`), by name, in the order they stand;
 *  `own`: a macro's in 64tass, whose counted labels are found in it alone */
interface Names { parent: Names | null; names: Map<string, Lab[]>; row: Map<string, Lab[]>; kids: Map<string, Names>; own: boolean }
/** `apart`: in lines that are skipped where they are written, the names their counted labels count among there;
 *  `part`: it is a part of the source of its own (Lab) */
interface Blk extends AsmFlowBlock { names: Names; body: number; apart?: Names; part?: boolean }
/** a statement: does code go on after it (`stop` 1: no, 2: what follows is somewhere else in memory), in which body of
 *  code it is (the program's own, or a macro's), and whether it is only labels */
interface St { stop: 0 | 1 | 2; body: number; jump: Jump | null; skips: boolean; bare: boolean }
interface Jump extends AsmJump { at: number; block: number; names: Names; owner: string; part: number; to: Lab | null }

const NAME = /^@?[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/;
const KICK_JUMP = /^(b(?:cc|cs|eq|mi|ne|pl|vc|vs|ra)|jmp)(?:\.[A-Za-z]+)?(?=$|[\s!(*$@])\s*(.*)$/i;
const TASS_JUMP = /^(b(?:cc|cs|eq|mi|ne|pl|vc|vs|lt|ge|ra|rl)|g(?:cc|cs|eq|mi|ne|pl|vc|vs|lt|ge|ra)|jmp|jml)(?=$|[\s(*$@+-])(?:\s*@[wbl])?\s*(.*)$/i;
/** a line of numbers for Kick Assembler, with or without a comment after it */
const KICK_BYTES = /^\s*\.(?:byte|by|word|wo|dword|dw)\b[^;{}"'/]*(?:\/\/.*)?$/i;
/** the instructions no code goes on after (a JMP is one too) */
const STOPS = /^(?:rts|rti|rtl|brk|jam|kil|hlt)\b/i;
const ALWAYS = /^(?:jmp|jml|bra|brl|gra)$/;
/** `*+n` ahead over the next instruction */
const SKIPS = /^\*\s*\+\s*(?:0*[3-9]|0*[1-9]\d+|\$0*[3-9a-f]|\$0*[1-9a-f][0-9a-f]+)$/i;
/** 64tass's blocks with names of their own, and those whose lines are run somewhere else (at a call) */
const TASS_NAMES_OF = new Set(['proc', 'block', 'macro', 'function', 'struct', 'union', 'namespace', 'bfor', 'brept', 'bwhile']);
const TASS_APART = new Set(['macro', 'segment', 'function', 'struct', 'union']);
/** 64tass's loops whose rounds have no names of their own: the labels in them are there once a round */
const TASS_ROUNDS = new Set(['for', 'rept', 'while']);
/** and its blocks that may be left out */
const TASS_IFS = /^(?:if|switch)/;

/** where the `(` at `i` of `s` ends (the index after its `)`), -1: it does not */
function closeParen(s: string, i: number): number {
  let d = 0;
  for (let k = i; k < s.length; k++) { if (s[k] === '(') d++; else if (s[k] === ')' && !--d) return k + 1; }
  return -1;
}

/** The jumps of a source and the loops they make, from its lines (1 is the first). */
export function asmFlow(lines: readonly string[], lang: ScriptLang): AsmFlow {
  const tass = langIs(lang) === '64tass';
  const newNames = (parent: Names | null, own = false): Names => ({ parent, names: new Map(), row: new Map(), kids: new Map(), own });
  const root = newNames(null);
  const blocks: Blk[] = [{ parent: -1, line: 0, named: false, names: root, body: 0 }];
  const block: number[] = [], sts: St[] = [], jumps: Jump[] = [], labels: Lab[] = [], every = new Map<string, Lab[]>();
  let cur = 0, bodies = 1, line = 0;
  /** the parts of the source that may be left out (`rounds`: run many times): the part each is in (0: none) */
  const parts: { up: number; rounds: boolean }[] = [{ up: 0, rounds: false }];
  let part = 0;
  const partOpen = (rounds = false) => { parts.push({ up: part, rounds }); part = parts.length - 1; }, partClose = () => { part = parts[part].up; };
  /** 64tass: the code label the `_names` after it belong to, in each namespace */
  const owners = new Map<Names, string>();
  const ownerOf = (n: Names) => owners.get(n) ?? '';
  const put = (m: Map<string, Lab[]>, k: string, l: Lab) => { const a = m.get(k); if (a) a.push(l); else m.set(k, [l]); };
  const newLine = () => { line++; block.push(cur); };

  /** a statement with nothing said of it yet: labels and a jump are put on it */
  const statement = (stop: St['stop'] = 0, bare = false): St => { const s: St = { stop, body: blocks[cur].body, jump: null, skips: false, bare }; sts.push(s); return s; };
  /** a label at the statement that comes next (`owns`: 64tass's `_names` after it are its own) */
  const label = (name: string, col: number, end: number, first: boolean, owns = false) => {
    const b = blocks[cur], l: Lab = { name, line, col, end, at: sts.length, block: cur, first, part };
    labels.push(l);
    if (tass) {
      if (name === '+' || name === '-') { put(b.names.row, name, l); return; }
      const local = name[0] === '_' ? `${ownerOf(b.names)}.${name}` : name;
      if (owns && name[0] !== '_') owners.set(b.names, name);
      put(b.names.names, local, l);
    } else {
      if (name[0] === '!') { put(b.names.row, name.slice(1), l); return; }
      // (`@name:` is the outermost scope's, wherever it stands)
      put(name[0] === '@' ? root.names : b.names.names, name.replace(/^@/, ''), l);
    }
    put(every, name.replace(/^@/, ''), l);
  };
  const jump = (s: St, m: RegExpExecArray, col: number) => {
    const ref = m[2].trim(), mn = m[1].toLowerCase(), always = ALWAYS.test(mn);
    if (always) s.stop = 1;
    if (!ref || (ref[0] === '(' && closeParen(ref, 0) === ref.length)) return;
    const refCol = col + m[0].length - m[2].length;
    s.skips = SKIPS.test(ref);
    s.jump = { line, col, end: refCol + ref.length, mn, ref, refCol, always, to: null, at: sts.length - 1, block: cur, names: blocks[cur].names, owner: ownerOf(blocks[cur].names), part, maybe: false };
    jumps.push(s.jump);
  };
  const open = (o: { names?: boolean; own?: boolean; apart?: boolean; name?: string; named?: boolean }) => {
    const up = blocks[cur];
    let names = up.names;
    if (o.names) { names = newNames(up.names, o.own); if (o.name) up.names.kids.set(o.name, names); }
    blocks.push({ parent: cur, line, named: !!o.named, names, body: o.apart ? bodies++ : up.body });
    cur = blocks.length - 1;
  };
  const close = () => { if (cur) cur = blocks[cur].parent; };

  // ---- 64tass: a statement a line ----
  const readTass = () => {
    const words = tassWords(lines), segments = new Set<string>();
    for (const l of lines) { const m = /^\s*([A-Za-z_]\w*):?\s+\.segment\b/i.exec(l); if (m) segments.add(m[1]); }
    let comment = false;
    /** a `-` or `+` in lines that are skipped: counted in the namespace `n` */
    const skipped = (n: Names, name: string, col: number) => put(n.row, name, { name, line, col, end: col + 1, at: sts.length, block: cur, first: true, part, skipped: true });
    for (const raw of lines) {
      newLine();
      if (comment) {
        if (/^\s*\.(?:endc|endcomment)\b/.test(raw)) comment = false;
        else { const m = /^(\s*)([-+])(?=\s|$)/.exec(raw); if (m) skipped(blocks[cur].names, m[2], m[1].length); continue; }
      }
      let k = raw.length;
      for (let i = 0; i < raw.length; i++) { const e = stringEnd(raw, i, true); if (e >= 0) i = e - 1; else if (raw[i] === ';') { k = i; break; } }
      const lead = /^\s*/.exec(raw)![0].length, code = raw.slice(0, k).trim();
      if (!code) continue;
      const p = parseTass(code, words.mn, words.macros), col = lead + code.length - p.stmt.length;
      const name = p.labels[0]?.replace(/:$/, '');
      // (in a macro's lines: counted where it is written too, when no block there has names of its own)
      if ((name === '-' || name === '+') && blocks[cur].apart) skipped(blocks[cur].apart!, name, lead);
      if (p.kind === 'open') {
        if (p.dir === 'comment') { comment = true; continue; }
        const names = TASS_NAMES_OF.has(p.dir), apart = TASS_APART.has(p.dir);
        if (name && !apart) label(name, lead, lead + p.labels[0].length, true);
        statement();
        const up = blocks[cur];
        open({ names, own: p.dir === 'macro' || p.dir === 'function', apart, name: names && !/^[_+-]/.test(name ?? '_') ? name : undefined });
        if (p.dir === 'macro' || p.dir === 'segment' || p.dir === 'function') blocks[cur].apart = up.apart ?? up.names;
        else if (!names) blocks[cur].apart = up.apart;
        if (TASS_ROUNDS.has(p.dir) || TASS_IFS.test(p.dir)) { partOpen(TASS_ROUNDS.has(p.dir)); blocks[cur].part = true; }
        continue;
      }
      if (p.kind === 'close') {
        if (TASS_CLOSE.has(p.dir)) { if (blocks[cur].part) partClose(); close(); } else if (blocks[cur].part) { partClose(); partOpen(); }
        statement(); continue;
      }
      if (name) label(name, lead, lead + p.labels[0].length, true, p.kind === 'none' || p.kind === 'ins' || (p.kind === 'call' && segments.has(/\w+/.exec(p.stmt)?.[0] ?? '')));
      const here = p.kind === 'assign' ? /^([A-Za-z_]\w*)\s*=\s*\*$/.exec(p.stmt) : null;
      if (here) label(here[1], col, col + here[1].length, true);
      const s = statement(p.kind === 'star' ? 2 : STOPS.test(p.stmt) && p.kind === 'ins' ? 1 : 0, p.kind === 'none');
      const m = TASS_JUMP.exec(p.stmt);
      if (m) jump(s, m, col);
    }
  };

  // ---- Kick Assembler: several statements on a line (`;`, `{`, `}`) ----
  const readKick = () => {
    let comment = false, head = '';
    for (const raw of lines) {
      newLine();
      // (a line of plain data: nothing in it to read)
      if (!comment && KICK_BYTES.test(raw)) { statement(); head = ''; continue; }
      let s = raw;
      if (comment || /["'/]/.test(raw)) {
        // (what is in a comment or a string is blanked out: every column stays where it is)
        let out = '', i = 0;
        while (i < raw.length) {
          if (comment) { const e = raw.indexOf('*/', i); const to = e < 0 ? raw.length : e + 2; out += ' '.repeat(to - i); i = to; if (e >= 0) comment = false; continue; }
          const e = stringEnd(raw, i, false);
          if (e >= 0) { out += ' '.repeat(e - i); i = e; continue; }
          if (raw[i] === '/' && raw[i + 1] === '/') break;
          if (raw[i] === '/' && raw[i + 1] === '*') { comment = true; out += '  '; i += 2; continue; }
          out += raw[i++];
        }
        s = out;
      }
      // (what an #if leaves out has no labels; which part that is, the text does not say)
      const pre = /^\s*#\s*(\w+)/.exec(s);
      if (pre) {
        if (pre[1] === 'if') partOpen();
        else if (/^(?:elif|else)$/.test(pre[1])) { partClose(); partOpen(); } else if (pre[1] === 'endif') partClose();
        continue;
      }
      if (/^\s*#/.test(s)) continue;
      // (`clean`: no code before this on the line, labels at most)
      let from = 0, depth = 0, clean = true;
      for (let k = 0; k <= s.length; k++) {
        const c: string | undefined = s[k];
        if (c === '(' || c === '[') { depth++; continue; }
        if (c === ')' || c === ']') { depth--; continue; }
        if (c !== undefined && (depth > 0 || (c !== '{' && c !== '}' && c !== ';'))) continue;
        // ---- the statement from `from` to here: its labels, then what it is ----
        const text = s.slice(from, k);
        let col = from + /^\s*/.exec(text)![0].length, t = text.trim(), labels = 0, name: string | undefined;
        from = k + 1;
        for (let m = KICK_LABEL.exec(t); m; m = KICK_LABEL.exec(t)) {
          label(m[1], col, col + m[0].trimEnd().length, clean);
          labels++;
          if (m[1][0] !== '!') name = m[1].replace(/^@/, '');
          col += m[0].length; t = t.slice(m[0].length);
        }
        // (`.if (x) bne loop`: what comes after the head is the statement)
        for (;;) {
          const h = /^\.(?:if|for|while)\s*\(/i.exec(t) ?? /^else\b/i.exec(t);
          if (!h) break;
          const e = t[h[0].length - 1] === '(' ? closeParen(t, h[0].length - 1) : h[0].length;
          const skip = e < 0 ? t.length : e + /^\s*/.exec(t.slice(e))![0].length;
          if (skip >= t.length) break;
          col += skip; t = t.slice(skip);
        }
        if (c === '{') {
          // (`.macro Name()` with its brace on a line of its own: the statement before it)
          const h = t || (labels ? '' : head), ns = /^\.namespace\s+([A-Za-z_]\w*)/i.exec(h);
          statement();
          open({ names: !/^\.pseudopc\b/i.test(h), apart: /^\.(?:macro|function|pseudocommand)\b/i.test(h), name: ns ? ns[1] : t ? undefined : name, named: !t && labels > 0 });
          head = ''; clean = false;
          continue;
        }
        if (t || labels) {
          const here = /^\.label\s+(@?[A-Za-z_]\w*)\s*=\s*\*$/i.exec(t);
          if (here) { const at = col + t.indexOf(here[1], 6); label(here[1], at, at + here[1].length, false); }
          const st = statement(/^\*\s*=|^\.pc\b|^\.segment\b/i.test(t) ? 2 : STOPS.test(t) ? 1 : 0, !t), m = KICK_JUMP.exec(t);
          if (m) jump(st, m, col);
          if (t) { head = t; clean = false; }
        }
        if (c === '}') { close(); head = ''; clean = false; }
      }
    }
  };
  if (tass) readTass(); else readKick();

  // ---- what each jump goes to ----
  /** by statement: how many with more than labels are before it (a label is as near on a line of its own as before code) */
  const far: number[] = [0];
  for (const s of sts) far.push(far[far.length - 1] + (s.bare ? 0 : 1));
  const near = (a: readonly Lab[], at: number): Lab => { const off = (l: Lab) => Math.abs(far[l.at] - far[at]); let best = a[0]; for (const l of a) if (off(l) < off(best)) best = l; return best; };
  /** how many of the labels counted are at the statement `at` or before it */
  const before = (a: readonly Lab[], at: number) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m].at <= at) lo = m + 1; else hi = m; } return lo; };
  /** is a jump in this part of the source too? */
  const shares = (j: Jump, p: number) => { for (let q = j.part; q; q = parts[q].up) if (q === p) return true; return !p; };
  const counted = (j: Jump, name: string, back: boolean, count: number): Lab | null => {
    let left = count;
    for (let n: Names | null = j.names; n; n = n.own ? null : n.parent) {
      const a = n.row.get(name) ?? [], k = before(a, j.at), i = back ? k - left : k + left - 1, there = i >= 0 && i < a.length;
      // (may the one it is be left out? may those on the way be, or be there many times? 64tass counts what it leaves out)
      if (there && !shares(j, a[i].part)) j.maybe = true;
      if (!tass || there) for (let q = back ? Math.max(0, i + 1) : k; q < (back ? k : Math.min(a.length, i)); q++) if ((!tass || parts[a[q].part].rounds) && !shares(j, a[q].part)) { j.maybe = true; break; }
      if (there && !a[i].skipped) return a[i];
      if (!tass) left -= back ? k : a.length - k;
    }
    return null;
  };
  const named = (j: Jump, ref: string): Lab | null => {
    const parts = ref.replace(/^@/, '').split('.');
    const of = (a: readonly Lab[]) => { if (a.length > 1) j.maybe = true; return near(a, j.at); };
    if (tass && ref[0] === '_') { const l = j.names.names.get(`${j.owner}.${ref}`); return l ? of(l) : null; }
    for (let n: Names | null = ref[0] === '@' ? root : j.names; n; n = n.parent) {
      let x: Names | undefined = n;
      for (let i = 0; x && i < parts.length - 1; i++) x = x.kids.get(parts[i]);
      const l = x?.names.get(parts[parts.length - 1]);
      if (l) return of(l);
    }
    // (a name that only one label of the file has: that one, also when the scopes are not read right)
    const all = parts.length === 1 ? every.get(parts[0]) : undefined;
    return all?.length === 1 ? all[0] : null;
  };
  for (const j of jumps) {
    const row = tass ? /^(\++|-+)$/.exec(j.ref) : /^!([A-Za-z_]\w*)?(\++|-+)$/.exec(j.ref);
    if (row) { const signs = row[row.length - 1]; j.to = counted(j, tass ? signs[0] : row[1] ?? '', signs[0] === '-', signs.length); }
    else if (j.ref === '*') j.to = { name: '*', line: j.line, col: j.col, end: j.end, at: j.at, block: j.block, first: false, part: 0 };
    else if (NAME.test(j.ref)) j.to = named(j, j.ref);
  }

  // ---- the loops ----
  /** whether the code from a label to the jump back to it holds together */
  const holds = (l: Lab, j: Jump): boolean => {
    let reach = -1;
    const body = sts[j.at].body;
    for (let i = l.at; i < j.at; i++) {
      const s = sts[i];
      if (s.body !== body) continue;
      if (s.stop === 2) return false;
      if (s.jump?.to && s.jump.to.at > i && s.jump.to.at <= j.at) reach = Math.max(reach, s.jump.to.at);
      if (s.skips) reach = Math.max(reach, i + 2);
      if (s.stop && reach <= i) return false;
    }
    return true;
  };
  const back = new Map<Lab, Jump[]>();
  for (const j of jumps) if (j.to && j.to.name !== '*' && j.to.block === j.block && j.to.line < j.line && j.to.at <= j.at) { const a = back.get(j.to); if (a) a.push(j); else back.set(j.to, [j]); }
  const loops: { label: Lab; jump: Jump; block: number }[] = [];
  for (const [l, js] of back) for (let k = js.length - 1; k >= 0; k--) if (holds(l, js[k])) { loops.push({ label: l, jump: js[k], block: l.block }); break; }
  loops.sort((a, b) => a.label.at - b.label.at || b.jump.at - a.jump.at);
  const inside = new Array<number>(lines.length).fill(0);
  // (code before the label on its line is not in the loop: that line stays)
  for (const { label: l, jump: j } of loops) for (let n = l.first ? l.line : l.line + 1; n < j.line; n++) if (block[n - 1] === l.block) inside[n - 1]++;

  const bare = ({ name, line: n, col, end }: Lab): AsmFlowLabel => ({ name, line: n, col, end });
  const labs = new Map<Lab, AsmFlowLabel>(), lab = (l: Lab) => { let x = labs.get(l); if (!x) labs.set(l, x = bare(l)); return x; };
  const outs = new Map<Jump, AsmJump>();
  for (const j of jumps) outs.set(j, { line: j.line, col: j.col, end: j.end, mn: j.mn, ref: j.ref, refCol: j.refCol, always: j.always, to: j.to ? lab(j.to) : null, maybe: j.maybe && !!j.to });
  return {
    jumps: [...outs.values()], labels: labels.map(lab), loops: loops.map(l => ({ label: lab(l.label), jump: outs.get(l.jump)!, block: l.block })),
    depth: inside, block, blocks: blocks.map(({ parent, line: n, named: nm }) => ({ parent, line: n, named: nm })),
  };
}

/** whether a line's code is in a loop, its own block's or one the block is in */
export function asmInLoop(flow: AsmFlow, line: number): boolean {
  for (let n = line, b = flow.block[line - 1] ?? 0; n > 0; n = flow.blocks[b].line, b = flow.blocks[b].parent) {
    if (flow.depth[n - 1]) return true;
    if (!b) return false;
  }
  return false;
}

/** what places in a program assembled are asked with: an address's line, and a line's addresses */
export interface AsmFlowProgram {
  /** the address of the instruction a line of the file writes (a macro's line: where it is called first), null: none */
  addrOf(line: number): Addr | null;
  /** the address a branch or a JMP at an address goes to, null: neither is there */
  target(a: Addr): Addr | null;
  /** the file and the line an address comes from, for the jump at `from` (in a macro: the macro's own line) */
  lineAt(a: Addr, from: Addr): { file: string; line: number } | null;
}

/** Where the jumps the text does not say (`bne *-3`, an address, another file's label), or only guesses, went in the
 *  program as it was assembled: by the jump's number in `flow.jumps`. */
export function asmFlowPlaces(flow: AsmFlow, p: AsmFlowProgram): Map<number, { file: string; line: number }> {
  const out = new Map<number, { file: string; line: number }>();
  flow.jumps.forEach((j, i) => {
    if (j.to && !j.maybe) return;
    const a = p.addrOf(j.line), t = a == null ? null : p.target(a), at = a == null || t == null ? null : p.lineAt(t, a);
    if (at) out.set(i, at);
  });
  return out;
}
