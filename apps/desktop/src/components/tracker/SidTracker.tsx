/* SidTracker (spec 10.10): the tab where SID songs are written and played live. At the top the bar (play, the song's
 * file, which of the three views is shown); under it, in Edit, the arrangement, the patterns and the instruments, in the
 * piano roll a voice's notes in the patterns' place, and in Live the same scenes as clips to start by hand; at the foot
 * the instrument that is picked, drawn with handles, in all three: a sound is changed while the song plays. The list of
 * instruments is at the right, or at the left beside the scenes. MCP in the bar puts the AI client's terminal at the far
 * right, beside all of it (TrkMcp.tsx). The song and what plays it are not the tab's: they go on
 * while another tab is shown (store/tracker.ts, lib/tracker-audio.ts). */
import React, { useEffect, useRef } from 'react';
import { newSong } from '@mimir/core';
import { loadKept, setPref, stopSong, useTracker, useTrkNow } from '../../store/tracker';
import type { ContextMenuState, ToastKind } from '../../lib/types';
import { backToKeys, giveKeys, soundsHaveKeys, trkUi, watchParts } from '../../lib/tracker-ui';
import { atWork } from '../../lib/tracker-clips';
import { footOff, insLeft, useInsOff } from '../../lib/tracker-perform';
import { tabKeys, tabLevels, useTabSound } from '../../lib/tab-keys';
import { useTrkMcp } from '../../lib/tracker-mcp';
import { trackerKey, trackerKeyOutside, trackerKeyUp, trackerSeen } from '../../lib/tracker-keys';
import { saveAside } from '../../lib/tracker-files';
import { cx } from '../../lib/util';
import { Splitter } from '../Splitter';
import { PatternPicker, TrkArrange } from './TrkArrange';
import { TrkBar } from './TrkBar';
import { TrkDesigner } from './TrkDesigner';
import { TrkInstruments } from './TrkInstruments';
import { TrkLive } from './TrkLive';
import { CommandPicker, TrkPattern } from './TrkPattern';
import { TrkMcp } from './TrkMcp';
import { TrkPiano } from './TrkPiano';
import { TrkRoll } from './TrkRoll';
import { TrkSampleEditor } from './TrkSampleEditor';

const FOOT = 300, FOOT_MIN = 150;

/** what the tab shows of it while another one is open: that it plays, and how to stop it (components/TabSound.tsx) */
useTrkNow.subscribe((n, was) => { tabLevels.now = n.levels; const on = atWork(n); if (on !== atWork(was)) useTabSound.setState({ stop: on ? stopSong : null }); });

/** Tab goes to the instruments where they stand at the left: tracker.css says so (reading-flow), but the browser forgets it
 *  each time something in one of the parts has moved, as the cursor and the row that is played do. It is told anew. */
const tabOrder = (e: React.KeyboardEvent<HTMLElement>): void => {
  const body = e.key === 'Tab' ? e.currentTarget.querySelector<HTMLElement>('.trk-ins-left') : null;
  if (body) { body.style.setProperty('reading-flow', 'normal'); body.getBoundingClientRect(); body.style.removeProperty('reading-flow'); }
};

/** `mcp`: the terminal with the AI client, drawn by the window that knows its settings (none in a browser); `menu`: the
 *  window's menu that is open, by what opened it */
