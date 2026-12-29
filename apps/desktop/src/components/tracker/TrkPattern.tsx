/* The patterns of the scene that is edited, a channel beside the other (SidTracker, spec 10.10). A row is `C-4 01 40F`:
 * the note, its instrument, a command; beside it, where there is room, the notes are drawn as they rise and fall. The
 * line at the foot says in plain words what is at the cursor, and there a command is chosen by its name and its value
 * drawn, so no digit need be known by heart. The keys are lib/tracker-typing.ts.
 *
 * Only the rows about those that are seen are there (sixteen at a time), and each is drawn again only when it is
 * changed. The cursor and what is marked are boxes over the rows; the row that sounds, the meters and the song followed
 * are drawn from useTrkNow without React. */
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NOTE_OFF, TRK_COMMANDS, isEmptyRow, noteName, trkChannels, trkInterpolate, trkNewPatternIn, trkSetInstrument, type TrkPattern as Pattern, type TrkRow } from '@mimir/core';
import { edit, editDone, editHeld, placeIn, playSong, setMuted, solo, trk, useTracker, useTrkNow, type TrkCursor } from '../../store/tracker';
import { Icon } from '../../lib/icons';
import type { MenuItem } from '../../lib/types';
import { cx } from '../../lib/util';
import { trkChannelName, trkColour, trkUi } from '../../lib/tracker-ui';
import {
  CMD_GROUPS, CMD_PARTS, CMD_WORDS, COL_AT, COL_WIDE, clearMarked, cmdOf, colAt, copyMarked, cursorPlace, cutMarked, duplicateMarked, following, followSong, goTo, hex, interpolateMarked, isCopied, isQuiet, letFree, markAll, pasteHere, patternName, patternNo, picNotes, picSpan, pickInstrument, pickVoice,
  alongSong, rangeOf, sayArg, sayMoved, sayRows, setArg, setCommand, transposeMarked, useAway, useTrkEdit, voiceSound, type CmdPart, type CmdPlace, type PopAt,
} from '../../lib/tracker-typing';
import { FX_WORDS } from '../../lib/tracker-fx';
import { sayMoves } from '../../lib/tracker-moves';
import { rollHere } from '../../lib/tracker-roll';
import { fxChoose, fxFor, fxShown } from '../../lib/tracker-roll-fx';
import { cellMenu } from '../../lib/tracker-scenes';
import { NamePattern, TrkPop } from './TrkArrange';
import { playDemo, TrkFirst, useFirst } from './TrkFirst';

/** a row's height (tracker.css: --trk-row), how many are drawn together, and where a channel's text begins */
const ROW = 19, CHUNK = 16, PAD = 12;
const rectOf = (el: Element): PopAt => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };

// ---- the rows -------------------------------------------------------------------------------------------------------
const Row = memo(function Row({ r, dim, most }: { r: TrkRow; dim: boolean; most: number }) {
  if (isEmptyRow(r)) return <div className={cx('trk-pr', dim && 'dim')}><s>··· ·· ···</s></div>;
  return (
    <div className={cx('trk-pr', dim && 'dim')}>
      {r.note ? <b>{noteName(r.note)}</b> : <s>···</s>}{' '}
      {r.ins ? <i className={r.ins > most ? 'bad' : undefined}>{hex(r.ins)}</i> : <s>··</s>}{' '}
      {r.cmd ? <em>{hex(r.cmd, 1)}{hex(r.arg)}</em> : <s>···</s>}
    </div>
  );
});
/** sixteen rows of a channel; a pattern shorter than its scene goes round, drawn paler */
const Chunk = memo(function Chunk({ rows, from, to, most }: { rows: readonly TrkRow[]; from: number; to: number; most: number }) {
  const n = rows.length;
  return <div className="trk-pc" style={{ top: from * ROW }}>{Array.from({ length: to - from }, (_, i) => <Row key={i} r={rows[(from + i) % n]} dim={from + i >= n} most={most} />)}</div>;
});
/** the notes beside the rows: across is their pitch, down how long they last */
const Lane = memo(function Lane({ rows, scene, samples }: { rows: readonly TrkRow[]; scene: number; samples: boolean }) {
  const { head, body, wide } = useMemo(() => {
    const notes = picNotes(rows, samples), { lo, hi } = picSpan(notes, samples ? 3 : 16);
    const x = (v: number) => (v - lo).toFixed(1);
    return { wide: hi - lo + 1, head: notes.map(n => `M${x(n.v)} ${n.row + 0.14}h1v.72h-1z`).join(''), body: notes.filter(n => n.rows > 1 && !samples).map(n => `M${x(n.v)} ${n.row + 0.86}h1v${(Math.min(n.rows, scene) - 1).toFixed(2)}h-1z`).join('') };
  }, [rows, scene, samples]);
  const times = Math.min(256, Math.ceil(scene / rows.length));
  return (
    <svg className="trk-lane" viewBox={`0 0 ${wide} ${scene}`} preserveAspectRatio="none" style={{ height: scene * ROW }} aria-hidden="true">
      {Array.from({ length: times }, (_, i) => <g key={i} transform={i ? `translate(0 ${i * rows.length})` : undefined} opacity={i ? 0.4 : undefined}><path d={body} opacity="0.22" /><path d={head} opacity="0.8" /></g>)}
    </svg>
  );
});

