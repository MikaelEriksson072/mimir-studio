/* A set that was recorded in SidTracker (spec 10.10), until it is kept or let go: what was played as rows, which are made
 * into scenes of the song, whole bars of them, and the sound as it was heard, which is saved as a .wav. Both can be done.
 * What was moved by hand beside the notes (the filter, the tempo, a wheel that bends them) is in the sound alone, and that is
 * said. A set that nothing was done with is not lost when the next one is recorded: it waits under it. */
import { create } from 'zustand';
import { trkSetMoved, trkSetResult, trkTakeRows, type TrkSet, type TrkSong } from '@mimir/core';
import { edit, editDone, trk, useTracker } from '../store/tracker';
import { trkSets, trkTaking, type SetTaken } from './tracker-audio';
import { cleanStem, songFile, stemOf, timeText } from './tracker-bar';
import { askClosing } from './closing';
import { recordSet, useLive } from './tracker-perform';
import { soundFile, soundSeconds, soundSize, type SetSound } from './tracker-record';
import { trkUi } from './tracker-ui';
import { errorText } from './util';

export interface Take extends SetTaken {
  id: number;
  /** the rows its scenes have, whole bars of them (0: no notes, or they were another song's), and their bar */
  rows: number; bar: number;
  /** what was done with it */
  added: boolean; saved: boolean;
  /** the song's name as it was recorded, for its file */
  stem: string;
  /** the song before and after its scenes were put there: they can be undone, and done again */
  scenes?: { was: TrkSong; now: TrkSong };
}
/** the sets there are, the last recorded first; and the one whose sound is written now, with how much of it is */
export const useTakes = create<{ list: Take[]; saving: { id: number; part: number } | null }>(() => ({ list: [], saving: null }));
const list = (): Take[] => useTakes.getState().list;
const change = (id: number, p: Partial<Take>): void => useTakes.setState(s => ({ list: s.list.map(t => (t.id === id ? { ...t, ...p } : t)) }));
export const dropTake = (id: number): void => useTakes.setState(s => ({ list: s.list.filter(t => t.id !== id) }));
export const kept = (t: Pick<Take, 'added' | 'saved'>): boolean => t.added || t.saved;
const HOW = { keep: true, bars: true } as const, ADD = 'Add the set';

// ---- in words -------------------------------------------------------------------------------------------------------
const some = (k: number, what: string): string => `${k} ${what}${k === 1 ? '' : 's'}`;
const listed = (a: readonly string[]): string => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0] ?? '');
/** what was done by hand that no scene has ('': nothing) */
export const byHand = (by: SetTaken['by']): string => listed([by.filter && 'the filter', by.tempo && 'the tempo', by.bend && 'the pitch', by.vibrato && 'the vibrato', by.pulse && 'the pulse width'].filter((x): x is string => !!x));
/** how long a set is: the bars of its scenes, and the time of its sound */
export function takeLength(t: Pick<Take, 'rows' | 'bar' | 'sound'>): string {
  const time = t.sound.samples ? timeText(soundSeconds(t.sound)) : '';
  return t.rows ? `${some(Math.round(t.rows / t.bar), 'bar')}${time ? `, ${time} of sound` : ''}` : `${time} of sound`;
}
/** what the scenes of it do not have, said plainly ('': they have all) */
export function takeLacks(t: Pick<Take, 'rows' | 'other' | 'by' | 'sound'>): string {
  const hand = byHand(t.by);
  if (t.other) return 'Another song was opened, so there is only the sound';
  if (t.rows && hand) return `Not in the scenes: ${hand}, moved by hand. The sound has ${hand.includes(' and ') ? 'them' : 'it'}`;
  return t.sound.full ? `The sound has the first ${timeText(soundSeconds(t.sound))}, the most that is kept` : '';
}

// ---- a set is over --------------------------------------------------------------------------------------------------
let ids = 0;
/** those that wait for it: the window that is to close */
let waiting: ((t: Take | null) => void)[] = [];
/** the user has said that the window may close without them */
let given = false;
trkSets({
  over: t => {
    given = false;
    const { song, name } = trk(), rows = t.other ? 0 : trkTakeRows(song, t.set.rows, HOW), told = (x: Take | null) => { for (const f of waiting.splice(0)) f(x); };
    if (!rows && !t.sound.samples) { trkUi.toast('Nothing was played, so there is no set to keep', 'info'); told(null); return; }
    const take: Take = { ...t, id: ++ids, rows, bar: song.bar, added: false, saved: false, stem: cleanStem(name ? stemOf(name) : song.title) || 'song' };
    useTakes.setState(s => ({ list: [take, ...s.list.filter(x => !kept(x) || x.id === s.saving?.id)] }));
    if (trk().view !== 'live') trkUi.toast(`The set is recorded: ${takeLength(take)}. It waits at the foot of the live view`, 'ok');
    told(take);
  },
  full: s => trkUi.toast(`The sound of the set is ${timeText(s)} long, the most that is kept: what you play now is not in it. The notes go on being recorded`, 'warn'),
});
// (the sets follow the song: what was moved or taken out of it has other numbers; another song has nothing of theirs)
useTracker.subscribe((s, was) => {
  if (s.song === was.song || !list().length) return;
  const other = !s.past.length && !s.future.length;
  /** whether its scenes are in the song: undone they can be made again, and with Redo they are there again */
  const inSong = ({ added, scenes: x }: Take): boolean => (!x ? added : s.future.some(f => f.song === x.now) ? false : added || s.past.some(p => p.what === ADD && p.song === x.was));
  useTakes.setState(x => ({ list: x.list.flatMap(t => {
    if (t.other) return [t];
    if (other) return kept(t) && x.saving?.id !== t.id ? [] : [{ ...t, other: true, rows: 0 }];
    const set = trkSetMoved(t.set, was.song, s.song), added = inSong(t);
    return set === t.set && added === t.added ? [t] : [{ ...t, set, added }];
  }) }));
});

