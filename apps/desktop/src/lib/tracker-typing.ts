/* What is typed in SidTracker's patterns (spec 10.10): the cursor, what is marked, and each key of the pattern editor
 * (patternKey); the notes come from the note keys through typeNote. Also the pattern editor's words and pictures that
 * need no DOM: a command said in plain words and cut into its values (CMD_PARTS), a pattern's notes as a path, and
 * which row of the song sounds. The song's edits themselves are core's (tracker/edit.ts). */
import type { KeyboardEvent as RKeyboardEvent } from 'react';
import { create } from 'zustand';
import {
  CMD, LATE_MAX, NOTE_MAX, NOTE_OFF, RESTART_FRAMES, SPEED_MAX, SPEED_MIN, TRK_ATTACK_MS, TRK_COMMANDS, TRK_DECAY_MS, WAVE, emptyRow, isEmptyRow, trkBpm, trkChannels, trkClearSelection, trkClock, trkClonePattern, trkCopy, trkDeleteRow, trkFitRange,
  trkFrame, trkInsertRow, trkInterpolate, trkAssignPattern, trkNewPatternIn, trkPaste, trkSetRow, trkTranspose, type TrkBlockClip, type TrkClip, type TrkPattern, type TrkRange, type TrkRow, type TrkSong,
} from '@mimir/core';
import { do_, edit, editRow, outsideSong, placeIn, setPref, trk, useTracker, useTrkNow, writing, type TrackerState, type TrkCol, type TrkCursor, type TrkMark } from '../store/tracker';
import type { TrkNow } from './tracker-audio';
import { soundsNow, useLive } from './tracker-perform';
import { goes } from './tracker-clips';
import { trkUi } from './tracker-ui';

/** where a popup opens from, on screen */
export interface PopAt { left: number; top: number; right: number; bottom: number }
/** A row of a pattern that a command is chosen for, when it is not the cursor's: a note's in the piano roll, or (`pick`) any
 *  there, where the effect is what is worked with then. */
export interface CmdPlace { pattern: number; row: number; pick?: boolean }
interface TrkEdit {
  /** the song plays on, but the editor was moved by hand: it does not follow until it is asked to */
  free: boolean;
  /** What was copied: rows, with the instrument that was named before them; or notes, in the piano roll. And whether it is
   *  the samples' channel's. */
  clip: TrkClip | null; named: number; notes: TrkBlockClip | null; sampled: boolean;
  /** the popups: a pattern chosen for a scene's channel, a command chosen for the cursor's row or another one */
  picker: { scene: number; ch: number; at: PopAt } | null;
  commands: PopAt & { place?: CmdPlace } | null;
  /** the channel whose pattern's name is being typed, and the scene whose name is */
  naming: number | null; namingScene: number | null;
  /** the designer keeps to the instrument the picked voice sounds with */
  follows: boolean;
  /** the new song whose first card was put away, or that something was heard in */
  begun: TrkSong | null;
}
/** what the pattern editor and the arrangement share while they are open */
export const useTrkEdit = create<TrkEdit>(() => ({ free: false, clip: null, named: 0, notes: null, sampled: false, picker: null, commands: null, naming: null, namingScene: null, follows: false, begun: null }));
/** something is copied (`samples`: that a channel of that kind can have in the piano roll) */
export const isCopied = ({ clip, notes, sampled }: TrkEdit, samples = sampled): boolean => !!(clip || notes) && sampled === samples;

export const hex = (v: number, n = 2): string => v.toString(16).toUpperCase().padStart(n, '0');
/** a length as it is said */
export const sayRows = (n: number): string => `${n} ${n === 1 ? 'row' : 'rows'}`;
/** `1 semitone higher`, `3 semitones lower` */
export const sayMoved = (by: number): string => `${Math.abs(by)} ${Math.abs(by) === 1 ? 'semitone' : 'semitones'} ${by > 0 ? 'higher' : 'lower'}`;
/** a pattern's number and name as they are shown (the numbers count from 1) */
export const patternNo = (i: number): string => String(i + 1).padStart(2, '0');
export const patternName = (p: TrkPattern | undefined, i: number): string => p?.name || `Pattern ${i + 1}`;

// ---- the cursor -----------------------------------------------------------------------------------------------------
/** the columns' places in a row's text (`C-4 01 40F`), and how many characters each takes */
export const COL_AT: readonly number[] = [0, 4, 5, 7, 8, 9];
export const COL_WIDE: readonly number[] = [3, 1, 1, 1, 1, 1];
/** the column at a character of the row's text */
export const colAt = (c: number): TrkCol => (c < 3.5 ? 0 : c < 5 ? 1 : c < 6.5 ? 2 : c < 8 ? 3 : c < 9 ? 4 : 5);

/** The cursor moved by columns, over into the channel beside it; it stops at the first and the last. */
export function stepCol(c: TrkCursor, by: number, channels: number): TrkCursor {
  const n = Math.max(0, Math.min(channels * 6 - 1, c.ch * 6 + c.col + by));
  return { ...c, ch: Math.floor(n / 6), col: (n % 6) as TrkCol };
}
/** the cursor moved by rows, round from the last to the first */
export const stepRow = (c: TrkCursor, by: number, rows: number): TrkCursor => ({ ...c, row: ((c.row + by) % rows + rows) % rows });

