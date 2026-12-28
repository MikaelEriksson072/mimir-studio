/* SidTracker's shortcuts in the panel at the right, where the other tabs have the inspector (spec 10.10, Genvägarna):
 * the keys of the view that is shown, and a click on one presses it. The user: "I sidtracker läget används inte
 * sidopanelen inspector. Tänkte att vi kunde ha lite short cuts tillhörande sidtracker." */
import React, { useEffect } from 'react';
import { trkChannels } from '@mimir/core';
import { useTracker } from '../../store/tracker';
import { arrangeOff, foldArrange } from '../../lib/tracker-perform';
import { comboOf, shortcutsOf, type Press, type Shortcut } from '../../lib/tracker-shortcuts';

const NAMES = { edit: 'Edit', roll: 'the piano roll', live: 'Live' } as const;

/** The key pressed in `el`, as the keyboard does it, so that all that listens for the key hears it. The focus goes there
 *  first: a field that is typed in is left, and keeps what was typed. */
function pressIn(el: HTMLElement | null, p: Press): void {
  if (!el) return;
  el.focus({ preventScroll: true });
  const what: KeyboardEventInit = { key: p.key, code: p.code ?? '', ctrlKey: !!p.ctrl, shiftKey: !!p.shift, altKey: !!p.alt, bubbles: true, cancelable: true };
  el.dispatchEvent(new KeyboardEvent('keydown', what));
  el.dispatchEvent(new KeyboardEvent('keyup', what));
}
function press(s: Shortcut, p: Press): void {
  if (s.on !== 'scenes') { pressIn(document.querySelector<HTMLElement>('.trk'), p); return; }
  // (folded away there is no list to press the key in: it is unfolded first)
  const list = () => document.querySelector<HTMLElement>('.trk-ar-list');
  if (!list() && arrangeOff(useTracker.getState())) { foldArrange(false); requestAnimationFrame(() => requestAnimationFrame(() => pressIn(list(), p))); return; }
  pressIn(list(), p);
}

/** `over`: the panel lies over the song, opened from its strip, and Esc folds it in (`onClose`) */
export function TrkShortcuts({ over, onClose, onManual }: { over: boolean; onClose: () => void; onManual: () => void }) {
  const view = useTracker(s => s.view), channels = useTracker(s => trkChannels(s.song)), ready = useTracker(s => s.ready);
  useEffect(() => {
    if (!over) return;
    // (before the tracker, whose Esc it is otherwise; a box with the keys closes first)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !e.isTrusted || document.querySelector('[aria-modal=true], [role=menu]') || document.activeElement?.closest('[role=dialog], .mcp-term-host')) return;
      e.preventDefault(); e.stopPropagation(); onClose();
    };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [over, onClose]);
  if (!ready) return null;
  // (a press here leaves the focus where it is until the key is pressed)
  return (
    <div className="trk-keys" onMouseDown={e => { if ((e.target as HTMLElement).closest('button')) e.preventDefault(); }}>
      <p className="trk-keys-say">The keys in {NAMES[view]}. Click a key to press it.</p>
      {shortcutsOf(view, channels).map(g => (
        <section key={g.title} aria-label={g.title}>
          <h3>{g.title}</h3>
          {g.note && <p>{g.note}</p>}
          <ul>{g.keys.map(s => (
            <li key={s.what}>
              <span>{s.what}</span>
              <span className="trk-keys-caps">
                {s.with && <kbd className="with">{s.with}</kbd>}
                {s.caps.map(c => (c.press
                  ? <button key={c.label} title={`Press ${comboOf(s, c)}`} aria-label={`${comboOf(s, c)}: ${s.what}`} onClick={() => press(s, c.press!)}><kbd>{c.label}</kbd></button>
                  : <kbd key={c.label}>{c.label}</kbd>))}
              </span>
            </li>
          ))}</ul>
        </section>
      ))}
      <button className="linkish trk-keys-all" onClick={onManual}>Every key, in the manual</button>
    </div>
  );
}
