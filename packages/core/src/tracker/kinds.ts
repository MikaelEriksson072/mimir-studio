/* The kind an instrument of SidTracker's is of (spec 10.10, 10.6): the folder of the library's instruments it goes in, a
 * bass with the basses and a drum with the drums. Three things say it, in this order: the name it was given ("Kick 2",
 * "Slap bass"), what it is made of (a chord's notes in turn, noise that dies away, an attack that swells) and the notes
 * it is played at in its song. A bass and a lead can be the same sound: only the notes tell them apart, so one that is
 * played nowhere, or in the middle of the keyboard, may not be told. It is said so then (null), not guessed at: the
 * library has a folder for those, and the user moves them. Pure. */
import { curveAt, NOTE_MAX, stepFrames, trkBends, trkVoices, WAVE, type TrkInstrument, type TrkSong, type TrkStep } from './song';

/** the folders the library sorts instruments in */
export type TrkInsKind = 'Bass' | 'Lead' | 'Chords' | 'Pads' | 'Drums' | 'Effects';
export const TRK_INS_KINDS: readonly TrkInsKind[] = ['Bass', 'Lead', 'Chords', 'Pads', 'Drums', 'Effects'];

// ---- the name -------------------------------------------------------------------------------------------------------
/** The words that say a kind, the first that is found: a bass drum is a drum, a bass with a kick a bass. (Some Swedish
 *  ones too.) */
const WORDS: readonly (readonly [RegExp, TrkInsKind])[] = [
  [/\b(bass|base|kick|bas) ?(drums?|trumma)\b|\bbasstrumma\b/, 'Drums'],
  [/bass\b|\b(bas|sub|bassline)\b/, 'Bass'],
  [/\b(kick|snare|virvel|hi ?hats?|hats?|hh|bd|sd|toms?|claps?|cymbals?|crash|ride|cowbell|rim ?shot|shaker|congas?|bongos?|tambourine|perc|percussion)\b|drum|trumm/, 'Drums'],
  [/\b(arps?|arpeggios?|chords?|ackord|major|minor|maj|min|sus ?[24]|seventh|octaves)\b/, 'Chords'],
  [/\b(pads?|strings?|str[åa]k(ar)?|choir|k[öo]r|ambient)\b/, 'Pads'],
  [/\b(fx|sfx|effects?|effekt|zaps?|lasers?|risers?|wind|explosion|coin|siren|sweep|sample boost)\b/, 'Effects'],
  [/\b(lead|solo|melody|melodi|whistle|flute|bells?|pluck|organ|piano|guitar|trumpet|violin)\b/, 'Lead'],
];
/** names nobody gave it: the first instrument of a new song's, and what an imported tune's are called. Such a one says
 *  no more than the sound does. */
