/* Format assist's scope trace in an editor (spec 10.7): a line beside the code from each branch and JMP to the label it
 * goes to, with an arrow there. The lines are in lanes between the gutter's marks and the code, for which the gutter is
 * made wider; the text itself is not changed. The jumps of the caret's line, and those to its label, are lit, both ends
 * marked in the text; so is the one the pointer is on, whose tip says where it goes and whose click goes there. What is
 * drawn where is worked out in lib/scopetrace.ts.
 *
 * It is one overlay widget that takes no pointer: what is under it is the editor's as before (its wheel, its folding, a
 * breakpoint's click), except a press on a line, which is taken before the editor sees it. */
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { asmFlow, asmFlowPlaces, type AsmFlow, type AsmFlowProgram, type ScriptLang } from '@mimir/core';
import { traceAt, traceGoal, traceLit, tracePlan, traceRoom, traceShapes, traceTip, type TracePlan, type TraceShape, type TraceView } from '../lib/scopetrace';

type Editor = Monaco.editor.IStandaloneCodeEditor;
export interface ScopeTraceHost {
  /** the scope trace is on */
  on: () => boolean;
  /** the language of the source the editor shows, or null when it is none (a text, a script in JavaScript) */
  lang: (editor: Editor) => ScriptLang | null;
  /** what the program as it was assembled last says of jumps the text does not, asked with the lines as they are now */
  program?: (editor: Editor, lines: readonly string[]) => { file: string; program: AsmFlowProgram } | null;
  /** a line of another file, asked for by a click */
  open?: (editor: Editor, file: string, line: number) => void;
}
export interface ScopeTrace { /** what the host says has changed: it is read and drawn again */ refresh: () => void }

/** Monaco's own width of what is right of the line numbers, without its folding's */
const DECORATIONS = 10;
/** how many lanes there is room for: the code moves sideways only when a source needs the next of these */
const ROOMS = [3, 5, 9];
/** how long the pointer is on a line before its tip is there */
const TIP_MS = 350;
/** a source that takes longer than this to read is read once the keys have been still for a moment */
const SLOW_MS = 12, STILL_MS = 150;

