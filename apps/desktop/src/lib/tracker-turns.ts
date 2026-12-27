/* What is turned in SidTracker (spec 10.10): where the wheels and knobs of a MIDI device are, and the two wheels drawn
 * beside the piano, which are the same ones; each does what the user has set it to (lib/tracker-learn.ts). Some move a
 * part of the sound from where the song has it: the pitch, a vibrato, the pulse width, and the filter by a control that
 * goes back by itself. All of that is told to what plays as one whole (core's TrkTurned). The others put it where the
 * control is: the filter held, the volume, and the envelope of the instrument that is picked.
 *
 * What it does to the sound is written in the song as that plays, where the notes played by hand are: what is turned becomes
 * movements of the patterns (core's moves-record.ts, in the worker), and the song has them then. A knob, or a wheel that stays
 * where it is put, is let go of here when the hand is thought to be gone from it, or the recording is over: it would lie over
 * what was recorded. The envelope is the instrument's, and is written there at once; the volume is not the song's at all. */
import { create } from 'zustand';
import { CUTOFF_MAX, NOT_TURNED, trkHandHas, trkVoices, type TrkInstrument, type TrkMoveKind, type TrkTurned } from '@mimir/core';
import { edit, onLeft, setPref, trk, turn, turnedNow, TURNED, turnsWritten, useTracker } from '../store/tracker';
import { armedNow, onLetGo, onSeen, trackerIsSeen, writes } from './tracker-keys';
import { isTurned, movedBy, moves, pairOn, paired, pressPairs, springsBack, turnedTo, WHEELS, type TrkPair, type TurnDoes } from './tracker-learn';
import { holdRows, setStays, sweepIs, sweepOff, sweepTo, useLive, voicesFiltered } from './tracker-perform';

/** `at`: where the controls are that were moved, 0-1 from the foot up, the pitch wheel -1 to 1 (left out: where they rest);
 *  `pressed`: the one the mouse has hold of (PAD: the filter's) */
export const useTurns = create<{ at: Readonly<Record<string, number>>; pressed: string | null }>(() => ({ at: {}, pressed: null }));
export const PAD = 'pad';
export const pressed = (on: string | null): void => { if (useTurns.getState().pressed !== on) useTurns.setState({ pressed: on }); };
/** The filter's surface is let go of: the song has its own again, if it is not to stay. */
export function padUp(): void { if (useTurns.getState().pressed === PAD) pressed(null); sweepOff(); }
/** What is played by hand in the live view is not seen any more, though the button can be down: nobody says that it was let go. */
export function performGone(): void { holdRows(0); padUp(); }
const whereNow = () => useTurns.getState().at;
/** only those of the controls stay where they are for which `f` says so */
function keep(f: (on: string) => boolean): void {
  const was = Object.entries(whereNow()), left = was.filter(([on]) => f(on));
  if (left.length !== was.length) useTurns.setState({ at: Object.fromEntries(left) });
  tell();
}

/** what is turned from where the song has it told to what plays, when it is another than before */
function tell(): void {
  const { pairs, turnWho, song } = trk(), m = movedBy(pairs, whereNow()), was = turnedNow();
  let now: Readonly<TrkTurned> = NOT_TURNED;
  if (Object.values(m).some(v => v)) now = {
    bend: m.bend ?? 0, vibrato: (m.vibrato ?? 0) / 100, pulse: Math.round((m.pulse ?? 0) * 40.96), cutoff: Math.round((m.cutoff ?? 0) / 100 * CUTOFF_MAX), resonance: Math.round((m.resonance ?? 0) * 0.15),
    who: turnWho === 'mine' ? 0 : ((1 << trkVoices(song)) - 1) & (turnWho === 'all' ? -1 : armedNow()), mode: useLive.getState().mode, voices: voicesFiltered(),
  };
  if ((Object.keys(now) as (keyof TrkTurned)[]).some(k => now[k] !== was[k])) turn(now);
}
useTracker.subscribe((s, was) => {
  // (another song: the hand has nothing of it yet)
  if (s.song !== was.song && !s.past.length && !s.future.length) keep(() => false);
  else if (s.pairs !== was.pairs || s.turnWho !== was.turnWho || s.armed !== was.armed || s.cursor.ch !== was.cursor.ch || s.song.sids !== was.song.sids) tell();
});
useLive.subscribe((l, was) => { if (l.mode !== was.mode || l.voices !== was.voices) tell(); });

/** the filter is held by a control: it was put there, not moved from where the song has it */
const holdsFilter = (p: TrkPair | null): boolean => !!p && (p.does === 'cutoff' || p.does === 'resonance') && !moves(p.on, p.does);
/** what goes back by itself is back */
export const springBack = (): void => keep(on => !springsBack(on));
/** what the knobs and the modulation wheel have turned from where the song has it is there again */
export const knobsBack = (): void => keep(on => { const p = pairOn(trk().pairs, on); return springsBack(on) || !p || !moves(on, p.does); });
// (the filter that a wheel held is let go with the rest, unless it is to stay: the wheel drawn is back then too)
onLetGo(also => keep(on => !also && !springsBack(on) && (useLive.getState().stays || !holdsFilter(pairOn(trk().pairs, on)))));

// ---- written in the song ----------------------------------------------------------------------------------------------
/** The things that are turned by what stays where it is left, and the mouse has not hold of: nobody says as the hand leaves
 *  them. */
