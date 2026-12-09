// The debugger's two directions (spec 10.7, Framåt och bakåt): its row of buttons shows the steps forwards in time
// (Continue, Step, Over, Out) or the steps backwards (Run back, Back, Back over, Back out), one set at a time, each in
// a colour of its own. The keys are the same in both: Ctrl+Enter, F8, F6 and Shift+F6 go on in the direction picked,
// and with Alt held they go backwards, the row showing the steps back while Alt is held. A click on the switch at the
// start of the row picks the direction until it is picked again (or a new run starts, forwards).
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import type { SourceDebugKey } from '../lib/sourcedebug';

/** the direction picked with the switch (the re-assembler's debugger and the Assembler's share it): backwards or not */
export const useDebugDir = create<{ back: boolean; setBack: (back: boolean) => void }>(set => ({
  back: false,
  setBack: back => set({ back }),
}));

/** the direction a key of the debugger goes in: backwards with Alt held, or with the switch on Backward */
export const keyGoesBack = (e: { altKey: boolean }): boolean => e.altKey || useDebugDir.getState().back;

/** a step's key with Backward picked: the step back it is then (Continue's is Run back's; the others are as they are) */
export const backOf = (k: SourceDebugKey): SourceDebugKey => (k === 'step' ? 'back' : k === 'over' ? 'backOver' : k === 'out' ? 'backOut' : k === 'cont' ? 'runBack' : k);

/** a backward step's keys, for its tooltip: its own on Backward, and with Alt on Forward */
export const backKey = (key: string): string => `${key} on Backward, ${key.startsWith('Ctrl+') ? `Ctrl+Alt+${key.slice(5)}` : `Alt+${key}`} on Forward`;

/** a button of the direction not shown (and Continue's or Pause's while the other is): in its place, as wide as it
 * is, so that the row does not move as the direction changes; unseen, and out of the tab order */
export const unseen = (hidden: boolean) => (hidden ? { 'aria-hidden': true as const, tabIndex: -1 } : {});

/** Alt is held (`on`: the row has a backward direction; else false). The key's own Alt, not AltGr's (Ctrl+Alt on
 * Windows, which types $ @ { } on a Swedish keyboard). Alt alone is the debugger's while it is on: Electron's window
 * would show its menu bar as it is let go. Alt typed on the C64's screen is its C= key, and the row stays as it is */
export function useAltHeld(on: boolean): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!on) { setHeld(false); return; }
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Alt') { e.preventDefault(); setHeld(true); }
      else if (!e.altKey) setHeld(false);
    };
    // (let go wherever it is: the C64's screen keeps its keys to itself, the window has them as they are let go)
    const up = (e: KeyboardEvent) => { if (e.key === 'Alt' || !e.altKey) setHeld(false); };
    const mouse = (e: MouseEvent) => { if (!e.altKey) setHeld(false); };
    const off = () => setHeld(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up, true);
    window.addEventListener('mousedown', mouse, true);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('mousedown', mouse, true);
      window.removeEventListener('blur', off);
    };
  }, [on]);
  return held;
}

/** the switch at the start of the debugger's row: Forward or Backward, the one the row shows lit in its colour */
export function DirSwitch({ back, picked, onPick, note }: { back: boolean; picked: boolean; onPick: (back: boolean) => void; note?: string }) {
  const held = back && !picked;
  return (
    <span className={cx('dbg-dir', back && 'back')} role="radiogroup" aria-label="Direction">
      <button type="button" role="radio" aria-checked={!back} aria-label="Forward" className="dbg-dir-fwd" onClick={() => onPick(false)}
        title="Forward: Continue (Ctrl+Enter), Step (F8), Over (F6) and Out (Shift+F6) go on in the run's time. With Alt held the same keys go back, and the row shows the steps back while it is held">
        <Icon name="right" size={13} /></button>
      <button type="button" role="radio" aria-checked={back} aria-label="Backward" className="dbg-dir-back" onClick={() => onPick(true)}
        title={`Backward${held ? ' while Alt is held' : ''}: the same keys go back in the run's time, Run back (Ctrl+Enter), Back (F8), Back over (F6) and Back out (Shift+F6). A click keeps the row on Backward until Forward is clicked; holding Alt has it while Alt is held${note ? `. ${note}` : ''}`}>
        <Icon name="left" size={13} /></button>
    </span>
  );
}
