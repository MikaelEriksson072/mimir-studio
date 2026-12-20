/* Where the app's window stands and how large it is (spec 4.1, 13.1 rememberWindow), kept for each set of screens: the
 * screens connected, their sizes and where they stand. A laptop's screen alone is one set, the laptop with a large
 * screen beside it another, the large screen alone a third. When the app closes, the window's place is kept for the
 * set it closes on, and the next start on that set opens the window so; a set the app has not been on gets the window
 * in the middle of the main screen. Kept in window-places.json in the user data folder.
 *
 * Electron's BrowserWindow and screen are not used here by name (the tests give stand-ins): index.ts hands them in. */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileSafeSync } from './safe-write';

export interface Rect { x: number; y: number; width: number; height: number }

/** a screen as Electron's screen module gives it (Display): in Windows' own units (DIP), the main screen at 0,0 */
export interface ScreenArea { bounds: Rect; workArea: Rect; scaleFactor: number }

/** how the window was on a set of screens */
export interface KeptPlace extends Rect {
  /** it filled its screen (maximized) or was in full screen (F11); the rectangle is the one it goes back to */
  maximized: boolean;
  fullScreen: boolean;
  /** when it was kept (ms since 1970): the sets used longest ago are forgotten first */
  at: number;
}

/** where a window opens */
export interface Placement { bounds: Rect; maximized: boolean; fullScreen: boolean }

/** the window as it comes (the size the app always had) and the least it may be */
export const WINDOW_SIZE = { width: 1480, height: 920 } as const;
export const WINDOW_MIN = { width: 760, height: 520 } as const;
/** how many sets of screens are kept */
export const KEPT_SETS = 16;
/** how long after the window last moved or changed size its place is kept (a drag moves it many times) */
export const KEEP_AFTER_MS = 500;
/** how long the screens must stay as they are before the window is taken to its place on them (Windows tells of
 *  one change in several steps: a screen added, then the others moved and their scale set) */
export const SCREENS_SETTLE_MS = 1000;

const FILE = 'window-places.json';
const whole = (n: number) => Math.round(n);

/**
 * The name of a set of screens: each screen's place and size in Windows' units and its scale, in the order they stand
 * (left to right, top to bottom): `-1440,-83 1440x901 200% | 0,0 3440x1440 100%`. The work area (the screen without
 * the taskbar) is not in it: the taskbar hidden or moved is the same screens.
 */
export function screensKey(screens: readonly ScreenArea[]): string {
  return [...screens]
    .map(s => ({ ...s.bounds, scale: whole(s.scaleFactor * 100) }))
    .sort((a, b) => a.x - b.x || a.y - b.y || a.width - b.width || a.height - b.height)
    .map(s => `${whole(s.x)},${whole(s.y)} ${whole(s.width)}x${whole(s.height)} ${s.scale}%`)
    .join(' | ');
}