const UNNAMED = /^(lead|new instrument|instrument|noise|silence)?( \d+)?$/;
const byName = (name: string): TrkInsKind | null => {
  // (Slap_Bass, slap-bass and SlapBass alike, and Kick2 a kick)
  const n = name.replace(/([a-zåäö])([A-ZÅÄÖ])/g, '$1 $2').replace(/(\p{L})(?=\d)/gu, '$1 ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return UNNAMED.test(n) ? null : WORDS.find(([w]) => w.test(n))?.[1] ?? null;
};

// ---- the sound ------------------------------------------------------------------------------------------------------
const FORMS = WAVE.tri | WAVE.saw | WAVE.pulse | WAVE.noise;
const noisy = (s: TrkStep): boolean => (s.wave & WAVE.noise) !== 0;
/** the steps it goes on with while a note is held: those it goes round in, else the last one */
const heldSteps = (i: TrkInstrument): readonly TrkStep[] => (i.stepLoop >= 0 ? i.steps.slice(i.stepLoop) : i.steps.slice(-1));

/** What it is made of says what it is: a kind, or `tone`: a plain sound, a bass or a lead by the notes it is played at;
 *  `silent`: nothing is heard of it. */
function bySound(i: TrkInstrument): TrkInsKind | 'tone' | 'silent' {
  const { steps } = i, held = heldSteps(i), heard = steps.filter(s => s.wave & FORMS);
  if (!heard.length) return 'silent';
  // (the oscillator held still: it is there for the samples, which it makes loud)
  if (heard.every(s => s.wave & WAVE.test)) return 'Effects';
  const attack = i.ad >> 4, sustain = i.sr >> 4, release = i.sr & 15, once = i.stepLoop < 0, frames = stepFrames(steps);
  // how far the pitch goes over its steps and its curve, semitones: the first and the last of what sounds like a note
  const bend = (t: number) => (trkBends(i) ? curveAt(i.bend, t) / 32 : 0), last = i.bend.points[i.bend.points.length - 1].t;
  const tones = steps.filter(s => !noisy(s) && s.wave & FORMS), fall = tones.length ? tones[0].pitch - tones[tones.length - 1].pitch + (tones[0].abs === tones[tones.length - 1].abs ? bend(0) - bend(Math.max(last, frames)) : 0) : 0;

  if (held.every(s => noisy(s) || !(s.wave & FORMS))) {
    // noise to the end: a drum when it is short, else wind, an explosion, a rise
    const long = (once && frames > 40) || attack >= 8 || (!once && frames > 24) || last > 60;
    return long ? 'Effects' : 'Drums';
  }
  // a tone that stays at a pitch of its own whatever is played, and dies away: a kick, a cowbell
  if (held.every(s => s.abs)) return sustain < 6 || frames < 40 ? 'Drums' : 'Effects';
  if (steps.some(noisy)) {
    // a frame of noise and a tone that falls: a tom, a kick. (One that goes on as a note after its noise is a bass or a
    // lead with a drum in it, by the notes it is played at)
    if (fall >= 5 && (sustain < 6 || Math.abs(bend(0) - bend(last)) >= 5)) return 'Drums';
    if (sustain === 0 && steps.filter(noisy).reduce((n, s) => n + s.frames, 0) * 2 > frames) return 'Drums';
  }
  const round = once ? steps : held, pitches = [...new Set(round.filter(s => !s.abs).map(s => s.pitch))];
  // (one way all the time: a sweep and not a chord)
  const sweep = pitches.length > 5 && [1, -1].some(d => pitches.every((p, k) => !k || (p - pitches[k - 1]) * d > 0));
  if (sweep && Math.abs(pitches[0] - pitches[pitches.length - 1]) >= 24) return 'Effects';
  if (!once && pitches.length > 1 && !sweep) {
    const each = stepFrames(round) / round.length;
    // (an octave to and fro slowly is a bass line that runs by itself, not a chord)
    if (pitches.length > 2 ? each <= 8 : each <= 3) return 'Chords';
  }
  if (Math.abs(bend(0) - bend(last)) >= 24) return 'Effects';
  if ((attack >= 6 && release >= 9 && sustain >= 5) || (attack >= 9 && sustain > 0)) return 'Pads';
  return 'tone';
}

/** a plain tone's kind by the notes it is played at (1-96, none: it is not known), and by what basses and leads often have
 *  where the notes do not say it */
function byNotes(i: TrkInstrument, notes: readonly number[]): TrkInsKind | null {
  const up = heldSteps(i).filter(s => !s.abs).reduce((m, s) => Math.min(m, s.pitch), 48);
  if (notes.length) {
    const mid = [...notes].sort((a, b) => a - b)[notes.length >> 1] + (up === 48 ? 0 : up);
    // (to G#2, and from D-3 on)
    if (mid <= 33) return 'Bass';
    if (mid >= 39) return 'Lead';
  }
  const { filter: f, vibrato: v } = i, cut = f.cutoff.points;
  // a filter that lets the lows through and shuts as the note begins plucks a bass; what swings is a melody
  const plucked = f.use === 'own' && f.mode === 1 && cut.length > 1 && cut[0].v > cut[cut.length - 1].v && cut[cut.length - 1].v <= 0x100, swings = v.speed > 0 && v.depth > 0;
  if (plucked !== swings) return plucked ? 'Bass' : 'Lead';
  return !notes.length && i.steps.some(s => s.wave & WAVE.ring) ? 'Lead' : null;
}

/** The kind an instrument is of; `notes`: those it is played at (trkNotesOf). Null: it cannot be told. */
export function trkInstrumentKind(i: TrkInstrument, notes: readonly number[] = []): TrkInsKind | null {
  const name = byName(i.name);
  if (name) return name;
  const sound = bySound(i);
  return sound === 'silent' ? null : sound === 'tone' ? byNotes(i, notes) : sound;
}

/** The notes each instrument of a song is played at in its scenes, as they sound (with the semitones a cell is moved), in
 *  the voices; a pattern that is in no scene counts as it is written. */
export function trkNotesOf(song: TrkSong): number[][] {
  const out: number[][] = song.instruments.map(() => []), voices = trkVoices(song), used = new Set<number>();
  const add = (pattern: number, by: number) => {
    let ins = 0;
    for (const r of song.patterns[pattern].rows) {
      if (r.ins) ins = r.ins;
      if (r.note && r.note <= NOTE_MAX && ins) out[ins - 1]?.push(Math.max(1, Math.min(NOTE_MAX, r.note + by)));
    }
  };
  // (one that is the samples' alone has no instrument's number in it)
  for (const s of song.scenes) s.cells.forEach((c, ch) => { if (!c) return; used.add(c.pattern); if (ch < voices) add(c.pattern, c.transpose); });
  song.patterns.forEach((_, k) => { if (!used.has(k)) add(k, 0); });
  return out;
}
