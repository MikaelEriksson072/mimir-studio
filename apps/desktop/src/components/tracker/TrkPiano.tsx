/* A keyboard at the foot of SidTracker (spec 10.10), to play on with the mouse and to see on: the letters of the
 * computer's keys that play its notes, and what sounds in the colours of the voices. Beside it which voices the keys
 * play, the octave, MIDI, and the two wheels. Folded away (as it is in the live view until it is asked for) its settings stay, as the
 * computer's keys play all the same. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { noteName, NOTE_MAX, trkChannels } from '@mimir/core';
import { setPref, trk, useTracker, useTrkNow } from '../../store/tracker';
import { songNotes } from '../../lib/tracker-clips';
import { handOff, handOn, handsOff, octaveBy, useHand } from '../../lib/tracker-keys';
import { foldPiano, pianoOff } from '../../lib/tracker-perform';
import { midiWords, setMidi, useMidi } from '../../lib/tracker-midi';
import { isBlack, keyLabel, pianoKeyAt } from '../../lib/tracker-notes';
import { trkChannelName, trkColour, trkUi } from '../../lib/tracker-ui';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { Learn } from './TrkLearn';
import { TrkWheels } from './TrkWheels';

export function TrkPiano() {
  const folded = useTracker(pianoOff), live = useTracker(s => s.view === 'live'), two = useTracker(s => s.song.sids === 2), midi = useTracker(s => s.midi);
  useEffect(() => { void setMidi(midi); }, [midi]);
  // (the tab is left with a key down: it is not heard being let go)
  useEffect(() => () => handsOff(), []);
  return (
    <section className={cx('trk-pno', folded && 'folded', live && 'live', two && 'two')} aria-label="Keyboard">
      <div className="trk-pno-set">
        <Arms />
        <div className="trk-pno-row"><Octave /><Midi /><Learn /></div>
        <button className="icon-btn trk-pno-fold" aria-expanded={!folded} aria-label="Keyboard" title={folded ? 'Show the keyboard' : 'Fold the keyboard away (the computer\'s keys play all the same)'} onClick={() => foldPiano(!folded)}><Icon name={folded ? 'up' : 'down'} size={14} /></button>
      </div>
      {!folded && <><TrkWheels /><Keys /></>}
    </section>
  );
}

/** the voices the keys play: those chosen (a chord is shared out among them), or with none chosen the cursor's */
function Arms() {
  const channels = useTracker(s => trkChannels(s.song)), armed = useTracker(s => s.armed), cursor = useTracker(s => s.cursor.ch);
  const now = armed & ((1 << channels) - 1);
  return (
    <div className="trk-pno-arms" role="group" aria-label="The voices the keys play">
      <span>Keys play</span>
      {Array.from({ length: channels }, (_, ch) => {
        const on = !!(now & (1 << ch)), name = trkChannelName(ch, channels), follows = !now && ch === cursor;
        return <button key={ch} className={cx(on && 'on', follows && 'follows')} style={{ '--c': trkColour(ch, channels) } as React.CSSProperties} aria-pressed={on || follows} aria-label={`The keys play ${name}`}
          title={`${on ? `The keys play ${name.toLowerCase()}. Press: they do not` : follows ? `The keys play ${name.toLowerCase()}, where the cursor is. Press: they stay on it` : `Let the keys play ${name.toLowerCase()}`}. With several chosen a chord is shared out among them`}
          onClick={() => useTracker.setState({ armed: now ^ (1 << ch) })}>{ch === channels - 1 ? 'S' : ch + 1}</button>;
      })}
    </div>
  );
}
/** (read on from the voices beside it: the keys play voice 2, in octave 4) */
function Octave() {
  const octave = useTracker(s => s.octave);
  return (
    <div className="trk-pno-oct" role="group" aria-label="Octave" title={`The octave the computer's keys play in, and the piano here: now from C${octave} up. The wheel turns it too. A MIDI keyboard has its own`} onWheel={e => { if (e.deltaY) octaveBy(e.deltaY < 0 ? 1 : -1); }}>
      <span>in octave</span>
      <button aria-label="An octave down" title="An octave down (, or − of the numeric keys)" disabled={octave <= 0} onClick={() => octaveBy(-1)}><Icon name="minus" size={12} /></button>
      <b>{octave}</b>
      <button aria-label="An octave up" title="An octave up (. or + of the numeric keys)" disabled={octave >= 7} onClick={() => octaveBy(1)}><Icon name="plus" size={12} /></button>
    </div>
  );
}
function Midi() {
  const on = useTracker(s => s.midi), s = useMidi(), light = useRef<HTMLElement>(null), words = midiWords(s);
  useEffect(() => { if (s.heard) light.current?.animate([{ opacity: 1, transform: 'scale(1.7)' }, { opacity: 0.8, transform: 'scale(1)' }], 260); }, [s.heard]);
  // (what is wrong is said once, when it was asked for)
  const asked = useRef(false);
  useEffect(() => { if (!asked.current || s.state === 'asking') return; asked.current = false; if (s.state === 'none' || s.state === 'refused') trkUi.toast(words, s.state === 'none' ? 'info' : 'warn'); }, [s.state, words]);
  return (
    <button className={cx('trk-pno-midi', on && s.state)} aria-pressed={on} title={on ? `${words}. Press: MIDI off` : words} aria-label={`MIDI: ${on ? words : 'off'}`} onClick={() => { asked.current = !on; setPref('midi', !on); }}>
      <i ref={light} aria-hidden="true" />MIDI<small>{!on ? 'off' : s.state === 'on' ? s.inputs[0] + (s.inputs.length > 1 ? ` +${s.inputs.length - 1}` : '') : s.state === 'none' ? 'nothing connected' : s.state === 'refused' ? 'not allowed' : '…'}</small>
    </button>
  );
}

