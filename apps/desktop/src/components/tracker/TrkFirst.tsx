/* Where to begin (SidTracker, spec 10.10): over the free channels of a new song that nothing has been done to, the demo
 * song, the ready-made sounds, and the keys that play. It goes as soon as something is heard or done, and is never over
 * what somebody has made. */
import React, { useEffect } from 'react';
import { trkChannels, trkVoices } from '@mimir/core';
import { playSong, trk, useTracker, useTrkNow } from '../../store/tracker';
import { openPresets } from '../../lib/tracker-bring';
import { onePress } from '../../lib/tracker-ui';
import { openTrkDemo } from '../../lib/tracker-files';
import { isUntouched, useTrkEdit } from '../../lib/tracker-typing';
import { Icon } from '../../lib/icons';

/** the demo song in this one's place, and heard */
export const playDemo = (): void => { void openTrkDemo().then(ok => { if (ok) playSong('start', false); }); };
const away = (): void => useTrkEdit.setState({ begun: trk().song });
/** whether the card is shown: `begun` is the new song it was put away for */
export function useFirst(): boolean {
  const song = useTracker(s => (isUntouched(s) ? s.song : null)), begun = useTrkEdit(s => s.begun);
  return !!song && begun !== song;
}

export function TrkFirst() {
  const on = useFirst(), channels = useTracker(s => trkChannels(s.song)), roll = useTracker(s => s.view === 'roll'), samples = useTracker(s => s.cursor.ch === trkVoices(s.song));
  useEffect(() => (on ? useTrkNow.subscribe(n => { if (n.hand.some(h => h > 0) || n.tried > 0) away(); }) : undefined), [on]);
  // (a new song has no samples to draw with: the roll says there where to get some)
  if (!on || (roll && samples)) return null;
  return (
    <div className="trk-first" style={{ '--n': channels } as React.CSSProperties}>
      <section aria-label="Where to begin">
        <button className="trk-first-b primary" title="Opens the demo song and starts it. Everything in it can be changed" onClick={playDemo}><Icon name="play" size={16} /><span><b>Play the demo song</b><small>Listen, and change it while it plays</small></span></button>
        <button className="trk-first-b" title="The ready-made sounds: basses, leads, chords, drums" onClick={e => { onePress(e); openPresets('All'); }}><Icon name="music" size={16} /><span><b>Pick a sound</b><small>Hear the ready-made ones and take one</small></span></button>
        {roll ? <p>or draw a note: click in the grid</p> : <p>or just play: {['Z', 'X', 'C', 'V', 'B', 'N', 'M'].map(k => <kbd key={k}>{k}</kbd>)}</p>}
        <button className="icon-btn trk-first-x" aria-label="Put this away" title="Put this away" onClick={away}><Icon name="x" size={13} /></button>
      </section>
    </div>
  );
}
