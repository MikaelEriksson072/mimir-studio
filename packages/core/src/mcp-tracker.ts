/* =====================================================================
 * SidTracker's tools for an AI client over MCP (spec 13.11, 10.10): reading the song that is open there, making and
 * changing its instruments, patterns, scenes and tempo, the ready-made sounds, how it sounds in numbers, playing it to
 * the user, and its files.
 *
 * tracker_edit is given what the song is to have, not the presses that make it: an instrument, a pattern, a scene as
 * they are to be, by their numbers. It is one step of Undo and all or nothing: everything that is wrong in a call is
 * said at once, and then nothing of it is made. How notes and instruments are written is mcp-tracker-form.ts.
 *
 * Nothing here touches the tracker or plays: the window has the song, shows a change to the user and makes it, plays and
 * asks for files (apps/desktop, lib/mcp-tracker.ts).
 * ===================================================================== */
import { args, count, obj, type McpAnswer, type McpTool } from './mcp-base';
import { TRK_MODES, trkBlankInstrument, trkInstrumentOf, trkInstrumentText, trkLine, trkNo, trkNoteOf, trkNotesText, trkNumberOf, trkRowsOf, trkWaveText, trkWhole, type Wrong } from './mcp-tracker-form';
import { trkCleanUp, trkCountUses, trkDeleteInstrument, trkDeleteSample, trkDeleteScene, trkFreeName, trkResizePattern, trkSetSids, trkSpeedOf, trkTempoOf } from './tracker/edit';
import { trkHeard, trkRowFrames } from './tracker/heard';
import { TRK_FAINT_DB, TRK_SILENT_DB, type TrkInstrumentHeard, type TrkSceneHeard, type TrkSongHeard } from './tracker/listen';
import { ROW_PARTS, TRK_MOVE_KINDS, trkClearMoves, trkSameMoves, type TrkMoveKind } from './tracker/moves';
import { TRK_PRESET_GROUPS, TRK_PRESETS, trkPresetSamples } from './tracker/presets';
import {
  BEND_MAX, CMD, CUTOFF_MAX, INSTRUMENTS_MAX, isSidAddress, newPattern, newScene, NOTE_MAX, NOTE_OFF, noteName, PATTERN_ROWS_MAX, PATTERNS_MAX, POINTS_MAX, PULSE_MAX, SAMPLES_MAX, SCENE_ROWS_MAX, SCENES_MAX, SPEED_MAX, SPEED_MIN,
  STEP_FRAMES_MAX, STEPS_MAX, trkBends, trkBpm, trkClock, TRK_COMMANDS, trkFrame, trkVoices, trkWithMoves, TUNE_MAX, type TrkCell, type TrkInstrument, type TrkPattern, type TrkSample, type TrkScene, type TrkSong,
} from './tracker/song';

/** the most of each in one call, and the most lines of each in an overview */
export const MCP_TRACKER_LIMITS = { items: 64, scenes: SCENES_MAX, details: 32, lines: 120, problems: 40 } as const;
/** what tracker_play and tracker_file can be told to do */
export const MCP_TRACKER_PLAY = ['song', 'loop', 'note', 'stop'] as const;
export const MCP_TRACKER_FILE = ['new', 'demo', 'open', 'save', 'save_as', 'export', 'library'] as const;
export const MCP_TRACKER_EXPORT = ['sid', 'prg', 'asm', 'wav'] as const;
export type McpTrackerPlay = typeof MCP_TRACKER_PLAY[number];
export type McpTrackerFile = typeof MCP_TRACKER_FILE[number];
export type McpTrackerExport = typeof MCP_TRACKER_EXPORT[number];

const READY_SAMPLES = ['Kick', 'Snare', 'Hat', 'Hit'];
const NO = { type: ['string', 'integer'], description: 'Its number as the tracker shows it: two hexadecimal digits as a text ("01", "0A")' };
const NUMBER = { type: 'integer', minimum: 1 };
const curve = (what: string, lo: number, hi: number, type: 'integer' | 'number' = 'integer') => ({
  type: ['object', type], description: `${what} (${lo} to ${hi}): {"points": [[frame, value], …], "loop": n}, straight lines between the points, the first at frame 0, at most ${POINTS_MAX}, 50 frames a second. loop: the number of the point it goes on from after the last (from 1; 0 or left out: it stays at the last). Or a number alone: it stands still`,
  properties: { points: { type: 'array', items: { type: 'array', items: { type: 'number' } } }, loop: { type: 'integer' } }, additionalProperties: false,
});
const COMMANDS = TRK_COMMANDS.map(c => `${c.cmd.toString(16).toUpperCase()} ${c.name.toLowerCase()} (${c.arg})`).join('; ');

