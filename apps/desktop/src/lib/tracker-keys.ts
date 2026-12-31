/* SidTracker's keys (spec 10.10): which key of the computer's keyboard does what in the tracker, and the notes played on
 * it, on a MIDI keyboard or on the piano drawn on screen. The pattern editor's own keys come first in Edit
 * (lib/tracker-typing.ts), the piano roll's in the roll (lib/tracker-roll.ts); the live view's are here, as are those
 * that are the same in all three. */
import type { KeyboardEvent as RKeyboardEvent } from 'react';
import { create } from 'zustand';
import { trkChannels, trkSampleMs, trkVoices } from '@mimir/core';
import { do_, edit, playSong, redo, setPref, solo, stopSong, trk, undo, useTracker, useTrkNow, writing } from '../store/tracker';
import { exportTrk, openTrk, saveTrk, saveTrkAs } from './tracker-files';
import { bits, HandVoices, keyNote, type HandDo, type HandNote } from './tracker-notes';
import { useTrkPresets } from './tracker-bring';
import { atWork, goes } from './tracker-clips';
import { foldFoot, holdRows, makeClip, movePad, onHush, playOrEnd, pressAt, recordSet, stopAll, stopChannel, sweepOff, tap, toggleMute, transposeTo, useLive } from './tracker-perform';
import { nextView, rollType, withPattern } from './tracker-roll';
import { rollKeys } from './tracker-roll-fx';
import { followSong, patternKey, typeNote } from './tracker-typing';
import { inField, trkChannelName, trkUi } from './tracker-ui';

// ---- notes by hand --------------------------------------------------------------------------------------------------
const voices = new HandVoices();
/** the notes held by hand, for the piano's picture */
export const useHand = create<{ held: HandNote[] }>(() => ({ held: [] }));
/** the notes held on the samples' channel, by their key; and when the last of them is let go in earnest */
const drums = new Map<string, number>();
let tail = 0;
const drumOff = (note: number): void => { clearTimeout(tail); tail = 0; do_({ t: 'off', ch: trkVoices(trk().song), note, write: false }); };
/** the ms a sample goes on for after its key is let go: to its end, as a drum does; one that goes round stops at once */
function drumTail(note: number): number {
  const { song, sample } = trk(), ms = trkSampleMs(song, sample, note);
  return ms < Infinity ? ms : 0;
}

/** the channels notes are played on now, a bit each: those chosen, or the cursor's */
export function armedNow(): number {
  const st = trk(), all = (1 << trkChannels(st.song)) - 1;
  return st.armed & all || 1 << st.cursor.ch;
}
let warned = -1e9;
/** live, with what is played to be written: a channel with no clip has nothing to write it in, and that is said */
function nowhere(ch: number): void {
  const n = useTrkNow.getState(), t = performance.now();
  if (!writes() || trk().view !== 'live' || (n.mode !== 'stop' && n.playing[ch]) || t - warned < 8000) return;
  warned = t;
  trkUi.toast(`Nothing plays on ${trkChannelName(ch, trkChannels(trk().song)).toLowerCase()}, so the notes are not written: start a clip there first`, 'info');
}
/** What is played as the song goes on is written where that is: a voice with no pattern there gets one with the first note.
 *  Not one in the scene that comes next when the note is still for the row that sounds, nor one after a song that ends. */
