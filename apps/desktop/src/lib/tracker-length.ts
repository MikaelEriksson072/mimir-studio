/* How long SidTracker's song is (spec 10.10), as the engine plays it with its speed commands counted. The scenes' head
 * and the song's info show this one, so that they say the same. Worked out again a moment after an edit that can change
 * it, as a long song takes some ms and a value that is drawn changes the song sixty times a second. */
import { create } from 'zustand';
import type { TrkSong } from '@mimir/core';
import { useTracker } from '../store/tracker';
import { songSeconds, timeText } from './tracker-bar';

/** the longest that is worked out, in seconds, and how long after an edit, in ms */
const MOST = 1200, REST = 250;
/** what of a song its length comes from (its instruments, names and samples do not count) */
const sameLength = (a: TrkSong, b: TrkSong): boolean => a.scenes === b.scenes && a.patterns === b.patterns && a.clock === b.clock && a.speed[0] === b.speed[0] && a.speed[1] === b.speed[1];
/** a song's length as it is written everywhere */
export const lengthText = (seconds: number): string => (seconds >= MOST - 1 ? 'over 20:00' : timeText(seconds));

const useSeconds = create<{ of: TrkSong | null; seconds: number }>(() => ({ of: null, seconds: 0 }));
let timer = 0;
function work(): void { clearTimeout(timer); timer = 0; const { song } = useTracker.getState(); useSeconds.setState({ of: song, seconds: songSeconds(song, MOST) }); }
useTracker.subscribe((s, was) => {
  const { of } = useSeconds.getState();
  // (nobody has asked for it yet)
  if (s.song === was.song || !of) return;
  // (another song: at once)
  if (!s.past.length && !s.future.length) { if (!sameLength(of, s.song)) work(); return; }
  if (sameLength(of, s.song)) { clearTimeout(timer); timer = 0; return; }
  if (!sameLength(was.song, s.song) || !timer) { clearTimeout(timer); timer = window.setTimeout(work, REST); }
});
/** the seconds the song in the tracker lasts, once through */
export function useSongLength(): number {
  if (!useSeconds.getState().of) work();
  return useSeconds(s => s.seconds);
}
/** the same, for what is not drawn */
export const songLength = (): number => { if (!useSeconds.getState().of) work(); return useSeconds.getState().seconds; };
