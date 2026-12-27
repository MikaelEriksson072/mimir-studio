/* The set that was just recorded (SidTracker's live view, spec 10.10), at the foot of the pads until something is done
 * with it: its sound saved, its notes made into scenes, both, or neither. It lies in the place of the keys' help and over
 * the edge of the pads, so that none of them is moved as it comes. */
import React from 'react';
import { useTracker, useTrkNow } from '../../store/tracker';
import { addTake, byHand, dropTake, kept, saveTakeSound, takeLacks, takeLength, useTakes } from '../../lib/tracker-set';
import { cx } from '../../lib/util';

/** whether there is one to show: not while the next one is recorded */
export const useTaken = (): boolean => { const on = useTakes(s => s.list.length > 0), going = useTrkNow(n => n.taken >= 0); return on && !going; };

export function TrkTaken() {
  const t = useTakes(s => s.list[0]), more = useTakes(s => s.list.length - 1), saving = useTakes(s => s.saving), channels = useTracker(s => s.song.sids);
  if (!t) return null;
  const lacks = takeLacks(t), hand = byHand(t.by), mine = saving?.id === t.id, scenes = t.rows > 0 && !t.other;
  return (
    <div className={cx('trk-lv-foot take', kept(t) && 'kept', channels === 2 && 'two')} role="group" aria-label="The set you recorded">
      <i aria-hidden="true" />
      <p role="status"><b>{takeLength(t)}</b>{(lacks || more > 0) && <small title={lacks}>{lacks || `${more} more under it`}</small>}</p>
      {t.sound.samples > 0 && <button className={cx('btn', !t.saved && 'primary')} disabled={!!saving} aria-label={mine ? undefined : 'Save the sound (.wav)…'} title="The set as it was heard, as a sound file: with the filter, the bends and all you did by hand" onClick={() => void saveTakeSound(t.id)}>{mine ? `Saving ${Math.round(saving.part * 100)} %` : <span>Save the sound{t.saved ? ' again' : <span className="wide"> (.wav)</span>}…</span>}</button>}
      {scenes && <button className="btn trk-t-add" disabled={t.added} aria-label={t.added ? 'Added to the song' : 'Add it to the song as scenes'} title={`New scenes after the song's own, whole bars that play the set again: the clips as you started and stopped them, the notes you played and what you turned${hand ? `, but not ${hand} as you changed it` : ''}`} onClick={() => addTake(t.id)}><span>{t.added ? <>Added<span className="wide"> to the song</span></> : <>Add <span className="wide">it to the song </span>as scenes</>}</span></button>}
      <button className="btn trk-t-drop" disabled={mine} title={kept(t) ? 'Close this' : 'Let the set go: its sound and its notes'} onClick={() => dropTake(t.id)}>{kept(t) ? 'Done' : 'Throw it away'}</button>
    </div>
  );
}