function Channel({ ch, channels, rows, from, to }: { ch: number; channels: number; rows: number; from: number; to: number }) {
  const samples = ch === channels - 1, cell = useTracker(s => s.song.scenes[s.scene].cells[ch]), p: Pattern | undefined = useTracker(s => (cell ? s.song.patterns[cell.pattern] : undefined));
  const most = useTracker(s => (samples ? s.song.samples.length : s.song.instruments.length)), muted = useTracker(s => !!(s.muted & (1 << ch)));
  const chunks = [];
  if (p) for (let i = from; i < to; i += CHUNK) chunks.push(<Chunk key={i} rows={p.rows} from={i} to={Math.min(rows, i + CHUNK)} most={most} />);
  return (
    <div className={cx('trk-pch', muted && 'muted', ch === 3 && channels === 7 && 'second', samples && 'last')} data-ch={ch} style={{ '--c': trkColour(ch, channels) } as React.CSSProperties}>
      <i className="trk-now" />
      {p && <Lane rows={p.rows} scene={rows} samples={samples} />}
      {chunks}
      {p && p.rows.length < rows && <span className="trk-again" style={{ top: p.rows.length * ROW }} title={`The pattern has ${sayRows(p.rows.length)} and goes round until the scene is over`}><Icon name="loop" size={10} /></span>}
      {!p && <div className="trk-nopat"><button className="btn small" onClick={() => { edit('New pattern', s => trkNewPatternIn(s, trk().scene, ch)); goTo({ ...trk().cursor, ch, col: 0 }); }} title="A new empty pattern here; a note typed makes one too"><Icon name="plus" size={12} />New</button>
        <button className="btn small" onClick={e => useTrkEdit.setState({ picker: { scene: trk().scene, ch, at: rectOf(e.currentTarget) } })} title="One of the song's patterns">Choose…</button></div>}
      <Marked ch={ch} /><Cursor ch={ch} />
    </div>
  );
}
function Marked({ ch }: { ch: number }) {
  const m = useTracker(s => s.mark);
  if (!m || ch < Math.min(m.ch0, m.ch1) || ch > Math.max(m.ch0, m.ch1)) return null;
  const a = Math.min(m.row0, m.row1), b = Math.max(m.row0, m.row1);
  return <i className={cx('trk-marked', ch === Math.min(m.ch0, m.ch1) && 'l', ch === Math.max(m.ch0, m.ch1) && 'r')} style={{ top: a * ROW, height: (b - a + 1) * ROW }} />;
}
function Cursor({ ch }: { ch: number }) {
  const c = useTracker(s => (s.cursor.ch === ch ? s.cursor : null)), rec = useTracker(s => s.record);
  return c && <i className={cx('trk-cursor', !rec && 'off')} style={{ top: c.row * ROW, left: `calc(${PAD - 2}px + ${COL_AT[c.col]}ch)`, width: `calc(${COL_WIDE[c.col]}ch + 4px)` }} />;
}
const CursorRow = () => { const row = useTracker(s => s.cursor.row); return <i className="trk-currow" style={{ top: row * ROW }} />; };
const Gutter = memo(function Gutter({ from, to, rows, beat, bar }: { from: number; to: number; rows: number; beat: number; bar: number }) {
  return (
    <div className="trk-gutter" data-gutter="">
      {Array.from({ length: Math.min(rows, to) - from }, (_, k) => { const i = from + k; return <span key={i} className={i % bar === 0 ? 'trk-g-bar' : i % beat === 0 ? 'trk-g-beat' : undefined} style={{ top: i * ROW }}>{String(i).padStart(2, '0')}</span>; })}
    </div>
  );
});

