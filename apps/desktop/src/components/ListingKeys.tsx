/**
 * The listing's keys (spec 10, Listningens tangenter): the list the banner over the listing had in full, in a box under
 * its Keys button (or in the listing's top right corner, with ? or the command, when the banner is hidden), so that the
 * banner is one line.
 * A click outside, the button again or Esc closes it; Esc gives the keys back to the listing without its Back.
 */
import { Fragment, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';

/** the keys of the listing in groups: a key or keys and what they do (the keys App's listing keys and commands have).
 *  The box has two columns, the first two groups in the first */
const KEYS: [string, [string[], string][]][] = [
  ['Names and comments', [
    [['N'], 'rename the line\'s label'],
    [['Shift+N'], 'rename the label it uses'],
    [[';'], 'comment at the end of the line'],
    [['/', '*'], 'comment line or block above'],
    [['Shift+Enter'], 'empty line'],
    [['B'], 'bookmark'],
  ]],
  ['Moving and looking', [
    [['G'], 'go to, or select a range'],
    [['Ctrl+F', 'F3'], 'find, find next'],
    [['Ctrl+↓', 'Ctrl+↑'], 'next / previous block'],
    [['X'], 'cross-references'],
    [['F'], 'fold'],
    [['Backspace'], 'back'],
    [['Shift+click'], 'select (or drag)'],
    [['Ctrl'], 'held over a line: its block as bytes or as code'],
    [['V'], 'bytes as text'],
  ]],
  ['Blocks', [
    [['C', 'D', 'W', 'T'], 'mark as code, bytes, words, text'],
    [['U'], 'back to what the analysis says'],
    [['E'], 'entry point'],
    [['S'], 'split the block at the cursor'],
    [['J', 'Shift+J'], 'join with the next / previous block'],
    [['M'], 'merge a range into one block'],
    [['L'], 'block size'],
    [['P'], 'patch with new code'],
    [['R'], 'relocated: runs elsewhere'],
    [['O'], 'shown at another address'],
  ]],
  ['Running', [
    [['F7'], 'verify'],
    [['F5'], 'build & run'],
    [['Ctrl+F5'], 'debug in Mimir'],
    [['Ctrl+Shift+P'], 'every command'],
  ]],
];

/** where the box is (its top and right edge on screen), null while it is closed */
export const useListingKeys = create<{ at: { top: number; right: number } | null; toggle: (under?: Element | null) => void; close: () => void }>((set, get) => ({
  at: null,
  toggle: under => {
    if (get().at) { set({ at: null }); return; }
    const r = (under ?? document.querySelector('.listing'))?.getBoundingClientRect();
    set({ at: r ? { top: (under ? r.bottom : r.top) + 4, right: Math.max(4, window.innerWidth - r.right + (under ? 0 : 6)) } : { top: 120, right: 40 } });
  },
  close: () => set({ at: null }),
}));

export function ListingKeysBox({ focusList }: { focusList: () => void }) {
  const { at, close } = useListingKeys();
  const box = useRef<HTMLDivElement>(null);
  const focus = useRef(focusList); focus.current = focusList;
  useEffect(() => {
    if (!at) return;
    // (the button that opened it closes it with its own click)
    const out = (e: MouseEvent) => { const t = e.target as Element; if (!box.current?.contains(t) && !t.closest?.('.welcome-keys-btn')) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); focus.current(); } };
    document.addEventListener('mousedown', out);
    window.addEventListener('keydown', esc, true);
    box.current?.focus();
    return () => { document.removeEventListener('mousedown', out); window.removeEventListener('keydown', esc, true); };
  }, [at, close]);
  // (closed with the Listing tab, so that it does not come back with it)
  useEffect(() => () => useListingKeys.getState().close(), []);
  if (!at) return null;
  return createPortal(
    <div ref={box} className="c64s-views listing-keys" role="dialog" aria-label="Keys in the listing" tabIndex={-1} style={{ top: at.top, right: at.right, maxHeight: `calc(100vh - ${at.top + 8}px)` }}>
      <div className="listing-keys-cols">
        {[KEYS.slice(0, 2), KEYS.slice(2)].map((col, i) => <div key={i}>
          {col.map(([group, keys]) => <Fragment key={group}>
            <div className="c64s-views-head" role="presentation">{group}</div>
            <div className="listing-keys-grid">
              {keys.map(([ks, what]) => <Fragment key={what}><span className="listing-keys-k">{ks.map(k => <kbd key={k}>{k}</kbd>)}</span><span>{what}</span></Fragment>)}
            </div>
          </Fragment>)}
        </div>)}
      </div>
      <div className="listing-keys-foot">Right-click a line for more, <kbd>?</kbd> shows this again.</div>
    </div>,
    document.body,
  );
}
