/* What the pads and knobs of a MIDI device do in SidTracker, taught (spec 10.10): the pads of the song as the live view
 * has them, and beside them the mutes, the filter and the rest. One is clicked, and then the control on the device is
 * pressed or turned; the next pad is picked by itself, so that a whole row is taught by pressing them in turn. The pairs
 * are listed beside, and each can be taken away. */
import React, { useEffect, useRef } from 'react';
import { trkChannels } from '@mimir/core';
import { useTracker } from '../../store/tracker';
import { controlName, controlWords, doneBy, HOLDS, isKnob, listedPairs, thingName } from '../../lib/tracker-learn';
import { learn, learning, setPairs, useLearn, useMidi } from '../../lib/tracker-midi';
import { trkColour } from '../../lib/tracker-ui';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { TrkDialog } from './TrkDialog';

/** the button that opens it, beside MIDI on the piano; there when a MIDI device is */
export function Learn() {
  const on = useMidi(s => s.state === 'on'), open = useLearn(s => s.open);
  useEffect(() => () => { if (useLearn.getState().open) learning(false); }, []);
  if (!on && !open) return null;
  return <>
    <button className="trk-pno-learn" title="Teach the pads and knobs of your MIDI device to start clips, mute channels and move the filter" onClick={() => learning(true)}>Learn…</button>
    {open && <Teach />}
  </>;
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
  const channels = useTracker(s => trkChannels(s.song)), scenes = useTracker(s => s.song.scenes), pairs = useTracker(s => s.pairs), { thing, used, count, says } = useLearn();
  const list = useRef<HTMLUListElement>(null), chs = Array.from({ length: channels }, (_, ch) => ch), one = (does: string, name: string) => <Thing key={does} does={does} name={name} channels={channels} />;
  // (the control that was used lights where it is listed)
  useEffect(() => { const el = count ? [...list.current?.children ?? []].find(x => (x as HTMLElement).dataset.on === used) : null; el?.scrollIntoView({ block: 'nearest' }); el?.animate([{ background: 'var(--sel)' }, { background: 'transparent' }], 700); }, [count, used, pairs]);
  useEffect(() => { document.querySelector('.trk-learn .picked')?.scrollIntoView({ block: 'nearest' }); }, [thing]);
  return (
    <div className="trk-dialogs">
      <TrkDialog title="Teach your MIDI device" className="trk-learn" onClose={() => learning(false)}>
        <div className="modal-body">
          <p className={cx('trk-learn-say', thing && 'on')} role="status">
            {thing ? <><b>{thingName(thing, channels)}:</b> {isKnob(thing) ? 'turn a knob or move a slider on the device' : 'press a pad, a key or a button on the device'}</> : 'Click a thing here, then press or turn the control that is to do it'}
            {says && <small>{says}</small>}
          </p>
          <div className="trk-learn-main">
            <div className="trk-learn-things">
              <div className="trk-learn-pads" role="group" aria-label="Mute" style={{ '--n': channels } as React.CSSProperties}><span className="trk-learn-row">Mute</span>{chs.map(ch => <Thing key={ch} does={`mute:${ch}`} name={ch === channels - 1 ? 'S' : String(ch + 1)} channels={channels} colour={trkColour(ch, channels)} />)}</div>
              <div className="trk-learn-pads all" role="group" aria-label="Pads and scenes" style={{ '--n': channels } as React.CSSProperties}>
                {scenes.map((s, i) => <React.Fragment key={i}><Thing does={`scene:${i}`} name={s.name || `Scene ${i + 1}`} channels={channels} className="scene" />{chs.map(ch => <Thing key={ch} does={`pad:${ch}:${i}`} name="" channels={channels} colour={trkColour(ch, channels)} />)}</React.Fragment>)}
              </div>
              <div className="trk-learn-more">{one('stop', 'Stop all')}{one('record', 'Record')}{one('cutoff', 'Cutoff')}{one('resonance', 'Resonance')}{HOLDS.map(n => one(`hold:${n}`, `Hold ${n}`))}</div>
            </div>
            <div className="trk-learn-list">
              <h3>What is taught{pairs.length ? ` (${pairs.length})` : ''}</h3>
              {pairs.length ? <ul ref={list}>{listedPairs(pairs).map(p => (
                <li key={p.on} data-on={p.on} title={`${thingName(p.does, channels)}: ${controlWords(p.on)}`}>
                  <b>{controlName(p.on)}</b><span>{thingName(p.does, channels)}</span>
                  <button className="icon-btn" aria-label={`Take away ${controlName(p.on)}: ${thingName(p.does, channels)}`} title="Take this pair away" onClick={() => setPairs(pairs.filter(x => x !== p))}><Icon name="x" size={12} /></button>
                </li>))}</ul>
                : <p className="muted">Nothing yet. A control that is taught does that alone: a pad plays no note then. The rest of the device plays as before.</p>}
            </div>
          </div>
        </div>
        <div className="modal-foot">{pairs.length > 0 && <button className="btn" title="Every control plays or does what it did before" onClick={() => setPairs([])}>Take all away</button>}<span className="grow" /><button className="btn primary" onClick={() => learning(false)}>Done</button></div>
      </TrkDialog>
    </div>
  );
}
