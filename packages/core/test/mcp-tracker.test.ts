/* SidTracker's MCP tools (spec 13.11): music as an AI client writes and reads it, what tracker_edit makes of a call and
 * says is wrong with it, and what the song sounds like in numbers. */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CMD, emptyRow, INSTRUMENTS_MAX, MCP_INSTRUCTIONS, MCP_TOOLS, MCP_TRACKER_TOOLS, mcpCallText, mcpHeardInstrument, mcpHeardScene, mcpHeardSong, mcpTool, mcpTrackerAnswer, mcpTrackerPlan, mcpTrackerSong, mcpTrackerSound, mcpTrackerSounds, mcpTrackerWrong,
  newInstrument, newPattern, newSong, NOTE_OFF, noteName, noteOf, ROW_PARTS, rowText, SECOND_SID, songText, tidyInstrument, tidyRow, tidySong, trkBpm, trkDemoSong, trkHearInstrument, trkHearScene, trkHearSong, trkInstrumentForm, trkInstrumentOf, trkMovesText, trkNoteOf, trkNotesText, trkPreset,
  TRK_PRESETS, trkRowsOf, trkSetMoves, trkToken, trkWaveOf, trkWaveText, type McpTrackerPlan, type TrkSong,
} from '../src';

const rows = (text: unknown, from = 0) => { const wrong: string[] = []; return { rows: trkRowsOf(text, w => wrong.push(w), from), wrong }; };
const plan = (s: TrkSong, input: unknown): McpTrackerPlan => { const p = mcpTrackerPlan(s, input); if ('problems' in p) throw new Error(p.problems.join('\n')); return p; };
const wrongs = (s: TrkSong, input: unknown): string[] => { const p = mcpTrackerPlan(s, input); return 'problems' in p ? p.problems : []; };
const idle = { file: null, dirty: false, playing: null };

describe('the tools', () => {
  it('are six together, before Paint\'s: three that read, one that acts, two that change', () => {
    expect(MCP_TRACKER_TOOLS.map(t => t.name)).toEqual(['tracker_song', 'tracker_sounds', 'tracker_edit', 'tracker_listen', 'tracker_play', 'tracker_file']);
    expect(MCP_TOOLS).toHaveLength(33);
    expect(MCP_TOOLS.slice(20, 26)).toEqual([...MCP_TRACKER_TOOLS]);
    expect(MCP_TRACKER_TOOLS.filter(t => t.write).map(t => t.name)).toEqual(['tracker_edit', 'tracker_file']);
    expect(MCP_TRACKER_TOOLS.filter(t => t.act).map(t => t.name)).toEqual(['tracker_play']);
    for (const t of MCP_TRACKER_TOOLS) { expect(t.inputSchema, t.name).toMatchObject({ type: 'object', additionalProperties: false }); expect(t.title).toMatch(/^SidTracker: /); expect(MCP_INSTRUCTIONS).toContain(t.name); }
    expect(mcpTool('tracker_play')!.inputSchema).toMatchObject({ required: ['do'] });
  });
  it('are named with what they were asked for in the list of calls', () => {
    expect(mcpCallText('tracker_edit', { song: { bpm: 120 }, instruments: [{}, {}], patterns: [{}], clean_up: true })).toBe('tracker_edit: the song, 2 instruments, 1 pattern, clean up');
    expect(mcpCallText('tracker_edit', {})).toBe('tracker_edit: nothing');
    expect(mcpCallText('tracker_play', { do: 'loop', scene: 2 })).toBe('tracker_play: loop scene 2');
    expect(mcpCallText('tracker_file', { do: 'export', format: 'sid', reason: 'x' })).toBe('tracker_file: export sid');
    expect(mcpCallText('tracker_song', {})).toBe('tracker_song');
    expect(mcpCallText('tracker_listen', { instrument: '01', note: 'C-4' })).toBe('tracker_listen: 01, C-4');
  });
});

