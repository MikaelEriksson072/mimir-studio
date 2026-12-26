/* SidTracker (spec 10.10): the tab where SID songs are written and played live. At the top the bar (play, the song's
 * file, which of the three views is shown); under it, in Edit, the arrangement, the patterns and the instruments, in the
 * piano roll a voice's notes in the patterns' place, and in Live the same scenes as clips to start by hand; at the foot
 * the instrument that is picked, drawn with handles, in all three: a sound is changed while the song plays. The song and
 * what plays it are not the tab's: they go on while another tab is shown (store/tracker.ts, lib/tracker-audio.ts). */
import React, { useEffect, useRef } from 'react';
import { newSong } from '@mimir/core';
import { loadKept, setPref, stopSong, useTracker, useTrkNow } from '../../store/tracker';
import type { MenuItem, ToastKind } from '../../lib/types';
import { backToKeys, trkUi } from '../../lib/tracker-ui';
import { atWork } from '../../lib/tracker-clips';
import { footOff } from '../../lib/tracker-perform';
import { tabKeys, tabLevels, useTabSound } from '../../lib/tab-keys';
import { trackerKey, trackerKeyOutside, trackerKeyUp, trackerSeen } from '../../lib/tracker-keys';
import { saveAside } from '../../lib/tracker-files';
import { Splitter } from '../Splitter';
import { PatternPicker, TrkArrange } from './TrkArrange';
import { TrkBar } from './TrkBar';
import { TrkDesigner } from './TrkDesigner';
import { TrkInstruments } from './TrkInstruments';
import { TrkLive } from './TrkLive';
import { CommandPicker, TrkPattern } from './TrkPattern';
import { TrkPiano } from './TrkPiano';
import { TrkRoll } from './TrkRoll';
import { TrkSampleEditor } from './TrkSampleEditor';

const FOOT = 300, FOOT_MIN = 150;

/** what the tab shows of it while another one is open: that it plays, and how to stop it (components/TabSound.tsx) */
useTrkNow.subscribe((n, was) => { tabLevels.now = n.levels; const on = atWork(n); if (on !== atWork(was)) useTabSound.setState({ stop: on ? stopSong : null }); });

export function SidTracker({ toast, onMenu }: { toast: (msg: string, kind?: ToastKind) => void; onMenu: (x: number, y: number, items: MenuItem[]) => void }) {
  trkUi.toast = toast; trkUi.menu = onMenu;
  const view = useTracker(s => s.view), shows = useTracker(s => s.shows), ready = useTracker(s => s.ready), problem = useTracker(s => s.problem), aside = useTracker(s => s.aside), foot = useTracker(s => s.sizes.foot ?? FOOT);
  const off = useTracker(footOff), folded = useTracker(s => !!s.sizes.insFolded);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { void loadKept(newSong); }, []);
  useEffect(() => { if (ready) root.current?.focus({ preventScroll: true }); }, [ready, view]);
  // (a key let go is heard wherever the focus has gone meanwhile)
  useEffect(() => { trackerSeen(true); window.addEventListener('keyup', trackerKeyUp); return () => { trackerSeen(false); window.removeEventListener('keyup', trackerKeyUp); }; }, []);
  // (and one pressed outside the tracker is its own too: App.tsx asks here)
  useEffect(() => { if (!ready) return; tabKeys.take = trackerKeyOutside; return () => { tabKeys.take = null; }; }, [ready]);
  // the app's messages stand over the foot of the instrument list while the tab is shown, not over the keys, the
  // designer or the pads: tracker.css has the rule, this is where the list is
  useEffect(() => {
    const list = root.current?.querySelector('.trk-ins'), html = document.documentElement;
    if (!list) return;
    const place = () => {
      const r = list.getBoundingClientRect();
      html.style.setProperty('--trk-msg-b', `${Math.round(window.innerHeight - r.bottom + 8)}px`); html.style.setProperty('--trk-msg-r', `${Math.round(window.innerWidth - r.right + 8)}px`); html.style.setProperty('--trk-msg-w', `${Math.round(Math.max(220, r.width - 16))}px`);
    };
    const seen = new ResizeObserver(place); seen.observe(list); seen.observe(document.body);
    html.classList.add('trk-shown');
    return () => { seen.disconnect(); html.classList.remove('trk-shown'); };
    // (folded it is another element)
  }, [ready, folded]);
  const size = (d: number) => { const s = useTracker.getState().sizes, max = (root.current?.clientHeight ?? 900) - 220; setPref('sizes', { ...s, foot: Math.max(FOOT_MIN, Math.min(max, (s.foot ?? FOOT) - d)) }); };
  if (!ready) return <div className="trk" />;
  return (
    <div className="trk" ref={root} tabIndex={-1} aria-label="SidTracker" role="region" onKeyDown={trackerKey}
      onBlur={e => { if (!e.relatedTarget && (e.target as HTMLElement).matches('input, textarea, select')) backToKeys(); }}
      onPointerUp={e => { const t = e.target as HTMLElement; if (!t.closest('input:not([type=range]), select, textarea') && !root.current?.contains(document.activeElement?.closest('input:not([type=range]), select, textarea') ?? null)) root.current?.focus({ preventScroll: true }); }}>
      <TrkBar />
      {problem && <p className="trk-problem" role="alert">{problem}<button className="btn small" onClick={() => useTracker.setState({ problem: null })}>OK</button></p>}
      {aside.length > 0 && <p className="trk-problem" role="alert">{`${aside[0].name ?? 'A song'} from an earlier time, not saved in a file, could not be opened: ${aside[0].why}. It is put aside: save it as a file so that it is not lost`}<button className="btn small" onClick={() => void saveAside()}>Save it as a file…</button></p>}
      <div className="trk-body">
        {view === 'live' ? <TrkLive /> : <><TrkArrange />{view === 'roll' ? <TrkRoll /> : <TrkPattern />}</>}
        <TrkInstruments />
      </div>
      {!off && <Splitter dir="h" className="trk-split" label="The height of the instrument" title="Drag: the height of the instrument (double-click: as it was)" onDrag={size} onReset={() => setPref('sizes', { ...useTracker.getState().sizes, foot: FOOT })} />}
      {!off && <div className="trk-foot" style={{ height: foot }}>{shows === 'sample' ? <TrkSampleEditor /> : <TrkDesigner />}</div>}
      <TrkPiano />
      {view !== 'live' && <><PatternPicker /><CommandPicker /></>}
    </div>
  );
}
