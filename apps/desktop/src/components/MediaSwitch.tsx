/* =====================================================================
 * The disks (or the tapes) mounted together (spec 13.5r): a button for each, numbered in the order they go in, the
 * one in drive 8 (or the datasette) pressed, and Next, which puts the one after it in (after the last, the first).
 * A game or a demo on more disks asks for the next one ("INSERT DISK 2", "TURN DISK AND PRESS SPACE"): a click puts it
 * in, in the Explorer and in the whole C64 being debugged alike. In the Explorer's Disk and Tape sections, and over the
 * C64's screen while it is debugged.
 * ===================================================================== */
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';

export interface MediaSwitchProps {
  kind: 'disk' | 'tape';
  /** the images' file names, in the order they go in */
  names: readonly string[];
  /** the one in drive 8 or the datasette (-1: none) */
  at: number;
  onPut: (i: number) => void;
  onNext: () => void;
  /** a right-click on one of them: its menu (the Explorer's: put it in, take it out of the ones mounted) */
  onMenu?: (i: number, x: number, y: number) => void;
  /** the name of the one in shown after the buttons */
  showName?: boolean;
  className?: string;
}

export function MediaSwitch({ kind, names, at, onPut, onNext, onMenu, showName = true, className }: MediaSwitchProps) {
  const disk = kind === 'disk', into = disk ? 'drive 8' : 'the datasette', Kind = disk ? 'Disk' : 'Tape';
  const next = names.length ? names[(at + 1) % names.length] : null;
  const how = disk
    ? 'as a hand changes it: the one in slides out, the drive stands empty half a second, and this one slides in'
    : 'as a hand changes it: the one in comes out (PLAY up), and half a second later this one goes in with PLAY down, wound to where it was when it last came out';
  return (
    <div className={cx('media-switch', className)} role="group" aria-label={disk ? 'Disks mounted' : 'Tapes there'}>
      <Icon name={kind} size={13} />
      <span className="media-btns">
        {names.map((n, i) => (
          <button key={i} type="button" className={cx('media-btn mono', i === at && 'on')} aria-pressed={i === at} aria-label={`${Kind} ${i + 1}: ${n}`}
            title={i === at ? `${n} is in ${into} (${kind} ${i + 1} of ${names.length})${onMenu ? '. Right-click: take it out of the ones mounted' : ''}`
              : `Put ${n} into ${into} (${kind} ${i + 1} of ${names.length}), ${how}${onMenu ? '. Right-click: take it out of the ones mounted' : ''}`}
            onClick={() => onPut(i)} onContextMenu={onMenu && (e => { e.preventDefault(); onMenu(i, e.clientX, e.clientY); })}>{i + 1}</button>
        ))}
      </span>
      {names.length > 1 && (
        <button type="button" className="btn small media-next" onClick={onNext}
          title={`Put the next ${kind} into ${into}: ${next} (after the last, the first)${disk ? ' (Alt+N; Alt+Shift+N the one before)' : ''}`}>
          <span className="lbl">Next</span><Icon name="right" size={12} />
        </button>
      )}
      {showName && at >= 0 && <span className="media-name mono small" title={`${names[at]} is in ${into}`}>{names[at]}</span>}
    </div>
  );
}
