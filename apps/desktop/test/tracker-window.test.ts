/* SidTracker and the window around it: the keys pressed with the focus outside its tab, and a tune of the SID player's
 * that gave way to a run of Mimir's C64 (lib/tracker-keys.ts, lib/sid-player.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newSong } from '@mimir/core';

const { trkDo } = vi.hoisted(() => ({ trkDo: vi.fn() }));
vi.mock('../src/lib/tracker-audio', async was => ({ ...await was<object>(), trkDo }));

import { RUN_OVER_MS, sidHush, sidRunOver, useSidPlayer } from '../src/lib/sid-player';
import { openPresets, useTrkPresets } from '../src/lib/tracker-bring';
import { trackerKey, trackerKeyOutside } from '../src/lib/tracker-keys';
import { edit, editRow, openTrkSong, setPref, trk } from '../src/store/tracker';

/** what a key was pressed on: `inside` the parts whose selectors have one of these words */
class Part { constructor(readonly inside: string[] = []) {} closest(sel: string) { return this.inside.some(x => sel.includes(x)) ? this : null; } }
let over: string[] = [];
const press = (o: Partial<KeyboardEvent>, on = new Part()) => {
  const e = { key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, defaultPrevented: false, target: on, stopPropagation: () => undefined, preventDefault() { this.defaultPrevented = true; }, ...o };
  trackerKeyOutside(e as unknown as KeyboardEvent);
  return e.defaultPrevented;
};
const undoKey = { key: 'z', code: 'KeyZ', ctrlKey: true };

beforeEach(() => {
  over = [];
  vi.stubGlobal('window', globalThis); vi.stubGlobal('Element', Part); vi.stubGlobal('HTMLElement', Part);
  vi.stubGlobal('document', { querySelector: (sel: string) => (over.some(x => sel.includes(x)) ? new Part() : null) });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('a key pressed outside SidTracker while its tab is shown', () => {
  it('is the tracker\'s: Ctrl+Z takes back what was done in the song', () => {
    openTrkSong(newSong(), 'a.mtrk');
    edit('Name it', s => ({ ...s, title: 'one' }));
    expect(press(undoKey)).toBe(true);
    expect([trk().song.title, trk().past.length, trk().future.length]).toEqual([newSong().title, 0, 1]);
  });
  it('but not in the tracker itself, in a window, a menu or a field, nor under a dialog, nor Tab', () => {
    openTrkSong(newSong(), 'a.mtrk');
    edit('Name it', s => ({ ...s, title: 'one' }));
    for (const x of ['.trk', '[role=dialog]', '[role=menu]', 'textarea']) expect(press(undoKey, new Part([x]))).toBe(false);
    over = ['[aria-modal=true]'];
    expect(press(undoKey)).toBe(false);
    over = [];
    expect(press({ key: 'Tab', code: 'Tab' })).toBe(false);
    expect(press({ ...undoKey, defaultPrevented: true })).toBe(true);
    // (and what the tracker has no use for is left alone)
    expect(press({ key: ',', code: 'Comma', ctrlKey: true })).toBe(false);
    expect(trk().song.title).toBe('one');
  });
});

describe('a key pressed on one of the tracker\'s controls in Edit', () => {
  /** the tracker itself, a button in it, and the box of ready-made sounds, which is drawn outside it */
  const root = { closest: (s: string) => (/\[tabindex\]|\.trk\b/.test(s) ? root : null), matches: (s: string) => s === '.trk' };
  const button = { closest: (s: string) => (/\.trk\b/.test(s) ? root : s.includes('button') ? button : null), matches: () => false };
  const sounds = { closest: (s: string) => (/\[tabindex\]|\.trk-pre\b/.test(s) ? sounds : null), matches: () => false };
  const on = (target: object, key: string) => {
    let took = false;
    trackerKey({ key, code: '', target, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, stopPropagation: () => undefined, preventDefault: () => { took = true; } } as unknown as Parameters<typeof trackerKey>[0]);
    return took;
  };
  it('goes on from it with Tab, and moves and clears nothing in the patterns', () => {
    openTrkSong(newSong(), 'a.mtrk'); setPref('view', 'edit'); editRow(0, 0, r => ({ ...r, note: 49, ins: 1 }));
    const { song, cursor } = trk();
    for (const k of ['Tab', 'ArrowDown', 'PageDown', 'Delete', 'Backspace', 'Insert', 'Enter']) for (const x of [button, sounds]) expect(on(x, k)).toBe(false);
    expect(trk().song).toBe(song); expect(trk().cursor).toBe(cursor);
    expect(on(root, 'Tab')).toBe(true); expect(trk().cursor.ch).toBe(1);
  });
  it('and Escape closes the ready-made sounds, also when the keys are the tracker\'s', () => {
    openPresets('All');
    expect(on(root, 'Escape')).toBe(true); expect(useTrkPresets.getState().at).toBeNull();
  });
});

describe('F1 and F2', () => {
  it('play the song and the scene from the start in Edit, and nothing over a set in Live', () => {
    openTrkSong(newSong(), 'a.mtrk'); setPref('view', 'edit'); trkDo.mockClear();
    expect(press({ key: 'F1', code: 'F1' })).toBe(true); expect(press({ key: 'F2', code: 'F2' })).toBe(true);
    expect(trkDo.mock.calls.map(c => (c as { t?: string }[]).filter(d => d.t === 'play').length)).toEqual([1, 1]);
    // (Shift+F1 is the app's guide)
    expect(press({ key: 'F1', code: 'F1', shiftKey: true })).toBe(false);
    setPref('view', 'live'); trkDo.mockClear();
    expect(press({ key: 'F1', code: 'F1' })).toBe(true); expect(press({ key: 'F2', code: 'F2' })).toBe(true); expect(trkDo).not.toHaveBeenCalled();
    setPref('view', 'edit');
  });
});

describe('a tune that gave way to a run of Mimir\'s C64', () => {
  it('goes on as the run ends, but not over SidTracker once that has played', () => {
    vi.useFakeTimers();
    const run = (then: () => void) => { useSidPlayer.setState({ status: 'paused', byRun: true }); then(); vi.advanceTimersByTime(RUN_OVER_MS + 1); return useSidPlayer.getState().status; };
    expect(run(sidRunOver)).toBe('playing');
    // the tracker plays, then the run ends; or it starts to in the moment before the tune would go on
    expect(run(() => { sidHush(true); sidRunOver(); })).toBe('paused');
    sidHush(false);
    expect(run(() => { sidRunOver(); sidHush(true); })).toBe('paused');
    sidHush(false);
    useSidPlayer.setState({ status: 'idle', byRun: false });
  });
});
