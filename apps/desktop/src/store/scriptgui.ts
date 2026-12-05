/* The windows of the script that is running (spec 10.3, `gui`): what its run says of them (core's GuiOut) kept as they
 * are to be shown, with what the app adds: where each window is, which is in front, the questions waiting for an
 * answer, and the progress it says. A run's end clears it all. What is drawn on a canvas is kept beside the state (a
 * canvas draws what is new, command by command; it is not drawn anew when something else changes). */
import { create } from 'zustand';
import type { GuiDialogSpec, GuiFrameSpec, GuiNodeSpec, GuiOut } from '@mimir/core';

/** a window as shown: its frame as the script last said it, what is in it, and where it is now (the user moves and
 *  sizes it); `focus`: the widget the script last asked to have the keys (`n`: each ask is a new one) */
export interface GuiWin { frame: GuiFrameSpec; root: GuiNodeSpec; x: number; y: number; width: number; height: number | null; z: number; focus: { node: number | null; n: number } | null }
export interface GuiAsk { id: number; dialog: GuiDialogSpec }

/** what is drawn on a canvas since its last clear() (`epoch`: which picture it is) */
export interface CanvasLog { epoch: number; cmds: unknown[][] }
const logs = new Map<number, CanvasLog>(), watchers = new Map<number, Set<() => void>>();
export const canvasLog = (node: number): CanvasLog | undefined => logs.get(node);
/** `fn` is called when the canvas has something new to draw; gives what ends it */
export function watchCanvas(node: number, fn: () => void): () => void {
  let set = watchers.get(node);
  if (!set) watchers.set(node, set = new Set());
  set.add(fn);
  return () => { set.delete(fn); if (!set.size) watchers.delete(node); };
}
const drawn = (node: number, epoch: number, cmds: unknown[][]) => {
  const had = logs.get(node);
  if (had && had.epoch === epoch) had.cmds.push(...cmds); else logs.set(node, { epoch, cmds: cmds.slice() });
  watchers.get(node)?.forEach(f => f());
};
/** a window's widgets as they are kept: a canvas' drawing goes to its log */
const kept = (n: GuiNodeSpec): GuiNodeSpec => {
  if (n.draw) { logs.set(n.id, { epoch: n.draw.epoch, cmds: n.draw.cmds.slice() }); watchers.get(n.id)?.forEach(f => f()); }
  return { id: n.id, kind: n.kind, props: n.props, ...(n.children ? { children: n.children.map(kept) } : {}) };
};
const forget = (n: GuiNodeSpec) => { logs.delete(n.id); n.children?.forEach(forget); };
/** the tree with one widget's properties changed (`merge`: these among the ones it has; else these are all of them) */
const withProps = (n: GuiNodeSpec, id: number, props: Record<string, unknown>, merge = false): GuiNodeSpec => {
  if (n.id === id) return { ...n, props: merge ? { ...n.props, ...props } : props };
  if (!n.children) return n;
  let changed = false;
  const kids = n.children.map(c => { const x = withProps(c, id, props, merge); if (x !== c) changed = true; return x; });
  return changed ? { ...n, children: kids } : n;
};

interface GuiState {
  wins: GuiWin[];
  asks: GuiAsk[];
  progress: { value: number | null; text: string } | null;
  top: number;
  said(msg: GuiOut): void;
  clear(): void;
  raise(id: number): void;
  place(id: number, box: { x?: number; y?: number; width?: number; height?: number | null }): void;
  answered(id: number): void;
  /** what the user chose in a widget (a row, a tick, a tab): the script's run is told the same, so this is what it has */
  chose(win: number, node: number, props: Record<string, unknown>): void;
}

/** where a new window goes when its script does not say: in the middle near the top, each a step from the one before */
const startAt = (width: number, n: number): { x: number; y: number } => {
  const view = globalThis as { innerWidth?: number; innerHeight?: number }, w = view.innerWidth ?? 1480, h = view.innerHeight ?? 920;
  return { x: Math.max(8, Math.round((w - width) / 2) + 28 * (n % 8)), y: Math.max(48, Math.round(h * 0.14)) + 28 * (n % 8) };
};

export const useScriptGui = create<GuiState>((set, get) => ({
  wins: [], asks: [], progress: null, top: 1,
  said: msg => {
    const s = get();
    switch (msg.t) {
      case 'window': case 'frame': {
        const frame: GuiFrameSpec = msg.t === 'window' ? (({ root: _r, ...f }) => f)(msg.win) : msg.frame;
        const had = s.wins.find(w => w.frame.id === frame.id);
        if (!had) {
          if (msg.t !== 'window') return;
          const at = startAt(frame.width, s.wins.length);
          set({ wins: [...s.wins, { frame, root: kept(msg.win.root), x: frame.x ?? at.x, y: frame.y ?? at.y, width: frame.width, height: frame.height, z: s.top + 1, focus: null }], top: s.top + 1 });
          return;
        }
        // where it is and how big changes only when the script says something new (the user moves it too)
        const f0 = had.frame;
        const next: GuiWin = {
          ...had, frame, ...(msg.t === 'window' ? { root: kept(msg.win.root) } : {}),
          x: frame.x != null && frame.x !== f0.x ? frame.x : frame.x == null && f0.x != null ? startAt(frame.width, 0).x : had.x,
          y: frame.y != null && frame.y !== f0.y ? frame.y : frame.y == null && f0.y != null ? startAt(frame.width, 0).y : had.y,
          width: frame.width !== f0.width ? frame.width : had.width,
          height: frame.height !== f0.height ? frame.height : had.height,
        };
        set({ wins: s.wins.map(w => (w === had ? next : w)) });
        return;
      }
      case 'set': set({ wins: s.wins.map(w => { if (w.frame.id !== msg.win) return w; const root = withProps(w.root, msg.node, msg.props); return root === w.root ? w : { ...w, root }; }) }); return;
      case 'draw': drawn(msg.node, msg.epoch, msg.cmds); return;
      case 'close': { const w = s.wins.find(x => x.frame.id === msg.win); if (w) forget(w.root); set({ wins: s.wins.filter(x => x !== w) }); return; }
      case 'focus': set({ wins: s.wins.map(w => (w.frame.id === msg.win ? { ...w, z: s.top + 1, focus: { node: msg.node, n: (w.focus?.n ?? 0) + 1 } } : w)), top: s.top + 1 }); return;
      case 'dialog': set({ asks: [...s.asks, { id: msg.id, dialog: msg.dialog }] }); return;
      case 'progress': set({ progress: msg.on ? { value: msg.value, text: msg.text } : null }); return;
      default: return;
    }
  },
  clear: () => { logs.clear(); if (get().wins.length || get().asks.length || get().progress) set({ wins: [], asks: [], progress: null }); },
  raise: id => { const s = get(), w = s.wins.find(x => x.frame.id === id); if (w && w.z !== s.top) set({ wins: s.wins.map(x => (x === w ? { ...x, z: s.top + 1 } : x)), top: s.top + 1 }); },
  place: (id, box) => set({ wins: get().wins.map(w => (w.frame.id === id ? { ...w, ...box } : w)) }),
  answered: id => set({ asks: get().asks.filter(a => a.id !== id) }),
  chose: (win, node, props) => set({ wins: get().wins.map(w => { if (w.frame.id !== win) return w; const root = withProps(w.root, node, props, true); return root === w.root ? w : { ...w, root }; }) }),
}));
