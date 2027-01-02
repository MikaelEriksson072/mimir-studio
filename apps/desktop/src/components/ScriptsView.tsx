/* The Scripts tab (spec 10.3): the project's scripts, code that runs in Mimir on the program's bytes, each in its own
 * language (Kick Assembler or 64tass: the project's assembler's when it was made; a Kick Assembler script can be moved
 * to 64tass when it gives the same bytes). The code is written in Monaco with the language's highlighting; it is checked as it is typed (assembled with
 * the program's names and the scratchpads at hand) and runs only when it checks out. What a run changes in the
 * program's bytes goes into the program as the script's patches (the listing, the source, the export and Build & Run
 * have the new bytes; the script's code is never in them); its scratchpads keep data outside the program, which can
 * be saved as a file. The library keeps scripts for every project. Before a script is opened, and when it is asked
 * for, the tab shows the dashboard in the editor's place (ScriptsDash.tsx): all of them as cards. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { attachFormatAssist, formatLinesNow, moveLoopsNow, type FormatAssist } from '../monaco/format-assist';
import { attachScopeTrace, type ScopeTrace } from '../monaco/scope-trace';
import { useUi } from '../store/ui';
import { asmNames, padNow, padStart, checkScript, codeTitle, LANG_TITLE, SCRIPT_TEMPLATES, JS_TEMPLATES, PY_TEMPLATES, scriptIn64tass, type ScriptLang, type ScriptTemplate, h4, padName, padStoreAt, padStoreLine, padStoreReach, rangeText, scriptEndText, ScriptMachine, scriptNames, scriptPatches, scriptPlace, scriptStartMemory, scriptWatches, userWatches, watchEntryKey, watchView, withAddressNames, type Addr, type Patch, type ScriptCheck, type ScriptEnv, type ScriptLink, type ScriptMemory, type ScriptRun, type ScriptWatchEntry, type UserScript, type WatchSpot, cryptStepsText, cryptWhereText, type CryptLoop } from '@mimir/core';
import type { MenuItem } from '../lib/types';
import { Icon } from '../lib/icons';
import { cx, errorText, store } from '../lib/util';
import { stopScript, warmPython } from '../lib/scriptrun';
import { initValue } from '../lib/scriptinit';
import { GUIDE_W, libraryAt, runScreenSize, SCRIPT_LIST_W, useScripts, type LibraryScript } from '../store/scripts';
import { exampleTemplate, guideTopic } from '../lib/guide';
import { ScriptGuide, type GuidePlace } from './ScriptGuide';
import { Splitter } from './Splitter';
import { DebugPanel, regsOf, type DebugRegs } from './ScriptDebug';
import { WatchSection, WatchTable, type WatchItem, type WatchKind, type WatchMode } from './ScriptWatch';
import { ScriptOutput, type BlockChoice, type LivePad } from './ScriptOutput';
import type { ScriptFileChoice } from './ScriptFiles';
import { ScriptScreenPanel } from './ScriptScreen';
import { ScriptPadsWindow, type PadShown } from './ScriptPadsWindow';
import { ScriptsDash, TEMPLATE_FOLDERS, templateTip, templatesOf } from './ScriptsDash';
import { LibraryUnread, ScriptLibList } from './ScriptLibList';
import { byName } from '../lib/scriptdash';
import { usePcFlash } from '../lib/pcflash';

/** a script being debugged: its machine, the code it was assembled from, the registers and its scratchpads' bytes
 *  before the last step (what the step changed is marked) */
interface Debugging { id: string; m: ScriptMachine; source: string; prev: DebugRegs | null; padsBefore: Uint8Array[] | null;
  /** memory as the run started (the watch list's changes are against it) and before the last step (what it changed) */
  start: ScriptMemory; before: Pick<ScriptMemory, 'mem' | 'own'> | null }
/** instructions the debugger runs before it lets the window draw (Continue, Step over and Step out go on in parts) */
const DEBUG_SLICE = 400_000;

type MonacoNs = typeof Monaco;

export interface ScriptsViewProps {
  scripts: readonly UserScript[];
  /** each script checked as the project has its code (the dashboard's cards say whether it can run, and what is wrong) */
  checks: ReadonlyMap<string, ScriptCheck>;
  /** the language new scripts and templates are written in: the project's assembler's */
  lang: ScriptLang;
  /** what the scripts are checked with (the program's names, its loaded bytes) */
  env: ScriptEnv;
  /** what a script runs on: the program without what its earlier runs changed */
  envFor: (id: string) => ScriptEnv;
  /** the project's patches: a script's changes to the program are among them */
  patches: readonly Patch[];
  theme: string;
  /** the name a script's code writes for a linked address (a label, `table+5`, a variable, a register or the address) */
  linkOf: (a: Addr) => ScriptLink;
  /** what kind of block each of the program's labels is on (the suggestions say it) */
  kinds: ReadonlyMap<string, string>;
  onNew: () => void;
  /** a new script written in JavaScript */
  onNewJs: () => void;
  /** a new script written in Python */
  onNewPy: () => void;
  /** a copy of a library script in the project */
  onAdd: (s: LibraryScript) => void;
  /** a copy of a template in the project (its scratchpads placed where there is room) */
  /** a template added to the project (`from` 'guide': an example of the scripting guide) */
  onAddTemplate: (t: ScriptTemplate, from?: 'guide') => void;
  /** the scripting guide saved as a PDF where the user says (not there: it cannot be here) */
  onSaveGuidePdf?: () => Promise<void>;
  /** the guide in a tab of its own in the editor, at the place it is at beside the code */
  onGuideLarger?: (at: GuidePlace | null) => void;
  onEdit: (id: string, change: Partial<Pick<UserScript, 'name' | 'source' | 'lang' | 'pads' | 'links' | 'init' | 'watch' | 'unwatch' | 'machine' | 'stopAt' | 'table' | 'key' | 'when'>>, label: string) => void;
  onRemove: (id: string) => void;
  /** Run: the script with this code, in its worker; its changes go into the program, unless it is in safe mode (App
   *  runUserScript) */
  onRun: (id: string, text: string) => Promise<void>;
  /** Write into the program: a run whose changes go into the program also in safe mode */
  onWrite: (id: string, text: string) => Promise<void>;
  /** safe mode on or off: on, a run writes nothing into the program and shows what it would change */
  onSafe: (id: string, on: boolean) => void;
  /** a script made a favourite of the dashboard's, or no longer one */
  onFav: (id: string, on: boolean) => void;
  /** a run that ended here (debugging to its end): its changes go into the program, the run is kept and said */
  onFinish: (id: string, run: ScriptRun, text: string) => void;
  /** the script's changes taken out of the program */
  onTakeOut: (id: string) => void;
  onSwitchPatch: (p: Patch, on: boolean) => void;
  onShow: (start: Addr, end: Addr) => void;
  onCopy: (text: string, what?: string) => void;
  onSave: (name: string, bytes: Uint8Array, prg: boolean, load: Addr) => void;
  onSaveText: (name: string, text: string) => void;
  toast: (msg: string, kind: 'ok' | 'info' | 'warn' | 'err') => void;
  /** a menu of the app's at a point of the window (Copy to… of a scratchpad) */
  onMenu: (x: number, y: number, items: MenuItem[]) => void;
  /** the program's blocks a scratchpad can be filled from, and the one at the listing's cursor */
  blocks: readonly BlockChoice[];
  cursorBlock: Addr | null;
  /** a block copied into a scratchpad of the script (its index; null: a new one), written as its type is */
  onCopyBlock: (start: Addr, id: string, pad: number | null) => void;
  /** the library's scripts that fit this program (it has the names they need), by name: `naming`, the routines known
   *  from another project that adding the script names */
  fits: ReadonlyMap<string, { naming: string[] }>;
  /** the names the user gave in the program: a script saved to the library keeps those its code uses */
  userNames: ReadonlySet<string>;
  /** the library's folder of scripts shown in the file manager, a script's file picked there (missing: there is no
   *  folder) */
  onRevealLibrary?: (file?: string) => void;
  /** the program's loops that change bytes with a key (decryption, most likely), and what adds the script for one */
  loops: readonly CryptLoop[];
  onAddLoop: (l: CryptLoop) => void;
  /** the files of the mounted disk and the tape a script can be given (read when they are asked for) */
  files: () => ScriptFileChoice[];
  /** Run on files…: the dialog that runs a script on files of the disk or the tape */
  onRunOnFiles: (id: string) => void;
  /** Run with values…: the dialog that runs a script once for each row of a table of its settings' values */
  onRunValues: (id: string) => void;
  /** a scratchpad's bytes as a file that loads at `load`: added to the project (`add`), or a new project of its own */
  onToProject: (name: string, bytes: Uint8Array, load: Addr, add: boolean, from?: string) => void;
}

const $ = (a: number) => '$' + h4(a);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

const NO_OWN: ReadonlySet<string> = new Set();