// ---- the heads ------------------------------------------------------------------------------------------------------
function Head({ ch, channels }: { ch: number; channels: number }) {
  const cell = useTracker(s => s.song.scenes[s.scene].cells[ch]), scene = useTracker(s => s.scene), p = useTracker(s => (cell ? s.song.patterns[cell.pattern] : undefined)), here = useTracker(s => s.cursor.ch === ch);
  const muted = useTracker(s => !!(s.muted & (1 << ch))), all = (1 << channels) - 1, alone = useTracker(s => (s.muted & all) === (all & ~(1 << ch))), naming = useTrkEdit(s => s.naming === ch);
  const samples = ch === channels - 1, name = trkChannelName(ch, channels), bit = 1 << ch;
  const menu = (e: React.MouseEvent) => { e.preventDefault(); const at = rectOf((e.currentTarget as HTMLElement).closest('.trk-ph')!); trkUi.menu(e.clientX || at.left, e.clientY || at.bottom, cellMenu(scene, ch, at)); };
  return (
    <div className={cx('trk-ph', here && 'on', muted && 'muted', ch === 3 && channels === 7 && 'second', samples && 'last')} style={{ '--c': trkColour(ch, channels) } as React.CSSProperties} onContextMenu={menu}>
      <div className="trk-ph-top">
        <button className="trk-ph-name" title={`${name}: the keys play here. Click: change the sound it has, below`} onClick={() => pickVoice(ch)}><span className="w">{name}</span><span className="n">{samples ? 'S' : ch + 1}</span><span className="trk-ph-ins"><b /><i /></span></button>
        <button className={cx('trk-ph-b', muted && 'mute')} aria-pressed={muted} onClick={() => setMuted(trk().muted ^ bit)} title={muted ? `${name} is silent: hear it again` : `Mute: ${name} is not heard`} aria-label={`Mute ${name}`}>M</button>
        <button className={cx('trk-ph-b', alone && 'solo')} aria-pressed={alone} onClick={() => solo(ch)} title={alone ? 'Hear all channels again' : `Solo: ${name} alone`} aria-label={`Solo ${name}`}>S</button>
        <button className="trk-ph-b" onClick={menu} title="The pattern: new, a copy, its length, transpose, clear" aria-label={`Menu of ${name}`}><Icon name="more" size={13} /></button>
      </div>
      {naming && p ? <NamePattern pattern={cell!.pattern} className="trk-ph-pat" />
        : <button className={cx('trk-ph-pat', !p && 'none')} onClick={e => { const at = rectOf(e.currentTarget); useTrkEdit.setState({ picker: { scene, ch, at } }); }}
          title={p && cell ? `${patternName(p, cell.pattern)}, ${sayRows(p.rows.length)}${cell.transpose ? `; its notes sound ${sayMoved(cell.transpose)} in this scene` : ''}${p.moves ? `; with movements of the wheels and knobs: ${sayMoves(p)}` : ''}. Click: another pattern` : 'No pattern in this scene. Click: choose one'}>
          {p && cell ? <><b>{patternNo(cell.pattern)}</b><span>{patternName(p, cell.pattern)}</span>{p.moves && <i className="trk-ph-moves"><Icon name="moves" size={13} /></i>}{cell.transpose !== 0 && <small>{cell.transpose > 0 ? '+' : '−'}{Math.abs(cell.transpose)}</small>}</> : <span>No pattern</span>}
          <Icon name="down" size={11} /></button>}
      <i className="trk-ph-meter"><i /></i>
    </div>
  );
}

// ---- the editor -----------------------------------------------------------------------------------------------------
export function TrkPattern() {
  const rows = useTracker(s => s.song.scenes[s.scene].rows), channels = useTracker(s => trkChannels(s.song)), beat = useTracker(s => s.song.beat), bar = useTracker(s => s.song.bar);
  const two = useTracker(s => s.song.sids === 2), models = useTracker(s => s.song.models), address2 = useTracker(s => s.song.address2), scene = useTracker(s => s.scene);
  const scroller = useRef<HTMLDivElement>(null), heads = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null);
  /** the rows that are drawn */
  const [seen, setSeen] = useState({ from: 0, to: 64 });
  const look = () => {
    const s = scroller.current, h = heads.current;
    if (!s || !h) return;
    const from = Math.max(0, Math.floor(s.scrollTop / ROW / CHUNK) - 1) * CHUNK, to = (Math.ceil((s.scrollTop + s.clientHeight - h.offsetHeight) / ROW / CHUNK) + 1) * CHUNK;
    setSeen(v => (v.from === from && v.to === to ? v : { from, to }));
  };
  useLayoutEffect(() => { look(); const o = new ResizeObserver(look); o.observe(scroller.current!); return () => o.disconnect(); }, []);
  useFollow(scroller, heads, body);
  useKeepSeen(scroller, heads, body);
  useVoiceSounds(heads);
  const press = usePress(scroller, body);
  const from = Math.min(seen.from, Math.max(0, Math.ceil(rows / CHUNK) - 1) * CHUNK), to = Math.min(rows, seen.to), list = Array.from({ length: channels }, (_, i) => i);
  return (
    <section className="trk-pat" aria-label="Patterns">
      <div className="trk-pat-scroll" ref={scroller} onScroll={look} onWheel={e => { if (e.deltaY && scroller.current!.scrollHeight > scroller.current!.clientHeight) letFree(); }} onPointerDown={e => { if (e.target === scroller.current) letFree(); }}>
        <div className={cx('trk-pat-in', two && 'two')}>
          <div className="trk-heads" ref={heads}>
            {two && <div className="trk-pat-sids"><span>SID 1<small>{models[0]}</small></span><span>SID 2<small>{models[1]} at ${hex(address2, 4)}</small></span><span /></div>}
            <div className="trk-headrow"><div className="trk-corner" title="The row's number">Row</div>{list.map(ch => <Head key={ch} ch={ch} channels={channels} />)}</div>
          </div>
          <div className="trk-rows" ref={body} role="group" aria-label={`Scene ${scene + 1}, ${sayRows(rows)}`} style={{ height: rows * ROW, '--beat': `${beat * ROW}px`, '--bar': `${bar * ROW}px` } as React.CSSProperties} {...press}>
            <i className="trk-playrow" /><CursorRow />
            <Gutter from={from} to={to} rows={rows} beat={beat} bar={bar} />
            {list.map(ch => <Channel key={ch} ch={ch} channels={channels} rows={rows} from={from} to={to} />)}
          </div>
        </div>
      </div>
      <TrkFirst />
      <FollowChip />
      <Foot />
    </section>
  );
}
/** The song plays on and the editor stays where it was put, or where it was as Follow was turned off: where the song is, and
 *  the way there. In the colour of the scene that plays, which is the other way. */