describe('notes as text', () => {
  it('reads a token a row, with an instrument and a command', () => {
    const r = rows('C-4 C-4:05 c#4:0a:40F | Eb4::a14 . --- ... === =:: off .::F06');
    expect(r.wrong).toEqual([]);
    expect(r.rows.map(rowText)).toEqual(['C-4 .. ...', 'C-4 05 ...', 'C#4 0A 40F', 'D#4 .. A14', '--- .. ...', '--- .. ...', '--- .. ...', '=== .. ...', '=== .. ...', '=== .. ...', '--- .. F06']);
  });
  it('reads notes as a musician writes them', () => {
    expect(['C-0', 'B-7', 'C4', 'Bb3', 'bb3', 'b3', 'Cb4', 'B#3', 'F#2'].map(t => noteName(trkNoteOf(t)!))).toEqual(['C-0', 'B-7', 'C-4', 'A#3', 'A#3', 'B-3', 'B-3', 'C-4', 'F#2']);
    expect([trkNoteOf('C-8'), trkNoteOf('B#7'), trkNoteOf('H-4'), trkNoteOf('C-')]).toEqual([0, 0, null, null]);
  });
  it('holds the row numbers of the lines against the rows before them', () => {
    expect(rows('0: C-4 .*15\n16: D-4 .*15').wrong).toEqual([]);
    expect(rows(['0: C-4 .*15', '16: D-4 .*15']).rows).toHaveLength(32);
    const r = rows('0: C-4 .*14\n16: D-4 .*15');
    expect(r.wrong).toEqual(['a line begins with row 16, but only 15 rows are before it (it is row 15): count the tokens of the line before']);
    expect(rows('32: C-4 . . .\n36: D-4', 32).wrong).toEqual([]);
  });
  it('says what is wrong with where it is, all of it, and never throws', () => {
    expect(rows('C-4 H-4 C-9 C-4:40F C-4::B01 .::F02 .::D1F C-4:0G ........ C-4:01:40F:3 .::40').wrong.map(w => w.split(':')[0])).toEqual(['row 1', 'row 2', 'row 3', 'row 4', 'row 5', 'row 6', 'row 7', 'row 8', 'row 9', 'row 10']);
    expect(rows('C-4:40F').wrong[0]).toContain('written C-4::40F');
    expect(rows('.*200').wrong).toEqual(['more than 128 rows: that is the longest a pattern can be']);
    expect(rows('.*200').rows).toHaveLength(128);
    expect(rows(5).wrong).toHaveLength(1);
    expect(rows(Array.from({ length: 100 }, () => 'X').join(' ')).wrong).toHaveLength(13);
    fc.assert(fc.property(fc.string(), t => { expect(rows(t).rows.length).toBeLessThanOrEqual(128); }));
  });
  it('writes any pattern so that it is read again as the same rows', () => {
    const row = fc.record({ note: fc.integer({ min: 0, max: NOTE_OFF }), ins: fc.integer({ min: 0, max: INSTRUMENTS_MAX }), cmd: fc.integer({ min: 0, max: 15 }), arg: fc.integer({ min: 0, max: 255 }) }).map(tidyRow);
    fc.assert(fc.property(fc.array(fc.oneof({ weight: 2, arbitrary: fc.constant(emptyRow()) }, row), { minLength: 1, maxLength: 128 }), fc.integer({ min: 1, max: 8 }), fc.integer({ min: 1, max: 4 }), (p, beat, beats) => {
      const r = rows(trkNotesText(p, beat, beat * beats));
      expect(r.wrong).toEqual([]); expect(r.rows).toEqual(p);
    }));
    for (const p of trkDemoSong().patterns) expect(rows(trkNotesText(p.rows, 4, 16)).rows).toEqual(p.rows);
    expect(trkNotesText(newPattern(32).rows, 4, 16)).toBe(' 0: .*16\n16: .*16');
    expect(trkToken({ note: noteOf('C-4')!, ins: 0, cmd: CMD.glide, arg: 8 })).toBe('C-4::308');
  });
});

