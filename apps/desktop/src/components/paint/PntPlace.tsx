/* Where a layer's sprites are over a picture (spec 10.12): X and Y as the VIC counts them, in which 24, 50 is the screen's upper left
 * corner and what is less lies in the border, and the button that lets their place be pointed out in the picture. While they are
 * moved by the pointer the fields say where they are just then. */
import React from 'react';
import { spriteRoom, spriteX, spriteY, xOfSprite, yOfSprite, type PaintLayer, type PaintSprites } from '@mimir/core';
import { framesInto, usePaint, usePaintLive } from '../../store/paint';
import { placeByPointer, placeSprites, spritesNow, usePlacing } from '../../lib/paint-float';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { Num } from './PntParts';

export function SpritePlace({ l, s, point }: { l: PaintLayer; s: PaintSprites; point?: boolean }) {
  const st = usePaint(), moved = usePaintLive(v => v.guide?.place), on = usePlacing(v => v.on), [x, y] = moved ?? spritesNow(st, l), r = spriteRoom(s), X = spriteX(x, s.wide), Y = spriteY(y), n = framesInto(st).length, too = n > 1 ? ` They are moved as far in ${n} frames.` : '';
  return (
    <>
      <Num label="X" slider={false} value={x} min={r.x0} max={r.x1} as={{ show: v => spriteX(v, s.wide), read: xOfSprite }} onChange={v => placeSprites(Math.round(v), null)} title={`Their left edge, as the VIC counts it: 24 is the screen's edge, and 0 is hidden in the border.${too}${X < 0 ? '' : ` $D000: ${X & 255}${X > 255 ? ', and its bit in $D010' : ''}`}`} />
      <Num label="Y" slider={false} value={y} min={r.y0} max={r.y1} as={{ show: spriteY, read: yOfSprite }} onChange={v => placeSprites(null, Math.round(v))} title={`Their upper edge, as the VIC counts it: 50 is the screen's first line, and 0 is hidden above the picture.${too}${Y < 0 ? '' : ` $D001: ${Y & 255}${Y > 255 ? ', written when that line further up is passed' : ''}`}`} />
      {point && <button type="button" className={cx('btn tiny', on && 'on')} aria-pressed={on} onClick={placeByPointer} title="Press in the picture where their upper left corner is to be: they follow the pointer until then. Esc leaves them where they were (Shift+P)"><Icon name="target" size={13} />Point it out</button>}
    </>
  );
}