/** what is marked, or the cursor's own row */
export const rangeOf = (mark: TrkMark | null, c: TrkCursor): TrkRange => (mark ? { fromCh: mark.ch0, toCh: mark.ch1, fromRow: mark.row0, toRow: mark.row1 } : { fromCh: c.ch, toCh: c.ch, fromRow: c.row, toRow: c.row });
/** (an edit of the cursor's row while the editor goes along with the song: it stays at that row) */
const range = (): TrkRange => { const st = trk(); if (!st.mark) letFree(); return trkFitRange(st.song, st.scene, rangeOf(st.mark, st.cursor))!; };

/** The cursor put somewhere by hand. While the song plays the editor stops following it when that is another row. */
export function goTo(c: TrkCursor, mark: TrkMark | null = null): void {
  const st = trk();
  if (c.row !== st.cursor.row) letFree();
  st.set({ cursor: c, mark });
}
/** the editor goes along with the song, and the cursor with the row that sounds */
export const following = (): boolean => trk().follow && useTrkNow.getState().mode === 'song' && !useTrkEdit.getState().free;
/** the editor moved, or something written at the cursor by hand: it stays there while the song plays on */
export function letFree(): void { if (following()) useTrkEdit.setState({ free: true }); }
/** The editor goes along with the song (`on`), also when Follow was turned off or it was moved by hand; or it stays where it
 *  is. Without `on`: the other one of what it does now, or with the song stopped of what it will do. */
export function followSong(on = !(following() || (trk().follow && useTrkNow.getState().mode !== 'song'))): void {
  if (on !== trk().follow) setPref('follow', on);
  useTrkEdit.setState({ free: false });
}
/** the song plays, and the editor stays somewhere: let go of by hand, or with Follow off */
export function useAway(): boolean {
  const free = useTrkEdit(s => s.free), song = useTrkNow(s => s.mode === 'song'), follow = useTracker(s => s.follow);
  return song && (free || !follow);
}
// (Played from its start, a scene or the cursor, the song takes the editor along, also when it played already: the time it has
// played then begins anew. Not before that is heard, or the scene that sounded until then would be shown for a moment.)
useTrkNow.subscribe((n, was) => { if (useTrkEdit.getState().free && (n.mode !== 'song' || was.mode !== 'song' || n.seconds < was.seconds)) useTrkEdit.setState({ free: false }); });
/** the scene that is edited, chosen by hand */
export function goScene(scene: number, ch?: number): void {
  const st = trk(), s = Math.max(0, Math.min(st.song.scenes.length - 1, scene));
  const cursor = { ...st.cursor, ch: ch ?? st.cursor.ch, row: Math.min(st.cursor.row, st.song.scenes[s].rows - 1) };
  if (s !== st.scene) letFree();
  st.set({ scene: s, cursor, mark: s === st.scene ? st.mark : null });
}
/** A scene clicked in the arrangement: it is shown, and the editor stays there. The one that sounds (`plays`), clicked as
 *  another one is shown, is the way back to the song: the editor goes along with it again. */
export function clickScene(scene: number, plays: boolean, ch?: number): void {
  const other = scene !== trk().scene;
  goScene(scene, ch);
  if (plays && other) useTrkEdit.setState({ free: false });
}

// ---- a row typed ----------------------------------------------------------------------------------------------------
/** what a command begins with when it is chosen: something that is heard, and not too much */
export function cmdDefault(cmd: number, song: Pick<TrkSong, 'speed'>): number {
  switch (cmd) {
    case CMD.up: case CMD.down: return 0x20;
    case CMD.glide: return 0x20;
    case CMD.vibrato: return 0x34;
    case CMD.ad: return 0x09;
    case CMD.sr: return 0xa8;
    case CMD.wave: return WAVE.tri | WAVE.gate;
    case CMD.pulse: return 0x80;
    case CMD.cutoff: return 0x40;
    case CMD.filter: return 0x81;
    case CMD.volume: return 0x0f;
    case CMD.cut: return 0x03;
    case CMD.late: return Math.max(1, song.speed[0] >> 1);
    case CMD.speed: return song.speed[0];
    default: return 0;
  }
}
/** a row given a command (0: none); one it did not have begins with a value of its own */
export const withCmd = (r: TrkRow, cmd: number, song: Pick<TrkSong, 'speed'>): TrkRow => (cmd === r.cmd ? r : { ...r, cmd, arg: cmdDefault(cmd, song) });
/** a digit put in a column of a row; null: that digit cannot be there */
export function withDigit(r: TrkRow, col: TrkCol, digit: number, song: Pick<TrkSong, 'speed'>): TrkRow | null {
  switch (col) {
    case 1: return { ...r, ins: (digit << 4) | (r.ins & 15) };
    case 2: return { ...r, ins: (r.ins & 0xf0) | digit };
    case 3: return digit && !TRK_COMMANDS.some(c => c.cmd === digit) ? null : withCmd(r, digit, song);
    case 4: case 5: {
      if (!r.cmd) return null;
      const arg = r.cmd === CMD.volume ? digit : col === 4 ? (digit << 4) | (r.arg & 15) : (r.arg & 0xf0) | digit;
      return { ...r, arg: r.cmd === CMD.speed ? Math.max(SPEED_MIN, Math.min(SPEED_MAX, arg)) : arg };
    }
    default: return null;
  }
}

