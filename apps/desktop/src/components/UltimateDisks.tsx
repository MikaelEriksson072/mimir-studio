/* =====================================================================
 * The disks mounted in Mimir, for the C64 Ultimate's drive A (spec 13.2l): a button for each, numbered in the order
 * they go in, and Next. A click sends that image to the device's drive A (a copy on the device) and puts the same
 * disk in Mimir's own drive 8, so that the two stay in step; the one last sent is pressed. For a game or a demo on
 * more disks ("TURN DISK AND PRESS SPACE") run on the real C64: no debugger has to run for the buttons to be there.
 * Under the picture in the C64 Ultimate's screen window, and in the C64 Ultimate window's part Its drives.
 * ===================================================================== */
import { ultimateDriveName } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { ultimateMountDisk, useUltimate } from '../lib/ultimate';
import type { ToastKind } from '../lib/types';

export interface UltimateDisksProps {
  host: string;
  toast: (msg: string, kind?: ToastKind) => void;
  /** the disks mounted in Mimir, in the order they go in */
  disks: readonly { name: string; bytes: Uint8Array }[];
  /** the one in Mimir's drive 8 (-1: none): where Next goes on from before any was sent */
  mimirAt: number;
  /** disk `i` was sent: Mimir's own drive 8 gets it too */
  onPut: (i: number) => void;
  /** Mimir's dialog for disk images (`add`: beside the ones mounted); null: there is none here */
  onMount: ((add: boolean) => void) | null;
  /** a click does not take the focus (the screen window: the keys stay with the C64, for the SPACE after the disk) */
  keepFocus?: boolean;
  /** the key that does Next disk where the group is, named in the button's help (the screen window: Page Down) */
  nextKey?: string;
  className?: string;
}

type Disks = readonly { name: string; bytes: Uint8Array }[];
type Say = (msg: string, kind?: ToastKind) => void;

/** the disk after the one Mimir last put in the device's drive A (before any was: after the one in Mimir's drive 8,
 *  `mimirAt`); after the last, the first. -1: no disk is mounted */
export function ultimateNextDiskAt(disks: Disks, mimirAt: number): number {
  const diskIn = useUltimate.getState().diskIn, at = diskIn ? disks.findIndex(d => d.bytes === diskIn) : -1;
  return disks.length ? ((at >= 0 ? at : mimirAt) + 1) % disks.length : -1;
}

/** disk `i` of the ones mounted in Mimir into the device's drive A, and then into Mimir's own drive 8 (`onPut`) */
export async function ultimatePutDisk(host: string, toast: Say, disks: Disks, i: number, onPut: (i: number) => void): Promise<void> {
  const d = disks[i];
  if (d && await ultimateMountDisk(host, toast, 'a', d.name, d.bytes, `Disk ${i + 1} of ${disks.length}: `)) onPut(i);
}

/** Next disk, as the button and the screen window's key (Page Down) do it: said when there is no other disk */
export function ultimateNextDisk(host: string, toast: Say, disks: Disks, mimirAt: number, onPut: (i: number) => void): void {
  if (disks.length < 2) { toast(disks.length ? `${disks[0].name} is the only disk mounted in Mimir: Add… under the picture mounts more beside it` : 'No disk is mounted in Mimir: Mount disks… under the picture mounts one, or several for a game or a demo on more disks', 'info'); return; }
  void ultimatePutDisk(host, toast, disks, ultimateNextDiskAt(disks, mimirAt), onPut);
}

export function UltimateDisks({ host, toast, disks, mimirAt, onPut, onMount, keepFocus, nextKey, className }: UltimateDisksProps) {
  const busy = useUltimate(s => s.busy), diskIn = useUltimate(s => s.diskIn), drives = useUltimate(s => s.drives);
  const at = diskIn ? disks.findIndex(d => d.bytes === diskIn) : -1;
  // (drive A named with its number on the device's serial bus, as the device last said it: `drive A (device 8)`)
  const driveA = ultimateDriveName('a', drives);
  const next = ultimateNextDiskAt(disks, mimirAt);
  const put = (i: number) => ultimatePutDisk(host, toast, disks, i, onPut);
  return (
    <div className={cx('media-switch ult-disks', className)} role="group" aria-label="Disks for the C64 Ultimate" onMouseDown={keepFocus ? e => e.preventDefault() : undefined}>
      <Icon name="disk" size={13} />
      {disks.length > 0 && (
        <span className="media-btns">
          {disks.map((d, i) => (
            <button key={i} type="button" className={cx('media-btn mono', i === at && 'on')} aria-pressed={i === at} disabled={!!busy} aria-label={`Disk ${i + 1} into the C64 Ultimate: ${d.name}`}
              title={i === at ? `${d.name} is the disk Mimir last put in the C64 Ultimate's drive A (disk ${i + 1} of ${disks.length}). A click sends it again`
                : `Put ${d.name} in the C64 Ultimate's drive A (disk ${i + 1} of ${disks.length}): a copy on the device; Mimir's own drive 8 gets the same disk`}
              onClick={() => void put(i)}>{i + 1}</button>
          ))}
        </span>
      )}
      {disks.length > 1 && (
        <button type="button" className="btn small media-next" disabled={!!busy} onClick={() => void put(next)}
          title={`Put the next disk in the C64 Ultimate's drive A: ${disks[next].name} (after the last, the first)${nextKey ? `. ${nextKey} does the same, also while the keys go to the C64` : ''}`}>
          <span className="lbl">Next disk</span><Icon name="right" size={12} />
        </button>
      )}
      <span className="media-name mono small" title={at >= 0 ? `${disks[at].name} is in the C64 Ultimate's ${driveA.name}: Mimir put it there${driveA.off ? `. The drive is switched off on the device: the C64 does not see the disk until it is switched on (the C64 Ultimate window)` : ''}` : undefined}>
        {at >= 0 ? `${disks[at].name} in ${driveA.name}${driveA.off ? ', switched off' : ''}` : disks.length ? 'a click puts that disk in drive A' : 'no disk is mounted in Mimir'}
      </span>
      {onMount && (
        <button type="button" className="btn small ult-disks-more" onClick={() => onMount(disks.length > 0)}
          title={disks.length ? 'Mount more disk images in Mimir, beside these: they get buttons here' : 'Mount disk images in Mimir, one or several for a game or a demo on more disks: each gets a button here, which puts it in the C64 Ultimate\'s drive A'}>
          {disks.length ? 'Add…' : 'Mount disks…'}
        </button>
      )}
    </div>
  );
}