/** The scope trace set up in `editor`, for as long as the editor is. */
export function attachScopeTrace(monaco: typeof Monaco, editor: Editor, host: ScopeTraceHost): ScopeTrace {
  const box = editor.getContainerDomNode();
  const node = document.createElement('div'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), chips = document.createElement('div'), tip = document.createElement('div');
  node.className = 'asm-trace'; node.dataset.testid = 'asm-trace'; node.style.display = 'none'; node.setAttribute('aria-hidden', 'true');
  tip.className = 'asm-trace-tip'; tip.style.display = 'none';
  node.append(svg, chips, tip);
  editor.addOverlayWidget({ getId: () => 'mimir.scope-trace', getDomNode: () => node, getPosition: () => null });
  /** the names at both ends of what is lit, marked in the text */
  const marks = editor.createDecorationsCollection();

  let flow: AsmFlow | null = null, plan: TracePlan | null = null, shapes: TraceShape[] = [];
  let stale = true, slow = false, frame = 0, wait = 0, marked = '', drawn = '';
  /** how many lanes the gutter has room for now, and how many it has kept for this file (it is not made narrower again) */
  let lanes = 0, least = 0;
  /** the jumps the pointer is on, and the mark of a long one it is at: the jump is drawn whole then, in another lane */
  let hover: number[] = [], held: TraceShape | null = null;

  const read = () => {
    stale = false;
    const model = editor.getModel(), lang = model && host.on() ? host.lang(editor) : null;
    if (!model || !lang) { flow = plan = null; return; }
    const t0 = performance.now(), lines = model.getLinesContent();
    flow = asmFlow(lines, lang);
    const p = flow.jumps.some(j => !j.to || j.maybe) ? host.program?.(editor, lines) ?? null : null;
    plan = tracePlan(flow, p && asmFlowPlaces(flow, p.program), p && p.file);
    slow = performance.now() - t0 > SLOW_MS;
  };

  /** the gutter as wide as the lanes need (with none: as Monaco has it) */
  const makeRoom = () => {
    const want = least = plan ? Math.max(least, ROOMS.find(n => n >= plan!.lanes) ?? ROOMS[ROOMS.length - 1]) : 0;
    if (want === lanes) return;
    lanes = want;
    box.toggleAttribute('data-traced', want > 0);
    editor.updateOptions({ lineDecorationsWidth: DECORATIONS + (want ? traceRoom(want) : 0) });
  };

  /** how the editor shows its lines now */
  const view = (model: Monaco.editor.ITextModel): TraceView => {
    const li = editor.getLayoutInfo(), scroll = editor.getScrollTop(), side = editor.getScrollLeft(), tab = model.getOptions().tabSize, count = model.getLineCount();
    const ch = editor.getOption(monaco.editor.EditorOption.fontInfo).spaceWidth, tops = new Map<number, number>();
    const top = (n: number) => { let t = tops.get(n); if (t === undefined) tops.set(n, t = editor.getTopForLineNumber(Math.max(1, Math.min(count, n))) - scroll); return t; };
    return {
      top, left: li.contentLeft, height: li.height, lineHeight: editor.getOption(monaco.editor.EditorOption.lineHeight),
      text: n => {
        // (a line folded in is on the row of the line it is folded into)
        let l = Math.max(1, Math.min(count, n)), col = 0;
        while (l > 1 && top(l - 1) === top(l)) l--;
        for (const c of model.getLineContent(l)) { if (c === ' ') col++; else if (c === '\t') col += tab - (col % tab); else break; }
        return li.contentLeft + col * ch - side;
      },
    };
  };

  const mark = (model: Monaco.editor.ITextModel, lit: ReadonlySet<number>) => {
    const key = flow && lit.size ? `${model.id} ${model.getVersionId()} ${[...lit].join()}` : '';
    if (key === marked) return;
    marked = key;
    const at = new Map<string, Monaco.editor.IModelDeltaDecoration>();
    const put = (line: number, col: number, end: number, way: string) => {
      if (line > model.getLineCount()) return;
      at.set(`${line} ${col}`, { range: new monaco.Range(line, col + 1, line, end + 1), options: col < 0 ? { isWholeLine: true, className: `asm-trace-line ${way}` } : { inlineClassName: `asm-trace-mark ${way}`, stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges } });
    };
    if (key) for (const i of lit) {
      const j = flow!.jumps[i], p = plan!.jumps[i];
      if (!p) continue;
      put(j.line, j.refCol, j.refCol + j.ref.length, p.way);
      if (p.way !== 'out' && p.to.name !== '*') put(p.to.line, p.to.col, p.to.col + p.to.name.length, p.way);
    }
    marks.set([...at.values()]);
  };

  const draw = () => {
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    if (stale && !wait) read();
    makeRoom();
    const model = editor.getModel();
    if (!model || !flow || !plan) {
      shapes = [];
      node.style.display = 'none';
      if (marked) { marked = ''; marks.clear(); }
      return;
    }
    const caret = editor.getSelections()?.length === 1 ? editor.getPosition()!.lineNumber : 0, here = traceLit(flow, plan, caret);
    const jumps = new Set([...here.jumps, ...hover.filter(i => i < flow!.jumps.length)]);
    shapes = traceShapes(flow, plan, view(model), jumps, here.around);
    const li = editor.getLayoutInfo();
    node.style.display = ''; node.style.width = `${li.width}px`; node.style.height = `${li.height}px`;
    // (numbers and Mimir's own words: nothing of the source's text is in it)
    const now = shapes.map(s => `<g class="${s.way} ${s.state}${s.long ? ' long' : ''}" data-from="${s.jumps.map(i => flow!.jumps[i].line).join(' ')}" data-to="${s.to.line}"><path d="${s.path}"/><path class="head" d="${s.heads}"/></g>`).join('');
    if (now !== drawn) { drawn = now; svg.innerHTML = now; }
    if (chips.childElementCount || shapes.some(s => s.chips.length)) chips.replaceChildren(...shapes.flatMap(s => s.chips.map(c => {
      const e = document.createElement('span');
      e.className = `asm-trace-chip ${s.way}`; e.textContent = c.text;
      e.style.cssText = `left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h}px`;
      return e;
    })));
    mark(model, jumps);
  };
  /** drawn before the window is drawn next, once whatever was changed */
  const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };

  // ---- the pointer ----
  let tipAt = 0;
  const hideTip = () => { clearTimeout(tipAt); tipAt = 0; tip.style.display = 'none'; };
  const forget = () => { hideTip(); hover = []; held = null; };
  const leave = () => { const was = hover.length; forget(); box.classList.remove('asm-trace-on'); if (was) soon(); };
  /** what is under the pointer: only in the gutter, so that the code is the editor's */
  const under = (e: { clientX: number; clientY: number }) => {
    const r = editor.getDomNode()?.getBoundingClientRect(), li = editor.getLayoutInfo();
    if (!r || !shapes.length) return null;
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (x < li.decorationsLeft || x > li.contentLeft || y < 0 || y > li.height) {
      const chip = traceAt(shapes, x, y, -1);
      return chip && { ...chip, x, y };
    }
    const hit = traceAt(held ? [held, ...shapes] : shapes, x, y);
    return hit && { ...hit, x, y };
  };
  /** the line a row of the view shows (the editor's own answer: it knows of folds and of pictures between lines) */
  const lineAt = (y: number, s: TraceShape): number => {
    const lh = editor.getOption(monaco.editor.EditorOption.lineHeight), scroll = editor.getScrollTop();
    const lines = [...s.jumps.map(i => flow!.jumps[i].line), ...(s.way === 'out' ? [] : [s.to.line])];
    return lines.find(l => { const t = editor.getTopForLineNumber(l) - scroll; return y >= t && y < t + lh; }) ?? 0;
  };
  /** where a press goes: a line at the view's edge its own chip says, else the other end */
  const goalOf = (hit: NonNullable<ReturnType<typeof under>>) => {
    const { shape: s, chip } = hit;
    if (chip) return s.jumps.find(i => flow!.jumps[i].line === chip.line) ?? -1;
    return traceGoal(flow!, s, s.long === 'label' ? s.to.line : lineAt(hit.y, s), editor.getPosition()?.lineNumber ?? 0);
  };
  editor.onMouseMove(e => {
    const hit = flow && plan ? under(e.event.browserEvent) : null;
    if (!hit) { if (hover.length || tipAt) leave(); return; }
    box.classList.add('asm-trace-on');
    // (on a jump's own row that jump alone, else all that share the line)
    const row = lineAt(hit.y, hit.shape), own = hit.shape.jumps.filter(i => flow!.jumps[i].line === row), now = own.length ? own : hit.shape.jumps;
    if (now.join() !== hover.join()) { hideTip(); hover = now; held = hit.shape.long ? hit.shape : null; soon(); }
    if (tip.style.display === 'none') {
      clearTimeout(tipAt);
      const text = traceTip(flow!, plan!, { ...hit.shape, jumps: now }, goalOf(hit));
      tipAt = window.setTimeout(() => {
        const li = editor.getLayoutInfo();
        tip.textContent = text; tip.style.display = '';
        tip.style.left = `${li.contentLeft + 6}px`;
        tip.style.top = `${Math.max(2, hit.y + 14 + tip.offsetHeight > li.height ? hit.y - tip.offsetHeight - 8 : hit.y + 14)}px`;
      }, TIP_MS);
    }
  });
  editor.onMouseLeave(leave);
  const press = (e: MouseEvent) => {
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !flow || !plan) return;
    const hit = under(e);
    if (!hit) return;
    e.preventDefault(); e.stopPropagation();
    leave();
    const s = hit.shape, goal = goalOf(hit);
    if (goal < 0 && s.way === 'out') { host.open?.(editor, s.file!, s.to.line); return; }
    const line = goal >= 0 ? flow.jumps[goal].line : s.to.line, col = goal >= 0 ? flow.jumps[goal].col : s.to.col;
    const at = { lineNumber: line, column: col >= 0 ? col + 1 : editor.getModel()!.getLineFirstNonWhitespaceColumn(line) || 1 };
    editor.setPosition(at, 'mimir.scope-trace');
    editor.revealPositionInCenterIfOutsideViewport(at);
    editor.focus();
  };
  box.addEventListener('mousedown', press, true);

  // ---- when it is drawn again ----
  editor.onDidChangeModelContent(() => {
    stale = true;
    forget();
    if (slow) { clearTimeout(wait); wait = window.setTimeout(() => { wait = 0; soon(); }, STILL_MS); } else soon();
  });
  // (another file: the gutter is its own at once, so that the code does not move after it is seen)
  editor.onDidChangeModel(() => { stale = true; clearTimeout(wait); wait = 0; least = 0; forget(); marked = ''; draw(); });
  editor.onDidChangeModelLanguage(() => { stale = true; soon(); });
  // (at once: the text is drawn at its new place in this frame too)
  editor.onDidScrollChange(() => { forget(); draw(); });
  editor.onDidChangeCursorSelection(soon);
  editor.onDidLayoutChange(soon);
  editor.onDidContentSizeChange(soon);
  editor.onDidChangeConfiguration(soon);
  editor.onDidDispose(() => { box.removeEventListener('mousedown', press, true); box.removeAttribute('data-traced'); box.classList.remove('asm-trace-on'); cancelAnimationFrame(frame); clearTimeout(wait); clearTimeout(tipAt); });
  draw();
  return { refresh: () => { stale = true; soon(); } };
}
