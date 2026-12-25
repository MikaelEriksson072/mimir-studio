/* The instrument that is picked, drawn (SidTracker, spec 10.10): its waveform, envelope, steps, pulse width, filter,
 * pitch curve and vibrato as pictures beside each other, changed by the handles in them while the song plays. Where there
 * is no room for all of them the ones least used are folded to a strip; any of them can have the whole width. */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { noteName, trkBends, trkChannels, trkVoices, type TrkInstrument } from '@mimir/core';
import { framesPerSecond, hex, waveName } from '../../lib/tracker-draw';
import { trkChannelName, trkColour } from '../../lib/tracker-ui';
import { followSound, leavesVoice, pickedVoice, useTrkEdit, voiceSound } from '../../lib/tracker-typing';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { do_, handleHeld, trk, undo, useTracker, useTrkNow, type TrackerState } from '../../store/tracker';
import { TrkBend } from './TrkBend';
import { envText, TrkEnvelope } from './TrkEnvelope';
import { FilterUse, PulseOver, TrkFilterView, TrkPulse } from './TrkFilter';
import { useLive } from '../../lib/tracker-perform';
import { Chip, editIns, useLive as usePlaying, voiceOf } from './TrkHandles';
import { TrkSound } from './TrkSound';
import { StepTools, TrkSteps } from './TrkSteps';
import { TrkVibrato, VibratoOn } from './TrkVibrato';
import { TrkWave } from './TrkWave';

const PANELS = ['wave', 'env', 'steps', 'pulse', 'filter', 'bend', 'vib'] as const;
type PanelId = typeof PANELS[number];
/** the least width each has, and its part of what is left */
const ROOM: Record<PanelId, { name: string; min: number; part: number }> = {
  wave: { name: 'Waveform', min: 170, part: 1 }, env: { name: 'Envelope', min: 194, part: 1.25 }, steps: { name: 'Steps', min: 226, part: 1.6 },
  pulse: { name: 'Pulse width', min: 170, part: 1.05 }, filter: { name: 'Filter', min: 236, part: 1.5 }, bend: { name: 'Pitch curve', min: 170, part: 1.05 }, vib: { name: 'Pitch', min: 150, part: 0.8 },
};
const STRIP = 28;
/** kept while the app runs: the panel that has the whole width, and which were used last (those keep their room longest) */
const kept: { big: PanelId | null; order: PanelId[] } = { big: null, order: ['steps', 'env', 'wave', 'filter', 'pulse', 'vib', 'bend'] };

/** the voice a note tried is played on: the first armed one, else the cursor's; one that is heard, if there is one */
function tryOn({ armed, cursor, song, muted }: Pick<TrackerState, 'armed' | 'cursor' | 'song' | 'muted'>): number {
  const all = Array.from({ length: trkVoices(song) }, (_, v) => v), at = cursor.ch < all.length ? cursor.ch : 0;
  const want = [...all.filter(v => armed & (1 << v)), at, ...all];
  return want.find(v => !(muted & (1 << v))) ?? want[0];
}

export function TrkDesigner() {
  const song = useTracker(s => s.song), ins = useTracker(s => s.ins), i = song.instruments[ins - 1];
  useFollowVoice();
  return i ? <Designer key={ins} i={i} ins={ins} /> : null;
}
/** With Follow on the instrument the picked voice sounds with is the one that is shown: not while a handle is held or
 *  the name is typed, and an instrument picked by hand that the voice does not have ends it. */
function useFollowVoice(): void {
  const on = useTrkEdit(s => s.follows);
  useEffect(() => {
    if (!on) return;
    let ch = -1, n = 0, since = 0;
    const look = () => {
      const to = pickedVoice(), now = performance.now(), sound = voiceSound(to);
      if (to !== ch || sound !== n) { ch = to; n = sound; since = now; }
      if (handleHeld() || document.activeElement?.matches('.trk-dname')) return;
      const st = trk(), next = followSound(ch, st.ins, now - since);
      if (next) st.set({ ins: next, shows: 'instrument' });
    };
    look();
    const a = useTrkNow.subscribe(look), b = useTracker.subscribe((s, was) => {
      if (s.ins !== was.ins && s.song === was.song && leavesVoice(pickedVoice(), s.ins)) useTrkEdit.setState({ follows: false });
      else if (s.cursor.ch !== was.cursor.ch || s.scene !== was.scene) look();
    }), c = useLive.subscribe((s, was) => { if (s.at.ch !== was.at.ch) look(); });
    return () => { a(); b(); c(); };
  }, [on]);
}