export function FollowChip() {
  const away = useAway(), shown = useTracker(s => s.scene), at = useTrkNow(s => (s.mode === 'song' ? s.scene : -1)), name = useTracker(s => s.song.scenes[at]?.name);
  if (!away) return null;
  return (
    <button className="trk-refollow" onClick={() => followSong(true)} title="This stays where it is while the song plays on. Click, or F8: go along with the song again. So does a click on the scene that plays">
      <Icon name="tocursor" size={15} /><b>Follow the song</b>{at !== shown && at >= 0 && <span>now in {at + 1}{name ? ` ${name}` : ''}</span>}<kbd aria-hidden="true">F8</kbd>
    </button>
  );
}

/** The row that sounds, the meters, and the editor going along with the song: drawn sixty times a second, without React. */
function useFollow(scroller: React.RefObject<HTMLDivElement | null>, heads: React.RefObject<HTMLDivElement | null>, body: React.RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const at: number[] = [], levels: number[] = [];
    let band: number | null = null, scrolled = '';
    const show = (el: HTMLElement | null | undefined, row: number) => { if (el) { el.style.opacity = row < 0 ? '0' : '1'; if (row >= 0) el.style.transform = `translateY(${row * ROW}px)`; } };
    // (the cursor goes with the row that sounds: that is where it is written next, and what a key is for)
    const song = alongSong((n, last, go) => {
      const st = trk(), scene = st.song.scenes[st.scene], el = body.current, s = scroller.current;
      if (!el || !s) return;
      const chs = el.querySelectorAll<HTMLElement>('.trk-now'), meters = heads.current!.querySelectorAll<HTMLElement>('.trk-ph-meter > i');
      chs.forEach((x, ch) => {
        const c = scene.cells[ch], p = n.places[ch];
        const row = n.mode === 'stop' || !p || !c || p.pattern !== c.pattern ? -1 : last?.scene === st.scene ? last.row : p.row;
        if (row !== at[ch]) { at[ch] = row; show(x, row); }
      });
      const line = last?.scene === st.scene ? last.row : -1;
      if (line !== band) { band = line; show(el.querySelector<HTMLElement>('.trk-playrow'), line); }
      meters.forEach((x, ch) => { const l = ch === meters.length - 1 ? (n.sample >= 0 ? 0.8 : 0) : (n.levels[ch] ?? 0) / 255; if (l !== levels[ch]) { levels[ch] = l; x.style.transform = `scaleX(${l})`; } });
      if (go) {
        const key = `${go.scene} ${go.row} ${s.clientHeight}`;
        if (key !== scrolled) { scrolled = key; s.scrollTop = Math.round((go.row + 0.5) * ROW - (s.clientHeight - heads.current!.offsetHeight) / 2); }
      } else scrolled = '';
    });
    // (another scene, or another number of channels: the marks are put on what is there now)
    const b = useTracker.subscribe((s, p) => { if (s.scene !== p.scene || s.song.scenes !== p.song.scenes || s.song.sids !== p.song.sids) requestAnimationFrame(() => { at.length = 0; levels.length = 0; band = null; scrolled = ''; song.again(); }); });
    return () => { song.off(); b(); };
  }, [scroller, heads, body]);
}
/** Beside each channel's name the sound it has now, its number and name; the one the designer shows is marked. Written
 *  past React, as it follows what plays. */