// ---- made into scenes -----------------------------------------------------------------------------------------------
/** The set as new scenes after the song's own. Nothing that is seen or heard changes: the frame goes to the first of them
 *  (and the editor has it too, when it is shown). */
export function addTake(id = list()[0]?.id): void {
  const t = list().find(x => x.id === id), { song } = trk();
  if (!t || t.other) return;
  const r = addSet(song, t.set);
  if (!r.scenes) { trkUi.toast(r.lost ? 'The song is full: there is no room for the scenes of the set' : 'There are no notes in the set', r.lost ? 'warn' : 'info'); return; }
  edit(ADD, () => r.song); editDone();
  const scene = song.scenes.length, hand = byHand(t.by);
  useTracker.setState({ scene, cursor: { ch: trk().cursor.ch, row: 0, col: 0 }, mark: null });
  useLive.setState({ at: { scene, ch: -1 } });
  change(t.id, { added: true, scenes: { was: song, now: r.song } });
  const less = [r.lost ? `The last ${some(r.lost, 'row')} did not fit` : '', r.without ? `${some(r.without, 'instrument')} had no room and ${r.without === 1 ? 'is' : 'are'} the first one there` : '', hand ? `Not in them: ${hand}, as moved by hand` : ''].filter(Boolean);
  trkUi.toast([`The set is in the song: ${some(r.scenes, 'new scene')} after the last${r.patterns ? `, ${some(r.patterns, 'new pattern')}` : ''}`, ...less].join('. '), r.lost || r.without ? 'warn' : 'ok');
}
const addSet = (song: TrkSong, set: TrkSet) => trkSetResult(song, set, HOW);

// ---- its sound saved ------------------------------------------------------------------------------------------------
const kr = typeof window === 'undefined' ? undefined : window.kr;
const megabytes = (n: number): string => `${n < 1e7 ? (n / 1e6).toFixed(1) : Math.round(n / 1e6)} MB`;
/** The sound written where the user says, some megabytes at a time; null: the dialog was cancelled. */
async function writeSound(name: string, s: SetSound, told: (part: number) => void): Promise<string | null> {
  const size = soundSize(s), parts = soundFile(s);
  let done = 0;
  if (!kr) {
    const all: Blob[] = [];
    for await (const p of parts) { all.push(new Blob([p])); told((done += p.length) / size); }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(all, { type: 'audio/wav' })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    return name;
  }
  const next = async () => { const r = await parts.next(); if (!r.done) done += r.value.length; return r.done ? null : r.value; };
  const first = (await next())!, more = done < size;
  const r = await kr.saveFile({ name, bytes: first, title: 'Save the sound of the set', from: 'tracker', ...(more ? { more } : {}) });
  if (!r || !r.more) return r?.path ?? null;
  try {
    for (;;) {
      told(done / size);
      const bytes = await next();
      if (!bytes) throw new Error('its end is missing');
      const at = await kr.saveFileMore({ id: r.more, bytes, ...(done >= size ? { last: true } : {}) });
      if (at) return at.path;
    }
  } catch (e) { await kr.saveFileMore({ id: r.more }).catch(() => null); throw e; }
}
/** the sound that is written now */
let writing: { id: number; done: Promise<boolean> } | null = null;
/** The set's sound saved as a .wav, 16 bits, in one channel when both sides are the same; true: it is. While it is
 *  written it is not begun again, but waited for; nothing else is written meanwhile. */
export async function saveTakeSound(id = list()[0]?.id): Promise<boolean> {
  const t = list().find(x => x.id === id);
  if (!t || !t.sound.samples) return false;
  if (writing) return writing.id === t.id ? writing.done : false;
  const mine = writing = { id: t.id, done: writeTake(t) };
  return mine.done.finally(() => { writing = null; });
}
async function writeTake(t: Take): Promise<boolean> {
  const told = (part: number) => useTakes.setState({ saving: { id: t.id, part } });
  told(0);
  try {
    const at = await writeSound(songFile({ title: '' }, `${t.stem} live.wav`, '.wav'), t.sound, told);
    if (!at) return false;
    change(t.id, { saved: true });
    trkUi.toast(`Saved ${at}: ${timeText(soundSeconds(t.sound))}, ${t.sound.stereo ? 'stereo' : 'mono, as both sides are the same'}, ${megabytes(soundSize(t.sound))}`, 'ok');
    return true;
  } catch (e) { trkUi.toast(`The sound was not saved: ${errorText(e)}`, 'err'); return false; } finally { useTakes.setState({ saving: null }); }
}
// (the window closes: a set nothing was done with is in no file, one that is recorded is not over, or not all here yet,
// and one that is written is not all in its file)
askClosing(async () => {
  if (given) return null;
  const going = trkTaking(), t = list().find(x => x.sound.samples > 0 && (!kept(x) || x.id === writing?.id));
  if (!going && !t) return null;
  const over = (): Promise<Take | null> => new Promise(done => { waiting.push(done); recordSet(false); setTimeout(() => done(null), 20_000); });
  return {
    what: going ? 'The set that is recorded' : `The set you recorded (${takeLength(t!)})`, why: '', sound: true,
    // (it can have come to its end while the question stood there)
    save: async () => { const x = !going ? t! : trkTaking() ? await over() : list().find(x => !kept(x) && x.sound.samples > 0) ?? null; if (x && writing && writing.id !== x.id) await writing.done; return x ? saveTakeSound(x.id) : going; },
    drop: () => { given = true; },
  };
});