/** The row at the cursor changed; a channel with no pattern in the scene gets one first. */
function write(what: string, f: (r: TrkRow, s: TrkSong) => TrkRow | null, merge?: string): boolean {
  letFree();
  const { scene, cursor: { ch, row } } = trk();
  let done = false;
  edit(what, s0 => {
    const s = placeIn(s0, scene, ch, row) ? s0 : trkNewPatternIn(s0, scene, ch), at = placeIn(s, scene, ch, row);
    if (!at) { trkUi.toast('There is no room for another pattern: a song has 200 at the most.', 'err'); return s0; }
    const n = f(s.patterns[at.pattern].rows[at.row], s);
    done = !!n;
    return !n || (s !== s0 && isEmptyRow(n)) ? s0 : trkSetRow(s, at.pattern, at.row, n);
  }, merge);
  return done;
}
const onStep = (): void => { const st = trk(); if (st.step) st.set({ cursor: stepRow(st.cursor, st.step, st.song.scenes[st.scene].rows) }); };

/** A note from the note keys (NOTE_OFF: the gate let go), written at the cursor with the instrument that is picked, and
 *  the cursor goes on by the step. Nothing while the song plays: there the worker says which row a note belongs to. */
export function typeNote(note: number): void {
  const st = trk();
  if (!writing() || goes(useTrkNow.getState()) || note < 1 || note > NOTE_OFF) return;
  const ins = st.cursor.ch === trkChannels(st.song) - 1 ? st.sample : st.ins;
  if (write(note === NOTE_OFF ? 'Write a note off' : 'Write a note', r => (note === NOTE_OFF ? { ...r, note, ins: 0 } : { ...r, note, ins }))) { st.set({ mark: null }); onStep(); }
}
/** the note let go, written where the cursor is or, while the song plays, where it is */
function typeOff(): void {
  if (!writing()) return;
  if (!goes(useTrkNow.getState())) typeNote(NOTE_OFF); else do_({ t: 'off', ch: trk().cursor.ch, note: 0, write: true });
}
function typeDigit(digit: number): void {
  const st = trk(), { ch, row, col } = st.cursor;
  // (the digits of one number are undone together)
  if (!write(col < 3 ? 'Write an instrument' : 'Write a command', (r, s) => withDigit(r, col, digit, s), `trk-digit ${st.scene} ${ch} ${row} ${col < 3}`)) return;
  // (on through the number or the command, then down to its first digit on the next row)
  if (col === 1 || (col === 3 && digit) || col === 4) st.set({ cursor: { ...st.cursor, col: (col + 1) as TrkCol }, mark: null });
  else { st.set({ cursor: { ...st.cursor, col: col === 2 ? 1 : 3 }, mark: null }); onStep(); }
}
/** The cursor's row given a command, or its command another value (a drag in the row's line); `at`: another row than the
 *  cursor's. */
export function setCommand(cmd: number, at?: CmdPlace): void {
  const what = cmd ? 'Choose a command' : 'Take out a command', { song } = trk();
  if (at) editRow(at.pattern, at.row, r => withCmd(r, cmd, song), what); else write(what, (r, s) => withCmd(r, cmd, s));
}
export function setArg(arg: number, at?: CmdPlace): void {
  if (at) editRow(at.pattern, at.row, r => (r.cmd ? { ...r, arg } : r), 'Change a command', `trk-arg at ${at.pattern} ${at.row}`);
  else write('Change a command', r => (r.cmd ? { ...r, arg } : null), `trk-arg ${Object.values(trk().cursor).slice(0, 2).join(' ')}`);
}

