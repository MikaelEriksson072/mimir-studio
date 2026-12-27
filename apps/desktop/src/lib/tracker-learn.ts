/* What the wheels, knobs, pads and keys of a MIDI device do in SidTracker (spec 10.10): pairs of a control and the thing it
 * does. What is pressed starts a clip or a scene, mutes a voice and so on; the user teaches it by pressing it. What is
 * turned moves a part of the sound between two ends that are the user's to set (TURNS, endsOf, turnedTo): the notes are
 * bent, the filter is opened, the attack is made longer. The wheels are the same whichever device they are on, and do
 * something from the start. A control does one thing. Pure: lib/tracker-midi.ts hears them, lib/tracker-turns.ts does
 * what is turned. */
import { noteName, TRK_ATTACK_MS, TRK_DECAY_MS } from '@mimir/core';
import { timeText } from './tracker-draw';
import { trkChannelName } from './tracker-ui';

/** `on`: the control, as controlOf has it, or one of WHEELS; `does`: the thing: pad:<channel>:<scene>, scene:<n>,
 *  mute:<channel>, hold:<rows>, play, stop, tap, record, or one of TURNS; `from`, `to`: what is turned, with the control all
 *  the way down and all the way up (left out: as endsOf has it) */
export interface TrkPair { on: string; does: string; from?: number; to?: number }
export const HOLDS = [1, 2, 4, 8] as const;
/** The voices the pitch, the vibrato and the pulse width are turned on: those that play a note by hand, those the keys play
 *  whatever sounds on them, or all. */
export const TURN_WHO = ['mine', 'keys', 'all'] as const;
export type TurnWho = (typeof TURN_WHO)[number];

// ---- what is turned -------------------------------------------------------------------------------------------------
/** The wheels: `rest`: the pitch wheel goes back to its middle by itself, and a key that is pressed harder to its foot; the
 *  modulation wheel stays where it is put, but nothing is to be moved with it at its foot, where it is as a rule. */
export const WHEELS = [
  { on: 'w|pitch', name: 'Pitch wheel', does: 'bend' }, { on: 'w|mod', name: 'Modulation wheel', does: 'cutoff' }, { on: 'w|touch', name: 'Aftertouch', does: 'none' },
] as const;
export type TrkWheel = (typeof WHEELS)[number]['on'];
/** the pitch wheel is the only control whose middle is where it is left alone: it is at -1 to 1, the others at 0-1 */
export const hasMiddle = (on: string): boolean => on === 'w|pitch';
/** it goes back by itself when it is let go */
export const springsBack = (on: string): boolean => on === 'w|pitch' || on === 'w|touch';
const wheelOf = (on: string) => WHEELS.find(w => w.on === on);

/** What can be turned. `move`: it is moved from where the song has it, and is there with 0; the others are put where the
 *  control is. `least`, `most`: how far its ends can be drawn. */
export const TURNS = [
  { does: 'bend', name: 'Pitch bend', what: 'bends the notes', unit: 'semitones', least: -24, most: 24, move: true },
  { does: 'vibrato', name: 'Vibrato', what: 'puts a vibrato on the notes, so many hundredths of a semitone each way', unit: 'cents', least: 0, most: 200, move: true },
  { does: 'pulse', name: 'Pulse width', what: 'makes the pulse wider or narrower than the instrument has it', unit: '%', least: -50, most: 50, move: true },
  { does: 'cutoff', name: 'Filter cutoff', what: 'opens and closes the filter', unit: '%', least: 0, most: 100, move: false },
  { does: 'resonance', name: 'Filter resonance', what: 'the peak at the filter\'s cutoff', unit: '%', least: 0, most: 100, move: false },
  { does: 'volume', name: 'Volume', what: 'how loud the tracker is', unit: '%', least: 0, most: 100, move: false },
  { does: 'attack', name: 'Attack', what: 'the attack of the instrument that is picked', unit: '%', least: 0, most: 100, move: false },
  { does: 'decay', name: 'Decay', what: 'the decay of the instrument that is picked', unit: '%', least: 0, most: 100, move: false },
  { does: 'sustain', name: 'Sustain', what: 'the sustain of the instrument that is picked', unit: '%', least: 0, most: 100, move: false },
  { does: 'release', name: 'Release', what: 'the release of the instrument that is picked', unit: '%', least: 0, most: 100, move: false },
] as const;
export type TurnDoes = (typeof TURNS)[number]['does'];
const turnOf = (does: string) => TURNS.find(t => t.does === does);
/** what is turned, not pressed */
export const isTurned = (does: string): does is TurnDoes => !!turnOf(does);
/** Whether a control moves the thing from where the song has it. One that goes back by itself always does: with it let go
 *  the song has its own again. */