function useVoiceSounds(heads: React.RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const said = new WeakMap<Element, string>();
    const draw = () => {
      const st = trk(), all = heads.current?.querySelectorAll<HTMLElement>('.trk-ph-ins');
      all?.forEach((el, ch) => {
        const samples = ch === all.length - 1, n = voiceSound(ch), name = (samples ? st.song.samples : st.song.instruments)[n - 1]?.name ?? '', here = n > 0 && (samples ? st.shows === 'sample' && st.sample === n : st.shows === 'instrument' && st.ins === n), key = `${n} ${here} ${name}`;
        if (said.get(el) === key) return;
        said.set(el, key);
        el.children[0].textContent = n ? hex(n) : ''; el.children[1].textContent = name; el.classList.toggle('on', here);
      });
    };
    draw();
    const a = useTrkNow.subscribe(draw), b = useTracker.subscribe((s, p) => { draw(); if (s.song.sids !== p.song.sids) requestAnimationFrame(draw); });
    return () => { a(); b(); };
  }, [heads]);
}
/** the cursor kept in sight as it is moved */
function useKeepSeen(scroller: React.RefObject<HTMLDivElement | null>, heads: React.RefObject<HTMLDivElement | null>, body: React.RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const show = (c: TrkCursor) => {
      const s = scroller.current, h = heads.current?.offsetHeight ?? 0;
      if (!s) return;
      const high = s.clientHeight - h, room = Math.min(3, Math.floor(high / ROW / 4)) * ROW, y = c.row * ROW;
      if (y - room < s.scrollTop) s.scrollTop = y - room; else if (y + ROW + room > s.scrollTop + high) s.scrollTop = y + ROW + room - high;
      const el = body.current?.querySelector<HTMLElement>(`[data-ch="${c.ch}"]`);
      if (el) { const x = el.offsetLeft; if (x - 44 < s.scrollLeft) s.scrollLeft = x - 44; else if (x + el.offsetWidth > s.scrollLeft + s.clientWidth) s.scrollLeft = x + el.offsetWidth - s.clientWidth; }
    };
    show(trk().cursor);
    cursorPlace(() => { const el = body.current?.querySelector('.trk-cursor'); return el ? rectOf(el) : null; });
    return useTracker.subscribe((st, p) => { if ((st.cursor !== p.cursor || st.scene !== p.scene) && !following()) requestAnimationFrame(() => show(trk().cursor)); });
  }, [scroller, heads, body]);
}

/** The mouse in the rows: a click puts the cursor, a drag marks (in the row numbers all channels), a double click picks
 *  an instrument or opens the commands. */
