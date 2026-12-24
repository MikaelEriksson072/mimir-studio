/* SidTracker's demo song (spec 10.10): "Ratatosk", written for Mimir to show what the tracker does. It is in
 * D minor, 125 beats a minute, for one 8580.
 *
 * Three voices do the work of six, as they always have: the first is the bass with the drums in it (a note that begins
 * as a bass drum or a snare goes on as the bass), the second has the chords as arpeggios, the third the tune. The
 * filter opens over the whole intro; tune notes glide and take their vibrato late; one scene lays the drums on the
 * samples' channel, with the third voice held still under them so that an 8580 plays them loud.
 *
 * All scenes are whole bars of sixteen rows in the one key, over two rounds of four chords that fit each other: Dm Bb F C
 * and Bb C Dm F (or C); the clips of one round are each other's harmony, and those of the two together stay in key.
 *
 * The patterns are written a bar a line. A token is a row: `.` nothing, `=` the gate let go, `D-2` a note with the
 * pattern's own instrument, `D-2k` with the one whose letter follows (`BAND` below), a letter alone that instrument at
 * C-4 (a drum), and `/320` after any of them a command.
 */
import { trkPreset, trkPresetSamples } from './presets';
import { emptyRow, newSong, noteOf, tidySong, type TrkCell, type TrkInstrument, type TrkPattern, type TrkRow, type TrkSong } from './song';

/** a preset with a name of its own here and what is changed in it */
const as = (preset: string, name: string, more: Partial<TrkInstrument> = {}): TrkInstrument => ({ ...trkPreset(preset), name, ...more });

/** the instruments, by the letter the patterns call them; their numbers are the order they are in */
const BAND: Record<string, () => TrkInstrument> = {
  b: () => as('Pulse bass', 'Bass', { ad: 0x07, sr: 0x69 }),
  k: () => as('Bass with kick', 'Bass with kick', { ad: 0x09 }),
  s: () => as('Bass with snare', 'Bass with snare', { ad: 0x09 }),
  K: () => as('Kick', 'Kick'),
  S: () => as('Snare', 'Snare'),
  H: () => as('Closed hat', 'Closed hat'),
  O: () => as('Open hat', 'Open hat'),
  m: () => as('Minor chord', 'Minor stab', { ad: 0x09, sr: 0x46 }),
  M: () => as('Major chord', 'Major stab', { ad: 0x09, sr: 0x46 }),
  v: () => as('Seventh chord', 'Seventh stab', { ad: 0x09, sr: 0x46 }),
  l: () => as('PWM lead', 'Lead', { sr: 0xa9 }),
  // (the first note of the intro opens the filter over four bars, the others go through it as it stands)
  q: () => as('Pluck', 'Pluck, filter opens', { filter: { use: 'own', mode: 1, resonance: 8, cutoff: { points: [{ t: 0, v: 0x50 }, { t: 192, v: 0x140 }, { t: 384, v: 0x600 }], loop: -1 } } }),
  Q: () => as('Pluck', 'Pluck, filter shuts', { filter: { use: 'own', mode: 1, resonance: 8, cutoff: { points: [{ t: 0, v: 0x500 }, { t: 192, v: 0x160 }, { t: 384, v: 0x48 }], loop: -1 } } }),
  j: () => as('Pluck', 'Pluck', { filter: { ...trkPreset('Pluck').filter, use: 'join' } }),
  e: () => as('Thin lead', 'Echo', { ad: 0x08, sr: 0x04 }),
  w: () => as('Whistle', 'Whistle'),
  u: () => as('Sub bass', 'Sub bass'),
  n: () => as('Minor, slow', 'Minor pad', { ad: 0x6a, sr: 0x79 }),
  N: () => as('Major, slow', 'Major pad', { ad: 0x6a, sr: 0x79 }),
  a: () => as('Acid bass', 'Acid bass', { filter: { ...trkPreset('Acid bass').filter, resonance: 12 } }),
  r: () => as('Riser', 'Riser', { filter: trkPreset('Pluck').filter }),
  x: () => as('Sample boost', 'Sample boost'),
};
const LETTERS = Object.keys(BAND);