export const moves = (on: string, does: string): boolean => !!turnOf(does)?.move || (springsBack(on) && (does === 'cutoff' || does === 'resonance'));
/** the things a control can turn: one that goes back by itself only those that can be moved from where they are */
export const turnsFor = (on: string): readonly TurnDoes[] => TURNS.filter(t => !springsBack(on) || moves(on, t.does)).map(t => t.does);

/** How far apart the ends of a thing can be on a control, and what they are at first. `one`: only the upper end can be set,
 *  as nothing is moved at the lower one: the control is there when it is left alone (`from` is 0), and for a vibrato the
 *  pitch wheel gives as much down as up. */
export interface TurnEnds { least: number; most: number; from: number; to: number; one: boolean }
export function endsOf(on: string, does: TurnDoes): TurnEnds {
  const t = turnOf(does)!, move = moves(on, does), middle = hasMiddle(on), least = move && !t.move ? -t.most : t.least, one = move && !!wheelOf(on) && (!middle || does === 'vibrato');
  // (a sound that is past the filter has it wide open: what is pressed harder closes it at first, so that it is heard)
  const to = does === 'bend' ? 2 : does === 'vibrato' ? 50 : does === 'pulse' ? 40 : one ? -60 : t.most;
  return { least, most: t.most, from: one ? 0 : does === 'vibrato' ? 0 : move ? -to : t.least, to, one };
}
/** the ends a pair has: as they were set, or as they are at first */
export function endsIn(p: TrkPair): TurnEnds {
  const e = endsOf(p.on, p.does as TurnDoes);
  return { ...e, from: e.one ? 0 : p.from ?? e.from, to: p.to ?? e.to };
}
// (the small bends and vibratos, which are used the most, have more room on the line than the large ones)
const eased = (does: string): boolean => does === 'bend' || does === 'vibrato';
/** where a value is on the line its ends are drawn on, 0-1 (`placeOf`), and the value at a place of it (`valueAt`) */
export function placeOf(does: TurnDoes, e: Pick<TurnEnds, 'least' | 'most'>, v: number): number {
  if (!eased(does)) return (v - e.least) / (e.most - e.least);
  const u = Math.sign(v) * Math.sqrt(Math.abs(v) / e.most);
  return e.least < 0 ? (u + 1) / 2 : u;
}
export function valueAt(does: TurnDoes, e: Pick<TurnEnds, 'least' | 'most'>, at: number): number {
  const x = Math.max(0, Math.min(1, at));
  if (!eased(does)) return e.least + x * (e.most - e.least);
  const u = e.least < 0 ? x * 2 - 1 : x;
  return Math.sign(u) * u * u * e.most;
}
/** What a control gives where it is: `x` 0-1 from its foot up, and -1 to 1 for the pitch wheel, whose middle is 0. */
export function turnedTo(p: TrkPair, x: number): number {
  const { from, to, one } = endsIn(p);
  if (hasMiddle(p.on)) return x < 0 ? (one ? to : from) * -x || 0 : to * x || 0;
  const v = from + (to - from) * x;
  // (a knob has 128 places and none in its middle: the nearest one to where the song has it is there)
  return moves(p.on, p.does) && Math.abs(v) <= Math.abs(to - from) / 127 * 0.51 ? 0 : v;
}
/** where a knob is, 0-1, of the 0-127 it sends: 64 is its middle */
export const knobAt = (v: number): number => (v <= 64 ? v / 128 : 0.5 + (v - 64) / 126);

