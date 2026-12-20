/* The window's place kept for each set of screens (electron/main/window-place.ts, spec 13.1 rememberWindow), with
 * stand-ins for Electron's BrowserWindow and screen. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SETTINGS, TOOLCHAIN_KEYS } from '@mimir/core';
import { KEEP_AFTER_MS, KEPT_SETS, keepWindowPlace, middleOf, openingPlace, placeWindow, putWindow, SCREENS_SETTLE_MS, screensKey, WindowPlaces, type KeptPlace, type PlacedWindow, type Rect, type ScreenArea, type Screens } from '../electron/main/window-place';
import { toolchainSettingsSchema } from '../electron/main/schemas';

const tmp = () => mkdtempSync(join(tmpdir(), 'mimir-window-place-'));

// the screens of the computer this was written on: a laptop at 200 % to the left of a large screen at 100 %
const laptopBeside: ScreenArea = { bounds: { x: -1440, y: -83, width: 1440, height: 901 }, workArea: { x: -1440, y: -83, width: 1440, height: 853 }, scaleFactor: 2 };
const large: ScreenArea = { bounds: { x: 0, y: 0, width: 3440, height: 1440 }, workArea: { x: 0, y: 0, width: 3440, height: 1392 }, scaleFactor: 1 };
const laptopAlone: ScreenArea = { bounds: { x: 0, y: 0, width: 1440, height: 900 }, workArea: { x: 0, y: 0, width: 1440, height: 852 }, scaleFactor: 2 };
const docked = [large, laptopBeside], alone = [laptopAlone];
const kept = (r: Rect, more: Partial<KeptPlace> = {}): KeptPlace => ({ ...r, maximized: false, fullScreen: false, at: 1, ...more });

describe('the setting', () => {
  it('is on as the app comes, and is the app\'s (kept with the toolchain, for every project)', () => {
    expect(DEFAULT_SETTINGS.rememberWindow).toBe(true);
    expect(TOOLCHAIN_KEYS).toContain('rememberWindow');
    expect(toolchainSettingsSchema.shape.rememberWindow.parse(false)).toBe(false);
    expect(() => toolchainSettingsSchema.shape.rememberWindow.parse('yes')).toThrow();
  });
});

describe('a set of screens', () => {
  it('is named by each screen\'s place, size and scale, in the order they stand, whatever order Windows lists them in', () => {
    expect(screensKey(docked)).toBe('-1440,-83 1440x901 200% | 0,0 3440x1440 100%');
    expect(screensKey([laptopBeside, large])).toBe(screensKey(docked));
    expect(screensKey(alone)).toBe('0,0 1440x900 200%');
    // the same laptop at another scale is other screens
    expect(screensKey([{ ...laptopAlone, scaleFactor: 1.5 }])).not.toBe(screensKey(alone));
  });

  it('is the same with the taskbar moved or hidden (the work area is not in its name)', () => {
    expect(screensKey([{ ...laptopAlone, workArea: { x: 0, y: 0, width: 1440, height: 900 } }])).toBe(screensKey(alone));
  });
});

describe('where the window opens', () => {
  it('is the middle of the main screen at 1480 × 920 on screens it has not been on, or as much as the screen has', () => {
    expect(placeWindow(undefined, docked, large)).toEqual({ bounds: { x: 980, y: 236, width: 1480, height: 920 }, maximized: false, fullScreen: false });
    expect(middleOf(laptopAlone)).toEqual({ x: 0, y: 0, width: 1440, height: 852 });
    expect(middleOf(laptopBeside)).toEqual({ x: -1440, y: -83, width: 1440, height: 853 });
  });

  it('is where it was, and as large, maximized or in full screen as it was', () => {
    const r = { x: -1300, y: 20, width: 1200, height: 700 };
    expect(placeWindow(kept(r), docked, large)).toEqual({ bounds: r, maximized: false, fullScreen: false });
    expect(placeWindow(kept(r, { maximized: true }), docked, large).maximized).toBe(true);
    expect(placeWindow(kept({ x: 100, y: 50, width: 3000, height: 1300 }, { fullScreen: true }), docked, large)).toEqual({ bounds: { x: 100, y: 50, width: 3000, height: 1300 }, maximized: false, fullScreen: true });
    // across both screens, as the user put it
    expect(placeWindow(kept({ x: -700, y: 10, width: 2000, height: 800 }), docked, large).bounds).toEqual({ x: -700, y: 10, width: 2000, height: 800 });
  });

  it('is moved onto a screen when its title bar is on none, and is never smaller than the window may be', () => {
    // above the screens: onto the large screen, which has most of it
    expect(placeWindow(kept({ x: 500, y: -600, width: 1200, height: 700 }), docked, large).bounds).toEqual({ x: 500, y: 0, width: 1200, height: 700 });
    // larger than the laptop's work area: made to fit it
    expect(placeWindow(kept({ x: 0, y: 870, width: 1600, height: 1000 }), alone, laptopAlone).bounds).toEqual({ x: 0, y: 0, width: 1440, height: 852 });
    // on no screen at all: the middle of the main screen
    expect(placeWindow(kept({ x: 9000, y: 9000, width: 1200, height: 700 }), docked, large).bounds).toEqual(middleOf(large));
    expect(placeWindow(kept({ x: 100, y: 100, width: 200, height: 100 }), docked, large).bounds).toEqual({ x: 100, y: 100, width: 760, height: 520 });
  });
});

describe('the places kept', () => {
  it('are kept in window-places.json by set of screens, and read again', () => {
    const dir = tmp(), places = new WindowPlaces(dir);
    places.set(screensKey(docked), kept({ x: -1300, y: 20, width: 1200, height: 700 }, { maximized: true, at: 5 }));
    places.set(screensKey(alone), kept({ x: 10, y: 20, width: 1000, height: 800 }, { at: 6 }));
    const again = new WindowPlaces(dir);
    expect(again.get(screensKey(docked))).toEqual({ x: -1300, y: 20, width: 1200, height: 700, maximized: true, fullScreen: false, at: 5 });
    expect(again.get(screensKey(alone))?.width).toBe(1000);
    expect(again.get('0,0 800x600 100%')).toBeUndefined();
    expect(Object.keys(JSON.parse(readFileSync(join(dir, 'window-places.json'), 'utf8')).sets)).toHaveLength(2);
  });

  it(`forget the sets used longest ago past ${KEPT_SETS}`, () => {
    const dir = tmp(), places = new WindowPlaces(dir);
    for (let i = 0; i < KEPT_SETS + 3; i++) places.set(`set ${i}`, kept({ x: i, y: 0, width: 800, height: 600 }, { at: 100 + i }));
    const again = new WindowPlaces(dir);
    expect(again.get('set 0')).toBeUndefined();
    expect(again.get('set 2')).toBeUndefined();
    expect(again.get('set 3')?.x).toBe(3);
    expect(again.get(`set ${KEPT_SETS + 2}`)?.x).toBe(KEPT_SETS + 2);
  });

  it('are none when the file cannot be read, and a place that is not one is left out', () => {
    const dir = tmp();
    writeFileSync(join(dir, 'window-places.json'), '{ not json');
    expect(new WindowPlaces(dir).get('a')).toBeUndefined();
    writeFileSync(join(dir, 'window-places.json'), JSON.stringify({ sets: { a: { x: 1, y: 2, width: 800, height: 600 }, b: { x: 'x', y: 0, width: 800, height: 600 }, c: { x: 0, y: 0, width: -5, height: 600 }, d: null } }));
    const places = new WindowPlaces(dir);
    expect(places.get('a')).toEqual({ x: 1, y: 2, width: 800, height: 600, maximized: false, fullScreen: false, at: 0 });
    expect([places.get('b'), places.get('c'), places.get('d')]).toEqual([undefined, undefined, undefined]);
  });

  it('opening, are used only when the setting is on', () => {
    const places = new WindowPlaces(tmp());
    places.set(screensKey(docked), kept({ x: -1300, y: 20, width: 1200, height: 700 }));
    const screens = fakeScreens(docked);
    expect(openingPlace(places, screens).bounds).toEqual({ x: -1300, y: 20, width: 1200, height: 700 });
    expect(openingPlace(null, screens).bounds).toEqual(middleOf(large));
  });
});

/** Electron's screen: `set` changes the screens and tells of it as Windows does, a screen at a time */
function fakeScreens(start: ScreenArea[]) {
  let all = start;
  const fns = new Map<string, Set<() => void>>();
  const s: Screens & { set(next: ScreenArea[]): void; listening(): number } = {
    getAllDisplays: () => all.map(d => ({ ...d })),
    getPrimaryDisplay: () => all.find(d => d.bounds.x === 0 && d.bounds.y === 0) ?? all[0],
    on: (e, fn) => { if (!fns.has(e)) fns.set(e, new Set()); fns.get(e)!.add(fn); return s; },
    removeListener: (e, fn) => { fns.get(e)?.delete(fn); return s; },
    set(next) {
      const event = next.length < all.length ? 'display-removed' : next.length > all.length ? 'display-added' : 'display-metrics-changed';
      all = next;
      for (const fn of fns.get(event) ?? []) fn();
      for (const fn of fns.get('display-metrics-changed') ?? []) fn();
    },
    listening: () => [...fns.values()].reduce((n, f) => n + f.size, 0),
  };
  return s;
}

