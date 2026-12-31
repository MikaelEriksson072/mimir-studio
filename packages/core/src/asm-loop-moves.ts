/* =====================================================================
 * Format assist's rule *loops* where a source stands already (spec 10.7): the code of its loops moved a step in, or back
 * out, and nothing else of it changed. asmFormat lays a line out by all the rules at their columns; this is for the
 * lines around the one typed, and for a file when the rule is switched on or off, so it goes by the source itself:
 * loops that overlap, or of which one begins on the line where another ends, are counted from the jump that ends the
 * last of them, whatever column that is at, and a line in so many of them stands so many steps in from there.
 *
 * - the statement of a line of the loop's own block goes, its label stays; the jump that ends the last loop stays;
 * - a block in the loop goes whole, with its labels (a label with only a brace after it stays, and the brace that ends
 *   its block);
 * - a comment after code stays at its column when the code leaves room for it, one alone on its line goes along with the
 *   code it stands over;
 * - a line with tabs keeps them, also when the rules reach the columns with spaces: it comes back as it was;
 * - a line that stands somewhere else than whole steps in, or more steps than it is in loops, is laid out by hand, and
 *   is left; one that was moved or copied here may have its steps from the loops it was in there.
 *
 * On lines laid out by the rules it does what asmFormat does with them (tests).
 * ===================================================================== */
import type { ScriptLang } from './types';
import { asmFlow, type AsmFlow } from './asm-flow';
import { asmColumns, asmLoopStep, type AsmFormatChange, type AsmFormatRules } from './asm-format';
import { lineReader, type LineRead } from './asm-line';

/** a loop as it stands in a source: its label's line, the line of the jump that ends it, and the column code in no loop
 *  is at there, that of the jump which ends the last of the loops it overlaps with */
export interface AsmLoopSpan { from: number; to: number; col: number }

/** a line as it stands: the columns its label starts and ends at (-1: none) and its statement starts at (-1: none), where
 *  that is in the line, and whether it is right after its label, which may have pushed it there */
interface Row extends LineRead { raw: string; label: number; labelEnd: number; at: number; index: number; pushed: boolean }

function rowsOf(lines: readonly string[], rules: AsmFormatRules, lang: ScriptLang): (Row | null)[] {
  const read = lineReader(lines, lang), { width } = asmColumns(rules);
  return lines.map(l => {
    const raw = l.replace(/\r$/, ''), r = read(raw);
    if (!r) return null;
    const p = r.code, lead = r.cut.lead.length;
    if (!p) return { ...r, raw, label: -1, labelEnd: -1, at: -1, index: -1, pushed: false };
    const index = lead + r.cut.code.length - p.stmt.length, labels = raw.slice(lead, index).trimEnd(), label = labels ? width(r.cut.lead) : -1, labelEnd = labels ? width(labels, label) : -1;
    const at = p.kind === 'none' ? -1 : width(raw.slice(0, index));
    return { ...r, raw, label, labelEnd, at, index, pushed: at >= 0 && labelEnd >= 0 && at === labelEnd + 1 };
  });
}

/** code at the code's column: no directive that may stand at the label's, no brace alone */
const plain = (r: Row | null | undefined): r is Row => !!r && r.at >= 0 && /^(?:ins|data|call|flow)$/.test(r.code!.kind);

/** Loops of a block that overlap, or of which one begins on the line where another ends: their lines, and the one that
 *  ends last. The jump that ends it is in none of them, so that is what the others are counted from. */
interface Group<L> { from: number; to: number; block: number; last: L; all: L[] }
function groupsOf<L extends { from: number; to: number; block: number }>(loops: readonly L[]): Group<L>[] {
  const groups: Group<L>[] = [], open = new Map<number, Group<L>>();
  for (const l of [...loops].sort((a, b) => a.from - b.from)) {
    let g = open.get(l.block);
    if (!g || l.from > g.to) { g = { from: l.from, to: l.to, block: l.block, last: l, all: [] }; groups.push(g); open.set(l.block, g); }
    else if (l.to > g.to) { g.to = l.to; g.last = l; }
    g.all.push(l);
  }
  return groups;
}

/** which lines are not where code like them stands (they came from another place, or their loop is gone) */
type Astray = (line: number) => boolean;

/** The column code like that on `to` is at (in the same block, in as many loops), without what a label pushed along: the
 *  next such line's under it, else the one's before `from`; -1: there is none near. */
function likeColumn(rows: readonly (Row | null)[], flow: AsmFlow, from: number, to: number, astray: Astray): number {
  const like = (n: number) => { const x = rows[n - 1]; return plain(x) && x.label < 0 && flow.block[n - 1] === flow.block[to - 1] && flow.depth[n - 1] === flow.depth[to - 1] && !astray(n) ? x.at : -1; };
  for (let n = to + 1; n <= rows.length && n < to + 40; n++) { const c = like(n); if (c >= 0) return c; }
  for (let n = from - 1; n > 0 && n > from - 40; n--) { const c = like(n); if (c >= 0) return c; }
  return -1;
}

/** The column of the jump on `to` that ends the last of the loops from `from`: its statement's, or when its label may
 *  have pushed that along, or it came from another place, that of code like it, else the rules'. */
