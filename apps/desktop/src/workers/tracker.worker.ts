/* The worker SidTracker plays in (spec 10.10, lib/tracker-audio.ts): core's TrkPlayer off the UI thread. The sound
 * output's worklet (sid-out.worklet.js, the SID player's) asks it for samples over a port of their own, so the sound
 * output's clock paces the song; what is played, launched and turned by hand comes from the window as it is done, and
 * is heard with the next frame that is made. The window is told where the song is some sixty times a second. What is
 * turned while the song plays is made into movements of its patterns here, and told to the window, which has the song. A set
 * that is recorded is kept here as it is played, the rows and the sound, and handed to the window some at a time. */
import { newInstrument, NOTE_OFF, patternNow, RESTART_FRAMES, ROW_PARTS, trkClock, trkHandHas, trkIsFilterMove, TrkMoveRecorder, trkPatched, TrkPlayer, type TrkCell, type TrkHand, type TrkInstrument, type TrkMode, type TrkMoved, type TrkMoveKind, type TrkPatch, type TrkPlace, type TrkSample, type TrkSong, type TrkSpan, type TrkSweep, type TrkTaken, type TrkTurned, type TrkTurning } from '@mimir/core';
import { atWork } from '../lib/tracker-clips';
import { CountIn, Metronome } from '../lib/tracker-metronome';
import { SoundRecorder, type SoundBlock } from '../lib/tracker-record';
import { takeRow } from '../lib/tracker-take';

export type TrkDo =
  /** `span`: with `loop`, the rows of the scene that go round (none said: all of them) */
  | { t: 'play'; scene: number; row: number; loop: boolean; span?: TrkSpan | null; count?: TrkCount }
  | { t: 'stop' }
  /** live, with every channel told to stop: what still sounds when the last clip has stopped is silent then */
  | { t: 'ends' }
  | { t: 'live' }
  | { t: 'launch'; ch: number; cell: TrkCell | null }
  | { t: 'unqueue'; ch: number }
  | { t: 'scene'; scene: number }
  /** the scene the song plays goes round, or not */
  | { t: 'loop'; on: boolean }
  /** the rows of a scene that go round while it does, if it is the one that plays (null: all of them) */
  | { t: 'span'; scene: number; span: TrkSpan | null }
  | { t: 'quantize'; rows: number }
  | { t: 'follow'; on: boolean }
  /** the last rows held in a loop (0: let go) */
  | { t: 'hold'; rows: number }
  /** a note by hand; `write`: the row it belongs to is told, to be written there */
  | { t: 'on'; ch: number; note: number; ins: number; write: boolean }
  | { t: 'off'; ch: number; note: number; write: boolean }
  /** a sound tried that is not in the song (a ready-made one, a file to bring in): on a SID of its own, beside what plays */
  | { t: 'try'; note: number; instrument: TrkInstrument | null; sample: TrkSample | null }
  | { t: 'untry' }
  | { t: 'sweep'; sweep: TrkSweep | null }
  | { t: 'transpose'; by: number }
  /** what the wheels and knobs of a MIDI device have turned, all of it */
  | { t: 'turn'; turned: TrkTurned }
  /** What is turned while the song plays is to be written in it (`turned` tells it), or is not. `ch`: the voice whose pattern
   *  has the filter; `stays`: the things that are turned by what stays where it is left: nobody says as the hand leaves that */
  | { t: 'writes'; on: boolean; ch: number; stays: readonly TrkMoveKind[] }
  /** these holds (core's TrkMoved) are undone, or something else is written where they were: nothing more is told of them */
  | { t: 'drop'; holds: readonly number[] }
  | { t: 'speed'; even: number; odd: number }
  | { t: 'mute'; mask: number }
  | { t: 'spread'; spread: number }
  /** how loud the metronome's clicks are, 0 (off) to 1 */
  | { t: 'metronome'; loud: number }
  /** The set is recorded from here: its sound at once, its rows from the bar that has just begun, or else the next one.
   *  `on` false: it is over, the rows at the bar's end when it is more than half played. All of it is handed over then. */
  | { t: 'take'; on: boolean };
/** the bars counted before the song plays, and how loud, 0 to 1 */
export interface TrkCount { bars: number; loud: number }

export type TrkWorkerIn =
  | { t: 'open'; song: TrkSong; rate: number; feed?: MessagePort }
  /** `moved`: patterns, instruments or samples have other numbers in it */
  | { t: 'song'; patch: TrkPatch; moved?: boolean }
  | { t: 'whole'; song: TrkSong }
  | TrkDo;

