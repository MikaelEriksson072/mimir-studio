/* The window that says what a MIDI device does in SidTracker (spec 10.10), in two parts: its wheels and knobs, set by hand
 * (TrkTurns.tsx), and its pads and keys, which are taught. For these the pads of the song are there as the live view has
 * them, and beside them the mutes and the rest: one is clicked, and then the control on the device is pressed; the next
 * pad is picked by itself, so that a whole row is taught by pressing them in turn. The pairs are listed beside, and each
 * can be taken away. */
import React, { useEffect, useMemo, useRef } from 'react';
import { trkChannels } from '@mimir/core';
import { useTracker } from '../../store/tracker';
import { controlName, controlWords, doneBy, HOLDS, isTurned, listedPairs, thingName } from '../../lib/tracker-learn';
import { learn, learning, useLearn, type LearnPart } from '../../lib/tracker-midi';
import { setPairs, turnsAtFirst } from '../../lib/tracker-turns';
import { trkColour } from '../../lib/tracker-ui';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { TrkDialog } from './TrkDialog';
import { TrkTurns } from './TrkTurns';

/** the button that opens it, beside MIDI on the piano; there when that is on, also before a device is connected */
export function Learn() {
  const on = useTracker(s => s.midi), open = useLearn(s => s.open);
  useEffect(() => () => { if (useLearn.getState().open) learning(false); }, []);
  if (!on && !open) return null;
  return <>
    {on && <button className="trk-pno-learn" title="What the pitch wheel, the other wheels and knobs, and the pads and keys of your MIDI device do" onClick={() => learning(true)}>Controls…</button>}
    {open && <Controls />}
  </>;
}
const PARTS: readonly { part: LearnPart; name: string }[] = [{ part: 'turn', name: 'Wheels and knobs' }, { part: 'press', name: 'Pads and keys' }];
function Controls() {
  const part = useLearn(s => s.part), pressed = useTracker(s => s.pairs.some(p => !isTurned(p.does) && p.does !== 'none'));
  // (no press in it is the tracker's behind it, which takes the keys then)
  return (
    <div className="trk-dialogs" onPointerUp={e => e.stopPropagation()}>
      <TrkDialog title="MIDI controls" className="trk-learn" onClose={() => learning(false)}>
        <div className="modal-body">
          <div className="trk-seg trk-learn-parts" role="group" aria-label="What is set">{PARTS.map(p => <button key={p.part} className={cx(part === p.part && 'on')} aria-pressed={part === p.part} onClick={() => learning(true, p.part)}>{p.name}</button>)}</div>
          {part === 'turn' ? <TrkTurns /> : <Teach />}
        </div>
        <div className="modal-foot">
          {part === 'turn' ? <button className="btn" title="The pitch wheel bends two semitones, the modulation wheel sweeps the filter, and no knob does anything" onClick={turnsAtFirst}>Reset</button>
            : pressed && <button className="btn" title="Every pad and key plays or does what it did before" onClick={() => setPairs(useTracker.getState().pairs.filter(p => isTurned(p.does) || p.does === 'none'))}>Take all away</button>}
          <span className="grow" /><button className="btn primary" onClick={() => learning(false)}>Done</button>
        </div>
      </TrkDialog>
    </div>
  );
}

/** one thing that can be taught: its name, and the control that does it */
function Thing({ does, name, channels, colour, className }: { does: string; name: string; channels: number; colour?: string; className?: string }) {
  const by = useTracker(s => doneBy(s.pairs, does)), picked = useLearn(s => s.thing === does), all = thingName(does, channels);
  return (
    <button className={cx('trk-learn-b', by && 'has', picked && 'picked', className)} style={colour ? { '--c': colour } as React.CSSProperties : undefined} aria-pressed={picked} aria-label={`${all}: ${by ? controlName(by) : 'nothing does it'}`}
      title={`${all}: ${by ? `done by ${controlWords(by)}` : 'no control does it yet'}`} onClick={() => learn(picked ? null : does)}>
      {name && <span>{name}</span>}<b>{picked ? '…' : by ? controlName(by) : ''}</b>
    </button>
  );
}

function Teach() {
  const channels = useTracker(s => trkChannels(s.song)), scenes = useTracker(s => s.song.scenes), all = useTracker(s => s.pairs), pairs = useMemo(() => listedPairs(all), [all]), { thing, used, count, says } = useLearn();
  const list = useRef<HTMLUListElement>(null), chs = Array.from({ length: channels }, (_, ch) => ch), one = (does: string, name: string) => <Thing key={does} does={does} name={name} channels={channels} />;
  // (the control that was used lights where it is listed)
  useEffect(() => { const el = count ? [...list.current?.children ?? []].find(x => (x as HTMLElement).dataset.on === used) : null; el?.scrollIntoView({ block: 'nearest' }); el?.animate([{ background: 'var(--sel)' }, { background: 'transparent' }], 700); }, [count, used, pairs]);
  useEffect(() => { document.querySelector('.trk-learn .picked')?.scrollIntoView({ block: 'nearest' }); }, [thing]);
  return (
    <>
      <p className={cx('trk-learn-say', thing && 'on')} role="status">
        {thing ? <><b>{thingName(thing, channels)}:</b> press a pad, a key or a button on the device</> : 'Click a thing here, then press the pad, the key or the button that is to do it'}
        {says && <small>{says}</small>}
      </p>
      <div className="trk-learn-main">
        <div className="trk-learn-things">
          <div className="trk-learn-pads" role="group" aria-label="Mute" style={{ '--n': channels } as React.CSSProperties}><span className="trk-learn-row">Mute</span>{chs.map(ch => <Thing key={ch} does={`mute:${ch}`} name={ch === channels - 1 ? 'S' : String(ch + 1)} channels={channels} colour={trkColour(ch, channels)} />)}</div>
          <div className="trk-learn-pads all" role="group" aria-label="Pads and scenes" style={{ '--n': channels } as React.CSSProperties}>
            {scenes.map((s, i) => <React.Fragment key={i}><Thing does={`scene:${i}`} name={s.name || `Scene ${i + 1}`} channels={channels} className="scene" />{chs.map(ch => <Thing key={ch} does={`pad:${ch}:${i}`} name="" channels={channels} colour={trkColour(ch, channels)} />)}</React.Fragment>)}
          </div>
          <div className="trk-learn-more">{one('play', 'Play')}{one('stop', 'Stop all')}{one('tap', 'Tap tempo')}{one('record', 'Record')}{HOLDS.map(n => one(`hold:${n}`, `Hold ${n}`))}</div>
        </div>
        <div className="trk-learn-list">
          <h3>What is taught{pairs.length ? ` (${pairs.length})` : ''}</h3>
          {pairs.length ? <ul ref={list}>{pairs.map(p => (
            <li key={p.on} data-on={p.on} title={`${thingName(p.does, channels)}: ${controlWords(p.on)}`}>
              <b>{controlName(p.on)}</b><span>{thingName(p.does, channels)}</span>
              <button className="icon-btn" aria-label={`Take away ${controlName(p.on)}: ${thingName(p.does, channels)}`} title="Take this pair away" onClick={() => setPairs(all.filter(x => x !== p))}><Icon name="x" size={12} /></button>
            </li>))}</ul>
            : <p className="muted">Nothing yet. A control that is taught does that alone: a pad plays no note then. The rest of the device plays as before.</p>}
        </div>
      </div>
    </>
  );
}
