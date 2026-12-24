/* The first SID doubled on the second (SidTracker, spec 10.10): offered where two SIDs are chosen, for as long as the
 * voices 4-6 have nothing of their own. Pressed again another way, they are doubled that way instead. */
import React from 'react';
import { trkDoubled, trkDoubleSid } from '@mimir/core';
import { edit, editDone, useTracker } from '../../store/tracker';
import { cx } from '../../lib/util';

const WAYS: readonly { by: number; text: string; title: string }[] = [
  { by: -12, text: 'Octave down', title: 'SID 2 plays what SID 1 does, an octave lower' }, { by: 0, text: 'Same', title: 'SID 2 plays just what SID 1 does: wide with two different SID models' }, { by: 12, text: 'Octave up', title: 'SID 2 plays what SID 1 does, an octave higher' },
];
export function TrkDouble() {
  const by = useTracker(s => trkDoubled(s.song)), offered = useTracker(s => s.song.sids === 2 && (trkDoubled(s.song) !== null || s.song.scenes.every(x => !x.cells[3] && !x.cells[4] && !x.cells[5])));
  if (!offered) return null;
  const double = (to: number) => { edit('Double SID 1 on SID 2', s => trkDoubleSid(s, to)); editDone(); };
  return (
    <div className="trk-double" role="group" aria-label="Double SID 1 on SID 2">
      <span>Double SID 1 on SID 2<small>the same patterns on the voices 4-6</small></span>
      <div className="trk-seg">{WAYS.map(w => <button key={w.by} className={cx(w.by === by && 'on')} aria-pressed={w.by === by} title={w.title} onClick={() => double(w.by)}>{w.text}</button>)}</div>
    </div>
  );
}