/** what was changed by hand while a set was recorded, and is in its sound alone: the tempo */
export interface SetHand { tempo: boolean }
/** how the song stands, as it was when the last sound was made */
export interface TrkNow {
  mode: TrkMode; scene: number; row: number; clock: number; count: number; rowFrames: number; speeds: [number, number];
  loop: boolean; ended: boolean; seconds: number;
  /** the scene's row that sounds (-1: none yet of this scene), and the rows that go round (null: all of the scene, or none) */
  sounds: number; span: TrkSpan | null;
  /** for each channel: the pattern and row it plays, its clip, and the one that waits (undefined: none; null: a stop) */
  places: (TrkPlace | null)[]; playing: (TrkCell | null)[]; waiting: (TrkCell | null | undefined)[];
  liveScene: number; waitingScene: number; hold: number;
  /** the voices' envelopes, 0-255, and the SIDs' registers */
  levels: number[]; regs: Uint8Array[]; sample: number;
  /** what each voice plays: its instrument, the step of it, the frames its pulse curve has gone on (-1: a command holds the
   *  width), and those of its pitch curve with where it is (thirty-seconds of a semitone from the note); and for each SID's
   *  filter the instrument it follows (0: none) and the frames that curve has gone on */
  voices: { ins: number; step: number; pulse: number; bend: number; bent: number }[]; filters: { ins: number; at: number }[];
  /** the sample that plays (its place in the song's list, -1: none), and the instruments that are played by hand, a channel each (0: none) */
  sampleOf: number; hand: number[];
  /** the sound that is tried: its envelope, 0-255, and how far its sample has come, 0-1 (-1: none) */
  tried: number; triedPlace: number;
  /** the rows of the take that is made (-1: none is) */
  taken: number;
  /** the beats left of what is counted before the song plays, the one that is heard with them (0: nothing is counted) */
  counting: number;
}
export type TrkWorkerOut =
  | { t: 'now'; now: TrkNow }
  /** a note played by hand while recording, and the row it is written at */
  | { t: 'played'; ch: number; note: number; ins: number; place: TrkPlace }
  /** what was turned while recording, to be written in the song */
  | { t: 'turned'; moves: TrkMoved[] }
  /** the hand is gone from what it turned, or what it did is written: the song has it again. `was`: what it had then (trkHandHas) */
  | { t: 'letgo'; kind: TrkMoveKind; was: string }
  /** rows of the set that is recorded, the keys that were played and what was turned: some at a time, as a long one all at once
   *  would keep the sound waiting. `over`: they are the last (of so many: those over that are let go), its sound has come too, and
   *  this was done by hand that is not in them */
  | { t: 'take'; from: number; rows: TrkTaken[][]; hand: TrkHand[]; turned: TrkMoved[]; over?: SetHand & { rows: number; still: number } }
  /** what is told from here on has the numbers of the song that was told as moved, what was told before the old ones (`set`: the
   *  rows of a set, too) */
  | { t: 'moved'; set: boolean }
  /** some seconds of the set's sound */
  | { t: 'sound'; block: SoundBlock }
  /** its sound is as long as can be kept: what comes is not in it */
  | { t: 'full' }
  /** the other song is taken: what was told before this was about the one before */
  | { t: 'other' }
  /** an error in the player: it has stopped, and can be played again */
  | { t: 'problem'; text: string };

let player: TrkPlayer | null = null;
let feed: MessagePort | null = null;
let rate = 48_000, spread = 1, told = 0, from = 0;
let hand: number[] = [];
// ---- the set recorded -----------------------------------------------------------------------------------------------
/** The rows the engine has played (its take is always made: a set begins with the bar that is played already), the number
 *  of the first of them counted since the start, and the keys that were played, which the engine does not note
 *  (lib/tracker-take.ts). */
let base = 0, keys: TrkHand[] = [];
/** the row the music was last started at, and the place in its bar of the last row that was handed over or let go */
let began = 0, lastAt = 0;
/** The set that is recorded: its first row, and the one after its last (Infinity: it goes on); its sound, once something
 *  has sounded. `quiet`: samples since it was ended, while the notes die away (-1: it is not ended, or the music goes on).
 *  `still`: the samples of its sound since something was heard. `turns`: what is turned in it (`begun`: some frames of it are
 *  there). */