describe('an instrument as an object', () => {
  it('has words for all of the waveform\'s bits', () => {
    for (let w = 0; w < 256; w++) expect(trkWaveOf(trkWaveText(w)), trkWaveText(w)).toBe(w);
    expect([trkWaveOf('square'), trkWaveOf('Saw + Sync'), trkWaveOf('$81'), trkWaveOf('0x11'), trkWaveOf(65), trkWaveOf('none')]).toEqual([0x41, 0x23, 0x81, 0x11, 65, 1]);
    expect([trkWaveOf('organ'), trkWaveOf(256), trkWaveOf(''), trkWaveOf(null), trkWaveOf('constructor')]).toEqual([null, null, null, null, null]);
  });
  it('is the same instrument when it is written back, all the ready-made and any other', () => {
    const back = (i: ReturnType<typeof newInstrument>) => { const wrong: string[] = [], r = trkInstrumentOf(JSON.parse(JSON.stringify(trkInstrumentForm(i))), newInstrument(), w => wrong.push(w)); expect(wrong, i.name).toEqual([]); return r; };
    for (const i of [...TRK_PRESETS.map(p => p.instrument), ...trkDemoSong().instruments]) expect(back(i)).toEqual(i);
    const n = fc.integer({ min: 0, max: 255 }), points = fc.record({ points: fc.array(fc.record({ t: fc.integer({ min: 0, max: 3000 }), v: fc.integer({ min: -2000, max: 4095 }) }), { maxLength: 24 }), loop: fc.integer({ min: -1, max: 24 }) });
    fc.assert(fc.property(fc.record({ ad: n, sr: n, restart: fc.constantFrom('hard', 'soft', 'legato'), test: fc.boolean(), steps: fc.array(fc.record({ frames: n, wave: n, pitch: fc.integer({ min: -48, max: 95 }), abs: fc.boolean(), filter: fc.integer({ min: 0, max: 7 }) }), { maxLength: 64 }), stepLoop: fc.integer({ min: -1, max: 64 }), pulse: points, pulseGoesOn: fc.boolean(),
      vibrato: fc.record({ speed: n, depth: n, delay: n }), tune: fc.integer({ min: -15, max: 15 }), bend: points, filter: fc.record({ use: fc.constantFrom('off', 'own', 'join'), mode: fc.integer({ min: 0, max: 7 }), resonance: n, cutoff: points }) }), x => { const i = tidyInstrument({ name: 'Any', ...x }); expect(back(i)).toEqual(i); }));
  });
  it('is changed only where the object says', () => {
    const was = trkPreset('PWM lead'), wrong: string[] = [], now = trkInstrumentOf({ sustain: 4, vibrato: { depth: 9 }, pulse: 2048 }, was, w => wrong.push(w));
    expect(wrong).toEqual([]);
    expect(now).toEqual({ ...was, sr: 0x40 | (was.sr & 15), vibrato: { ...was.vibrato, depth: 9 }, pulse: { points: [{ t: 0, v: 2048 }], loop: -1 } });
    // a filter that is described is used, a bend is in semitones, a step's note its own
    const f = trkInstrumentOf({ filter: { cutoff: 900 }, bend: { points: [[0, -2], [6, 0.5]] }, steps: [{ wave: 'noise', pitch: 'C-6' }, { frames: 3, pitch: '-12' }], step_loop: 2 }, newInstrument(), w => wrong.push(w));
    expect(wrong).toEqual([]);
    expect(f).toMatchObject({ filter: { use: 'own', cutoff: { points: [{ t: 0, v: 900 }] } }, bend: { points: [{ t: 0, v: -64 }, { t: 6, v: 16 }], loop: -1 }, steps: [{ frames: 1, wave: 0x81, pitch: 72, abs: true }, { frames: 3, wave: 0x41, pitch: -12, abs: false }], stepLoop: 1 });
  });
  it('has a filter for a step where the object gives one', () => {
    const wrong: string[] = [], i = trkInstrumentOf({ filter: { mode: 'low' }, steps: [{ wave: 'pulse', filter: 'off' }, { wave: 'noise', filter: 'band' }, { wave: 'pulse', filter: 'low+high' }, {}] }, newInstrument(), w => wrong.push(w));
    expect(wrong).toEqual([]);
    expect(i.steps.map(s => s.filter)).toEqual([undefined, 2, 5, undefined]);
    expect(trkInstrumentForm(i).steps.map(s => s.filter)).toEqual([undefined, 'band', 'low+high', undefined]);
    trkInstrumentOf({ steps: [{ filter: 'notch' }, { filter: 2 }] }, newInstrument(), w => wrong.push(w));
    expect(wrong.map(w => w.split(':')[0])).toEqual(['steps 1.filter', 'steps 2.filter']);
  });
  it('says each thing that is out of its range, and brings none in quietly', () => {
    const wrong: string[] = [];
    trkInstrumentOf({ attack: 16, decay: -1, sustain: 2.5, release: '3', restart: 'harsh', test: 1, steps: [{ frames: 0, wave: 'organ', pitch: 60 }], step_loop: 2, pulse: { points: [[1, 5000], [1, 0], [400, 0]] }, vibrato: { speed: 64 }, tune: 16, bend: 49, filter: { use: 'on', mode: 'notch', resonance: 16, cutoff: { points: [] }, q: 1 } }, newInstrument(), w => wrong.push(w));
    expect(wrong.map(w => w.split(':')[0].split(' (')[0])).toEqual(['steps 1.wave', 'steps 1.frames', 'steps 1.pitch', 'step_loop', 'filter', 'filter.mode', 'filter.use', 'attack', 'decay', 'sustain', 'release', 'restart', 'test', 'pulse.points 1', 'pulse.points 1', 'pulse.points 2', 'pulse.points 3', 'vibrato.speed', 'tune', 'bend', 'filter.resonance', 'filter.cutoff.points']);
  });
});