export const MCP_TRACKER_TOOLS: readonly McpTool[] = [
  {
    name: 'tracker_song', title: 'SidTracker: the song',
    description: [
      'The song open in SidTracker, Mimir\'s music editor for the C64\'s SID chip: its title, tempo and length, its scenes (the arrangement, played one after the other: a pattern for each voice, and a channel of samples), patterns, instruments and samples with their numbers, whether it is saved, and what is playing. Works with any project open: the song is not part of the project.',
      'With scene, patterns or instruments it gives those in full instead, as tracker_edit takes them: a pattern as its notes, an instrument as its object, and for a scene what sounds at each beat.',
    ].join(' '),
    inputSchema: obj({
      scene: { ...NUMBER, description: 'A scene\'s number: the scene with its patterns\' notes, and the notes that sound together at each beat' },
      patterns: { type: 'array', maxItems: MCP_TRACKER_LIMITS.details, items: { type: 'integer' }, description: 'The numbers of patterns to give the notes of' },
      instruments: { type: 'array', maxItems: MCP_TRACKER_LIMITS.details, items: NO, description: 'The numbers of instruments to give in full ("01")' },
    }),
  },
  {
    name: 'tracker_sounds', title: 'SidTracker: ready-made sounds',
    description: 'SidTracker\'s ready-made instruments (basses, leads, chords, pads, drums, effects) and samples, each with what it is, and how music for the SID is put together. tracker_edit takes one by its name ("from"), as it is or to change. With name: that one in full, an example of how a sound is made.',
    inputSchema: obj({ name: { type: 'string', description: 'A ready-made instrument\'s name, to see all of it' } }),
  },
  {
    name: 'tracker_edit', title: 'SidTracker: compose',
    description: [
      'Make or change music in the song open in SidTracker: its tempo and title, instruments, samples, patterns of notes, and scenes. Say what is to be there; a thing is named by its number, one more than the last (or no number) makes a new one, and what is left out stays as it is. All of a call is one step the user can undo, and all or nothing: if anything in it is wrong nothing is made, and the answer lists all that is wrong.',
      `How notes are written: a text with one token a row. C-4 is a note (C-0 to B-7, sharps C#4, flats Eb4; A-4 is 440 Hz), C-4:05 the note with instrument 05, C-4:05:40F with a command too, C-4::40F with a command alone, "." nothing (the note before sounds on), "=" lets the note go (its release), ".*12" twelve such rows. Instruments and commands are hexadecimal, as the tracker shows them. "|" is only for the eye. A line may begin with the number of its first row ("16:"), which is checked: use it, one bar a line. Example, two bars of 16 rows: "0: C-2:01 . . . | G-2 . . . | C-3 . . . | G-2 . . .\\n16: C-2 . . . | = . . . | .*8".`,
      'A voice plays one note at a time and an instrument is a voice\'s whole sound, so chords are arpeggios within an instrument (its steps) or notes on several voices, and drums share a voice with the bass or an arpeggio. A pattern shorter than its scene goes round. In the channel of samples the number after the note is a sample\'s, and C-4 plays it as it was recorded.',
      `Commands: ${COMMANDS}.`,
      'Depending on the user\'s setting the change is refused, made at once, or shown to the user in Mimir first; give a reason. You cannot hear it: tracker_listen measures how it sounds, and tracker_play plays it to the user.',
    ].join(' '),
    inputSchema: obj({
      song: {
        ...obj({
          title: { type: 'string', description: 'At most 32 characters, as author and released: a .sid has no more' }, author: { type: 'string' }, released: { type: 'string', description: 'Year and group or publisher ("2026 Mimir")' },
          bpm: { type: 'number', description: 'Beats a minute. A row lasts whole frames, so the nearest tempo there is is taken, and said' },
          frames_per_row: { type: ['integer', 'array'], items: { type: 'integer' }, description: `In place of bpm: frames a row (${SPEED_MIN}-${SPEED_MAX}; 6 is 125 beats a minute at 4 rows a beat), or two numbers for even and odd rows` },
          swing: { type: 'integer', minimum: 0, description: 'With bpm: so many frames longer the even rows are, the odd ones as much shorter' },
          rows_per_beat: { type: 'integer', minimum: 1, maximum: 16 }, rows_per_bar: { type: 'integer', minimum: 1, maximum: 64 },
          volume: { type: 'integer', minimum: 0, maximum: 15 }, clock: { type: 'string', enum: ['pal', 'ntsc'] },
          sids: { type: 'integer', enum: [1, 2], description: 'One SID (3 voices) or two (6)' }, models: { type: 'array', maxItems: 2, items: { type: 'integer', enum: [6581, 8580] }, description: 'The SID\'s model, for each' },
          second_sid: { type: 'string', description: 'The second SID\'s address: "$de00" in a new song, where VICE has an extra SID until it is told otherwise; "$d420" is where most stereo tunes have it' },
          loop: { type: 'integer', minimum: 0, description: 'The scene the song goes on from after its last (0: it ends)' },
        }), description: 'The song as a whole',
      },
      instruments: {
        type: 'array', maxItems: MCP_TRACKER_LIMITS.items, description: 'Instruments to make or change',
        items: obj({
          number: NO,
          from: { type: 'string', description: 'What it is to begin as: a ready-made sound\'s name (tracker_sounds: "Pulse bass") or an instrument\'s number ("02"); the rest of the object then changes that' },
          name: { type: 'string' },
          attack: { type: 'integer', description: '0 at once (2 ms) to 15 (8 s)' }, decay: { type: 'integer', description: '0 (6 ms) to 15 (24 s)' }, sustain: { type: 'integer', description: 'The level held, 0-15 (0: it dies away)' }, release: { type: 'integer', description: '0 (6 ms) to 15 (24 s)' },
          restart: { type: 'string', enum: ['hard', 'soft', 'legato'], description: 'What a new note does to the envelope: hard empties it two frames before, so that each attack is the same (most sounds); soft lets the gate go for them; legato: only the pitch changes' },
          test: { type: 'boolean', description: 'The first frame with the test bit: the wave starts from its beginning, a click for drums and basses' },
          steps: {
            type: 'array', maxItems: STEPS_MAX, description: 'The waveform and pitch, frame by frame: one step that is held for a plain tone, three for an arpeggio, noise and falling pulses for a drum. Replaces all steps',
            items: obj({
              frames: { type: 'integer', description: `How long, 1-${STEP_FRAMES_MAX} (50 a second)` },
              wave: { type: ['string', 'integer'], description: '"tri", "saw", "pulse", "noise" or "none", with "+sync", "+ring", "+test", "+off" (the gate let go) after it; or $d404\'s value, "$41"' },
              pitch: { type: ['integer', 'string'], description: 'Semitones from the note (-48 to 48), or a note it always has, as a drum ("C-3")' },
              filter: { type: 'string', enum: [...TRK_MODES], description: 'What the filter lets through while the step lasts, for an instrument that goes through it ("band" for a frame of a drum over a bass with "low"). Left out or "off": as filter.mode has it' },
            }),
          },
          step_loop: { type: 'integer', description: 'The number of the step it goes on from after the last (from 1; 0 or left out: the last is held)' },
          pulse: curve('The pulse width, 2048 a square', 0, PULSE_MAX), pulse_goes_on: { type: 'boolean', description: 'The pulse width goes on over the notes, and does not begin anew at each' },
          vibrato: { ...obj({ speed: { type: 'integer', description: 'Frames each way, 0-63 (0: none)' }, depth: { type: 'integer', description: '0-15' }, delay: { type: 'integer', description: 'Frames before it begins, 0-255' } }) },
          tune: { type: 'integer', description: `Thirty-seconds of a semitone out of tune, -${TUNE_MAX} to ${TUNE_MAX}: two voices a little apart sound wide` },
          bend: curve('The pitch on its way, in semitones from the note', -BEND_MAX / 32, BEND_MAX / 32, 'number'),
          filter: { ...obj({ use: { type: 'string', enum: ['off', 'own', 'join'], description: 'own: through the SID\'s one filter, which follows this instrument; join: through it as another voice has set it; off: past it' }, mode: { type: 'string', enum: [...TRK_MODES] }, resonance: { type: 'integer', description: '0-15' }, cutoff: curve('The cutoff', 0, CUTOFF_MAX) }) },
        }),
      },
      samples: {
        type: 'array', maxItems: SAMPLES_MAX, description: 'Samples to make from the ready-made ones, or to change',
        items: obj({ number: NO, from: { type: 'string', enum: READY_SAMPLES, description: 'The ready-made sample a new one is' }, name: { type: 'string' }, rate: { type: 'integer', description: 'Samples a second at C-4, 1000-9000' }, gain: { type: 'integer', description: 'Percent, 0-800' }, dither: { type: 'boolean' } }),
      },
      patterns: {
        type: 'array', maxItems: MCP_TRACKER_LIMITS.items, description: 'Patterns to make or change: the notes of one voice',
        items: obj({
          number: { ...NUMBER, description: 'Its number, from 1' }, name: { type: 'string' },
          rows: { type: 'integer', description: `Its length, 1-${PATTERN_ROWS_MAX} (left out: as many as its notes, 64 for one with none)` },
          notes: { type: ['string', 'array'], items: { type: 'string' }, description: 'Its notes, a token a row, all of the pattern (or from the row "at" says)' },
          at: { type: 'integer', minimum: 0, description: 'The row (from 0) the notes are put from; the pattern\'s other rows stay' },
          instrument: { ...NO, description: 'The instrument (or sample) of those notes that name none' },
          copy: { ...NUMBER, description: 'Begin as a copy of this pattern' }, transpose: { type: 'integer', description: 'All its notes moved so many semitones, last of all' },
          movements: { type: 'boolean', description: 'false: what the user did with wheels and knobs as the pattern was recorded is taken away. It stays otherwise, whatever is done to the notes' },
        }),
      },
      scenes: {
        type: 'array', maxItems: MCP_TRACKER_LIMITS.scenes, description: 'Scenes to make or change',
        items: obj({
          number: { ...NUMBER, description: 'Its number, from 1' }, name: { type: 'string' }, rows: { type: 'integer', description: `Its length, 1-${SCENE_ROWS_MAX} (left out in a new one: that of its longest pattern)` },
          voices: { type: 'array', maxItems: 6, items: { type: 'integer', minimum: 0 }, description: 'The number of each voice\'s pattern, voice 1 first (0: none). Voices left out stay as they are' },
          samples: { type: 'integer', minimum: 0, description: 'The pattern of the samples\' channel (0: none)' },
          transpose: { type: 'array', maxItems: 6, items: { type: 'integer' }, description: 'Semitones each voice\'s notes are moved in this scene' },
          copy: { ...NUMBER, description: 'Begin as a copy of this scene (it has the same patterns)' },
        }),
      },
      order: { type: 'array', maxItems: SCENES_MAX, items: NUMBER, description: 'The whole arrangement anew: scene numbers in the order they are to play. One that comes again is a scene more with the same patterns; one left out is taken away' },
      delete: { ...obj({ scenes: { type: 'array', items: NUMBER }, instruments: { type: 'array', items: NO }, samples: { type: 'array', items: NO } }), description: 'Taken away, after all else in the call. The numbers after them move down' },
      clean_up: { type: 'boolean', description: 'true: patterns no scene has, patterns there are two of, and instruments no note has are taken away, last' },
      reason: { type: 'string', description: 'What you make and why, in a sentence the user reads when asked' },
    }),
    write: true,
  },
  {
    name: 'tracker_listen', title: 'SidTracker: how it sounds',
    description: 'How the song in SidTracker sounds, in numbers measured on the sound itself, since you cannot hear it: Mimir plays it silently on its own SID. With scene: each voice\'s level bar by bar, the notes that are as good as silent, and whether it is cut off. With instrument or sound (a ready-made one): one note of it through time, its waveform, pitch, level and brightness. With neither: the whole song, scene by scene. The user hears nothing of it.',
    inputSchema: obj({
      scene: { ...NUMBER, description: 'A scene\'s number' }, instrument: { ...NO, description: 'An instrument\'s number ("01")' }, sound: { type: 'string', description: 'A ready-made instrument\'s name' },
      note: { type: 'string', description: 'The instrument\'s note (C-4)' }, hold: { type: 'integer', minimum: 20, maximum: 8000, description: 'How long the note is held, in milliseconds (500)' },
    }),
  },
  {
    name: 'tracker_play', title: 'SidTracker: play',
    description: 'Play the song in SidTracker to the user: "song" all of it from its start, or on from the scene given; "loop" one scene round and round; "note" one note of an instrument or a ready-made sound; "stop" to be quiet. voices: only these are heard (all when left out). It changes nothing in the song, and is refused only when the user has set Mimir to read only.',
    inputSchema: obj({
      do: { type: 'string', enum: [...MCP_TRACKER_PLAY] }, scene: { ...NUMBER, description: 'The scene\'s number (loop: the one shown when left out)' },
      voices: { type: 'array', maxItems: 7, items: { type: ['integer', 'string'] }, description: 'The voices heard: 1 to 3 (6 with two SIDs) and "samples"' },
      instrument: { ...NO, description: 'note: the instrument\'s number ("01")' }, sound: { type: 'string', description: 'note: or a ready-made instrument\'s name' },
      note: { type: 'string', description: 'note: which (C-4)' }, hold: { type: 'integer', minimum: 20, maximum: 8000, description: 'note: how long, in milliseconds (600)' },
    }, ['do']),
    act: true,
  },
  {
    name: 'tracker_file', title: 'SidTracker: files',
    description: [
      'The song\'s files in SidTracker: "new" an empty song, "demo" the demo song, "open" a song or a .sid the user picks, "save" the song where it is saved, "save_as" where the user says, "export" it as a .sid or .prg with a player, as assembler source or as a .wav, "library" its .sid to the user\'s library in Mimir.',
      'Where a file is read from or written to is always the user\'s to say, in Windows\' own dialog; save writes over the song\'s file. A song with changes that are not saved is never let go without the user saying so. Refused, asked about or done as tracker_edit\'s changes are.',
    ].join(' '),
    inputSchema: obj({
      do: { type: 'string', enum: [...MCP_TRACKER_FILE] }, format: { type: 'string', enum: [...MCP_TRACKER_EXPORT], description: 'export: what to make (sid when left out)' },
      reason: { type: 'string', description: 'Why, in a sentence the user reads when asked' },
    }, ['do']),
    write: true,
  },
];