let set: { from: number; to: number; sound: SoundRecorder; heard: boolean; told: boolean; quiet: number; still: number; turns: TrkMoveRecorder; begun: boolean; hand: SetHand } | null = null;
/** the rows the window is handed at a time, those kept while nothing is recorded, and the seconds notes have to die away */
const PART = 128, KEEP = 64, TAIL = 10;
const rowsNow = (): number => base + (player?.engine.take?.length ?? 0);
/** a key that was played is noted, with the row it is for (false: nothing plays, so there is none) */
const noteTaken = (ch: number, note: number, ins: number): boolean => { const e = player!.engine, on = e.mode !== 'stop'; if (on) keys.push({ row: takeRow(e, rowsNow()), ch, note, ins, ...(ch === e.voices ? { digi: true } : {}) }); return on; };
/** the last key on a voice, while the rows it was played on are kept */
const lastKey = (ch: number): TrkHand | undefined => { for (let i = keys.length - 1; i >= 0; i--) if (keys[i].ch === ch && !keys[i].digi) return keys[i]; return undefined; };
/** the row that sounds, as the take has it */
const rowSounds = (): number => rowsNow() - (player!.engine.count < RESTART_FRAMES ? 2 : 1);
/** The note that was played last on a voice, for what it is bent by in the set (it is in it, or is not: `taken`). */
function setNote(ch: number, taken: boolean): void {
  const e = player!.engine, k = taken ? lastKey(ch) : undefined;
  if (!set || ch >= e.voices) return;
  if (k && k.note > 0 && k.note !== NOTE_OFF && k.row >= set.from && k.row < set.to) set.turns.note(ch, 0, (k.row - set.from) * ROW_PARTS, k.row > rowSounds() ? e.count : 0); else set.turns.note(ch, -1);
}
const heard = (p: TrkPlayer): boolean => trialOn || p.samplePlace >= 0 || Array.from({ length: p.engine.voices }, (_, v) => p.level(v)).some(l => l > 0);
const sounding = (p: TrkPlayer): boolean => p.engine.mode !== 'stop' || heard(p);

/** the rows so far to the window, and let go here; `over`: they are the set's last */
function hand_(over?: SetHand): void {
  const e = player!.engine, all = e.take ?? [], n = base + all.length;
  if (set) {
    const { from, to } = set, first = Math.max(from, base), rows = first < Math.min(n, to) ? all.slice(first - base, Math.min(n, to) - base) : [];
    // (a key can belong to a row that is not read yet: it is kept until that one goes)
    const mine = keys.filter(k => over || k.row < n).filter(k => k.row >= from).map(k => ({ ...k, row: k.row - from }));
    post({ t: 'take', from: Math.max(0, first - from), rows, hand: mine, turned: set.turns.take(!!over), ...(over ? { over: { ...over, rows: Math.max(0, Math.min(n, to) - from), still: set.still } } : {}) });
  }
  keys = over || !set ? [] : keys.filter(k => k.row >= n);
  if (all.length) lastAt = placeOf(all[all.length - 1]);
  base = n; e.take = [];
}
/** the music starts from here: a set that waited for the bar's end of what was stopped has it from its first row */
function starts(): void { began = rowsNow(); from = player!.seconds; if (set) set.from = Math.min(set.from, began); if (player!.engine.mode === 'stop') turnsBegin(); }
const placeOf = (row: readonly TrkTaken[]): number => row[0].at ?? 0;
/** the place in its bar of the last row that was read */
const atNow = (): number => { const t = player!.engine.take; return t?.length ? placeOf(t[t.length - 1]) : lastAt; };
/** The row the bar that is played began at: where the music was started when that was inside the bar, and -1 when the
 *  rows are not here any more. */
function barStart(): number {
  const t = player!.engine.take ?? [];
  let i = t.length - 1;
  if (i < 0) return -1;
  while (placeOf(t[i]) > 0 && base + i > began) { if (!i) return -1; if (placeOf(t[i - 1]) !== placeOf(t[i]) - 1) break; i--; }
  return base + i;
}
function setOver(): void { if (!set) return; const { hand } = set; set.sound.end(set.quiet >= 0 && sounding(player!) ? 1 : 0); hand_(hand); set = null; listens(); }
/** What was turned in a frame of the set, at the set's own rows. (What is turned as it begins has been so from its first row,
 *  that can be one that was played before, or since the key that is down was pressed.) */