describe('tracker_edit', () => {
  const tune = {
    reason: ' A small\ntune ',
    song: { title: 'Bifrost', author: 'Mimir', bpm: 125, rows_per_beat: 4, rows_per_bar: 16, volume: 14 },
    instruments: [{ number: '01', from: 'Bass with kick', name: 'Bass' }, { from: 'Minor chord' }, { number: '03', from: 'PWM lead', name: 'Tune', attack: 1 }],
    patterns: [
      { number: 1, name: 'Bass', instrument: '01', notes: '0: D-2 . . . | D-2 . . . | A-2 . . . | D-2 . . .\n16: C-2 . . . | C-2 . . . | G-2 . . . | C-2 . . .' },
      { name: 'Chords', notes: 'D-3:02 .*15 C-3:02 .*15' }, { number: 3, name: 'Tune', instrument: '03', rows: 64, notes: ['0: A-4 . . . D-5 . . . F-5 . E-5 . D-5 . . .', '16: C-5 .*7 = .*7', '32: A-4 .*31'] },
    ],
    scenes: [{ number: 1, name: 'Intro', voices: [1, 2], rows: 32 }, { name: 'Verse', voices: [1, 2, 3] }, { copy: 2, name: 'Up', transpose: [0, 0, 12] }],
    order: [1, 2, 3, 2],
  };
  it('makes a whole tune of a new song in one call', () => {
    const p = plan(newSong(), tune), s = p.song;
    expect(p.reason).toBe('A small tune');
    expect(s).toMatchObject({ title: 'Bifrost', author: 'Mimir', speed: [6, 6], volume: 14, loop: 0 });
    expect(s.instruments.map(i => i.name)).toEqual(['Bass', 'Minor chord', 'Tune']);
    expect(s.instruments[2]).toEqual({ ...trkPreset('PWM lead'), name: 'Tune', ad: 0x10 | (trkPreset('PWM lead').ad & 15) });
    expect(s.patterns.map(x => [x.name, x.rows.length])).toEqual([['Bass', 32], ['Chords', 32], ['Tune', 64]]);
    expect(s.patterns[0].rows.filter(r => r.note).every(r => r.ins === 1)).toBe(true);
    expect(s.patterns[2].rows[24]).toEqual({ ...emptyRow(), note: NOTE_OFF });
    expect(s.scenes.map(x => [x.name, x.rows, x.cells.map(c => (c ? [c.pattern + 1, c.transpose] : null))])).toEqual([
      ['Intro', 32, [[1, 0], [2, 0], null, null]], ['Verse', 64, [[1, 0], [2, 0], [3, 0], null]], ['Up', 64, [[1, 0], [2, 0], [3, 12], null]], ['Verse 2', 64, [[1, 0], [2, 0], [3, 0], null]],
    ]);
    expect(tidySong(s)).toEqual(s);
    expect(p.lines).toHaveLength(11);
    expect(p.notes).toEqual([]);
    expect(p.scene).toBe(0);
    const a = mcpTrackerAnswer(p, 'done');
    expect(a.isError).toBeUndefined();
    expect(a.text).toContain('- Instrument 02: new, "Minor chord", the ready-made Minor chord');
    expect(a.text).toContain('patterns 1 to 3; scenes 1 Intro, 2 Verse, 3 Up, 4 Verse 2. 0:27 long at 125.3 beats a minute.');
    for (const o of ['declined', 'unanswered', 'changed', 'readonly'] as const) expect(mcpTrackerAnswer(p, o)).toMatchObject({ isError: true });
  });
  it('leaves the song it was given as it was, and what it does not name', () => {
    const s = trkDemoSong(), text = songText(s), p = plan(s, { instruments: [{ number: '0B', release: 12 }], patterns: [{ number: 17, at: 16, notes: 'C-5:0B . = .' }], scenes: [{ number: 2, name: 'Groove on' }] });
    expect(songText(s)).toBe(text);
    expect(p.song.instruments[10]).toEqual({ ...s.instruments[10], sr: (s.instruments[10].sr & 0xf0) | 12 });
    expect(p.song.patterns[16].rows.slice(0, 16)).toEqual(s.patterns[16].rows.slice(0, 16));
    expect(p.song.patterns[16].rows.slice(16, 20).map(trkToken)).toEqual(['C-5:0B', '.', '=', '.']);
    expect(p.song.patterns[16].rows.slice(20)).toEqual(s.patterns[16].rows.slice(20));
    expect(p.song.scenes[1]).toEqual({ ...s.scenes[1], name: 'Groove on' });
    expect(p.song.patterns.filter((x, i) => x !== s.patterns[i])).toHaveLength(1);
    expect(p.lines).toEqual(['Instrument 0B "Lead": ADSR 0 9 10 12 (0 9 10 9 before)', expect.stringMatching(/^Pattern 17 "Tune, calls": rows 16 to 19 written, \d+ notes \(8 before\)$/), 'Scene 2 "Groove": called "Groove on"']);
  });
  it('takes what tracker_song gives', () => {
    const s = trkDemoSong(), all = mcpTrackerSong(s, idle, { patterns: s.patterns.map((_, i) => i + 1) }).text;
    const notes = all.split(/\n\n/).map(t => t.slice(t.indexOf('\n') + 1)), empty = { ...s, patterns: s.patterns.map(p => newPattern(p.rows.length, p.name)) };
    expect(plan(empty, { patterns: notes.map((n, i) => ({ number: i + 1, notes: n })) }).song.patterns).toEqual(s.patterns);
    const forms = s.instruments.map((i, k) => ({ number: k.toString(16).length && (k + 1).toString(16).padStart(2, '0'), ...trkInstrumentForm(i) }));
    expect(plan({ ...s, instruments: s.instruments.map(() => newInstrument()) }, { instruments: forms }).song.instruments).toEqual(s.instruments);
    // and nothing is changed by what is there already
    const same = plan(s, { patterns: notes.map((n, i) => ({ number: i + 1, notes: n })), instruments: forms });
    expect(same.lines).toEqual([]); expect(same.song).toBe(s);
    expect(mcpTrackerAnswer(same, 'done').text).toMatch(/^There was nothing to change/);
  });
  it('keeps what the wheels and knobs did, tells of it, and takes it away when it is asked to', () => {
    const line = (...at: [number, number][]) => ({ points: at.map(([row, v]) => ({ t: row * ROW_PARTS, v })) }), d = trkDemoSong(), s = trkSetMoves(d, 0, { bend: [line([4, 0], [8.5, 64]), line([20, 9], [24, 9])], filter: [{ ...line([0, 100], [32, 900]), mode: 1, voices: 7 }] }), { moves } = s.patterns[0];
    expect(mcpTrackerSong(s, idle, { patterns: [1] }).text.split('\n')[0]).toMatch(/^Pattern 1 ".*", \d+ rows, with movements of wheels and knobs \(pitch in rows 4-8, 20-23; filter in rows 0-31\):$/); expect(mcpTrackerSong(s, idle, {}).text).toContain(', movements of wheels and knobs (pitch; filter), in scene');
    // (whatever is done to the notes, as far as the pattern has rows; and a copy has them too)
    const other = plan(s, { patterns: [{ number: 1, notes: 'C-4:01 .*31' }, { copy: 1, name: 'Once more' }] }).song.patterns; expect(other[0].moves).toEqual(moves); expect(other[other.length - 1].moves).toEqual(moves);
    const short = plan(s, { patterns: [{ number: 1, notes: 'C-4:01 .*5' }] }).song.patterns[0]; expect(short.rows).toHaveLength(6); expect(trkMovesText(short.moves!)).toEqual({ bend: ['4:0 6:28'], filter: ['mode=1 voices=7 0:100 6:250'] });
    const p = plan(s, { patterns: [{ number: 1, movements: false }] }); expect(p.song.patterns[0]).toEqual(d.patterns[0]); expect(p.lines).toEqual([expect.stringMatching(/^Pattern 1 ".*": without what the wheels and knobs did$/)]);
    expect(plan(s, { patterns: [{ number: 1, movements: true }] }).lines).toEqual([]); expect(wrongs(s, { patterns: [{ number: 1, movements: 'none' }] })).toEqual([expect.stringContaining('movements: false, to take them away')]);
  });
  it('finds the tempo that is nearest, with its swing, and says when it is another', () => {
    const tempo = (song: object) => plan(newSong(), { song: { title: 'x', ...song } });
    expect(tempo({ bpm: 125 }).song.speed).toEqual([6, 6]); expect(tempo({ bpm: 125 }).notes).toEqual([]);
    expect(tempo({ bpm: 150 }).song.speed).toEqual([5, 5]); expect(tempo({ bpm: 137 }).song.speed).toEqual([6, 5]);
    expect(tempo({ bpm: 125, swing: 2 }).song.speed).toEqual([8, 4]);
    expect(tempo({ bpm: 128 }).notes).toEqual(['128 beats a minute is not whole frames a row: the nearest there is is 125.3.']);
    expect(tempo({ frames_per_row: [7, 5] }).song.speed).toEqual([7, 5]); expect(tempo({ frames_per_row: 4 }).song.speed).toEqual([4, 4]);
    expect(trkBpm(tempo({ bpm: 125, rows_per_beat: 8 }).song)).toBeCloseTo(125.3, 0); expect(tempo({ bpm: 125, rows_per_beat: 8 }).song.bar).toBe(32);
    expect(wrongs(newSong(), { song: { bpm: 1000 } })).toEqual(['song: bpm: from 12 to 250 with 4 rows a beat']);
    expect(wrongs(newSong(), { song: { bpm: 125, frames_per_row: 6 } })).toHaveLength(1);
    expect(plan(trkDemoSong(), { song: { bpm: 150 } }).notes).toEqual([]);
  });
  it('makes two SIDs of one, and back', () => {
    const two = plan(newSong(), { song: { sids: 2, models: [6581, 8580], second_sid: '$d500' }, patterns: [{ notes: 'C-4:01' }], scenes: [{ number: 1, voices: [1, 0, 0, 2, 0, 2] }] });
    expect(two.song).toMatchObject({ sids: 2, models: [6581, 8580], address2: 0xd500 });
    // (not said: where VICE has an extra SID until it is told otherwise)
    expect(plan(newSong(), { song: { sids: 2 } }).song).toMatchObject({ sids: 2, address2: SECOND_SID });
    expect(two.song.scenes[0].cells.map(c => c && c.pattern + 1)).toEqual([1, null, null, 2, null, 2, null]);
    const one = plan(two.song, { song: { sids: 1 } });
    expect(one.song.scenes[0].cells).toHaveLength(4); expect(one.notes[0]).toContain('2 patterns of voices 4 to 6');
    expect(wrongs(newSong(), { scenes: [{ number: 1, voices: [1, 1, 1, 1] }] })[0]).toContain('three voices'.replace('three', '3'));
  });
  it('has the samples\' numbers for the samples\' channel', () => {
    const p = plan(newSong(), { samples: [{ from: 'Kick' }, { from: 'Snare', name: 'Crack', gain: 150 }], patterns: [{ number: 2, notes: 'C-4:01 . C-4:02 .' }], scenes: [{ number: 1, samples: 2 }] });
    expect(p.song.samples.map(s => [s.name, s.gain])).toEqual([['Kick', 140], ['Crack', 150]]);
    expect(p.song.scenes[0].cells[3]).toEqual({ pattern: 1, transpose: 0 });
    expect(wrongs(p.song, { patterns: [{ number: 2, notes: 'C-4:03' }] })).toEqual(['pattern 2, in the samples\' channel: there is no such sample: row 0 03 (there are 01 to 02, in hexadecimal)']);
    expect(wrongs(newSong(), { samples: [{ name: 'Mine' }] })[0]).toContain('one of the ready-made');
    expect(plan(p.song, { delete: { samples: ['01'] } }).song.patterns[1].rows.map(r => r.ins)).toEqual([0, 0, 1, 0]);
  });
  it('lists all that is wrong at once, and makes nothing', () => {
    const w = wrongs(newSong(), {
      instruments: [{ number: 12 }, { number: '05' }, { from: 'Tuba' }, { from: '09' }, { attack: 99 }],
      patterns: [{ number: 9, notes: 'C-4' }, { rows: 2, notes: 'C-4 . .' }, { notes: 'C-4:1F' }, { copy: 40 }, { notes: 'B-7', transpose: 1 }, { at: 4 }],
      scenes: [{ voices: [77] }, { copy: 40 }, { number: 1, transpose: [0, 5] }], order: [1, 60], delete: { scenes: [50], instruments: ['01', '0'] },
    });
    expect(w).toEqual([
      expect.stringContaining('instruments 1: number: write it as the tracker does, in hexadecimal and as a text: 12 is "0C"'), expect.stringContaining('there is no instrument 05; the last is 02, and the next new one is 03'), expect.stringContaining('no ready-made sound called "Tuba"'), expect.stringContaining('there is no instrument 09'), expect.stringContaining('attack: a whole number from 0 to 15 (99 given)'),
      expect.stringContaining('there is no pattern 9; the last is 1, and the next new one is 2'), expect.stringContaining('its notes have 3 rows, and "rows" says 2'), expect.stringContaining('copy: there is no pattern 40'), expect.stringContaining('row 0\'s B-7 would leave'), expect.stringContaining('at: where notes are put'),
      expect.stringContaining('voices 1: there is no pattern 77 (there are 1 to 7; 0: none)'), expect.stringContaining('copy: there is no scene 40'), expect.stringContaining('transpose 2: that voice has no pattern'),
      expect.stringContaining('pattern 4: there is no such instrument: row 0 1F (there are 01 to 06, in hexadecimal)'), 'order: there is no scene 60 (there are 1 to 3)', 'delete.scenes: there is no scene 50', expect.stringContaining('delete.instruments: a number as the tracker shows it'),
    ]);
    const a = mcpTrackerWrong(w);
    expect(a.isError).toBe(true); expect(a.text).toMatch(/^Nothing was changed: 17 things are wrong/);
    expect(wrongs(newSong(), {})).toHaveLength(1); expect(wrongs(newSong(), { reason: 'x', clean_up: false })).toHaveLength(1);
  });
  it('says what is worth knowing', () => {
    const p = plan(newSong(), { patterns: [{ number: 1, notes: 'C-4 . .' }, { notes: 'C-4:01 .*15' }], scenes: [{ number: 1, rows: 32 }] });
    expect(p.notes).toEqual(['Pattern 1 has 3 rows, which is not whole beats of 4.', expect.stringContaining('Pattern 1\'s first note names no instrument'), 'Pattern 2 is in no scene: it is not heard.', 'Scene 1 has 32 rows and pattern 1 3: it goes round and is cut off in its last round there.']);
    expect(plan(newSong(), { patterns: [{ number: 1, rows: 64, notes: 'C-4:01 . . .' }] }).notes).toEqual(['Pattern 1: its notes are 4 of its 64 rows, the rest are empty.']);
    expect(plan(newSong(), { song: { title: 'x'.repeat(50) } })).toMatchObject({ song: { title: 'x'.repeat(32) }, notes: [expect.stringContaining('was cut to 32 characters')] });
  });
  it('puts the scenes in an order, and takes away what it is told to', () => {
    const s = trkDemoSong(), names = (p: McpTrackerPlan) => p.song.scenes.map(x => x.name);
    const p = plan(s, { order: [10, 1, 1, 2], song: { loop: 2 } });
    expect(names(p)).toEqual(['Outro', 'Intro', 'Intro 2', 'Groove']); expect(p.song.loop).toBe(3);
    expect(names(plan(s, { delete: { scenes: [1, 3, 10] } }))).toEqual(['Groove', 'Lift', 'Chorus', 'Break', 'Samples', 'Rise', 'Finale']);
    // (the numbers are those of the call, though the order has moved them)
    expect(names(plan(s, { order: [3, 2, 1], delete: { scenes: [1] } }))).toEqual(['Verse', 'Groove']);
    expect(plan(s, { song: { loop: 0 } }).song.loop).toBe(-1);
    expect(wrongs(s, { delete: { scenes: s.scenes.map((_, i) => i + 1) } })).toEqual(['delete.scenes: a song has at least one scene']);
    expect(wrongs(newSong(), { delete: { instruments: ['01'] } })).toEqual(['delete.instruments: a song has at least one instrument']);
    const d = plan(s, { delete: { instruments: ['04', '06'] } });
    expect(d.song.instruments.map(i => i.name)).toEqual(s.instruments.filter((_, i) => i !== 3 && i !== 5).map(i => i.name));
    expect(d.song.patterns[17].rows.filter(r => r.note === noteOf('A-4')).every(r => r.ins === 9)).toBe(true);
    const c = plan(s, { patterns: [{ copy: 1 }], instruments: [{ from: 'Kick' }], clean_up: true });
    expect(c.lines[c.lines.length - 1]).toMatch(/^Cleaned up: /); expect(c.song.patterns).toHaveLength(s.patterns.length); expect(c.song.instruments).toHaveLength(s.instruments.length);
  });
  it('gives a song that is in order whatever it is asked', () => {
    const small = fc.integer({ min: -1, max: 6 }), no = fc.constantFrom('00', '01', '02', '03', '05', 'zz', 1, 20), name = fc.option(fc.string({ maxLength: 50 }), { nil: undefined });
    const opt = <T>(x: fc.Arbitrary<T>) => fc.option(x, { nil: undefined, freq: 2 }), token = fc.constantFrom('C-4', 'D-2:01', '.', '=', 'E-3:02:40F', '.::F06', 'A-9', '.*7', 'B-7');
    const some = <T>(x: fc.Arbitrary<T>) => opt(fc.array(x, { maxLength: 3 }));
    fc.assert(fc.property(fc.record({
      song: opt(fc.record({ title: name, bpm: opt(fc.integer({ min: 1, max: 400 })), swing: opt(small), sids: opt(fc.constantFrom(1, 2)), loop: opt(small), rows_per_beat: opt(small), rows_per_bar: opt(small) })),
      instruments: some(fc.record({ number: opt(no), from: opt(fc.constantFrom('Kick', '01', '02', 'Tuba')), attack: opt(small), name })),
      patterns: some(fc.record({ number: opt(small), name, rows: opt(fc.integer({ min: 0, max: 130 })), at: opt(small), notes: opt(fc.array(token, { maxLength: 20 }).map(t => t.join(' '))), copy: opt(small), transpose: opt(small), instrument: opt(no) })),
      scenes: some(fc.record({ number: opt(small), name, rows: opt(small), voices: some(small), samples: opt(small), transpose: some(small), copy: opt(small) })),
      order: some(small), delete: opt(fc.record({ scenes: some(small), instruments: some(no), samples: some(no) })), clean_up: opt(fc.boolean()),
    }), x => {
      const input = JSON.parse(JSON.stringify(x)), from = trkDemoSong(), p = mcpTrackerPlan(from, input);
      if ('problems' in p) { expect(p.problems.length).toBeGreaterThan(0); return; }
      expect(tidySong(p.song)).toEqual(p.song);
      expect(p.scene === null || !!p.song.scenes[p.scene]).toBe(true); expect(p.instrument === null || !!p.song.instruments[p.instrument]).toBe(true);
    }), { numRuns: 200 });
  });
});