// ---- words ----------------------------------------------------------------------------------------------------------
const quoted = (name: string): string => (name ? ` "${name}"` : '');
const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));
const some = (list: readonly string[], most: number): string => (list.length > most ? `${list.slice(0, most).join(', ')} and ${list.length - most} more` : list.join(', '));
const time = (seconds: number): string => { const s = Math.round(seconds); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const bpmText = (s: TrkSong): string => trkBpm(s).toFixed(1).replace(/\.0$/, '');
const speedText = (s: TrkSong): string => (s.speed[0] === s.speed[1] ? `${s.speed[0]} frames a row` : `${s.speed[0]} and ${s.speed[1]} frames a row`);
const notesIn = (p: TrkPattern): number => p.rows.filter(r => r.note > 0 && r.note <= NOTE_MAX).length;
const db = (v: number): string => (v <= TRK_SILENT_DB ? 'silent' : v.toFixed(0)), decibels = (v: number): string => (v <= TRK_SILENT_DB ? 'silent' : `${v.toFixed(0)} dB`);
/** the beats of a scene's channel: "voice 1", or "samples" */
const channel = (s: TrkSong, ch: number): string => (ch === trkVoices(s) ? 'samples' : `voice ${ch + 1}`);
const cellText = (c: TrkCell | null): string => (c ? `${c.pattern + 1}${c.transpose ? ` (${signed(c.transpose)})` : ''}` : '-');
const cellsText = (s: TrkSong, x: TrkScene): string => {
  const v = x.cells.slice(0, trkVoices(s)).map(cellText).join('  '), last = x.cells[trkVoices(s)];
  return `patterns ${v}${last ? `, samples ${cellText(last)}` : ''}`;
};
/** an instrument in a few words */
function insText(i: TrkInstrument): string {
  const waves = [...new Set(i.steps.map(x => trkWaveText(x.wave)))], f = i.filter;
  return [
    some(waves, 4), i.steps.length > 1 ? `${i.steps.length} steps${i.stepLoop >= 0 ? ' that go round' : ''}` : '',
    `ADSR ${i.ad >> 4} ${i.ad & 15} ${i.sr >> 4} ${i.sr & 15}`, i.restart === 'hard' ? '' : i.restart, i.vibrato.speed && i.vibrato.depth ? 'vibrato' : '', trkBends(i) ? 'pitch curve' : '',
    f.use === 'off' ? '' : f.use === 'join' ? 'through the filter' : `filter ${TRK_MODES[f.mode & 7]}`,
    f.use !== 'off' && i.steps.some(x => x.filter) ? `${some([...new Set(i.steps.flatMap(x => (x.filter ? [TRK_MODES[x.filter & 7]] : [])))], 3)} in some steps` : '',
  ].filter(Boolean).join(', ');
}
const songSeconds = (s: TrkSong): number => trkRowFrames(s, s.scenes.length - 1).reduce((n, f) => n + f.reduce((a, b) => a + b, 0), 0) * trkFrame(s) / trkClock(s);

// ---- reading --------------------------------------------------------------------------------------------------------
/** how the song stands in the window: its file (null: none yet), whether it has changes that are not in it, and what plays */
export interface McpTrackerState { file: string | null; dirty: boolean; playing: { what: string; scene: number; row: number } | null }

const MOVED: Readonly<Record<TrkMoveKind, string>> = { bend: 'pitch', vibrato: 'vibrato', pulse: 'pulse width', filter: 'filter', cutoff: 'cutoff', resonance: 'resonance' };
/** what the wheels and knobs did as a pattern was recorded, in words; `where`: with the rows it is on */
const movesText = (p: TrkPattern, where = false): string => TRK_MOVE_KINDS.flatMap(k => { const all = p.moves?.[k]; return all?.length ? [`${MOVED[k]}${where ? ` in rows ${some(all.map(m => `${Math.floor(m.points[0].t / ROW_PARTS)}-${Math.ceil(m.points[m.points.length - 1].t / ROW_PARTS) - 1}`), 4)}` : ''}`] : []; }).join('; ');
const patternText = (s: TrkSong, k: number): string => { const p = s.patterns[k]; return `Pattern ${k + 1}${quoted(p.name)}, ${count(p.rows.length, 'row')}${p.moves ? `, with movements of wheels and knobs (${movesText(p, true)})` : ''}:\n${trkNotesText(p.rows, s.beat, s.bar)}`; };
/** the notes that sound together at each beat of a scene, as they are heard: moved by their cells, gone round, sounding on */
function beatsText(s: TrkSong, scene: number): string[] {
  const x = s.scenes[scene], heard = trkHeard(s, scene), out: string[] = [], chs = x.cells.flatMap((c, ch) => (c && ch < trkVoices(s) ? [ch] : []));
  if (!chs.length) return [];
  const wide = String(x.rows - 1).length;
  for (let row = 0; row < x.rows; row += s.beat) {
    // (a note that begins within the beat's first row is the beat's: one that is a few frames late)
    out.push(`${String(row).padStart(wide)}: ${chs.map(ch => { const n = heard[ch].find(h => h.at < row + 1 && h.to > row + 0.01 && h.to > h.at); return n ? noteName(n.note) : ' . '; }).join('  ')}`);
  }
  return [[`What sounds at each beat (${chs.map(ch => channel(s, ch)).join(', ')}):`, ...out].join('\n')];
}

/** tracker_song's answer. */
export function mcpTrackerSong(s: TrkSong, state: McpTrackerState, input: unknown): McpAnswer {
  const a = args(input), wrong: string[] = [], out: string[] = [];
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
  const patterns = new Set<number>(), at = (v: unknown, n: number, what: string): number | null => { if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= n) return v - 1; wrong.push(`there is no ${what} ${String(v).slice(0, 12)}: the song has ${n === 1 ? 'one' : `1 to ${n}`}`); return null; };
  if (a.scene !== undefined && a.scene !== null) {
    const k = at(a.scene, s.scenes.length, 'scene');
    if (k !== null) {
      const x = s.scenes[k];
      out.push(`Scene ${k + 1}${quoted(x.name)}, ${count(x.rows, 'row')}: ${x.cells.map((c, ch) => (c ? `${channel(s, ch)} pattern ${cellText(c)}` : '')).filter(Boolean).join(', ') || 'no patterns'}`, ...beatsText(s, k));
      for (const c of x.cells) if (c) patterns.add(c.pattern);
    }
  }
  for (const v of list(a.patterns)) { const k = at(v, s.patterns.length, 'pattern'); if (k !== null) patterns.add(k); }
  for (const k of [...patterns]) out.push(patternText(s, k));
  for (const v of list(a.instruments)) {
    const n = trkNumberOf(v, 'instruments', w => wrong.push(w));
    if (n === null) continue;
    if (n > s.instruments.length) { wrong.push(`there is no instrument ${trkNo(n)}: the song has 01 to ${trkNo(s.instruments.length)}`); continue; }
    out.push(`Instrument ${trkNo(n)}:\n${trkInstrumentText(s.instruments[n - 1])}`);
  }
  if (out.length || wrong.length) return { text: [...wrong.map(w => `Not found: ${w}.`), ...out].join('\n\n'), ...(out.length ? {} : { isError: true }) };

  const uses = trkCountUses(s), most = MCP_TRACKER_LIMITS.lines, cut = (lines: string[], how: string) => (lines.length > most ? [...lines.slice(0, most), `… and ${lines.length - most} more: ${how}`] : lines);
  const where = s.patterns.map((): number[] => []);
  s.scenes.forEach((x, k) => { for (const p of new Set(x.cells.flatMap(c => (c ? [c.pattern] : [])))) where[p].push(k + 1); });
  const p = state.playing;
  return { text: [
    `${s.title ? `"${s.title}"` : 'A song with no title'}${s.author ? ` by ${s.author}` : ''}${s.released ? `, ${s.released}` : ''}. ${state.file ? `Its file: ${state.file}${state.dirty ? ', with changes that are not saved' : ''}.` : state.dirty ? 'Not saved in a file yet.' : 'It has no file.'}`,
    `Tempo: ${bpmText(s)} beats a minute (${speedText(s)}, ${s.beat} rows a beat, ${s.bar} a bar). ${time(songSeconds(s))} long, then ${s.loop < 0 ? 'it ends' : `on from scene ${s.loop + 1}`}.`,
    `${s.sids === 2 ? `Two SIDs (${s.models[0]} and ${s.models[1]} at $${s.address2.toString(16)}), six voices` : `One SID (${s.models[0]}), three voices`} and a channel of samples; ${s.clock.toUpperCase()}, volume ${s.volume}.`,
    p ? `Playing: ${p.what}, now in scene ${p.scene + 1}, row ${p.row}.` : 'Nothing is playing.',
    '', `Scenes (${s.scenes.length}), in the order they play:`, ...cut(s.scenes.map((x, k) => `${k + 1}${quoted(x.name)}: ${count(x.rows, 'row')}, ${cellsText(s, x)}`), 'scene gives one of them'),
    '', `Patterns (${s.patterns.length}):`, ...cut(s.patterns.map((x, k) => { const ins = [...new Set(x.rows.filter(r => r.ins).map(r => r.ins))].sort((m, n) => m - n).map(trkNo); return `${k + 1}${quoted(x.name)}: ${count(x.rows.length, 'row')}, ${count(notesIn(x), 'note')}${ins.length ? ` with ${some(ins, 8)}` : ''}${x.moves ? `, movements of wheels and knobs (${movesText(x)})` : ''}${where[k].length ? `, in ${where[k].length === 1 ? 'scene' : 'scenes'} ${some(where[k].map(String), 8)}` : ', in no scene'}`; }), 'patterns gives any of them'),
    '', `Instruments (${s.instruments.length}, numbered in hexadecimal):`, ...cut(s.instruments.map((x, k) => `${trkNo(k + 1)}${quoted(x.name)}: ${insText(x)}; ${uses.instruments[k] ? count(uses.instruments[k], 'note') : 'not used'}`), 'instruments gives any of them'),
    ...(s.samples.length ? ['', `Samples (${s.samples.length}):`, ...s.samples.map((x, k) => `${trkNo(k + 1)}${quoted(x.name)}: ${((x.to - x.from) / x.pcmRate).toFixed(2)} s, ${x.rate} samples a second${x.loop >= 0 ? ', goes round' : ''}; ${uses.samples[k] ? count(uses.samples[k], 'note') : 'not used'}`)] : []),
  ].join('\n') };
}

