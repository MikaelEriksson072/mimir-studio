/* =====================================================================
 * Windows of a script's own (spec 10.3, `gui` in a JavaScript or Python script): a script makes windows in Mimir with
 * buttons, fields, lists, tables, a canvas and the rest, is told what is done in them, asks questions in dialogs, and
 * reads and steers Mimir's own window.
 *
 *   const w = gui.window("XOR key", { width: 360 });
 *   const key = w.number("Key", { value: 0x5a, min: 0, max: 255, hex: true });
 *   const out = w.text("");
 *   w.button("Try", () => { out.text = decode(key.value); });
 *   w.button("Use it", () => w.close(), { primary: true });
 *
 * A run goes on while it has a window open: when the script's code has ended, what is done in its windows is handled
 * (gui.run() does the same where the code calls it), each thing by the function the script gave for it, until the last
 * window is closed. The run then ends as any run does, and what it changed is its result. A script with a loop of its
 * own calls gui.update() in it. A dialog (gui.alert, confirm, prompt, choose, form, openFile, saveFile, menu) is a
 * question the script waits for the answer to.
 *
 * Here is the script's side: the windows and what is in them as a tree of widgets, each a thing with properties that
 * are read and set. What changes is said to the one that shows the windows (ScriptGuiHost.post, a GuiOut), and what is
 * done there comes back (ScriptGuiHost.wait, a GuiIn); the script's code is never run from two places at once: the run
 * waits for the next thing. The app's host is the window of Mimir (apps/desktop lib/scriptgui.ts: the run is in a
 * worker, which waits on memory it shares with the window); a test gives its own. A run with no host has no windows:
 * gui.available is false, and making a window says so.
 * ===================================================================== */
import { C64_COLOR_NAMES, c64Color } from './script-screen';
import type { Addr } from './types';

/** the most a run has open or kept at once: windows, the widgets of one, the rows of a table or a list, the characters
 *  of a text, the drawing commands a canvas keeps since its last clear(), a canvas' side in pixels, and timers */
export const GUI_WINDOWS = 12, GUI_WIDGETS = 4000, GUI_ROWS = 20000, GUI_TEXT = 400_000, GUI_DRAW = 200_000, GUI_CANVAS = 4096, GUI_TIMERS = 64;
/** the tabs of Mimir's window a script may show (gui.app.tab), with the names a script may also write */
export const GUI_APP_TABS = ['listing', 'source', 'gfx', 'mem', 'scripts', 'drive', 'asm', 'library', 'git', 'guide', 'spec'] as const;
const TAB_ALIASES: Record<string, string> = { graphics: 'gfx', memory: 'mem', assembler: 'asm', code: 'listing', script: 'scripts' };

/** a widget as it is shown: its kind and what it has; a canvas with what is drawn on it */
export interface GuiNodeSpec { id: number; kind: string; props: Record<string, unknown>; children?: GuiNodeSpec[]; draw?: { epoch: number; cmds: unknown[][] } }
export interface GuiMenuItemSpec { id: number; text: string; key: string; enabled: boolean; checked: boolean | null; sep?: boolean; children?: GuiMenuItemSpec[] }
/** a window without what is in it. x, y: where it is in Mimir's window (null: Mimir places it); height null: as tall as
 *  what is in it; `keys`, `moves`: the script wants to be told of keys pressed in it, and of it being moved or resized */
export interface GuiFrameSpec { id: number; title: string; width: number; height: number | null; x: number | null; y: number | null; modal: boolean; resizable: boolean; closable: boolean; status: string; menus: GuiMenuItemSpec[]; keys: boolean }
export interface GuiWindowSpec extends GuiFrameSpec { root: GuiNodeSpec }
export interface GuiFieldSpec { key: string; label: string; type: 'text' | 'number' | 'check' | 'select' | 'area'; value: string | number | boolean; options?: string[]; hex?: boolean; min?: number | null; max?: number | null; placeholder?: string }
/** a question the script waits for the answer to */
export type GuiDialogSpec =
  | { kind: 'alert'; title: string; text: string; ok: string }
  | { kind: 'confirm'; title: string; text: string; yes: string; no: string }
  | { kind: 'prompt'; title: string; text: string; value: string; placeholder: string }
  | { kind: 'choose'; title: string; text: string; items: string[] }
  | { kind: 'form'; title: string; text: string; fields: GuiFieldSpec[]; ok: string }
  | { kind: 'open'; title: string; filters: { name: string; extensions: string[] }[]; many: boolean }
  | { kind: 'save'; title: string; name: string; bytes: Uint8Array }
  | { kind: 'menu'; items: GuiMenuItemSpec[]; x: number | null; y: number | null };
/** what a script's run says to the one that shows its windows */
export type GuiOut =
  | { t: 'window'; win: GuiWindowSpec }
  | { t: 'frame'; frame: GuiFrameSpec }
  | { t: 'set'; win: number; node: number; props: Record<string, unknown> }
  | { t: 'draw'; win: number; node: number; epoch: number; cmds: unknown[][] }
  | { t: 'close'; win: number }
  | { t: 'focus'; win: number; node: number | null }
  | { t: 'dialog'; id: number; dialog: GuiDialogSpec }
  | { t: 'app'; id: number; ask: string; args: unknown[] }
  | { t: 'toast'; text: string; kind: 'info' | 'ok' | 'warn' | 'err' }
  | { t: 'progress'; on: boolean; value: number | null; text: string };
/** where on a canvas or a picture something was done, and with what held */
export interface GuiPointer { x: number; y: number; button: number; buttons: number; shift: boolean; ctrl: boolean; alt: boolean; delta?: number }
/** what comes back from the windows */
export type GuiIn =
  | { t: 'event'; win: number; node: number; name: string; value?: unknown; at?: GuiPointer }
  | { t: 'close'; win: number }
  | { t: 'menu'; win: number; item: number }
  | { t: 'key'; win: number; key: string; shift: boolean; ctrl: boolean; alt: boolean }
  | { t: 'frame'; win: number; x: number; y: number; width: number; height: number }
  | { t: 'answer'; id: number; value?: unknown; error?: string };

/** The one that shows a run's windows. */
export interface ScriptGuiHost {
  post(msg: GuiOut): void;
  /** The next thing from the windows: waited for, `ms` at most (null: for as long as it takes). null: none came (in
   *  time; when it was waited for without an end: there is nobody to do anything any more). */
  wait(ms: number | null): GuiIn | null;
  /** the time in milliseconds, for the timers (Date.now when left out) */
  now?(): number;
}
export interface GuiContext {
  mem: Uint8Array;
  addr(v: unknown): Addr;
  /** a value as print writes it */
  show(v: unknown): string;
}

type Handler = (...a: unknown[]) => unknown;
type Opts = Record<string, unknown>;
type Api = Record<string, unknown>;
interface Node {
  id: number; kind: string; win: Win; parent: Node | null; kids: Node[] | null; api: Api;
  props: Record<string, unknown>; on: Record<string, Handler | null>; events: readonly string[];
  dirty: boolean; gone: boolean;
  /** kind-specific: the options' values, a list's items, a table's rows, a tree's nodes, a hex view's source, a canvas' drawing */
  x: Record<string, unknown>;
}
interface MenuItem { id: number; text: string; key: string; enabled: boolean; checked: boolean | null; sep: boolean; fn: Handler | null; kids: MenuItem[] | null; api: Api }
interface Win {
  id: number; api: Api; root: Node; nodes: Map<number, Node>; open: boolean;
  frame: { title: string; width: number; height: number | null; x: number | null; y: number | null; modal: boolean; resizable: boolean; closable: boolean; status: string };
  menus: MenuItem[]; items: Map<number, MenuItem>; on: Record<string, Handler | null>;
  /** what is to be said: all of it (it is new, or widgets came or went), or its frame */
  whole: boolean; framed: boolean; focus: Node | null | undefined;
}
interface Timer { due: number; every: number; fn: Handler; live: boolean; api: Api }
/** a picture a script made: `pixels` a colour each (0-15 the C64's, or an index of `palette`; 255 nothing) */
interface Picture { width: number; height: number; pixels: Uint8Array; palette: string[] | null }

const plain = (v: unknown): v is Opts => !!v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v) && Object.getPrototypeOf(v) === Object.prototype;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ALIGN = ['start', 'center', 'end', 'stretch', 'baseline'], JUSTIFY = ['start', 'center', 'end', 'between'], HEX_TEXT = ['petscii', 'screen', 'ascii', 'none'];
/** what every widget has */
const COMMON = ['enabled', 'visible', 'tooltip', 'width', 'height', 'grow', 'span', 'name'];
const BOX_KINDS = new Set(['column', 'row', 'group', 'grid', 'tab']);
const EVENTS: Record<string, readonly string[]> = {
  button: ['click'], link: ['click'], checkbox: ['change'], radio: ['change'], select: ['change'], input: ['change', 'enter'], number: ['change', 'enter'], address: ['change', 'enter'],
  textarea: ['change'], slider: ['change'], list: ['change', 'open'], table: ['select', 'open'], tree: ['select', 'open'], hex: ['select'], tabs: ['change'],
  canvas: ['click', 'down', 'move', 'up', 'wheel'], image: ['click'],
};
/** the first function among a widget's arguments is told of this */
const MAIN_EVENT: Record<string, string> = { button: 'click', link: 'click', checkbox: 'change', radio: 'change', select: 'change', input: 'change', number: 'change', address: 'change', textarea: 'change', slider: 'change', list: 'change', table: 'select', tree: 'select', hex: 'select', tabs: 'change', canvas: 'click', image: 'click' };
const eventProp = (e: string) => `on${e[0].toUpperCase()}${e.slice(1)}`;

