/* Format assist in an editor (spec 10.7): a line typed in is laid out by the user's rules as the caret leaves it
 * (Return, the arrow keys, a click …), and lines pasted in are laid out as they come. The Assembler's two editors and
 * the Scripts tab's (a 6510 script) have it: each says whether it is on and by which rules its text is laid out. */
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { asmFormat, type AsmFormatRules, type ScriptLang } from '@mimir/core';
import { caretAfterFormat, pastedLines } from '../lib/formatassist';

export interface FormatAssistHost {
  /** format assist is on */
  on: () => boolean;
  /** the rules and the language the editor's text is laid out by now, or null when it is not a text that is laid out
   *  (a file read from outside the project, a text that is no source, a script in JavaScript) */
  target: (editor: Monaco.editor.IStandaloneCodeEditor) => { rules: AsmFormatRules; lang: ScriptLang } | null;
}

/** what "laid out now" did: the lines it was asked of and how many of them changed */
export interface FormatNow { from: number; to: number; whole: boolean; changed: number }

/** The lines selected, or with none the whole text, laid out by the rules, as one undo step (Shift+Alt+F, the Format
 *  menu): whether format assist is on or not. */
export function formatLinesNow(monaco: typeof Monaco, editor: Monaco.editor.IStandaloneCodeEditor, rules: AsmFormatRules, lang: ScriptLang): FormatNow | null {
  const model = editor.getModel();
  if (!model) return null;
  const s = editor.getSelection(), whole = !s || s.isEmpty(), lines = model.getLinesContent();
  const from = whole ? 1 : s.startLineNumber, to = whole ? lines.length : s.endColumn === 1 && s.endLineNumber > s.startLineNumber ? s.endLineNumber - 1 : s.endLineNumber;
  const { changes } = asmFormat(lines, rules, lang, { from, to });
  if (changes.length) {
    editor.pushUndoStop();
    editor.executeEdits('mimir.format', changes.map(c => ({ range: new monaco.Range(c.line, 1, c.line, lines[c.line - 1].length + 1), text: c.text.join('\n') })));
    editor.pushUndoStop();
  }
  return { from, to, whole, changed: changes.length };
}

