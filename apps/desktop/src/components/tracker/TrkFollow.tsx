/* Whether Edit and the piano roll go along with the song as it plays (SidTracker, spec 10.10, Följa låten): the button that
 * says so and turns it off and on, and the orange one over a view that was left behind, with the way back to the song. */
import React from 'react';
import { useTracker, useTrkNow } from '../../store/tracker';
import { followSong, useAway } from '../../lib/tracker-typing';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';

/** Lit as long as the view goes along, orange while the song plays on without it. In Edit it is in the bar; the piano roll
 *  has it among its own tools, beside what else says how much of the song is seen. `className`: the look of its row. */
export function FollowButton({ className }: { className: string }) {
  const away = useAway(), follow = useTracker(s => s.follow) && !away, roll = useTracker(s => s.view === 'roll'), what = roll ? 'piano roll' : 'pattern', stays = roll ? 'where it is' : 'where the cursor is';
  return (
    <button className={cx(className, 'trk-follow', follow && 'on', away && 'away')} aria-pressed={follow} aria-label="Follow the song" onClick={() => followSong()}
      title={follow ? `The ${what} goes along with the song as it plays. Click: it stays ${stays} (F8)` : `The ${what} stays ${stays}${away ? ' while the song plays on' : ' as the song plays'}. Click: it goes along with the song${away ? ' again' : ''} (F8)`}>
      <Icon name="follow" size={15} /><span>Follow<span className="trk-follow-song"> the song</span></span>
    </button>
  );
}

/** The song plays on and the view stays where it was put, or where it was as Follow was turned off: where the song is, and
 *  the way there. In the colour of the scene that plays, which is the other way. */
export function FollowChip() {
  const away = useAway(), shown = useTracker(s => s.scene), at = useTrkNow(s => (s.mode === 'song' ? s.scene : -1)), name = useTracker(s => s.song.scenes[at]?.name);
  if (!away) return null;
  return (
    <button className="trk-refollow" onClick={() => followSong(true)} title="This stays where it is while the song plays on. Click, or F8: go along with the song again. So does a click on the scene that plays">
      <Icon name="follow" size={15} /><b>Follow the song</b>{at !== shown && at >= 0 && <span>now in {at + 1}{name ? ` ${name}` : ''}</span>}<kbd aria-hidden="true">F8</kbd>
    </button>
  );
}