function Designer({ i, ins }: { i: TrkInstrument; ins: number }) {
  const song = useTracker(s => s.song), octave = useTracker(s => s.octave), last = useTracker(s => s.past[s.past.length - 1]?.what);
  const follows = useTrkEdit(s => s.follows), change = editIns(ins), channels = trkChannels(song), fps = framesPerSecond(song), base = octave * 12, tried = useTracker(tryOn), sid = tried < 3 ? 0 : 1, model = song.models[sid];
  const [picked, setStep] = useState(0), step = Math.min(picked, i.steps.length - 1), [allSteps, setAll] = useState<boolean | null>(null), all = allSteps ?? i.steps.every(s => s.wave === i.steps[0].wave);
  const [big, setBig] = useState(kept.big), [order, setOrder] = useState(kept.order), row = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0);
  kept.big = big; kept.order = order;
  useLayoutEffect(() => {
    const e = row.current!, look = () => setWidth(e.clientWidth);
    look();
    const o = new ResizeObserver(look);
    o.observe(e);
    return () => o.disconnect();
  }, []);
  const use = (id: PanelId) => setOrder(o => (o[0] === id ? o : [id, ...o.filter(x => x !== id)]));
  const open = new Set<PanelId>(big ? [big] : order);
  if (!big) for (let k = order.length - 1; k > 0 && [...open].reduce((n, p) => n + ROOM[p].min, 0) + (order.length - open.size) * STRIP > width; k--) open.delete(order[k]);
  const props = { i, ins, change, channels, fps }, bends = trkBends(i);
  const text: Record<PanelId, string> = {
    wave: i.steps.length > 1 ? `step ${step + 1} of ${i.steps.length}` : waveName(i.steps[0].wave).toLowerCase(), env: '', steps: '', pulse: '', filter: '', bend: '', vib: '',
  };
  const tools: Record<PanelId, React.ReactNode> = {
    wave: <><code className="trk-code" title="The waveform as the SID has it in $d404">{hex(i.steps[step].wave, 2)}</code>{i.steps.length > 1 && <Chip on={all} title="All steps: a waveform that is picked is put in every step that goes with the note, not only in this one" onClick={() => setAll(!all)}>All steps</Chip>}</>,
    env: <code className="trk-code" title={`${envText(i)}, as the SID has it in $d405 and $d406`}>{hex(i.ad, 2)} {hex(i.sr, 2)}</code>,
    steps: <StepTools i={i} step={step} setStep={setStep} change={change} base={base} />, pulse: <PulseOver i={i} change={change} />, filter: <FilterUse i={i} change={change} />, bend: null, vib: <VibratoOn i={i} change={change} />,
  };
  const body: Record<PanelId, () => React.ReactNode> = {
    wave: () => <TrkWave {...props} step={step} all={all} />, env: () => <TrkEnvelope {...props} />, steps: () => <TrkSteps {...props} step={step} setStep={setStep} base={base} />,
    pulse: () => <TrkPulse {...props} />, filter: () => <TrkFilterView {...props} model={model} />, bend: () => <TrkBend {...props} />, vib: () => <TrkVibrato i={i} change={change} fps={fps} />,
  };
  // (the Tab key goes from handle to handle here, not to the next channel of the patterns)
  return (
    <section className="trk-designer" aria-label={`Instrument ${ins}`} onKeyDown={e => { if (e.key === 'Tab') e.stopPropagation(); }}>
      <header className="trk-dhead">
        <span className="trk-dnum" title={`Instrument ${ins}, $${ins.toString(16).toUpperCase().padStart(2, '0')} in the patterns`}>{ins.toString(16).toUpperCase().padStart(2, '0')}</span>
        <input className="trk-dname" value={i.name} placeholder="No name" maxLength={40} spellCheck={false} aria-label="The instrument's name" title="The instrument's name" size={Math.max(10, i.name.length + 1)}
          onChange={e => { const name = e.target.value; change('Name of the instrument', x => ({ ...x, name }), 'name'); }} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur(); } }} />
        <Try ins={ins} note={base + 1} where={trkChannelName(tried, channels)} />
        <TrkSound i={i} song={song} model={model} note={base + 1} />
        <Chip on={follows} title={follows ? 'The instrument shown is the one the picked voice sounds with. Press: it stays as it is' : 'Follow: show the instrument the picked voice sounds with, also when that changes'} onClick={() => useTrkEdit.setState({ follows: !follows })}>Follow</Chip>
        <Heard ins={ins} channels={channels} />
        <span className="trk-gap" />
        {last && <button className="btn ghost tiny trk-dundo" aria-label={`Undo: ${last}`} title={`Undo the last change: ${last} (Ctrl+Z)`} onClick={undo}><Icon name="undo" size={13} /><span>{last}</span></button>}
        {big && <button className="btn tiny" title="All panels beside each other again (double-click on the title)" onClick={() => setBig(null)}><Icon name="shrink" size={12} />All panels</button>}
      </header>
      <div className={cx('trk-panels', big && 'big')} ref={row}>
        {width > 0 && PANELS.map(id => (open.has(id) ? (
          <section key={id} className={cx('trk-panel', `p-${id}`)} aria-label={ROOM[id].name} style={{ flex: big ? '1 1 0' : `${ROOM[id].part} 1 ${ROOM[id].min}px` }} onPointerDownCapture={() => use(id)}>
            <div className="trk-ptitle" onDoubleClick={e => { if (!(e.target as HTMLElement).closest('button')) setBig(big ? null : id); }} title={big ? 'Double-click: all panels beside each other again' : 'Double-click: the whole width for this panel'}>
              <h3>{ROOM[id].name}</h3>{text[id] && <span className="trk-psub">{text[id]}</span>}<span className="trk-gap" />{tools[id]}
              <button className="icon-btn trk-mini trk-grow" aria-label={big ? 'All panels beside each other' : `${ROOM[id].name}: the whole width`} title={big ? 'All panels beside each other again' : 'The whole width for this panel'} onClick={() => setBig(big ? null : id)}><Icon name={big ? 'shrink' : 'expand'} size={12} /></button>
            </div>
            {body[id]()}
          </section>
        ) : (
          <button key={id} className={cx('trk-strip', id === 'bend' && bends && 'has')} title={`${ROOM[id].name}: ${id === 'bend' && bends ? 'this instrument has one. Show it' : 'show it'}${big ? ' in the whole width' : ''}`} aria-label={`Show ${ROOM[id].name}`} onClick={() => { if (big) setBig(id); use(id); }}><span>{ROOM[id].name}</span></button>
        )))}
      </div>
    </section>
  );
}

