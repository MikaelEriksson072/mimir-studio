/* Kick Assembler's block comment as it is typed (spec 10.7, Blockkommentaren stängs av sig själv): `/*` typed gets
 * its `*\/` after the caret, by the language's auto-closing pair (kickass-language.ts: not in a comment or a string, and
 * only where Monaco closes a bracket: at the line's end, before white space or a closing character, not before a word).
 * Monaco takes a pair it put in away with Backspace, and types over its closing character, only for pairs of one
 * character; for this pair it is done here, as for a bracket, in every editor of the language (the Assembler's two, the
 * Scripts tab's):
 * - Backspace right after the `/*`, nothing between it and the `*\/` put in, takes the `*` and the `*\/` (left: `/`), so
 *   that no `/*\/` is left to make the rest of the file a comment;
 * - a `*\/` typed before the `*\/` put in closes the comment there, and the one put in goes (no `*\/*\/`, which Kick
 *   Assembler refuses).
 * Only a `*\/` the editor put in, while a caret is in its comment: one typed, pasted or there before is the user's. */
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { KICKASS } from './kickass-language';

/** the parts of Monaco's model that read its tokens (not in its API; its own auto-closing reads them so) */
interface Tokens {
  tokenization?: {
    forceTokenization(line: number): void;
    getLineTokens(line: number): { findTokenIndexAtOffset(offset: number): number; getStandardTokenType(index: number): number };
  };
}
/** Monaco's StandardTokenType.Comment */
const COMMENT = 1;

export function registerBlockCommentPair(monaco: typeof Monaco): void {
  monaco.editor.onDidCreateEditor(editor => attach(monaco, editor));
}

function attach(monaco: typeof Monaco, editor: Monaco.editor.ICodeEditor): void {
  const { Range, Selection } = monaco;
  /** each comment whose `*\/` the editor put in, from its `/*` to that `*\/` (the start can move: format assist lays the
   *  `/*`'s line out anew) */
  const put = editor.createDecorationsCollection();
  const options: Monaco.editor.IModelDecorationOptions = { stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges };
  const ours = () => { const m = editor.getModel(); return m && m.getLanguageId() === KICKASS && !editor.getOption(monaco.editor.EditorOption.readOnly) ? m : null; };
  /** the comments still ending in the `*\/` put in */
  const live = (m: Monaco.editor.ITextModel) => put.getRanges().filter(r => !r.isEmpty() && m.getValueInRange(r).endsWith('*/'));
  const keep = (rs: Monaco.IRange[]) => put.set(rs.map(range => ({ range, options })));
  /** the comment whose `*\/` stands right after `p` */
  const closedAt = (rs: Monaco.Range[], p: Monaco.Position) => rs.find(r => r.endLineNumber === p.lineNumber && r.endColumn === p.column + 2);
  const text = (m: Monaco.editor.ITextModel, line: number, from: number, to: number) => m.getValueInRange(new Range(line, Math.max(1, from), line, to));

  /** the last change was Monaco's pair put in: `*` typed after a `/`, and `*\/` with it (at each caret) */
  let paired = false;
  editor.onDidChangeModelContent(e => { paired = !e.isUndoing && !e.isRedoing && !e.isFlush && e.changes.length > 0 && e.changes.every(c => c.text === '**/' && c.rangeLength === 0); });
  editor.onDidChangeModel(() => { put.clear(); paired = false; });
  // (onDidType: what the keyboard typed, once it is in the text; not a paste or an undo)
  (editor as unknown as { onDidType?: (l: (text: string) => void) => Monaco.IDisposable }).onDidType?.(typed => {
    const m = ours(), sels = editor.getSelections();
    const was = paired; paired = false;
    if (!m || !sels) return;
    if (typed === '*' && was) {
      const add = sels.filter(s => s.isEmpty() && text(m, s.positionLineNumber, s.positionColumn - 2, s.positionColumn) === '/*' && text(m, s.positionLineNumber, s.positionColumn, s.positionColumn + 2) === '*/')
        .map(s => new Range(s.positionLineNumber, s.positionColumn - 2, s.positionLineNumber, s.positionColumn + 2));
      if (add.length) keep([...live(m), ...add]);
      return;
    }
    if (typed !== '/') return;
    // (Monaco puts the `*\/` in only on a line whose tokens it has, or can get by tokenizing that line alone: after
    // format assist laid out the line above, it has not until its tokenizer, which waits while keys come, has caught
    // up, and a `*` typed at once got no `*\/`. The `/` typed asks for them, a line or two)
    const tok = (m as unknown as Tokens).tokenization;
    if (!tok) return;
    for (const s of sels) tok.forceTokenization(s.positionLineNumber);
    // `*\/` typed before the one put in: when the comment ends at what was typed (the tokens after it are no comment's,
    // as Kick Assembler reads it: `/*\/` does not end a comment, `/* a/*\/` does), the one put in goes
    const rs = live(m);
    if (!rs.length) return;
    const gone: Monaco.Range[] = [];
    for (const s of sels) {
      const p = s.getPosition(), r = s.isEmpty() ? closedAt(rs, p) : undefined;
      if (!r || text(m, p.lineNumber, p.column - 2, p.column) !== '*/') continue;
      const line = tok.getLineTokens(p.lineNumber);
      if (line.getStandardTokenType(line.findTokenIndexAtOffset(p.column - 1)) !== COMMENT) gone.push(r);
    }
    if (!gone.length) return;
    keep(rs.filter(r => !gone.includes(r)));
    editor.executeEdits('mimir.block-comment', gone.map(r => ({ range: new Range(r.endLineNumber, r.endColumn - 2, r.endLineNumber, r.endColumn), text: '' })));
  });
  // Backspace in `/*|*\/` put in: the `*` and the `*\/` go together (at every caret, or Backspace is Monaco's)
  editor.onKeyDown(ev => {
    if (ev.keyCode !== monaco.KeyCode.Backspace || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    const m = ours(), sels = editor.getSelections();
    if (!m || !sels?.length) return;
    const rs = live(m);
    if (!rs.length) return;
    const pairs = sels.map(s => {
      const p = s.getPosition(), r = s.isEmpty() ? closedAt(rs, p) : undefined;
      return r && r.startLineNumber === p.lineNumber && r.startColumn === p.column - 2 && m.getValueInRange(r) === '/**/' ? r : null;
    });
    if (pairs.some(r => !r)) return;
    ev.preventDefault(); ev.stopPropagation();
    keep(rs.filter(r => !pairs.includes(r)));
    editor.pushUndoStop();
    editor.executeEdits('mimir.block-comment', pairs.map(r => ({ range: new Range(r!.startLineNumber, r!.startColumn + 1, r!.endLineNumber, r!.endColumn), text: '' })),
      pairs.map(r => new Selection(r!.startLineNumber, r!.startColumn + 1, r!.startLineNumber, r!.startColumn + 1)));
    editor.pushUndoStop();
  });
  // a caret that leaves the comment (before its `/*`, after its `*\/`) forgets it, as Monaco forgets a bracket it put in
  editor.onDidChangeCursorSelection(() => {
    const m = editor.getModel(), sels = editor.getSelections();
    if (!m || !sels || !put.length) return;
    const rs = live(m).filter(r => sels.some(s => {
      const p = s.getPosition(), open = r.getStartPosition().delta(0, 2), close = r.getEndPosition().delta(0, -2);
      return !p.isBefore(open) && !close.isBefore(p);
    }));
    if (rs.length !== put.length) keep(rs);
  });
}
