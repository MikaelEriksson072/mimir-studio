/* Format assist (spec 10.7): what its editors share that needs no editor. Which lines a paste put text in, what lines
 * typed in change, themselves and in the loops around them, and where the caret is once they are laid out. No part of
 * the window in it (test/ reads it with the node tsconfig). */
import { asmColumns, asmFlow, asmFormat, asmLoopMoves, asmLoopRead, asmLoopSpans, type AsmFormatChange, type AsmFormatRules, type AsmLoopSpan, type ScriptLang } from '@mimir/core';

/** a change of the text as the editor tells it: the range it took the place of (as it was before) and the text put in */
export interface PasteChange { startLine: number; startColumn: number; endLine: number; endColumn: number; text: string }

/** The lines (1-based, as they are after the change) that a paste of several lines put text in, or null when it put in
 *  no line break (a line pasted into is a line typed in: laid out as the caret leaves it). The first is the line the
 *  paste began in, with what stood before the caret; the last is the line its text ended in, with what stood after:
 *  left out when the paste ended with a line break in front of a whole line, which is as it was. */
export function pastedLines(c: PasteChange): { from: number; to: number } | null {
  const parts = c.text.split(/\r\n|\r|\n/), breaks = parts.length - 1;
  if (!breaks) return null;
  const empty = c.startLine === c.endLine && c.startColumn === c.endColumn;
  const lastAsWas = parts[breaks] === '' && c.startColumn === 1 && (empty || c.endColumn === 1);
  const to = c.startLine + breaks - (lastAsWas ? 1 : 0);
  return to < c.startLine ? null : { from: c.startLine, to };
}

/** The lines something was put in, moved or taken away at since `were` was said (the lines as they are after `changes`,
 *  which the editor gives from the end of the text to its beginning). White space put in a line or taken out of it is
 *  not told of: lines moved to a column of their own by hand. */
export function touchedLines(were: { from: number; to: number } | null, changes: readonly PasteChange[]): { from: number; to: number } | null {
  let at = were;
  for (const c of changes) {
    const breaks = c.text.split(/\r\n|\r|\n/).length - 1, by = breaks - (c.endLine - c.startLine), end = c.startLine + breaks;
    if (at) at = { from: at.from > c.endLine ? at.from + by : Math.min(at.from, c.startLine), to: at.to > c.endLine ? at.to + by : at.to >= c.startLine ? end : at.to };
    if (!breaks && c.startLine === c.endLine && !c.text.trim()) continue;
    at = at ? { from: Math.min(at.from, c.startLine), to: Math.max(at.to, end) } : { from: c.startLine, to: end };
  }
  return at;
}

/** a loop as it stood when it was read, and where its first and last lines are since: where their text starts, which goes
 *  along with the text whatever is done to it */
export interface HeldLoop { from: [line: number, column: number]; to: [line: number, column: number]; col: number }
/** the loops of `lines`, to be held on to */
export const holdLoops = (lines: readonly string[], loops: readonly AsmLoopSpan[]): HeldLoop[] => {
  const at = (n: number): [number, number] => [n, /^\s*/.exec(lines[n - 1])![0].length + 1];
  return loops.map(l => ({ from: at(l.from), to: at(l.to), col: l.col }));
};
/** The loops held, after `changes` (as the editor gives them, from the end of the text to its beginning). An end whose
 *  text was taken away is where what followed it is: on the next line, when it went with the line break before it. */
export function moveHeld(loops: readonly HeldLoop[], changes: readonly PasteChange[]): HeldLoop[] {
  const by = changes.map(c => { const parts = c.text.split(/\r\n|\r|\n/), breaks = parts.length - 1; return { ...c, breaks, last: breaks ? parts[breaks].length + 1 : c.startColumn + c.text.length }; });
  const move = (p: HeldLoop['from']): HeldLoop['from'] => {
    let [line, col] = p;
    for (const c of by) {
      if (line > c.endLine) line += c.breaks - (c.endLine - c.startLine);
      else if (line === c.endLine && col >= c.endColumn) { col += c.last - c.endColumn; line = c.startLine + c.breaks; }
      else if (line > c.startLine && c.startColumn > 1) { line = c.startLine + 1; col = 1; }
      else if (line > c.startLine || (line === c.startLine && col > c.startColumn)) { line = c.startLine; col = c.startColumn; }
    }
    return [line, col];
  };
  return changes.length ? loops.map(l => ({ from: move(l.from), to: move(l.to), col: l.col })) : [...loops];
}
/** the lines the loops held are on now (one whose ends have come together is no loop) */
export const heldSpans = (loops: readonly HeldLoop[]): AsmLoopSpan[] => loops.flatMap(l => (l.to[0] > l.from[0] ? [{ from: l.from[0], to: l.to[0], col: l.col }] : []));

/** what format assist does to a source after lines were typed in, pasted, taken away or moved */
export interface AssistWork {
  /** the lines `from`..`to` were typed in, pasted or moved (none: nothing was, or it was only white space) */
  from?: number; to?: number;
  /** they are laid out by the rules (without it only the loops are seen to, when the rules have `loops`) */
  layout: boolean;
  /** they came from another place in the source (moved, copied), with the steps of the loops they were in there */
  moved?: boolean;
  /** the line Return began: it starts at the column its code goes in */
  begun?: number;
  /** the loops as they were before, by the lines they have now */
  was: readonly AsmLoopSpan[];
}
/** what it does: the changes of the lines, and with the rule *loops* the loops as they are after them, to be held */
export interface AssistDone { changes: AsmFormatChange[]; held: HeldLoop[] }

