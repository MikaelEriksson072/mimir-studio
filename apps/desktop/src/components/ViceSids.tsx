/* Where a program is exported for others to start (Export to a disk image, Release, SidTracker's C64 program): the SIDs its
 * music is for, when that is more than the one a C64 has, and how VICE is set for them (spec 13.2m). A disk or a program
 * cannot say it to VICE: one the user starts has one SID, and an extra one is at $de00 until the user says otherwise.
 * There a new song of SidTracker's has it too; most other tunes have it at $d420. */
import { tuneSidsText, viceSidSettings, withoutSids } from '../lib/c64-sids';
import { Icon } from '../lib/icons';

/** `more`: the SIDs besides the one at $d400 (none: nothing is shown); `started`: what a VICE that is started from here
 *  has (viceStartSays) */
export function ViceSids({ more, started }: { more: readonly number[]; started?: string }) {
  if (!more.length) return null;
  const set = viceSidSettings(more), n = set.at.length;
  return (
    <div className="vice-sids small" role="note" aria-label="The SIDs its music is for">
      <Icon name="music" size={14} />
      <p><b>The music is {tuneSidsText([0xd400, ...more].map(address => ({ address })))}.</b> A VICE you start yourself has to be set for them: in <b>Preferences → Settings… → Audio → SID</b>, <b>Extra SIDs</b> is <b>{set.extra}</b>
        {set.at.map((s, i) => <span key={s.name}>{i === n - 1 ? ' and ' : ', '}<b>{s.name}</b> is <b>{s.address}</b>{s.first ? ` (not ${s.first})` : ' (VICE\'s default)'}</span>)}.
        {' '}Otherwise {withoutSids(more)}.{started ? <span className="muted"> {started}</span> : null}</p>
    </div>
  );
}