export function SidTracker({ toast, onMenu, menu, mcp, onProject }: { /** asks for a project made of the song */ onProject?: () => void; toast: (msg: string, kind?: ToastKind) => void; onMenu: (menu: ContextMenuState | null) => void; menu: string | null; mcp?: () => React.ReactNode }) {
  trkUi.toast = toast; trkUi.menu = (x, y, items, of) => onMenu({ x, y, items, ...of }); trkUi.noMenu = () => onMenu(null); trkUi.project = onProject;
  const view = useTracker(s => s.view), shows = useTracker(s => s.shows), ready = useTracker(s => s.ready), problem = useTracker(s => s.problem), aside = useTracker(s => s.aside), foot = useTracker(s => s.sizes.foot ?? FOOT);
  const off = useTracker(footOff), folded = useInsOff(), left = useTracker(insLeft);
  const root = useRef<HTMLDivElement>(null), beside = useTrkMcp(s => s.on) && !!mcp;
  useEffect(() => { void loadKept(newSong); }, []);
  // (not from the MCP terminal, where one may be typing as the client changes the view)
  useEffect(() => { if (ready && !document.activeElement?.closest('.mcp-term-host')) giveKeys(); }, [ready, view]);
  // (a key let go is heard wherever the focus has gone meanwhile)
  useEffect(() => { trackerSeen(true); window.addEventListener('keyup', trackerKeyUp); return () => { trackerSeen(false); window.removeEventListener('keyup', trackerKeyUp); }; }, []);
  // (and one pressed outside the tracker is its own too: App.tsx asks here)
  useEffect(() => { if (!ready) return; tabKeys.take = trackerKeyOutside; return () => { tabKeys.take = null; }; }, [ready]);
  // the app's messages stand over the foot of the instrument list while the tab is shown, not over the keys, the
  // designer or the pads: tracker.css has the rule, this is where the list is. (Folded or narrow at the left it has no
  // room for them, and beside it is what is said of the cursor's row or of the marked notes: they stand at the right
  // then. Live has its largest buttons there, and beside the list the words about the keys: a line over those.)
  useEffect(() => {
    const list = root.current?.querySelector('.trk-ins'), html = document.documentElement;
    if (!list) return;
    const place = () => {
      const r = list.getBoundingClientRect(), all = list.parentElement!.getBoundingClientRect(), wide = Math.round(r.width) - 16, room = wide >= 220, there = left && (room || view === 'live');
      html.classList.toggle('trk-msg-left', there);
      html.style.setProperty('--trk-msg-b', `${Math.round(window.innerHeight - r.bottom + 8)}px`); html.style.setProperty('--trk-msg-x', `${Math.round((there ? r.left : window.innerWidth - all.right) + 8)}px`); html.style.setProperty('--trk-msg-w', `${room ? wide : there ? 640 : 220}px`);
    };
    const end = watchParts(place);
    html.classList.add('trk-shown');
    return () => { end(); html.classList.remove('trk-shown', 'trk-msg-left'); };
    // (folded it is another element, and in another view another one stands beside it)
  }, [ready, folded, left, view]);
  const size = (d: number) => { const s = useTracker.getState().sizes, max = (root.current?.clientHeight ?? 900) - 220; setPref('sizes', { ...s, foot: Math.max(FOOT_MIN, Math.min(max, (s.foot ?? FOOT) - d)) }); };
  if (!ready) return <div className="trk" />;
  return (
    <div className="trk" ref={root} tabIndex={-1} aria-label="SidTracker" role="region" onKeyDownCapture={tabOrder} onKeyDown={trackerKey}
      onBlur={e => { if (!e.relatedTarget && (e.target as HTMLElement).matches('input, textarea, select')) backToKeys(); }}
      onPointerUp={e => { const t = e.target as HTMLElement; if (!t.closest('input:not([type=range]), select, textarea') && !root.current?.contains(document.activeElement?.closest('input:not([type=range]), select, textarea') ?? null)) { if (t.closest('.trk-ins-row')) soundsHaveKeys(false); giveKeys(); } }}>
      <TrkBar mcp={!!mcp} menu={menu} />
      {problem && <p className="trk-problem" role="alert">{problem}<button className="btn small" onClick={() => useTracker.setState({ problem: null })}>OK</button></p>}
      {aside.length > 0 && <p className="trk-problem" role="alert">{`${aside[0].name ?? 'A song'} from an earlier time, not saved in a file, could not be opened: ${aside[0].why}. It is put aside: save it as a file so that it is not lost`}<button className="btn small" onClick={() => void saveAside()}>Save it as a file…</button></p>}
      <div className="trk-main">
        <div className="trk-col">
          <div className={cx('trk-body', left && 'trk-ins-left')}>
            {view === 'live' ? <TrkLive /> : <><TrkArrange />{view === 'roll' ? <TrkRoll /> : <TrkPattern />}</>}
            <TrkInstruments />
          </div>
          {!off && <Splitter dir="h" className="trk-split" label="The height of the instrument" title="Drag: the height of the instrument (double-click: as it was)" onDrag={size} onReset={() => setPref('sizes', { ...useTracker.getState().sizes, foot: FOOT })} />}
          {!off && <div className="trk-foot" style={{ height: foot }}>{shows === 'sample' ? <TrkSampleEditor /> : <TrkDesigner />}</div>}
          <TrkPiano />
        </div>
        {beside && <TrkMcp>{mcp()}</TrkMcp>}
      </div>
      <PatternPicker />
      {view !== 'live' && <CommandPicker />}
    </div>
  );
}