/** the letters on the computer's keys as its own layout has them (a French or German keyboard has others) */
let layout: Promise<ReadonlyMap<string, string> | null> | null = null;
const readLayout = () => layout ??= ((navigator as unknown as { keyboard?: { getLayoutMap(): Promise<ReadonlyMap<string, string>> } }).keyboard?.getLayoutMap() ?? Promise.resolve(null)).catch(() => null);
const WHITE = 42;

function Keys() {
  const octave = useTracker(s => s.octave), channels = useTracker(s => trkChannels(s.song)), box = useRef<HTMLDivElement>(null);
  const [octaves, setOctaves] = useState(3), [names, setNames] = useState<ReadonlyMap<string, string> | null>(null);
  useEffect(() => { let on = true; void readLayout().then(m => { if (on) setNames(m); }); return () => { on = false; }; }, []);
  useEffect(() => { const r = new ResizeObserver(([e]) => setOctaves(Math.max(2, Math.min(5, Math.round(e.contentRect.width / (7 * WHITE)))))); r.observe(box.current!); return () => r.disconnect(); }, []);
  // (more than three octaves: the one under it is seen too)
  const from = Math.max(0, Math.min(8 - octaves, octave - (octaves > 3 ? 1 : 0)));
  const keys = useMemo(() => Array.from({ length: octaves * 12 }, (_, i) => from * 12 + i + 1).filter(n => n <= NOTE_MAX), [from, octaves]);

  // what sounds: the hand's notes at once and strong, the song's as they come
  useEffect(() => {
    const at = new Map<number, HTMLElement>(), lit = new Map<number, string>();
    for (const el of box.current!.children) at.set(Number((el as HTMLElement).dataset.note), el as HTMLElement);
    let song: number[] = [];
    const draw = () => {
      const now = useTrkNow.getState(), want = new Map<number, string>();
      song = songNotes(song, now, trk().song);
      song.forEach((n, ch) => { if (n && !(trk().muted & (1 << ch)) && (ch === channels - 1 ? now.sample >= 0 : (now.levels[ch] ?? 0) > 12)) want.set(n, `${ch}`); });
      for (const h of useHand.getState().held) if (h.ch >= 0) want.set(h.note, `${h.ch} hand`);
      for (const [n, v] of want) if (lit.get(n) !== v) {
        const el = at.get(n), [ch, hand] = v.split(' ');
        lit.set(n, v);
        if (el) { el.style.setProperty('--c', trkColour(Number(ch), channels)); el.classList.add('lit'); el.classList.toggle('hand', !!hand); }
      }
      for (const n of [...lit.keys()]) if (!want.has(n)) { lit.delete(n); at.get(n)?.classList.remove('lit', 'hand'); }
    };
    draw();
    const a = useTrkNow.subscribe(draw), b = useHand.subscribe(draw);
    return () => { a(); b(); for (const n of lit.keys()) at.get(n)?.classList.remove('lit', 'hand'); };
  }, [keys, channels]);

  // played with the mouse or a finger, and drawn along
  const under = (e: React.PointerEvent) => { const el = document.elementFromPoint(e.clientX, e.clientY); return el && box.current?.contains(el) ? Number((el.closest('[data-note]') as HTMLElement | null)?.dataset.note ?? 0) : 0; };
  const down = useRef(new Map<number, number>());
  const play = (id: number, note: number) => { if (down.current.get(id) === note) return; handOff(`piano ${id}`); down.current.set(id, note); if (note) handOn(`piano ${id}`, note); };
  const up = (id: number) => { if (!down.current.has(id)) return; down.current.delete(id); handOff(`piano ${id}`); };
  return (
    <div className="trk-pno-keys" ref={box} role="group" aria-label={`Piano keys, ${noteName(keys[0])} to ${noteName(keys[keys.length - 1])}`} style={{ '--w': String(keys.filter(n => !isBlack(n)).length) } as React.CSSProperties}
      onPointerDown={e => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); play(e.pointerId, under(e)); }}
      onPointerMove={e => { if (down.current.has(e.pointerId)) play(e.pointerId, under(e)); }} onPointerUp={e => up(e.pointerId)} onPointerCancel={e => up(e.pointerId)}>
      {keys.map(n => {
        const code = pianoKeyAt(n - 1 - octave * 12), label = code ? (names?.get(code) ?? keyLabel(code)).toUpperCase() : '', black = isBlack(n);
        const whites = keys.filter(k => k < n && !isBlack(k)).length;
        return <div key={n} data-note={n} className={cx('trk-pno-k', black && 'black', code && 'own')} style={black ? { left: `calc(${whites} * 100% / var(--w))` } : undefined} title={`${noteName(n).replace('-', '')}${label ? ` (${label})` : ''}`}>{label && <kbd>{label}</kbd>}{(n - 1) % 12 === 0 && <small>C{(n - 1) / 12}</small>}</div>;
      })}
    </div>
  );
}
