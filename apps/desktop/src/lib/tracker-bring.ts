/* Sounds brought into SidTracker, and tried (spec 10.10): sound files and instruments picked or dropped, and put in the
 * song (lib/tracker-samples.ts reads and makes them); an instrument of the song played while a button is held; and a
 * sound that is not in the song tried beside what plays, on a SID of its own (workers/tracker.worker.ts, `try`). */
import { create } from 'zustand';
import { instrumentText, INSTRUMENTS_MAX, newSong, readInstrument, SAMPLES_MAX, TRK_INS_EXT, trkAddInstrument, trkAddSample, trkChannels, trkPreset, type TrkInstrument, type TrkPresetGroup, type TrkSample } from '@mimir/core';
import { do_, edit, loadKept, setPref, trk, useTracker } from '../store/tracker';
import { cleanStem } from './tracker-bar';
import { saveTrkFile } from './tracker-files';
import { useHand } from './tracker-keys';
import { backToKeys, trkUi } from './tracker-ui';
import { extOf, mixed, RAW_EXT, readAiff, readWav, sampleName, SAMPLE_SECONDS_MAX, soundSample, SOUND_EXT, type Sound } from './tracker-samples';
import { errorText } from './util';

export interface BroughtFile { name: string; bytes: Uint8Array }
/** files with no head, one at a time: how they are read is asked (TrkSampleEditor.tsx, TrkRawSound) */
export const useRawSounds = create<{ waits: BroughtFile[] }>(() => ({ waits: [] }));

const INS = TRK_INS_EXT.slice(1);
/** whether a file is one the list takes, by its name */
export const takesFile = (name: string): boolean => { const x = extOf(name); return x === INS || SOUND_EXT.includes(x) || RAW_EXT.includes(x); };

/** files picked by the user (in a browser: with its own dialog) */
async function pick(title: string, what: string, extensions: readonly string[], many: boolean): Promise<BroughtFile[]> {
  const kr = window.kr;
  if (kr) {
    const r = await kr.pickFiles({ title, many, from: 'tracker', filters: [{ name: what, extensions: [...extensions] }] });
    if (r?.skipped.length) trkUi.toast(`${r.skipped.join(', ')}: larger than Mimir reads here (16 MB)`, 'warn');
    return r?.files ?? [];
  }
  return new Promise(done => {
    const i = document.createElement('input');
    i.type = 'file'; i.multiple = many; i.accept = extensions.map(x => `.${x}`).join(',');
    i.onchange = () => void readAll(i.files ?? []).then(done, () => done([]));
    i.oncancel = () => done([]);
    i.click();
  });
}
export const readAll = (files: ArrayLike<File>): Promise<BroughtFile[]> => Promise.all(Array.from(files, async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));

let voice = 0;
/** An instrument or a sample picked, and shown at the foot. The cursor goes to a column where it is played (the samples'
 *  is theirs alone, and back to the voice it was in): the keys play what was picked, and that is what is written. */
export function pickSound(kind: 'instrument' | 'sample', n: number): void {
  const st = trk(), { cursor } = st, last = trkChannels(st.song) - 1, there = cursor.ch === last;
  if (!there) voice = cursor.ch;
  const ch = kind === 'sample' ? last : there ? Math.min(voice, last - 1) : cursor.ch;
  st.set({ ...(kind === 'instrument' ? { ins: n, shows: 'instrument' } : { sample: n, shows: 'sample' }), ...(ch === cursor.ch ? {} : { cursor: { ...cursor, ch, col: 0 } }) });
}

// ---- samples --------------------------------------------------------------------------------------------------------
/** a sound file's sound: a WAV and an AIFF are read here, anything else (and a WAV that is packed) by the browser */
async function decode(f: BroughtFile): Promise<Sound> {
  const head = String.fromCharCode(...f.bytes.subarray(0, 4)), read = head === 'RIFF' ? readWav : head === 'FORM' ? readAiff : null;
  let why: unknown = null;
  if (read) { try { return read(f.bytes); } catch (e) { why = e; } }
  try {
    const b = await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(f.bytes.slice().buffer);
    return { rate: b.sampleRate, data: mixed(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i))) };
  } catch { throw why ?? new Error('it is not a sound file that can be read here (WAV, MP3, OGG, FLAC and AIFF are)'); }
}
/** a sample put in the song and picked; false: the song has all it can have */
export function addSample(s: TrkSample): boolean {
  if (trk().song.samples.length >= SAMPLES_MAX) { trkUi.toast(`A song has ${SAMPLES_MAX} samples at the most: ${s.name} was not put in`, 'warn'); return false; }
  edit(`Bring in ${s.name}`, song => trkAddSample(song, s));
  pickSound('sample', trk().song.samples.length);
  return true;
}
/** a sound made into a sample and put in, and what there is to know of it said */
export function addSound(name: string, sound: Sound, playAt = 0): boolean {
  const { sample, cut } = soundSample(name, sound, playAt);
  if (!addSample(sample)) return false;
  if (cut) trkUi.toast(`${name} is ${cut.toFixed(1)} seconds long: its first ${SAMPLE_SECONDS_MAX} were taken, as a sample is no longer than that`, 'warn');
  return true;
}