// ---- what is marked, edited -----------------------------------------------------------------------------------------
export function clearMarked(): void {
  const st = trk();
  if (st.mark) { edit('Clear what is marked', s => trkClearSelection(s, st.scene, range())); return; }
  if (!placeIn(st.song, st.scene, st.cursor.ch, st.cursor.row)) return;
  write('Clear', r => (st.cursor.col === 0 ? { ...r, note: 0, ins: 0 } : st.cursor.col < 3 ? { ...r, ins: 0 } : { ...r, cmd: 0, arg: 0 }));
  onStep();
}
export function copyMarked(): void {
  const st = trk(), r = range(), sampled = r.fromCh === trkChannels(st.song) - 1, at = placeIn(st.song, st.scene, r.fromCh, r.fromRow), rows = at ? st.song.patterns[at.pattern].rows : [];
  // (the last one before them, going round; in the samples' channel only a note names one)
  const named = [...rows.slice(at?.row ?? 0), ...rows.slice(0, at?.row ?? 0)].reduce((n, x) => (x.ins && (!sampled || (x.note > 0 && x.note <= NOTE_MAX)) ? x.ins : n), 0);
  useTrkEdit.setState({ clip: trkCopy(st.song, st.scene, r), named, notes: null, sampled });
}
export function cutMarked(): void { copyMarked(); const st = trk(); edit('Cut', s => trkClearSelection(s, st.scene, range())); }
/** how notes that were copied in the piano roll are put in at the cursor (tracker-roll.ts knows) */
let pasteNotes = (): void => undefined;
export const notesPasted = (f: () => void): void => { pasteNotes = f; };
/** What was copied put at the cursor (a mark: at its corner), and the cursor under it, so that it can be put again. */
export function pasteHere(): void {
  const st = trk(), { clip, notes } = useTrkEdit.getState(), n = clip?.channels[0]?.length ?? 0;
  if (!notes && !n) { trkUi.toast('Nothing is copied yet: mark rows and press Ctrl+C.', 'info'); return; }
  const r = range(), rows = st.song.scenes[st.scene].rows;
  if (!clip) { goTo({ ch: r.fromCh, row: r.fromRow, col: 0 }); pasteNotes(); return; }
  edit('Paste', s => trkPaste(s, st.scene, r.fromCh, r.fromRow, clip));
  goTo({ ch: r.fromCh, row: r.fromRow + n < rows ? r.fromRow + n : st.cursor.row, col: 0 });
}
/** What is marked again right after itself, and that marked; with nothing marked the cursor's row. */
export function duplicateMarked(): void {
  const st = trk(), r = range(), rows = st.song.scenes[st.scene].rows, n = r.toRow - r.fromRow + 1;
  if (r.toRow + 1 >= rows) { trkUi.toast('There are no rows after this in the scene to put a copy in.', 'info'); return; }
  edit('Duplicate', s => trkPaste(s, st.scene, r.fromCh, r.toRow + 1, trkCopy(s, st.scene, r)));
  goTo({ ...st.cursor, ch: r.fromCh, row: r.toRow + 1 }, st.mark ? { ch0: r.fromCh, ch1: r.toCh, row0: r.toRow + 1, row1: Math.min(rows - 1, r.toRow + n) } : null);
}
export function transposeMarked(by: number): void { const st = trk(); edit(by > 0 ? 'Transpose up' : 'Transpose down', s => trkTranspose(s, st.scene, range(), by), `trk-transpose ${Object.values(range()).join(' ')}`); }
export function interpolateMarked(): void {
  const st = trk(), was = st.song;
  if (st.mark) edit('Even out the values between', s => trkInterpolate(s, st.scene, range()));
  if (trk().song === was) trkUi.toast('Mark rows that begin and end with the same command: the values between are filled in evenly.', 'info');
}
/** one row more (the rest moves down), or the one above taken out (the rest moves up), in the cursor's pattern */
function openRow(): void { letFree(); const st = trk(), at = placeIn(st.song, st.scene, st.cursor.ch, st.cursor.row); if (at) edit('Insert a row', s => trkInsertRow(s, at.pattern, at.row)); }
function pullUp(): void {
  letFree();
  const st = trk(), { ch, row } = st.cursor, at = row ? placeIn(st.song, st.scene, ch, row - 1) : null;
  if (!at) return;
  edit('Delete a row', s => trkDeleteRow(s, at.pattern, at.row));
  st.set({ cursor: { ...st.cursor, row: row - 1 }, mark: null });
}
/** the channel's rows marked; again: every channel's */
export function markAll(): void {
  const st = trk(), last = st.song.scenes[st.scene].rows - 1, n = trkChannels(st.song) - 1, { ch } = st.cursor, m = st.mark;
  const whole = !!m && Math.min(m.row0, m.row1) === 0 && Math.max(m.row0, m.row1) === last && m.ch0 === m.ch1;
  st.set({ mark: whole ? { ch0: 0, ch1: n, row0: 0, row1: last } : { ch0: ch, ch1: ch, row0: 0, row1: last } });
}
/** all the notes of a pattern moved by semitones, wherever it is played */
export function transposePattern(s: TrkSong, pattern: number, by: number): TrkSong {
  const p = s.patterns[pattern], rows = p?.rows.map(r => { const note = r.note && r.note <= NOTE_MAX ? Math.max(1, Math.min(NOTE_MAX, r.note + by)) : r.note; return note === r.note ? r : { ...r, note }; });
  return !rows || rows.every((r, i) => r === p.rows[i]) ? s : { ...s, patterns: s.patterns.map((x, i) => (i === pattern ? { ...p, rows } : x)) };
}
/** a copy of a cell's pattern in its place (the same song: there is no room for one) */
export const cloneInCell = (s: TrkSong, scene: number, ch: number): TrkSong => {
  const cell = s.scenes[scene]?.cells[ch], n = cell ? trkClonePattern(s, cell.pattern) : s;
  return n === s ? s : trkAssignPattern(n, scene, ch, n.patterns.length - 1);
};