/** A number as it is typed in a field: decimal, $1a / 0x1a, %1010; `hex`: digits alone are hexadecimal. null: none. */
export function guiNumber(text: unknown, hex = false): number | null {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  const t = String(text ?? '').trim().replace(/_/g, ''), neg = t.startsWith('-'), u = neg ? t.slice(1) : t;
  let v: number;
  if (/^(?:\$|0x)[0-9a-f]+$/i.test(u)) v = parseInt(u.replace(/^(\$|0x)/i, ''), 16);
  else if (/^%[01]+$/.test(u)) v = parseInt(u.slice(1), 2);
  else if (hex && /^[0-9a-f]+$/i.test(u)) v = parseInt(u, 16);
  else if (/^(?:\d+\.?\d*|\.\d+)$/.test(u)) v = Number(u);
  else return null;
  return neg ? -v : v;
}

/**
 * `gui` for a script's run. `host`: the one that shows the windows (null: the run has none). `finish` handles what is
 * done in the windows the script's code left open, until they are closed (the one that runs the code calls it when the
 * code has ended); `end` closes what is still open (the run is over, however it ended).
 */
export function guiApi(host: ScriptGuiHost | null, ctx: GuiContext): { gui: Api; finish(): void; end(): void } {
  const wins: Win[] = [], timers: Timer[] = [], backlog: GuiIn[] = [];
  const byApi = new WeakMap<object, Node>(), winByApi = new WeakMap<object, Win>();
  let ids = 0, asks = 0, quitting = false, progressSaid = false;
  const clock = () => (host?.now ? host.now() : Date.now());
  const need = (what: string): ScriptGuiHost => {
    if (!host) throw new Error(`${what}: this run has no window to show it in (gui.available is false: it is not run in Mimir's window)`);
    return host;
  };
  const text = (v: unknown): string => (v == null ? '' : typeof v === 'string' ? v : ctx.show(v));
  const number = (v: unknown, what: string): number => { const n = Number(v); if (v == null || v === '' || !Number.isFinite(n)) throw new TypeError(`${what}: ${ctx.show(v)} is no number`); return n; };
  const whole = (v: unknown, what: string, lo: number, hi: number): number => clamp(Math.round(number(v, what)), lo, hi);
  const oneOf = (v: unknown, of: readonly string[], what: string): string => { const s = String(v).toLowerCase(); if (!of.includes(s)) throw new TypeError(`${what}: "${String(v)}" is none of ${of.join(', ')}`); return s; };
  /** a colour: one of the C64's (0-15 or its name), or "#rgb" / "#rrggbb" / "#rrggbbaa" */
  const color = (v: unknown, what: string): number | string => {
    if (typeof v === 'string' && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v.trim())) return v.trim().toLowerCase();
    return c64Color(v, what);
  };
  const bytesOf = (v: unknown, n: number | null, what: string): Uint8Array => {
    if (v instanceof Uint8Array) return n == null ? v : v.subarray(0, n);
    if (Array.isArray(v)) return Uint8Array.from((n == null ? v : v.slice(0, n)) as number[]);
    if (typeof v !== 'number' && typeof v !== 'string') throw new TypeError(`${what}: bytes are wanted (bytes, or an address or a name of the program's)`);
    const a = ctx.addr(v);
    return ctx.mem.subarray(a, Math.min(0x10000, a + (n ?? 0x10000 - a)));
  };

  /** an address as it is typed: a name of the program's, or a number (digits alone are hexadecimal) */
  const addrOf = (v: unknown): Addr => {
    if (typeof v === 'number') return ctx.addr(v);
    const t = String(v).trim(), n = guiNumber(t, true);
    if (n == null) return ctx.addr(t);
    if (/^[a-f]/i.test(t)) { try { return ctx.addr(t); } catch { /* not a name: a number */ } }
    return ctx.addr(n);
  };

  // ---- pictures of the C64's graphics ----
  const picture = (width: number, height: number, pixels: Uint8Array, palette: string[] | null = null): Picture => ({ width, height, pixels, palette });
  const isPicture = (v: unknown): v is Picture => plain(v) && v.pixels instanceof Uint8Array && Number.isInteger(v.width) && Number.isInteger(v.height) && (v.width as number) * (v.height as number) === v.pixels.length;
  const pictureOf = (v: unknown, what: string): Picture => {
    if (!isPicture(v)) throw new TypeError(`${what}: a picture is wanted (what gui.sprite, gui.chars, gui.bitmap or gui.image gives)`);
    return v;
  };
  /** a colour or nothing (null: 255, where the picture shows what is behind it) */
  const ink = (v: unknown, dflt: number, what: string): number => (v === undefined ? dflt : v === null ? 255 : c64Color(v, what));
  const sprite = (from: unknown, o: unknown = {}): Picture => {
    const k = plain(o) ? o : {}, b = bytesOf(from, 63, 'gui.sprite'), px = new Uint8Array(24 * 21);
    if (b.length < 63) throw new RangeError(`gui.sprite: a sprite is 63 bytes (there are ${b.length})`);
    const c = ink(k.color, 1, 'gui.sprite'), bg = ink(k.background, 255, 'gui.sprite'), mc1 = ink(k.mc1, 0, 'gui.sprite'), mc2 = ink(k.mc2, 11, 'gui.sprite');
    for (let y = 0; y < 21; y++) for (let i = 0; i < 3; i++) {
      const v = b[y * 3 + i];
      if (k.multicolor) for (let p = 0; p < 4; p++) { const q = (v >> (6 - p * 2)) & 3, col = q === 0 ? bg : q === 1 ? mc1 : q === 2 ? c : mc2; px[y * 24 + i * 8 + p * 2] = col; px[y * 24 + i * 8 + p * 2 + 1] = col; }
      else for (let p = 0; p < 8; p++) px[y * 24 + i * 8 + p] = v & (0x80 >> p) ? c : bg;
    }
    return picture(24, 21, px);
  };
  const chars = (from: unknown, o: unknown = {}): Picture => {
    const k = plain(o) ? o : {}, all = bytesOf(from, null, 'gui.chars');
    const count = k.count == null ? Math.min(256, all.length >> 3) : whole(k.count, 'gui.chars: count', 1, 4096);
    if (count < 1 || all.length < count * 8) throw new RangeError(`gui.chars: ${count} character${count === 1 ? '' : 's'} are ${count * 8} bytes (there are ${all.length})`);
    const cols = Math.min(count, k.columns == null ? 16 : whole(k.columns, 'gui.chars: columns', 1, 256)), rows = Math.ceil(count / cols);
    const c = ink(k.color, 1, 'gui.chars'), bg = ink(k.background, 0, 'gui.chars'), mc1 = ink(k.mc1, 11, 'gui.chars'), mc2 = ink(k.mc2, 12, 'gui.chars');
    const w = cols * 8, px = new Uint8Array(w * rows * 8).fill(bg);
    for (let n = 0; n < count; n++) for (let y = 0; y < 8; y++) {
      const v = all[n * 8 + y], at = ((n / cols) | 0) * 8 * w + y * w + (n % cols) * 8;
      if (k.multicolor) for (let p = 0; p < 4; p++) { const q = (v >> (6 - p * 2)) & 3, col = q === 0 ? bg : q === 1 ? mc1 : q === 2 ? mc2 : c; px[at + p * 2] = col; px[at + p * 2 + 1] = col; }
      else for (let p = 0; p < 8; p++) px[at + p] = v & (0x80 >> p) ? c : bg;
    }
    return picture(w, rows * 8, px);
  };
  const bitmap = (from: unknown, o: unknown = {}): Picture => {
    const k = plain(o) ? o : {}, b = bytesOf(from, 8000, 'gui.bitmap');
    if (b.length < 8000) throw new RangeError(`gui.bitmap: a bitmap is 8000 bytes (there are ${b.length})`);
    const scr = k.screen == null ? null : bytesOf(k.screen, 1000, 'gui.bitmap: screen'), ram = k.colors == null ? null : bytesOf(k.colors, 1000, 'gui.bitmap: colors');
    const c = ink(k.color, 1, 'gui.bitmap'), bg = ink(k.background, 0, 'gui.bitmap'), px = new Uint8Array(320 * 200);
    for (let cell = 0; cell < 1000; cell++) {
      const s = scr && cell < scr.length ? scr[cell] : (c << 4) | (bg & 15), cr = ram && cell < ram.length ? ram[cell] & 15 : c, x0 = (cell % 40) * 8, y0 = ((cell / 40) | 0) * 8;
      for (let y = 0; y < 8; y++) {
        const v = b[cell * 8 + y], at = (y0 + y) * 320 + x0;
        if (k.multicolor) for (let p = 0; p < 4; p++) { const q = (v >> (6 - p * 2)) & 3, col = q === 0 ? bg : q === 1 ? s >> 4 : q === 2 ? s & 15 : cr; px[at + p * 2] = col; px[at + p * 2 + 1] = col; }
        else for (let p = 0; p < 8; p++) px[at + p] = v & (0x80 >> p) ? s >> 4 : scr ? s & 15 : bg;
      }
    }
    return picture(320, 200, px);
  };
  const image = (w: unknown, h: unknown, pixels: unknown, o: unknown = {}): Picture => {
    const width = whole(w, 'gui.image: width', 1, GUI_CANVAS), height = whole(h, 'gui.image: height', 1, GUI_CANVAS), k = plain(o) ? o : {};
    const px = pixels == null ? new Uint8Array(width * height) : Uint8Array.from(bytesOf(pixels, width * height, 'gui.image'));
    if (px.length !== width * height) throw new RangeError(`gui.image: ${width} × ${height} is ${width * height} pixels, a byte each (there are ${px.length})`);
    const pal = k.palette == null ? null : (k.palette as unknown[]).map(c => { const v = color(c, 'gui.image: palette'); return typeof v === 'number' ? `c${v}` : v; });
    return picture(width, height, px, pal);
  };

  // ---- what is said to the windows ----
  const nodeSpec = (n: Node): GuiNodeSpec => {
    const s: GuiNodeSpec = { id: n.id, kind: n.kind, props: { ...n.props } };
    if (n.kids) s.children = n.kids.map(nodeSpec);
    if (n.kind === 'canvas') { const d = n.x.cmds as unknown[][]; s.draw = { epoch: n.x.epoch as number, cmds: d.slice() }; n.x.sent = d.length; }
    n.dirty = false;
    return s;
  };
  const menuSpec = (m: MenuItem): GuiMenuItemSpec => ({ id: m.id, text: m.text, key: m.key, enabled: m.enabled, checked: m.checked, ...(m.sep ? { sep: true } : {}), ...(m.kids ? { children: m.kids.map(menuSpec) } : {}) });
  const frameSpec = (w: Win): GuiFrameSpec => ({ id: w.id, ...w.frame, menus: w.menus.map(menuSpec), keys: !!w.on.key });
  /** a hex view of the program's memory shows it as it is now */
  const refreshHex = (n: Node) => {
    const src = n.x.live as { at: number; length: number } | null;
    if (!src) return;
    const now = ctx.mem.subarray(src.at, src.at + src.length), had = n.props.bytes as Uint8Array;
    if (had.length === now.length && had.every((b, i) => b === now[i])) return;
    n.props.bytes = now.slice(); n.dirty = true;
  };
  /** what changed since the last time goes to the windows */
  const flush = () => {
    if (!host) return;
    for (const w of wins) {
      if (!w.open) continue;
      for (const n of w.nodes.values()) if (n.kind === 'hex') refreshHex(n);
      if (w.whole) { host.post({ t: 'window', win: { ...frameSpec(w), root: nodeSpec(w.root) } }); w.whole = false; w.framed = false; }
      else {
        if (w.framed) { host.post({ t: 'frame', frame: frameSpec(w) }); w.framed = false; }
        for (const n of w.nodes.values()) {
          if (n.dirty) { host.post({ t: 'set', win: w.id, node: n.id, props: { ...n.props } }); n.dirty = false; }
          if (n.kind === 'canvas') {
            const d = n.x.cmds as unknown[][], sent = n.x.sent as number;
            if (d.length > sent) { host.post({ t: 'draw', win: w.id, node: n.id, epoch: n.x.epoch as number, cmds: d.slice(sent) }); n.x.sent = d.length; }
          }
        }
      }
      if (w.focus !== undefined) { host.post({ t: 'focus', win: w.id, node: w.focus ? w.focus.id : null }); w.focus = undefined; }
    }
  };
  /** a question: said, and the answer waited for (what else comes meanwhile is handled after it) */
  const ask = (what: string, post: (id: number) => GuiOut): Extract<GuiIn, { t: 'answer' }> => {
    const h = need(what), id = ++asks;
    flush();
    h.post(post(id));
    for (;;) {
      const ev = h.wait(null);
      if (!ev) throw new Error(`${what}: there is nobody to answer (the window is gone)`);
      if (ev.t === 'answer' && ev.id === id) { if (ev.error) throw new Error(`${what}: ${ev.error}`); return ev; }
      if (ev.t !== 'answer') backlog.push(ev);
    }
  };

  // ---- widgets ----
  const touch = (n: Node) => { if (!n.gone) n.dirty = true; };
  const restructure = (w: Win) => { w.whole = true; };
  const call = (fn: Handler | null | undefined, ...a: unknown[]): unknown => (fn ? fn(...a) : undefined);
  const describe = (n: Node): string => {
    const t = n.props.text ?? n.props.label ?? n.props.title;
    return `[${n.kind}${t ? ` "${String(t).slice(0, 40)}"` : ''}${n.props.name ? ` (${String(n.props.name)})` : ''}]`;
  };
  /** a property of a widget: read from what it has, set through `put` (what is given, as it is kept) */
  const prop = (n: Node, name: string, put: (v: unknown) => unknown, after?: () => void) =>
    Object.defineProperty(n.api, name, { enumerable: true, configurable: true, get: () => n.props[name], set: (v: unknown) => { n.props[name] = put(v); after?.(); touch(n); } });
  /** a property the script sets that the window shows in place of what was typed there */
  const shown = (n: Node) => { n.props.rev = ((n.props.rev as number | undefined) ?? 0) + 1; };
  const sizeOrNull = (what: string) => (v: unknown) => (v == null ? null : whole(v, what, 0, 8000));
  const options = (v: unknown, what: string): { texts: string[]; values: unknown[] } => {
    if (!Array.isArray(v)) throw new TypeError(`${what}: its choices are a list (of texts, or of { text, value })`);
    if (v.length > GUI_ROWS) throw new RangeError(`${what}: ${v.length} choices are too many (${GUI_ROWS} at most)`);
    return { texts: v.map(o => (plain(o) ? text(o.text ?? o.value) : text(o))), values: v.map(o => (plain(o) && 'value' in o ? o.value : plain(o) ? o.text : o)) };
  };
  const indexOfValue = (n: Node, v: unknown): number => {
    const vals = n.x.values as unknown[], i = vals.indexOf(v);
    if (i >= 0 || v == null) return i;
    const t = (n.props.options as string[]).indexOf(String(v));
    if (t < 0) throw new RangeError(`${describe(n)}: ${ctx.show(v)} is none of its choices`);
    return t;
  };
  const cell = (v: unknown): string | number | boolean => (typeof v === 'number' || typeof v === 'boolean' ? v : text(v));

  /** what a call that makes a widget was given: the values in order, the function among them, and the options last */
  const taken = (args: unknown[], firstIsThing = false): { pos: unknown[]; fn: Handler | null; o: Opts } => {
    const a = args.slice();
    let o: Opts = {}, fn: Handler | null = null;
    if (a.length > (firstIsThing ? 1 : 0) && plain(a[a.length - 1])) o = { ...(a.pop() as Opts) };
    const pos: unknown[] = [];
    for (const v of a) { if (typeof v === 'function' && !fn) fn = v as Handler; else pos.push(v); }
    return { pos, fn, o };
  };

  const make = (kind: string, win: Win, parent: Node | null, args: unknown[]): Node => {
    if (win.nodes.size >= GUI_WIDGETS) throw new RangeError(`gui: a window has ${GUI_WIDGETS} widgets at most`);
    const what = `gui: ${kind}`;
    const { pos, fn, o } = taken(args, kind === 'image');
    /** an option the kind reads itself (the others are properties set, or an event's function) */
    const take = (k: string): unknown => { const v = o[k]; delete o[k]; return v; };
    const api: Api = {};
    const n: Node = { id: ++ids, kind, win, parent, kids: BOX_KINDS.has(kind) || kind === 'tabs' ? [] : null, api, props: {}, on: {}, events: EVENTS[kind] ?? [], dirty: false, gone: false, x: {} };
    byApi.set(api, n);
    const p = n.props;
    // what every widget has
    p.enabled = true; p.visible = true; p.tooltip = ''; p.width = null; p.height = null; p.grow = 0; p.span = 1; p.name = '';
    prop(n, 'enabled', v => !!v); prop(n, 'visible', v => !!v); prop(n, 'tooltip', text);
    prop(n, 'width', sizeOrNull(`${what}: width`)); prop(n, 'height', sizeOrNull(`${what}: height`));
    prop(n, 'grow', v => clamp(number(v, `${what}: grow`), 0, 100)); prop(n, 'span', v => whole(v, `${what}: span`, 1, 64));
    Object.defineProperty(api, 'name', { enumerable: true, get: () => p.name, set: (v: unknown) => { p.name = text(v); touch(n); } });
    Object.defineProperty(api, 'kind', { enumerable: true, value: kind });
    Object.defineProperty(api, 'window', { enumerable: false, get: () => win.api });
    Object.defineProperty(api, 'parent', { enumerable: false, get: () => (n.parent && n.parent !== win.root ? n.parent.api : win.api) });
    const fixed = (name: string, value: unknown) => Object.defineProperty(api, name, { enumerable: false, value });
    fixed('toString', () => describe(n));
    fixed('toJSON', () => ({ kind, ...(p.name ? { name: p.name } : {}), ...('text' in p ? { text: p.text } : {}), ...('label' in p ? { label: p.label } : {}), ...('value' in api ? { value: api.value } : {}) }));
    fixed('focus', () => { win.focus = n; return api; });
    fixed('remove', () => {
      if (n.gone || !n.parent?.kids) return;
      n.parent.kids.splice(n.parent.kids.indexOf(n), 1);
      const drop = (x: Node) => { x.gone = true; win.nodes.delete(x.id); x.kids?.forEach(drop); };
      drop(n); restructure(win);
    });
    fixed('on', (name: unknown, f: unknown) => {
      const e = String(name).replace(/^on/i, '').toLowerCase();
      if (!n.events.includes(e)) throw new TypeError(`${describe(n)} tells of ${n.events.length ? n.events.map(x => `"${x}"`).join(', ') : 'nothing'}, not of "${String(name)}"`);
      if (f != null && typeof f !== 'function') throw new TypeError(`${describe(n)}.on("${e}"): a function is wanted`);
      n.on[e] = (f as Handler | null) ?? null; watching(e);
      return api;
    });
    /** what the window is to tell of only when the script wants it (a canvas' moves and wheel) */
    const watching = (e: string) => { if (kind === 'canvas' && (e === 'move' || e === 'wheel' || e === 'down' || e === 'up')) { p[`${e}s`] = !!n.on[e]; touch(n); } };
    for (const e of n.events) Object.defineProperty(api, eventProp(e), { enumerable: true, get: () => n.on[e] ?? null, set: (f: unknown) => { if (f != null && typeof f !== 'function') throw new TypeError(`${describe(n)}.${eventProp(e)}: a function is wanted`); n.on[e] = (f as Handler | null) ?? null; watching(e); } });
    const label = (i = 0) => { p.label = text(pos[i]); prop(n, 'label', text); };
    const value = (put: (v: unknown) => unknown, start: unknown) => {
      const given = take('value');
      p.value = put(given === undefined ? start : given);
      Object.defineProperty(api, 'value', { enumerable: true, get: () => p.value, set: (v: unknown) => { p.value = put(v); shown(n); touch(n); } });
    };

    switch (kind) {
      case 'column': case 'tab':
        p.gap = 8; p.pad = kind === 'tab' ? 10 : 0; p.scroll = false; p.align = 'stretch';
        prop(n, 'gap', v => whole(v, `${what}: gap`, 0, 200)); prop(n, 'pad', v => whole(v, `${what}: pad`, 0, 200)); prop(n, 'scroll', v => !!v); prop(n, 'align', v => oneOf(v, ALIGN, `${what}: align`));
        if (kind === 'tab') { p.title = text(pos[0]); prop(n, 'title', text); }
        break;
      case 'row':
        p.gap = 8; p.align = 'center'; p.justify = 'start'; p.wrap = false;
        prop(n, 'gap', v => whole(v, `${what}: gap`, 0, 200)); prop(n, 'align', v => oneOf(v, ALIGN, `${what}: align`)); prop(n, 'justify', v => oneOf(v, JUSTIFY, `${what}: justify`)); prop(n, 'wrap', v => !!v);
        break;
      case 'group':
        p.title = text(pos[0]); p.gap = 8;
        prop(n, 'title', text); prop(n, 'gap', v => whole(v, `${what}: gap`, 0, 200));
        break;
      case 'grid': {
        const cols = (v: unknown): number | string[] => {
          if (Array.isArray(v)) return v.map(c => { const s = typeof c === 'number' ? `${whole(c, `${what}: columns`, 0, 4000)}px` : String(c).trim(); if (!/^(?:auto|\d+(?:\.\d+)?(?:px|fr|%))$/.test(s)) throw new TypeError(`${what}: a column is a width in pixels, "auto", "1fr" or "50%" (not "${String(c)}")`); return s; });
          return whole(v ?? 2, `${what}: columns`, 1, 64);
        };
        p.columns = cols(pos[0] ?? take('columns')); p.gap = 8;
        prop(n, 'columns', cols); prop(n, 'gap', v => whole(v, `${what}: gap`, 0, 200));
        break;
      }
      case 'tabs':
        p.selected = 0;
        Object.defineProperty(api, 'selected', { enumerable: true, get: () => p.selected, set: (v: unknown) => { p.selected = clamp(Math.round(number(v, `${what}: selected`)), 0, Math.max(0, n.kids!.length - 1)); touch(n); } });
        fixed('tab', (...a: unknown[]) => add(n, 'tab', a).api);
        Object.defineProperty(api, 'pages', { enumerable: false, get: () => n.kids!.map(k => k.api) });
        break;
      case 'label':
        p.text = text(pos[0]); p.bold = false; p.dim = false; p.mono = false; p.color = null; p.wrap = false;
        prop(n, 'text', text); prop(n, 'bold', v => !!v); prop(n, 'dim', v => !!v); prop(n, 'mono', v => !!v); prop(n, 'wrap', v => !!v); prop(n, 'color', v => (v == null ? null : color(v, `${what}: color`)));
        break;
      case 'heading':
        p.text = text(pos[0]); prop(n, 'text', text);
        break;
      case 'text': {
        const cut = (v: unknown) => { const s = text(v); return s.length > GUI_TEXT ? s.slice(s.length - GUI_TEXT) : s; };
        p.text = cut(pos[0]); p.mono = true; p.wrap = false; p.lines = 0; p.tail = false;
        prop(n, 'text', cut); prop(n, 'mono', v => !!v); prop(n, 'wrap', v => !!v); prop(n, 'lines', v => whole(v, `${what}: lines`, 0, 200)); prop(n, 'tail', v => !!v);
        fixed('append', (...v: unknown[]) => { const had = p.text as string; p.text = cut(had + (had && !had.endsWith('\n') ? '\n' : '') + v.map(text).join(' ')); p.tail = true; touch(n); return api; });
        fixed('clear', () => { p.text = ''; touch(n); return api; });
        break;
      }
      case 'button': case 'link':
        p.text = text(pos[0]); prop(n, 'text', text);
        if (kind === 'button') { p.primary = false; p.danger = false; prop(n, 'primary', v => !!v); prop(n, 'danger', v => !!v); }
        break;
      case 'checkbox':
        p.text = text(pos[0]); prop(n, 'text', text);
        value(v => !!v, typeof pos[1] === 'boolean' ? pos[1] : false);
        break;
      case 'radio': case 'select': {
        if (Array.isArray(pos[0])) pos.unshift('');
        label();
        const set = (v: unknown) => { const g = options(v, what); n.x.values = g.values; return g.texts; };
        p.options = set(pos[1] ?? take('options') ?? []); p.index = (n.x.values as unknown[]).length && kind === 'select' ? 0 : -1;
        if (kind === 'radio') { p.row = false; prop(n, 'row', v => !!v); }
        Object.defineProperty(api, 'options', { enumerable: true, get: () => (p.options as string[]).slice(), set: (v: unknown) => { const had = api.value; p.options = set(v); const i = (n.x.values as unknown[]).indexOf(had); p.index = i >= 0 ? i : kind === 'select' && (p.options as string[]).length ? 0 : -1; touch(n); } });
        Object.defineProperty(api, 'index', { enumerable: true, get: () => p.index, set: (v: unknown) => { p.index = clamp(Math.round(number(v, `${what}: index`)), -1, (p.options as string[]).length - 1); touch(n); } });
        Object.defineProperty(api, 'value', { enumerable: true, get: () => ((p.index as number) >= 0 ? (n.x.values as unknown[])[p.index as number] : null), set: (v: unknown) => { p.index = indexOfValue(n, v); touch(n); } });
        Object.defineProperty(api, 'text', { enumerable: true, get: () => ((p.index as number) >= 0 ? (p.options as string[])[p.index as number] : '') });
        { const v = take('value'); if (v !== undefined) p.index = indexOfValue(n, v); }
        break;
      }
      case 'input':
        label(); p.placeholder = ''; p.password = false; p.mono = false;
        prop(n, 'placeholder', text); prop(n, 'password', v => !!v); prop(n, 'mono', v => !!v);
        value(text, '');
        break;
      case 'textarea':
        label(); p.placeholder = ''; p.lines = 4; p.mono = true;
        prop(n, 'placeholder', text); prop(n, 'lines', v => whole(v, `${what}: lines`, 1, 100)); prop(n, 'mono', v => !!v);
        value(text, '');
        break;
      case 'number': {
        label(); p.min = null; p.max = null; p.step = 1; p.hex = false; p.digits = 0; p.error = '';
        const lim = (v: unknown) => (v == null ? null : number(v, what));
        const fit = (v: unknown): number => {
          let x = number(v, `${what}: value`);
          if (p.min != null) x = Math.max(p.min as number, x);
          if (p.max != null) x = Math.min(p.max as number, x);
          return x;
        };
        n.x.fit = fit;
        prop(n, 'min', lim, () => shown(n)); prop(n, 'max', lim, () => shown(n)); prop(n, 'step', v => Math.abs(number(v, `${what}: step`)) || 1); prop(n, 'hex', v => !!v, () => shown(n)); prop(n, 'digits', v => whole(v, `${what}: digits`, 0, 16), () => shown(n));
        for (const k of ['min', 'max', 'step', 'hex', 'digits']) { const v = take(k); if (v !== undefined) api[k] = v; }
        value(v => { p.error = ''; return fit(v); }, 0);
        Object.defineProperty(api, 'error', { enumerable: true, get: () => p.error });
        break;
      }
      case 'address': {
        label(); p.error = '';
        const at = (v: unknown): number | null => { p.error = ''; if (v == null || v === '') return null; return addrOf(v); };
        value(at, null);
        Object.defineProperty(api, 'error', { enumerable: true, get: () => p.error });
        break;
      }
      case 'slider': {
        label(); p.min = 0; p.max = 100; p.step = 1; p.show = true;
        prop(n, 'min', v => number(v, `${what}: min`)); prop(n, 'max', v => number(v, `${what}: max`)); prop(n, 'step', v => Math.abs(number(v, `${what}: step`)) || 1); prop(n, 'show', v => !!v);
        for (const k of ['min', 'max', 'step']) { const v = take(k); if (v !== undefined) api[k] = v; }
        value(v => clamp(number(v, `${what}: value`), p.min as number, p.max as number), p.min);
        break;
      }
      case 'progress':
        p.value = 0; p.text = '';
        prop(n, 'value', v => (v == null ? null : clamp(number(v, `${what}: value`), 0, 1))); prop(n, 'text', text);
        if (pos[0] !== undefined) p.value = pos[0] == null ? null : clamp(number(pos[0], `${what}: value`), 0, 1);
        break;
      case 'list': {
        const set = (v: unknown) => {
          if (!Array.isArray(v)) throw new TypeError(`${what}: its items are a list (of texts, or of things with a text)`);
          if (v.length > GUI_ROWS) throw new RangeError(`${what}: ${v.length} items are too many (${GUI_ROWS} at most)`);
          n.x.items = v.slice();
          return v.map(i => (plain(i) ? text(i.text ?? i.name ?? i.label ?? i) : text(i)));
        };
        p.items = set(pos[0] ?? take('items') ?? []); p.selected = -1; p.lines = 8; p.mono = false;
        Object.defineProperty(api, 'items', { enumerable: true, get: () => (n.x.items as unknown[]).slice(), set: (v: unknown) => { p.items = set(v); p.selected = Math.min(p.selected as number, (p.items as string[]).length - 1); touch(n); } });
        Object.defineProperty(api, 'selected', { enumerable: true, get: () => p.selected, set: (v: unknown) => { p.selected = clamp(Math.round(number(v ?? -1, `${what}: selected`)), -1, (p.items as string[]).length - 1); touch(n); } });
        Object.defineProperty(api, 'value', { enumerable: true, get: () => ((p.selected as number) >= 0 ? (n.x.items as unknown[])[p.selected as number] : null), set: (v: unknown) => { p.selected = (n.x.items as unknown[]).indexOf(v); touch(n); } });
        prop(n, 'lines', v => whole(v, `${what}: lines`, 1, 100)); prop(n, 'mono', v => !!v);
        fixed('add', (v: unknown) => { (n.x.items as unknown[]).push(v); p.items = set(n.x.items); touch(n); return api; });
        break;
      }
      case 'table': {
        const cols = (v: unknown) => {
          if (!Array.isArray(v) || !v.length) throw new TypeError(`${what}: its columns are a list (of titles, or of { title, key, width, align, mono })`);
          n.x.keys = v.map(c => (plain(c) && c.key != null ? String(c.key) : null));
          return v.map(c => (plain(c) ? { title: text(c.title ?? c.key), width: c.width == null ? null : whole(c.width, `${what}: a column's width`, 0, 4000), align: oneOf(c.align ?? 'left', ['left', 'right', 'center'], `${what}: a column's align`), mono: !!c.mono } : { title: text(c), width: null, align: 'left', mono: false }));
        };
        const rows = (v: unknown) => {
          if (!Array.isArray(v)) throw new TypeError(`${what}: its rows are a list (each a list of cells, or a thing with the columns' keys)`);
          if (v.length > GUI_ROWS) throw new RangeError(`${what}: ${v.length} rows are too many (${GUI_ROWS} at most)`);
          n.x.rows = v.slice();
          const keys = n.x.keys as (string | null)[];
          return v.map(r => (Array.isArray(r) ? keys.map((_, i) => cell(r[i])) : plain(r) || (r && typeof r === 'object') ? keys.map((k, i) => cell((r as Opts)[k ?? String(i)])) : [cell(r)]));
        };
        p.columns = cols(pos[0] ?? take('columns')); p.rows = rows(pos[1] ?? take('rows') ?? []); p.selected = -1; p.lines = 10; p.sortable = false;
        Object.defineProperty(api, 'columns', { enumerable: true, get: () => p.columns, set: (v: unknown) => { p.columns = cols(v); p.rows = rows(n.x.rows); touch(n); } });
        Object.defineProperty(api, 'rows', { enumerable: true, get: () => (n.x.rows as unknown[]).slice(), set: (v: unknown) => { p.rows = rows(v); p.selected = Math.min(p.selected as number, (p.rows as unknown[]).length - 1); touch(n); } });
        Object.defineProperty(api, 'selected', { enumerable: true, get: () => p.selected, set: (v: unknown) => { p.selected = clamp(Math.round(number(v ?? -1, `${what}: selected`)), -1, (p.rows as unknown[]).length - 1); touch(n); } });
        Object.defineProperty(api, 'value', { enumerable: true, get: () => ((p.selected as number) >= 0 ? (n.x.rows as unknown[])[p.selected as number] : null) });
        prop(n, 'lines', v => whole(v, `${what}: lines`, 1, 100)); prop(n, 'sortable', v => !!v);
        fixed('add', (r: unknown) => { (n.x.rows as unknown[]).push(r); p.rows = rows(n.x.rows); touch(n); return api; });
        break;
      }
      case 'tree': {
        const set = (v: unknown) => {
          if (!Array.isArray(v)) throw new TypeError(`${what}: its nodes are a list (each { text, children, open })`);
          const by = new Map<number, unknown>();
          let count = 0;
          const spec = (x: unknown): unknown => {
            if (++count > GUI_ROWS) throw new RangeError(`${what}: its nodes are too many (${GUI_ROWS} at most)`);
            const id = count; by.set(id, x);
            if (!plain(x)) return { id, text: text(x), open: false, children: [] };
            return { id, text: text(x.text ?? x.name ?? x.label), open: !!x.open, children: Array.isArray(x.children) ? x.children.map(spec) : [] };
          };
          const out = v.map(spec);
          n.x.by = by; n.x.nodes = v;
          return out;
        };
        p.nodes = set(pos[0] ?? take('nodes') ?? []); p.selected = null; p.lines = 10;
        Object.defineProperty(api, 'nodes', { enumerable: true, get: () => n.x.nodes, set: (v: unknown) => { p.nodes = set(v); p.selected = null; touch(n); } });
        Object.defineProperty(api, 'value', { enumerable: true, get: () => (p.selected == null ? null : (n.x.by as Map<number, unknown>).get(p.selected as number) ?? null), set: (v: unknown) => { let id: number | null = null; for (const [k, x] of n.x.by as Map<number, unknown>) if (x === v) id = k; p.selected = id; touch(n); } });
        prop(n, 'lines', v => whole(v, `${what}: lines`, 1, 100));
        break;
      }
      case 'hex': {
        const src = pos[0], len = pos[1] ?? take('length'), from = take('start');
        p.columns = 16; p.text = 'petscii'; p.selected = null; p.lines = 8;
        const show = (from: unknown, length?: unknown) => {
          if (typeof from === 'number' || typeof from === 'string') {
            const at = ctx.addr(from), l = clamp(Math.round(number(length ?? 256, `${what}: length`)), 1, 0x10000 - at);
            n.x.live = { at, length: l }; p.start = at; p.bytes = ctx.mem.slice(at, at + l);
          } else { n.x.live = null; p.bytes = Uint8Array.from(bytesOf(from ?? [], null, what)); if (p.start == null) p.start = 0; }
          p.selected = null; touch(n);
          return api;
        };
        p.start = from == null ? null : whole(from, `${what}: start`, 0, 0xffffff);
        show(src ?? [], len);
        fixed('show', show);
        Object.defineProperty(api, 'bytes', { enumerable: true, get: () => p.bytes, set: (v: unknown) => { show(v); } });
        Object.defineProperty(api, 'start', { enumerable: true, get: () => p.start, set: (v: unknown) => { p.start = whole(v, `${what}: start`, 0, 0xffffff); n.x.live = null; touch(n); } });
        prop(n, 'columns', v => whole(v, `${what}: columns`, 1, 64)); prop(n, 'text', v => oneOf(v, HEX_TEXT, `${what}: text`)); prop(n, 'lines', v => whole(v, `${what}: lines`, 1, 100));
        Object.defineProperty(api, 'selected', { enumerable: true, get: () => p.selected, set: (v: unknown) => { p.selected = v == null ? null : whole(v, `${what}: selected`, 0, 0xffffff); touch(n); } });
        break;
      }
      case 'canvas': {
        const side = (v: unknown, w: string) => whole(v, `${what}: ${w}`, 1, GUI_CANVAS);
        p.width = side(pos[0] ?? take('width') ?? 320, 'width'); p.height = side(pos[1] ?? take('height') ?? 200, 'height'); p.scale = 1; p.background = 0; p.cursor = 'default'; p.smooth = false;
        p.moves = false; p.wheels = false; p.downs = false; p.ups = false;
        Object.defineProperty(api, 'width', { enumerable: true, get: () => p.width, set: (v: unknown) => { p.width = side(v, 'width'); touch(n); } });
        Object.defineProperty(api, 'height', { enumerable: true, get: () => p.height, set: (v: unknown) => { p.height = side(v, 'height'); touch(n); } });
        prop(n, 'scale', v => clamp(number(v, `${what}: scale`), 0.25, 32)); prop(n, 'background', v => color(v, `${what}: background`)); prop(n, 'cursor', v => oneOf(v, ['default', 'crosshair', 'pointer', 'move', 'none'], `${what}: cursor`)); prop(n, 'smooth', v => !!v);
        n.x.cmds = []; n.x.sent = 0; n.x.epoch = 1;
        const cmds = () => n.x.cmds as unknown[][];
        const draw = (...c: unknown[]) => { if (cmds().length >= GUI_DRAW) throw new RangeError(`${what}: it keeps ${GUI_DRAW.toLocaleString('en-US')} drawing commands at most: clear() it before drawing a new picture`); cmds().push(c); return api; };
        const xy = (v: unknown, w: string) => { const x = Number(v); if (!Number.isFinite(x)) throw new TypeError(`${what}.${w}: ${ctx.show(v)} is no place on the canvas`); return Math.round(x * 100) / 100; };
        const k = (v: unknown) => (plain(v) ? v : {});
        fixed('clear', (c?: unknown) => { n.x.cmds = [['clear', c == null ? null : color(c, `${what}.clear`)]]; n.x.sent = 0; n.x.epoch = (n.x.epoch as number) + 1; return api; });
        fixed('pixel', (x: unknown, y: unknown, c: unknown) => draw('rect', xy(x, 'pixel'), xy(y, 'pixel'), 1, 1, color(c, `${what}.pixel`), true, 1));
        fixed('line', (x1: unknown, y1: unknown, x2: unknown, y2: unknown, c: unknown, o2?: unknown) => draw('line', xy(x1, 'line'), xy(y1, 'line'), xy(x2, 'line'), xy(y2, 'line'), color(c, `${what}.line`), clamp(Number(k(o2).width ?? 1) || 1, 0.25, 64)));
        fixed('rect', (x: unknown, y: unknown, w: unknown, h: unknown, c: unknown, o2?: unknown) => draw('rect', xy(x, 'rect'), xy(y, 'rect'), xy(w, 'rect'), xy(h, 'rect'), color(c, `${what}.rect`), !!k(o2).fill, clamp(Number(k(o2).width ?? 1) || 1, 0.25, 64)));
        fixed('fill', (x: unknown, y: unknown, w: unknown, h: unknown, c: unknown) => draw('rect', xy(x, 'fill'), xy(y, 'fill'), xy(w, 'fill'), xy(h, 'fill'), color(c, `${what}.fill`), true, 1));
        fixed('circle', (x: unknown, y: unknown, r: unknown, c: unknown, o2?: unknown) => draw('circle', xy(x, 'circle'), xy(y, 'circle'), Math.abs(xy(r, 'circle')), color(c, `${what}.circle`), !!k(o2).fill, clamp(Number(k(o2).width ?? 1) || 1, 0.25, 64)));
        fixed('text', (x: unknown, y: unknown, t: unknown, c: unknown = 1, o2?: unknown) => draw('text', xy(x, 'text'), xy(y, 'text'), text(t).slice(0, 2000), color(c, `${what}.text`), clamp(Number(k(o2).size ?? 12) || 12, 4, 200), !!k(o2).mono, !!k(o2).bold, oneOf(k(o2).align ?? 'left', ['left', 'center', 'right'], `${what}.text: align`)));
        fixed('image', (x: unknown, y: unknown, pic: unknown, o2?: unknown) => { const g = pictureOf(pic, `${what}.image`); return draw('image', xy(x, 'image'), xy(y, 'image'), g.width, g.height, g.pixels.slice(), g.palette, clamp(Number(k(o2).scale ?? 1) || 1, 0.25, 64)); });
        break;
      }
      case 'image': {
        const pic = (v: unknown) => { const g = pictureOf(v, what); return { width: g.width, height: g.height, pixels: g.pixels.slice(), palette: g.palette }; };
        p.image = pic(pos[0] ?? take('image')); p.scale = 1; p.smooth = false;
        prop(n, 'image', pic); prop(n, 'scale', v => clamp(number(v, `${what}: scale`), 0.25, 32)); prop(n, 'smooth', v => !!v);
        break;
      }
      case 'separator': break;
      case 'space':
        p.size = pos[0] == null ? 8 : whole(pos[0], `${what}: size`, 0, 2000); prop(n, 'size', v => whole(v, `${what}: size`, 0, 2000));
        break;
      default: throw new TypeError(`gui: there is no widget "${kind}"`);
    }
    if (fn) { const e = MAIN_EVENT[kind]; if (!e) throw new TypeError(`${describe(n)} tells of nothing: it takes no function`); n.on[e] = fn; }
    // the options: an event's function (onClick), or a property set
    for (const [k, v] of Object.entries(o)) {
      if (k === 'id') { p.name = text(v); continue; }
      if (/^on[A-Z]/.test(k)) { (api.on as Handler)(k, v); continue; }
      if (!(k in api) || typeof api[k] === 'function') throw new TypeError(`${describe(n)} has no "${k}" (it has ${[...Object.keys(api).filter(x => x !== 'kind' && !/^on[A-Z]/.test(x)), ...n.events.map(eventProp)].join(', ')})`);
      api[k] = v;
    }
    n.dirty = false;
    if (BOX_KINDS.has(kind)) boxMethods(n, api);
    win.nodes.set(n.id, n);
    return n;
  };
  const add = (parent: Node, kind: string, args: unknown[]): Node => {
    if (parent.gone || !parent.win.open) throw new Error(`gui: ${describe(parent)} is not in a window any more`);
    const n = make(kind, parent.win, parent, args);
    parent.kids!.push(n); restructure(parent.win);
    return n;
  };
  /** what makes widgets in a box (a window, a row, a column, a group, a grid, a tab) */
  const WIDGETS = ['row', 'column', 'group', 'grid', 'tabs', 'label', 'heading', 'text', 'button', 'link', 'checkbox', 'radio', 'select', 'input', 'number', 'address', 'textarea', 'slider', 'progress', 'list', 'table', 'tree', 'hex', 'canvas', 'image', 'separator', 'space'];
  const boxMethods = (n: Node, api: Api) => {
    for (const k of WIDGETS) Object.defineProperty(api, k, { enumerable: false, value: (...a: unknown[]) => add(n, k, a).api });
    Object.defineProperty(api, 'children', { enumerable: false, get: () => n.kids!.map(k => k.api) });
    Object.defineProperty(api, 'clear', { enumerable: false, value: () => { for (const k of n.kids!.slice()) (k.api.remove as () => void)(); return api; } });
  };
  const walk = (n: Node, f: (x: Node) => void) => { f(n); n.kids?.forEach(k => walk(k, f)); };

  // ---- windows ----
  const menuItem = (w: Win, into: MenuItem[], t: unknown, fn: unknown, o: unknown, sep = false): MenuItem => {
    const k = plain(fn) ? fn : plain(o) ? o : {};
    const m: MenuItem = { id: ++ids, text: text(t), key: text(k.key), enabled: k.enabled === undefined ? true : !!k.enabled, checked: k.checked == null ? null : !!k.checked, sep, fn: typeof fn === 'function' ? fn as Handler : null, kids: null, api: {} };
    const p = (name: 'text' | 'key' | 'enabled' | 'checked', put: (v: unknown) => unknown) => Object.defineProperty(m.api, name, { enumerable: true, get: () => m[name], set: (v: unknown) => { (m as unknown as Opts)[name] = put(v); w.framed = true; } });
    p('text', text); p('key', text); p('enabled', v => !!v); p('checked', v => (v == null ? null : !!v));
    Object.defineProperty(m.api, 'onClick', { enumerable: true, get: () => m.fn, set: (f: unknown) => { m.fn = typeof f === 'function' ? f as Handler : null; } });
    Object.defineProperty(m.api, 'toString', { enumerable: false, value: () => `[menu item "${m.text}"]` });
    Object.defineProperty(m.api, 'toJSON', { enumerable: false, value: () => ({ text: m.text, enabled: m.enabled, checked: m.checked }) });
    into.push(m); w.items.set(m.id, m); w.framed = true;
    return m;
  };
  const menuApi = (w: Win, m: MenuItem): Api => {
    m.kids = [];
    const api = m.api;
    Object.defineProperty(api, 'item', { enumerable: false, value: (t: unknown, fn?: unknown, o?: unknown) => menuItem(w, m.kids!, t, fn, o).api });
    Object.defineProperty(api, 'separator', { enumerable: false, value: () => { menuItem(w, m.kids!, '', null, null, true); return api; } });
    Object.defineProperty(api, 'submenu', { enumerable: false, value: (t: unknown) => menuApi(w, menuItem(w, m.kids!, t, null, null)) });
    Object.defineProperty(api, 'clear', { enumerable: false, value: () => { m.kids = []; w.framed = true; return api; } });
    return api;
  };
  const closeWin = (w: Win) => {
    if (!w.open) return;
    w.open = false;
    host?.post({ t: 'close', win: w.id });
    wins.splice(wins.indexOf(w), 1);
    walk(w.root, n => { n.gone = true; });
  };
  const window = (title?: unknown, o?: unknown): Api => {
    need('gui.window');
    if (wins.length >= GUI_WINDOWS) throw new RangeError(`gui.window: a run has ${GUI_WINDOWS} windows open at most`);
    const k = plain(title) ? title : plain(o) ? o : {};
    const api: Api = {};
    const w: Win = {
      id: ++ids, api, root: null as unknown as Node, nodes: new Map(), open: true,
      frame: { title: plain(title) ? text(title.title) : text(title ?? 'Script'), width: 360, height: null, x: null, y: null, modal: false, resizable: true, closable: true, status: '' },
      menus: [], items: new Map(), on: {}, whole: true, framed: false, focus: undefined,
    };
    w.root = make('column', w, null, [{ pad: 12 }]);
    // (the window makes widgets as its root does, and has no size and name of a widget's)
    boxMethods(w.root, api);
    const f = w.frame;
    const fp = (name: keyof Win['frame'], put: (v: unknown) => unknown) => Object.defineProperty(api, name, { enumerable: true, get: () => f[name], set: (v: unknown) => { (f as Opts)[name] = put(v); w.framed = true; } });
    fp('title', text); fp('status', text);
    fp('width', v => whole(v, 'gui.window: width', 120, 4000)); fp('height', v => (v == null ? null : whole(v, 'gui.window: height', 60, 4000)));
    fp('x', v => (v == null ? null : whole(v, 'gui.window: x', -4000, 8000))); fp('y', v => (v == null ? null : whole(v, 'gui.window: y', -4000, 8000)));
    fp('modal', v => !!v); fp('resizable', v => !!v); fp('closable', v => !!v);
    for (const name of ['gap', 'pad', 'scroll', 'align']) Object.defineProperty(api, name, { enumerable: true, get: () => w.root.api[name], set: (v: unknown) => { w.root.api[name] = v; } });
    Object.defineProperty(api, 'open', { enumerable: true, get: () => w.open });
    for (const e of ['close', 'key', 'resize', 'move']) Object.defineProperty(api, eventProp(e), { enumerable: true, get: () => w.on[e] ?? null, set: (fn: unknown) => { if (fn != null && typeof fn !== 'function') throw new TypeError(`gui.window: ${eventProp(e)} is a function`); w.on[e] = (fn as Handler | null) ?? null; if (e === 'key') w.framed = true; } });
    const fixed = (name: string, value: unknown) => Object.defineProperty(api, name, { enumerable: false, value });
    fixed('toString', () => `[window "${f.title}"${w.open ? '' : ', closed'}]`);
    fixed('toJSON', () => ({ window: f.title, open: w.open }));
    fixed('close', () => { closeWin(w); });
    fixed('focus', (widget?: unknown) => { const n = widget == null ? null : byApi.get(widget as object); if (widget != null && (!n || n.win !== w)) throw new TypeError('gui.window: focus() takes a widget of the window'); w.focus = n ?? null; return api; });
    fixed('center', () => { f.x = null; f.y = null; w.framed = true; return api; });
    fixed('menu', (t: unknown) => menuApi(w, menuItem(w, w.menus, t, null, null)));
    fixed('find', (name: unknown) => { let hit: Api | null = null; walk(w.root, n => { if (!hit && n !== w.root && n.props.name === String(name)) hit = n.api; }); return hit; });
    fixed('values', () => { const out: Opts = {}; walk(w.root, n => { if (n.props.name && 'value' in n.api) out[String(n.props.name)] = n.api.value; }); return out; });
    fixed('set', (values: unknown) => {
      if (!plain(values)) throw new TypeError('gui.window: set() takes { name: value }');
      for (const [name, v] of Object.entries(values)) { const x = (api.find as (n: string) => Api | null)(name); if (!x || !('value' in x)) throw new ReferenceError(`gui.window: it has no widget "${name}" with a value`); x.value = v; }
      return api;
    });
    fixed('on', (name: unknown, fn: unknown) => { const e = String(name).replace(/^on/i, '').toLowerCase(); if (!['close', 'key', 'resize', 'move'].includes(e)) throw new TypeError(`gui.window tells of "close", "key", "resize" and "move", not of "${String(name)}"`); api[eventProp(e)] = fn; return api; });
    for (const [key, v] of Object.entries(k)) {
      if (plain(title) && key === 'title') continue;
      if (!(key in api) || typeof api[key] === 'function' && !/^on[A-Z]/.test(key)) throw new TypeError(`gui.window has no "${key}" (it has title, width, height, x, y, modal, resizable, closable, status, pad, gap, scroll, onClose, onKey, onResize, onMove)`);
      api[key] = v;
    }
    winByApi.set(api, w); wins.push(w);
    return api;
  };

  // ---- what comes from the windows ----
  const handle = (ev: GuiIn): void => {
    if (ev.t === 'answer') return;
    const w = wins.find(x => x.id === ev.win);
    if (!w) return;
    switch (ev.t) {
      case 'close':
        if (call(w.on.close, w.api) === false) return;
        closeWin(w);
        return;
      case 'menu': { const m = w.items.get(ev.item); if (m && m.enabled) call(m.fn, m.api); return; }
      case 'key': call(w.on.key, { key: String(ev.key), shift: !!ev.shift, ctrl: !!ev.ctrl, alt: !!ev.alt }, w.api); return;
      case 'frame': {
        const f = w.frame, sized = f.width !== ev.width || (f.height ?? ev.height) !== ev.height, moved = f.x !== ev.x || f.y !== ev.y;
        f.x = ev.x; f.y = ev.y; f.width = ev.width; f.height = ev.height;
        if (sized) call(w.on.resize, ev.width, ev.height, w.api);
        if (moved) call(w.on.move, ev.x, ev.y, w.api);
        return;
      }
      case 'event': break;
    }
    const n = w.nodes.get(ev.node);
    if (!n || n.gone || !n.props.enabled) return;
    const p = n.props, v = ev.value, on = n.on;
    const pointer = () => ({ x: 0, y: 0, button: 0, buttons: 0, shift: false, ctrl: false, alt: false, ...(ev.at ?? {}) });
    if (ev.name === 'click' || ev.name === 'down' || ev.name === 'move' || ev.name === 'up' || ev.name === 'wheel') {
      if (n.kind === 'canvas' || n.kind === 'image') call(on[ev.name], pointer(), n.api); else if (ev.name === 'click') call(on.click, n.api);
      return;
    }
    if (ev.name === 'enter') { call(on.enter, n.api.value, n.api); return; }
    if (ev.name === 'open') {
      if (n.kind === 'list') { const i = Number(v); call(on.open, (n.x.items as unknown[])[i], i, n.api); }
      else if (n.kind === 'table') { const i = Number(v); call(on.open, (n.x.rows as unknown[])[i], i, n.api); }
      else if (n.kind === 'tree') call(on.open, (n.x.by as Map<number, unknown>).get(Number(v)), n.api);
      return;
    }
    if (ev.name === 'toggle' && n.kind === 'tree') {
      // (a node opened or closed in the window: the tree as it is kept says the same when it is next said)
      const set = (list: { id: number; open: boolean; children: unknown[] }[]): void => { for (const x of list) { if (x.id === Number(v)) x.open = !x.open; set(x.children as never); } };
      set(p.nodes as never);
      return;
    }
    if (ev.name !== 'change' && ev.name !== 'select') return;
    switch (n.kind) {
      case 'checkbox': p.value = !!v; call(on.change, p.value, n.api); return;
      case 'input': case 'textarea': p.value = String(v ?? ''); call(on.change, p.value, n.api); return;
      case 'slider': p.value = clamp(Number(v) || 0, p.min as number, p.max as number); call(on.change, p.value, n.api); return;
      case 'number': {
        const x = guiNumber(v, !!p.hex);
        if (x == null) { p.error = String(v ?? '').trim() ? 'not a number' : 'a number is wanted'; touch(n); return; }
        p.error = ''; p.value = (n.x.fit as (v: unknown) => number)(x); shown(n); touch(n);
        call(on.change, p.value, n.api);
        return;
      }
      case 'address': {
        const t = String(v ?? '').trim();
        if (!t) { p.error = ''; p.value = null; shown(n); touch(n); call(on.change, null, n.api); return; }
        try { p.value = addrOf(t); } catch (e) { p.error = e instanceof Error ? e.message : String(e); touch(n); return; }
        p.error = ''; shown(n); touch(n);
        call(on.change, p.value, n.api);
        return;
      }
      case 'radio': case 'select': p.index = clamp(Math.round(Number(v)), -1, (p.options as string[]).length - 1); call(on.change, n.api.value, n.api); return;
      case 'list': p.selected = clamp(Math.round(Number(v)), -1, (p.items as string[]).length - 1); call(on.change, n.api.value, p.selected, n.api); return;
      case 'table': p.selected = clamp(Math.round(Number(v)), -1, (p.rows as unknown[]).length - 1); call(on.select, n.api.value, p.selected, n.api); return;
      case 'tree': p.selected = v == null ? null : Number(v); call(on.select, n.api.value, n.api); return;
      case 'tabs': p.selected = clamp(Math.round(Number(v)), 0, Math.max(0, n.kids!.length - 1)); call(on.change, p.selected, n.api); return;
      case 'hex': p.selected = v == null ? null : Number(v); call(on.select, p.selected, n.api); return;
    }
  };
  const fire = (): boolean => {
    const now = clock();
    let any = false;
    for (const t of timers.slice()) {
      if (!t.live || t.due > now) continue;
      any = true;
      if (t.every > 0) t.due = Math.max(now, t.due + t.every); else { t.live = false; timers.splice(timers.indexOf(t), 1); }
      t.fn(t.api);
    }
    return any;
  };
  /** one turn: what changed is shown, the next thing from the windows (waited for `ms` at most) is handled, and the
   *  timers that are due run. Gives false when there is nobody left to do anything */
  const turn = (ms: number | null): boolean => {
    flush();
    const now = clock(), next = timers.reduce<number | null>((m, t) => (t.live && (m == null || t.due < m) ? t.due : m), null);
    const most = next == null ? ms : ms == null ? Math.max(0, next - now) : Math.min(ms, Math.max(0, next - now));
    const ev = backlog.shift() ?? host!.wait(most);
    if (ev) handle(ev);
    const fired = fire();
    return !!ev || fired || most != null;
  };
  const run = () => {
    if (!host) return;
    quitting = false;
    while (wins.length && !quitting) if (!turn(null)) { for (const w of wins.slice()) closeWin(w); break; }
    flush();
  };
  const timer = (ms: unknown, fn: unknown, every: boolean, what: string): Api => {
    need(what);
    if (typeof fn !== 'function') throw new TypeError(`${what}: a function is wanted`);
    if (timers.length >= GUI_TIMERS) throw new RangeError(`${what}: a run has ${GUI_TIMERS} timers at most`);
    const d = clamp(number(ms, what), every ? 10 : 0, 86_400_000);
    const t: Timer = { due: clock() + d, every: every ? d : 0, fn: fn as Handler, live: true, api: {} };
    Object.defineProperty(t.api, 'active', { enumerable: true, get: () => t.live });
    Object.defineProperty(t.api, 'cancel', { enumerable: false, value: () => { t.live = false; const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); } });
    timers.push(t);
    return t.api;
  };

  // ---- dialogs ----
  const dialog = (what: string, d: GuiDialogSpec) => ask(what, id => ({ t: 'dialog', id, dialog: d }));
  const dopt = (o: unknown) => (plain(o) ? o : {});
  const fieldsOf = (fields: unknown): GuiFieldSpec[] => {
    const list: [string, unknown][] = Array.isArray(fields) ? fields.map((f, i) => [plain(f) && f.key != null ? String(f.key) : `field${i + 1}`, f]) : plain(fields) ? Object.entries(fields) : [];
    if (!list.length) throw new TypeError('gui.form: its fields are { name: value } (a value, a list of choices, or { label, value, type, options, hex, min, max })');
    return list.map(([key, f]) => {
      const k = plain(f) ? f : { value: f }, v = Array.isArray(k.value) ? undefined : k.value, opts = Array.isArray(k.options) ? k.options : Array.isArray(k.value) ? k.value : null;
      const type = k.type != null ? oneOf(k.type, ['text', 'number', 'check', 'select', 'area'], `gui.form: the type of "${key}"`) as GuiFieldSpec['type'] : opts ? 'select' : typeof v === 'boolean' ? 'check' : typeof v === 'number' ? 'number' : 'text';
      const label = text(k.label ?? key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()));
      if (type === 'select') { const texts = (opts ?? []).map(text); return { key, label, type, options: texts, value: v == null ? texts[0] ?? '' : text(v) }; }
      if (type === 'check') return { key, label, type, value: !!v };
      if (type === 'number') return { key, label, type, value: v == null ? 0 : number(v, `gui.form: "${key}"`), hex: !!k.hex, min: k.min == null ? null : number(k.min, 'gui.form: min'), max: k.max == null ? null : number(k.max, 'gui.form: max') };
      return { key, label, type, value: text(v), placeholder: text(k.placeholder) };
    });
  };
  const filters = (v: unknown): { name: string; extensions: string[] }[] => (Array.isArray(v) ? v : []).map(f => {
    const k = plain(f) ? f : { name: String(f), extensions: [String(f)] };
    const ext = (Array.isArray(k.extensions) ? k.extensions : [k.extensions ?? '*']).map(e => String(e).replace(/^\*?\./, '').toLowerCase()).filter(e => /^(\*|[a-z0-9]{1,12})$/.test(e));
    return { name: text(k.name).slice(0, 60) || 'Files', extensions: ext.length ? ext : ['*'] };
  });
  const popupItems = (items: unknown, what: string): { spec: GuiMenuItemSpec[]; by: Map<number, unknown> } => {
    if (!Array.isArray(items) || !items.length) throw new TypeError(`${what}: its items are a list (of texts, "-" for a line, or { text, enabled, checked, children })`);
    const by = new Map<number, unknown>();
    const one = (it: unknown): GuiMenuItemSpec => {
      const id = ++ids;
      if (it === '-' || it == null) return { id, text: '', key: '', enabled: false, checked: null, sep: true };
      by.set(id, it);
      if (!plain(it)) return { id, text: text(it), key: '', enabled: true, checked: null };
      return { id, text: text(it.text ?? it.label), key: text(it.key), enabled: it.enabled === undefined ? true : !!it.enabled, checked: it.checked == null ? null : !!it.checked, ...(Array.isArray(it.children) ? { children: it.children.map(one) } : {}) };
    };
    return { spec: items.map(one), by };
  };

  // ---- Mimir's own window ----
  const app: Api = {};
  const appAsk = (what: string, askFor: string, ...args: unknown[]) => ask(what, id => ({ t: 'app', id, ask: askFor, args })).value;
  const state = (what: string) => (appAsk(what, 'state') ?? {}) as Opts;
  for (const k of ['address', 'selection', 'theme', 'width', 'height', 'project', 'file']) Object.defineProperty(app, k, { enumerable: true, get: () => state(`gui.app.${k}`)[k] ?? null });
  const tabOf = (v: unknown): string => { const s = String(v).toLowerCase(), t = TAB_ALIASES[s] ?? s; if (!(GUI_APP_TABS as readonly string[]).includes(t)) throw new TypeError(`gui.app: "${String(v)}" is no tab of Mimir's: ${GUI_APP_TABS.join(', ')}`); return t; };
  Object.defineProperty(app, 'tab', { enumerable: true, get: () => state('gui.app.tab').tab ?? null, set: (v: unknown) => { appAsk('gui.app.tab', 'tab', tabOf(v)); } });
  Object.defineProperty(app, 'tabs', { enumerable: true, get: () => [...GUI_APP_TABS] });
  Object.defineProperty(app, 'show', { enumerable: false, value: (tab: unknown) => { appAsk('gui.app.show', 'tab', tabOf(tab)); } });
  Object.defineProperty(app, 'goto', { enumerable: false, value: (at: unknown) => { appAsk('gui.app.goto', 'goto', ctx.addr(at)); } });
  Object.defineProperty(app, 'select', { enumerable: false, value: (s: unknown, e: unknown) => {
    const start = ctx.addr(s), end = typeof e === 'number' && e === 0x10000 ? 0x10000 : ctx.addr(e);
    if (end <= start) throw new RangeError('gui.app.select: the end is the address after the last byte, after the start');
    appAsk('gui.app.select', 'select', start, end);
  } });
  Object.defineProperty(app, 'toString', { enumerable: false, value: () => '[Mimir\'s window]' });
  Object.defineProperty(app, 'toJSON', { enumerable: false, value: () => state('gui.app') });

  const gui: Api = {
    window,
    run,
    /** what changed is shown and what has been done in the windows is handled, without waiting: for a loop of the script's own */
    update(): boolean {
      if (!host) return false;
      flush();
      for (let i = 0; i < 1000; i++) { const ev = backlog.shift() ?? host.wait(0); if (!ev) break; handle(ev); }
      fire(); flush();
      return wins.length > 0 && !quitting;
    },
    sleep(ms: unknown) {
      if (!host) return;
      const end = clock() + clamp(number(ms, 'gui.sleep'), 0, 3_600_000);
      for (let left = end - clock(); left > 0; left = end - clock()) turn(left);
      flush();
    },
    after: (ms: unknown, fn: unknown) => timer(ms, fn, false, 'gui.after'),
    every: (ms: unknown, fn: unknown) => timer(ms, fn, true, 'gui.every'),
    quit() { quitting = true; for (const w of wins.slice()) closeWin(w); },
    alert(t: unknown, o?: unknown) { dialog('gui.alert', { kind: 'alert', title: text(dopt(o).title ?? 'Script'), text: text(t), ok: text(dopt(o).ok ?? 'OK') }); },
    confirm(t: unknown, o?: unknown): boolean { return dialog('gui.confirm', { kind: 'confirm', title: text(dopt(o).title ?? 'Script'), text: text(t), yes: text(dopt(o).yes ?? 'Yes'), no: text(dopt(o).no ?? 'No') }).value === true; },
    prompt(t: unknown, o?: unknown): string | null {
      const k = typeof o === 'string' || typeof o === 'number' ? { value: o } : dopt(o);
      const v = dialog('gui.prompt', { kind: 'prompt', title: text(k.title ?? 'Script'), text: text(t), value: text(k.value), placeholder: text(k.placeholder) }).value;
      return v == null ? null : String(v);
    },
    choose(t: unknown, items: unknown, o?: unknown): unknown {
      if (!Array.isArray(items) || !items.length) throw new TypeError('gui.choose: a list of things to choose from is wanted');
      const v = dialog('gui.choose', { kind: 'choose', title: text(dopt(o).title ?? 'Script'), text: text(t), items: items.slice(0, GUI_ROWS).map(i => (plain(i) ? text(i.text ?? i.name ?? i.label ?? i) : text(i))) }).value;
      return typeof v === 'number' && v >= 0 && v < items.length ? items[v] : null;
    },
    form(title: unknown, fields: unknown, o?: unknown): Opts | null {
      const specs = fieldsOf(fields);
      const v = dialog('gui.form', { kind: 'form', title: text(title ?? 'Script'), text: text(dopt(o).text), fields: specs, ok: text(dopt(o).ok ?? 'OK') }).value;
      if (!plain(v)) return null;
      const out: Opts = {};
      for (const f of specs) {
        const x = v[f.key];
        if (f.type === 'number') {
          let nv = guiNumber(x, !!f.hex) ?? (f.value as number);
          if (f.min != null) nv = Math.max(f.min, nv);
          if (f.max != null) nv = Math.min(f.max, nv);
          out[f.key] = nv;
        } else out[f.key] = f.type === 'check' ? !!x : String(x ?? '');
      }
      return out;
    },
    openFile(o?: unknown): unknown {
      const k = dopt(o), many = !!k.many;
      const v = dialog('gui.openFile', { kind: 'open', title: text(k.title ?? 'Open a file'), filters: filters(k.filters), many }).value;
      const files = (Array.isArray(v) ? v : []).filter(f => plain(f) && f.bytes instanceof Uint8Array).map(f => ({ name: String((f as Opts).name), bytes: (f as Opts).bytes as Uint8Array }));
      return many ? files : files[0] ?? null;
    },
    saveFile(name: unknown, bytes: unknown, o?: unknown): string | null {
      const b = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : Uint8Array.from(bytesOf(bytes, null, 'gui.saveFile'));
      const n = String(name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^[.\-\s]+/, '').slice(0, 100) || 'file.bin';
      const v = dialog('gui.saveFile', { kind: 'save', title: text(dopt(o).title ?? 'Save the file'), name: n, bytes: b }).value;
      return v == null ? null : String(v);
    },
    menu(items: unknown, o?: unknown): unknown {
      const { spec, by } = popupItems(items, 'gui.menu'), k = dopt(o);
      const v = dialog('gui.menu', { kind: 'menu', items: spec, x: k.x == null ? null : number(k.x, 'gui.menu: x'), y: k.y == null ? null : number(k.y, 'gui.menu: y') }).value;
      return typeof v === 'number' && by.has(v) ? by.get(v) : null;
    },
    toast(t: unknown, kind: unknown = 'info') { need('gui.toast').post({ t: 'toast', text: text(t).slice(0, 400), kind: oneOf(kind === 'error' ? 'err' : kind === 'warning' ? 'warn' : kind, ['info', 'ok', 'warn', 'err'], 'gui.toast: kind') as 'info' }); },
    progress(v?: unknown, t?: unknown) {
      if (!host) return;
      if (v === undefined || v === false) { if (progressSaid) host.post({ t: 'progress', on: false, value: null, text: '' }); progressSaid = false; return; }
      progressSaid = true;
      host.post({ t: 'progress', on: true, value: v == null || v === true ? null : clamp(number(v, 'gui.progress'), 0, 1), text: text(t).slice(0, 200) });
    },
    sprite, chars, bitmap, image,
    rgb: (r: unknown, g: unknown, b: unknown) => `#${[r, g, b].map(v => clamp(Math.round(Number(v) || 0), 0, 255).toString(16).padStart(2, '0')).join('')}`,
    color: (v: unknown) => c64Color(v, 'gui.color'),
    app,
  };
  Object.defineProperty(gui, 'available', { enumerable: true, get: () => !!host });
  Object.defineProperty(gui, 'windows', { enumerable: true, get: () => wins.map(w => w.api) });
  Object.defineProperty(gui, 'colors', { enumerable: true, get: () => [...C64_COLOR_NAMES] });
  Object.defineProperty(gui, 'toString', { enumerable: false, value: () => `[gui: ${wins.length} window${wins.length === 1 ? '' : 's'} open]` });
  Object.defineProperty(gui, 'toJSON', { enumerable: false, value: () => ({ available: !!host, windows: wins.map(w => w.frame.title) }) });
  return {
    gui,
    finish: run,
    end() {
      for (const w of wins.slice()) closeWin(w);
      timers.length = 0;
      if (host && progressSaid) host.post({ t: 'progress', on: false, value: null, text: '' });
      progressSaid = false;
    },
  };
}
