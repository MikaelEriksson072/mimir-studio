/* SidTracker's ready-made sounds (spec 10.10): core's instruments and drum samples to browse by ear, beside the list.
 * A click or an arrow key plays one at once, also while the song plays: it is heard on a SID of its own, so that
 * neither the song nor its voices are touched (lib/tracker-bring.ts, trySound). The note keys play the sound that is
 * chosen. Add puts it in the song, Replace in the place of the instrument that is picked. It stays open until it is
 * closed, so that several can be taken. */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { newInstrument, noteName, TRK_PRESET_GROUPS, TRK_PRESETS, trkPresetSamples, type TrkInstrument, type TrkPresetGroup, type TrkSample } from '@mimir/core';
import { trk, useTracker } from '../../store/tracker';
import { addInstrument, addSample, homeNote, homeOctave, pickInstrument, pickSounds, putInstrument, tryOver, trySound, type PresetsFor } from '../../lib/tracker-bring';
import { instrumentPath, samplePath } from '../../lib/tracker-instruments';
import { keyNote } from '../../lib/tracker-notes';
import { backToKeys, inField, putAway } from '../../lib/tracker-ui';
import { Icon } from '../../lib/icons';
import { cx, store } from '../../lib/util';

type Group = PresetsFor['group'];
interface Sound { name: string; group: TrkPresetGroup | 'Samples'; what: string; instrument?: TrkInstrument; sample?: TrkSample }

const SAMPLE_WORDS = ['A round bass drum.', 'A short snare with a knock in it.', 'A tick of a hi-hat.', 'A whole orchestra, once.'];
let all: Sound[] | null = null;
const sounds = (): Sound[] => all ??= [...TRK_PRESETS.map(p => ({ name: p.name, group: p.group, what: p.what, instrument: p.instrument })), ...trkPresetSamples().map((s, i) => ({ name: s.name, group: 'Samples' as const, what: SAMPLE_WORDS[i] ?? 'A sample.', sample: s }))];
const PIC_W = 148, PIC_H = 30, HOVER = 'kr.tracker.hoverplay';
const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