/** Files put in the song, each as what it is: an instrument, a sound, or bytes that are asked about. */
export async function bringFiles(files: readonly BroughtFile[]): Promise<void> {
  // (opened from elsewhere in Mimir the tab may only just have been shown: the song that was there first)
  await loadKept(newSong);
  const got: string[] = [], waits: BroughtFile[] = [];
  for (const f of files) {
    const x = extOf(f.name);
    try {
      if (x === INS) { if (addInstrument(readInstrument(new TextDecoder().decode(f.bytes)))) got.push(f.name); }
      else if (RAW_EXT.includes(x) && String.fromCharCode(...f.bytes.subarray(0, 4)) !== 'RIFF') waits.push(f);
      else if (addSound(sampleName(f.name), await decode(f))) got.push(f.name);
    } catch (e) { trkUi.toast(`${f.name} was not brought in: ${errorText(e)}`, 'err'); }
  }
  if (got.length > 1) trkUi.toast(`Brought in ${got.length} files`, 'ok');
  if (waits.length) useRawSounds.setState(s => ({ waits: [...s.waits, ...waits] }));
}
export const pickSounds = async (): Promise<void> => bringFiles(await pick('Bring in a sound', 'Sounds', [...SOUND_EXT, ...RAW_EXT], true));

// ---- the ready-made sounds ------------------------------------------------------------------------------------------
/** what they are opened for: the group shown, the instrument one is to replace (0: none is said), and where they stand */
export interface PresetsFor { group: 'All' | TrkPresetGroup | 'Samples'; replace: number; top: number; right: number }
/** the ready-made sounds that are open (TrkPresets.tsx, drawn with the list of instruments) */
export const useTrkPresets = create<{ at: PresetsFor | null }>(() => ({ at: null }));
/** them opened beside the list: from its +, or from elsewhere */
export function openPresets(group: PresetsFor['group'], top = 120, replace = 0): void {
  useTrkPresets.setState({ at: { group, replace, top, right: window.innerWidth - (document.querySelector('.trk-ins')?.getBoundingClientRect().left ?? window.innerWidth) + 6 } });
}
/** the note a ready-made sound is tried at: a bass two octaves down, a chord and a lead where they are played */
export const homeNote = (group: TrkPresetGroup | 'Samples'): number => (group === 'Bass' ? 25 : 49);
/** The keys in the octave a sound was tried in, as it is taken: it is played as it was heard. */
export function homeOctave(group: TrkPresetGroup | 'Samples'): number {
  const to = Math.floor((homeNote(group) - 1) / 12);
  if (trk().octave !== to) setPref('octave', to);
  return to;
}