function endColumn(rows: readonly (Row | null)[], flow: AsmFlow, from: number, to: number, rules: AsmFormatRules, astray: Astray): number {
  const r = rows[to - 1];
  if (!r) return 0;
  if (!r.pushed && !astray(to)) return Math.max(0, r.at);
  const c = likeColumn(rows, flow, from, to, astray);
  return c >= 0 ? c : r.label >= 0 ? Math.min(r.at, r.label + rules.code) : flow.block[to - 1] ? r.at : Math.min(r.at, rules.code);
}

/** a source as it is read for its loops: once, for both of what follows */
export interface AsmLoopRead { flow: AsmFlow; rows: () => readonly (Row | null)[] }
/** `flow`: the source's, when it is read already */
export function asmLoopRead(lines: readonly string[], rules: AsmFormatRules, lang: ScriptLang, flow: AsmFlow = asmFlow(lines, lang)): AsmLoopRead {
  let rows: (Row | null)[] | null = null;
  return { flow, rows: () => (rows ??= rowsOf(lines, rules, lang)) };
}

/** The loops of a source as they stand, for asmLoopMoves to be told of when they are gone. */
export function asmLoopSpans(lines: readonly string[], rules: AsmFormatRules, lang: ScriptLang, read: AsmLoopRead = asmLoopRead(lines, rules, lang)): AsmLoopSpan[] {
  const { flow } = read, loops = flow.loops.map(l => ({ from: l.label.line, to: l.jump.line, block: l.block, col: 0 }));
  for (const g of groupsOf(loops)) { const col = endColumn(read.rows(), flow, g.from, g.to, rules, () => false); for (const l of g.all) l.col = col; }
  return loops.map(({ from, to, col }) => ({ from, to, col }));
}

/**
 * The lines to change so that the code of the source's loops stands a step in (`on`), or not. `touch`: the loops to see
 * to, with those counted from the same column (all when not given). `gone`: loops that were there and are no more, by the lines they
 * have now: their code goes out. `moved`: lines that came from another place, with the steps of the loops there. `keep`:
 * lines left as they are.
 */