const HOW = [
  'How music for the SID is put together:',
  '- Four rows a beat and sixteen a bar at 6 frames a row is 125 beats a minute. Patterns of 32 or 64 rows, a scene for each part of the song (intro, verse, chorus, break), and order to repeat them.',
  '- Three voices do the work of five or six. Usual: voice 1 bass with the drums in it ("Bass with kick" and "Bass with snare" begin as a drum and go on as the bass note), voice 2 chords as arpeggios (the chord sounds: one note plays the whole chord, its root) or a rhythm, voice 3 the tune. An echo of the tune a few rows late and quieter fills a voice\'s rests.',
  '- Bass about C-1 to C-3, chords C-3 to C-5, tunes C-4 to C-6. High notes sound louder than low ones.',
  '- Give a note time: "." lets it sound on, "=" ends it. A tune with rests, long notes, glides (3xx with the note) and a turn at the end of every fourth bar is better than one with a note on each beat. Repeat a phrase, then change its end.',
  '- There is one filter for a SID: let one instrument own it (filter use "own"), and others join it.',
  '- A sound lives by what changes in it: a slow curve on the pulse width, a late vibrato, a filter that closes, a first step of another waveform.',
  '- The samples\' channel is a fourth voice of 4-bit drums; on an 8580 hold the sound "Sample boost" on a voice under them, or they are faint.',
];
/** tracker_sounds' answer. */
export function mcpTrackerSounds(input: unknown): McpAnswer {
  const { name } = args(input);
  if (typeof name === 'string' && name.trim()) {
    const p = readyOf(name);
    if (!p) return { text: `There is no ready-made sound called "${trkLine(name, 40)}". There are: ${TRK_PRESETS.map(x => x.name).join(', ')}.`, isError: true };
    return { text: `${p.name} (${p.group}): ${p.what}\n${trkInstrumentText(p.instrument)}` };
  }
  return { text: [
    'SidTracker\'s ready-made instruments; tracker_edit makes one of them with {"from": "name"}, and what else is given changes it:',
    ...TRK_PRESET_GROUPS.flatMap(g => ['', `${g}:`, ...TRK_PRESETS.filter(p => p.group === g).map(p => `- ${p.name}: ${p.what}`)]),
    '', `Samples: ${READY_SAMPLES.join(', ')}.`, '', ...HOW,
  ].join('\n') };
}
const readyOf = (name: string) => TRK_PRESETS.find(p => p.name.toLowerCase() === name.trim().toLowerCase());

// ---- listening ------------------------------------------------------------------------------------------------------
/** what tracker_listen or tracker_play's note is of: an instrument, from the song or ready-made, and its note */
export interface McpTrackerSound { name: string; instrument: TrkInstrument; note: number; hold: number }
/** the sound a client names, or why there is none; null: it names none */
export function mcpTrackerSound(s: TrkSong, input: unknown, hold = 500): McpTrackerSound | { error: string } | null {
  const a = args(input);
  if ((a.instrument === undefined || a.instrument === null) && typeof a.sound !== 'string') return null;
  let why = '', name = '', group = '', instrument: TrkInstrument | null = null;
  if (typeof a.sound === 'string') {
    const p = readyOf(a.sound);
    if (!p) return { error: `There is no ready-made sound called "${trkLine(a.sound, 40)}": tracker_sounds lists them.` };
    ({ name, group, instrument } = p);
  } else {
    const n = trkNumberOf(a.instrument, 'instrument', w => { why = w; });
    if (n === null) return { error: why };
    if (n > s.instruments.length) return { error: `There is no instrument ${trkNo(n)}: the song has 01 to ${trkNo(s.instruments.length)}.` };
    instrument = s.instruments[n - 1]; name = `instrument ${trkNo(n)}${quoted(instrument.name)}`;
  }
  let note = group === 'Bass' ? 25 : 49;
  if (a.note !== undefined && a.note !== null) { const n = typeof a.note === 'string' ? trkNoteOf(a.note) : null; if (!n) return { error: `note: "${String(a.note).slice(0, 16)}" is no note from C-0 to B-7 (C-4)` }; note = n; }
  return { name, instrument, note, hold: typeof a.hold === 'number' ? Math.max(20, Math.min(8000, a.hold)) : hold };
}
const LEVELS = 'Levels are in dB under full scale: a voice at its loudest is about -15, and a song that fills three voices lies about -16; 6 dB less is half as strong.';
export function mcpHeardScene(s: TrkSong, h: TrkSceneHeard): McpAnswer {
  const x = s.scenes[h.scene], loud = Math.max(...h.voices.map(v => v.db), TRK_SILENT_DB);
  const cut = h.peak > 0 ? `It is cut off: its highest peak is ${h.peak.toFixed(1)} dB over what a sound can be. Lower the song's volume or a sustain.` : '';
  return { text: [
    `Scene ${h.scene + 1}${quoted(x.name)} played by itself: ${h.seconds.toFixed(1)} s, ${decibels(h.db)} in all. Bar by bar (${s.bar} rows): ${h.bars.map(db).join(' ')}`,
    ...h.voices.map(v => {
      const p = x.cells[v.ch]!, faint = v.faint.map(n => `row ${n.row} ${noteName(n.note)}${n.ins ? `:${trkNo(n.ins)}` : ''}`);
      return `- ${channel(s, v.ch)}, pattern ${cellText(p)}: ${count(v.notes, 'note')}, ${decibels(v.db)}${v.notes && v.db < loud - 12 && v.db > TRK_SILENT_DB ? ` (${Math.round(loud - v.db)} under the loudest voice)` : ''}. Bars: ${v.bars.map(db).join(' ')}${faint.length ? `\n  ${faint.length === v.notes ? 'All its notes are' : `${count(faint.length, 'note is', 'notes are')}`} as good as silent (under ${TRK_FAINT_DB} dB): ${some(faint, 12)}` : ''}`;
    }),
    ...(h.voices.length ? [] : ['It has no patterns: nothing is heard.']), ...(cut ? [cut] : []), LEVELS,
  ].join('\n'), ...(h.voices.length ? {} : { isError: true }) };
}
export function mcpHeardSong(s: TrkSong, h: TrkSongHeard): McpAnswer {
  return { text: [
    `The whole song, ${time(h.seconds)}, its highest peak ${h.peak.toFixed(1)} dB${h.peak > 0 ? ' (cut off: over what a sound can be)' : ''}. Scene by scene:`,
    ...h.scenes.map((x, k) => `${k + 1}${quoted(s.scenes[k].name)}: ${x.seconds.toFixed(1)} s, ${decibels(x.db)}`), LEVELS, 'scene gives each voice of one of them.',
  ].join('\n') };
}
const pitchText = (p: number): string => { const n = Math.round(p), cents = Math.round((p - n) * 100); return n < 0 || n > 95 ? `${p.toFixed(1)} semitones over C-0` : `${noteName(n + 1)}${cents ? ` ${signed(cents)}` : ''}`; };
export function mcpHeardInstrument(x: McpTrackerSound, h: TrkInstrumentHeard): McpAnswer {
  const rows = h.moments.map(m => [String(Math.round(m.ms)), trkWaveText(m.wave), m.wave & 0xf0 ? pitchText(m.pitch) : '-', db(m.db), m.db > TRK_FAINT_DB ? String(Math.round(m.bright)) : '-']);
  const head = ['ms', 'waveform', 'pitch (cents)', 'dB', 'bright (Hz)'], wide = head.map((t, i) => Math.max(t.length, ...rows.map(r => r[i].length)));
  return { text: [
    `${x.name[0].toUpperCase()}${x.name.slice(1)} at ${noteName(x.note)}, held ${x.hold} ms: at its loudest ${decibels(h.peak)} after ${Math.round(h.peakMs)} ms, ${h.silentMs === null ? `still heard after ${h.seconds.toFixed(1)} s` : h.silentMs === 0 ? 'never heard' : `silent after ${Math.round(h.silentMs)} ms`}.${h.faint ? ' Nothing is heard of it but a click at its start.' : ''}`,
    ...[head, ...rows].map(r => r.map((t, i) => t.padEnd(wide[i])).join('  ').trimEnd()),
    'bright: about where the sound\'s energy lies; a dull bass is some hundred, noise and thin pulses thousands.', LEVELS,
  ].join('\n') };
}