function room(ch: number): void {
  const { mode, scene, row, count, rowFrames, places, ended, counting } = useTrkNow.getState();
  if ((ended && row > 0) || (count * 2 > rowFrames && places[ch])) return;
  // (counted in, a note may come a moment before the first row)
  if ((mode === 'song' || counting === 1) && trk().view !== 'live' && trk().song.scenes[scene]?.cells[ch] === null) edit('Notes played', s => withPattern(s, scene, ch), 'played');
}
/** the tracker is on screen: elsewhere in Mimir a MIDI keyboard sounds, but writes nothing in a song that is not seen */
let seen = false;
export const trackerIsSeen = (): boolean => seen;
/** a window over the song where a MIDI device is tried (lib/tracker-midi.ts): its notes sound, and are not written */
let heardOnly = false;
export const onlyHeard = (on: boolean): void => { heardOnly = on; asked(); };
/** whether what is played by hand is written in the song now */
export const writes = (): boolean => seen && !heardOnly && writing();
let asked: () => void = () => undefined;
/** `f` runs as the tracker is shown or left, or the window opens where nothing is written (lib/tracker-turns.ts) */
export const onSeen = (f: () => void): void => { asked = f; };
/** the tracker's tab is shown, or left (no key's letting go is heard after that) */
export function trackerSeen(on: boolean): void { if (!on) letGo(); seen = on; asked(); }
function play(what: readonly HandDo[]): void {
  if (!what.length) return;
  const st = trk(), write = writes() && goes(useTrkNow.getState()), first = what.find(d => d.on);
  if (first) nowhere(first.ch);
  if (write) for (const d of what) if (d.on) room(d.ch);
  do_(...what.map(d => (d.on ? { t: 'on' as const, ch: d.ch, note: d.note, ins: st.ins, write } : { t: 'off' as const, ch: d.ch, note: d.note, write })));
}
const shown = (): void => { const n = trkVoices(trk().song); useHand.setState({ held: [...voices.held, ...[...drums].map(([src, note], i) => ({ src, note, ch: n, at: i }))] }); };

/** A note played by hand; `src` says by which key, so that the same key lets it go. */
export function handOn(src: string, note: number): void {
  if (note < 1 || drums.has(src) || voices.held.some(h => h.src === src)) return;
  const st = trk(), n = trkVoices(st.song), armed = armedNow();
  play(voices.on(src, note, bits(armed, n)));
  if (armed & (1 << n)) {
    const write = writes() && goes(useTrkNow.getState());
    drums.set(src, note);
    clearTimeout(tail);
    nowhere(n);
    if (write) room(n);
    do_({ t: 'on', ch: n, note, ins: st.sample, write });
  }
  shown();
  // (with the song stopped the note is written at the cursor, by the editor, or drawn at the piano roll's line)
  if (!writes() || goes(useTrkNow.getState())) return;
  if (st.view === 'roll') rollType(note); else if (st.view === 'edit' && st.cursor.col === 0) typeNote(note);
}
export function handOff(src: string): void {
  play(voices.off(src, bits(armedNow(), trkVoices(trk().song))));
  const note = drums.get(src);
  if (note !== undefined) {
    drums.delete(src);
    // (a key later than this one has the channel: the sample is that one's)
    if (!drums.size) { const ms = drumTail(note); if (ms) { clearTimeout(tail); tail = window.setTimeout(() => drumOff(0), ms); } else drumOff(0); }
  }
  shown();
}
/** every note that is held let go */
export function handsOff(): void {
  if (!voices.held.length && !drums.size && !tail) return;
  play(voices.all());
  if (drums.size || tail) { drums.clear(); drumOff(0); }
  shown();
}
const others: ((also: boolean) => void)[] = [];
/** `f` runs as all is let go, `also` as letGo has it: the pedal and the wheels of a MIDI keyboard (lib/tracker-midi.ts,
 *  lib/tracker-turns.ts) */
export const onLetGo = (f: (also: boolean) => void): void => { others.push(f); };
onHush(() => { handsOff(); for (const f of others) f(true); });

// ---- the keys -------------------------------------------------------------------------------------------------------
/** live: the keys the last rows are held in a loop with */
export const HOLD_KEYS: readonly { code: string; label: string; rows: number }[] = [
  { code: 'Home', label: 'Home', rows: 1 }, { code: 'PageUp', label: 'PgUp', rows: 2 }, { code: 'End', label: 'End', rows: 4 }, { code: 'PageDown', label: 'PgDn', rows: 8 },
];
/** the hold keys that are down, the last pressed last: with one let go the one still held has it again */
let holding: string[] = [];
const octave = (by: number) => { const st = trk(), to = Math.max(0, Math.min(7, st.octave + by)); if (to !== st.octave) setPref('octave', to); };
export const octaveBy = octave;