function setTurned(all: readonly TrkTurning[], hand: ReturnType<TrkPlayer['engine']['inHand']>): void {
  const s = set!, row = rowSounds() - s.from;
  if (row < 0 || row >= s.to - s.from) return;
  const since = (x: TrkTurning): number => (x.mine || x.off === x.ch ? Math.max(0, (lastKey(x.ch)?.row ?? s.from) - s.from) * ROW_PARTS : 0);
  // (a voice that has no pattern and no note of the hand has nothing to turn)
  s.turns.frame(all.filter(x => x.pattern >= 0 || x.mine || trkIsFilterMove(x.kind)).map(x => { const t = row * ROW_PARTS + x.t % ROW_PARTS; return { ...x, pattern: 0, t: s.begun ? t : Math.min(t, since(x)), to: t + x.to - x.t }; }), hand);
  s.begun = true;
}
function setBegins(): void {
  setOver();
  const e = player!.engine, bar = e.song.bar, n = rowsNow(), at = atNow(), start = at * 2 < bar ? barStart() : -1;
  // (begun in the first half of a bar: that bar is in it, from its start. Later: from the next one on)
  const from = e.mode === 'stop' || n <= began ? n : start >= 0 ? start : n + bar - 1 - at;
  set = { from, to: Infinity, heard: false, told: false, quiet: -1, still: 0, turns: new TrkMoveRecorder(true), begun: false, hand: { tempo: false }, sound: new SoundRecorder(rate, block => post({ t: 'sound', block }, [block.data.buffer])) };
  for (let ch = 0; ch < e.voices; ch++) if (e.isHeld(ch)) setNote(ch, true);
  listens();
}
function setEnds(): void {
  if (!set || set.to < Infinity) return;
  const e = player!.engine, bar = e.song.bar, n = rowsNow(), at = n <= began ? bar - 1 : atNow(), start = Math.max(began, n - 1 - at);
  if (e.mode === 'stop') { set.to = n; set.quiet = 0; }
  else {
    // (a bar that was hardly begun is not in it, one that is mostly played is played to its end)
    set.to = n <= set.from || at === bar - 1 ? n : (at + 1) * 2 < bar && start > set.from ? start : n + bar - 1 - at;
    set.sound.end();
  }
  setGoesOn(0);
}
/** the sound that was made kept, and the set handed over when its last bar and its last note are over */
function setSound(s: { left: Float32Array; right: Float32Array }): void {
  if (!set || (set.to < Infinity && set.quiet < 0)) return;
  if (!set.heard && !sounding(player!)) return;
  set.heard = true; set.sound.add(s.left, s.right);
  set.still = set.sound.full || heard(player!) ? 0 : set.still + s.left.length;
  if (set.sound.full && !set.told) { set.told = true; post({ t: 'full' }); }
}
function setGoesOn(n: number): void {
  if (!set || set.to === Infinity) return;
  // (played on while the notes of its end died away: that is not in it. A row is read as it begins: the last one is
  // over when the next is read, and has the notes played by hand in it till then)
  if (set.quiet >= 0 ? (set.quiet += n) > rate * TAIL || !sounding(player!) || player!.engine.mode !== 'stop' : rowsNow() > set.to || player!.engine.mode === 'stop') setOver();
}
// ---- the metronome ---------------------------------------------------------------------------------------------------
/** its clicks, and the seconds the sound that is made now began at */
let clicks = new Metronome(rate), madeFrom = 0;
function beats(p: TrkPlayer): void {
  const e = p.engine, all = <T>(f: (ch: number) => T): T[] => Array.from({ length: e.voices + 1 }, (_, ch) => f(ch));
  // (all clips stopped, only the clock goes on: that is silence)
  const plays = e.mode !== 'stop' && atWork({ mode: e.mode, playing: all(c => e.playing(c)), waiting: all(c => e.waiting(c)), liveScene: e.liveScene, waitingScene: e.waitingScene, taken: set && set.to === Infinity ? 0 : -1 });
  // (the scene's own rows, as the lines in the patterns are drawn; live the clock's)
  clicks.frame({ plays, ended: e.ended, count: e.count, row: e.mode === 'song' ? e['went'][0] : e.clock - 1 }, e.song, (p.seconds - madeFrom) * rate);
}
function framed(): void { counted(player!); beats(player!); turned(); }
// ---- the bars counted before the song plays ----------------------------------------------------------------------------
type Play = Extract<TrkDo, { t: 'play' }>;
/** What is counted, the song to be played after it, and the notes played just before that is: they are for its first row. */
let count: { in: CountIn; play: Play; loud: number; early: Extract<TrkDo, { t: 'on' | 'off' }>[] } | null = null;
function countBegins(p: TrkPlayer, d: Play, c: TrkCount): void {
  const e = p.engine, was = sounding(p);
  turnsOver(); e.stop(); still(p, was);
  // (the speeds are those of the row it begins at)
  e.play(d.scene, d.row, d.loop, d.span);
  const speeds = e.speeds;
  e.stop();
  count = { in: new CountIn(e.row, c.bars, speeds, e.song), play: d, loud: c.loud, early: [] };
}
/** after each frame of the engine */
function counted(p: TrkPlayer): void {
  if (!count) return;
  const { in: c, play: d, loud, early } = count, beat = c.frame();
  if (beat) clicks.count(beat.first, (p.seconds - madeFrom) * rate, loud);
  if (!c.over) return;
  count = null;
  plays(p, d);
  for (const x of early) asked(x);
}
function plays(p: TrkPlayer, d: Play): void { p.ends = false; starts(); p.engine.play(d.scene, d.row, d.loop, d.span); }
/** a note that comes a moment before the song does waits for it, to be heard and written at its first row */
function waits(d: Extract<TrkDo, { t: 'on' | 'off' }>): boolean {
  if (!count) return false;
  const mine = d.t === 'on' ? d.write && count.in.near : count.early.some(x => x.t === 'on' && x.ch === d.ch && (!d.note || x.note === d.note));
  if (mine) count.early.push(d);
  return mine;
}
// ---- what is turned, written in the song ------------------------------------------------------------------------------
/** What the hand turns while the song plays is told to the window as movements, some ten times a second while it is turned and
 *  when that is over, to be written in the song. The song has it then: what was turned by a control that stays where it is left
 *  would lie over that, and is let go of (`gone`: what it was, until the window knows). */