// ---- changing -------------------------------------------------------------------------------------------------------
/** What a call of tracker_edit comes to: the song as it will be, what is changed in lines the user reads, what is worth
 *  knowing of it, and what the window shows afterwards (from 0). */
export interface McpTrackerPlan { song: TrkSong; lines: string[]; notes: string[]; reason: string; scene: number | null; instrument: number | null }

class Edit {
  readonly problems: string[] = []; readonly lines: string[] = []; readonly notes: string[] = [];
  /** the patterns written, and the scenes made or changed, by their numbers before anything is moved */
  readonly wrote = new Set<number>(); readonly set = new Set<number>(); lastIns: number | null = null;
  constructor(public s: TrkSong) {}
  wrong = (what: string): Wrong => why => { this.problems.push(what ? `${what}: ${why}` : why); };

  /** the place an item has: that of its number, or a new one after the last (null: said why there is none) */
  slot(v: unknown, n: number, max: number, what: 'instrument' | 'sample' | 'pattern' | 'scene', where: string): number | null {
    const wrong = this.wrong(where), hex = what === 'instrument' || what === 'sample', no = (k: number) => (hex ? trkNo(k) : String(k));
    let k: number | null = n + 1;
    if (v !== undefined && v !== null) k = hex ? trkNumberOf(v, 'number', wrong) : typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : null;
    if (k === null) { if (!hex) wrong(`number: a whole number from 1`); return null; }
    if (k > n + 1) { wrong(`there is no ${what} ${no(k)}; ${n ? `the last is ${no(n)}, and ` : ''}the next new one is ${no(n + 1)}`); return null; }
    if (k > max) { wrong(`a song has at most ${max} ${what}s`); return null; }
    return k - 1;
  }
  title(o: Record<string, unknown>, key: string, was: string, max: number, wrong: Wrong): string {
    const v = o[key];
    if (v === undefined || v === null) return was;
    if (typeof v !== 'string') { wrong(`${key}: a text`); return was; }
    const t = trkLine(v, 1000), cut = t.slice(0, max).trim();
    if (cut !== t) this.notes.push(`The ${key} was cut to ${max} characters: "${cut}".`);
    return cut;
  }

  song(v: unknown): void {
    if (v === undefined || v === null) return;
    const o = args(v), wrong = this.wrong('song'), was = this.s, whole = (k: string, lo: number, hi: number, or: number) => trkWhole(o[k], lo, hi, or, k, wrong);
    let s: TrkSong = { ...was, title: this.title(o, 'title', was.title, 32, wrong), author: this.title(o, 'author', was.author, 32, wrong), released: this.title(o, 'released', was.released, 32, wrong) };
    const beat = whole('rows_per_beat', 1, 16, s.beat), bar = o.rows_per_bar === undefined && beat !== s.beat ? Math.min(64, Math.max(beat, Math.round(s.bar / s.beat) * beat)) : whole('rows_per_bar', 1, 64, s.bar);
    if (bar < beat) wrong(`rows_per_bar: a bar is at least a beat (${beat} rows)`);
    s = { ...s, beat, bar: Math.max(beat, bar), volume: whole('volume', 0, 15, s.volume), clock: o.clock === 'ntsc' || o.clock === 'pal' ? o.clock : s.clock };
    if (Array.isArray(o.models) && o.models.length) { const m = o.models.map(x => (x === 6581 ? 6581 as const : 8580 as const)); s = { ...s, models: [m[0], m[1] ?? (s.sids === 2 || o.sids === 2 ? s.models[1] : m[0])] }; }
    if (o.second_sid !== undefined) { const n = typeof o.second_sid === 'string' && /^(\$|0x)?[0-9a-f]{4}$/i.test(o.second_sid.trim()) ? parseInt(o.second_sid.trim().replace(/^(\$|0x)/i, ''), 16) : -1; if (isSidAddress(n)) s = { ...s, address2: n }; else wrong('second_sid: an address from $d420 to $d7e0 or $de00 to $dfe0, in steps of $20'); }
    if (o.sids === 1 || o.sids === 2) { const r = trkSetSids(s, o.sids); s = r.song; if (r.dropped) this.notes.push(`With one SID ${count(r.dropped, 'pattern of voices 4 to 6 is', 'patterns of voices 4 to 6 are')} in no scene any more.`); }
    this.s = s = this.tempo(o, s, wrong);
    const said = [
      ...(['title', 'author', 'released'] as const).filter(k => s[k] !== was[k]).map(k => `${k} ${s[k] ? `"${s[k]}"` : 'none'}`),
      ...(s.speed[0] !== was.speed[0] || s.speed[1] !== was.speed[1] || s.beat !== was.beat || s.clock !== was.clock ? [`${bpmText(s)} beats a minute (${speedText(s)})`] : []),
      ...(s.beat !== was.beat || s.bar !== was.bar ? [`${s.beat} rows a beat, ${s.bar} a bar`] : []), ...(s.volume !== was.volume ? [`volume ${s.volume}`] : []), ...(s.clock !== was.clock ? [s.clock.toUpperCase()] : []),
      ...(s.sids !== was.sids ? [s.sids === 2 ? 'two SIDs' : 'one SID'] : []), ...(s.models[0] !== was.models[0] || (s.sids === 2 && s.models[1] !== was.models[1]) ? [`SID ${s.models.slice(0, s.sids).join(' and ')}`] : []), ...(s.address2 !== was.address2 ? [`the second SID at $${s.address2.toString(16)}`] : []),
    ];
    if (said.length) this.lines.push(`Song: ${said.join(', ')}`);
  }
  private tempo(o: Record<string, unknown>, s: TrkSong, wrong: Wrong): TrkSong {
    const f = o.frames_per_row, swing = trkWhole(o.swing, 0, SPEED_MAX, -1, 'swing', wrong);
    if (f !== undefined && f !== null) {
      const two = Array.isArray(f) ? f : [f, f];
      if (o.bpm !== undefined || o.swing !== undefined) wrong('frames_per_row is in place of bpm and swing: give one or the other');
      if (two.length !== 2 || !two.every(x => typeof x === 'number' && Number.isInteger(x) && x >= SPEED_MIN && x <= SPEED_MAX)) { wrong(`frames_per_row: a whole number from ${SPEED_MIN} to ${SPEED_MAX}, or two of them for even and odd rows`); return s; }
      return this.speeds({ ...s, speed: [two[0] as number, two[1] as number] }, s);
    }
    if (o.bpm === undefined && swing < 0) return s;
    const was = trkTempoOf(s.speed), beat = 60 * trkClock(s) / trkFrame(s) * 2 / s.beat, total = o.bpm === undefined ? was.total : typeof o.bpm === 'number' && o.bpm > 0 ? Math.round(beat / o.bpm) : NaN;
    if (!(total >= SPEED_MIN * 2 && total <= SPEED_MAX * 2)) { wrong(`bpm: from ${Math.ceil(beat / (SPEED_MAX * 2))} to ${Math.floor(beat / (SPEED_MIN * 2))} with ${s.beat} rows a beat`); return s; }
    const r = { ...s, speed: trkSpeedOf(total, swing < 0 ? was.swing : swing) };
    if (typeof o.bpm === 'number' && Math.abs(trkBpm(r) - o.bpm) >= 0.5) this.notes.push(`${o.bpm} beats a minute is not whole frames a row: the nearest there is is ${bpmText(r)}.`);
    return this.speeds(r, s);
  }
  private speeds(s: TrkSong, was: TrkSong): TrkSong {
    if ((s.speed[0] !== was.speed[0] || s.speed[1] !== was.speed[1]) && s.patterns.some(p => p.rows.some(r => r.cmd === CMD.speed))) this.notes.push('The song has speed commands (F) in its patterns: from them on the tempo is theirs.');
    return s;
  }