export function TrkPresets({ group: first, replace, top, right, onClose }: PresetsFor & { onClose: () => void }) {
  const [group, setGroup] = useState<Group>(first), [at, setAt] = useState<Sound | null>(null), [hover, setHover] = useState(() => store.get<boolean>(HOVER, false) === true);
  const box = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null), wait = useRef(0), down = useRef(new Map<string, number>());
  const song = useTracker(s => s.song), ins = useTracker(s => s.ins), n = replace || ins;
  const shown = useMemo(() => sounds().filter(s => (group === 'All' ? !replace || !s.sample : s.group === group)), [group, replace]);
  const groups: Group[] = ['All', ...TRK_PRESET_GROUPS, ...(replace ? [] : ['Samples' as const])];

  useEffect(() => { setGroup(first); }, [first]);
  useEffect(() => { box.current?.focus({ preventScroll: true }); return () => { window.clearTimeout(wait.current); tryOver(); backToKeys(); }; }, []);
  useEffect(() => {
    const away = (e: PointerEvent) => { const t = e.target as Element; if (!box.current?.contains(t) && !t.closest('.trk-ins, .trk-bar, .toasts, .ctx, .modal-back')) { putAway(e); onClose(); } };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [onClose]);
  // (kept within the window, whatever it was opened from and however many sounds it shows)
  const [pos, setPos] = useState({ top, right });
  useLayoutEffect(() => {
    const place = () => { const b = box.current; if (b) setPos({ top: Math.max(8, Math.min(top - 8, window.innerHeight - b.offsetHeight - 8)), right: Math.max(8, Math.min(right, window.innerWidth - b.offsetWidth - 8)) }); };
    place(); window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [top, right, group]);

  const play = (s: Sound, ms = s.sample ? 700 : 460, note = homeNote(s.group)) => trySound({ instrument: s.instrument, sample: s.sample }, note, ms);
  /** opened to replace an instrument: that is what comes first, and Add second */
  const swap = replace > 0;
  const choose = (s: Sound) => { setAt(s); play(s); };
  /** what was just taken, and what the keys do with it: said in the place of its words until another is chosen */
  const [took, setTook] = useState<{ s: Sound; text: string } | null>(null);
  // (the keys go to the octave it was heard in: a bass typed two octaves higher is not the sound that was picked)
  const taken = (s: Sound, as: number) => setTook({ s, text: `is instrument ${hex2(as)}. The keys play it in octave ${homeOctave(s.group)}, where you heard it` });
  const add = (s: Sound | null) => {
    if (!s) return;
    if (s.instrument) { if (addInstrument(structuredClone(s.instrument))) taken(s, trk().ins); } else if (s.sample && addSample({ ...s.sample })) setTook({ s, text: `is in the song as sample ${hex2(trk().sample)}` });
  };
  const put = (s: Sound | null) => { if (s?.instrument && putInstrument(n, structuredClone(s.instrument))) taken(s, n); };

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return; }
    if (inField(e) || e.ctrlKey || e.altKey || e.metaKey) return;
    const cards = [...grid.current?.querySelectorAll<HTMLElement>('.trk-pre-card') ?? []], i = at ? shown.indexOf(at) : -1;
    const go = (k: number) => { const s = shown[Math.max(0, Math.min(shown.length - 1, k))]; if (s) { choose(s); cards[shown.indexOf(s)]?.scrollIntoView({ block: 'nearest' }); } };
    /** the card over or under this one: the nearest across in the row beside it */
    const line = (dir: 1 | -1) => {
      const c = cards[i]?.getBoundingClientRect();
      if (!c) return go(0);
      let best = -1, far = Infinity;
      cards.forEach((x, k) => { const b = x.getBoundingClientRect(), dy = (b.top - c.top) * dir; if (dy > 4) { const d = dy * 10 + Math.abs(b.left - c.left); if (d < far) { far = d; best = k; } } });
      if (best >= 0) go(best);
    };
    const on = e.target instanceof HTMLButtonElement && !e.target.classList.contains('trk-pre-card');
    if (e.key === 'ArrowRight') go(i + 1); else if (e.key === 'ArrowLeft') go(i - 1); else if (e.key === 'ArrowDown') line(1); else if (e.key === 'ArrowUp') line(-1);
    else if (e.key === 'Enter' && !on) { if (e.shiftKey === !swap) put(at); else add(at); }
    else {
      const note = at && !e.repeat ? keyNote(e.code, Math.floor((homeNote(at.group) - 1) / 12)) : 0;
      if (!note || !at) { if (at && keyNote(e.code, 3)) e.stopPropagation(); return; }
      down.current.set(e.code, note); play(at, 0, note);
    }
    e.preventDefault(); e.stopPropagation();
  };
  const keyUp = (e: React.KeyboardEvent) => { if (down.current.delete(e.code)) { e.stopPropagation(); if (!down.current.size) tryOver(); } };

  const has = (s: Sound) => (s.instrument ? song.instruments : song.samples).flatMap((x, i) => (x.name === s.name ? [(i + 1).toString(16).toUpperCase().padStart(2, '0')] : []));
  const old = song.instruments[n - 1];
  const card = (s: Sound) => {
    const used = has(s);
    return (
      <button key={`${s.group}-${s.name}`} className={cx('trk-pre-card', at === s && 'on')} aria-pressed={at === s} title={`${s.what} Click: hear it. Double-click: ${swap && s.instrument ? 'put it in the place of the instrument' : 'put it in the song'}`} tabIndex={-1}
        onPointerDown={e => { if (e.button) return; setAt(s); play(s, 0); const up = () => { window.removeEventListener('pointerup', up, true); tryOver(s.sample ? 700 : 300); }; window.addEventListener('pointerup', up, true); }}
        onPointerEnter={() => { if (!hover) return; window.clearTimeout(wait.current); wait.current = window.setTimeout(() => choose(s), 140); }} onPointerLeave={() => window.clearTimeout(wait.current)} onDoubleClick={() => { if (swap && s.instrument) put(s); else add(s); }}>
        <svg className={cx('trk-ins-pic', s.sample && 'full')} viewBox={`0 0 ${PIC_W} ${PIC_H}`} preserveAspectRatio="none" aria-hidden="true"><path d={s.instrument ? instrumentPath(s.instrument, PIC_W, PIC_H) : samplePath(s.sample!, PIC_W, PIC_H)} /></svg>
        <span className="trk-pre-name">{s.name}{used.length > 0 && <em title={`In the song already, as ${used.join(', ')}`}>{used[0]}</em>}</span>
        <span className="trk-pre-what">{s.what}</span>
      </button>
    );
  };
  return createPortal(
    <div ref={box} className="trk-pre" role="dialog" aria-label="Ready-made sounds" tabIndex={-1} style={pos} onKeyDown={keys} onKeyUp={keyUp} onPointerUp={e => e.stopPropagation()}>
      <header className="trk-pre-head">
        <h3>{swap ? `A sound in place of ${old?.name || 'the instrument'}` : 'Ready-made sounds'}</h3><span className="grow" />
        <label className="trk-check" title="A sound is heard as the pointer comes to it, with no click"><input type="checkbox" checked={hover} onChange={e => { setHover(e.target.checked); store.set(HOVER, e.target.checked); }} />Play as I point</label>
        <button className="icon-btn trk-ins-btn" aria-label="Close the ready-made sounds" title="Close (Escape)" onClick={onClose}><Icon name="x" size={14} /></button>
      </header>
      <div className="trk-pre-groups" role="tablist" aria-label="Kinds of sound">
        {groups.map(g => <button key={g} role="tab" aria-selected={g === group} className={cx('trk-pre-group', g === group && 'on')} title={g === 'All' ? 'All the ready-made sounds' : g === 'Samples' ? 'Drums that are samples' : `${g} sounds`} onClick={() => { setGroup(g); box.current?.focus({ preventScroll: true }); grid.current?.scrollTo(0, 0); }}>{g === 'All' || g === 'Samples' || g === 'Bass' ? g : `${g}s`}</button>)}
      </div>
      <div className="trk-pre-grid" ref={grid}>
        {(group === 'All' ? groups.slice(1) : [group]).map(g => (
          <React.Fragment key={g}>
            {group === 'All' && <h4>{g === 'Samples' || g === 'Bass' ? g : `${g}s`}</h4>}
            {shown.filter(s => s.group === g).map(card)}
          </React.Fragment>
        ))}
      </div>
      <footer className="trk-pre-foot">
        {at && took?.s === at ? <p role="status"><b>{at.name}</b> {took.text}</p> : at ? <p><b>{at.name}</b> {at.what} <span className="trk-pre-keys">The note keys play it from <kbd>{noteName(homeNote(at.group))}</kbd> (Z)</span></p> : <p className="trk-pre-keys">Click a sound to hear it, also while the song plays. The arrow keys go from one to the next.</p>}
        <div className="trk-pre-acts">
          {group !== 'Samples' && <button className="btn small ghost" title="An instrument to draw yourself: a plain pulse to start from" onClick={() => addInstrument(newInstrument())}>Empty instrument</button>}
          <button className="btn small ghost" title={group === 'Samples' ? 'A sound file as a sample: WAV, MP3, OGG, FLAC, AIFF or raw bytes' : 'An instrument saved from another song (.mins)'} onClick={() => void (group === 'Samples' ? pickSounds() : pickInstrument())}>From a file…</button>
          <span className="grow" />
          {!at?.sample && group !== 'Samples' && <button className={cx('btn small', swap && 'primary trk-pre-first')} disabled={!at} title={`The sound in place of instrument ${n.toString(16).toUpperCase().padStart(2, '0')}: its notes stay, and get this sound (${swap ? 'Enter, or double-click it' : 'Shift+Enter'})`} onClick={() => put(at)}><span className="trk-pre-repl">Replace {old?.name || 'the instrument'}</span></button>}
          <button className={cx('btn small', !swap && 'primary')} disabled={!at} title={`Put the sound in the song, as the last one (${swap ? 'Shift+Enter' : 'Enter, or double-click it'})`} onClick={() => add(at)}><Icon name="plus" size={13} />Add</button>
        </div>
      </footer>
    </div>, document.body);
}