let writes: { on: boolean; stays: ReadonlySet<TrkMoveKind> } = { on: false, stays: new Set() }, turns: TrkMoveRecorder | null = null, turnsAt = 0;
const gone = new Map<TrkMoveKind, string>(), TURNS_TOLD = 5;
/** (the engine tells what is turned while somebody listens) */
function listens(): void { const e = player!.engine; e.turning = turns || set ? e.turning ?? [] : null; }
function turnsBegin(): void { turnsOver(); turns = writes.on ? new TrkMoveRecorder() : null; listens(); }
/** after each frame of the engine */
function turned(): void {
  const e = player!.engine, all = e.turning?.splice(0);
  if (!all || e.mode === 'stop') return;
  const hand = e.inHand();
  if (set) setTurned(all, hand);
  if (turns) for (const k of turns.frame(all.filter(x => x.pattern >= 0), hand, writes.stays)) letGoOf(k);
}
/** What was undone, or drawn over in the song, is let go of where nobody else says that the hand has: the song is heard as it is
 *  now. (What turns only the notes that are played does not lie over it.) */
function letGoDropped(): void { if (turns) for (const k of turns.dropped) if (letsGo(k)) letGoOf(k); }
const letsGo = (k: TrkMoveKind): boolean => writes.stays.has(k) && (player!.engine.knobs.who > 0 || trkIsFilterMove(k));
function letGoOf(kind: TrkMoveKind): void {
  const e = player!.engine, was = trkHandHas(kind, e.knobs, e.sweep);
  if (!was) return;
  gone.set(kind, was); e.letGoOf(kind); post({ t: 'letgo', kind, was });
}
/** (told by the song's time, not the clock's: it is the same however the sound is asked for) */
function tellTurns(over = false): void {
  if (!turns || (!over && player!.ticks - turnsAt < TURNS_TOLD)) return;
  turnsAt = player!.ticks;
  const moves = turns.take(over);
  if (moves.length) post({ t: 'turned', moves });
}
/** Nothing more is written (the music has stopped, or came to its end before it was started again). What turns only the notes that are played by hand does not lie over the song, and stays. */
function turnsOver(): void {
  if (!turns) return;
  const mine = [...turns.kinds].filter(letsGo);
  tellTurns(true); turns = null; listens();
  for (const k of mine) letGoOf(k);
}
/** what the window says is turned, but for what the hand was found to be gone from before the window knew */
function stillHas(t: Readonly<TrkTurned>, sweep: TrkSweep | null, kinds: readonly TrkMoveKind[]): Set<TrkMoveKind> {
  const off = new Set(kinds.filter(k => gone.has(k) && gone.get(k) === trkHandHas(k, t, sweep)));
  for (const k of kinds) if (!off.has(k)) gone.delete(k);
  return off;
}
const KNOBS = ['bend', 'vibrato', 'pulse', 'cutoff', 'resonance'] as const;

/** the row each channel's last note by hand was written at, and the channels whose key was let go on that same row: the
 *  note off is for the row after it, and is told when the music has come nearer to that */
const wrote: (TrkPlace | null)[] = [], touched = new Set<number>();
const samePlace = (a: TrkPlace | null, b: TrkPlace | null | undefined): boolean => !!a && !!b && a.pattern === b.pattern && a.row === b.row;
/** The round of the scene's part that goes round which each of those notes is in: the note is over with it, and where its
 *  key is let go after that is not told. */