  instruments(v: unknown): void {
    for (const [i, x] of (Array.isArray(v) ? v : []).entries()) {
      const o = args(x), n = this.s.instruments.length, where = `instruments ${i + 1}${typeof o.number === 'string' ? ` (${o.number.slice(0, 4)})` : typeof o.name === 'string' ? ` ("${trkLine(o.name, 24)}")` : ''}`, wrong = this.wrong(where);
      const k = this.slot(o.number, n, INSTRUMENTS_MAX, 'instrument', where), old = k === null ? undefined : this.s.instruments[k];
      let from: TrkInstrument | null = null, of = '';
      if (o.from !== undefined && o.from !== null) {
        const t = typeof o.from === 'string' ? o.from.trim() : '', p = readyOf(t);
        if (p) { from = p.instrument; of = `the ready-made ${p.name}`; }
        else if (/^[0-9a-f]{1,2}$/i.test(t)) { from = this.s.instruments[parseInt(t, 16) - 1] ?? null; of = `a copy of ${trkNo(parseInt(t, 16))}`; if (!from) wrong(`from: there is no instrument ${trkNo(parseInt(t, 16))}`); }
        else wrong(`from: there is no ready-made sound called "${trkLine(String(o.from), 40)}" (tracker_sounds lists them), and an instrument is two hexadecimal digits`);
      }
      const base = from ? structuredClone(from) : old ?? trkBlankInstrument(n + 1);
      // (a sound that is changed keeps the name the user gave it only when it is the same sound still)
      const now = trkInstrumentOf(o, base, wrong);
      // (one that is wrong takes its place all the same: what comes after has its numbers)
      const at = k ?? n;
      if (at >= INSTRUMENTS_MAX) continue;
      const list = this.s.instruments.slice();
      list[at] = now; this.s = { ...this.s, instruments: list }; this.lastIns = at;
      const no = `Instrument ${trkNo(at + 1)}`;
      if (!old) this.lines.push(`${no}: new, "${now.name}"${of ? `, ${of}` : ''}: ${insText(now)}`);
      else {
        const what = changed(old, now);
        if (what.length) this.lines.push(`${no} "${old.name}"${of ? ` becomes ${of}` : ''}: ${what.join(', ')}`); else this.notes.push(`${no} was already so.`);
      }
    }
  }
  samples(v: unknown): void {
    for (const [i, x] of (Array.isArray(v) ? v : []).entries()) {
      const o = args(x), n = this.s.samples.length, where = `samples ${i + 1}`, wrong = this.wrong(where), k = this.slot(o.number, n, SAMPLES_MAX, 'sample', where), old = k === null ? undefined : this.s.samples[k];
      const ready = typeof o.from === 'string' ? trkPresetSamples().find(p => p.name === o.from) : undefined;
      if (o.from !== undefined && !ready) wrong(`from: the ready-made samples are ${READY_SAMPLES.join(', ')}`);
      const base = ready ?? old;
      if (!base) { if (k !== null && o.from === undefined) wrong(`from: a new sample is one of the ready-made (${READY_SAMPLES.join(', ')}); a sound file is brought in by the user, in the tracker`); continue; }
      const now: TrkSample = { ...base, name: this.title(o, 'name', base.name, 40, wrong) || base.name, rate: trkWhole(o.rate, 1000, 9000, base.rate, 'rate', wrong), gain: trkWhole(o.gain, 0, 800, base.gain, 'gain', wrong), dither: typeof o.dither === 'boolean' ? o.dither : base.dither };
      const at = k ?? n;
      if (at >= SAMPLES_MAX) continue;
      const list = this.s.samples.slice();
      list[at] = now; this.s = { ...this.s, samples: list };
      const no = `Sample ${trkNo(at + 1)}`;
      if (!old) this.lines.push(`${no}: new, "${now.name}", ${now.rate} samples a second`);
      else { const what = [...(ready ? [`the ready-made ${ready.name}`] : []), ...(now.name !== old.name ? [`called "${now.name}"`] : []), ...(now.rate !== old.rate ? [`${now.rate} samples a second`] : []), ...(now.gain !== old.gain ? [`gain ${now.gain} %`] : []), ...(now.dither !== old.dither ? [now.dither ? 'dithered' : 'not dithered'] : [])]; if (what.length) this.lines.push(`${no} "${old.name}": ${what.join(', ')}`); else this.notes.push(`${no} was already so.`); }
    }
  }
  patterns(v: unknown): void {
    for (const [i, x] of (Array.isArray(v) ? v : []).entries()) {
      const o = args(x), n = this.s.patterns.length, where = `patterns ${i + 1}${typeof o.number === 'number' ? ` (${o.number})` : typeof o.name === 'string' ? ` ("${trkLine(o.name, 24)}")` : ''}`, wrong = this.wrong(where);
      const k = this.slot(o.number, n, PATTERNS_MAX, 'pattern', where), old = k === null ? undefined : this.s.patterns[k];
      let base = old, of = '';
      if (o.copy !== undefined && o.copy !== null) { const c = typeof o.copy === 'number' ? this.s.patterns[o.copy - 1] : undefined; if (c) { base = { ...c, name: old?.name ?? '' }; of = `a copy of pattern ${String(o.copy)}`; } else wrong(`copy: there is no pattern ${String(o.copy).slice(0, 12)}`); }
      const at = trkWhole(o.at, 0, PATTERN_ROWS_MAX - 1, 0, 'at', wrong), part = o.at !== undefined && o.at !== null;
      let rows = base?.rows ?? [], size = trkWhole(o.rows, 1, PATTERN_ROWS_MAX, 0, 'rows', wrong);
      let put: [number, number] | null = null;
      if (o.notes !== undefined && o.notes !== null) {
        const got = trkRowsOf(o.notes, wrong, at), ins = o.instrument === undefined || o.instrument === null ? 0 : trkNumberOf(o.instrument, 'instrument', wrong) ?? 0;
        if (ins) for (const r of got) if (!r.ins && r.note > 0 && r.note <= NOTE_MAX) r.ins = ins;
        if (part) {
          if (!size) size = rows.length || Math.min(PATTERN_ROWS_MAX, at + got.length);
          if (at + got.length > size) wrong(`the notes from row ${at} have ${got.length} rows, but the pattern ends after ${size}: "rows" makes it longer`);
        } else {
          if (size && got.length > size) wrong(`its notes have ${got.length} rows, and "rows" says ${size}`);
          if (size && got.length < size && got.length) this.notes.push(`${`Pattern ${(k ?? n) + 1}`}: its notes are ${got.length} of its ${size} rows, the rest are empty.`);
          size ||= got.length;
        }
        rows = part ? rows.slice() : [];
        got.forEach((r, j) => { rows[at + j] = r; });
        if (got.length) put = [at, at + got.length - 1];
      } else {
        if (part) wrong('at: where notes are put, but there are no notes');
        if (o.instrument !== undefined) wrong('instrument: that of the notes, but there are no notes');
      }
      size ||= rows.length || 64;
      const empty = newPattern(size).rows, filled = empty.map((r, j) => rows[j] ?? r), move = trkWhole(o.transpose, -95, 95, 0, 'transpose', wrong);
      if (move) {
        const out = filled.findIndex(r => r.note > 0 && r.note <= NOTE_MAX && (r.note + move < 1 || r.note + move > NOTE_MAX));
        if (out >= 0) wrong(`transpose: row ${out}'s ${noteName(filled[out].note)} would leave the notes there are (C-0 to B-7)`);
        else filled.forEach((r, j) => { if (r.note > 0 && r.note <= NOTE_MAX) filled[j] = { ...r, note: r.note + move }; });
      }
      if (o.movements !== undefined && o.movements !== null && typeof o.movements !== 'boolean') wrong('movements: false, to take them away');
      const now: TrkPattern = trkWithMoves({ name: this.title(o, 'name', base?.name ?? '', 40, wrong), rows: filled }, o.movements === false ? undefined : trkClearMoves(base?.moves, size * ROW_PARTS, Infinity)), to = k ?? n;
      if (to >= PATTERNS_MAX) continue;
      const list = this.s.patterns.slice();
      list[to] = now; this.s = { ...this.s, patterns: list }; this.wrote.add(to);
      const no = `Pattern ${to + 1}`;
      if (!old) this.lines.push(`${no}: new${quoted(now.name)}${of ? `, ${of}` : ''}, ${count(size, 'row')} with ${count(notesIn(now), 'note')}`);
      else if (sameRows(old, now) && trkSameMoves(old.moves, now.moves) && old.name === now.name) this.notes.push(`${no} was already so.`);
      else this.lines.push(`${no}${quoted(old.name)}: ${[...(of ? [of] : []), ...(now.name !== old.name ? [`called "${now.name}"`] : []), ...(old.rows.length !== size ? [`${count(size, 'row')} (${old.rows.length} before)`] : []), ...(put && part ? [`rows ${put[0]} to ${put[1]} written`] : []), ...(move ? [`moved ${signed(move)} semitones`] : []), ...(old.moves && !now.moves ? ['without what the wheels and knobs did'] : []), ...(sameRows(old, now) ? [] : [`${count(notesIn(now), 'note')} (${notesIn(old)} before)`])].join(', ')}`);
      if (size % this.s.beat) this.notes.push(`${no} has ${size} rows, which is not whole beats of ${this.s.beat}.`);
    }
  }
  scenes(v: unknown): void {
    for (const [i, x] of (Array.isArray(v) ? v : []).entries()) {
      const s = this.s, voices = trkVoices(s), o = args(x), n = s.scenes.length, where = `scenes ${i + 1}${typeof o.number === 'number' ? ` (${o.number})` : typeof o.name === 'string' ? ` ("${trkLine(o.name, 24)}")` : ''}`, wrong = this.wrong(where);
      const k = this.slot(o.number, n, SCENES_MAX, 'scene', where), old = k === null ? undefined : s.scenes[k];
      let base = old, of = '';
      if (o.copy !== undefined && o.copy !== null) { const c = typeof o.copy === 'number' ? s.scenes[o.copy - 1] : undefined; if (c) { base = { ...c, name: old?.name ?? trkFreeName(c.name, s.scenes.map(y => y.name)) }; of = `a copy of scene ${String(o.copy)}`; } else wrong(`copy: there is no scene ${String(o.copy).slice(0, 12)}`); }
      const cells = (base ?? newScene(s)).cells.slice(), by = Array.isArray(o.transpose) ? o.transpose : [];
      if (Array.isArray(o.transpose) && o.transpose.length > voices) wrong(`transpose: the song has ${voices} voices (${o.transpose.length} given)`);
      const cell = (p: unknown, ch: number, what: string): void => {
        if (p === 0 || p === null) { cells[ch] = null; return; }
        if (typeof p !== 'number' || !Number.isInteger(p) || p < 1 || p > s.patterns.length) { wrong(`${what}: there is no pattern ${String(p).slice(0, 12)} (${s.patterns.length === 1 ? 'there is one' : `there are 1 to ${s.patterns.length}`}; 0: none)`); return; }
        cells[ch] = { pattern: p - 1, transpose: cells[ch]?.pattern === p - 1 ? cells[ch]!.transpose : 0 };
      };
      if (Array.isArray(o.voices)) {
        if (o.voices.length > voices) wrong(`voices: the song has ${voices} voices (${o.voices.length} given)${voices === 3 ? '; song.sids 2 makes them six' : ''}`);
        o.voices.slice(0, voices).forEach((p, ch) => cell(p, ch, `voices ${ch + 1}`));
      }
      if (o.samples !== undefined) cell(o.samples, voices, 'samples');
      by.slice(0, voices).forEach((t, ch) => { const m = trkWhole(t, -48, 48, 0, `transpose ${ch + 1}`, wrong), c = cells[ch]; if (c) cells[ch] = { ...c, transpose: m }; else if (m) wrong(`transpose ${ch + 1}: that voice has no pattern in the scene`); });
      const longest = cells.reduce((m, c) => Math.max(m, c ? s.patterns[c.pattern].rows.length : 0), 0), names = s.scenes.map(y => y.name);
      const now: TrkScene = { name: this.title(o, 'name', base?.name ?? trkFreeName(`Scene ${n + 1}`, names), 40, wrong), rows: trkWhole(o.rows, 1, SCENE_ROWS_MAX, base?.rows ?? (longest || 64), 'rows', wrong), cells }, to = k ?? n;
      if (to >= SCENES_MAX) continue;
      const list = s.scenes.slice();
      list[to] = now; this.s = { ...s, scenes: list }; this.set.add(to);
      const no = `Scene ${to + 1}`;
      if (!old) this.lines.push(`${no}: new${quoted(now.name)}${of ? `, ${of}` : ''}, ${count(now.rows, 'row')}, ${cellsText(s, now)}`);
      else {
        const same = old.cells.every((c, ch) => c?.pattern === cells[ch]?.pattern && c?.transpose === cells[ch]?.transpose);
        const what = [...(of ? [of] : []), ...(now.name !== old.name ? [`called "${now.name}"`] : []), ...(now.rows !== old.rows ? [`${count(now.rows, 'row')} (${old.rows} before)`] : []), ...(same ? [] : [cellsText(s, now)])];
        if (what.length && !(same && now.name === old.name && now.rows === old.rows)) this.lines.push(`${no}${quoted(old.name)}: ${what.join(', ')}`); else this.notes.push(`${no} was already so.`);
      }
    }
  }
  /** where the song goes round to, and the arrangement in another order. Gives the place each scene has then (-1: gone) */
  order(song: unknown, order: unknown): number[] {
    const v = args(song).loop, n = this.s.scenes.length;
    let at = this.s.scenes.map((_, k) => k);
    if (v !== undefined && v !== null) {
      const loop = trkWhole(v, 0, n, this.s.loop + 1, 'song.loop (a scene\'s number, 0: it ends)', this.wrong('')) - 1;
      if (loop !== this.s.loop) { this.s = { ...this.s, loop }; this.lines.push(`Song: ${loop < 0 ? 'ends after its last scene' : `goes on from scene ${loop + 1} after its last`}`); }
    }
    if (order === undefined || order === null) return at;
    const list = Array.isArray(order) ? order : [], bad = list.filter(x => typeof x !== 'number' || !Number.isInteger(x) || x < 1 || x > n);
    if (!list.length) this.problems.push('order: at least one scene');
    if (list.length > SCENES_MAX) this.problems.push(`order: a song has at most ${SCENES_MAX} scenes (${list.length} given)`);
    if (bad.length) this.problems.push(`order: there ${bad.length === 1 ? 'is no scene' : 'are no scenes'} ${some(bad.map(x => String(x).slice(0, 12)), 8)} (there are 1 to ${n})`);
    if (!list.length || bad.length || list.length > SCENES_MAX) return at;
    const to = (list as number[]).map(x => x - 1);
    at = at.map(k => to.indexOf(k));
    if (to.length === n && to.every((x, k) => x === k)) { this.notes.push('The scenes were already in that order.'); return at; }
    const names = this.s.scenes.map(x => x.name), seen = new Set<number>(), gone = at.flatMap((x, k) => (x < 0 ? [String(k + 1)] : []));
    const scenes = to.map(k => { const x = this.s.scenes[k]; if (!seen.has(k)) { seen.add(k); return x; } const name = trkFreeName(x.name, names); names.push(name); return { ...x, name }; });
    const loop = this.s.loop < 0 ? -1 : Math.max(0, at[this.s.loop]);
    if (this.s.loop >= 0 && at[this.s.loop] < 0) this.notes.push('The scene the song went on from is gone: it goes on from the first.');
    this.s = { ...this.s, scenes, loop };
    this.lines.push(`The scenes in this order: ${some(to.map(k => String(k + 1)), 60)}${gone.length ? ` (gone: ${some(gone, 20)})` : ''}`);
    return at;
  }
  /** what is taken away. `at`: the place each scene has now, by its number */
  remove(v: unknown, at: number[]): number[] {
    if (v === undefined || v === null) return at;
    const o = args(v), places = [...at];
    if (Array.isArray(o.scenes)) {
      const which = [...new Set(o.scenes)].map(x => { const k = typeof x === 'number' ? places[x - 1] : undefined; if (k === undefined || k < 0) this.problems.push(`delete.scenes: there is no scene ${String(x).slice(0, 12)}`); return { x, k: k ?? -1 }; }).filter(y => y.k >= 0).sort((a, b) => b.k - a.k);
      if (which.length >= this.s.scenes.length) this.problems.push('delete.scenes: a song has at least one scene'); else for (const { x, k } of which) {
        const was = this.s.loop === k;
        this.lines.push(`Scene ${String(x)}${quoted(this.s.scenes[k].name)}: taken away`);
        this.s = trkDeleteScene(this.s, k);
        if (was) this.notes.push(`The song went on from scene ${String(x)}, which is gone: it goes on from scene ${this.s.loop + 1}.`);
        for (let i = 0; i < places.length; i++) if (places[i] === k) places[i] = -1; else if (places[i] > k) places[i]--;
      }
    }
    for (const kind of ['instruments', 'samples'] as const) {
      const list: unknown[] = Array.isArray(o[kind]) ? o[kind] : [], one = kind === 'instruments' ? 'instrument' : 'sample', which = new Set<number>();
      for (const x of list) { const n = trkNumberOf(x, `delete.${kind}`, this.wrong('')); if (n !== null) { if (n > this.s[kind].length) this.problems.push(`delete.${kind}: there is no ${one} ${trkNo(n)}`); else which.add(n); } }
      if (kind === 'instruments' && which.size >= this.s.instruments.length && which.size) { this.problems.push('delete.instruments: a song has at least one instrument'); continue; }
      for (const n of [...which].sort((a, b) => b - a)) {
        const name = this.s[kind][n - 1].name, r = kind === 'instruments' ? trkDeleteInstrument(this.s, n - 1) : trkDeleteSample(this.s, n - 1);
        this.s = r.song;
        this.lines.push(`${one === 'sample' ? 'Sample' : 'Instrument'} ${trkNo(n)}${quoted(name)}: taken away${r.used ? `, though ${count(r.used, 'note has', 'notes have')} it` : ''}`);
        if (n <= this.s[kind].length) this.notes.push(`The ${one}s after ${trkNo(n)} have a number less now, in the patterns too.`);
      }
      if (which.size && kind === 'instruments') this.lastIns = null;
    }
    return places;
  }
  /** what is wrong or odd in what was made, seen as a whole */
  check(): void {
    const s = this.s, voices = trkVoices(s), inVoice = new Set<number>(), inSamples = new Set<number>();
    s.scenes.forEach(x => x.cells.forEach((c, ch) => { if (c) (ch === voices ? inSamples : inVoice).add(c.pattern); }));
    const touched = new Set<number>([...this.wrote, ...[...this.set].flatMap(k => s.scenes[k]?.cells.flatMap(c => (c ? [c.pattern] : [])) ?? [])]);
    for (const k of [...touched].sort((a, b) => a - b)) {
      const p = s.patterns[k], as: ['instruments' | 'samples', string][] = [...(inVoice.has(k) || !inSamples.has(k) ? [['instruments', 'instrument'] as ['instruments', string]] : []), ...(inSamples.has(k) ? [['samples', 'sample'] as ['samples', string]] : [])];
      for (const [kind, one] of as) {
        const n = s[kind].length, bad = p.rows.flatMap((r, j) => (r.ins > n ? [`row ${j} ${trkNo(r.ins)}`] : []));
        if (bad.length) (this.wrote.has(k) ? this.problems : this.notes).push(`pattern ${k + 1}${kind === 'samples' ? ', in the samples\' channel' : ''}: there is no such ${one}: ${some(bad, 6)} (${n ? `there are 01 to ${trkNo(n)}, in hexadecimal` : `the song has no ${kind}`})`);
        const first = p.rows.find(r => r.ins || (r.note > 0 && r.note <= NOTE_MAX));
        if (this.wrote.has(k) && first && !first.ins) this.notes.push(`Pattern ${k + 1}'s first note names no ${one}: it plays with the one its voice had before it (01 at the song's start). C-4:01 or "instrument" names it.`);
      }
      if (this.wrote.has(k) && !inVoice.has(k) && !inSamples.has(k)) this.notes.push(`Pattern ${k + 1} is in no scene: it is not heard.`);
    }
    for (const k of this.set) {
      const x = s.scenes[k];
      if (!x) continue;
      const odd = [...new Set(x.cells.flatMap(c => (c && x.rows % s.patterns[c.pattern].rows.length ? [c.pattern] : [])))];
      for (const p of odd) { const n = s.patterns[p].rows.length; this.notes.push(`Scene ${k + 1} has ${x.rows} rows and pattern ${p + 1} ${n}: it ${n > x.rows ? 'is cut off' : 'goes round and is cut off in its last round'} there.`); }
    }
  }
}
const sameRows = (a: TrkPattern, b: TrkPattern): boolean => a.rows.length === b.rows.length && a.rows.every((r, i) => { const q = b.rows[i]; return r.note === q.note && r.ins === q.ins && r.cmd === q.cmd && r.arg === q.arg; });
/** what of an instrument is another than before, in words */
function changed(a: TrkInstrument, b: TrkInstrument): string[] {
  const other = (x: unknown, y: unknown) => JSON.stringify(x) !== JSON.stringify(y), adsr = (i: TrkInstrument) => `${i.ad >> 4} ${i.ad & 15} ${i.sr >> 4} ${i.sr & 15}`;
  return [
    ...(a.name !== b.name ? [`called "${b.name}"`] : []), ...(a.ad !== b.ad || a.sr !== b.sr ? [`ADSR ${adsr(b)} (${adsr(a)} before)`] : []), ...(a.restart !== b.restart ? [`${b.restart} restart`] : []), ...(a.test !== b.test ? [b.test ? 'with the test bit first' : 'without the test bit'] : []),
    ...(other(a.steps, b.steps) || a.stepLoop !== b.stepLoop ? [`${count(b.steps.length, 'step')}: ${some([...new Set(b.steps.map(s => trkWaveText(s.wave)))], 4)}`] : []), ...(other(a.pulse, b.pulse) || a.pulseGoesOn !== b.pulseGoesOn ? ['pulse width'] : []),
    ...(other(a.vibrato, b.vibrato) ? ['vibrato'] : []), ...(a.tune !== b.tune ? ['tuning'] : []), ...(other(a.bend, b.bend) ? ['pitch curve'] : []), ...(other(a.filter, b.filter) ? [b.filter.use === 'off' ? 'past the filter' : 'filter'] : []),
  ];
}