function usePress(scroller: React.RefObject<HTMLDivElement | null>, body: React.RefObject<HTMLDivElement | null>) {
  const wide = useRef(0);
  const place = (x: number, y: number): TrkCursor & { gutter: boolean } => {
    const el = body.current!, rows = trk().song.scenes[trk().scene].rows, cols = [...el.querySelectorAll<HTMLElement>('[data-ch]')];
    if (!wide.current) { const c = document.createElement('span'); c.className = 'trk-pr'; c.style.cssText = 'position:absolute;visibility:hidden;padding:0'; c.textContent = '0'.repeat(50); el.append(c); wide.current = c.getBoundingClientRect().width / 50 || 7.8; c.remove(); }
    const row = Math.max(0, Math.min(rows - 1, Math.floor((y - el.getBoundingClientRect().top) / ROW))), rects = cols.map(c => c.getBoundingClientRect());
    let ch = rects.findIndex(r => x < r.right);
    if (ch < 0) ch = rects.length - 1;
    const c = (x - rects[ch].left - PAD) / wide.current;
    return { ch, row, col: c > 14 ? 0 : colAt(c), gutter: x < rects[0].left };
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const st = trk(), c = place(e.clientX, e.clientY), n = trkChannels(st.song) - 1, m = st.mark;
      if (e.button === 2) {
        // (inside what is marked the menu is for that)
        const inside = m && c.ch >= Math.min(m.ch0, m.ch1) && c.ch <= Math.max(m.ch0, m.ch1) && c.row >= Math.min(m.row0, m.row1) && c.row <= Math.max(m.row0, m.row1);
        if (!inside) goTo({ ch: c.ch, row: c.row, col: c.col });
        return;
      }
      if (e.button !== 0) return;
      const from = e.shiftKey ? { ch: m?.ch0 ?? st.cursor.ch, row: m?.row0 ?? st.cursor.row } : c, all = c.gutter;
      if (e.shiftKey) goTo({ ch: c.ch, row: c.row, col: st.cursor.col }, { ch0: from.ch, row0: from.row, ch1: c.ch, row1: c.row }); else goTo({ ch: all ? st.cursor.ch : c.ch, row: c.row, col: all ? st.cursor.col : c.col });
      let x = e.clientX, y = e.clientY, on = false, tick = 0;
      const x0 = x, y0 = y;
      const mark = () => {
        const to = place(x, y);
        if (!on && !(all ? to.row !== c.row : to.row !== c.row || to.ch !== c.ch)) return;
        on = true;
        goTo({ ...trk().cursor, ch: all ? trk().cursor.ch : to.ch, row: to.row }, all ? { ch0: 0, ch1: n, row0: from.row, row1: to.row } : { ch0: from.ch, row0: from.row, ch1: to.ch, row1: to.row });
      };
      // (held over the edge the rows go on)
      const far = () => { const s = scroller.current!, r = s.getBoundingClientRect(), top = r.top + 70, by = y > r.bottom - 12 ? 8 : y < top ? -8 : 0; if (by && Math.abs(y - y0) > 6) { s.scrollTop += by; mark(); } tick = requestAnimationFrame(far); };
      const mv = (ev: PointerEvent) => { x = ev.clientX; y = ev.clientY; if (Math.abs(x - x0) + Math.abs(y - y0) > 3) mark(); };
      const up = () => { cancelAnimationFrame(tick); window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); };
      tick = requestAnimationFrame(far);
      window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
    },
    onDoubleClick: (e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const c = place(e.clientX, e.clientY), el = body.current?.querySelector('.trk-cursor');
      if (c.gutter) return;
      if (c.col > 2) { if (el) useTrkEdit.setState({ commands: rectOf(el) }); } else pickInstrument(c.ch, c.row);
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      const st = trk(), { ch } = st.cursor, el = heads(body.current, ch);
      trkUi.menu(e.clientX, e.clientY, rowsMenu(el ? rectOf(el) : { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }));
    },
  };
}
const heads = (body: HTMLElement | null, ch: number) => body?.parentElement?.querySelectorAll('.trk-ph')[ch];
function rowsMenu(at: PopAt): MenuItem[] {
  const st = trk(), { ch } = st.cursor, n = trkChannels(st.song), samples = ch === n - 1, no = samples ? st.sample : st.ins, name = samples ? st.song.samples[no - 1]?.name : st.song.instruments[no - 1]?.name, m = !!st.mark;
  const r = rangeOf(st.mark, st.cursor), cmd = (el: PopAt) => () => useTrkEdit.setState({ commands: el });
  const cur = document.querySelector('.trk-cursor'), evens = m && trkInterpolate(st.song, st.scene, r) !== st.song;
  return [
    { label: 'Cut', key: 'Ctrl+X', run: cutMarked },
    { label: 'Copy', key: 'Ctrl+C', icon: 'copy', run: copyMarked },
    ...(isCopied(useTrkEdit.getState()) ? [{ label: 'Paste', key: 'Ctrl+V', run: pasteHere } as MenuItem] : []),
    { label: m ? 'Duplicate right after' : 'Duplicate the row', key: 'Ctrl+D', run: duplicateMarked },
    { label: 'Clear', key: 'Delete', icon: 'x', run: clearMarked },
    { sep: true },
    { label: 'A semitone up', key: 'Ctrl+↑', icon: 'up', run: () => transposeMarked(1) },
    { label: 'A semitone down', key: 'Ctrl+↓', icon: 'down', run: () => transposeMarked(-1) },
    { label: 'An octave up', key: 'Ctrl+Shift+↑', run: () => transposeMarked(12) },
    { label: 'An octave down', key: 'Ctrl+Shift+↓', run: () => transposeMarked(-12) },
    ...(evens ? [{ label: 'Even out the values between', key: 'Ctrl+I', icon: 'graph', run: interpolateMarked } as MenuItem] : []),
    ...(name !== undefined ? [{ label: `Give the notes ${hex(no)} ${name}`, icon: 'music', run: () => edit(samples ? 'Another sample' : 'Another instrument', s => trkSetInstrument(s, st.scene, r, no)) } as MenuItem] : []),
    { sep: true },
    ...(cur ? [{ label: 'Choose a command…', key: 'Enter', icon: 'sliders', run: cmd(rectOf(cur)) } as MenuItem] : []),
    { label: 'Mark the channel; again: all channels', key: 'Ctrl+A', run: markAll },
    { label: 'Play from this row', key: 'Shift+Space', icon: 'play', run: () => playSong('cursor') },
    { sep: true },
    { label: 'Pattern', icon: 'grid', children: cellMenu(st.scene, ch, at) },
  ];
}

