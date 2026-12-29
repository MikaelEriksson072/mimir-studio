/* The picture under the cursor of a side of the file manager, small, in a corner of its list (spec 13.5u; what is a
 * picture and how it is read: lib/filepreview.ts). It lies over the list, so no row moves under the pointer when it comes
 * and a double click still hits the row it began on; for the same reason it goes to the upper corner when the cursor's row
 * would be under it. The file is read once the cursor has rested on it, so that arrow keys held down read nothing on the
 * way, and the picture before stays until the next one is there. A click on it puts it away. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FmEntry, FmPlace, FmResult } from '../../shared/ipc';
import { filePreview, previewBy, previewSize, previewTooLarge, type FilePreview } from '../lib/filepreview';
import { cx, errorText } from '../lib/util';
import { useRoom } from './ScriptScreen';

/** the room the picture has, in CSS pixels, and the most of the list's width and height it takes */
const ROOM = { w: 256, h: 192 }, PART = { w: 0.45, h: 0.45 };
/** how long the cursor rests on a row before its file is read: a file of the device's is fetched over the network */
const REST = { pc: 60, ult: 250 };
/** a file not read by then is said to be on its way */
const SLOW = 400;

type Look = { entry: FmEntry; pic: FilePreview | null; said: string };

export function RowPreview({ entry, dev, read, cursor, onHide }: {
  /** the row the cursor is on (null: none, or the picture is put away) */
  entry: FmEntry | null; dev: FmPlace['dev'];
  read: (e: FmEntry) => Promise<FmResult>;
  /** changes as the cursor moves: the corner is chosen again */
  cursor: number; onHide: (e: FmEntry) => void;
}) {
  const [look, setLook] = useState<Look | null>(null), [up, setUp] = useState(false);
  const [body, setBody] = useState<HTMLDivElement | null>(null), room = useRoom(body);
  const card = useRef<HTMLElement>(null), cv = useRef<HTMLCanvasElement>(null), reads = useRef(read);
  reads.current = read;
  const by = entry ? previewBy(entry) : null;

  useEffect(() => {
    if (!entry || !by) { setLook(null); return; }
    let off = false, slow = 0;
    const say = (l: Omit<Look, 'entry'> | null) => { if (!off) { window.clearTimeout(slow); setLook(l && { entry, ...l }); } };
    const rest = window.setTimeout(() => {
      const large = previewTooLarge(entry, dev);
      if (large) { say(by === 'name' ? { pic: null, said: `Not shown: ${large}` } : null); return; }
      // (a file whose length alone says that it may be a picture: nothing is said of it before its bytes are seen)
      slow = window.setTimeout(() => say(by === 'name' ? { pic: null, said: 'Reading…' } : null), SLOW);
      void (async () => {
        try {
          const r = await reads.current(entry);
          if (off) return;
          if (!r.ok) { say(by === 'name' ? { pic: null, said: r.error } : null); return; }
          const p = r.bytes ? await filePreview(entry.name, r.bytes, by) : null;
          say(!p ? null : 'problem' in p ? { pic: null, said: `Not shown: ${p.problem}` } : { pic: p, said: '' });
        } catch (e) { say(by === 'name' ? { pic: null, said: errorText(e) } : null); }
      })();
    }, REST[dev]);
    return () => { off = true; window.clearTimeout(rest); window.clearTimeout(slow); };
  }, [entry, by, dev]);

  const pic = look?.pic ?? null, { dpr } = room;
  const size = pic ? previewSize(pic.img.width, pic.img.height, { w: Math.max(48, Math.min(ROOM.w, room.w * PART.w)), h: Math.max(40, Math.min(ROOM.h, room.h * PART.h)) }, dpr) : null;
  useLayoutEffect(() => {
    const to = cv.current, ctx = to?.getContext('2d');
    if (!to || !ctx || !pic || !size) return;
    const { width, height, data } = pic.img, from = new OffscreenCanvas(width, height);
    from.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
    ctx.clearRect(0, 0, to.width, to.height);
    ctx.imageSmoothingEnabled = !size.sharp;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(from, 0, 0, to.width, to.height);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pic, size?.w, size?.h, size?.sharp]);
  // (the lower corner, or the upper one when the row the cursor is on would be under it)
  useLayoutEffect(() => {
    const row = body?.parentElement?.querySelector('[data-cur="true"]'), el = card.current;
    if (!body || !row || !el) return;
    setUp(row.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom - el.offsetHeight - 14);
  }, [body, look, cursor, size?.h, room.h]);

  return (
    <div className="fm-look" ref={setBody}>
      {look && (
        <figure ref={card} className={cx('fm-look-card', up && 'up')} aria-label={`Preview of ${look.entry.name}`} title="A click puts the picture away: a click on its row shows it again"
          // (the list keeps the keyboard, and the wheel turns it here too)
          onMouseDown={e => e.preventDefault()} onClick={() => onHide(look.entry)}
          onWheel={(e) => { body?.parentElement?.querySelector('.fm-list')?.scrollBy({ top: e.deltaY }); }}>
          {pic && size && <canvas ref={cv} width={size.w} height={size.h} style={{ width: size.w / dpr, height: size.h / dpr }} role="img" aria-label={`${look.entry.name}: ${pic.what}`} />}
          <figcaption><b>{look.entry.name}</b><span>{pic ? pic.what : look.said}</span></figcaption>
        </figure>
      )}
    </div>
  );
}