/** What a client asked tracker_edit for: the song it makes, or everything that is wrong with it. */
export function mcpTrackerPlan(song: TrkSong, input: unknown): McpTrackerPlan | { problems: string[] } {
  const a = args(input), e = new Edit(song);
  if (!['song', 'instruments', 'samples', 'patterns', 'scenes', 'order', 'delete', 'clean_up'].some(k => a[k] !== undefined && a[k] !== null && a[k] !== false)) return { problems: ['nothing was asked for: give song, instruments, samples, patterns, scenes, order, delete or clean_up'] };
  e.song(a.song); e.instruments(a.instruments); e.samples(a.samples); e.patterns(a.patterns); e.scenes(a.scenes);
  const wrote = e.wrote.size ? [...e.wrote] : null;
  e.check();
  const at = e.remove(a.delete, e.order(a.song, a.order));
  // (the scene shown afterwards: one that was made or changed, else one that has a pattern that was)
  const set = [...e.set].map(k => at[k]).find(k => k !== undefined && k >= 0) ?? (wrote ? e.s.scenes.findIndex(x => x.cells.some(c => c && wrote.includes(c.pattern))) : -1);
  if (a.clean_up === true) {
    const r = trkCleanUp(e.s), what = [...(r.patterns ? [`${count(r.patterns, 'pattern')} no scene has`] : []), ...(r.duplicates ? [`${count(r.duplicates, 'pattern')} there was another of`] : []), ...(r.instruments ? [`${count(r.instruments, 'instrument')} no note has`] : [])];
    e.s = r.song;
    if (what.length) { e.lines.push(`Cleaned up: ${what.join(', ')}`); e.notes.push('The clean-up gave patterns and instruments new numbers.'); if (r.instruments) e.lastIns = null; } else e.notes.push('There was nothing to clean up.');
  }
  if (e.problems.length) { const most = MCP_TRACKER_LIMITS.problems, all = [...new Set(e.problems)]; return { problems: all.length > most ? [...all.slice(0, most), `and ${all.length - most} more`] : all }; }
  return { song: e.lines.length ? e.s : song, lines: e.lines, notes: [...new Set(e.notes)], reason: typeof a.reason === 'string' ? trkLine(a.reason, 500) : '', scene: set >= 0 ? set : null, instrument: e.lastIns };
}
/** tracker_edit's answer to a call that has something wrong in it */
export const mcpTrackerWrong = (problems: readonly string[]): McpAnswer => ({ text: [`Nothing was changed: ${count(problems.length, 'thing is', 'things are')} wrong in the call. Put ${problems.length === 1 ? 'it' : 'them'} right and send all of it again:`, ...problems.map(p => `- ${p}`)].join('\n'), isError: true });

