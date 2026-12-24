/* The live view (SidTracker, spec 10.10): the song's scenes as a grid of pads to start by hand (TrkClips.tsx), what is
 * turned and held by hand beside it (TrkPerform.tsx), and over both the clock, the tempo, when a clip starts, and the
 * set recorded. It is made for a stage: what is pressed is large and answers at once, how things stand is told by more
 * than colour, and nothing that plays stops by surprise. */
import React, { useEffect, useRef, useState } from 'react';
import { editDone, setPref, trk, useTracker, useTrkNow } from '../../store/tracker';
import { bpmAt, bpmText, timeText } from '../../lib/tracker-bar';
import { clockAt, somePlays, type TrkStart } from '../../lib/tracker-clips';
import { faster, foldLiveFoot, getReady, liveFootOff, playStop, recordSet, speedsNow, tap, useTrkPads } from '../../lib/tracker-perform';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { TrkClips } from './TrkClips';
import { TrkPerform } from './TrkPerform';

export function TrkLive() {
  // (the sound output takes a moment to open: the first pad is not to wait for it)
  useEffect(getReady, []);
  return (
    <section className="trk-lv" aria-label="Live">
      <div className="trk-lv-head" role="toolbar" aria-label="Playing live">
        <PlayBig /><Clock /><Tempo /><StartAt />
        <span className="trk-lv-grow" />
        <Instrument /><Overdub /><Record />
      </div>
      <div className="trk-lv-main"><TrkClips /><TrkPerform /></div>
    </section>
  );
}

function PlayBig() {
  const plays = useTrkNow(n => somePlays({ wait: [] }, n)), waits = useTrkPads(p => p.wait.some(w => w >= 0)), on = plays || waits;
  return (
    <button className={cx('trk-lv-play', on && 'on')} title={on ? 'Stop everything at once (Space stops at the next bar, and at once when it is pressed again)' : 'Start the scene the frame is on (Space)'} aria-label={on ? 'Stop' : 'Play'} onClick={playStop}>
      {on ? <i className="trk-lv-square" aria-hidden="true" /> : <Icon name="play" size={22} />}
    </button>
  );
}

/** bar and beat, and a light for each beat of the bar, the one that sounds bright and fading */
function Clock() {
  const beats = useTracker(s => Math.max(1, Math.ceil(s.song.bar / s.song.beat))), text = useRef<HTMLSpanElement>(null), lamps = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let said = '', lit = -1;
    const draw = (n = useTrkNow.getState()) => {
      // (all clips stopped, the clock goes on unseen, unless what is played by hand is recorded)
      const on = somePlays({ wait: [] }, n) || (n.mode !== 'stop' && n.taken >= 0), c = clockAt(n, trk().song), t = on ? `${c.bar}.${c.beat}` : '–.–';
      if (t !== said && text.current) { text.current.textContent = t; said = t; }
      const box = lamps.current, now = on ? c.beat - 1 : -1;
      if (!box) return;
      if (now !== lit) { for (let i = 0; i < box.children.length; i++) (box.children[i] as HTMLElement).style.opacity = ''; lit = now; }
      const lamp = box.children[now] as HTMLElement | undefined;
      if (lamp) lamp.style.opacity = String(1 - 0.55 * Math.min(1, (c.of * beats) % 1 || c.of));
    };
    draw();
    return useTrkNow.subscribe(draw);
  }, [beats]);
  return (
    <div className="trk-lv-clock" title="Bar and beat since the start" role="timer" aria-label="Bar and beat">
      <span ref={text}>–.–</span>
      <div ref={lamps} aria-hidden="true">{Array.from({ length: beats }, (_, i) => <i key={i} />)}</div>
    </div>
  );
}

function Tempo() {
  const song = useTracker(s => s.song), said = useTrkNow(n => speedsNow(song, n).join());
  const speeds = said.split(',').map(Number) as [number, number], frames = (speeds[0] + speeds[1]) / 2;
  const [beaten, setBeaten] = useState(0);
  useEffect(() => { if (!beaten) return; const t = setTimeout(() => setBeaten(0), 2500); return () => clearTimeout(t); }, [beaten]);
  const step = (by: 1 | -1) => { faster(by); editDone(); };
  return (
    <div className="trk-lv-tempo" role="group" aria-label="Tempo">
      <button className="trk-lv-b" title="Slower: a frame more in two rows" aria-label="Slower" onClick={() => step(-1)}><Icon name="minus" size={14} /></button>
      <div className="trk-lv-bpm" title={`The C64 plays in whole frames, ${speeds[0]}${speeds[0] === speeds[1] ? '' : ` and ${speeds[1]}`} a row here: this is the tempo that gives`}>
        <b>{bpmText(bpmAt(song, speeds))}</b><span>BPM</span>
        <small>{beaten ? `you beat ${Math.round(beaten)}` : speeds[0] === speeds[1] ? `${frames} frames a row` : `${speeds[0]} + ${speeds[1]} frames`}</small>
      </div>
      <button className="trk-lv-b" title="Faster: a frame less in two rows" aria-label="Faster" onClick={() => step(1)}><Icon name="plus" size={14} /></button>
      <button className="trk-lv-b wide" title="Beat the tempo here, or on the key left of 1: the nearest the C64 can play is taken" onPointerDown={e => { if (e.button === 0) { e.preventDefault(); setBeaten(tap()); } }} onClick={e => { if (!e.detail) setBeaten(tap()); }}>Tap</button>
    </div>
  );
}