function staying(): TrkMoveKind[] {
  const { pairs } = trk(), { at, pressed: held } = useTurns.getState(), l = useLive.getState(), out = new Map<TrkMoveKind, boolean>();
  const by = (k: TrkMoveKind, stays: boolean): void => { out.set(k, (out.get(k) ?? true) && stays); };
  if (held === PAD) by('filter', false); else if (l.sweeping && l.stays) by('filter', true);
  for (const [on, x] of Object.entries(at)) {
    const p = pairOn(pairs, on);
    if (holdsFilter(p)) { if (l.sweeping) by('filter', on !== held); }
    else if (p && isTurned(p.does) && moves(on, p.does) && turnedTo(p, x)) by(p.does as TrkMoveKind, on !== held && !springsBack(on));
  }
  return [...out].flatMap(([k, stays]) => (stays ? [k] : []));
}
/** the first voice the keys play: its pattern has the filter */
const played = (): number => { const all = armedNow(); return all ? 31 - Math.clz32(all & -all) : 0; };
const tellWritten = (): void => turnsWritten({ on: writes(), ch: played(), stays: staying() });
onSeen(tellWritten);
useTurns.subscribe(tellWritten);
useLive.subscribe((l, was) => { if (l.sweeping !== was.sweeping || l.stays !== was.stays) tellWritten(); });
useTracker.subscribe((s, was) => { if (s.view !== was.view || s.record !== was.record || s.overdub !== was.overdub || s.armed !== was.armed || s.cursor.ch !== was.cursor.ch || s.pairs !== was.pairs || s.song.sids !== was.song.sids) tellWritten(); });
onLeft((kind, was) => {
  // (it was turned further meanwhile: the hand has it still)
  if (trkHandHas(kind, turnedNow(), sweepIs()) !== was) return;
  if (kind === 'filter') { keep(on => !holdsFilter(pairOn(trk().pairs, on))); sweepOff(true); }
  else keep(on => { const p = pairOn(trk().pairs, on); return p?.does !== kind || !moves(on, kind); });
});

/** the envelope of the instrument that is picked, a sixteenth at a time: what is turned in one go is one step to undo */
const PARTS = { attack: ['ad', 4, 'Attack'], decay: ['ad', 0, 'Decay'], sustain: ['sr', 4, 'Sustain'], release: ['sr', 0, 'Release'] } as const;
function envelope(does: keyof typeof PARTS, v: number): void {
  const [key, up, what] = PARTS[does], { ins } = trk();
  // (a song that is not seen is not changed)
  if (!trackerIsSeen()) return;
  edit(what, s => {
    const i: TrkInstrument | undefined = s.instruments[ins - 1], n = i && ((i[key] & ~(15 << up)) | (v << up));
    return !i || n === i[key] ? s : { ...s, instruments: s.instruments.map((x, k) => (k === ins - 1 ? { ...x, [key]: n } : x)) };
  }, `ins${ins}:${does}${TURNED}`);
}

/** A wheel or a knob is at `x` now (0-1 from its foot up, the pitch wheel -1 to 1), and what it is set to do is done. */
export function turnControl(on: string, x: number): void {
  const p = pairOn(trk().pairs, on), does = p?.does ?? '';
  useTurns.setState({ at: { ...whereNow(), [on]: x } });
  if (!p || !isTurned(does)) return;
  if (moves(on, does)) { tell(); return; }
  const v = turnedTo(p, x) / 100;
  if (does === 'cutoff') {
    // (the modulation wheel all the way back lets the filter go; a knob has no such place, and what it does stays)
    if (on !== 'w|mod') { setStays(true); sweepTo(v); } else if (x) sweepTo(v); else sweepOff(true);
  } else if (does === 'resonance') {
    // (with the filter let go it is only set, for when it is taken)
    if (useLive.getState().sweeping) sweepTo(useLive.getState().x, v); else useLive.setState({ y: v });
  } else if (does === 'volume') { const n = Math.round(v * 100); if (n !== trk().volume) setPref('volume', n); }
  else if (does === 'attack' || does === 'decay' || does === 'sustain' || does === 'release') envelope(does, Math.round(v * 15));
}

// ---- what they do, set by hand ----------------------------------------------------------------------------------------
export const setPairs = (pairs: readonly TrkPair[]): void => setPref('pairs', [...pairs]);
/** What a control turns from now on (`none`: nothing). What it did before is let go, and what it is to do begins as it is
 *  moved the next time, but for a wheel that is held away from where it rests. */
export function setTurn(on: string, does: TurnDoes | 'none'): void {
  const { pairs } = trk(), was = pairOn(pairs, on), moved = whereNow()[on] !== undefined;
  if (was?.does === does) return;
  if (moved && holdsFilter(was)) sweepOff(true);
  if (!springsBack(on)) keep(x => x !== on);
  setPairs(does === 'none' && !WHEELS.some(w => w.on === on) ? pairs.filter(p => p.on !== on) : paired(pairs, on, does));
}
/** how far it is turned: the value all the way down and all the way up */
export function setEnds(on: string, from: number, to: number): void {
  const { pairs } = trk(), was = pairOn(pairs, on);
  if (!was || !isTurned(was.does) || (was.from === from && was.to === to)) return;
  const p = { ...was, from, to };
  setPairs(pairs.some(x => x.on === on) ? pairs.map(x => (x.on === on ? p : x)) : [...pairs, p]);
}
/** the wheels as they are at first, and the knobs with nothing to do; the pads and keys keep what they were taught */
export function turnsAtFirst(): void {
  // (a filter that was put there on the screen stays: no control holds it)
  const { pairs } = trk(), held = Object.keys(whereNow()).some(on => holdsFilter(pairOn(pairs, on)));
  keep(() => false); if (held) sweepOff(true);
  setPairs(pressPairs(pairs)); setPref('turnWho', 'mine');
}
