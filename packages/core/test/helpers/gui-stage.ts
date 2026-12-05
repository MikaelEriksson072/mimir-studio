/* The one that shows a script's windows (spec 10.3, `gui`), as a test plays it: a stand-in that keeps what the run
 * says of its windows and answers as a user would. */
import type { GuiIn, GuiNodeSpec, GuiOut, GuiWindowSpec, ScriptGuiHost } from '../../src';

/** every widget of a window as it was said, and the one with a text, a label, a name or a title, or of a kind */
export const all = (n: GuiNodeSpec): GuiNodeSpec[] => [n, ...(n.children ?? []).flatMap(all)];
export const find = (w: GuiWindowSpec, what: string): GuiNodeSpec => {
  const n = all(w.root).find(x => x.props.text === what || x.props.label === what || x.props.name === what || x.props.title === what || x.kind === what);
  if (!n) throw new Error(`no widget "${what}" in the window`);
  return n;
};

export interface Stage {
  said: GuiOut[]; queue: GuiIn[]; time: number; windows: Map<number, GuiWindowSpec>; host: ScriptGuiHost;
  push(...ev: GuiIn[]): void; window(): GuiWindowSpec;
  click(text: string): void; change(what: string, value: unknown): void; close(): void;
}

/** `user` is told each thing the run says, and does things in the windows with `push`. When the run waits and nothing
 *  is left to come, time passes (a wait with an end) or there is nobody any more (a wait without one). */
export function stage(user: (msg: GuiOut, s: Stage) => void = () => undefined): Stage {
  const s: Stage = {
    said: [], queue: [], time: 0, windows: new Map(),
    push: (...ev) => { s.queue.push(...ev); },
    window: () => { const w = [...s.windows.values()].pop(); if (!w) throw new Error('no window is open'); return w; },
    click: text => { const w = s.window(); s.push({ t: 'event', win: w.id, node: find(w, text).id, name: 'click' }); },
    change: (what, value) => { const w = s.window(); s.push({ t: 'event', win: w.id, node: find(w, what).id, name: 'change', value }); },
    close: () => { s.push({ t: 'close', win: s.window().id }); },
    host: {
      post(msg) {
        s.said.push(msg);
        if (msg.t === 'window') s.windows.set(msg.win.id, structuredClone(msg.win));
        if (msg.t === 'close') s.windows.delete(msg.win);
        if (msg.t === 'frame') { const w = s.windows.get(msg.frame.id); if (w) Object.assign(w, structuredClone(msg.frame)); }
        if (msg.t === 'set') { const n = all(s.windows.get(msg.win)!.root).find(x => x.id === msg.node); if (n) n.props = msg.props; }
        user(msg, s);
      },
      wait(ms) { const ev = s.queue.shift(); if (ev) return ev; if (ms != null) s.time += ms; return null; },
      now: () => s.time,
    },
  };
  return s;
}