function StartAt() {
  const now = useTracker(s => s.quantize), goOn = useTracker(s => s.goOn);
  const of: { at: TrkStart; text: string; title: string }[] = [
    { at: 'now', text: 'Now', title: 'at once, with the next row' }, { at: 'beat', text: 'Beat', title: 'at the next beat' },
    { at: 'bar', text: 'Bar', title: 'at the next bar' }, { at: 'bars2', text: '2 bars', title: 'at every second bar' },
  ];
  return (
    <div className="trk-lv-start" role="group" aria-label="When a clip starts">
      <span>Start at</span>
      <div className="trk-lv-seg">{of.map(o => <button key={o.text} className={cx(o.at === now && 'on')} aria-pressed={o.at === now} title={`What is pressed starts or stops ${o.title}`} onClick={() => setPref('quantize', o.at)}>{o.text}</button>)}</div>
      <button className={cx('trk-lv-b wide', goOn && 'on')} aria-pressed={goOn} title={goOn ? 'A scene goes on to the next one by itself when it is over. Press: it goes round until another is started (Ctrl+Space)' : 'A scene goes round until another is started. Press: it goes on to the next one by itself (Ctrl+Space)'} aria-label="Go on to the next scene by itself" onClick={() => setPref('goOn', !goOn)}><Icon name={goOn ? 'stepover' : 'loop'} size={14} /><span className="trk-lv-word">{goOn ? 'Goes on by itself' : 'Scene goes round'}</span></button>
    </div>
  );
}

/** the instrument that is picked, shown at the foot to be shaped as it plays, or folded away for the pads */
function Instrument() {
  const off = useTracker(liveFootOff);
  return <button className={cx('trk-lv-b wide', !off && 'on')} aria-pressed={!off} aria-label="Show the instrument" title={off ? 'Show the instrument that is picked, to shape it while it plays (F7)' : 'Fold the instrument away: more room for the pads (F7)'} onClick={() => foldLiveFoot(!off)}><Icon name="sliders" size={15} /><span className="trk-lv-name">Instrument</span></button>;
}

function Overdub() {
  const on = useTracker(s => s.overdub);
  return <button className={cx('trk-lv-b wide', on && 'rec')} aria-pressed={on} aria-label="Write what I play" title={on ? 'The notes you play are written into the clips that play. Press: they are only heard (F6)' : 'Write the notes you play into the clips that play (F6)'} onClick={() => useTracker.setState({ overdub: !on })}><Icon name="pencil" size={14} /><span className="trk-lv-name">Write<span className="trk-lv-word"> what I play</span></span></button>;
}

/** the set recorded: a red time that runs while it is */
function Record() {
  const on = useTrkNow(n => n.taken >= 0), time = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!on) return;
    let rows = -1;
    const draw = (n = useTrkNow.getState()) => {
      if (n.taken === rows || !time.current) return;
      rows = n.taken;
      const { song } = trk(), beats = Math.max(0, rows) / song.beat, bars = Math.floor(Math.max(0, rows) / song.bar);
      (time.current.firstChild as HTMLElement).textContent = timeText(beats * 60 / bpmAt(song, speedsNow(song, n)));
      (time.current.lastChild as HTMLElement).textContent = `  ${bars} ${bars === 1 ? 'bar' : 'bars'}`;
    };
    draw();
    return useTrkNow.subscribe(draw);
  }, [on]);
  return (
    <button className={cx('trk-lv-rec', on && 'on')} aria-pressed={on} aria-label={on ? 'Stop recording the set' : 'Record the set'} title={on ? 'The set is recorded. Press to end it, the music goes on (F4)' : 'Record the set: its sound as it is heard, and the clips and notes you play, to make scenes of them afterwards (F4)'} onClick={() => recordSet(!on)}>
      <i aria-hidden="true" />{on ? <span ref={time} className="trk-lv-time"><span>0:00</span><span className="trk-lv-word" /></span> : <span>Record<span className="trk-lv-word"> the set</span></span>}
    </button>
  );
}
