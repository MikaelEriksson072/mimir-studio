/* What the wheels and knobs of a MIDI device turn in SidTracker, set by hand (spec 10.10): a row for each of them, with
 * what it does and how far: a line with a grip for the value with the control all the way down, and one for all the way
 * up, and a dot that goes with the control as it is moved. The wheels are always there; a knob comes as it is moved. All
 * of it works while the window is open, so that what is set is heard at once. */
import React, { useEffect, useRef } from 'react';
import { trkChannels } from '@mimir/core';
import { setPref, useTracker } from '../../store/tracker';
import { controlName, controlParts, controlWords, endsIn, endsOf, isTurned, pairOn, placeOf, thingName, TURNS, turnedTo, turnsFor, turnText, valueAt, WHEELS, type TrkPair, type TurnDoes, type TurnWho } from '../../lib/tracker-learn';
import { midiWords, unlist, useLearn, useMidi } from '../../lib/tracker-midi';
import { setEnds, setTurn, useTurns } from '../../lib/tracker-turns';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';

/** what is good to know of a wheel, under its name */
const RESTS: Record<string, string> = { 'w|pitch': 'in its middle: as the song has it', 'w|mod': 'all the way back: as the song has it', 'w|touch': 'a key that is pressed harder' };
const WHO: readonly { who: TurnWho; name: string; title: string }[] = [
  { who: 'mine', name: 'The notes you play', title: 'Only the notes that are played by hand: the song\'s own are left as they are' },
  { who: 'keys', name: 'The voices the keys play', title: 'All that sounds on the voices chosen at Keys play, the song\'s notes and the clips too' },
  { who: 'all', name: 'All voices', title: 'All that sounds, whoever plays it' },
];

export function TrkTurns() {
  const knobs = useLearn(s => s.knobs), used = useLearn(s => s.used), count = useLearn(s => s.count), who = useTracker(s => s.turnWho), midi = useTracker(s => s.midi), state = useMidi(s => s.state), list = useRef<HTMLUListElement>(null);
  // (the knob that is moved is seen, and lights: it is one of many alike)
  const opened = useRef(count);
  useEffect(() => { const el = count !== opened.current ? [...list.current?.children ?? []].find(x => (x as HTMLElement).dataset.on === used) : null; el?.scrollIntoView({ block: 'nearest' }); el?.querySelector('b')?.animate([{ color: 'var(--accent)' }, { color: 'var(--fg)' }], 900); }, [count, used]);
  return (
    <>
      <p className={cx('trk-learn-say', state === 'on' && 'on')} role="status">
        {state === 'on' ? <>Turn a knob or move a slider on the device, and it comes in the list. <small>Play and turn as you set them: nothing is recorded while this is open. Attack, decay, sustain and release are the instrument&apos;s own, and are changed in it all the same.</small></>
          : <>{midi ? `${midiWords({ state, inputs: [] })}.` : 'MIDI is off.'}{!midi && <button className="btn small" onClick={() => setPref('midi', true)}>Turn it on</button>}
            <small>The wheels can be tried without a device: close this, hold a note key, such as Q, and drag one of those beside the piano&apos;s keys.</small></>}
      </p>
      <div className="trk-turns">
        <div className="trk-turn head" aria-hidden="true"><span>Control</span><span>What it does</span><span>All the way down</span><i /><span>All the way up</span><i /></div>
        <ul ref={list}>{[...WHEELS.map(w => w.on as string), ...knobs].map(on => <Turn key={on} on={on} />)}</ul>
      </div>
      <div className="trk-turn-who">
        <span>Pitch bend, vibrato and pulse width are for</span>
        <div className="trk-seg" role="group" aria-label="The voices that are turned">{WHO.map(w => <button key={w.who} className={cx(who === w.who && 'on')} aria-pressed={who === w.who} title={w.title} onClick={() => setPref('turnWho', w.who)}>{w.name}</button>)}</div>
      </div>
    </>
  );
}

