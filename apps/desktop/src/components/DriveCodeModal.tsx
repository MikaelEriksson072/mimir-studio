/* The drive's own code a run of the whole C64 had its 1541 run (spec 10.7, the timeline of loads' Drive CPU lane): the
 * code as it was in the drive's RAM, disassembled from the start of each page its PC was seen in (core's
 * driveCodeLines), each instruction with how often the PC was there (a raster line's sample), its VIA registers and
 * the routines of the ROM it calls named. Copy puts it on the clipboard as text. */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { driveCodeBytes, driveCodeLines, driveCodeText, h4, type DriveCodeSnap } from '@mimir/core';
import { cx } from '../lib/util';
import { Modal } from './Modal';
import { secondsText } from './LoadTimeline';

/** the pages of the drive's RAM bit n of `pages` says, as ranges: $0300–$04ff, $0700–$07ff */
export function pagesText(pages: number): string {
  const out: string[] = [];
  for (let p = 0; p < 8;) {
    if (!((pages >> p) & 1)) { p++; continue; }
    let q = p;
    while (q + 1 < 8 && (pages >> (q + 1)) & 1) q++;
    out.push(`$${h4(p << 8)}–$${h4((q << 8) | 0xff)}`);
    p = q + 1;
  }
  return out.join(', ');
}

export function DriveCodeModal({ snap, onClose }: { snap: DriveCodeSnap; onClose: () => void }) {
  const lines = useMemo(() => driveCodeLines(snap), [snap]);
  const most = Math.max(1, ...lines.map(l => l.heat));
  const [copied, setCopied] = useState(false);
  // (the hottest instruction in view as it opens)
  const hotRef = useRef<HTMLTableRowElement>(null);
  useLayoutEffect(() => { hotRef.current?.scrollIntoView({ block: 'center' }); }, []);
  const hot = lines.reduce((a, l, i) => (l.heat > lines[a].heat ? i : a), 0);
  const ran = lines.filter(l => l.ran).length;
  return (
    <Modal title={`The drive's own code, ${secondsText(snap.at, 1)} – ${secondsText(snap.to, 1)}`} onClose={onClose} className="drive-code-modal">
      <div className="modal-body">
        <p className="muted small">
          The 1541's CPU ran this code in its RAM ({pagesText(snap.pages)}) from {secondsText(snap.at, 2)} to {secondsText(snap.to, 2)}: its PC was looked at on each of the C64's raster lines, {snap.samples} times in it, at {ran} of these instructions.
          The bar is how often it was at each; lines it was never seen at are faint (between two that were it likely ran too, too briefly to be seen).
        </p>
        <table className="drv-code mono" aria-label="Drive code">
          <tbody>{lines.map((l, i) => (
            <tr key={l.addr} ref={i === hot ? hotRef : undefined} className={cx(!l.ran && 'not-ran', i === hot && 'hot')}>
              <td className="drv-adr">${h4(l.addr)}</td>
              <td className="drv-bytes">{driveCodeBytes(l)}</td>
              <td className="drv-ins">{l.text}</td>
              <td className="drv-heat" title={l.heat ? `${l.heat} of ${snap.samples} samples (${((100 * l.heat) / snap.samples).toFixed(1)}%)` : 'never seen'}>
                {l.heat > 0 && <span style={{ width: `${Math.max(2, (60 * l.heat) / most)}px` }} />}
                {l.heat > 0 && <em>{((100 * l.heat) / snap.samples).toFixed(1)}%</em>}
              </td>
              <td className="drv-note">{l.note ?? ''}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="modal-foot">
        <button className="btn" onClick={() => void navigator.clipboard.writeText(driveCodeText(snap)).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</button>
        <span className="grow" /><button className="btn primary" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