/** the part of `a` that is also in `b` (empty: width or height 0) */
function overlap(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width), bottom = Math.min(a.y + a.height, b.y + b.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

/** the window as it comes: 1480 × 920, or as much of it as the screen's work area has, in the middle of it */
export function middleOf(screen: ScreenArea): Rect {
  const a = screen.workArea;
  const width = Math.min(WINDOW_SIZE.width, a.width), height = Math.min(WINDOW_SIZE.height, a.height);
  return { x: whole(a.x + (a.width - width) / 2), y: whole(a.y + (a.height - height) / 2), width, height };
}

/** the title bar can be reached on some screen: a stretch of its top of 100 × 24 is in a work area */
function reachable(r: Rect, screens: readonly ScreenArea[]): boolean {
  const bar: Rect = { x: r.x + 8, y: r.y, width: r.width - 16, height: 32 };
  return screens.some(s => { const o = overlap(bar, s.workArea); return o.width >= 100 && o.height >= 24; });
}

/** `r` moved (and made smaller where it must be) to lie in the work area of the screen it has most of */
function intoScreen(r: Rect, screens: readonly ScreenArea[], main: ScreenArea): Rect {
  let best = main, most = -1;
  for (const s of screens) {
    const o = overlap(r, s.workArea), size = o.width * o.height;
    if (size > most) { most = size; best = s; }
  }
  if (most <= 0) return middleOf(main);
  const a = best.workArea;
  const width = Math.min(r.width, a.width), height = Math.min(r.height, a.height);
  return {
    x: Math.min(Math.max(r.x, a.x), a.x + a.width - width),
    y: Math.min(Math.max(r.y, a.y), a.y + a.height - height),
    width, height,
  };
}

/**
 * Where the window opens on `screens`: as `kept` says when it has been on them, else in the middle of the main screen.
 * A kept place whose title bar is on no screen (the taskbar moved over it, a screen set to another size) is moved
 * onto the screen it has most of.
 */
export function placeWindow(kept: KeptPlace | undefined, screens: readonly ScreenArea[], main: ScreenArea): Placement {
  if (!kept) return { bounds: middleOf(main), maximized: false, fullScreen: false };
  const r: Rect = { x: whole(kept.x), y: whole(kept.y), width: Math.max(WINDOW_MIN.width, whole(kept.width)), height: Math.max(WINDOW_MIN.height, whole(kept.height)) };
  return { bounds: reachable(r, screens) ? r : intoScreen(r, screens, main), maximized: kept.maximized, fullScreen: kept.fullScreen };
}

const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6;

/** a kept place as read from the file, or undefined when it is not one */
function readPlace(v: unknown): KeptPlace | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const p = v as Record<string, unknown>;
  if (!number(p.x) || !number(p.y) || !number(p.width) || !number(p.height) || p.width <= 0 || p.height <= 0) return undefined;
  return { x: p.x, y: p.y, width: p.width, height: p.height, maximized: p.maximized === true, fullScreen: p.fullScreen === true, at: number(p.at) ? p.at : 0 };
}

/** The places kept, by set of screens (window-places.json). A file that cannot be read is no places. */
export class WindowPlaces {
  private readonly file: string;
  private places = new Map<string, KeptPlace>();

  constructor(dir: string) {
    this.file = join(dir, FILE);
    try {
      if (existsSync(this.file)) {
        const raw = JSON.parse(readFileSync(this.file, 'utf8')) as { sets?: Record<string, unknown> };
        for (const [k, v] of Object.entries(raw.sets ?? {})) { const p = readPlace(v); if (p && k.length < 1000) this.places.set(k, p); }
      }
    } catch { this.places.clear(); }
  }

  get(key: string): KeptPlace | undefined {
    const p = this.places.get(key);
    return p && { ...p };
  }

  /** `place` kept for the set `key`; the sets used longest ago are forgotten past KEPT_SETS. Written at once (a
   *  file that cannot be written leaves the places as they were on disk) */
  set(key: string, place: KeptPlace): void {
    const old = this.places.get(key);
    if (old && same(old, place) && old.maximized === place.maximized && old.fullScreen === place.fullScreen) return;
    this.places.set(key, { ...place });
    const sets = [...this.places.entries()].sort((a, b) => b[1].at - a[1].at).slice(0, KEPT_SETS);
    this.places = new Map(sets);
    try {
      mkdirSync(join(this.file, '..'), { recursive: true });
      writeFileSafeSync(this.file, JSON.stringify({ sets: Object.fromEntries(sets) }, null, 2));
    } catch { /* kept for this run only */ }
  }
}

export const same = (a: Rect, b: Rect): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** what of Electron's BrowserWindow keepWindowPlace needs */
export interface PlacedWindow {
  getBounds(): Rect;
  getNormalBounds(): Rect;
  setBounds(r: Rect): void;
  isMaximized(): boolean;
  isMinimized(): boolean;
  isFullScreen(): boolean;
  isDestroyed(): boolean;
  maximize(): void;
  unmaximize(): void;
  on(event: 'move' | 'resize' | 'maximize' | 'unmaximize' | 'enter-full-screen' | 'leave-full-screen' | 'restore' | 'close' | 'closed', fn: () => void): unknown;
}

/** what of Electron's screen module keepWindowPlace needs */
export interface Screens {
  getAllDisplays(): ScreenArea[];
  getPrimaryDisplay(): ScreenArea;
  on(event: 'display-added' | 'display-removed' | 'display-metrics-changed', fn: () => void): unknown;
  removeListener(event: 'display-added' | 'display-removed' | 'display-metrics-changed', fn: () => void): unknown;
}