/** Electron's BrowserWindow, which (as on a laptop screen at 200 %) gives a pixel more height than it is asked for */
function fakeWindow(start: Rect, extra = 1) {
  let bounds = { ...start }, max = false, min = false, full = false, destroyed = false;
  const fns = new Map<string, (() => void)[]>();
  const emit = (e: string) => { for (const fn of fns.get(e) ?? []) fn(); };
  const w: PlacedWindow & { emit(e: string): void; userMoves(r: Rect): void; minimize(): void; destroy(): void; sets: Rect[] } = {
    sets: [],
    getBounds: () => ({ ...bounds }), getNormalBounds: () => ({ ...bounds }),
    setBounds: r => { w.sets.push({ ...r }); bounds = { ...r, height: r.height + extra }; emit('move'); emit('resize'); },
    isMaximized: () => max && !min, isMinimized: () => min, isFullScreen: () => full, isDestroyed: () => destroyed,
    maximize: () => { max = true; min = false; emit('maximize'); },
    unmaximize: () => { max = false; emit('unmaximize'); },
    on: (e, fn) => { fns.set(e, [...(fns.get(e) ?? []), fn]); return w; },
    emit,
    userMoves: r => { bounds = { ...r }; emit('move'); emit('resize'); },
    minimize: () => { min = true; },
    destroy: () => { destroyed = true; emit('closed'); },
  };
  return w;
}