// ---- the line at the foot -------------------------------------------------------------------------------------------
/** What is at the cursor, in words, with its command to choose and its values to draw; or what is marked. */
function Foot() {
  const goes = useTrkEdit(s => !s.free), follow = useTracker(s => s.follow), song = useTrkNow(s => s.mode === 'song'), mark = useTracker(s => !!s.mark), n = useTracker(s => trkChannels(s.song)), ch = useTracker(s => s.cursor.ch), quiet = useTracker(s => isQuiet(s.song));
  return <div className="trk-rl" style={{ '--c': trkColour(ch, n) } as React.CSSProperties}>{mark ? <MarkedLine /> : song && quiet ? <QuietLine /> : song && follow && goes ? <FollowLine name={trkChannelName(ch, n)} /> : <RowLine />}</div>;
}
/** a song with no notes plays: that nothing is heard is not an error */
function QuietLine() {
  const rec = useTracker(s => s.record), demo = useTracker(s => !s.dirty), first = useFirst();
  return <><span className="trk-rl-note" role="status">{rec ? 'No notes yet, so nothing is heard. Z X C … write some as it plays' : 'No notes yet, so nothing is heard'}</span>{demo && !first && <button className="btn small" title="Opens the demo song and starts it" onClick={playDemo}>Play the demo song</button>}</>;
}
/** (the row that sounds is another one eight times a second: its words would only flicker) */
function FollowLine({ name }: { name: string }) {
  const rec = useTracker(s => s.record);
  return <><span className="trk-rl-at">{name}</span><span className="trk-rl-note">{rec ? 'What you play and turn is written here as it sounds' : 'What you play is heard, not written'}</span><span className="trk-rl-say dimmed">↑ or ↓: stop here to edit</span></>;
}
function RowLine() {
  const cursor = useTracker(s => s.cursor), song = useTracker(s => s.song), scene = useTracker(s => s.scene);
  const n = trkChannels(song), at = placeIn(song, scene, cursor.ch, cursor.row), r = at ? song.patterns[at.pattern].rows[at.row] : null, samples = cursor.ch === n - 1;
  const list = samples ? song.samples : song.instruments;
  const what = r?.note ? (r.note === NOTE_OFF ? 'Note off' : noteName(r.note).replace('-', '')) : '';
  return (
    <>
      <span className="trk-rl-at" aria-live="polite" title="Where the cursor is">{trkChannelName(cursor.ch, n)}<small>row {cursor.row}</small></span>
      <span className="trk-rl-note" aria-live="polite">{r && (what || r.ins) ? <>{what && <b>{what}</b>}{r.ins > 0 && <span title={`${samples ? 'Sample' : 'Instrument'} ${r.ins} (${hex(r.ins)}). Enter or a double-click on its number picks it`}>{list[r.ins - 1]?.name ?? `no ${samples ? 'sample' : 'instrument'} ${r.ins}`}</span>}</> : <em>{r ? 'Nothing here' : 'No pattern'}</em>}</span>
      <RowCommand r={r} />
      {!cmdOf(r?.cmd ?? 0) && <span className="trk-rl-say dimmed">{samples ? 'The samples\' channel: volume, cut and speed work here' : ''}</span>}
    </>
  );
}
/** The command of a row: chosen by its name, its values drawn, and what they are in words. `place`: another row than the
 *  cursor's, that of a note or an effect in the piano roll, where `set` is what its sliders do. */
export function RowCommand({ r, place, set }: { r: TrkRow | null; place?: CmdPlace; set?: (arg: number) => void }) {
  const song = useTracker(s => s.song), cmd = r ? cmdOf(r.cmd) : undefined, key = place ? 'Enter' : 'Enter in its column';
  return (
    <>
      <button className={cx('btn small trk-rl-cmd', cmd && 'has')} aria-haspopup="dialog" onClick={e => useTrkEdit.setState({ commands: { ...rectOf(e.currentTarget), place } })} title={cmd ? `${CMD_WORDS[cmd.cmd]}. Click: another command (${key})` : `What the note does besides: slide, glide, vibrato, filter… (${place ? key : 'Enter in the command column'})`}>
        {cmd ? <><code>{hex(cmd.cmd, 1)}{hex(r!.arg)}</code>{cmd.name}</> : 'Command…'}<Icon name="down" size={11} />
      </button>
      {cmd && r && <><span className="trk-rl-parts" onPointerDown={editHeld} onPointerUp={editDone} onPointerCancel={editDone}>{CMD_PARTS[cmd.cmd].map((p, i) => <Part key={i} part={p} arg={r.arg} set={set ?? (v => setArg(v, place))} />)}</span><span className="trk-rl-say" title={`${CMD_WORDS[cmd.cmd]}: ${sayArg(cmd.cmd, r.arg, song)}`}><span>{sayArg(cmd.cmd, r.arg, song)}</span></span></>}
    </>
  );
}
function Part({ part: p, arg, set }: { part: CmdPart; arg: number; set: (arg: number) => void }) {
  const v = p.get(arg);
  if (p.bits) return <span className="trk-rl-bits" role="group" aria-label={p.label}>{p.bits.map(b => <button key={b.bit} className={cx(!!(v & b.bit) && 'on')} aria-pressed={!!(v & b.bit)} title={b.title} onClick={() => set(p.put(arg, v ^ b.bit))}>{b.label}</button>)}</span>;
  return (
    <label className="trk-rl-part" title={p.title}>{p.label}
      <input type="range" min={p.min} max={p.max} value={Math.min(p.max, Math.max(p.min, v))} aria-label={p.label} style={{ '--at': `${(Math.min(p.max, Math.max(p.min, v)) - p.min) / (p.max - p.min) * 100}%` } as React.CSSProperties} onChange={e => set(p.put(arg, Number(e.target.value)))} onBlur={editDone}
        onKeyDown={e => { if (/^(Arrow|Home|End|Page)/.test(e.key) && !e.ctrlKey && !e.altKey) e.stopPropagation(); }} />
    </label>
  );
}
function MarkedLine() {
  const m = useTracker(s => s.mark)!, song = useTracker(s => s.song), scene = useTracker(s => s.scene), rows = Math.abs(m.row1 - m.row0) + 1, chs = Math.abs(m.ch1 - m.ch0) + 1;
  const evens = useMemo(() => trkInterpolate(song, scene, rangeOf(m, { ch: 0, row: 0, col: 0 })) !== song, [song, scene, m]);
  return (
    <>
      <span className="trk-rl-at">Marked<small>{sayRows(rows)}{chs > 1 && <span className="w">, {chs} channels</span>}</small></span>
      <span className="trk-rl-do">
        <button className="btn small" onClick={copyMarked} title="Copy (Ctrl+C); Ctrl+V puts it at the cursor">Copy</button>
        <button className="btn small" onClick={cutMarked} title="Cut (Ctrl+X)">Cut</button>
        <button className="btn small" onClick={duplicateMarked} title="The same again right after it (Ctrl+D)">Duplicate</button>
        <button className="btn small" onClick={clearMarked} title="Clear (Delete)">Clear</button>
        <span className="trk-rl-pair"><button className="btn small" onClick={() => transposeMarked(-1)} title="A semitone down (Ctrl+↓), an octave with Shift" aria-label="A semitone down"><Icon name="down" size={12} /></button><span className="w">Pitch</span><button className="btn small" onClick={() => transposeMarked(1)} title="A semitone up (Ctrl+↑), an octave with Shift" aria-label="A semitone up"><Icon name="up" size={12} /></button></span>
        <button className="btn small" disabled={!evens} onClick={interpolateMarked} title={evens ? 'The values between the first command and the last filled in evenly (Ctrl+I)' : 'Mark rows that begin and end with the same command: the values between can then be filled in evenly (Ctrl+I)'}>Even out</button>
      </span>
    </>
  );
}

