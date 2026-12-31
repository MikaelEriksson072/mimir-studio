/* Format assist in an editor (spec 10.7): a line typed in is laid out by the user's rules as the caret leaves it
 * (Return, the arrow keys, a click …), and lines pasted in are laid out as they come. With the rule *loops* the code of a
 * loop goes a step in as the loop comes to be, and out again when it is no more. The Assembler's two editors and the
 * Scripts tab's (a 6510 script) have it: each says whether it is on and by which rules its text is laid out. */
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { asmFormat, asmLoopMoves, asmLoopSpans, type AsmFormatChange, type AsmFormatRules, type ScriptLang } from '@mimir/core';
import { assistChanges, caretAfterFormat, heldSpans, holdLoops, lineEdit, moveHeld, pastedLines, touchedLines, type AssistWork, type HeldLoop, type PasteChange } from '../lib/formatassist';

export interface FormatAssistHost {
  /** a line is laid out as it is left (the rule *loops* is seen to without it too) */
  on: () => boolean;
  /** the rules and the language the editor's text is laid out by now, or null when it is not a text that is laid out
   *  (a file read from outside the project, a text that is no source, a script in JavaScript) */
  target: (editor: Monaco.editor.IStandaloneCodeEditor) => { rules: AsmFormatRules; lang: ScriptLang } | null;
}
export interface FormatAssist { /** the rules have changed: the loops as they stand now are those it goes on from */ refresh: () => void }

/** what "laid out now" did: the lines it was asked of and how many of them changed */
export interface FormatNow { from: number; to: number; whole: boolean; changed: number }

/** changes of whole lines as the editor's edits, each of what differs in its line */
const editsOf = (monaco: typeof Monaco, lines: readonly string[], changes: readonly AsmFormatChange[]): Monaco.editor.IIdentifiedSingleEditOperation[] => changes.map(c => {
  const e = lineEdit(lines[c.line - 1], c.text.join('\n'));
  return { range: new monaco.Range(c.line, e.a + 1, c.line, e.b + 1), text: e.text };
});

/** a change of the text as the editor tells it, for lib/formatassist.ts */
const changeOf = (c: Monaco.editor.IModelContentChange): PasteChange => ({ startLine: c.range.startLineNumber, startColumn: c.range.startColumn, endLine: c.range.endLineNumber, endColumn: c.range.endColumn, text: c.text });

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

/** The code of every loop of the text a step in (`on`), or out again, as one undo step, when the rule *loops* is
 *  switched; the rest of the text is left as it stands. Returns how many lines moved. */
export function moveLoopsNow(monaco: typeof Monaco, editor: Monaco.editor.IStandaloneCodeEditor, rules: AsmFormatRules, lang: ScriptLang, on: boolean): number {
  const model = editor.getModel();
  if (!model || editor.getOption(monaco.editor.EditorOption.readOnly)) return 0;
  const lines = model.getLinesContent(), changes = asmLoopMoves(lines, rules, lang, { on });
  if (changes.length) {
    editor.pushUndoStop();
    editor.executeEdits('mimir.format-loops', editsOf(monaco, lines, changes));
    editor.pushUndoStop();
  }
  return changes.length;
}