/** A note to hear it by: as long as the button is held, or until it is pressed again with Hold on. */
function Try({ ins, note, where }: { ins: number; note: number; where: string }) {
  const [hold, setHold] = useState(false), [on, setOn] = useState(false), sounds = useRef<{ ch: number; note: number } | null>(null), heard = useRef(false);
  const start = () => { stop(); const ch = tryOn(trk()); heard.current = false; sounds.current = { ch, note }; do_({ t: 'on', ch, note, ins, write: false }); setOn(true); };
  const stop = () => { const s = sounds.current; if (s) do_({ t: 'off', ...s, write: false }); sounds.current = null; setOn(false); };
  const press = () => { if (hold && sounds.current) stop(); else start(); }, release = () => { if (!hold) stop(); };
  // (the music was stopped or started, or a key took the voice: nothing is held any more)
  usePlaying(n => {
    const s = sounds.current;
    if (!s) return;
    if (n.hand[s.ch] === ins) heard.current = true; else if (heard.current) { sounds.current = null; setOn(false); setHold(false); }
  });
  useEffect(() => stop, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="trk-try">
      <button className={cx('btn tiny', on && 'primary')} title={`Play ${noteName(note)} with this instrument on ${where} for as long as the button is held (the octave is the keyboard's)`} aria-label={`Try the instrument: ${noteName(note)}`}
        onPointerDown={e => { if (e.button) return; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ } press(); }} onPointerUp={release} onPointerCancel={release}
        onKeyDown={e => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); e.stopPropagation(); if (!e.repeat) press(); }} onKeyUp={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); release(); } }} onBlur={release}>
        <Icon name="play" size={11} />Try <code>{noteName(note)}</code>
      </button>
      <Chip on={hold} title="Hold: the note tried goes on until Try is pressed again, so that it can be heard while the handles are moved" onClick={() => { if (hold) stop(); else start(); setHold(!hold); }}>Hold</Chip>
    </span>
  );
}
/** the voice that plays it now, by its colour */
function Heard({ ins, channels }: { ins: number; channels: number }) {
  const el = useRef<HTMLSpanElement>(null), was = useRef(-2);
  usePlaying(n => {
    const v = voiceOf(n, ins), e = el.current;
    if (!e || v === was.current) return;
    was.current = v;
    e.style.visibility = v < 0 ? 'hidden' : ''; e.style.color = v < 0 ? '' : trkColour(v, channels); e.textContent = v < 0 ? '' : trkChannelName(v, channels);
  });
  return <span className="trk-heard" ref={el} title="The voice that plays this instrument now: it is drawn in its colour" />;
}