/**
 * The changes of a source's lines after such an edit, as one: the lines typed in laid out by the rules, and with the
 * rule *loops* the code a step in in the loops that are new or that the lines are in, and out again where a loop is no
 * more. Every other loop is left as it stands.
 */
export function assistChanges(lines: readonly string[], rules: AsmFormatRules, lang: ScriptLang, o: AssistWork): AssistDone {
  const { from = 0, to = 0, begun = 0 } = o, now: string[][] = lines.map(l => [l]);
  const flow = rules.loops ? asmFlow(lines, lang) : undefined;
  let held: HeldLoop[] = [];
  if (o.layout && from) {
    const r = asmFormat(lines, rules, lang, { from, to, ...(begun ? { indentAt: begun } : {}), ...(flow ? { flow } : {}) });
    for (const c of r.changes) if (c.line !== begun) now[c.line - 1] = c.text;
    if (begun && r.indent !== null) now[begun - 1] = [r.indent + lines[begun - 1].trimStart()];
  }
  if (rules.loops) {
    // (the lines as they are laid out: one whose label got a line of its own is two)
    // (what jumps where is as it was, on the same lines when none became two: a long source is not read again for it)
    const flat = now.flat(), read = asmLoopRead(flat, rules, lang, flat.length === lines.length ? flow : undefined);
    const at: number[] = [], of: [line: number, part: number][] = [];
    now.forEach((t, i) => { at.push(of.length + 1); t.forEach((_, k) => of.push([i, k])); });
    const key = (l: { from: number; to: number }) => `${l.from}:${l.to}`, last = lines.length;
    const was = o.was.map(l => ({ ...l, from: at[l.from - 1] ?? flat.length + 1, to: l.to > last ? flat.length + 1 : at[l.to - 1] + now[l.to - 1].length - 1 }));
    const is = new Set(read.flow.loops.map(l => key({ from: l.label.line, to: l.jump.line }))), had = new Set(was.map(key));
    const a = from ? at[from - 1] : Infinity, b = from ? at[Math.min(to, last) - 1] + now[Math.min(to, last) - 1].length - 1 : -Infinity;
    const moves = asmLoopMoves(flat, rules, lang, {
      on: true, gone: was.filter(l => !is.has(key(l))), touch: l => !had.has(key(l)) || (l.from <= b && l.to >= a), ...(o.moved && from ? { moved: { from: a, to: b } } : {}),
      keep: n => o.layout && ((n >= a && n <= b) || (begun > 0 && of[n - 1][0] === begun - 1)),
    }, read);
    for (const m of moves) { const [i, k] = of[m.line - 1]; now[i] = now[i].map((t, x) => (x === k ? m.text[0] : t)); }
    // (an empty line begun under a line that went in goes in with it: Return gave it that line's white space, tabs too)
    if (begun > 1 && !o.layout && !lines[begun - 1].trim()) {
      const { width, pad } = asmColumns({ ...rules, tabs: rules.tabs || lines[begun - 1].includes('\t') }), lead = (t: string) => width(/^[ \t]*/.exec(t)![0]), by = lead(now[begun - 2][0]) - lead(lines[begun - 2]);
      if (by) now[begun - 1] = [pad(0, Math.max(0, lead(lines[begun - 1]) + by))];
    }
    const after = now.flat();
    held = holdLoops(after, asmLoopSpans(after, rules, lang, asmLoopRead(after, rules, lang, read.flow)));
  }
  const out: AsmFormatChange[] = [];
  now.forEach((t, i) => { if (t.length !== 1 || t[0] !== lines[i]) out.push({ line: i + 1, text: t }); });
  return { changes: out, held };
}

/** What of a line changes, so that an edit leaves the rest of it, and what is selected there, alone: the text `to` in the
 *  place of the columns `a`..`b` (from 0). */
export function lineEdit(was: string, to: string): { a: number; b: number; text: string } {
  const most = Math.min(was.length, to.length);
  let a = 0, z = 0;
  while (a < most && was[a] === to[a]) a++;
  while (z < most - a && was[was.length - 1 - z] === to[to.length - 1 - z]) z++;
  return { a, b: was.length - z, text: to.slice(a, to.length - z) };
}

/** Where a caret at `line`, `column` (1-based, in `lines` as they were) is once `changes` are made. Lines above it that
 *  became two (a label given a line of its own) move it down. In a line that was laid out itself it stays at the same
 *  place in the text: at the line's end when it was there, else after the same character (before the same one when
 *  white space was in front of it), as only white space and case change. */
export function caretAfterFormat(lines: readonly string[], changes: readonly AsmFormatChange[], line: number, column: number): { line: number; column: number } {
  let grown = 0;
  for (const c of changes) if (c.line < line) grown += c.text.length - 1;
  const own = changes.find(c => c.line === line);
  if (!own || !own.text.length) return { line: line + grown, column };
  const was = lines[line - 1] ?? '', before = was.slice(0, column - 1), last = own.text.length - 1;
  const end = { line: line + grown + last, column: own.text[last].length + 1 };
  if (!was.slice(column - 1).trim()) return end;
  // the characters in front of the caret that are not white space: as many are in front of it after
  const n = before.replace(/\s/g, '').length, after = n > 0 && !/\s$/.test(before);
  let seen = 0;
  for (let i = 0; i < own.text.length; i++) {
    const t = own.text[i];
    for (let k = 0; k < t.length; k++) {
      if (/\s/.test(t[k])) continue;
      if (!after && seen === n) return { line: line + grown + i, column: k + 1 };
      seen++;
      if (after && seen === n) return { line: line + grown + i, column: k + 2 };
    }
  }
  return end;
}