/** Format assist set up in `editor`, for as long as the editor is. */
export function attachFormatAssist(monaco: typeof Monaco, editor: Monaco.editor.IStandaloneCodeEditor, host: FormatAssistHost): FormatAssist {
  /** format assist is changing the text itself: not something typed in a line */
  let own = false;
  const target = () => {
    const t = editor.getModel() ? host.target(editor) : null, layout = host.on();
    return t && (layout || t.rules.loops) ? { ...t, layout } : null;
  };
  const put = (edits: Monaco.editor.IIdentifiedSingleEditOperation[], after?: Monaco.Selection[]) => {
    own = true;
    try {
      editor.pushUndoStop();
      editor.executeEdits('mimir.format-assist', edits, after);
      editor.pushUndoStop();
    } finally { own = false; }
  };

  // ---- the loops (the rule *loops*): as they stood when they were read last, on the lines they have now ----
  let held: HeldLoop[] = [], later = 0;
  /** the lines changed since, however that was done, and whether lines were put in */
  let touched: { from: number; to: number } | null = null, brought = false;
  const settle = () => {
    clearTimeout(later); later = 0; touched = null; brought = false;
    const t = target(), lines = t?.rules.loops ? editor.getModel()!.getLinesContent() : null;
    held = t && lines ? holdLoops(lines, asmLoopSpans(lines, t.rules, t.lang)) : [];
  };
  /** what lines changed do to the text, done by `give` when there is anything; the loops are then as it left them */
  const assist = (lines: readonly string[], t: NonNullable<ReturnType<typeof target>>, o: Omit<AssistWork, 'was' | 'layout'> & { layout?: boolean }, give: (changes: AsmFormatChange[]) => void) => {
    const done = assistChanges(lines, t.rules, t.lang, { layout: t.layout, ...o, was: t.rules.loops ? heldSpans(held) : [] });
    if (done.changes.length) give(done.changes);
    clearTimeout(later); later = 0; touched = null; brought = false; held = done.held;
  };

  /** Return was typed. The line left is laid out by the rules, and the new line starts at the column its code goes in
   *  (a `}` the editor put under it at its own). An undo step of its own: Ctrl+Z takes the layout back and leaves the
   *  new line. */
  const onReturn = () => {
    const t = target(), model = editor.getModel(), sels = editor.getSelections();
    if (!t || !model || !sels?.length || sels.some(s => !s.isEmpty())) return;
    const lines = model.getLinesContent();
    if (sels.length === 1) {
      const n = sels[0].positionLineNumber;
      if (n < 2) return;
      const closer = !lines[n - 1].trim() && /^\s*\}/.test(lines[n] ?? '');
      assist(lines, t, { from: n - 1, to: closer ? n + 1 : n - 1, begun: n }, changes => {
        const to = n + changes.reduce((k, c) => k + (c.line < n ? c.text.length - 1 : 0), 0), text = changes.find(c => c.line === n)?.text[0] ?? lines[n - 1], col = /^[ \t]*/.exec(text)![0].length + 1;
        put(editsOf(monaco, lines, changes), [new monaco.Selection(to, col, to, col)]);
      });
      return;
    }
    // (several carets: each line left is laid out; the loops wait for the next line left)
    if (!t.layout) return;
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
   *  It is laid out as Return lays it out, and the caret stays where it was put in the text (a line lower when it is
   *  below a label that got a line of its own). An undo step of its own, as Return's. */
  const onLeave = (n: number) => {
    const t = target(), model = editor.getModel(), at = editor.getPosition();
    if (!t || !model || !at || at.lineNumber === n || n > model.getLineCount()) return;
    const lines = model.getLinesContent();
    assist(lines, t, { from: n, to: n }, changes => {
      const to = caretAfterFormat(lines, changes, at.lineNumber, at.column);
      put(editsOf(monaco, lines, changes), [new monaco.Selection(to.line, to.column, to.line, to.column)]);
    });
  };

  /** Lines were pasted in (`c`: the paste as the text's change). Each line the paste put text in is laid out, the one
   *  the caret is in too, where it stays at the same place in the text. An undo step of its own: Ctrl+Z takes the
   *  layout back and leaves the lines as they were pasted. Several carets, or a selection left: nothing is laid out. */
  const onPaste = (c: Monaco.editor.IModelContentChange) => {
    const t = target(), model = editor.getModel(), sels = editor.getSelections();
    const span = pastedLines(changeOf(c));
    if (!t || !model || !span || sels?.length !== 1 || !sels[0].isEmpty()) return;
    const lines = model.getLinesContent(), at = sels[0].getPosition();
    assist(lines, t, { from: span.from, to: Math.min(span.to, lines.length), moved: true }, changes => {
      const to = caretAfterFormat(lines, changes, at.lineNumber, at.column);
      put(editsOf(monaco, lines, changes), [new monaco.Selection(to.line, to.column, to.line, to.column)]);
    });
  };

  /** Lines were taken away, moved or put in otherwise (Ctrl+X, Alt+Down, a line commented out …): nothing was typed in a
   *  line that is laid out, but loops may have come to be, have other lines in them, or be no more. */
  const onMoved = () => {
    later = 0;
    const t = target(), model = editor.getModel();
    if (!t?.rules.loops || !model || typedIn) return;
    const lines = model.getLinesContent();
    assist(lines, t, { ...touched, moved: brought, layout: false }, changes => put(editsOf(monaco, lines, changes)));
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
    const did = e.changes.map(changeOf);
    held = moveHeld(held, did);
    if (own) return;
    const m = editor.getModel(), c = e.changes.length === 1 ? e.changes[0] : null, sel = editor.getSelection(), r = c?.range;
    const users = !e.isUndoing && !e.isRedoing && !e.isFlush;
    last = c && users ? { version: e.versionId, change: c } : null;
    const here = !!c && !!r && !!sel && !c.text.includes('\n') && sel.startLineNumber <= r.endLineNumber && sel.endLineNumber >= r.startLineNumber;
    const wholeLines = !!m && !!c && !!r && c.text === '' && r.endLineNumber > r.startLineNumber && ((r.startColumn === 1 && r.endColumn === 1) || m.getLineMaxColumn(r.startLineNumber) === r.startColumn);
    typedIn = m && r && here && !wholeLines && target() && users ? { uri: m.uri.toString(), line: r.startLineNumber } : null;
    // (the loops, once the change is done: what the user did to lines here is seen to, any other change is taken as it is)
    clearTimeout(later); later = 0;
    touched = touchedLines(touched, did);
    brought ||= did.some(c => c.text.includes('\n'));
    if (!typedIn && target()?.rules.loops) later = window.setTimeout(users && editor.hasTextFocus() ? onMoved : settle, 0);
  });
  editor.onDidChangeModel(() => { typedIn = null; last = null; settle(); });
  // (the file may have been changed in the other editor)
  editor.onDidFocusEditorText(() => { if (!typedIn && !later) settle(); });
  editor.onDidDispose(() => clearTimeout(later));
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
  return { refresh: () => { if (!typedIn) settle(); } };
}