/** the keys that are the same in the three views, with Ctrl */
function withCtrl(e: RKeyboardEvent): boolean {
  switch (e.key.toLowerCase()) {
    case 'z': if (e.shiftKey) redo(); else undo(); return true;
    case 'y': redo(); return true;
    case 's': void (e.shiftKey ? saveTrkAs() : saveTrk()); return true;
    case 'o': void openTrk(); return true;
    case 'e': exportTrk(); return true;
    case ' ':
      if (trk().view === 'live') setPref('goOn', !trk().goOn);
      else playSong('loop');
      return true;
  }
  const digit = /^Digit([1-7])$/.exec(e.code);
  if (digit && !e.shiftKey && Number(digit[1]) <= trkChannels(trk().song)) { solo(Number(digit[1]) - 1); return true; }
  return false;
}
/** the live view's own */
function liveKey(e: RKeyboardEvent): boolean {
  const hold = HOLD_KEYS.find(k => k.code === e.code);
  if (hold) { if (!e.repeat) { holding = [...holding.filter(c => c !== hold.code), hold.code]; holdRows(hold.rows); } return true; }
  if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { transposeTo(trk().transpose + (e.key === 'ArrowUp' ? 1 : -1)); return true; }
  switch (e.key) {
    case 'ArrowUp': movePad(-1, 0); return true;
    case 'ArrowDown': movePad(1, 0); return true;
    case 'ArrowLeft': movePad(0, -1); return true;
    case 'ArrowRight': movePad(0, 1); return true;
    case 'Enter': if (!e.repeat) pressAt(e.shiftKey); return true;
    case 'Delete': case 'Backspace': {
      if (e.repeat) return true;
      const { ch } = useLive.getState().at;
      if (e.shiftKey || ch < 0) stopAll(); else stopChannel(ch);
      return true;
    }
    case 'Insert': {
      const { scene, ch } = useLive.getState().at;
      if (!e.repeat && ch >= 0 && !trk().song.scenes[scene]?.cells[ch]) makeClip(ch, scene, true);
      return true;
    }
    case 'Escape': letGo(true); return true;
    case 'F4': if (!e.repeat) recordSet(); return true;
    case 'F6': if (!e.repeat) useTracker.setState({ overdub: !trk().overdub }); return true;
    case 'F7': if (!e.repeat) foldFoot(); return true;
  }
  if (e.code === 'Backquote') { if (!e.repeat) tap(); return true; }
  return false;
}

/** Space, and what a MIDI button for it does: live as playOrEnd has it; else the song is stopped, or started: in the piano
 *  roll the scene, or the part of it that is picked. */
export function playKey(): void {
  const { view } = trk();
  if (view === 'live') playOrEnd(); else if (atWork(useTrkNow.getState())) stopSong(); else playSong(view === 'roll' ? 'range' : undefined);
}
/** Whether the keys are on one of the tracker's controls (a button, a list, a handle, a box that is open), not on the
 *  tracker itself, which is where the patterns have them. */