const signed = (v: number): string => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');
/** the value of a thing in words, short, as it is beside its end; `on`: the control, as what one moves another sets */
export function turnText(on: string, does: TurnDoes, v: number): string {
  const n = Math.round(v), of15 = Math.round(Math.max(0, Math.min(100, v)) * 0.15);
  switch (does) {
    case 'bend': return `${signed(n)} ${Math.abs(n) === 1 ? 'semitone' : 'semitones'}`;
    case 'vibrato': return `${n} ${n === 1 ? 'cent' : 'cents'}`;
    case 'attack': return timeText(TRK_ATTACK_MS[of15]);
    case 'decay': case 'release': return timeText(TRK_DECAY_MS[of15]);
    default: return `${moves(on, does) ? signed(n) : n} %`;
  }
}

// ---- the pairs ------------------------------------------------------------------------------------------------------
const PRESSED = /^(pad:[0-6]:\d{1,3}|scene:\d{1,3}|mute:[0-6]|hold:[1248]|play|stop|tap|record)$/, CONTROL = /^[nc]\|\d{1,2}\|\d{1,3}\|/;
const MOST = 300;

/** a control by its device's name (a device has another id each time it is plugged in): a key or a controller of a MIDI channel */
export const controlOf = (device: string, kind: 'n' | 'c', channel: number, number: number): string => `${kind}|${channel}|${number}|${device}`;
export function controlParts(on: string): { kind: 'n' | 'c'; channel: number; number: number; device: string } {
  const [kind, channel, number, ...device] = on.split('|');
  return { kind: kind === 'c' ? 'c' : 'n', channel: Number(channel), number: Number(number), device: device.join('|') };
}
/** what a control is called, short: C-3, CC 20, or Pitch wheel */
export const controlName = (on: string): string => { const c = controlParts(on); return wheelOf(on)?.name ?? (c.kind === 'c' ? `CC ${c.number}` : c.number >= 12 && c.number < 108 ? noteName(c.number - 11) : `Note ${c.number}`); };
/** and all of it, for its tooltip */
export const controlWords = (on: string): string => { const c = controlParts(on); return wheelOf(on) ? `${wheelOf(on)!.name}, of any MIDI device` : `${c.kind === 'c' ? 'controller' : 'note'} ${c.number}, MIDI channel ${c.channel + 1}, ${c.device}`; };
/** whether a control can do a thing: a wheel is never pressed, and a key is not turned */
const fits = (on: string, does: string): boolean => (wheelOf(on) ? does === 'none' || turnsFor(on).some(t => t === does) : CONTROL.test(on) && (PRESSED.test(does) || (on[0] === 'c' && isTurned(does))));
/** the pairs as they were kept, what is none left out */
export function tidyPairs(v: unknown): TrkPair[] {
  let out: TrkPair[] = [];
  for (const x of (Array.isArray(v) ? v : []) as Partial<TrkPair>[]) if (x && typeof x.on === 'string' && typeof x.does === 'string' && x.on.length < 300 && fits(x.on, x.does)) {
    const e = isTurned(x.does) ? endsOf(x.on, x.does) : null, end = (n: unknown) => (e && typeof n === 'number' && Number.isFinite(n) ? Math.max(e.least, Math.min(e.most, Math.round(n))) : undefined);
    out = paired(out, x.on, x.does, e?.one ? undefined : end(x.from), end(x.to));
  }
  return out.slice(0, MOST);
}
/** A pair made: the control does nothing else any more. A thing that is pressed is done by nothing else either; what is
 *  turned can be so by several controls. */
