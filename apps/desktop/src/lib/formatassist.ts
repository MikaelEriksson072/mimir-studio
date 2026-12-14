/* Format assist (spec 10.7): what its editors share that needs no editor. Which lines a paste put text in, and where
 * the caret is once lines are laid out. No part of the window in it (test/ reads it with the node tsconfig). */
import type { AsmFormatChange } from '@mimir/core';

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
