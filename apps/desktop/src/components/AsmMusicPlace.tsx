/* The place in memory a tune is moved to (spec 10.7, Flytta musiken): the map of the C64's memory (MemoryMap) with the
 * address, the free places it fits in and how it plays where it would be. In the dialog that moves a block of music
 * (AsmMoveMusic) and in Insert block's Insert at… (AsmInsertAt). */
import { h4, type AsmMemoryPart, type SidSpan } from '@mimir/core';
import { Icon } from '../lib/icons';
import { MemoryMap } from './MemoryMap';
import { movedText, placeAt, spanText, type MusicPlace } from '../lib/music-move';
import { cx, fmtBytes } from '../lib/util';

/** The map with all that chooses a place in it: the address, the free places, and how the tune plays there. `now`: where
 *  it is in the program (null: it is not in it yet). */
export function AsmMusicPlace({ place: p, parts, now }: { place: MusicPlace; parts: readonly AsmMemoryPart[]; now: SidSpan | null }) {
  const m = p.map && !p.map.problem ? p.map : null, moving = p.to !== p.from, spot = p.spot, shown = spot && (moving || !now) ? spot.area : null, bad = !!spot?.problem;
  const go = (page: number) => { if (m) p.put(placeAt(m, page)); };
  const fits = p.rooms.filter(r => r.to != null), typo = p.to == null ? 'An address: $0800 to $ffff' : null;
  const outside = m?.outside ?? [], pct = p.part == null ? '' : ` ${Math.round(p.part * 100)} %`;
  return (
    <div className="amp">
      <MemoryMap what="music" kind="music" grid={0x100} parts={parts} now={now} spot={shown} bad={bad} value={p.to} keys="The arrow keys move it a page, or a row."
        onPick={m ? a => go(a >> 8) : null} onStep={(x, y) => { if (p.to != null) go((p.to >> 8) + x + y * 16); }} />
      <div className="amp-choose">
        <label className="field"><span>Begins at</span><input className={cx('mono', (typo || (bad && moving)) && 'bad')} aria-label="Begins at" value={p.text} disabled={!m} spellCheck={false} onChange={e => p.type(e.target.value)} /></label>
        <div className="amp-rooms" role="group" aria-label="Free places it fits in">
          <span className="amp-rooms-head">{!m ? 'Free places' : fits.length ? 'Free places it fits in' : 'It fits in no free place as the program is now'}</span>
          {fits.slice(0, 12).map(r => <button key={r.start} type="button" className={cx('amp-room', shown && !bad && shown.start >= r.start && shown.end <= r.end && 'on')} onClick={() => p.put(r.to!)}
            title={`Free: ${spanText(r)}, ${fmtBytes(r.end - r.start)}${r.rom ? ' (some of it under a ROM)' : ''}. The music begins at $${h4(r.to!)} there`}><span className="mono">{spanText(r)}</span><small>{fmtBytes(r.end - r.start)}</small></button>)}
        </div>
      </div>
      {m && <p className="muted small amp-facts" aria-label="What it takes">The player and its data are {fmtBytes(m.image.end - m.image.start)}{m.area.end - m.area.start > m.image.end - m.image.start ? `, and it works in ${fmtBytes(m.area.end - m.area.start - (m.image.end - m.image.start))} right beside them, which goes with them` : ''}.
        {m.zeroPage.length > 0 && <> It uses {m.zeroPage.length > 8 ? `${m.zeroPage.length} bytes of the zero page` : <span className="mono">{m.zeroPage.map(a => `$${h4(a).slice(2)}`).join(', ')}</span>} still.</>}
        {outside.length > 0 && <> Its workings at <span className="mono">{outside.slice(0, 3).map(spanText).join(', ')}</span>{outside.length > 3 ? ` and ${outside.length - 3} more places` : ''} stay where they are.</>} It is moved in whole pages.</p>}
      <div className="amp-status" role="status" aria-label="How it plays there">
        {p.problem ? <p className="amp-say err"><Icon name="err" size={14} />It cannot be moved: {p.problem[0].toLowerCase()}{p.problem.slice(1)}.</p>
          : !m ? <p className="amp-say"><span className="spinner" aria-hidden />The music is played through, to find the addresses in it…{pct}</p>
          : typo ? <p className="amp-say warn"><Icon name="warn" size={14} />{typo}.</p>
          : !moving && now ? <p className="amp-say muted">It is at ${h4(p.from)} now. Choose where it is to be.</p>
          : spot?.problem ? <p className="amp-say warn"><Icon name="warn" size={14} />{spot.problem}.</p>
          : !moving ? <p className="amp-say ok"><Icon name="check" size={14} />It is made for ${h4(p.from)}, and nothing of the program is there: it plays there as it is.</p>
          : p.moved ? <p className={cx('amp-say', p.moved.check.same ? 'ok' : 'warn')}><Icon name={p.moved.check.same ? 'check' : 'warn'} size={14} />{movedText(p.moved, m.songs.length)}</p>
          : <p className="amp-say"><span className="spinner" aria-hidden />It is played at ${h4(p.to!)} and compared…{pct}</p>}
        {spot && !spot.problem && moving && spot.notes.map(n => <p key={n} className="amp-say warn"><Icon name="warn" size={14} />{n}</p>)}
      </div>
    </div>
  );
}