describe('reading and hearing', () => {
  const s = trkDemoSong();
  it('tells of the whole song, or of what is named', () => {
    const t = mcpTrackerSong(s, { file: 'C:\\Music\\r.mtrk', dirty: true, playing: { what: 'the song', scene: 1, row: 12 } }, {}).text;
    for (const x of ['"Ratatosk" by Mimir', 'C:\\Music\\r.mtrk, with changes that are not saved', '125.3 beats a minute (6 frames a row, 4 rows a beat, 16 a bar). 1:47 long, then on from scene 2.', 'Playing: the song, now in scene 2, row 12.', '7 "Samples": 64 rows, patterns 6  11  22, samples 26', '0A "Seventh stab": pulse, 4 steps that go round, ADSR 0 9 4 6; 7 notes']) expect(t).toContain(x);
    const one = mcpTrackerSong(s, idle, { scene: 3, instruments: ['0B'] }).text;
    expect(one).toContain('Scene 3 "Verse", 128 rows: voice 1 pattern 2, voice 2 pattern 11, voice 3 pattern 18');
    // (patterns 1 and 2 go round in it: their second round is there)
    expect(one).toContain('\n 80: A#1  A#3  D-5\n'); expect(one).toContain('Pattern 18 "Tune, verse", 128 rows:\n  0: = . A-4:0B .'); expect(one).toContain('"attack": 0');
    expect(mcpTrackerSong(s, idle, { scene: 99 })).toEqual({ text: 'Not found: there is no scene 99: the song has 1 to 10.', isError: true });
    expect(mcpTrackerSong(s, idle, { patterns: [1, 99] }).isError).toBeUndefined();
    expect(mcpTrackerSong(newSong(), idle, {}).text).toContain('A song with no title. It has no file.');
  });
  it('lists the ready-made sounds, and gives one in full', () => {
    const t = mcpTrackerSounds({}).text;
    for (const p of TRK_PRESETS) expect(t).toContain(`- ${p.name}: ${p.what}`);
    expect(JSON.parse(mcpTrackerSounds({ name: 'kick' }).text.split('\n').slice(1).join('\n'))).toEqual(trkInstrumentForm(trkPreset('Kick')));
    expect(mcpTrackerSounds({ name: 'Tuba' })).toMatchObject({ isError: true });
  });
  it('measures a scene, voice by voice', () => {
    const h = trkHearScene(s, 1);
    expect(h.seconds).toBeCloseTo(7.66, 1); expect(h.bars).toHaveLength(4); expect(h.voices.map(v => v.ch)).toEqual([0, 1, 2]);
    expect(h.peak).toBeLessThan(0);
    for (const v of h.voices) { expect(v.faint).toEqual([]); expect(v.db).toBeGreaterThan(-35); expect(v.db).toBeLessThan(h.db + 1); }
    expect(mcpHeardScene(s, h).text).toMatch(/^Scene 2 "Groove" played by itself: 7\.7 s, -\d+ dB in all\. Bar by bar \(16 rows\): -\d+ -\d+ -\d+ -\d+\n- voice 1, pattern 2: 52 notes, -\d+ dB/);
  });
  it('finds the notes nobody would hear, and what is empty', () => {
    // a pulse of no width, and an envelope that has died away before the second note is let go
    const p = plan(newSong(), { instruments: [{ number: '01', pulse: 0 }, { from: 'PWM lead' }], patterns: [{ number: 1, notes: 'C-4:01 .*7 C-4:02 .*7' }], scenes: [{ number: 1, rows: 16 }] }).song, h = trkHearScene(p, 0);
    expect(h.voices[0].notes).toBe(2); expect(h.voices[0].faint.map(n => [n.row, n.ins])).toEqual([[0, 1]]);
    expect(mcpHeardScene(p, h).text).toContain('1 note is as good as silent (under -48 dB): row 0 C-4:01');
    expect(mcpHeardScene(newSong(), trkHearScene({ ...newSong(), scenes: [{ name: '', rows: 16, cells: [null, null, null, null] }] }, 0))).toMatchObject({ isError: true });
  });
  it('measures an instrument through its note, and a song scene by scene', () => {
    const x = mcpTrackerSound(s, { sound: 'pwm lead', note: 'A-4', hold: 400 });
    if (!x || 'error' in x) throw new Error('no sound');
    const h = trkHearInstrument(x.instrument, x.note, x.hold, 8580);
    expect(h.moments.find(m => m.ms > 100)!.pitch).toBeCloseTo(57, 1); expect(h.peak).toBeGreaterThan(-25); expect(h.silentMs).toBeGreaterThan(400);
    expect(mcpHeardInstrument(x, h).text).toMatch(/^PWM lead at A-4, held 400 ms: at its loudest -\d+ dB after/);
    for (const p of TRK_PRESETS) if (p.name !== 'Sample boost') expect(trkHearInstrument(p.instrument, p.group === 'Bass' ? 25 : 49, 500, 8580).faint, p.name).toBe(false);
    const none = trkHearInstrument({ ...newInstrument(), pulse: { points: [{ t: 0, v: 0 }], loop: -1 } }, 49, 500, 8580);
    expect(none.faint).toBe(true); expect(mcpHeardInstrument(x, none).text).toContain('Nothing is heard of it but a click');
    const kick = trkHearInstrument(trkPreset('Kick'), 49, 500, 8580);
    expect(kick.silentMs).toBeLessThan(500); expect(kick.moments[0].wave).toBe(0x81);
    expect([mcpTrackerSound(s, {}), mcpTrackerSound(s, { instrument: '99' }), mcpTrackerSound(s, { instrument: '01', note: 'H-1' })]).toEqual([null, { error: expect.stringContaining('no instrument 99') }, { error: expect.stringContaining('no note') }]);
    const short = plan(s, { order: [1, 2] }).song, all = trkHearSong(short);
    expect(all.scenes.map(y => y.db > -30)).toEqual([true, true]); expect(all.seconds).toBeCloseTo(15.3, 1);
    expect(mcpHeardSong(short, all).text).toContain('2 "Groove": 7.7 s, -');
  });
});