/** a control: what it does, and how far */
function Turn({ on }: { on: string }) {
  const p = useTracker(s => pairOn(s.pairs, on)), channels = useTracker(s => trkChannels(s.song)), does = p && isTurned(p.does) ? p.does : null, wheel = RESTS[on], name = controlName(on), at = controlParts(on), t = TURNS.find(x => x.does === does);
  // (a button that sends as a knob does, and was taught something among the pads: it is a knob when it is given a thing here)
  const pressed = p && !does && p.does !== 'none' ? thingName(p.does, channels) : '';
  return (
    <li className="trk-turn" data-on={on}>
      <div className="trk-turn-n" title={controlWords(on)}><b>{name}</b><small>{wheel ?? `${at.device}, channel ${at.channel + 1}`}</small></div>
      <select className="trk-select" aria-label={`What it does: ${name}`} title={t ? `${name}: ${t.what}` : pressed ? `${name} is a button: ${pressed}` : `${name} does nothing`} value={does ?? (pressed ? 'pressed' : 'none')} onChange={e => setTurn(on, e.target.value as TurnDoes | 'none')}>
        {pressed && <option value="pressed" disabled>{pressed}</option>}
        <option value="none">Nothing</option>
        {turnsFor(on).map(d => <option key={d} value={d}>{TURNS.find(x => x.does === d)!.name}</option>)}
      </select>
      {does ? <Ends pair={p!} name={name} /> : <><i /><i /><i /></>}
      {wheel ? <i /> : <button className="icon-btn" aria-label={`Take away ${name}`} title="Take it away: the knob does nothing then" onClick={() => { setTurn(on, 'none'); unlist(on); }}><Icon name="x" size={12} /></button>}
    </li>
  );
}

/** How far a control turns its thing: its value with the control all the way down and all the way up, each a grip on the line
 *  from the least it can be to the most. They can be drawn past each other: then it goes the other way. */
function Ends({ pair, name }: { pair: TrkPair; name: string }) {
  const on = pair.on, does = pair.does as TurnDoes, e = endsIn(pair), line = useRef<HTMLSpanElement>(null), held = useRef<'from' | 'to' | null>(null), last = useRef<'from' | 'to'>('to');
  const x = useTurns(s => s.at[on]), at = (v: number) => placeOf(does, e, v), left = (v: number) => ({ left: `${at(v) * 100}%` }), text = (v: number) => turnText(on, does, v);
  const put = (which: 'from' | 'to', v: number) => { const n = Math.max(e.least, Math.min(e.most, Math.round(v))); setEnds(on, which === 'from' ? n : e.from, which === 'to' ? n : e.to); };
  const under = (clientX: number) => { const r = line.current!.getBoundingClientRect(); return (clientX - r.left) / r.width; };
  const grip = (which: 'from' | 'to') => {
    const v = e[which], where = which === 'from' ? 'all the way down' : 'all the way up', by = (d: number) => put(which, v + d);
    return <span key={which} className={cx('trk-end', which)} style={left(v)} role="slider" tabIndex={0} aria-label={`${name}, ${where}`} aria-valuemin={e.least} aria-valuemax={e.most} aria-valuenow={v} aria-valuetext={text(v)} title={`${text(v)} with it ${where}. Drag it, or use the arrow keys; double-click: as it was at first`}
      onKeyDown={k => {
        const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[k.key];
        if (d) by(d); else if (k.key === 'Home') put(which, e.least); else if (k.key === 'End') put(which, e.most); else return;
        k.preventDefault();
      }} />;
  };
  return (
    <>
      <output className="from">{e.one ? '' : text(e.from)}</output>
      <span ref={line} className="trk-ends"
        onPointerDown={d => {
          if (d.button) return;
          const p = under(d.clientX), a = Math.abs(p - at(e.from)), b = Math.abs(p - at(e.to));
          // (the nearer grip; with the two at the same place the side says which)
          last.current = held.current = e.one || b < a || (a === b && p > at(e.to)) ? 'to' : 'from';
          d.currentTarget.setPointerCapture(d.pointerId);
          line.current!.querySelector<HTMLElement>(`.trk-end.${held.current}`)?.focus({ preventScroll: true }); d.preventDefault();
        }}
        onPointerMove={d => { if (held.current && d.buttons) put(held.current, valueAt(does, e, under(d.clientX))); }} onPointerUp={() => { held.current = null; }} onPointerCancel={() => { held.current = null; }}
        onDoubleClick={() => put(last.current, endsOf(on, does)[last.current])}>
        <i className="to-from" style={{ ...left(Math.min(e.from, e.to)), width: `${Math.abs(at(e.to) - at(e.from)) * 100}%` }} />
        {e.least < 0 && <i className="song" style={left(0)} title="As the song has it" />}
        {!e.one && grip('from')}{grip('to')}
        {x !== undefined && <i className="now" style={left(turnedTo(pair, x))} />}
      </span>
      <output className="to">{text(e.to)}</output>
    </>
  );
}