// ---- the commands ---------------------------------------------------------------------------------------------------
const ORDER = [0, ...CMD_GROUPS.flatMap(g => g.cmds)];
/** what the samples' channel does (engine.ts: beginSample) */
const SAMPLE_CMDS = [0xd, 0xe, 0xf];
/** The list of commands, at what it was opened from: for the cursor's row, or another in the piano roll. With the effects
 *  shown there it has those that are something on that row, and what is chosen is drawn and picked. */
export function CommandPicker() {
  const at = useTrkEdit(s => s.commands);
  return at ? <Commands at={at} place={at.place} /> : null;
}
function Commands({ at, place }: { at: PopAt; place?: CmdPlace }) {
  const st = trk(), p = place ?? placeIn(st.song, st.scene, st.cursor.ch, st.cursor.row), now = p ? st.song.patterns[p.pattern]?.rows[p.row]?.cmd ?? 0 : 0, samples = st.cursor.ch === trkChannels(st.song) - 1;
  const drawn = !!place && st.view === 'roll' && fxShown(st), can = drawn ? fxFor(rollHere(st), place.row) : samples ? SAMPLE_CMDS : null, none = !drawn || now > 0 || !place.pick, order = ORDER.filter(c => (c ? !can || can.includes(c) : none)), [hot, setHot] = useState(none ? now : order[0]);
  const close = () => useTrkEdit.setState({ commands: null });
  const choose = (c: number) => { close(); if (drawn) { fxChoose(place.row, c, !!place.pick); return; } setCommand(c, place); const { cursor, set } = trk(); if (!place && cursor.col < 3) set({ cursor: { ...cursor, col: 3 } }); };
  const key = (e: React.KeyboardEvent) => {
    const i = order.indexOf(hot), d = /^[0-9a-f]$/i.test(e.key) ? parseInt(e.key, 16) : -1;
    if (e.key === 'ArrowDown') setHot(order[(i + 1) % order.length]); else if (e.key === 'ArrowUp') setHot(order[(i + order.length - 1) % order.length]);
    else if (e.key === 'Enter' || e.key === ' ') choose(hot); else if (e.key === 'Delete') choose(0); else if (order.includes(d)) choose(d); else return;
    e.preventDefault();
  };
  const item = (c: number) => { const x = TRK_COMMANDS.find(y => y.cmd === c)!; return (
    <button key={c} role="option" aria-selected={c === now} className={cx(c === hot && 'hot', c === now && 'on')} onPointerMove={() => { if (hot !== c) setHot(c); }} onClick={() => choose(c)}><code>{hex(c, 1)}</code><b>{x.name}</b><span>{(drawn && FX_WORDS[c]) || CMD_WORDS[c]}</span></button>
  ); };
  return (
    <TrkPop at={at} label="Choose a command" className="trk-cmds" onClose={close} onKey={key}>
      <div role="listbox" aria-label="Commands">
        {none && <button role="option" aria-selected={!now} className={cx(hot === 0 && 'hot', !now && 'on')} onPointerMove={() => { if (hot) setHot(0); }} onClick={() => choose(0)}><code>·</code><b>None</b><span>Only the note</span></button>}
        {CMD_GROUPS.map(g => { const c = g.cmds.filter(x => order.includes(x)); return c.length ? <React.Fragment key={g.name}><h6>{g.name}</h6>{c.map(item)}</React.Fragment> : null; })}
      </div>
      <p>The arrows and Enter, or the command's own digit</p>
    </TrkPop>
  );
}