// ---- the keys -------------------------------------------------------------------------------------------------------
const BAR_ROWS = 16;
/** A key pressed in the pattern editor. True: it was for the editor, and is done. */
export function patternKey(e: RKeyboardEvent): boolean {
  if (!act(e)) return false;
  e.preventDefault(); e.stopPropagation();
  return true;
}
function act(e: RKeyboardEvent): boolean {
  const st = trk(), c = st.cursor, rows = st.song.scenes[st.scene].rows, n = trkChannels(st.song), ctrl = e.ctrlKey || e.metaKey;
  if (e.altKey) return false;
  if (ctrl) {
    const up = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (up) { transposeMarked(up * (e.shiftKey ? 12 : 1)); return true; }
    if (e.key === 'PageUp' || e.key === 'PageDown') { goScene(st.scene + (e.key === 'PageUp' ? -1 : 1)); return true; }
    if (e.shiftKey) return false;
    switch (e.key.toLowerCase()) {
      case 'c': copyMarked(); return true;
      case 'x': cutMarked(); return true;
      case 'v': pasteHere(); return true;
      case 'a': markAll(); return true;
      case 'd': duplicateMarked(); return true;
      case 'i': interpolateMarked(); return true;
      default: return false;
    }
  }
  const to = moved(e.key, c, rows, n);
  if (to) {
    // (marking is of whole rows of a channel, so an arrow sideways goes a channel on)
    if (e.shiftKey) { const x = e.key === 'ArrowLeft' ? { ...c, ch: Math.max(0, c.ch - 1) } : e.key === 'ArrowRight' ? { ...c, ch: Math.min(n - 1, c.ch + 1) } : e.key === 'ArrowUp' ? { ...c, row: Math.max(0, c.row - 1) } : e.key === 'ArrowDown' ? { ...c, row: Math.min(rows - 1, c.row + 1) } : to; goTo(x, { ch0: st.mark?.ch0 ?? c.ch, row0: st.mark?.row0 ?? c.row, ch1: x.ch, row1: x.row }); } else goTo(to);
    return true;
  }
  switch (e.key) {
    case 'Tab': goTo({ ...c, ch: (c.ch + (e.shiftKey ? n - 1 : 1)) % n, col: 0 }); return true;
    case 'Delete': clearMarked(); return true;
    case 'Insert': openRow(); return true;
    case 'Backspace': pullUp(); return true;
    case 'Escape': if (!st.mark) return false; st.set({ mark: null }); return true;
    case 'Enter':
      if (c.col === 0 || c.col > 2) { const at = cursorAt(); if (at) { letFree(); useTrkEdit.setState({ commands: at }); } return true; }
      pickInstrument(c.ch, c.row); return true;
    case '=': typeOff(); return true;
  }
  if (e.code === 'CapsLock' || (e.code === 'Digit1' && c.col === 0 && !e.shiftKey)) { if (!e.repeat) typeOff(); return true; }
  // (the digits of the numbers, by the key's place too: a Swedish keyboard's row of digits is the same)
  if (c.col > 0 && writing() && !e.shiftKey) {
    const m = /^[0-9a-f]$/i.test(e.key) ? parseInt(e.key, 16) : -1;
    if (m >= 0) { typeDigit(m); return true; }
  }
  return false;
}
/** where an arrow, a page or an end key takes the cursor (null: it is another key) */
export function moved(key: string, c: TrkCursor, rows: number, channels: number): TrkCursor | null {
  switch (key) {
    case 'ArrowUp': return stepRow(c, -1, rows);
    case 'ArrowDown': return stepRow(c, 1, rows);
    case 'ArrowLeft': return stepCol(c, -1, channels);
    case 'ArrowRight': return stepCol(c, 1, channels);
    case 'PageUp': return { ...c, row: Math.max(0, c.row - BAR_ROWS) };
    case 'PageDown': return { ...c, row: Math.min(rows - 1, c.row + BAR_ROWS) };
    case 'Home': return { ...c, row: 0 };
    case 'End': return { ...c, row: rows - 1 };
    default: return null;
  }
}
/** where the cursor is on screen, as the editor drew it */
let cursorAt: () => PopAt | null = () => null;
export const cursorPlace = (f: () => PopAt | null): void => { cursorAt = f; };
/** the instrument (or sample) a row has, or the last one before it, picked for the designer and the keys */
export function pickInstrument(ch: number, row: number): void {
  const st = trk(), at = placeIn(st.song, st.scene, ch, row);
  if (!at) return;
  const { rows } = st.song.patterns[at.pattern];
  let i = at.row;
  while (i > 0 && !rows[i].ins) i--;
  const ins = rows[i].ins;
  if (!ins) return;
  if (ch === trkChannels(st.song) - 1) { if (ins <= st.song.samples.length) st.set({ sample: ins, shows: 'sample' }); } else if (ins <= st.song.instruments.length) st.set({ ins, shows: 'instrument' });
}