export const paired = (all: readonly TrkPair[], on: string, does: string, from?: number, to?: number): TrkPair[] => [...all.filter(p => p.on !== on && (isTurned(does) || does === 'none' || p.does !== does)), { on, does, ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) }];
export const doneBy = (all: readonly TrkPair[], does: string): string | null => all.find(p => p.does === does)?.on ?? null;
/** what a control does (null: nothing it was taught): a wheel does something from the start */
export function pairOn(all: readonly TrkPair[], on: string): TrkPair | null {
  const w = wheelOf(on);
  return all.find(p => p.on === on) ?? (w ? AT_FIRST[w.on] : null);
}
// (the same object each time, as what is drawn by it is drawn anew for another one)
const AT_FIRST = Object.fromEntries(WHEELS.map(w => [w.on, { on: w.on, does: w.does }])) as Record<TrkWheel, TrkPair>;
/** the controls that are listed as what is turned: the wheels, then the knobs in the order they were taught */
export const turnPairs = (all: readonly TrkPair[]): TrkPair[] => [...WHEELS.map(w => pairOn(all, w.on)!), ...all.filter(p => isTurned(p.does) && !wheelOf(p.on))];
/** What the controls move from where the song has it, by where they are (`at`, as tracker-turns.ts has it): what several of
 *  them do is added up. `knobs`: only by those that are no wheels. */
export function movedBy(all: readonly TrkPair[], at: Readonly<Record<string, number>>, knobs = false): Partial<Record<TurnDoes, number>> {
  const out: Partial<Record<TurnDoes, number>> = {};
  for (const [on, x] of Object.entries(at)) {
    const p = pairOn(all, on), v = p && isTurned(p.does) && moves(on, p.does) && !(knobs && wheelOf(on)) ? turnedTo(p, x) : 0;
    if (v) out[p!.does as TurnDoes] = (out[p!.does as TurnDoes] ?? 0) + v;
  }
  return out;
}
/** the pairs of what is pressed */
export const pressPairs = (all: readonly TrkPair[]): TrkPair[] => all.filter(p => PRESSED.test(p.does));

/** the thing in words (`channels`: how many the song has) */
export function thingName(does: string, channels: number): string {
  const [what, a, b] = does.split(':'), n = Number(a), ch = () => (n < channels ? trkChannelName(n, channels) : `Channel ${n + 1}`);
  switch (what) {
    case 'pad': return `${ch()}, scene ${Number(b) + 1}`;
    case 'scene': return `Scene ${n + 1}`;
    case 'mute': return `Mute ${ch().toLowerCase()}`;
    case 'hold': return `Hold ${n} ${n === 1 ? 'row' : 'rows'}`;
    case 'play': return 'Play and stop';
    case 'stop': return 'Stop all';
    case 'tap': return 'Tap the tempo';
    case 'record': return 'Record the set';
    default: return turnOf(what)?.name ?? 'Nothing';
  }
}
/** the order they are listed in */
const ORDER = ['pad', 'scene', 'mute', 'play', 'stop', 'tap', 'record', 'hold'];
export const listedPairs = (all: readonly TrkPair[]): TrkPair[] => {
  const key = (p: TrkPair) => { const [what, a = 0, b = 0] = p.does.split(':'); return ORDER.indexOf(what) * 1e6 + (what === 'pad' ? Number(b) * 10 + Number(a) : Number(a)); };
  return pressPairs(all).sort((x, y) => key(x) - key(y));
};
/** The thing that is taught after this one, so that a row of pads is taught by pressing them in turn: the next pad (after
 *  the last of a scene the first of the next scene), scene, mute or hold; null: there is none. */
export function nextThing(does: string, channels: number, scenes: number): string | null {
  const [what, a, b] = does.split(':'), n = Number(a), s = Number(b);
  if (what === 'pad') return n + 1 < channels ? `pad:${n + 1}:${s}` : s + 1 < scenes ? `pad:0:${s + 1}` : null;
  if (what === 'scene') return n + 1 < scenes ? `scene:${n + 1}` : null;
  if (what === 'mute') return n + 1 < channels ? `mute:${n + 1}` : null;
  if (what === 'hold') return n < 8 ? `hold:${n * 2}` : null;
  return null;
}