const onControl = (e: RKeyboardEvent): boolean => {
  const c = (e.target as Element).closest('button, a, input, select, textarea, [tabindex], [role=dialog]');
  return !!c && !c.matches('.trk') && !!c.closest('.trk, .trk-pre');
};
/** A key pressed in the tracker; what it is not for goes on to the app. */
export function trackerKey(e: RKeyboardEvent): void {
  const done = () => { e.preventDefault(); e.stopPropagation(); };
  const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey, st = trk(), field = inField(e);
  if (field && !(ctrl && /^[so]$/i.test(e.key))) return;
  // (the ready-made sounds, open beside the list though the keys are the tab's: an instrument in it was pressed)
  if (e.key === 'Escape' && useTrkPresets.getState().at) { done(); useTrkPresets.setState({ at: null }); return; }
  // (a button the Tab key has come to is pressed with Space and Enter as anywhere)
  if ((e.key === ' ' || e.key === 'Enter') && !ctrl && !field && (e.target as HTMLElement).closest('button, [role=button], [role=menuitem], input:not([type=range])')) return;
  if (/^(Arrow|Home|End|Page)/.test(e.key) && (e.target as HTMLElement).closest('input[type=range], [role=slider], [role=spinbutton], [role=separator]')) return;
  // (Tab goes on from a control, and what moves and clears in the patterns is not for it; Escape gives them the keys back)
  const own = st.view === 'edit' ? patternKey : st.view === 'roll' ? rollKeys : null;
  // (held as notes are drawn: the window's menu bar does not come out as it is let go, and the page stays where it is)
  if (e.key === 'Alt' && st.view === 'roll') { done(); return; }
  if (own && onControl(e)) {
    if (e.key === 'Escape') { done(); document.querySelector<HTMLElement>('.trk')?.focus({ preventScroll: true }); return; }
    if (ctrl && own(e)) return;
  } else if (own?.(e)) return;
  if (ctrl) { if (withCtrl(e)) done(); return; }
  if (e.altKey) return;
  if (e.key === ' ') {
    done();
    if (e.repeat) return;
    if (e.shiftKey && st.view !== 'live') playSong('cursor'); else playKey();
    return;
  }
  // (as in GoatTracker; live they do nothing, as a slip would start the song over the clips)
  if ((e.key === 'F1' || e.key === 'F2') && !e.shiftKey) { done(); if (st.view !== 'live' && !e.repeat) playSong(e.key === 'F1' ? 'start' : 'scene'); return; }
  if (e.key === 'F3') { done(); if (!e.repeat) nextView(e.shiftKey ? -1 : 1); return; }
  if (e.key === 'F7' && st.view === 'roll') { done(); if (!e.repeat) foldFoot(); return; }
  if (e.key === 'F8' && st.view !== 'live') { done(); if (!e.repeat) followSong(); return; }
  if (e.key === 'F9' && !e.shiftKey) { done(); if (!e.repeat) setPref('metronome', !st.metronome); return; }
  // (Tab goes from channel to channel in the patterns: this is the way out of them)
  if (e.key === 'F6' && st.view !== 'live') { done(); document.querySelector<HTMLElement>('.trk-bar button')?.focus(); return; }
  if (st.view === 'live' ? liveKey(e) : e.key === 'F4') {
    done();
    if (st.view !== 'live' && !e.repeat) useTracker.setState({ record: !st.record });
    return;
  }
  const mute = /^Digit([1-7])$/.exec(e.code);
  if (e.shiftKey && mute) { if (!e.repeat) toggleMute(Number(mute[1]) - 1); done(); return; }
  if (e.code === 'NumpadSubtract' || e.code === 'Comma') { octave(-1); done(); return; }
  if (e.code === 'NumpadAdd' || e.code === 'Period') { octave(1); done(); return; }
  if (e.shiftKey) return;
  const note = keyNote(e.code, st.octave);
  if (note) { done(); if (!e.repeat) handOn(`key ${e.code}`, note); }
}
/** A key pressed with the focus outside the tracker, on the tab row or on nothing (the status bar was clicked, the
 *  palette closed): it is the tracker's all the same, so that a set goes on. Not one for a window or a menu over it, nor
 *  Tab, which goes on from where the focus is. */
export function trackerKeyOutside(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.key === 'Tab' || (e.target instanceof Element && e.target.closest('.trk, [role=dialog], [role=alertdialog], [role=menu], [role=listbox]'))) return;
  if (document.querySelector('[aria-modal=true], [role=menu]')) return;
  trackerKey(e as unknown as RKeyboardEvent);
}
/** a key let go, wherever the focus is by then */
export function trackerKeyUp(e: KeyboardEvent): void {
  handOff(`key ${e.code}`);
  if (!holding.includes(e.code)) return;
  holding = holding.filter(c => c !== e.code);
  holdRows(HOLD_KEYS.find(k => k.code === holding[holding.length - 1])?.rows ?? 0);
}
/** All that is held by hand let go, while the music goes on; `also`: what stays without being held too, the filter, the
 *  pitch and what a knob has turned. */
export function letGo(also = false): void { handsOff(); for (const f of others) f(also); holding = []; holdRows(0); sweepOff(also); if (also) transposeTo(0); }
// (the window is left: no key's letting go is heard after that)
if (typeof window !== 'undefined') window.addEventListener('blur', () => letGo());