// ---- a command in plain words ---------------------------------------------------------------------------------------
/** A value in a command's argument: a slider's (`bits` has none), or buttons that are on or off. */
export interface CmdPart { label: string; title: string; min: number; max: number; get: (arg: number) => number; put: (arg: number, v: number) => number; say: (v: number, s: TrkSong) => string; bits?: readonly { bit: number; label: string; title: string }[] }
const whole = { get: (a: number) => a, put: (_: number, v: number) => v };
const high = { min: 0, max: 15, get: (a: number) => a >> 4, put: (a: number, v: number) => (a & 15) | (v << 4) };
const low = { min: 0, max: 15, get: (a: number) => a & 15, put: (a: number, v: number) => (a & 0xf0) | v };
/** a time as it is said: 24 ms, 2.4 s */
export const sayMs = (ms: number): string => (ms < 1000 ? `${Math.round(ms)} ms` : `${Number((ms / 1000).toFixed(1))} s`);
const frames = (v: number) => `${v} ${v === 1 ? 'frame' : 'frames'}`;
const percent = (v: number) => `${Math.round(v * 100)}%`;
export const CMD_PARTS: Readonly<Record<number, readonly CmdPart[]>> = {
  [CMD.up]: [{ ...whole, label: 'Speed', title: 'How fast the pitch rises', min: 1, max: 255, say: v => `speed ${v}` }],
  [CMD.down]: [{ ...whole, label: 'Speed', title: 'How fast the pitch falls', min: 1, max: 255, say: v => `speed ${v}` }],
  [CMD.glide]: [{ ...whole, label: 'Speed', title: 'How fast the new note is reached; at the left end at once', min: 0, max: 255, say: v => (v ? `speed ${v}` : 'at once') }],
  [CMD.vibrato]: [
    { ...high, label: 'Swing', title: 'Frames the pitch swings each way: few is a fast vibrato, 0 none', say: v => (v ? `${frames(v)} each way` : 'none') },
    { ...low, label: 'Depth', title: 'How far the pitch swings', say: v => `depth ${v}` },
  ],
  [CMD.ad]: [
    { ...high, label: 'Attack', title: 'The time the sound takes to rise', say: v => `attack ${sayMs(TRK_ATTACK_MS[v])}` },
    { ...low, label: 'Decay', title: 'The time it takes to fall to the level it is held at', say: v => `decay ${sayMs(TRK_DECAY_MS[v])}` },
  ],
  [CMD.sr]: [
    { ...high, label: 'Sustain', title: 'The level the sound is held at', say: v => `held at ${percent(v / 15)}` },
    { ...low, label: 'Release', title: 'The time it takes to die away when the note is let go', say: v => `release ${sayMs(TRK_DECAY_MS[v])}` },
  ],
  [CMD.wave]: [{
    ...whole, label: 'Waveform', title: 'The waveforms that sound', min: 0, max: 255,
    say: v => [[WAVE.tri, 'triangle'], [WAVE.saw, 'saw'], [WAVE.pulse, 'pulse'], [WAVE.noise, 'noise'], [WAVE.ring, 'ring'], [WAVE.sync, 'sync']].filter(([b]) => v & (b as number)).map(x => x[1]).join(' + ') || 'silent',
    bits: [
      { bit: WAVE.tri, label: 'Triangle', title: 'Triangle: soft, like a flute' }, { bit: WAVE.saw, label: 'Saw', title: 'Saw: bright, like strings and brass' },
      { bit: WAVE.pulse, label: 'Pulse', title: 'Pulse: hollow, with the pulse width' }, { bit: WAVE.noise, label: 'Noise', title: 'Noise: drums and hats' },
      { bit: WAVE.ring, label: 'Ring', title: 'Ring modulation with the voice before: bells (with the triangle)' }, { bit: WAVE.sync, label: 'Sync', title: 'Hard sync to the voice before: sharp and biting' },
    ],
  }],
  [CMD.pulse]: [{ ...whole, label: 'Width', title: 'The pulse\'s width: in the middle a square', min: 0, max: 255, say: v => `${percent(v / 256)} wide` }],
  [CMD.cutoff]: [{ ...whole, label: 'Cutoff', title: 'Where the filter cuts: to the left dark, to the right bright', min: 0, max: 255, say: v => percent(v / 255) }],
  [CMD.filter]: [
    { ...high, label: 'Resonance', title: 'How much the filter rings at its cutoff', say: v => `resonance ${v}` },
    {
      label: 'Lets through', title: 'What the filter lets through; none: the voice goes past the filter', min: 0, max: 7, get: a => a & 7, put: (a, v) => (a & 0xf0) | v,
      say: v => [[1, 'low'], [2, 'band'], [4, 'high']].filter(([b]) => v & (b as number)).map(x => x[1]).join(' + ') || 'past the filter',
      bits: [{ bit: 1, label: 'Low', title: 'Low pass: the bass is let through' }, { bit: 2, label: 'Band', title: 'Band pass: what is round the cutoff is let through' }, { bit: 4, label: 'High', title: 'High pass: the treble is let through' }],
    },
  ],
  [CMD.volume]: [{ ...whole, label: 'Volume', title: 'The volume of the whole SID', min: 0, max: 15, say: v => `${v} of 15` }],
  [CMD.late]: [{ ...whole, label: 'Late by', title: 'Frames into the row the note starts: an echo, a note behind the beat. Two frames before the next row at the latest', min: 0, max: LATE_MAX, say: sayLate }],
  [CMD.cut]: [{ ...whole, label: 'After', title: 'Frames until the note is let go', min: 0, max: 64, say: (v, s) => (v ? `after ${frames(v)}, ${sayMs(v * 1000 * trkFrame(s) / trkClock(s))}` : 'at once') }],
  [CMD.speed]: [{ ...whole, label: 'Frames a row', title: 'Frames each row lasts: fewer is faster', min: SPEED_MIN, max: SPEED_MAX, say: (v, s) => `${frames(v)} a row, ${Math.round(trkBpm({ ...s, speed: [v, v] }))} beats a minute` }],
};
/** how late a note is: no later than the row lets it be (a command may make the row another length: then it can be more) */
function sayLate(v: number, s: TrkSong): string {
  const most = Math.max(...s.speed) - RESTART_FRAMES;
  if (!v) return 'on the row';
  return v > most ? `as late as the row lets it be: ${frames(most)} at the song's speed` : `${frames(v)} late, ${sayMs(v * 1000 * trkFrame(s) / trkClock(s))}`;
}
/** the list a command is chosen from */
export const CMD_GROUPS: readonly { name: string; cmds: readonly number[] }[] = [
  { name: 'Pitch', cmds: [CMD.up, CMD.down, CMD.glide, CMD.vibrato] }, { name: 'Sound', cmds: [CMD.wave, CMD.pulse, CMD.ad, CMD.sr, CMD.late, CMD.cut] },
  { name: 'Filter', cmds: [CMD.cutoff, CMD.filter] }, { name: 'The whole song', cmds: [CMD.volume, CMD.speed] },
];
/** what each command does, in a line of the list it is chosen from */
export const CMD_WORDS: Readonly<Record<number, string>> = {
  [CMD.up]: 'The pitch rises through this row', [CMD.down]: 'The pitch falls through this row', [CMD.glide]: 'From the note that sounds to this one', [CMD.vibrato]: 'The pitch swings until the next note',
  [CMD.wave]: 'Another waveform until the next note', [CMD.pulse]: 'The pulse held at one width', [CMD.ad]: 'How the sound rises and falls', [CMD.sr]: 'How loud it is held, how it dies away', [CMD.cut]: 'The note let go after a while', [CMD.late]: 'The note starts a little after its row',
  [CMD.cutoff]: 'The filter held dark or bright', [CMD.filter]: 'What the filter lets through', [CMD.volume]: 'How loud the whole SID is', [CMD.speed]: 'How fast the rows go from here',
};
export const cmdOf = (cmd: number) => TRK_COMMANDS.find(c => c.cmd === cmd);
/** a command's values in words: `3 frames each way, depth 4` */
export const sayArg = (cmd: number, arg: number, s: TrkSong): string => (CMD_PARTS[cmd] ?? []).map(p => p.say(p.get(arg), s)).join(', ');