const roundOf: number[] = [], overs = new Set<number>();
const isOver = (ch: number): boolean => player!.engine.nearestRound(ch) > roundOf[ch];
function lateOffs(): void {
  const e = player!.engine, off = (ch: number, place: TrkPlace | null): void => { if (place) post({ t: 'played', ch, note: NOTE_OFF, ins: 0, place }); };
  for (let ch = 0; ch <= e.voices; ch++) if (wrote[ch] && e.isHeld(ch) && isOver(ch) && !overs.has(ch)) { overs.add(ch); off(ch, e.pastEnd(ch)); }
  for (const ch of touched) {
    const place = isOver(ch) ? e.pastEnd(ch) : e.nearest(ch);
    if (samePlace(place, wrote[ch])) continue;
    touched.delete(ch); off(ch, place);
  }
}
function post(m: TrkWorkerOut, t: Transferable[] = []): void { (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, t); }

function tell(force = false): void {
  const p = player, t = performance.now();
  if (!p || (!force && t - told < 15)) return;
  told = t;
  const e = p.engine, n = e.voices + 1, all = <T>(f: (ch: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
  post({ t: 'now', now: {
    mode: e.mode, scene: e.scene, row: e.row, clock: e.clock, count: e.count, rowFrames: e.rowFrames, speeds: e.speeds, loop: e.loopScene, ended: e.ended, seconds: p.seconds - from, sounds: e.rowNow, span: e.span,
    places: all(c => e.place(c)), playing: all(c => e.playing(c)), waiting: all(c => e.waiting(c)), liveScene: e.liveScene, waitingScene: e.waitingScene, hold: e.held4,
    levels: Array.from({ length: e.voices }, (_, i) => p.level(i)), regs: e.regs.slice(0, e.song.sids).map(r => r.slice()),
    voices: Array.from({ length: e.voices }, (_, v) => e.voice(v)),
    filters: Array.from({ length: e.song.sids }, (_, i) => e.filter(i)),
    sample: p.samplePlace, sampleOf: p.samplePlace >= 0 ? e.digi.sample : -1, hand: all(c => (e.isHeld(c) ? hand[c] ?? 0 : 0)),
    tried: trialOn ? trial!.level(1) : 0, triedPlace: trialOn ? trial!.samplePlace : -1, taken: set && set.to === Infinity ? Math.max(0, rowsNow() - set.from) : -1, counting: count?.in.left ?? 0,
  } });
}

// ---- a sound that is tried ------------------------------------------------------------------------------------------
/** a SID and an engine of their own: the song and its voices are not touched. The sound is on the second voice; the
 *  first has its note with no waveform, as what rings or is synchronised needs one before it */
let trial: TrkPlayer | null = null, trialOn = false, trialHeld = false;
let trialRest = new Float32Array(0);
function tryOn(note: number, instrument: TrkInstrument | null, sample: TrkSample | null): void {
  if (!player) return;
  const quiet = newInstrument(''), s: TrkSong = { ...player.engine.song, sids: 1, volume: 15, instruments: [instrument ?? quiet, { ...quiet, sr: 0, steps: [{ frames: 1, wave: 1, pitch: 0, abs: false }] }], samples: sample ? [sample] : [] };
  // (a new SID is let come to rest first: its volume's step is not heard)
  if (!trial) { trial = new TrkPlayer(s, rate); trial.run(trkClock(s) / 4); } else trial.setSong(s);
  const e = trial.engine;
  if (instrument) { e.noteOff(3); e.noteOn(0, note, 2); e.noteOn(1, note, 1); } else { e.noteOff(0); e.noteOff(1); e.noteOn(3, note, 1); }
  trialOn = trialHeld = true;
}
function tryOff(): void { trialHeld = false; if (trial) { const e = trial.engine; e.noteOff(0); e.noteOff(1); e.noteOff(3); } }
/** the tried sound put to the song's, as many samples of it */
function withTrial(s: { left: Float32Array; right: Float32Array }, cycles: number): void {
  if (!trial || !trialOn) return;
  const t = trial.run(cycles).left, n = s.left.length, all = new Float32Array(trialRest.length + t.length);
  all.set(trialRest); all.set(t, trialRest.length);
  for (let i = 0; i < n && i < all.length; i++) { s.left[i] += all[i]; if (s.right !== s.left) s.right[i] += all[i]; }
  trialRest = all.slice(n);
  if (!trialHeld && trial.level(1) === 0 && trial.samplePlace < 0) { trialOn = false; trialRest = new Float32Array(0); }
}

/** `gen`: the worklet's own number of what it plays (this worker has one song: whatever it asks for is answered) */
function need(n: number, gen: number): void {
  if (!feed) return;
  const p = player;
  if (!p) { feed.postMessage({ gen, asked: n, samples: new Float32Array(0) }); return; }
  // (it is answered whatever happens, with silence if need be: the sound output waits for it, and asks for nothing before)
  try { make(feed, p, n, gen); } catch (x) { again(x); feed.postMessage({ gen, asked: n, samples: new Float32Array(Math.min(n, rate)) }); }
}
/** an error in the player: another one in its place, stopped, with the same song and as it was set; what was recorded is kept */
function again(x: unknown): void {
  const e = player!.engine, p = new TrkPlayer(e.song, rate), n = p.engine;
  n.transpose = e.transpose; n.quantize = e.quantize; n.follow = e.follow; n.sweep = e.sweep; n.knobs = e.knobs; n.take = e.take ?? []; n.filterTo = e.filterTo;
  p.setMuted(e.muted); p.after = framed;
  tellTurns(true); turns = null; count = null;
  player = p; from = 0; turnsAt = 0; listens(); hand = []; touched.clear(); overs.clear(); wrote.length = 0; trial = null; trialOn = trialHeld = false; trialRest = new Float32Array(0);
  post({ t: 'problem', text: `${x instanceof Error ? x.message : x}` });
  tell(true);
}
/** so many samples more of all that sounds, in the set that is recorded too */
function sound(p: TrkPlayer, n: number): { left: Float32Array; right: Float32Array } {
  const cycles = Math.min(n, rate) * trkClock(p.engine.song) / rate;
  madeFrom = p.seconds;
  const s = p.run(cycles, spread);
  withTrial(s, cycles);
  lateOffs(); tellTurns();
  setSound(s); setGoesOn(s.left.length);
  const have = p.engine.take?.length ?? 0;
  if (set ? have >= PART : have >= KEEP * 2) { if (set) hand_(); else { p.engine.take!.splice(0, have - KEEP); base += have - KEEP; keys = keys.filter(k => k.row >= base); } }
  return s;
}
/** Stopped: silent at once (`was`: something played or sounded till now, if only a sample, or what waits in the sound
 *  output after it was over here). The notes' last thousandths of a second are played here, for the set that is recorded, and
 *  what waits in the sound output is let go there (sid-out.worklet.js fades it). */
function still(p: TrkPlayer, was: boolean): void {
  p.ends = false; clicks.hush();
  if (!was) return;
  p.hush(); if (!trialHeld) trial?.hush();
  sound(p, rate / 25);
  feed?.postMessage({ cut: true });
}
function make(to: MessagePort, p: TrkPlayer, n: number, gen: number): void {
  const s = sound(p, n);
  // (after the set that is recorded has its sound: the clicks are not in that)
  clicks.mix(s);
  if (s.left === s.right) to.postMessage({ gen, asked: n, samples: s.left }, [s.left.buffer]);
  else to.postMessage({ gen, asked: n, samples: s.left, right: s.right }, [s.left.buffer, s.right.buffer]);
  tell();
}

self.onmessage = (ev: MessageEvent<TrkWorkerIn>) => { try { asked(ev.data); } catch (x) { if (!player) throw x; again(x); } };
function asked(d: TrkWorkerIn): void {
  if (d.t === 'open') {
    if (d.feed) { feed = d.feed; feed.onmessage = (x: MessageEvent<{ need: number; gen: number }>) => need(x.data.need, x.data.gen); }
    rate = d.rate; player = new TrkPlayer(d.song, rate); from = 0;
    player.engine.take = []; base = began = lastAt = 0; keys = []; set = null;
    player.after = framed; clicks = new Metronome(rate); turns = null; turnsAt = 0; count = null; writes = { on: false, stays: new Set() }; gone.clear();
    tell(true);
    return;
  }
  const p = player;
  if (!p) return;
  const e = p.engine;
  switch (d.t) {
    case 'song': {
      const was = e.speeds.join(), before = e.song;
      if (d.moved) { hand_(); post({ t: 'moved', set: !!set }); }
      p.setSong(trkPatched(e.song, d.patch));
      if (d.moved) turns?.renumbered(k => patternNow(before, e.song, k, false));
      if (set && was !== e.speeds.join()) set.hand.tempo = true;
      break;
    }
    // (another song: the set is what was played of the one before)
    case 'whole': {
      const was = sounding(p); count = null;
      setOver(); turns = null; listens(); e.stop(); still(p, was); hand = []; touched.clear(); post({ t: 'other' }); p.setSong(d.song);
      // (another filter and volume at rest are a thump: it is over before anything is heard of the song)
      p.run(trkClock(d.song) / 8);
      hand_(); tell(true); break;
    }
    // (a set that is recorded goes on: nothing is counted in it)
    case 'play': count = null; if (d.count?.bars && !set) countBegins(p, d, d.count); else plays(p, d); break;
    case 'stop': { count = null; const was = sounding(p); turnsOver(); e.stop(); still(p, was); break; }
    case 'ends': p.ends = e.mode === 'live'; break;
    case 'live': count = null; if (e.mode === 'stop') starts(); e.goLive(); break;
    case 'launch': count = null; if (d.cell) p.ends = false; if (e.mode === 'stop') starts(); e.launch(d.ch, d.cell); break;
    case 'unqueue': p.ends = false; e.unqueue(d.ch); break;
    case 'scene': count = null; p.ends = false; if (e.mode === 'stop') starts(); e.launchScene(d.scene); break;
    case 'loop': e.loopScene = d.on; break;
    case 'span': e.setSpan(d.scene, d.span); break;
    case 'quantize': e.quantize = Math.max(1, d.rows); break;
    case 'follow': e.follow = d.on; break;
    case 'hold': e.loopRows(d.rows); break;
    case 'on': {
      if (waits(d)) break;
      // (the row is asked for first: a note nearer the next row is written there, and not played twice)
      const place = d.write ? e.nearest(d.ch, true) : null;
      wrote[d.ch] = place; roundOf[d.ch] = e.nearestRound(d.ch); touched.delete(d.ch); overs.delete(d.ch);
      e.noteOn(d.ch, d.note, d.ins); hand[d.ch] = d.ins;
      // (what the note is bent by begins with its row, in the set and in the song, and is in neither when the note is not)
      setNote(d.ch, !(e.muted & (1 << d.ch)) && noteTaken(d.ch, d.ch === e.voices ? d.note : Math.max(1, Math.min(96, d.note + e.transpose)), d.ins));
      if (d.ch < e.voices) if (place) turns?.note(d.ch, place.pattern, place.row * ROW_PARTS, place === e.place(d.ch) ? 0 : e.count); else turns?.note(d.ch, -1);
      if (place) post({ t: 'played', ch: d.ch, note: d.note, ins: d.ins, place });
      break;
    }
    case 'off': {
      if (waits(d)) break;
      const held = e['held'][d.ch], own = held !== 0 && (!d.note || d.note === held), place = !d.write || !own || overs.has(d.ch) ? null : wrote[d.ch] && isOver(d.ch) ? e.pastEnd(d.ch) : e.nearest(d.ch);
      // (a sample that is over has nothing to let go)
      if (own) noteTaken(d.ch, d.ch === e.voices && p.samplePlace < 0 ? 0 : NOTE_OFF, 0);
      e.noteOff(d.ch, d.note); hand[d.ch] = 0;
      if (samePlace(place, wrote[d.ch])) touched.add(d.ch);
      else if (place) post({ t: 'played', ch: d.ch, note: NOTE_OFF, ins: 0, place });
      break;
    }
    case 'try': tryOn(d.note, d.instrument, d.sample); break;
    case 'untry': tryOff(); break;
    case 'sweep': e.sweep = stillHas(e.knobs, d.sweep, ['filter']).size ? null : d.sweep; break;
    case 'writes':
      e.filterTo = d.ch;
      if (writes.on && !d.on) turnsOver();
      { const was = writes.on; writes = { on: d.on, stays: new Set(d.stays) }; if (d.on && !was && e.mode !== 'stop') turnsBegin(); }
      letGoDropped();
      break;
    case 'drop': turns?.drop(d.holds); letGoDropped(); break;
    case 'transpose': e.transpose = d.by; break;
    case 'turn': { const off = stillHas(d.turned, null, KNOBS); e.knobs = off.size ? { ...d.turned, ...Object.fromEntries([...off].map(k => [k, 0])) } : d.turned; break; }
    case 'speed': if (set && e.speeds.join() !== [d.even, d.odd].join()) set.hand.tempo = true; e.setSpeed(d.even, d.odd); break;
    case 'mute': p.setMuted(d.mask); break;
    case 'spread': spread = d.spread; break;
    case 'metronome': clicks.loud = d.loud; break;
    case 'take': if (d.on) setBegins(); else setEnds(); break;
  }
  tell(true);
}