// ---- instruments ----------------------------------------------------------------------------------------------------
/** an instrument put in the song and picked; false: the song has all it can have */
export function addInstrument(i: TrkInstrument): boolean {
  if (trk().song.instruments.length >= INSTRUMENTS_MAX) { trkUi.toast(`A song has ${INSTRUMENTS_MAX} instruments at the most: ${i.name} was not put in`, 'warn'); return false; }
  edit(`Add ${i.name || 'an instrument'}`, song => trkAddInstrument(song, i));
  pickSound('instrument', trk().song.instruments.length);
  return true;
}
const BOOST = 'Sample boost';
/** The ready instrument that makes samples loud on an 8580, picked: put in the song when it is not there yet. */
export function boostSamples(): void {
  const at = trk().song.instruments.findIndex(i => i.name === BOOST);
  if (at >= 0) pickSound('instrument', at + 1); else if (!addInstrument(trkPreset(BOOST))) return;
  trkUi.toast(`${BOOST} is instrument ${trk().ins.toString(16).toUpperCase().padStart(2, '0')}: a note of it held on a free voice of the first SID makes the samples some three times as loud`, 'info');
}
/** an instrument in another one's place: the notes that have its number get the new sound */
export function putInstrument(n: number, i: TrkInstrument): boolean {
  const old = trk().song.instruments[n - 1];
  if (old) edit(`Replace ${old.name || 'an instrument'}`, s => ({ ...s, instruments: s.instruments.map((x, k) => (k === n - 1 ? i : x)) }));
  return !!old;
}
/** an instrument read from a file: in the place of `n`, or as a new one (0) */
export async function pickInstrument(n = 0): Promise<void> {
  for (const f of await pick(n ? 'An instrument in this one\'s place' : 'Bring in instruments', 'SidTracker instruments', [INS], !n)) {
    try { const i = readInstrument(new TextDecoder().decode(f.bytes)); if (n) putInstrument(n, i); else addInstrument(i); }
    catch (e) { trkUi.toast(`${f.name} was not brought in: ${errorText(e)}`, 'err'); }
  }
}
export async function saveInstrument(i: TrkInstrument): Promise<void> {
  try {
    const r = await saveTrkFile(`${cleanStem(i.name) || 'instrument'}${TRK_INS_EXT}`, new TextEncoder().encode(instrumentText(i)), 'Save the instrument');
    if (r) trkUi.toast(`Saved ${r.path ?? r.name}`, 'ok');
  } catch (e) { trkUi.toast(`The instrument was not saved: ${errorText(e)}`, 'err'); }
}

// ---- tried ----------------------------------------------------------------------------------------------------------
/** how long a sound is heard at the least when its button is only clicked (ms) */
const LEAST = 260;
/** the channels that are let go a little later, as their button was only clicked */
const later = new Map<number, number>();
/** Something of the song played by hand, C at the octave that is set, until what is given back is called: an
 *  instrument on the cursor's voice (or the first that keys are played on), a sample on the samples' channel. When that
 *  is muted another voice plays it, and with none left a SID of its own. */
export function playOwn(what: 'instrument' | 'sample', n: number, at = trk().octave * 12 + 1): () => void {
  const st = trk(), last = trkChannels(st.song) - 1, t = performance.now(), note = what === 'sample' ? 49 : at;
  const all = Array.from({ length: last }, (_, i) => i), heard = (c: number) => !(st.muted & (1 << c));
  const first = [...all.filter(i => st.armed & (1 << i)), st.cursor.ch < last ? st.cursor.ch : Math.min(voice, last - 1), ...all];
  const ch = (what === 'sample' ? [last] : first).find(heard);
  const s = what === 'sample' ? st.song.samples[n - 1] : undefined, i = what === 'instrument' ? st.song.instruments[n - 1] : undefined;
  // (a sample that is only clicked is heard to its end; one that goes round is not)
  const least = s && s.loop < 0 ? (s.to - s.from) / s.pcmRate * 1000 : LEAST, rest = () => Math.max(0, least - (performance.now() - t));
  if (!s && !i) return () => undefined;
  if (ch === undefined) { trySound({ instrument: i, sample: s }, note); let on = true; return () => { if (on) tryOver(rest()); on = false; }; }
  // (what was clicked before this on the same voice is not to let this go)
  window.clearTimeout(later.get(ch)); later.delete(ch);
  do_({ t: 'on', ch, note, ins: n, write: false });
  let on = true;
  return () => {
    if (!on) return;
    on = false;
    // (a key that has the voice by then lets it go itself)
    later.set(ch, window.setTimeout(() => { later.delete(ch); if (!useHand.getState().held.some(h => h.ch === ch)) do_({ t: 'off', ch, note, write: false }); }, rest()));
  };
}
let trying = 0;
/** A sound that is not in the song, beside what plays: held until tryOver, or for `ms`. */
export function trySound(what: { instrument?: TrkInstrument; sample?: TrkSample }, note: number, ms = 0): void {
  window.clearTimeout(trying);
  do_({ t: 'try', note, instrument: what.instrument ?? null, sample: what.sample ?? null });
  if (ms) trying = window.setTimeout(() => do_({ t: 'untry' }), ms);
}
export function tryOver(after = 0): void { window.clearTimeout(trying); trying = window.setTimeout(() => do_({ t: 'untry' }), after); }
