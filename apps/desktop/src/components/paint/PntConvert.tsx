/* Convert picture opened from Paint (spec 10.12): the view Files has for it (13.5w), with nothing written. What it makes is a
 * picture of its own, a layer of the one that is open, or, with several pictures, the frames of one. */
import React, { useMemo } from 'react';
import { usePaint } from '../../store/paint';
import { Icon } from '../../lib/icons';
import { keepPaintConv, putInPaint, type ConvertAsk } from '../../lib/paint-convert';
import { drawnIn, prefsLike, whyNoLayer } from '../../lib/paint-made';
import { closePnt, pntUi } from '../../lib/paint-ui';
import { PictureConvert } from '../PictureConvert';

export function PntConvert({ ask }: { ask: ConvertAsk }) {
  const doc = usePaint(s => s.doc), { start, again, ticks } = ask;
  const from = useMemo(() => ({ start, ticks, again: !!again, into: doc.name, drawn: drawnIn(doc), palette: doc.palette, keep: keepPaintConv, like: (p: Parameters<typeof prefsLike>[0]) => prefsLike(p, doc), why: (p: Parameters<typeof prefsLike>[0]) => whyNoLayer(p, doc, again) }), [start, ticks, again, doc]);
  const title = again ? `Convert ${again.name} again` : ask.list.length > 1 ? `Convert ${ask.list.length} pictures` : 'Convert a picture';
  return (
    <div className="modal-back">
      <div className="modal fm-modal wide" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><span><Icon name="image" size={15} /> {title}</span><button type="button" className="icon-btn" onClick={closePnt} aria-label="Close"><Icon name="x" /></button></div>
        <PictureConvert list={ask.list} read={ask.read} here={null} other={null} otherInside={false} put={async () => ({ ok: false, error: 'nothing is written from here' })} toast={pntUi.toast} onClose={closePnt}
          from={from} toPaint={(as, list) => putInPaint(as, list, as === 'layer' ? again : null)} />
      </div>
    </div>
  );
}