describe('keeping the window\'s place', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  /** a window opened on `screens` as index.ts opens it */
  function opened(screens: ReturnType<typeof fakeScreens>, places: WindowPlaces, on = () => true) {
    const p = openingPlace(on() ? places : null, screens);
    const win = fakeWindow(p.bounds);
    const put = putWindow(win, p.bounds);
    keepWindowPlace(win, { screens, places, on, put, now: () => 1000 });
    return win;
  }

  it('keeps it a moment after the window moved or changed size, and when it closes', () => {
    const places = new WindowPlaces(tmp()), screens = fakeScreens(docked), win = opened(screens, places);
    win.userMoves({ x: -1400, y: 0, width: 1300, height: 800 });
    vi.advanceTimersByTime(KEEP_AFTER_MS - 1);
    expect(places.get(screensKey(docked))).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(places.get(screensKey(docked))).toEqual({ x: -1400, y: 0, width: 1300, height: 800, maximized: false, fullScreen: false, at: 1000 });
    win.userMoves({ x: 100, y: 100, width: 2000, height: 1000 });
    win.maximize();
    win.emit('close');
    expect(places.get(screensKey(docked))).toMatchObject({ x: 100, y: 100, width: 2000, height: 1000, maximized: true });
  });

  it('a window still as it was put is kept with the bounds it was asked for, so its size does not grow each start', () => {
    const dir = tmp(), screens = fakeScreens(docked);
    new WindowPlaces(dir).set(screensKey(docked), kept({ x: -1300, y: 20, width: 1200, height: 700 }));
    for (let start = 0; start < 3; start++) {
      const places = new WindowPlaces(dir), win = opened(screens, places);
      // set twice: the first is taken in the scale of the screen it was on
      expect(win.sets).toEqual([{ x: -1300, y: 20, width: 1200, height: 700 }, { x: -1300, y: 20, width: 1200, height: 700 }]);
      expect(win.getBounds().height).toBe(701);
      win.maximize();
      win.emit('close');
      win.destroy();
      expect(new WindowPlaces(dir).get(screensKey(docked))).toMatchObject({ height: 700, maximized: true });
    }
  });

  it('keeps how a minimized window comes back', () => {
    const places = new WindowPlaces(tmp()), screens = fakeScreens(docked), win = opened(screens, places);
    win.maximize();
    win.minimize();
    win.emit('close');
    expect(places.get(screensKey(docked))?.maximized).toBe(true);
  });

  it('keeps nothing while the setting is off, and opens in the middle of the main screen', () => {
    const places = new WindowPlaces(tmp()), screens = fakeScreens(docked);
    places.set(screensKey(docked), kept({ x: -1300, y: 20, width: 1200, height: 700 }));
    const win = opened(screens, places, () => false);
    expect(win.sets[0]).toEqual(middleOf(large));
    win.userMoves({ x: 5, y: 5, width: 900, height: 600 });
    vi.advanceTimersByTime(KEEP_AFTER_MS);
    win.emit('close');
    expect(places.get(screensKey(docked))?.x).toBe(-1300);
  });

  it('takes the window to its place on the new screens when they change while the app runs, and keeps not where Windows put it', () => {
    const places = new WindowPlaces(tmp()), screens = fakeScreens(docked);
    places.set(screensKey(alone), kept({ x: 40, y: 30, width: 1300, height: 780 }, { maximized: true }));
    const win = opened(screens, places);
    win.userMoves({ x: 200, y: 100, width: 2400, height: 1200 });
    vi.advanceTimersByTime(KEEP_AFTER_MS);
    // the laptop taken from its dock: Windows moves the window onto its screen
    win.userMoves({ x: 300, y: 50, width: 1100, height: 700 });
    screens.set(alone);
    win.userMoves({ x: 0, y: 0, width: 1440, height: 852 });
    vi.advanceTimersByTime(SCREENS_SETTLE_MS - 1);
    expect(places.get(screensKey(docked))).toMatchObject({ x: 200, y: 100, width: 2400, height: 1200 });
    expect(places.get(screensKey(alone))).toMatchObject({ x: 40, y: 30, width: 1300, height: 780 });
    win.sets.length = 0;
    vi.advanceTimersByTime(1);
    expect(win.sets).toEqual([{ x: 40, y: 30, width: 1300, height: 780 }, { x: 40, y: 30, width: 1300, height: 780 }]);
    expect(win.isMaximized()).toBe(true);
    // what the user does now is kept for the laptop alone
    vi.advanceTimersByTime(KEEP_AFTER_MS);
    expect(places.get(screensKey(alone))).toMatchObject({ x: 40, y: 30, width: 1300, height: 780, maximized: true });
    win.unmaximize();
    win.userMoves({ x: 60, y: 40, width: 1000, height: 700 });
    win.emit('close');
    expect(places.get(screensKey(alone))).toMatchObject({ x: 60, y: 40, width: 1000, height: 700, maximized: false });
    expect(places.get(screensKey(docked))).toMatchObject({ x: 200, y: 100, width: 2400, height: 1200 });
  });

  it('leaves the window where Windows put it on screens it has not been on, and keeps it there once they settled', () => {
    const places = new WindowPlaces(tmp()), screens = fakeScreens(docked), win = opened(screens, places);
    screens.set(alone);
    win.userMoves({ x: 0, y: 0, width: 1440, height: 852 });
    win.emit('close');
    expect(places.get(screensKey(alone))).toBeUndefined();
    win.sets.length = 0;
    vi.advanceTimersByTime(SCREENS_SETTLE_MS);
    expect(win.sets).toEqual([]);
    win.emit('close');
    expect(places.get(screensKey(alone))).toMatchObject({ x: 0, y: 0, width: 1440, height: 852 });
  });

  it('keeps at once when the screens are told of again as they were, or only the taskbar moved', () => {
    const places = new WindowPlaces(tmp()), screens = fakeScreens(docked), win = opened(screens, places);
    // (Windows tells of the screens as the window first shows)
    screens.set([...docked]);
    screens.set([large, { ...laptopBeside, workArea: { ...laptopBeside.workArea, height: 901 } }]);
    win.userMoves({ x: -1400, y: -53, width: 1200, height: 760 });
    win.emit('close');
    expect(places.get(screensKey(docked))).toMatchObject({ x: -1400, y: -53, width: 1200, height: 760 });
  });

  it('stops listening to the screens when the window is gone', () => {
    const places = new WindowPlaces(tmp()), screens = fakeScreens(docked), win = opened(screens, places);
    expect(screens.listening()).toBe(3);
    win.destroy();
    expect(screens.listening()).toBe(0);
  });
});