export function ScriptsView({ scripts, checks, lang, env, envFor, patches, theme, linkOf, kinds, onNew, onNewJs, onNewPy, onAdd, onAddTemplate, onSaveGuidePdf, onGuideLarger, onEdit, onRemove, onRun, onWrite, onSafe, onFav, onFinish, onTakeOut, onSwitchPatch, onShow, onCopy, onSave, onSaveText, toast, onMenu, blocks, cursorBlock, onCopyBlock, fits, userNames, onRevealLibrary, loops, onAddLoop, files, onRunOnFiles, onRunValues, onToProject }: ScriptsViewProps) {
  const livePads = useScripts(s => s.livePads), padsWin = useScripts(s => s.padsWin), setPadsWin = useScripts(s => s.setPadsWin);
  const { selected, dash, runs, running, pad, outH, dbgOutH, outFolded, library, libraryUnread, gotoLine, set, saveToLibrary, removeFromLibrary, colorInLibrary, listFolded, setListFolded, listW, c64, setC64, full, guide, setGuide } = useScripts();
  const cur = scripts.find(s => s.id === selected) ?? scripts[0] ?? null;
  /** the tab, and its list of the project's scripts and the library: the list's edge is dragged */
  const box = useRef<HTMLDivElement>(null), listBox = useRef<HTMLDivElement>(null);
  /** the list's edge dragged: wider up to where the code keeps 320px beside it */
  const dragList = (d: number) => {
    const s = useScripts.getState(), room = (box.current?.offsetWidth ?? 1200) - 320;
    s.setListW(Math.min(Math.max(room, SCRIPT_LIST_W.min), s.listW + d));
  };
  /** a double-click on the list's edge: as wide as the longest name of the project's scripts and the library's (the
   *  templates' titles left out), narrower too when they all have room */
  const fitList = () => {
    const el = listBox.current; if (!el) return;
    const names = [...el.querySelectorAll<HTMLElement>('.scr-item .scr-item-name, .slib .cl-name')];
    if (!names.length) return;
    const r = document.createRange();
    const need = Math.max(...names.map(e => { r.selectNodeContents(e); return Math.ceil(r.getBoundingClientRect().width) - e.clientWidth; }));
    const s = useScripts.getState(), room = (box.current?.offsetWidth ?? 1200) - 320;
    s.setListW(Math.min(Math.max(room, SCRIPT_LIST_W.min), s.listW + need + 2));
  };
  const listEdge = <Splitter dir="v" className="scr-list-split" onDrag={dragList} onReset={fitList} label="Width of the script list"
    title="Drag to make the list of scripts wider or narrower; double-click to fit the longest name" />;
  const host = useRef<HTMLDivElement>(null);
  /** the code's row: the output's edge goes up only as far as it has more than its least height */
  const editRow = useRef<HTMLDivElement>(null);
  const monacoRef = useRef<MonacoNs | null>(null);
  const ed = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const models = useRef<Record<string, Monaco.editor.ITextModel>>({});
  const [state, setState] = useState<'loading' | 'ready' | 'fallback'>('loading');
  // the code as typed (it goes into the project a moment after the last key): what is checked and run
  const [live, setLive] = useState<Record<string, string>>({});
  const pending = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const applying = useRef(false);
  const curRef = useRef(cur); curRef.current = cur;
  const scriptsRef = useRef(scripts); scriptsRef.current = scripts;
  const onEditRef = useRef(onEdit); onEditRef.current = onEdit;
  const runRef = useRef<() => void>(() => { });
  // the debugger: the run going an instruction at a time, a counter that draws it again, whether it is going on
  const [dbg, setDbg] = useState<Debugging | null>(null);
  const [, setTick] = useState(0);
  const [dbgBusy, setDbgBusy] = useState(false);
  const pauseReq = useRef(false);
  // (a Pause, not a breakpoint or the end, stopped the run going on: the line it stands at is lit for a moment)
  const byPause = useRef(false), flashes = usePcFlash();
  const dbgRef = useRef(dbg); dbgRef.current = dbg;
  /** what the editor's keys and the gutter do (the editor is made once; these change every render) */
  const keys = useRef({ step: () => { }, over: () => { }, out: () => { }, cont: () => { }, toggleBp: (_line: number) => { }, padStoreMenu: (_line: number, _x: number, _y: number) => { }, padStore: (_line: number, _pad: number | null) => { }, format: () => { } });
  // format assist (spec 10.7), as in the Assembler's editor and by the same rules: a 6510 script's line is laid out as
  // the caret leaves it, lines pasted in as they come; a script in JavaScript or Python is never laid out
  const formatAssist = useUi(s => s.formatAssist), formatRules = useUi(s => s.asmFormat), scopeTrace = useUi(s => s.scopeTrace);
  const fmt = useRef({ on: formatAssist, rules: formatRules, trace: scopeTrace });
  fmt.current = { on: formatAssist, rules: formatRules, trace: scopeTrace };
  const assist = useRef<FormatAssist | null>(null), trace = useRef<ScopeTrace | null>(null);
  useEffect(() => { trace.current?.refresh(); }, [scopeTrace]);
  /** the editor shows a 6510 script (its Format by the rules is in the menu then, with Shift+Alt+F) */
  const asmKey = useRef<Monaco.editor.IContextKey<boolean> | null>(null);
  /** the breakpoints of each model, as decorations (they move with the lines as the code is edited) */
  const bpIds = useRef<Record<string, string[]>>({});

  const flush = () => {
    const p = pending.current; if (!p) return;
    clearTimeout(p.timer); pending.current = null;
    const m = models.current[p.id], s = scriptsRef.current.find(x => x.id === p.id);
    if (m && s && m.getValue() !== s.source) onEditRef.current(p.id, { source: m.getValue() }, `Edit script "${s.name}"`);
  };

  // the editor, once there is a script to show and the dashboard gives way to it (the dashboard has no editor)
  const any = scripts.length > 0 && !dash;
  useEffect(() => {
    if (!any) return;
    let alive = true;
    setState('loading');
    import('../monaco/setup').then(async ({ monaco }) => {
      if (!alive || !host.current) return;
      const { applyMonacoTheme } = await import('../monaco/theme');
      monacoRef.current = monaco;
      applyMonacoTheme(monaco, document.documentElement.dataset.theme !== 'light');
      const editor = monaco.editor.create(host.current, {
        value: '', language: 'kickass', theme: 'mimir', automaticLayout: true, fontFamily: "'JetBrains Mono', ui-monospace, Consolas, monospace",
        fontSize: 13, lineHeight: 20, minimap: { enabled: false }, scrollBeyondLastLine: false, renderLineHighlight: 'all',
        smoothScrolling: true, padding: { top: 8 }, guides: { indentation: false }, stickyScroll: { enabled: false }, mouseWheelZoom: true,
        tabSize: 8, insertSpaces: true, quickSuggestions: { other: true, comments: false, strings: false }, wordBasedSuggestions: 'off', acceptSuggestionOnEnter: 'off', tabCompletion: 'off', suggestOnTriggerCharacters: true,
        glyphMargin: true, lightbulb: { enabled: monaco.editor.ShowLightbulbIconMode.OnCode },
      });
      ed.current = editor;
      // a store (sta $ff40,x) written into a scratchpad too: a right-click on its line, or its light bulb (providers.ts)
      const storeKey = editor.createContextKey<boolean>('mimirPadStore', false);
      const onStore = () => { const m = editor.getModel(), p = editor.getPosition(); storeKey.set(!!m && !!p && !!padStoreAt(m.getLinesContent(), p.lineNumber, curRef.current?.pads ?? [], curRef.current?.lang)); };
      editor.onDidChangeCursorPosition(onStore); editor.onDidChangeModel(onStore);
      const ctxAt = { x: 0, y: 0, set: false };
      editor.onContextMenu(ev => { ctxAt.x = ev.event.posx; ctxAt.y = ev.event.posy; ctxAt.set = true; });
      editor.addAction({
        id: 'mimir.pad-store', label: 'Also write into a scratchpad…', contextMenuGroupId: 'navigation', contextMenuOrder: 0, precondition: 'mimirPadStore && !editorReadonly',
        run: e => {
          const pos = e.getPosition(); if (!pos) return;
          let { x, y } = ctxAt;
          if (!ctxAt.set) { const v = e.getScrolledVisiblePosition(pos), r = e.getDomNode()?.getBoundingClientRect(); x = (r?.left ?? 0) + (v?.left ?? 0); y = (r?.top ?? 0) + (v?.top ?? 0) + 20; }
          ctxAt.set = false;
          keys.current.padStoreMenu(pos.lineNumber, x, y);
        },
      });
      // Shift+F1, or the right-click menu: the scripting guide on the word at the cursor (a member after a dot, a name a
      // script is given, a directive, a scratchpad), else searched for it; on no word, the guide as it is
      editor.addAction({
        id: 'mimir.guide', label: 'Look up in the scripting guide', contextMenuGroupId: 'navigation', contextMenuOrder: 0.5,
        keybindings: [monaco.KeyMod.Shift | monaco.KeyCode.F1],
        run: e => {
          const m = e.getModel(), pos = e.getPosition(), s = curRef.current;
          const topic = m && pos && s ? guideTopic(m.getLineContent(pos.lineNumber), pos.column - 1, m.getValue(), s.code ?? 'asm', s.pads.map(p => p.name)) : null;
          useScripts.getState().openGuide(topic ?? undefined);
        },
      });
      const formatTarget = (e: Monaco.editor.IStandaloneCodeEditor) => {
        const s = curRef.current, m = e.getModel();
        return s && m && !s.code && models.current[s.id] === m ? { rules: { ...fmt.current.rules, tabSize: m.getOptions().tabSize }, lang: s.lang } : null;
      };
      assist.current = attachFormatAssist(monaco, editor, { on: () => fmt.current.on, target: formatTarget });
      // (and its scope trace: a line from each branch and JMP to its label)
      trace.current = attachScopeTrace(monaco, editor, { on: () => fmt.current.trace, lang: e => formatTarget(e)?.lang ?? null });
      asmKey.current = editor.createContextKey<boolean>('mimirScriptAsm', false);
      // Shift+Alt+F, or the right-click menu: the lines selected, or with none the whole script, laid out by the rules
      editor.addAction({
        id: 'mimir.format', label: 'Format by the rules', keybindings: [monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF], contextMenuGroupId: '1_modification', contextMenuOrder: 0.4,
        precondition: 'mimirScriptAsm', run: () => keys.current.format(),
      });
      editor.onDidChangeModelContent(() => {
        const s = curRef.current, m = editor.getModel();
        if (applying.current || !s || !m) return;
        const text = m.getValue();
        setLive(l => ({ ...l, [s.id]: text }));
        if (pending.current && pending.current.id !== s.id) flush();
        if (pending.current) clearTimeout(pending.current.timer);
        pending.current = { id: s.id, timer: setTimeout(flush, 500) };
      });
      // Ctrl+Enter runs, or (debugging) goes on; F8 steps (and starts debugging), F6 steps over a JSR, Shift+F6 out of one
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => { editor.trigger('run', 'hideSuggestWidget', null); if (dbgRef.current) keys.current.cont(); else runRef.current(); });
      editor.addCommand(monaco.KeyCode.F8, () => keys.current.step());
      editor.addCommand(monaco.KeyCode.F6, () => keys.current.over());
      editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.F6, () => keys.current.out());
      // Alt+Enter: full screen and back (outside the editor App's keys do it)
      editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.Enter, () => { const st = useScripts.getState(); st.set({ full: !st.full }); });
      // a click in the gutter left of the line numbers sets or clears a breakpoint
      editor.onMouseDown(ev => {
        if (ev.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN && ev.target.position) keys.current.toggleBp(ev.target.position.lineNumber);
      });
      if (document.fonts?.ready) void document.fonts.ready.then(() => monaco.editor.remeasureFonts());
      setState('ready');
    }).catch(() => { if (alive) setState('fallback'); });
    return () => {
      alive = false; flush();
      // the breakpoints where their lines are now, for the next time the tab opens
      for (const [id, m] of Object.entries(models.current)) useScripts.getState().setBps(id, (bpIds.current[id] ?? []).map(d => m.getDecorationRange(d)?.startLineNumber).filter((n): n is number => !!n));
      bpIds.current = {};
      ed.current?.dispose(); ed.current = null; pcDeco.current = null; Object.values(models.current).forEach(m => m.dispose()); models.current = {};
    };
  }, [any]); // eslint-disable-line react-hooks/exhaustive-deps

  // the debugger's line: the script's line the program counter is at, or the line whose JSR the program's code runs for
  const pcDeco = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  useEffect(() => {
    const monaco = monacoRef.current, e = ed.current;
    if (state !== 'ready' || !monaco || !e) return;
    if (!pcDeco.current) pcDeco.current = e.createDecorationsCollection();
    const d = dbg && !dbgBusy ? dbg.m : null;
    const line = d?.lineAt() ?? null, call = d && !line ? d.callLine() : null;
    if (!d || (!line && !call)) { pcDeco.current.clear(); return; }
    // (a Pause stopped the run: its line lit for a moment, over the PC's mark)
    const lit = flashes.lit(d.cpu.pc) ? [{ range: new monaco.Range(line ?? call!, 1, line ?? call!, 1), options: { isWholeLine: true, className: 'pc-flash' } }] : [];
    // stopped on a breakpoint's line: marked so it cannot be missed (a red band and bar, the arrow on the red dot)
    if (line && atBp) {
      pcDeco.current.set([{ range: new monaco.Range(line, 1, line, 1), options: { isWholeLine: true, className: 'scr-pc-line scr-pc-bp', linesDecorationsClassName: 'scr-pc-bp-bar', glyphMarginClassName: 'scr-pc-bp-glyph', glyphMarginHoverMessage: { value: `Stopped at the breakpoint on line ${line}: it runs next` }, overviewRuler: { color: '#ff5a6e', position: monaco.editor.OverviewRulerLane.Full } } }, ...lit]);
      return;
    }
    pcDeco.current.set([{ range: new monaco.Range(line ?? call!, 1, line ?? call!, 1), options: { isWholeLine: true, className: line ? 'scr-pc-line' : 'scr-call-line', glyphMarginClassName: line ? 'scr-pc-glyph' : 'scr-call-glyph' } }, ...lit]);
  });
  // the code cannot change while it is being debugged
  useEffect(() => { ed.current?.updateOptions({ readOnly: !!dbg }); }, [dbg, state]);
  // starting and stopping change the editor's size at once (the note above it, the panel beside it, the output below
  // it), and so does the note going after the first run: laid out again once they are drawn, or the line numbers stay a line off the lines; then the line is shown
  const debugging = !!dbg, noteShown = !!cur && !runs[cur.id] && !patches.some(p => p.script === cur.id);
  useEffect(() => {
    const e = ed.current; if (!e) return;
    const id = requestAnimationFrame(() => {
      e.layout();
      const d = dbgRef.current, line = d ? d.m.lineAt() ?? d.m.callLine() : null;
      if (line) e.revealLineInCenterIfOutsideViewport(line);
    });
    return () => cancelAnimationFrame(id);
  }, [debugging, noteShown, state, outFolded]);
  // another script shown, or the tab left: the debugging stops
  useEffect(() => { if (dbgRef.current && dbgRef.current.id !== cur?.id) stopDbg(true); }, [cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // the dashboard shown in the editor's place (the activity bar's Scripts button): the debugging stops too
  useEffect(() => { if (dash && dbgRef.current) stopDbg(true); }, [dash]); // eslint-disable-line react-hooks/exhaustive-deps
  // a Python script is shown: Python is loaded now, so that its first run does not wait for it
  useEffect(() => { if (cur?.code === 'py') warmPython(); }, [cur?.id, cur?.code]);
  useEffect(() => () => { pauseReq.current = true; }, []);
  // F8, F6 and Shift+F6 outside the editor too (in it, its commands take them)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('.monaco-editor, input, textarea, select') || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === 'F8') { e.preventDefault(); keys.current.step(); }
      else if (e.key === 'F6') { e.preventDefault(); if (e.shiftKey) keys.current.out(); else keys.current.over(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const monaco = monacoRef.current;
    if (state === 'ready' && monaco) void import('../monaco/theme').then(({ applyMonacoTheme }) => applyMonacoTheme(monaco, theme !== 'light'));
  }, [theme, state]);

  // the script shown in the editor; a change from outside (undo) replaces the text that is not being typed
  useEffect(() => {
    const monaco = monacoRef.current, e = ed.current;
    if (state !== 'ready' || !monaco || !e) return;
    for (const id of Object.keys(models.current)) if (!scripts.some(s => s.id === id)) { models.current[id].dispose(); delete models.current[id]; }
    if (!cur) { e.setModel(null); return; }
    if (pending.current && pending.current.id !== cur.id) flush();
    let m = models.current[cur.id];
    // (the highlighting, the hover and the suggestions of the script's language)
    const language = cur.code === 'py' ? 'python' : cur.code === 'js' ? 'javascript' : cur.lang === '64tass' ? 'tass64' : 'kickass';
    if (!m) {
      m = monaco.editor.createModel(cur.source, language, monaco.Uri.parse(`script:///${cur.id}.asm`)); models.current[cur.id] = m;
      // the breakpoints it had when the tab was last open
      bpIds.current[cur.id] = []; setBps(cur.id, useScripts.getState().bps[cur.id] ?? []);
    }
    else if (m.getValue() !== cur.source && pending.current?.id !== cur.id) {
      const vs = e.getModel() === m ? e.saveViewState() : null; applying.current = true; m.setValue(cur.source); applying.current = false; if (vs) e.restoreViewState(vs);
      setLive(l => { const { [cur.id]: _, ...rest } = l; return rest; });
    }
    if (m.getLanguageId() !== language) monaco.editor.setModelLanguage(m, language);
    if (e.getModel() !== m) e.setModel(m);
    asmKey.current?.set(!cur.code);
  }, [state, cur?.id, cur?.source, cur?.lang, cur?.code, scripts]); // eslint-disable-line react-hooks/exhaustive-deps

  const source = cur ? live[cur.id] ?? cur.source : '';
  const check: ScriptCheck | null = useMemo(() => cur ? checkScript(env, { source, lang: cur.lang, code: cur.code, pads: cur.pads, init: cur.init }) : null, [env, source, cur?.lang, cur?.pads, cur?.init]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = useMemo(() => cur ? scriptNames(env, cur.pads) : new Map<string, number>(), [env, cur?.pads]); // eslint-disable-line react-hooks/exhaustive-deps
  /** a name for an address (the first of the names the script may use that has it; not a number such as music.size) */
  const byAddr = useMemo(() => { const m = new Map<number, string>(); for (const [n, a] of names) if (!m.has(a) && !env.values?.has(n)) m.set(a, n); return m; }, [names, env]);
  /** the script's links (UserScript.links), by the names its code writes for them */
  const links = useMemo(() => (cur?.links ?? []).map(linkOf), [cur?.links, linkOf]);
  const linkNames = useMemo(() => new Set(links.map(k => k.name)), [links]);
  // the watch list (spec 10.3): what the code writes, found in it (debugging: in the code that runs), and what the user
  // added, read as a run starts (from the program without the script's earlier changes), as the last run left it, or now
  const runEnv = useMemo(() => (cur ? envFor(cur.id) : null), [cur?.id, env, patches]); // eslint-disable-line react-hooks/exhaustive-deps
  const startMem = useMemo(() => (cur && check && runEnv ? scriptStartMemory(runEnv, cur, check) : null), [runEnv, check, cur?.pads, cur?.init]); // eslint-disable-line react-hooks/exhaustive-deps
  const wCheck = dbg ? dbg.m.check : check, wSource = dbg ? dbg.source : source;
  const autoSpots = useMemo(() => (cur && wCheck ? scriptWatches(wCheck, wSource, cur.pads, cur.lang) : []), [wCheck, wSource, cur?.pads, cur?.lang]); // eslint-disable-line react-hooks/exhaustive-deps
  /** the names an added spot can be written with: the program's, the hardware's, the scratchpads' and the script's own labels */
  // (the script's own constants and .vars too: `.var ptr = $fb` names a byte as a label of the program does)
  const watchNames = useMemo(() => {
    const m = new Map(names);
    for (const n of env.values ?? []) m.delete(n);
    for (const [n, o] of wCheck?.own ?? []) if (Number.isInteger(o.value) && o.value >= 0 && o.value <= 0xffff) m.set(n, o.value);
    for (const [a, n] of wCheck?.labels ?? []) m.set(n, a);
    return m;
  }, [names, env, wCheck]);
  /** an address or a name typed for the watch list: a name Mimir gave (`colors_0939`) also when the analysis has named
   *  its bytes anew since (`tbl_0939`), as the code's names are (withAddressNames) */
  const watchAt = (e: string) => initValue(e, watchNames) ?? initValue(e, withAddressNames(new Map(watchNames), e));
  const userSpots = useMemo(() => (cur && wCheck ? userWatches(cur.watch ?? [], watchAt, wCheck, cur.pads) : []), [cur?.watch, watchNames, wCheck, cur?.pads]); // eslint-disable-line react-hooks/exhaustive-deps
  // a 6510 script's own names (its labels, constants and .vars, as its check has them), with what each is and the
  // line of the code that gives it; they come before the program's of the same name, as they do when it assembles
  const ownNames = useMemo(() => {
    const own = cur && !cur.code ? check?.own : undefined;
    if (!own?.size) return null;
    const lines = new Map<string, number>();
    for (const n of asmNames(source, cur!.lang)) if (n.def && !lines.has(n.name)) lines.set(n.name, n.line);
    const all = new Map(names), what = new Map(kinds);
    for (const [n, o] of own) {
      all.set(n, o.value);
      what.set(n, `${o.what === 'var' ? 'a .var' : o.what === 'label' ? 'a label' : 'a constant'} of the script${lines.has(n) ? ` · line ${lines.get(n)}` : ''}`);
    }
    return { names: all, kinds: what, own: new Set(own.keys()) };
  }, [check, names, kinds]); // eslint-disable-line react-hooks/exhaustive-deps
  // the names the editor completes and the hovers show, for this script: its links first
  useEffect(() => {
    void import('../monaco/providers').then(({ scriptContext }) => {
      scriptContext.names = ownNames?.names ?? names; scriptContext.pads = cur?.pads ?? []; scriptContext.links = linkNames;
      scriptContext.kinds = ownNames?.kinds ?? kinds; scriptContext.own = ownNames?.own ?? NO_OWN;
    });
  }, [names, cur?.pads, linkNames, kinds, ownNames]);

  // the check's problems as markers on their lines
  useEffect(() => {
    const monaco = monacoRef.current;
    if (state !== 'ready' || !monaco || !cur || !check) return;
    const m = models.current[cur.id]; if (!m) return;
    monaco.editor.setModelMarkers(m, 'script', check.problems.filter(p => p.line && p.line <= m.getLineCount()).map(p => ({
      severity: p.level === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      message: p.msg, startLineNumber: p.line!, startColumn: 1, endLineNumber: p.line!, endColumn: m.getLineMaxColumn(p.line!),
    })));
  }, [check, state, cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A line gone to is shown at once, not with the editor's smooth scrolling: Monaco ends a smooth scroll where it stands
  // when, in the eighth of a second it takes, the editor's size or options change or its DOM is scrolled (as they do
  // while a new editor is laid out and its font measured), and the line was then left out of sight.
  const revealNow = (e: Monaco.editor.IStandaloneCodeEditor, n: number) => e.revealLineInCenter(n, monacoRef.current?.editor.ScrollType.Immediate ?? 1);
  /** a line asked for before the editor had the script (Monaco is loaded the first time a script is shown, which takes
   *  a moment; the fields of Settings work before it is there): gone to once it has */
  const lineAsked = useRef<{ id: string; n: number } | null>(null);
  const goLine = (n: number) => {
    const e = ed.current, m = cur ? models.current[cur.id] : null;
    if (!e || !m || state !== 'ready' || e.getModel() !== m) { lineAsked.current = cur ? { id: cur.id, n } : null; return; }
    revealNow(e, n); e.setPosition({ lineNumber: n, column: 1 }); e.focus();
  };
  useEffect(() => {
    const asked = lineAsked.current, e = ed.current, m = cur ? models.current[cur.id] : null;
    if (!asked || state !== 'ready' || !e || !m || e.getModel() !== m) return;
    lineAsked.current = null;
    // (another script shown meanwhile: the line was its own)
    if (asked.id === cur?.id) requestAnimationFrame(() => { if (e.getModel() !== m) return; const n = Math.min(asked.n, m.getLineCount()); revealNow(e, n); e.setPosition({ lineNumber: n, column: 1 }); e.focus(); });
  });
  // a line asked for from outside (a script's mark in the listing): shown once the script is in the editor
  useEffect(() => {
    const e = ed.current, m = cur ? models.current[cur.id] : null;
    if (gotoLine == null || state !== 'ready' || !e || !m || e.getModel() !== m) return;
    set({ gotoLine: null });
    const n = Math.min(gotoLine, m.getLineCount());
    requestAnimationFrame(() => { revealNow(e, n); e.setSelection({ startLineNumber: n, startColumn: 1, endLineNumber: n, endColumn: m.getLineMaxColumn(n) }); e.focus(); });
  });

  /** a link's name written in the code where the cursor is (in place of what is selected) */
  const insertLink = (name: string) => {
    const e = ed.current, monaco = monacoRef.current, s = curRef.current;
    if (!s || dbgRef.current) return;
    if (!e || !monaco) { const t = (live[s.id] ?? s.source) + name; setLive(l => ({ ...l, [s.id]: t })); onEdit(s.id, { source: t }, `Edit script "${s.name}"`); return; }
    const sel = e.getSelection() ?? new monaco.Selection(1, 1, 1, 1);
    const end = sel.getStartPosition().delta(0, name.length);
    e.executeEdits('link', [{ range: sel, text: name, forceMoveMarkers: true }], [new monaco.Selection(end.lineNumber, end.column, end.lineNumber, end.column)]);
    e.pushUndoStop(); e.focus();
  };

  /** a new scratchpad's place: not over the code, another scratchpad, or memory the code reads and writes as the
   *  program's (as Add in the Scratchpads tab) */
  const newPadAt = (s: UserScript, size: number): Addr => {
    const taken = [...(check?.code ?? []), ...s.pads.map(x => ({ start: x.start, end: x.start + x.size })), ...(check?.access ?? [])];
    const last = s.pads[s.pads.length - 1];
    return scriptPlace(env.files, size, taken, last ? last.start + last.size : undefined)?.at ?? 0xc000;
  };
  /** the store on `line` (sta $ff40,x) written into a scratchpad too (its index; null: a new one): `sta pad2,x` goes in
   *  on the line after it (after the copies it has), one step of the project with a new scratchpad, and the
   *  scratchpad is shown */
  const padStoreInto = (line: number, pi: number | null) => {
    const s = curRef.current, e = ed.current, monaco = monacoRef.current; if (!s) return;
    if (dbgRef.current) { toast('The code cannot be changed while it is being debugged: stop first', 'info'); return; }
    const m = models.current[s.id], inEditor = !!e && !!monaco && !!m && e.getModel() === m;
    const lines = inEditor ? m!.getLinesContent() : (live[s.id] ?? s.source).split(/\r?\n/);
    const st = padStoreAt(lines, line, s.pads, s.lang);
    if (!st) { toast(`Line ${line} writes nothing to memory: a store (sta, stx, sty) can be written into a scratchpad too`, 'info'); return; }
    if ('why' in st) { toast(`Line ${line} cannot be written into a scratchpad too: ${st.why}`, 'warn'); return; }
    let pads = s.pads, i = pi ?? -1;
    if (!pads[i]) { pads = [...pads, { name: padName(pads), start: newPadAt(s, 0x100), size: 0x100 }]; i = pads.length - 1; }
    const pad = pads[i], had = st.into.find(k => k.pad === pad.name);
    if (had) { goLine(had.line); toast(`Line ${had.line} writes it into ${pad.name} already`, 'info'); return; }
    const copy = padStoreLine(st, pad.name);
    let text: string;
    if (inEditor) {
      const col = m!.getLineMaxColumn(st.after), end = new monaco!.Selection(st.after + 1, copy.length + 1, st.after + 1, copy.length + 1);
      e!.executeEdits('pad-store', [{ range: new monaco!.Range(st.after, col, st.after, col), text: m!.getEOL() + copy, forceMoveMarkers: true }], [end]);
      e!.pushUndoStop(); e!.revealLineInCenterIfOutsideViewport(st.after + 1); e!.focus();
      text = m!.getValue();
    } else {
      text = [...lines.slice(0, st.after), copy, ...lines.slice(st.after)].join('\n');
      setLive(l => ({ ...l, [s.id]: text }));
    }
    // the line (and a new scratchpad) go into the project at once, as one step
    if (pending.current?.id === s.id) { clearTimeout(pending.current.timer); pending.current = null; }
    const what = `${st.mn} ${st.operand}${st.index ? `,${st.index}` : ''}`;
    onEdit(s.id, { source: text, ...(pads !== s.pads ? { pads } : {}) }, pads !== s.pads ? `Add scratchpad ${pad.name} for ${what} of "${s.name}"` : `Write ${what} of "${s.name}" into ${pad.name} too`);
    set({ outTab: 'pads', pad: i, outFolded: false });
    toast(`${copy.trim()} on line ${st.after + 1}: ${pad.name} (${$(pad.start)}) gets what ${what} writes`, 'ok');
  };
  /** the menu of a store's line: the scratchpads to write it into too (a check on those it is written into) and a new one */
  const padStoreMenu = (line: number, x: number, y: number) => {
    const s = curRef.current; if (!s) return;
    if (dbgRef.current) { toast('The code cannot be changed while it is being debugged: stop first', 'info'); return; }
    const m = models.current[s.id];
    const st = padStoreAt(m ? m.getLinesContent() : (live[s.id] ?? s.source).split(/\r?\n/), line, s.pads, s.lang);
    if (!st || 'why' in st) { padStoreInto(line, null); return; }
    const reach = padStoreReach(st);
    onMenu(x, y, [
      { header: `Also write what ${st.mn} ${st.operand}${st.index ? `,${st.index}` : ''} writes into` },
      ...s.pads.map((p, i): MenuItem => {
        const had = st.into.find(k => k.pad === p.name);
        return { label: `${p.name} · ${$(p.start)}, ${plural(p.size, 'byte')}${had ? ` · line ${had.line} does` : p.size < reach ? ` · ,${st.index} reaches ${reach}` : ''}`, checked: !!had, run: () => padStoreInto(line, i) };
      }),
      { label: `A new scratchpad, ${padName(s.pads)}`, icon: 'plus', run: () => padStoreInto(line, null) },
    ]);
  };
  // the light bulb's code actions write a store into a scratchpad through this (none while debugging: the code is fixed)
  useEffect(() => {
    void import('../monaco/providers').then(({ scriptContext }) => { scriptContext.padStore = dbg ? null : (line, pad) => keys.current.padStore(line, pad < 0 ? null : pad); });
  }, [dbg]);

  /** Run: the code as the editor has it, in the worker (App's runUserScript, the same as Run on a card of the dashboard) */
  const run = () => {
    const s = curRef.current; if (!s || running) return;
    flush();
    void onRun(s.id, models.current[s.id]?.getValue() ?? s.source);
  };
  runRef.current = run;
  /** Write into the program (safe mode): the script runs once more, and this time what it changes goes into the program */
  const write = () => {
    const s = curRef.current; if (!s || running || dbgRef.current) return;
    flush();
    void onWrite(s.id, models.current[s.id]?.getValue() ?? s.source);
  };

  /* ---- the debugger (spec 10.3): the run an instruction at a time, on the program as Run has it ---- */
  /** the breakpoints of a script: the lines of its model's breakpoint decorations (they move as lines are edited) */
  const bpLines = (id: string): number[] => {
    const m = models.current[id];
    if (!m) return useScripts.getState().bps[id] ?? [];
    return (bpIds.current[id] ?? []).map(d => m.getDecorationRange(d)?.startLineNumber).filter((n): n is number => !!n);
  };
  const setBps = (id: string, lines: number[]) => {
    const monaco = monacoRef.current, m = models.current[id];
    if (!monaco || !m) return;
    const at = [...new Set(lines)].filter(l => l >= 1 && l <= m.getLineCount()).sort((a, b) => a - b);
    bpIds.current[id] = m.deltaDecorations(bpIds.current[id] ?? [], at.map(l => ({
      range: new monaco.Range(l, 1, l, 1),
      options: { glyphMarginClassName: 'scr-bp', glyphMarginHoverMessage: { value: 'Breakpoint: debugging stops before this line runs (a click takes it away)' }, stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges },
    })));
    useScripts.getState().setBps(id, at);
  };
  const toggleBp = (line: number) => {
    const s = curRef.current; if (!s) return;
    const now = bpLines(s.id);
    setBps(s.id, now.includes(line) ? now.filter(l => l !== line) : [...now, line]);
    setTick(t => t + 1);
  };
  /** the breakpoint's line the debugger stopped on (it runs next), else null */
  const dbgLine = dbg && !dbgBusy ? dbg.m.lineAt() : null;
  const atBp = dbg && dbgLine != null && bpLines(dbg.id).includes(dbgLine) ? dbgLine : null;
  const busyRef = useRef(false);
  const pauseDbg = () => { if (busyRef.current) byPause.current = true; pauseReq.current = true; };
  /** the registers and the scratchpads before a step (the panel and the scratchpad mark what it changed) */
  const keepBefore = (d: Debugging) => { d.prev = regsOf(d.m); d.padsBefore = d.m.script.pads.map(p => d.m.own.slice(p.start, p.start + p.size)); d.before = { mem: d.m.mem.slice(), own: d.m.own.slice() }; };
  /** the debugger stopped somewhere: drawn there, and the line shown; at the end of the run, it is a run */
  const stopped = (d: Debugging) => {
    if (dbgRef.current !== d) return;
    flashes.clear();
    if (d.m.end) {
      setDbg(null); dbgRef.current = null;
      onFinish(d.id, d.m.result(), d.source);
      return;
    }
    setTick(t => t + 1);
    const line = d.m.lineAt() ?? d.m.callLine();
    if (line) ed.current?.revealLineInCenterIfOutsideViewport(line);
  };
  /** the script (in Kick Assembler) written in 64tass, the project's language: only when it gives the same bytes */
  const moveTo64tass = () => {
    const s = curRef.current; if (!s || dbgRef.current) return;
    flush();
    const text = models.current[s.id]?.getValue() ?? s.source;
    const r = scriptIn64tass(envFor(s.id), { source: text, pads: s.pads, init: s.init });
    if ('error' in r) { toast(`"${s.name}" stays in Kick Assembler: ${r.error}${r.line ? ` (line ${r.line})` : ''}`, 'warn'); if (r.line) goLine(r.line); return; }
    onEdit(s.id, { source: r.source, lang: '64tass', pads: r.pads }, `Write script "${s.name}" in 64tass`);
    toast(`"${s.name}" is written in 64tass now, with the same bytes as its Kick Assembler code (Ctrl+Z takes it back)`, 'ok');
  };
  /** start debugging: the run set up, stopped before its first instruction */
  const startDebug = () => {
    const s = curRef.current; if (!s || running || dbgRef.current) return;
    flush();
    const text = models.current[s.id]?.getValue() ?? s.source;
    const e = envFor(s.id), c = checkScript(e, { source: text, lang: s.lang, pads: s.pads, init: s.init });
    if (!c.ok) { toast(`The script does not check out: ${c.problems.find(p => p.level === 'error')?.msg}`, 'warn'); return; }
    const d: Debugging = { id: s.id, m: new ScriptMachine(e, { source: text, lang: s.lang, pads: s.pads, init: s.init }, c, undefined, runScreenSize()), source: text, prev: null, padsBefore: null, start: scriptStartMemory(e, s, c), before: null };
    setDbg(d); dbgRef.current = d;
    stopped(d);
  };
  /** go on until `stop` holds, a breakpoint's line is next, or the run ends; in parts, so the window keeps drawing */
  const go = (stop: ((m: ScriptMachine) => boolean) | null, keepPrev = false) => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    const lines = new Set(bpLines(d.id)), { starts, lines: lineOf } = d.m.check;
    const at = (m: ScriptMachine) => (stop ? stop(m) : false) || (lines.size > 0 && m.inScript && starts[m.cpu.pc] === 1 && lines.has(lineOf[m.cpu.pc]));
    if (!keepPrev) keepBefore(d);
    pauseReq.current = false; byPause.current = false; busyRef.current = true; setDbgBusy(true);
    const part = () => {
      if (dbgRef.current !== d) return;
      const r = pauseReq.current ? 'stopped' : d.m.runUntil(at, DEBUG_SLICE);
      if (r === 'more') { setTick(t => t + 1); setTimeout(part, 0); return; }
      busyRef.current = false; setDbgBusy(false);
      stopped(d);
      if (byPause.current) { byPause.current = false; if (dbgRef.current === d && !d.m.end) flashes.flash(d.m.cpu.pc); }
    };
    setTimeout(part, 0);
  };
  const stepDbg = () => {
    const d = dbgRef.current; if (!d) { startDebug(); return; }
    if (busyRef.current) return;
    keepBefore(d); d.m.step(); stopped(d);
  };
  /** a JSR runs until it returns (to the instruction after it, the stack as it was); anything else is a step */
  const overDbg = () => {
    const d = dbgRef.current; if (!d) { startDebug(); return; }
    if (busyRef.current) return;
    const m = d.m;
    if (m.peek(m.cpu.pc) !== 0x20) { stepDbg(); return; }
    const s0 = m.cpu.s, back = (m.cpu.pc + 3) & 0xffff;
    keepBefore(d); m.step();
    if (m.end || (m.cpu.s === s0 && m.cpu.pc === back)) { stopped(d); return; }
    go(x => x.cpu.s === s0 && x.cpu.pc === back, true);
  };
  /** on until an RTS goes back past where the stack is now: out of the routine (at the top, to the end of the run) */
  const outDbg = () => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    const s0 = d.m.cpu.s;
    go(x => x.cpu.lastOp === 0x60 && x.cpu.s > s0);
  };
  const contDbg = () => { if (!dbgRef.current) startDebug(); else go(null); };
  /** stop debugging where it is: nothing goes into the program */
  const stopDbg = (quiet = false) => {
    pauseReq.current = true;
    if (!dbgRef.current) return;
    setDbg(null); dbgRef.current = null; busyRef.current = false; setDbgBusy(false);
    if (!quiet) toast(curRef.current?.safe ? 'Debugging stopped (safe mode: nothing goes into the program in any case)' : 'Debugging stopped: nothing went into the program (Run, or debugging to the end, writes the changes)', 'info');
  };
  /** The lines selected, or with none the whole script, laid out by the rules of Settings → Format assist (Shift+Alt+F,
   *  the editor's menu): whether format assist is on or not. A 6510 script only. */
  const formatNow = () => {
    const monaco = monacoRef.current, e = ed.current, s = curRef.current, m = e?.getModel();
    if (!monaco || !e || !s || !m || s.code) return;
    if (dbgRef.current) { toast('The code cannot be changed while it is being debugged: stop first', 'info'); return; }
    const r = formatLinesNow(monaco, e, { ...fmt.current.rules, tabSize: m.getOptions().tabSize }, s.lang);
    if (!r) return;
    const what = r.whole ? `"${s.name}"` : r.to > r.from ? `Lines ${r.from}–${r.to}` : `Line ${r.from}`;
    if (!r.changed) { toast(`${what} ${r.whole || r.to === r.from ? 'is' : 'are'} laid out by the rules already`, 'info'); return; }
    toast(`${what}: ${r.changed} ${r.changed === 1 ? 'line' : 'lines'} laid out by the rules (Ctrl+Z takes it back)`, 'ok');
  };
  // (its rule *loops* switched: the 6510 script shown follows at once, the others as they are changed; while a script is
  // debugged, once that is over)
  const loopsWere = useRef(formatRules.loops);
  useEffect(() => {
    const monaco = monacoRef.current, e = ed.current, s = curRef.current, m = e?.getModel(), on = formatRules.loops;
    if (dbg || !monaco || !e) return;
    if (loopsWere.current !== on) {
      loopsWere.current = on;
      const n = s && m && !s.code && models.current[s.id] === m ? moveLoopsNow(monaco, e, { ...formatRules, tabSize: m.getOptions().tabSize }, s.lang, on) : 0;
      if (n) toast(`"${s!.name}": ${n} ${n === 1 ? 'line' : 'lines'} in loops moved a step ${on ? 'in' : 'out'} (Ctrl+Z takes it back)`, 'ok');
    }
    assist.current?.refresh();
  }, [formatRules, formatAssist, dbg]); // eslint-disable-line react-hooks/exhaustive-deps
  keys.current = { step: stepDbg, over: overDbg, out: outDbg, cont: contDbg, toggleBp, padStoreMenu, padStore: padStoreInto, format: formatNow };
  /** whether the library has a script of this name already, which one saved there takes the place of */
  const libraryHas = (name: string) => { const at = libraryAt({ library, libraryUnread }, name); return !!(at.script ?? at.unread); };
  /** a copy of the script in the library (the editor's button and the dashboard's): with the names of the program its
   *  code uses that the user gave, what it needs of another program. Said when it is there, or why it is not */
  const saveInLibrary = (id: string) => {
    flush();
    const s = scriptsRef.current.find(x => x.id === id); if (!s) return;
    const text = models.current[id]?.getValue() ?? s.source;
    const c = id === curRef.current?.id && !dash ? check : checks.get(id);
    const used = s.code ? [...text.matchAll(/["']([A-Za-z_][\w.]*)["']/g)].map(m => m[1]) : (c?.uses ?? []).map(u => u.name);
    saveToLibrary({ ...s, source: text, needs: [...new Set(used.filter(n => userNames.has(n)))] }).then(
      r => (r.left ? toast(`"${s.name}" saved in the library, but ${r.left}, which it takes the place of, could not be moved to the Recycle Bin: both are there now`, 'warn')
        : toast(r.replaced ? `"${s.name}" in the library is replaced by this one` : `"${s.name}" saved in the library: every project can add it`, 'ok')),
      e => toast(`Could not save "${s.name}" in the library: ${errorText(e)}`, 'err'));
  };
  /** the dashboard in the editor's place (the list's button): the debugging stops, as when the tab is left */
  const showDash = () => { stopDbg(true); flush(); set({ dash: true, full: false }); };

  /** a script out of the library (its file to the Recycle Bin), said when it is, or why it is not: whether it is */
  const dropFromLibrary = (name: string): Promise<boolean> => removeFromLibrary(name).then(
    () => { toast(`"${name}" removed from the library`, 'ok'); return true; },
    e => { toast(`Could not remove "${name}" from the library: ${errorText(e)}`, 'err'); return false; });
  const colorLibrary = (name: string, color: string) => { colorInLibrary(name, color).catch(e => toast(`Could not keep the colour of "${name}" in the library: ${errorText(e)}`, 'err')); };
  // the library (as the macro and code libraries' list: ScriptLibList.tsx), and below it the templates Mimir comes with
  const libraryList = <>
    <div className="scr-list-head scr-lib-head" title="Scripts kept by Mimir for every project, a group a letter: Save to library puts one here. A click on a script opens it, a double-click adds it to the project"><span>Library</span><span className="grow" /><span className="scr-lib-n">{library.length || ''}</span>
      {onRevealLibrary && <button className="icon-btn" aria-label="Show the library's folder of scripts" title="Show the library's folder of scripts in the file manager: a file a script (.asm, .js or .py), to share, to keep under version control or to write with another editor. A file put there shows here" onClick={() => onRevealLibrary()}><Icon name="folder" size={13} /></button>}</div>
    {library.length ? <ScriptLibList library={library} fits={fits} onAdd={onAdd} onRemove={name => void dropFromLibrary(name)} onColor={colorLibrary} onReveal={onRevealLibrary} onCopy={onCopy} onMenu={onMenu} />
      : <p className="scr-lib-empty">Save to library keeps a script here for every project.</p>}
    <LibraryUnread className="scr-lib-empty" />
    {loops.length > 0 && <>
      <div className="scr-list-head scr-lib-head"><span title="Loops of the program that change bytes with a key and store them: decryption, most likely. + adds a script that does the same into a scratchpad">In the program</span><span className="grow" /><span className="scr-lib-n">{loops.length}</span></div>
      <div role="list" aria-label="Loops found in the program">
        {loops.map(l => (
          <div key={l.start} role="listitem" className="scr-lib-item scr-tpl-item" title={`The loop at ${$(l.start)}: ${l.text}
${cryptWhereText(l)}`}>
            <span className="scr-item-name">{cryptStepsText(l.steps)} <span className="muted">{$(l.start)}</span></span>
            <button className="icon-btn" aria-label={`Add a script for the loop at ${$(l.start)}`} title="Add a script that does what the loop does: the template for it with the loop's key (and its source and length, when the loop says them) filled in, the result in a scratchpad" onClick={() => onAddLoop(l)}><Icon name="plus" size={13} /></button>
          </div>
        ))}
      </div>
    </>}
    <TemplateList onAdd={onAddTemplate} />
  </>;

  // the scripting guide beside the code (or beside the empty tab's text): its button, and the panel with its edge
  // beside Run, on a script that has scratchpads: the window that shows what they hold
  const padsButton = <button className={cx('icon-btn scr-pads-btn', padsWin.open && 'on')} aria-pressed={padsWin.open} aria-label="Scratchpads window" onClick={() => setPadsWin({ open: !padsWin.open })}
    title={padsWin.open ? 'Close the Scratchpads window' : 'The script has scratchpads: open a small window that shows what they hold. It follows them as a run changes them, a step at a time while debugging, and marks the bytes the last update changed'}>
    <Icon name="chip" size={15} /></button>;
  const guideButton = <button className={cx('btn scr-guide-btn', guide.open && 'on')} aria-pressed={guide.open} onClick={() => setGuide({ open: !guide.open })}
    title={guide.open ? 'Close the scripting guide beside the code' : 'The scripting guide beside the code: what scripts are, how a run works, every name a JavaScript or Python script is given, the templates and how to share scripts. Shift+F1 on a word of the code opens it there'}>
    <Icon name="guide" size={14} /><span className="lbl">Guide</span></button>;
  const guidePanel = guide.open && <>
    {/* the guide's edge: a drag gives it more or less of the tab (it has the tab's whole height, beside the editor and
        its output); the code keeps at least 240px beside the debugger's panel and the C64 screen */}
    <Splitter dir="v" label="Width of the scripting guide" onDrag={d => {
      const s = useScripts.getState(), room = (box.current?.offsetWidth ?? 1200) - (s.listFolded ? 40 : s.listW) - (dbg ? 300 : 0) - (c64.open ? c64.width : 0) - 240;
      setGuide({ width: Math.max(GUIDE_W.min, Math.min(room, s.guide.width - d)) });
    }} onReset={() => setGuide({ width: GUIDE_W.start })} title="Drag to make the guide wider or narrower; double-click for its first width" />
    <div className="scr-guide-col" style={{ width: guide.width }}>
      <ScriptGuide onClose={() => setGuide({ open: false })} onCopy={onCopy} onExample={x => onAddTemplate(exampleTemplate(x), 'guide')} onSavePdf={onSaveGuidePdf ?? null} onSwitch={onGuideLarger ?? null} />
    </div>
  </>;

  // the dashboard (spec 10.3, Dashboarden): before a script is opened, with none in the project, and when it is asked for
  if (dash || !scripts.length) return (
    <div className="scripts" ref={box}>
      <ScriptsDash scripts={scripts} lang={lang} checks={checks} patches={patches} runs={runs} running={running} library={library} fits={fits} loops={loops} guideButton={guideButton}
        onOpen={id => set({ selected: id, pad: 0, change: null })} onRun={id => { const s = scripts.find(x => x.id === id); if (s && !running) void onRun(id, s.source); }} onStop={() => stopScript()}
        onRemove={onRemove} libraryHas={libraryHas} onSaveToLibrary={saveInLibrary} onFav={onFav} onNew={onNew} onNewJs={onNewJs} onNewPy={onNewPy} onAdd={onAdd}
        onRemoveLibrary={dropFromLibrary} onColorLibrary={colorLibrary} onRevealLibrary={onRevealLibrary} onAddTemplate={onAddTemplate} onAddLoop={onAddLoop} onCopy={onCopy} onMenu={onMenu} />
      {guidePanel}
    </div>
  );

  const kept = cur ? runs[cur.id] : undefined;
  const isRunning = !!cur && running === cur.id;
  const mine = cur ? scriptPatches(patches, cur.id) : [];
  const errors = check?.problems.filter(p => p.level === 'error') ?? [], warnings = check?.problems.filter(p => p.level === 'warning') ?? [];
  // the status says only whether it can run, and what is wrong; where its code is goes in the tooltip
  const chip = !check ? '' : check.ok
    ? `Ready to run${warnings.length ? ` · ${plural(warnings.length, 'warning')}` : ''}`
    : `${errors.length > 1 ? `${plural(errors.length, 'error')} · ` : ''}${errors[0]?.line ? `Line ${errors[0].line}: ` : ''}${errors[0]?.msg}`;
  const where = !check || !check.code.length ? '' : `Its code: ${plural(check.bytes, 'byte')} at ${check.code.slice(0, 3).map(rangeText).join(', ')}${check.code.length > 3 ? ', …' : ''}${check.place === 'free' ? ', in memory the program does not use' : check.place === 'program' ? ' (the program fills memory: Mimir put the code where the program has a long run of one value). It is memory of the script\'s own: the program never sees it' : ', where its * = puts it: memory of the script\'s own, which the program never sees'}. It runs from ${$(check.entry ?? 0)}.`;
  // until it has done something, a line says what Run does
  const howTo = !kept && !mine.length;
  const inLibrary = !!cur && libraryHas(cur.name);
  // the watch list: what was found in the code, without what the user took off, and what the user added
  const unwatched = new Set(cur?.unwatch ?? []);
  const spots = [...autoSpots.filter(w => !unwatched.has(w.key)), ...userSpots];
  const hiddenSpots = autoSpots.filter(w => unwatched.has(w.key)).length;
  const watchMode: WatchMode = dbg ? 'now' : kept ? 'run' : 'start';
  const watchItems: WatchItem[] = (() => {
    if (dbg) {
      const m = dbg.m, ref = dbg.before ? { ...dbg.before, mine: m.mine, code: m.code } : null;
      return spots.map(w => ({ spot: w, view: watchView(w, m, { ref, start: dbg.start, regs: m.cpu }) }));
    }
    if (!startMem) return [];
    if (kept) {
      const after: ScriptMemory = { mem: kept.run.mem, own: kept.run.own, mine: startMem.mine, code: startMem.code };
      return spots.map(w => ({ spot: w, view: watchView(w, after, { ref: startMem, start: startMem }) }));
    }
    return spots.map(w => ({ spot: w, view: watchView(w, startMem) }));
  })();
  /** an address or a name typed put on the watch list (whether it was) */
  const addWatch = (expr: string, kind: WatchKind): boolean => {
    if (!cur) return false;
    const at = watchAt(expr);
    if (at == null) { toast(`"${expr}" is not an address or a name of the program or the script: write $c000, 49152, a label, a variable or name+2`, 'warn'); return false; }
    const entry: ScriptWatchEntry = { expr, ...(kind === 'word' ? { size: 2 } : kind === 'pointer' ? { ptr: true } : kind === 'byte' ? {} : { size: +kind }) };
    const size = entry.ptr ? 2 : entry.size ?? 1;
    const same = spots.find(w => !w.error && w.at === at && w.size === size && !!w.ptr === !!entry.ptr);
    if (same) { toast(`${expr} is on the watch list already${same.name !== expr ? ` (as ${same.name})` : ''}`, 'info'); return false; }
    onEdit(cur.id, { watch: [...(cur.watch ?? []), entry] }, `Watch ${expr} in "${cur.name}"`);
    return true;
  };
  /** a spot off the watch list: one the user added goes, one found in the code is taken off (kept by its operand) */
  const removeWatch = (w: WatchSpot) => {
    if (!cur) return;
    if (w.user) { const rest = (cur.watch ?? []).filter(e => watchEntryKey(e) !== w.key); onEdit(cur.id, { watch: rest.length ? rest : undefined }, `Take ${w.name} off the watch list of "${cur.name}"`); return; }
    onEdit(cur.id, { unwatch: [...(cur.unwatch ?? []).filter(k => autoSpots.some(a => a.key === k)), w.key] }, `Take ${w.name} off the watch list of "${cur.name}"`);
  };
  // while debugging, the scratchpad shown is the run's as it is now, with what the last step changed
  const livePad: LivePad | null = (() => {
    if (!dbg) return null;
    const ps = dbg.m.script.pads, p = ps[pad] ?? ps[0]; if (!p) return null;
    return { name: p.name, bytes: dbg.m.own.slice(p.start, p.start + p.size), before: dbg.padsBefore?.[ps.indexOf(p)] ?? null };
  })();
  // the Scratchpads window (the button beside Run): each scratchpad as it is now. While debugging the run's own, while
  // the script runs what the run has told of it (it starts them anew), else what the last run left or a run starts with
  const padsShown: PadShown[] = !cur || !padsWin.open ? [] : cur.pads.map((p, j): PadShown => {
    const at = { name: p.name, start: p.start, size: p.size };
    const d = dbg?.id === cur.id ? dbg.m.script.pads[j] : undefined;
    if (dbg && d && d.name === p.name) return { ...at, start: d.start, size: d.size, bytes: dbg.m.own.slice(d.start, d.start + d.size), from: 'debug' };
    if (isRunning) { const b = livePads?.[p.name]; return { ...at, bytes: b && b.length === p.size ? b : padStart(p), from: 'run' }; }
    return { ...at, bytes: padNow(p), from: p.bytes && p.bytes.length === p.size ? 'last' : 'start' };
  });
  /** where a new scratchpad of `size` bytes goes: away from the script's code and its other scratchpads */
  const placePad = (size: number, near?: Addr): Addr => {
    const taken = [...(check?.code ?? []), ...(cur?.pads ?? []).map(p => ({ start: p.start, end: p.start + p.size }))];
    return scriptPlace(env.files, size, taken, near)?.at ?? 0xc000;
  };
  const stale = !!kept && kept.source !== source;
  const dashButton = <button className="btn small scr-dash-btn" onClick={showDash} aria-label="Scripts dashboard"
    title="The dashboard: every script of the project with how it stands, the library and the templates as cards, each run or added from there (the activity bar's Scripts button shows it too)">
    <Icon name="grid" size={13} /><span className="lbl">Dashboard</span></button>;

  return (
    <div className="scripts" ref={box}>
      {listFolded ? <div className="scr-list folded" role="navigation" aria-label="Scripts in the project, folded in">
        <button className="icon-btn" onClick={() => setListFolded(false)} aria-label="Unfold the script list" title="Unfold the list of the project's scripts and the library"><Icon name="side-show" size={16} /></button>
        {dashButton}
        <button className="icon-btn" onClick={onNew} aria-label="New script" title={`New script: ${LANG_TITLE[lang]} code that runs in Mimir`}><Icon name="plus" size={15} /></button>
          <button className="icon-btn scr-new-js" onClick={onNewJs} aria-label="New JavaScript script" title="New script in JavaScript: loops, arrays and strings over the program's memory, and the program's own 6510 routines called with cpu.call">JS</button>
          <button className="icon-btn scr-new-js scr-new-py" onClick={onNewPy} aria-label="New Python script" title="New script in Python (3.15, it comes with Mimir): the same things a JavaScript script is given (mem, addr, cpu.call, the disk, Sindri …) with Python's lists, slices and standard library">Py</button>
        <span className="scr-rail-sep" />
        {scripts.map(s => (
          <button key={s.id} className={cx('icon-btn scr-rail-item', s.id === cur?.id && 'on')} aria-label={s.name} aria-pressed={s.id === cur?.id} onClick={() => { flush(); set({ selected: s.id, pad: 0, change: null }); }}
            title={`${s.name}${s.safe ? ' · safe mode' : ''}${running === s.id ? ' · running' : ''}`}><span className="scr-rail-name">{railName(s.name)}</span>{running === s.id && <span className="scr-busy" />}</button>
        ))}
      </div> : <div className="scr-list" ref={listBox} style={{ width: listW }}>
        <div className="scr-list-dash">{dashButton}</div>
        <div className="scr-list-head"><span>Project</span><span className="grow" />
          <button className="icon-btn" onClick={onNew} aria-label="New script" title={`New script: ${LANG_TITLE[lang]} code that runs in Mimir`}><Icon name="plus" size={15} /></button>
          <button className="icon-btn scr-new-js" onClick={onNewJs} aria-label="New JavaScript script" title="New script in JavaScript: loops, arrays and strings over the program's memory, and the program's own 6510 routines called with cpu.call">JS</button>
          <button className="icon-btn scr-new-js scr-new-py" onClick={onNewPy} aria-label="New Python script" title="New script in Python (3.15, it comes with Mimir): the same things a JavaScript script is given (mem, addr, cpu.call, the disk, Sindri …) with Python's lists, slices and standard library">Py</button>
          <button className="icon-btn" onClick={() => setListFolded(true)} aria-label="Fold the script list" title="Fold the list in to a strip: the editor gets its room (the strip still switches scripts)"><Icon name="side-hide" size={15} /></button></div>
        <div role="listbox" aria-label="Scripts">
          {scripts.map(s => (
            <button key={s.id} role="option" aria-selected={s.id === cur?.id} className={cx('scr-item', s.id === cur?.id && 'on')} onClick={() => { flush(); set({ selected: s.id, pad: 0, change: null }); }}
              title={`${s.name}${s.safe ? ' · safe mode: its runs write nothing into the program' : ''}${runs[s.id] ? ` · last run: ${scriptEndText(runs[s.id].run)}` : ''}`}>
              <Icon name="prompt" size={13} /><span className="scr-item-name">{s.name}</span>{s.safe && <Icon name="shield" size={12} className="scr-safe-ico" />}{running === s.id && <span className="scr-busy" aria-label="running" />}
            </button>
          ))}
        </div>
        {libraryList}
      </div>}
      {!listFolded && listEdge}
      {cur && check && <div className="scr-main">
        <div className="toolbar">
          <NameField key={cur.id} value={cur.name} taken={scripts.filter(s => s.id !== cur.id).map(s => s.name)} onCommit={n => onEdit(cur.id, { name: n }, `Rename script "${cur.name}" to "${n}"`)} toast={toast} />
          <span className={cx('pill scr-check', check.ok ? (warnings.length ? 'mid' : 'hi') : 'lo')} role="status" title={[...check.problems.map(p => `${p.level === 'error' ? 'Error' : 'Warning'}${p.line ? ` (line ${p.line})` : ''}: ${p.msg}`), check.ok ? 'The script assembles with the program\'s names and has code to run.' : 'Fix it, and Run can be used.', where].filter(Boolean).join('\n')}
            onClick={() => { const p = check.problems.find(x => x.line); if (p?.line) goLine(p.line); }}>
            <Icon name={check.ok ? 'check' : 'err'} size={12} />{chip}
          </span>
          {/* the script's language; one in Kick Assembler in a 64tass project can be moved there */}
          {cur.code === 'py' ? <span className="pill scr-lang other" aria-label="Language"
            title="Written in Python 3.15, which comes with Mimir: mem is the program's memory with the scratchpads in it (mem[a] a byte, mem[a:b] bytes, both written too), addr(&quot;name&quot;) a name's address, pad(&quot;pad1&quot;) a scratchpad's bytes, cpu.call(&quot;name&quot;, a=1, x=2) runs the program's own code, print(...) writes a line under Last run, screen.print(...) a line on the C64 screen, and mark, name, note and junk say what the bytes are. Everything a JavaScript script is given is here, and Python's standard library">Python</span>
          : cur.code === 'js' ? <span className="pill scr-lang other" aria-label="Language"
            title="Written in JavaScript: mem is the program's memory with the scratchpads in it, addr(&quot;name&quot;) a name's address, pad(&quot;pad1&quot;) a scratchpad's bytes, cpu.call(&quot;name&quot;, { a, x, y }) runs the program's own code, print(...) writes a line under Last run, screen.print(...) a line on the C64 screen, and mark, name, note and junk say what the bytes are">JavaScript</span>
          : <span className={cx('pill scr-lang', cur.lang !== lang && 'other')} aria-label="Language"
            title={cur.lang === lang ? `Written in ${LANG_TITLE[cur.lang]}, as the project's source is` : `Written in ${LANG_TITLE[cur.lang]}: it is assembled as ${LANG_TITLE[cur.lang]}, though the project's source is ${LANG_TITLE[lang]}`}>{LANG_TITLE[cur.lang]}</span>}
          {!cur.code && cur.lang === 'kickass' && lang === '64tass' && !dbg && <button className="btn small scr-move" onClick={moveTo64tass}
            title="Write the script in 64tass, as the project's source is: its code and its scratchpads' start content converted, and only when they give the same bytes as now (Ctrl+Z takes it back)">Write in 64tass</button>}
          <span className="grow" />
          <label className={cx('scr-safe', cur.safe && 'on')} title={cur.safe
            ? 'Safe mode is on: a run leaves the program and its .asm as they are and lists what it would change (Would change); Write into the program puts that in. Switch it off and runs write into the program again'
            : 'Safe mode: the script\'s runs write nothing into the program or its .asm; they list what they would change'}>
            <input type="checkbox" role="switch" className="switch" aria-label="Safe mode" checked={!!cur.safe} onChange={e => onSafe(cur.id, e.target.checked)} />
            <Icon name="shield" size={14} /><span className="lbl">Safe mode</span>
          </label>
          {/* format assist (spec 10.7), in a 6510 script: the Assembler's switch and rules */}
          {!cur.code && <button className={cx('btn scr-format-btn', formatAssist && 'on')} aria-label="Format assist" aria-pressed={formatAssist} onClick={() => useUi.getState().set({ formatAssist: !formatAssist })}
            title={formatAssist ? 'Format assist is on: as you leave a line you typed in (Return, the arrow keys, a click in another line) it is laid out by your rules (labels, code, operands and comments at their columns), and lines you paste in are laid out as they come. A click turns it off; Ctrl+Z takes a layout back. Shift+Alt+F lays out the lines selected or the whole script; the rules are in Settings → Format assist'
              : 'Format assist: type the code straight on, and as you press Return the line is laid out by your rules (labels, code, operands and comments at their columns, instructions in lower case); lines you paste in too. The same switch as the Assembler\'s. Shift+Alt+F lays out the lines selected or the whole script now; the rules are in Settings → Format assist'}>
            <Icon name="format" size={14} /><span className="lbl">Format assist</span></button>}
          <button className="btn scr-screen-btn" aria-pressed={c64.open} onClick={() => setC64({ open: !c64.open })}
            title={c64.open ? 'Close the C64 screen beside the code' : 'Open a C64 screen beside the code, for the script to print on: screen.print(…) in JavaScript and Python, JSR $FFD2 (CHROUT) in assembler. Its Extended mode gives it more columns and rows than 40×25'}>
            <Icon name="screen" size={14} /><span className="lbl">C64 screen</span></button>
          {guideButton}
          <span className="tb-sep" />
          {dbg ? <div className="scr-dbg-tools" role="group" aria-label="Debugging">
            {dbgBusy
              ? <button className="btn" onClick={pauseDbg} title="Stop where it is now, and go on debugging from there">Pause</button>
              : <button className="btn primary scr-cont" onClick={contDbg} title={`Go on to the end of the run, or to the next breakpoint (Ctrl+Enter). At the end it is a run: ${cur.safe ? 'in safe mode nothing goes into the program' : 'its changes go into the program'}`}><Icon name="play" />Continue<kbd>Ctrl+Enter</kbd></button>}
            {cur.pads.length > 0 && padsButton}
            <button className="btn" disabled={dbgBusy} onClick={stepDbg} title="Run the next instruction; into a JSR (F8)">Step<kbd>F8</kbd></button>
            <button className="btn" disabled={dbgBusy} onClick={overDbg} title="Run the next instruction; a JSR runs until it returns (F6)">Over<kbd>F6</kbd></button>
            <button className="btn" disabled={dbgBusy} onClick={outDbg} title="Run until the routine it is in returns; at the top, to the end of the run (Shift+F6)">Out<kbd>Shift+F6</kbd></button>
            <button className="btn" onClick={() => stopDbg()} title="Stop debugging where it is: nothing goes into the program"><Icon name="x" />Stop</button>
          </div> : <>
            {isRunning
              ? <button className="btn" onClick={() => stopScript()} title="Stop the run"><Icon name="x" />Stop</button>
              : <button className="btn primary scr-run" disabled={!check.ok || !!running} onClick={run} title={!check.ok ? 'The script must check out before it can run: see the errors'
                : cur.safe ? 'Run the script in safe mode (Ctrl+Enter in the editor): nothing goes into the program or its .asm; what it would change is listed under Would change'
                : 'Run the script (Ctrl+Enter in the editor): it starts from the program without what its last run changed, and what it changes now goes into the program'}>
                <Icon name="play" />Run<kbd>Ctrl+Enter</kbd></button>}
            {/* a script with scratchpads: a window that shows what they hold, and follows them */}
            {cur.pads.length > 0 && padsButton}
            <button className="btn scr-debug-btn" disabled={!check.ok || !!running || cur.machine === 'c64' || !!cur.code} onClick={startDebug} title={cur.code ? `Debug goes through assembler code an instruction at a time: this script is ${codeTitle(cur.code)} (print(...) shows values under Last run)` : cur.machine === 'c64' ? 'Debug goes through a run in memory only: this script runs in the whole C64 (Init → Runs in)' : check.ok ? 'Debug: start the run and stop before its first instruction, then go an instruction at a time (F8), over a JSR (F6) or on to a breakpoint (click left of a line number). The registers and the stack show beside the code' : 'The script must check out before it can be debugged: see the errors'}>Debug<kbd>F8</kbd></button>
            <span className="tb-sep" />
            <button className="btn" onClick={() => saveInLibrary(cur.id)}
              title={inLibrary ? 'Save the script in the library again, in place of the one of the same name there' : 'Save a copy of the script in the library, so that other projects can add it'}><Icon name="bookmark" /><span className="lbl">{inLibrary ? 'Update library' : 'Save to library'}</span></button>
            <button className="icon-btn" aria-label="Delete script" title={`Delete the script "${cur.name}"${mine.length ? ', and take what it changed out of the program' : ''} (Ctrl+Z brings it back)`} onClick={() => { flush(); onRemove(cur.id); }}><Icon name="trash" size={15} /></button>
          </>}
          {/* full screen: the script editor gets the whole window (App puts .scripts-full on the window) */}
          <span className="tb-sep" />
          <button className={cx('icon-btn scr-full-btn', full && 'on')} aria-pressed={full} aria-label={full ? 'Leave full screen' : 'Full screen'} onClick={() => set({ full: !full })}
            title={full ? 'Leave full screen: the title bar, the tabs, the side panel, the bottom panel and the status bar come back as they were (Alt+Enter, or Esc outside the code)'
              : 'Full screen: the script editor gets the whole window. The title bar, the activity bar, the side panel, the inspector, the tabs, the bottom panel and the status bar go until you leave it (Alt+Enter; Esc outside the code leaves it too). F11 makes the window itself fill the screen'}>
            <Icon name={full ? 'shrink' : 'expand'} size={15} /></button>
        </div>
        {howTo && !dbg && (cur.safe
          ? <p className="scr-howto scr-safe-note" role="note"><Icon name="shield" size={13} /><span><b>Safe mode</b> is on: <b>Run</b> (Ctrl+Enter) runs the code here in Mimir and leaves the program and its .asm as they are. What it would change is listed under <i>In the program → Would change</i>, and <b>Write into the program</b> puts it in. <b>Debug</b> (F8) goes through it an instruction at a time.</span></p>
          : <p className="scr-howto" role="note"><Icon name="info" size={13} /><span><b>Run</b> (Ctrl+Enter) runs the code here in Mimir. What it changes in the program's bytes goes into the program and its .asm, listed under <i>In the program</i>; the script's own code never does. <b>Debug</b> (F8) goes through it an instruction at a time.</span></p>)}
        {dbg && <p className="scr-howto scr-dbg-note" role="note"><Icon name="info" size={13} /><span>Debugging: the code cannot be changed until you stop. A click left of a line number sets a breakpoint. Reaching the end, it is a run: {cur.safe ? 'in safe mode nothing goes into the program.' : 'its changes go into the program.'}</span></p>}
        <div className="scr-links" role="list" aria-label="Links">
          <span className="scr-links-head" title="Names of the program linked to the script: right-click a label (a byte of a table, an instruction) in the listing or the source and pick Link to a script. A click writes the name in the code where the cursor is; Shift+click shows it in the listing">Links</span>
          {links.length ? links.map(k => (
            <span key={k.at} role="listitem" className={cx('scr-link', `scr-link-${k.what}`)}>
              <button className="scr-link-name" onClick={e => { if (e.shiftKey) onShow(k.at, k.at + 1); else if (dbg) toast('The code cannot be changed while it is being debugged: stop first', 'info'); else insertLink(k.name); }}
                title={`${k.name} = $${h4(k.at)} · ${k.what === 'label' ? 'a label of the program' : k.what === 'variable' ? 'a zero-page variable' : k.what === 'hardware' ? 'a hardware register' : 'an address with no name'}\nClick: write it in the code where the cursor is · Shift+click: show it in the listing`}>{k.name}</button>
              <button className="scr-link-x" aria-label={`Unlink ${k.name}`} title="Unlink it (the code keeps what it wrote)" onClick={() => onEdit(cur.id, { links: (cur.links ?? []).filter(x => x !== k.at) }, `Unlink ${k.name} from "${cur.name}"`)}><Icon name="x" size={11} /></button>
            </span>))
            : <span className="scr-links-empty">Right-click a label in the listing or the source and pick <b>Link to a script</b>: it comes here, and a click on it writes it in the code.</span>}
        </div>
        {padsWin.open && cur.pads.length > 0 && <ScriptPadsWindow scriptId={cur.id} scriptName={cur.name} pads={padsShown} onInTab={j => set({ outTab: 'pads', pad: j, outFolded: false })} />}
        <div className="scr-body">
          <div className="scr-edit-row" ref={editRow}>
            <div className="mon-host scr-editor" ref={host} style={{ display: state === 'ready' ? 'block' : 'none' }} />
            {state !== 'ready' && <textarea className="fallback-code scr-fallback" aria-label="Script code" value={source} readOnly={!!dbg} onChange={e => { setLive(l => ({ ...l, [cur.id]: e.target.value })); onEdit(cur.id, { source: e.target.value }, `Edit script "${cur.name}"`); }} />}
            {dbg && <DebugPanel m={dbg.m} prev={dbg.prev} names={byAddr} busy={dbgBusy} atBp={atBp}
              watch={watchItems.length ? <WatchTable items={watchItems} mode="now" compact onGoLine={goLine} /> : null} />}
            {c64.open && <>
              {/* the screen's edge: a drag gives it more or less of the row, the code keeps at least 200px */}
              <Splitter dir="v" onDrag={d => {
                const row = editRow.current?.offsetWidth ?? 1200, other = (dbg ? 300 : 0) + 200;
                setC64({ width: Math.max(240, Math.min(row - other, useScripts.getState().c64.width - d)) });
              }} />
              <div className="scr-screen-col" style={{ width: c64.width }}>
                <ScriptScreenPanel screen={dbg ? dbg.m.screen.state() : kept?.run.screen ?? null} live={!!dbg} extended={c64.extended} zoom={c64.zoom} mag={c64.mag} size={c64.size}
                  onExtended={v => setC64({ extended: v })} onZoom={z => setC64({ zoom: z })} onMag={m => setC64({ mag: m })} onSize={sz => setC64({ size: sz })} onCopy={onCopy} onClose={() => setC64({ open: false })} toast={toast} />
              </div>
            </>}
          </div>
          {/* the output gives way only when the window is low (the bottom panel stops above it): a drag goes on from the
              height it has, and goes up only as far as the code has more than its 140px (a higher output would grow
              down under the edge, pushing the bottom panel away); while debugging it can be made as low as its least,
              110px (scripts.css .scr-out) */}
          {!outFolded && <Splitter dir="h" onDrag={d => {
            const k = dbg ? 'dbgOutH' : 'outH', h = useScripts.getState()[k], shown = Math.min(h, document.getElementById('scr-out')?.offsetHeight ?? h);
            const room = Math.max(0, (editRow.current?.offsetHeight ?? 140) - 140);
            set({ [k]: Math.max(dbg ? 110 : 140, Math.min(window.innerHeight - 260, shown + room, shown - d)) });
          }} />}
          <ScriptOutput script={cur} keysTaken={Object.fromEntries(scripts.filter(s => s.id !== cur.id && s.key).map(s => [s.key!, s.name]))} check={check} kept={kept} stale={stale} mine={mine} env={env} names={names} canWrite={check.ok && !running && !dbg}
            folded={outFolded} height={dbg ? dbgOutH : outH} watchCount={spots.length} live={livePad} where={where} theme={theme}
            watch={<WatchSection items={watchItems} mode={watchMode} stale={stale} hidden={hiddenSpots} onRemove={removeWatch} onAdd={addWatch} onGoLine={goLine} onShow={onShow}
              onRestore={() => onEdit(cur.id, { unwatch: undefined }, `Put back on the watch list of "${cur.name}" what was taken off`)} />}
            onGoLine={goLine} onWrite={write} placePad={placePad} blocks={blocks} cursorBlock={cursorBlock}
            onEdit={onEdit} onTakeOut={onTakeOut} onSwitchPatch={onSwitchPatch} onCopyBlock={onCopyBlock} onShow={onShow} onCopy={onCopy}
            onSave={onSave} onSaveText={onSaveText} onMenu={onMenu} toast={toast}
            files={files} onRunOnFiles={() => { flush(); onRunOnFiles(cur.id); }} onToProject={onToProject}
            onSource={(text, label) => { flush(); onEdit(cur.id, { source: text }, label); }} onRunValues={() => { flush(); onRunValues(cur.id); }} />
        </div>
      </div>}
      {guidePanel}
    </div>
  );
}

/** The templates Mimir comes with, each added to the project as a copy, in the same folders as on the dashboard: one for
 *  those in JavaScript (examples of what it is good at, script-templates-js.ts), one for the same in Python
 *  (script-templates-py.ts) and one for those in assembler (decryptions the ways games do them, script-templates.ts),
 *  each in the alphabet's order. A folder is closed until it is opened; which are open is the dashboard's too
 *  (useScripts.tplOpen, kept by the app). */
function TemplateList({ onAdd }: { onAdd: (t: ScriptTemplate) => void }) {
  const open = useScripts(s => s.tplOpen), setOpen = useScripts(s => s.setTplOpen);
  const all = SCRIPT_TEMPLATES.length + JS_TEMPLATES.length + PY_TEMPLATES.length;
  return <>
    <div className="scr-list-head scr-lib-head" title="Ready scripts Mimir comes with, a folder for each language (the same as on the dashboard): a click opens a folder, + adds a copy of a template to the project"><span>Templates</span><span className="grow" /><span className="scr-lib-n">{all}</span></div>
    {TEMPLATE_FOLDERS.map(([k, name, word, about]) => {
      const on = open.includes(k), list = [...templatesOf(k)].sort((a, b) => byName(a.title, b.title));
      return (
        <div key={k} className={cx('scr-tpl-folder', on && 'open')}>
          <button className="scr-tpl-fold" aria-expanded={on} aria-label={name} onClick={() => setOpen(k, !on)}
            title={`${name}: ${about}\n${on ? 'Click to close the folder' : 'Click to open the folder'} (it is the same folder as on the dashboard)`}>
            <Icon name="chevron" size={11} className={cx('scr-dash-chev', on && 'open')} /><Icon name="folder" size={13} className="scr-folder-ico" />
            <span className="scr-item-name">{word}</span><span className="scr-lib-n">{list.length}</span></button>
          {on && <div role="list" aria-label={name}>
            {list.map(t => (
              <div key={t.name} role="listitem" className="scr-lib-item scr-tpl-item" title={templateTip(t)}>
                <span className="scr-item-name">{t.title}</span>
                <button className="icon-btn" aria-label={`Add the template ${t.title} to the project`} title={`Add a copy to this project, as "${t.name}": set its settings and run it`} onClick={() => onAdd(t)}><Icon name="plus" size={13} /></button>
              </div>
            ))}
          </div>}
        </div>
      );
    })}
  </>;
}

function NameField({ value, taken, onCommit, toast }:{ value: string; taken: string[]; onCommit: (n: string) => void; toast: ScriptsViewProps['toast'] }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => {
    const n = v.trim();
    if (n === value) return;
    if (!n) { setV(value); return; }
    if (taken.some(t => t.toLowerCase() === n.toLowerCase())) { toast(`There is already a script called "${n}"`, 'warn'); setV(value); return; }
    onCommit(n);
  };
  return <input className="scr-name" aria-label="Script name" value={v} maxLength={64} onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setV(value); (e.target as HTMLInputElement).blur(); } }} />;
}

/** a script in the folded list: its first letter and the number it ends with (script, script2: s, s2) */
const railName = (name: string) => (name[0] ?? '?') + (/\d+$/.exec(name)?.[0] ?? '').slice(-2);