/** Format assist set up in `editor`, for as long as the editor is. */
export function attachFormatAssist(monaco: typeof Monaco, editor: Monaco.editor.IStandaloneCodeEditor, host: FormatAssistHost): void {
  /** format assist is changing the text itself: not something typed in a line */
  let own = false;
  const target = () => (host.on() && editor.getModel() ? host.target(editor) : null);
  const put = (edits: Monaco.editor.IIdentifiedSingleEditOperation[], after: Monaco.Selection[]) => {
    own = true;
    try {
      editor.pushUndoStop();
      editor.executeEdits('mimir.format-assist', edits, after);
      editor.pushUndoStop();
    } finally { own = false; }
  };

  /** Return was typed. The line left is laid out by the rules, and the new line starts at the column its code goes in
   *  (a `}` the editor put under it at its own). An undo step of its own: Ctrl+Z takes the layout back and leaves the
   *  new line. */
  const onReturn = () => {
    const t = target(), model = editor.getModel(), sels = editor.getSelections();
    if (!t || !model || !sels?.length || sels.some(s => !s.isEmpty())) return;
    const lines = model.getLinesContent();
    const edits: Monaco.editor.IIdentifiedSingleEditOperation[] = [], after: Monaco.Selection[] = [];
    let grown = 0;
    for (const n of [...new Set(sels.map(s => s.positionLineNumber))].sort((a, b) => a - b)) {
      if (n < 2) { after.push(new monaco.Selection(n, 1, n, 1)); continue; }
      const blank = !lines[n - 1].trim(), closer = blank && /^\s*\}/.test(lines[n] ?? '');
      const r = asmFormat(lines, t.rules, t.lang, { from: n - 1, to: closer ? n + 1 : n - 1, indentAt: n });
      const left = r.changes.find(c => c.line === n - 1), under = r.changes.find(c => c.line === n + 1);
      if (left) edits.push({ range: new monaco.Range(n - 1, 1, n - 1, lines[n - 2].length + 1), text: left.text.join('\n') });
      grown += left ? left.text.length - 1 : 0;
      const cur = /^[ \t]*/.exec(lines[n - 1])![0], ind = r.indent ?? cur;
      if (ind !== cur) edits.push({ range: new monaco.Range(n, 1, n, cur.length + 1), text: ind });
      if (under) edits.push({ range: new monaco.Range(n + 1, 1, n + 1, lines[n].length + 1), text: under.text.join('\n') });
      after.push(new monaco.Selection(n + grown, ind.length + 1, n + grown, ind.length + 1));
    }
    if (edits.length) put(edits, after);
  };

  /** The caret left line `n`, typed in, for another line (the arrow keys, Page Up, Ctrl+End, a click, Go to line …).
   *  It is laid out as Return lays it out, and the caret stays where it was put (a line lower when it is below a label
   *  that got a line of its own). An undo step of its own, as Return's. */
  const onLeave = (n: number) => {
    const t = target(), model = editor.getModel(), at = editor.getPosition();
    if (!t || !model || !at || at.lineNumber === n || n > model.getLineCount()) return;
    const lines = model.getLinesContent();
    const c = asmFormat(lines, t.rules, t.lang, { from: n, to: n }).changes.find(x => x.line === n);
    if (!c) return;
    const line = at.lineNumber + (at.lineNumber > n ? c.text.length - 1 : 0);
    put([{ range: new monaco.Range(n, 1, n, lines[n - 1].length + 1), text: c.text.join('\n') }], [new monaco.Selection(line, at.column, line, at.column)]);
  };

  /** Lines were pasted in (`c`: the paste as the text's change). Each line the paste put text in is laid out, the one
   *  the caret is in too, where it stays at the same place in the text. An undo step of its own: Ctrl+Z takes the
   *  layout back and leaves the lines as they were pasted. Several carets, or a selection left: nothing is laid out. */
  const onPaste = (c: Monaco.editor.IModelContentChange) => {
    const t = target(), model = editor.getModel(), sels = editor.getSelections();
    const span = pastedLines({ startLine: c.range.startLineNumber, startColumn: c.range.startColumn, endLine: c.range.endLineNumber, endColumn: c.range.endColumn, text: c.text });
    if (!t || !model || !span || sels?.length !== 1 || !sels[0].isEmpty()) return;
    const lines = model.getLinesContent(), at = sels[0].getPosition();
    const { changes } = asmFormat(lines, t.rules, t.lang, { from: span.from, to: Math.min(span.to, lines.length) });
    if (!changes.length) return;
    const to = caretAfterFormat(lines, changes, at.lineNumber, at.column);
    put(changes.map(x => ({ range: new monaco.Range(x.line, 1, x.line, lines[x.line - 1].length + 1), text: x.text.join('\n') })), [new monaco.Selection(to.line, to.column, to.line, to.column)]);
  };

  // (onDidType: what the keyboard typed, after it is in the text; not a paste, an undo or an edit of Mimir's. It is
  // the editor's own event for formatting as one types, which its typings leave out)
  (editor as unknown as { onDidType?: (l: (text: string) => void) => Monaco.IDisposable }).onDidType?.(text => { if (text === '\n' || text === '\r\n') onReturn(); });
  // … and a line typed in is laid out too as the caret leaves it, whatever takes it to another line: the arrow keys,
  // Page Up, Ctrl+End, a click, Go to line, a problem or a label gone to. `typedIn` is the line the caret is in once
  // something was typed, taken away or pasted in it: not a Return, which lays out by itself; not an undo, so that a
  // layout taken back stays back; not whole lines taken away, which leaves the caret in a line nothing was typed in;
  // not a change elsewhere in the file. A line only passed is left as it is. While something is selected, or there
  // are several carets, the layout waits (the selection's ends are in the text it would move); and one the mouse
  // asks for waits until its button is let go, so that no text moves under a drag.
  let typedIn: { uri: string; line: number } | null = null;
  /** the text's last change, when it was one change of the user's: a paste's, when the editor says one was made */
  let last: { version: number; change: Monaco.editor.IModelContentChange } | null = null;
  const left = () => {
    const was = typedIn, m = editor.getModel(), sels = editor.getSelections();
    if (!was || !m || sels?.length !== 1 || !sels[0].isEmpty() || sels[0].positionLineNumber === was.line) return;
    typedIn = null;
    if (was.uri === m.uri.toString()) onLeave(was.line);
  };
  editor.onDidChangeModelContent(e => {
    if (own) return;
    const m = editor.getModel(), c = e.changes.length === 1 ? e.changes[0] : null, sel = editor.getSelection(), r = c?.range;
    const users = !e.isUndoing && !e.isRedoing && !e.isFlush;
    last = c && users ? { version: e.versionId, change: c } : null;
    const here = !!c && !!r && !!sel && !c.text.includes('\n') && sel.startLineNumber <= r.endLineNumber && sel.endLineNumber >= r.startLineNumber;
    const wholeLines = !!m && !!c && !!r && c.text === '' && r.endLineNumber > r.startLineNumber && ((r.startColumn === 1 && r.endColumn === 1) || m.getLineMaxColumn(r.startLineNumber) === r.startColumn);
    typedIn = m && r && here && !wholeLines && host.on() && users ? { uri: m.uri.toString(), line: r.startLineNumber } : null;
  });
  editor.onDidChangeModel(() => { typedIn = null; last = null; });
  editor.onDidChangeCursorSelection(e => {
    if (!typedIn) return;
    if (e.source === 'mouse') window.addEventListener('mouseup', () => setTimeout(left, 0), { once: true, capture: true });
    else left();
  });
  // lines pasted in (Ctrl+V, Shift+Insert, the menu's Paste): the editor says so once they are in the text, and the
  // change before it is theirs
  editor.onDidPaste(() => {
    const m = editor.getModel(), was = last;
    last = null;
    if (m && was && was.version === m.getVersionId()) onPaste(was.change);
  });
}