/** the numbers there are after a change */
function numbers(s: TrkSong): string {
  return `The song has now instruments ${some(s.instruments.map((i, k) => `${trkNo(k + 1)} ${i.name}`), 24)}; ${s.samples.length ? `samples ${s.samples.map((x, k) => `${trkNo(k + 1)} ${x.name}`).join(', ')}; ` : ''}patterns 1 to ${s.patterns.length}; scenes ${some(s.scenes.map((x, k) => `${k + 1}${x.name && x.name !== `Scene ${k + 1}` ? ` ${x.name}` : ''}`), 40)}. ${time(songSeconds(s))} long at ${bpmText(s)} beats a minute.`;
}
export type McpTrackerOutcome = 'done' | 'declined' | 'unanswered' | 'changed' | 'readonly';
/** why nothing was done, for a change or a file */
export function mcpTrackerNot(outcome: Exclude<McpTrackerOutcome, 'done'>): string {
  return outcome === 'declined' ? 'The user declined it in Mimir: nothing was changed. Do not ask again unless they tell you to.'
    : outcome === 'unanswered' ? 'The user did not answer in Mimir in time: nothing was changed. Ask them whether to try again.'
    : outcome === 'changed' ? 'The song was changed in SidTracker while the user was asked: nothing of this was made. Read it again with tracker_song, then ask again.'
    : 'Mimir is set to let MCP clients read only (Settings → MCP → What clients may do): nothing was changed. The user can change the setting.';
}
/** tracker_edit's answer. */
export function mcpTrackerAnswer(p: McpTrackerPlan, outcome: McpTrackerOutcome): McpAnswer {
  const lines = p.lines.map(l => `- ${l}`), notes = p.notes.map(l => `- ${l}`);
  if (!p.lines.length) return { text: ['There was nothing to change: the song is as asked already.', ...notes].join('\n') };
  if (outcome !== 'done') return { text: [mcpTrackerNot(outcome), 'What was asked for:', ...lines].join('\n'), isError: true };
  return { text: ['Done in SidTracker, as one step the user can undo there (Ctrl+Z):', ...lines, ...(notes.length ? ['Worth knowing:', ...notes] : []), numbers(p.song), 'It is not saved in a file until the user or tracker_file saves it.'].join('\n') };
}

/** a call as the activity list shows it */
export function mcpTrackerCallText(tool: string, input: unknown): string {
  const a = args(input), n = (k: string, one: string) => (Array.isArray(a[k]) && a[k].length ? count(a[k].length, one) : '');
  if (tool === 'tracker_edit') { const what = [a.song ? 'the song' : '', n('instruments', 'instrument'), n('samples', 'sample'), n('patterns', 'pattern'), n('scenes', 'scene'), a.order ? 'the order' : '', a.delete ? 'delete' : '', a.clean_up === true ? 'clean up' : ''].filter(Boolean); return `tracker_edit: ${what.join(', ') || 'nothing'}`; }
  if (tool === 'tracker_play' || tool === 'tracker_file') return `${tool}: ${[a.do, a.format, a.scene !== undefined ? `scene ${String(a.scene)}` : '', a.instrument, a.sound, a.note].filter(x => x !== undefined && x !== '').map(x => String(x).slice(0, 32)).join(' ')}`;
  const what = [a.scene !== undefined ? `scene ${String(a.scene).slice(0, 8)}` : '', n('patterns', 'pattern'), n('instruments', 'instrument'), ...[a.instrument, a.sound, a.name, a.note].map(x => (x === undefined || x === null ? '' : String(x).slice(0, 32)))].filter(Boolean);
  return what.length ? `${tool}: ${what.join(', ')}` : tool;
}