/** a pattern from its lines, its notes with the instrument `own` unless they say another */
function pattern(name: string, own: string, ...lines: string[]): TrkPattern {
  const rows = lines.join(' ').split(/[\s|]+/).filter(Boolean).map((token): TrkRow => {
    const [what, command = ''] = token.split('/'), row = emptyRow();
    const m = /^([A-G][-#]\d)?([a-zA-Z]?)$/.exec(what);
    if (what === '=') row.note = noteOf('===')!;
    else if (what !== '.') {
      if (!m) throw new Error(`${name}: ${token} is no row`);
      row.note = noteOf(m[1] ?? 'C-4')!; row.ins = LETTERS.indexOf(m[2] || own) + 1;
    }
    if (command) { row.cmd = parseInt(command[0], 16); row.arg = parseInt(command.slice(1), 16); }
    return row;
  });
  return { name, rows };
}
/** the same notes so many rows later, on another instrument: an echo, quiet where a new bar's chord begins */
function echo(p: TrkPattern, name: string, letter: string, late: number): TrkPattern {
  return { name, rows: p.rows.map((_, i) => (i % 16 < late || !p.rows[i - late].note ? emptyRow() : { ...emptyRow(), note: p.rows[i - late].note, ins: LETTERS.indexOf(letter) + 1 })) };
}
/** a pattern for the samples' channel: K S H X the four samples, X the orchestra's hit */
function samples(name: string, ...lines: string[]): TrkPattern {
  const rows = lines.join(' ').split(/[\s|]+/).filter(Boolean).map(t => ({ ...emptyRow(), ...(t === '.' ? {} : { note: noteOf('C-4')!, ins: 'KSHX'.indexOf(t) + 1 }) }));
  // (the volume at its middle, where the samples swing about: the voices stay as loud between two of them)
  rows[0] = { ...rows[0], cmd: 0xd, arg: 8 };
  return { name, rows };
}

const PLUCKS = [
  'D-4 A-4 D-5 F-5 | A-4 D-5 F-5 A-4 | D-5 A-4 F-5 D-5 | A-4 D-5 F-5 E-5',
  'A#3 F-4 A#4 D-5 | F-4 A#4 D-5 F-4 | A#4 F-4 D-5 A#4 | F-4 A#4 D-5 C-5',
  'A-3 F-4 A-4 C-5 | F-4 A-4 C-5 F-4 | A-4 F-4 C-5 A-4 | F-4 A-4 C-5 D-5',
  'G-3 E-4 G-4 C-5 | E-4 G-4 C-5 E-4 | G-4 E-4 C-5 G-4 | E-4 G-4 C-5 E-5',
];
const pluck = (name: string, first: string): TrkPattern => pattern(name, 'j', PLUCKS[0].replace('D-4', `D-4${first}`), ...PLUCKS.slice(1));

/** the patterns by the name the scenes have them by. The first voice's begin with the song's volume (D0D): the scene
 *  with samples has it at the middle */
function patterns(): Record<string, TrkPattern> {
  const opening = pluck('Plucks, opening', 'q');
  return {
    // ---- the bass and the drums
    beat0: pattern('Drums, first', 'K',
      'K/D0D . . . | H . . . | K . . . | H . . .',
      'K . . . | H . . . | K . . . | H . H .',
      'K . . H | H . . . | K . . H | H . . .',
      'K . . H | S . H . | K . S . | S S S S'),
    beat1: pattern('Bass, groove', 'b',
      'D-2k/D0D . D-2 H | D-2s . D-3 D-2 | D-2k D-2k H D-3 | D-2s . H A-2',
      'A#1k . A#1 H | A#1s . A#2 A#1 | A#1k A#1k H A#2 | A#1s . H F-2',
      'F-2k . F-2 H | F-2s . F-3 F-2 | F-2k F-2k H F-3 | F-2s . H E-2',
      'C-2k . C-2 H | C-2s . C-3 C-2 | C-2k C-2k H C-3 | C-2s . S C-2s'),
    beat2: pattern('Bass, lift', 'b',
      'A#1k/D0D . A#1 A#1 | A#2k . A#1 H | A#1k . A#1 A#1 | A#2k . A#1 H',
      'A#1k . A#1 A#1 | A#2k . A#1 H | A#1k . A#1 A#1 | A#2k . F-2 A#1',
      'C-2k . C-2 C-2 | C-3k . C-2 H | C-2k . C-2 C-2 | C-3k . C-2 H',
      'C-2k . C-2 C-2 | C-3s . C-2 S | C-2s . C-2s . | C-3s S S S'),
    beat3: pattern('Bass, chorus', 'b',
      'A#1k/D0D . A#2 A#1 | A#1s . A#2 O | A#1k . A#2k A#1 | A#1s . A#2 O',
      'C-2k . C-3 C-2 | C-2s . C-3 O | C-2k . C-3k C-2 | C-2s . C-3 O',
      'D-2k . D-3 D-2 | D-2s . D-3 O | D-2k . D-3k D-2 | D-2s . D-3 O',
      'F-2k . F-3 F-2 | F-2s . F-3 O | F-2k . F-3k F-2 | F-2s . C-3 H',
      'A#1k . A#2 A#1 | A#1s . A#2 O | A#1k . A#2k A#1 | A#1s . A#2 O',
      'C-2k . C-3 C-2 | C-2s . C-3 O | C-2k . C-3k C-2 | C-2s . C-3 O',
      'D-2k . D-3 D-2 | D-2s . D-3 O | D-2k . D-3k D-2 | D-2s . D-3 O',
      'C-2k . C-3 C-2 | C-2s . C-3 O | C-2k . C-2s . | C-2s S S C-2s'),
    low: pattern('Bass, break', 'u',
      'D-2/D0D . . . | . . . . | . . . . | D-2 . A-2 .',
      'A#1 . . . | . . . . | . . . . | A#1 . F-2 .',
      'F-2 . . . | . . . . | . . . . | F-2 . C-3 .',
      'C-2 . . . | . . . . | . . . . | C-2 . E-2 .'),
    acid: pattern('Bass, acid', 'a',
      'D-2/D0D . D-3 D-2 | . D-2 F-2/308 . | D-2 D-3 . D-2 | C-3 . D-3/308 A-2',
      'A#1 . A#2 A#1 | . A#1 D-2/308 . | A#1 A#2 . A#1 | F-2 . A#2/308 F-2',
      'F-2 . F-3 F-2 | . F-2 A-2/308 . | F-2 F-3 . F-2 | C-3 . F-3/308 C-3',
      'C-2 . C-3 C-2 | . C-2 E-2/308 . | C-2 C-3 . C-2 | G-2 . C-3/308 E-2'),
    beat4: pattern('Bass, rise', 'b',
      'A#1k/D0D . A#1 . | A#1k . A#1 . | A#1k . A#1 . | A#1k . A#1 .',
      'A#1k . A#1 . | A#1k . A#1 S | A#1k . A#1 . | A#1k . S S',
      'C-2k . C-2s . | C-2k . C-2s . | C-2k . C-2s . | C-2k . C-2s .',
      'C-2s . C-2s S | C-2s . C-2s S | C-2s S S S | C-2s S S S'),
    // (no filter of its own on this voice: it is the plucks' that shuts)
    beat5: pattern('Drums, last', 'u',
      'K/D0D . D-2 . | S . D-2 H | K . D-2 . | S . A-1 H',
      'K . A#1 . | S . A#1 H | K . A#1 . | S . F-1 H',
      'K . F-2 . | . . H . | K . F-2 . | . . H .',
      'K . C-2 . | . . . . | . . . . | = . . .'),
    // ---- the chords
    opening,
    closing: pluck('Plucks, shutting', 'Q'),
    stabs: pattern('Chords, verse', 'M',
      'D-4m . . . | D-4m . . D-4m | . . D-4m . | D-4m . . .',
      'A#3 . . . | A#3 . . A#3 | . . A#3 . | A#3 . . .',
      'F-4 . . . | F-4 . . F-4 | . . F-4 . | F-4 . . .',
      'C-4 . . . | C-4 . . C-4 | . . C-4 . | C-4 . C-4v .'),
    climb: pattern('Chords, lift', 'M',
      'A#3 . . A#3 | . . A#3 . | A#3 . . A#3 | . . A#3 .',
      'A#3 . . A#3 | . . A#3 . | D-4m . . D-4m | . . D-4m .',
      'C-4 . . C-4 | . . C-4 . | C-4 . . C-4 | . . C-4 .',
      'C-4 . C-4 . | C-4 . C-4 . | C-4v . C-4v . | C-4v C-4v C-4v C-4v'),
    drive: pattern('Chords, chorus', 'M',
      'A#3 . . A#3 | . . A#3 . | A#3 . A#3 A#3 | . . A#3 .',
      'C-4 . . C-4 | . . C-4 . | C-4 . C-4 C-4 | . . C-4 .',
      'D-4m . . D-4m | . . D-4m . | D-4m . D-4m D-4m | . . D-4m .',
      'F-4 . . F-4 | . . F-4 . | F-4 . F-4 F-4 | . . F-4 .',
      'A#3 . . A#3 | . . A#3 . | A#3 . A#3 A#3 | . . A#3 .',
      'C-4 . . C-4 | . . C-4 . | C-4 . C-4 C-4 | . . C-4 .',
      'D-4m . . D-4m | . . D-4m . | D-4m . D-4m D-4m | . . D-4m .',
      'C-4 . . C-4 | . . C-4 . | C-4 . C-4 C-4 | C-4 . C-4 .'),
    pad: pattern('Chords, break', 'N',
      'D-3n . . . | . . . . | . . . . | . . . .',
      'A#2 . . . | . . . . | . . . . | . . . .',
      'F-3 . . . | . . . . | . . . . | . . . .',
      'C-3 . . . | . . . . | . . . . | . . . .'),
    riser: pattern('Riser', 'r', 'C-4 . . .' + ' .'.repeat(56), '= . . .'),
    // ---- the tune
    echoes: echo(opening, 'Echo of the plucks', 'e', 3),
    calls: pattern('Tune, calls', 'l',
      '. . . . | . . . . | . . . . | . . . .',
      '. . . . | . . . . | F-5 . D-5 . | C-5 . D-5 =',
      '. . . . | . . . . | . . . . | . . . .',
      '. . . . | . . . . | E-5 . C-5 . | G-4 . A-4 .'),
    verse: pattern('Tune, verse', 'l',
      '= . A-4 . | D-5 . . . | . . C-5 . | A-4 . G-4 .',
      'F-4 . . . | . . G-4 . | F-4 . D-4 . | . . = .',
      '. . A-4 . | C-5 . . . | . . D-5 . | C-5 . A-4 .',
      'G-4 . . . | . . A-4 . | G-4 . E-4 . | . . = .',
      '. . A-4 . | D-5 . . . | . . E-5 . | F-5 . E-5 .',
      'D-5 . . . | . . F-5/360 . | D-5 . A#4 . | . . = .',
      '. . C-5 . | F-5 . . . | . . E-5 . | C-5 . A-4 .',
      'G-4 . . . | C-5 . . . | E-5/330 . . . | . . = .'),
    lift: pattern('Tune, lift', 'l',
      'D-5 . F-5 . | D-5 . A#4 . | D-5 . F-5 . | A#5 . . .',
      'F-5 . . . | D-5 . F-5 . | A#5 . A-5 . | F-5 . . .',
      'E-5 . G-5 . | E-5 . C-5 . | E-5 . G-5 . | C-6 . . .',
      'G-5 . . . | E-5 . G-5 . | C-6 . A#5 . | G-5 . E-5 .'),
    chorus: pattern('Tune, chorus', 'l',
      'F-5 . . F-5 | . . D-5 . | F-5 . . . | G-5 . A-5 .',
      'G-5 . . . | . . E-5 . | C-5 . . . | D-5 . E-5 .',
      'F-5 . . F-5 | . . E-5 . | D-5 . . . | A-4 . C-5 .',
      'A-5/380 . . . | . . G-5 . | F-5 . . . | C-5 . D-5 .',
      'F-5 . . F-5 | . . D-5 . | F-5 . . . | G-5 . A-5 .',
      'C-6/380 . . . | . . A-5 . | G-5 . . . | E-5 . G-5 .',
      'A-5 . . . | . . F-5 . | D-5 . . . | E-5 . F-5 .',
      'G-5 . . F-5 | . . D-5 . | E-5 . . . | . . = .'),
    whistle: pattern('Tune, break', 'w',
      'D-5 . . . | . . . . | A-5/360 . . . | . . G-5 .',
      'F-5 . . . | . . . . | D-5 . . . | . . . .',
      'C-5 . . . | . . . . | F-5/360 . . . | . . D-5 .',
      'E-5 . . . | . . . . | C-5 . . . | . . . .',
      'D-5 . . . | . . . . | A-5/360 . . . | . . C-6 .',
      'A#5 . . . | . . A-5 . | F-5 . . . | D-5 . . .',
      'A-5 . . . | . . G-5 . | F-5 . . . | C-5 . . .',
      'E-5 . . . | . . D-5 . | E-5 . . . | . . . .'),
    boost: pattern('Sample boost', 'x', 'x', '.' + ' .'.repeat(62)),
    rise: pattern('Tune, rise', 'l',
      'A#4 . D-5 . | F-5 . D-5 . | A#4 . D-5 . | F-5 . D-5 .',
      'D-5 . F-5 . | A#5 . F-5 . | D-5 . F-5 . | A#5 . F-5 .',
      'E-5 . G-5 . | C-6 . G-5 . | E-5 . G-5 . | C-6 . G-5 .',
      'G-5 E-5 C-5 E-5 | G-5 E-5 C-5 E-5 | G-5 . A-5 . | A#5 . C-6 .'),
    finale: pattern('Tune, finale', 'l',
      'D-6 . . D-6 | . . A#5 . | D-6 . . C-6 | A#5 . A-5 .',
      'G-5 . . . | . . E-5 . | G-5 . . A-5 | G-5 . E-5 .',
      'F-5 . . F-5 | . . E-5 . | D-5 . F-5 . | A-5 . C-6 .',
      'A-5 . . . | . . G-5 . | F-5 . . G-5 | F-5 . C-5 .',
      'D-6 . . D-6 | . . A#5 . | D-6 . . C-6 | A#5 . A-5 .',
      'C-6 . . . | . . A-5 . | G-5 . . A-5 | G-5 . E-5 .',
      'F-5 . A-5 . | D-6/380 . . . | . . C-6 . | A-5 . F-5 .',
      'G-5 . . F-5 | . . E-5 . | C-5 . . . | . . = .'),
    farewell: pattern('Tune, last', 'l',
      'D-5 . . . | . . . . | . . C-5 . | A-4 . G-4 .',
      'F-4 . . . | . . . . | . . = . | . . . .',
      '. . A-4 . | C-5 . . . | . . A-4 . | F-4 . A-4 .',
      'G-4 . . . | . . . . | . . . . | = . . .'),
    // ---- the samples
    digi: samples('Sampled drums',
      'X . H . | S . H K | . K H . | S . H H',
      'K . H . | S . H K | . K H . | S . K H',
      'X . H . | S . H K | . K H . | S . H H',
      'K . H . | S . K . | S . K S | S K S S'),
  };
}

/** The song: ten scenes that follow each other as it is played, and the clips of a live set. */
export function trkDemoSong(): TrkSong {
  const made = patterns(), names = Object.keys(made);
  const cell = (name: string): TrkCell | null => {
    if (!name) return null;
    if (!made[name]) throw new Error(`no pattern is called ${name}`);
    return { pattern: names.indexOf(name), transpose: 0 };
  };
  const scene = (name: string, rows: number, ...cells: string[]) => ({ name, rows, cells: [0, 1, 2, 3].map(i => cell(cells[i] ?? '')) });
  return tidySong({
    ...newSong(), title: 'Ratatosk', author: 'Mimir', released: '2026 Mimir Studio',
    models: [8580, 8580], speed: [6, 6], volume: 13, beat: 4, bar: 16,
    instruments: LETTERS.map(l => BAND[l]()), samples: trkPresetSamples(), patterns: Object.values(made),
    scenes: [
      scene('Intro', 64, 'beat0', 'opening', 'echoes'),
      scene('Groove', 64, 'beat1', 'stabs', 'calls'),
      scene('Verse', 128, 'beat1', 'stabs', 'verse'),
      scene('Lift', 64, 'beat2', 'climb', 'lift'),
      scene('Chorus', 128, 'beat3', 'drive', 'chorus'),
      scene('Break', 128, 'low', 'pad', 'whistle'),
      scene('Samples', 64, 'acid', 'stabs', 'boost', 'digi'),
      scene('Rise', 64, 'beat4', 'riser', 'rise'),
      scene('Finale', 128, 'beat3', 'drive', 'finale'),
      scene('Outro', 64, 'beat5', 'closing', 'farewell'),
    ],
    // (round again from the groove: the intro is heard once)
    loop: 1,
  });
}