// ---- the pictures ---------------------------------------------------------------------------------------------------
/** a note of a picture: the row it begins at, how many it lasts, and its height (its pitch, or a sample's number) */
export interface PicNote { row: number; rows: number; v: number }
/** the notes of a pattern, each until the next one or until it is let go */
export function picNotes(rows: readonly TrkRow[], samples = false): PicNote[] {
  const out: PicNote[] = [];
  let ins = 0, open: PicNote | null = null;
  rows.forEach((r, i) => {
    if (r.ins) ins = r.ins;
    if (!r.note) return;
    if (open) open.rows = i - open.row;
    open = null;
    if (r.note <= NOTE_MAX) out.push(open = { row: i, rows: rows.length - i, v: samples ? ins : r.note });
  });
  return out;
}
/** the lowest and highest of a picture, with room about them so that two notes a semitone apart are not far apart */
export function picSpan(notes: readonly PicNote[], least: number): { lo: number; hi: number } {
  let lo = Infinity, hi = -Infinity;
  for (const n of notes) { if (n.v < lo) lo = n.v; if (n.v > hi) hi = n.v; }
  if (lo > hi) return { lo: 0, hi: least };
  const more = Math.max(0, least - (hi - lo)) / 2;
  return { lo: lo - more, hi: hi + more };
}
export interface NotePicture { d: string; rows: number; empty: boolean }
export const PIC_H = 20;
const pictures = new WeakMap<readonly TrkRow[], [NotePicture | null, NotePicture | null]>();
/** A pattern's notes as a path, a unit a row across and PIC_H high: the picture it is known by in the arrangement. */
export function notePicture(rows: readonly TrkRow[], samples = false): NotePicture {
  let had = pictures.get(rows);
  if (!had) pictures.set(rows, had = [null, null]);
  const k = samples ? 1 : 0;
  if (had[k]) return had[k]!;
  const notes = picNotes(rows, samples), { lo, hi } = picSpan(notes, samples ? 3 : 14), h = samples ? 3.4 : 2.8, up = (PIC_H - h) / (hi - lo || 1);
  // (a note's end a little short, so that the same note twice is seen as two)
  const d = notes.map(n => `M${n.row} ${(PIC_H - h - (n.v - lo) * up).toFixed(1)}h${Math.max(0.6, Math.min(n.rows, samples ? 2 : 16) - 0.4).toFixed(1)}v${h}H${n.row}z`).join('');
  return had[k] = { d, rows: rows.length, empty: !notes.length };
}

// ---- where the song is ----------------------------------------------------------------------------------------------
/** a scene of the song and a row of it */
export interface SongPlace { scene: number; row: number }
/** The row that sounds, from what the worker tells, which is the row that is read next: it is read two frames before
 *  the one that sounds is over. `last`: the place the time before, which tells the scene that was left from the one
 *  before it when a scene has just begun. What the worker tells is a little old: a place the song does not have any more
 *  (scenes deleted, another song opened) is none, and a row past the end of a scene made shorter is its last. */
export function soundingAt(now: Parameters<typeof soundsAt>[0], song: Parameters<typeof soundsAt>[1], last: SongPlace | null): SongPlace | null {
  if (!song.scenes[now.scene]) return null;
  const at = soundsAt(now, song, last && song.scenes[last.scene] ? last : null);
  return at && { scene: at.scene, row: Math.min(at.row, song.scenes[at.scene].rows - 1) };
}
/** Where the song is, step by step (null: nothing of the arrangement sounds). Played from another place while it plays, it
 *  has nothing before that: the scene before the one it begins in has not sounded. */
export function songPlaces(): (now: TrkNow, song: TrkSong) => SongPlace | null {
  let last: SongPlace | null = null, seconds = 0;
  return (now, song) => {
    if (now.seconds < seconds) last = null;
    seconds = now.seconds;
    return last = now.mode === 'song' ? soundingAt(now, song, last) : null;
  };
}
/** Edit and the piano roll go along with the song: the scene that sounds is the one that is shown, and with `line` the
 *  cursor is at the row that sounds. `draw` is told of each step, with where the song is (null: nothing of the arrangement
 *  sounds) and the same again while the editor goes along with it. `again`: told once more, as something else is shown. */