/** where the window opens on the screens there are now (`places` null: the setting is off, the middle of the main screen) */
export function openingPlace(places: WindowPlaces | null, screens: Screens): Placement {
  const all = screens.getAllDisplays();
  return placeWindow(places?.get(screensKey(all)), all, screens.getPrimaryDisplay());
}

/**
 * Electron gives a window on a screen of another scale than the main one a few pixels more than it was asked for (on
 * a laptop's screen at 200 % beside a large one at 100 %, 704 for 700 as it is made, 701 once it is set again), and
 * moved from one such screen to another its size is first taken in the old one's scale. So the bounds are set twice,
 * and what it was asked for and what it got are kept: a window still as it was put is kept with the bounds it was
 * asked for, so the size does not grow each time the app starts.
 */
export interface Put { asked: Rect; got: Rect }

export function putWindow(win: Pick<PlacedWindow, 'setBounds' | 'getBounds'>, r: Rect): Put {
  win.setBounds(r);
  win.setBounds(r);
  return { asked: { ...r }, got: win.getBounds() };
}

export interface KeepOptions {
  screens: Screens;
  places: WindowPlaces;
  /** the setting (rememberWindow), read each time: off, nothing is kept and the window is not moved */
  on: () => boolean;
  /** how the window was put when it opened */
  put: Put | null;
  now?: () => number;
}

/**
 * The window's place kept for the screens it is on, a moment after it moved or changed size and when it closes; and
 * when the screens change while the app runs (the laptop put in its dock, a screen unplugged), the window is taken to
 * where it was on the new set, when it has been on it. The place Windows moves the window to as a screen goes is not
 * kept: nothing is kept until the screens have settled and the window has its place on them.
 */
export function keepWindowPlace(win: PlacedWindow, o: KeepOptions): void {
  const now = o.now ?? Date.now;
  let key = screensKey(o.screens.getAllDisplays());
  let put = o.put;
  // (while it is minimized, isMaximized says nothing of how it comes back)
  let maximized = win.isMaximized(), fullScreen = win.isFullScreen();
  let keepTimer: ReturnType<typeof setTimeout> | undefined, settleTimer: ReturnType<typeof setTimeout> | undefined;

  const look = () => { if (!win.isDestroyed() && !win.isMinimized()) { maximized = win.isMaximized(); fullScreen = win.isFullScreen(); } };
  const keep = () => {
    clearTimeout(keepTimer); keepTimer = undefined;
    if (win.isDestroyed() || !o.on() || settleTimer) return;
    // the screens changed and the change has not been told yet: this place is Windows', not the user's
    if (screensKey(o.screens.getAllDisplays()) !== key) return;
    look();
    const b = win.getNormalBounds();
    const r = put && same(b, put.got) ? put.asked : b;
    o.places.set(key, { ...r, maximized, fullScreen, at: now() });
  };
  const later = () => { look(); clearTimeout(keepTimer); keepTimer = setTimeout(keep, KEEP_AFTER_MS); };
  const settled = () => {
    settleTimer = undefined;
    if (win.isDestroyed()) return;
    const all = o.screens.getAllDisplays(), next = screensKey(all);
    if (next === key) return;
    key = next;
    const kept = o.places.get(key);
    if (!o.on() || !kept || win.isFullScreen()) return;
    const p = placeWindow(kept, all, o.screens.getPrimaryDisplay());
    if (win.isMaximized()) win.unmaximize();
    put = putWindow(win, p.bounds);
    if (p.maximized) win.maximize();
    look();
  };
  const changed = () => {
    // the same screens told of again (Windows does as the window first shows), or only a work area changed (the
    // taskbar): nothing to wait for
    if (!settleTimer && screensKey(o.screens.getAllDisplays()) === key) return;
    // what was waiting to be kept was the place on the screens before
    clearTimeout(keepTimer); keepTimer = undefined;
    clearTimeout(settleTimer); settleTimer = setTimeout(settled, SCREENS_SETTLE_MS);
  };

  for (const e of ['move', 'resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore'] as const) win.on(e, later);
  win.on('close', keep);
  for (const e of ['display-added', 'display-removed', 'display-metrics-changed'] as const) o.screens.on(e, changed);
  win.on('closed', () => {
    clearTimeout(keepTimer); clearTimeout(settleTimer);
    for (const e of ['display-added', 'display-removed', 'display-metrics-changed'] as const) o.screens.removeListener(e, changed);
  });
}