export function asmLoopMoves(lines: readonly string[], rules: AsmFormatRules, lang: ScriptLang,
  o: { on: boolean; touch?: (loop: { from: number; to: number }) => boolean; gone?: readonly AsmLoopSpan[]; moved?: { from: number; to: number }; keep?: (line: number) => boolean },
  read: AsmLoopRead = asmLoopRead(lines, rules, lang)): AsmFormatChange[] {
  const { flow } = read, { block, blocks, depth } = flow, step = asmLoopStep(rules), { pad, width } = asmColumns(rules);
  const tabbed = asmColumns({ tabs: true, tabSize: rules.tabSize }).pad;
  /** white space from column `a` to `b`, of the kind there is there now */
  const padAs = (now: string, a: number, b: number) => (now.includes('\t') ? tabbed : pad)(a, b);
  const gone = (o.gone ?? []).filter(g => g.from >= 1 && g.to <= lines.length + 1 && g.to > g.from);
  if (!flow.loops.length && !gone.length && !o.moved) return [];
  const rows = read.rows();

  // ---- the loops, block by block ----
  const groups = groupsOf([
    ...flow.loops.map(l => ({ from: l.label.line, to: l.jump.line, col: -1, block: l.block, go: !o.touch || o.touch({ from: l.label.line, to: l.jump.line }) })),
    ...gone.map(g => ({ ...g, block: block[g.from - 1] ?? 0, go: true })),
  ]);
  const came = (n: number) => !!o.moved && n >= o.moved.from && n <= o.moved.to, astray: Astray = n => came(n) || gone.some(g => n >= g.from && n < g.to);

  /** by line: what its statement moves for the loops of its own block, and what all of it moves for those around that */
  const own = new Map<number, number>(), whole = new Map<number, number>();
  const aside = (r: Row) => !r.code && rules.commentLine === 'code' && !!r.cut.comment && !r.cut.open;
  for (const g of groups) {
    if (!g.all.some(l => l.go)) continue;
    const base = g.last.col < 0 ? endColumn(rows, flow, g.from, g.to, rules, astray) : g.last.col;
    /** by line from the group's first: how many of its loops the line is, or was, in */
    const many = new Int32Array(g.to - g.from + 1);
    for (const l of g.all) { many[l.from - g.from]++; many[l.to - g.from]--; }
    for (let i = 1; i < many.length; i++) many[i] += many[i - 1];
    /** what a line of the block moves: it stands a whole number of steps in, at most as many as it is, or was, in loops */
    const moveOf = (n: number): number => {
      const r = rows[n - 1], want = o.on ? depth[n - 1] * step : 0;
      if (!r) return 0;
      let at = r.at, loose = false;
      if (!r.code) { if (!aside(r)) return 0; at = width(r.cut.lead); }
      else if (r.code.kind === 'open' && !r.code.dir) {
        // (a brace alone: as the code in it stands)
        at = -1;
        const b = blocks.findIndex(x => x.line === n && x.parent === g.block);
        for (let i = n + 1; b > 0 && at < 0 && i <= rows.length && blocks[block[i - 1]].line >= n; i++) { const x = rows[i - 1]; if (block[i - 1] === b && plain(x) && !depth[i - 1] && !x.pushed) at = x.at; }
      } else if (/^(?:pre|other|none)$/.test(r.code.kind)) return 0;
      else loose = r.pushed;
      if (at < 0) return 0;
      if (loose && at < base + want) return base + want - at;
      const most = many[n - g.from] * step, is = at - base;
      return is < 0 || is % step || (is > most && !came(n)) ? (loose && !o.on && is > 0 ? -is : 0) : want - is;
    };
    const ofBlock = new Map<number, number>();
    for (let n = g.from; n < g.to; n++) {
      const d0 = own.get(n) ?? 0;
      if (block[n - 1] === g.block) { if (rows[n - 1]?.code?.kind !== 'close') { const d = moveOf(n); if (d) own.set(n, d0 + d); } continue; }
      // (in a block inside: with the line that opens it)
      let b = block[n - 1];
      while (b > 0 && blocks[b].parent !== g.block) b = blocks[b].parent;
      if (b <= 0 || blocks[b].line < g.from) continue;
      let d = ofBlock.get(b);
      if (d === undefined) ofBlock.set(b, d = moveOf(blocks[b].line));
      if (d && !(blocks[b].named && block[n - 1] === b && rows[n - 1]?.code?.kind === 'close')) whole.set(n, (whole.get(n) ?? 0) + d);
    }
  }
  // (a line that came from another place and is in no loop here: out by the steps it has from there)
  if (o.moved) for (let n = Math.max(1, o.moved.from); n <= Math.min(rows.length, o.moved.to); n++) {
    const r = rows[n - 1];
    if (!plain(r) || r.pushed || depth[n - 1] || own.has(n)) continue;
    const like = likeColumn(rows, flow, n, n, astray), more = r.at - (like >= 0 ? like : block[n - 1] ? r.at : rules.code);
    if (more > 0 && more % step === 0) own.set(n, -more);
  }
  // (a label with a brace after it stays: what was worked out for that line is for what is in the braces)
  for (const b of blocks) if (b.named) own.delete(b.line);
  if (!own.size && !whole.size) return [];

  // ---- the lines that move ----
  const changes: AsmFormatChange[] = [];
  const give = (n: number, text: string) => { if (!o.keep?.(n) && text !== rows[n - 1]!.raw) changes.push({ line: n, text: [text] }); };
  /** where a line's statement goes */
  const placed = (n: number, r: Row) => { const all = whole.get(n) ?? 0, to = r.at + all + (own.get(n) ?? 0); return Math.max(0, r.labelEnd >= 0 ? Math.max(to, r.labelEnd + all + 1) : to); };
  /** the comments alone on their lines that wait for the code under them (at a block's end: the code before them) */
  let over: number[] = [], above = 0;
  const along = (n: number) => {
    const c = rows[n - 1], to = c ? placed(n, c) : 0;
    for (const k of over) {
      const r = rows[k - 1]!, at = width(r.cut.lead), all = whole.get(k) ?? 0;
      if (rules.commentLine === 'label' ? all : c && at === c.at && to !== c.at) give(k, padAs(r.cut.lead, 0, rules.commentLine === 'label' ? Math.max(0, at + all) : to) + r.cut.comment);
    }
    over = [];
  };
  for (let n = 1; n <= lines.length; n++) {
    const r = rows[n - 1];
    if (!r) continue;
    const all = whole.get(n) ?? 0, mine = own.get(n) ?? 0;
    if (!r.code) {
      if (aside(r)) { if (all + mine) give(n, padAs(r.cut.lead, 0, Math.max(0, width(r.cut.lead) + mine + all)) + r.cut.comment); }
      else if (r.cut.comment && !r.cut.open && r.cut.lead) over.push(n);
      continue;
    }
    const k = r.code.kind;
    if (k === 'other') continue;
    if (k === 'close') { along(above); above = 0; } else if (r.at >= 0) { above = n; along(n); }
    if (!mine && !all) continue;
    const labels = r.label < 0 ? '' : padAs(r.cut.lead, 0, Math.max(0, r.label + all)) + r.raw.slice(r.cut.lead.length, r.index).trimEnd();
    let out = labels;
    if (r.at >= 0) out += padAs(/\s*$/.exec(r.raw.slice(0, r.index))![0], labels ? r.labelEnd + all : 0, placed(n, r)) + r.code.stmt;
    if (r.cut.comment) {
      const at = width(out), was = width(r.raw.slice(0, r.cut.lead.length + r.cut.code.length + r.cut.gap.length));
      // (one that the code had pushed along goes back to its column when there is room for it again)
      const col = was > rules.comment && r.cut.gap.length === 1 ? rules.comment : was;
      out += (rules.comment > 0 ? (at < col ? padAs(r.cut.gap, at, col) : ' ') : r.cut.gap || ' ') + r.cut.comment;
    }
    give(n, out);
  }
  along(above);
  return changes.sort((a, b) => a.line - b.line);
}