export function alongSong(draw: (now: TrkNow, last: SongPlace | null, go: SongPlace | null) => void, line = true): { again: () => void; off: () => void } {
  let last: SongPlace | null = null;
  const place = songPlaces(), step = () => {
    const n = useTrkNow.getState(), st = trk();
    last = place(n, st.song);
    const go = last && following() ? last : null;
    if (go && go.scene !== st.scene) { st.set({ scene: go.scene, mark: null, cursor: { ...st.cursor, row: line ? go.row : Math.min(st.cursor.row, st.song.scenes[go.scene].rows - 1) } }); return; }
    if (go && line && go.row !== st.cursor.row) st.set({ cursor: { ...st.cursor, row: go.row } });
    draw(n, last, go);
  };
  step();
  return { again: step, off: useTrkNow.subscribe(step) };
}
function soundsAt(now: Pick<TrkNow, 'mode' | 'scene' | 'row' | 'count' | 'loop' | 'ended'> & Partial<Pick<TrkNow, 'sounds'>>, song: Pick<TrkSong, 'scenes' | 'loop'>, last: SongPlace | null): SongPlace | null {
  if (now.mode !== 'song') return null;
  const row = now.row - (now.count < 2 ? 2 : 1);
  // (a scene of one row that goes round: the row read next is always its first)
  if (song.scenes[now.scene]?.rows === 1 && !now.ended && (now.loop || (song.loop === now.scene && now.scene === song.scenes.length - 1))) return { scene: now.scene, row: 0 };
  // (the song is over once its last row is read: that one still sounds)
  if (now.ended) { const scene = song.scenes.length - 1; return !last ? null : now.row === 0 ? { scene, row: Math.max(0, song.scenes[scene].rows + row) } : now.count < 2 ? last : null; }
  // (a part of a scene that goes round: the row before the one that is read next is not the one that sounds)
  if (now.sounds !== undefined && now.sounds >= 0) return { scene: now.scene, row: now.sounds };
  if (row >= 0) return { scene: now.scene, row };
  const from = now.loop ? [now.scene] : [now.scene - 1, ...(song.loop === now.scene ? [song.scenes.length - 1] : [])].filter(i => i >= 0);
  if (!last || !from.length) return null;
  const scene = from.includes(last.scene) ? last.scene : last.scene === now.scene && now.loop ? now.scene : from[from.length - 1], rows = song.scenes[scene]?.rows ?? 0;
  return rows ? { scene, row: Math.max(0, rows + row) } : null;
}

// ---- the first minutes ----------------------------------------------------------------------------------------------
const quiet = new WeakMap<readonly TrkPattern[], boolean>();
/** no pattern of the song has a note in it: played there is nothing to hear */
export function isQuiet(s: Pick<TrkSong, 'patterns'>): boolean {
  let q = quiet.get(s.patterns);
  if (q === undefined) quiet.set(s.patterns, q = !s.patterns.some(p => p.rows.some(r => r.note > 0 && r.note <= NOTE_MAX)));
  return q;
}
/** A new song nothing has been done to yet, not even something that was undone: where to begin is said over it. (In a project
 *  it has a file from the start.) */
export const isUntouched = (st: Pick<TrackerState, 'song' | 'past' | 'future' | 'name' | 'dirty'>): boolean =>
  (!st.name || !!outsideSong()) && !st.dirty && !st.past.length && !st.future.length && isQuiet(st.song) && st.song.scenes.length === 1 && st.song.instruments.length === 1 && !st.song.samples.length && !st.song.title && !st.song.author;

// ---- the sound of a voice -------------------------------------------------------------------------------------------
/** the instrument (in the samples' channel the sample) a pattern has at a row: its own, or the last one before it, going round */
export function insAt(rows: readonly TrkRow[], row: number): number {
  for (let k = 0; k < rows.length; k++) { const { ins } = rows[(row - k + rows.length) % rows.length]; if (ins) return ins; }
  return 0;
}
/** What a channel sounds with, its number from 1 (0: nothing yet): what is heard there while something plays, and what
 *  its pattern has at the cursor while all is still. */
export function voiceSound(ch: number): number {
  const st = trk(), at = placeIn(st.song, st.scene, ch, st.cursor.row), n = (useTrkNow.getState().mode !== 'stop' && soundsNow()[ch]) || (at ? insAt(st.song.patterns[at.pattern].rows, at.row) : 0);
  return n <= (ch === trkChannels(st.song) - 1 ? st.song.samples.length : st.song.instruments.length) ? n : 0;
}
/** A channel picked by its head: the keys play it, and the sound it has is the one the designer shows. */
export function pickVoice(ch: number): void {
  const st = trk(), n = voiceSound(ch);
  goTo({ ...st.cursor, ch });
  if (n) st.set(ch === trkChannels(st.song) - 1 ? { sample: n, shows: 'sample' } : { ins: n, shows: 'instrument' });
}
/** the channel that is picked: the cursor's, and live the one of the pads' frame */
export const pickedVoice = (): number => { const { at } = useLive.getState(), st = trk(); return st.view === 'live' && at.ch >= 0 ? at.ch : st.cursor.ch; };
/** what a voice's pattern has: the one that plays there, or with all still the scene's */
const patternOf = (ch: number): TrkPattern | undefined => { const st = trk(), now = useTrkNow.getState(); return st.song.patterns[(now.mode === 'stop' ? st.song.scenes[st.scene].cells[ch]?.pattern : now.places[ch]?.pattern) ?? -1]; };
/**
 * With Follow on: the instrument the designer is to show for a voice, 0: the one it shows. A voice whose pattern changes
 * its sound every few rows, as drums do, does not turn the designer over with each of them: one that the pattern has
 * stays until another has sounded for a bar (`since`: how long the voice's sound has been the same, in ms).
 */
export function followSound(ch: number, shown: number, since: number): number {
  const { song } = trk(), n = ch < trkChannels(song) - 1 ? voiceSound(ch) : 0;
  if (!n || n === shown) return 0;
  const has = patternOf(ch)?.rows.some(r => r.ins === shown);
  return !has || (useTrkNow.getState().mode !== 'stop' && since > 60_000 / trkBpm(song) * song.bar / song.beat) ? n : 0;
}
/** an instrument picked by hand that the voice followed does not have: that one is to be shown, so Follow is over */
export const leavesVoice = (ch: number, ins: number): boolean => { const has = patternOf(ch)?.rows.filter(r => r.ins) ?? []; return has.length > 0 && !has.some(r => r.ins === ins) && voiceSound(ch) !== ins; };
