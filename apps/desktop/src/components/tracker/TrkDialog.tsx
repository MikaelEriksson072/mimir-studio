/* A dialog of SidTracker's files (spec 10.10): the app's own, with the keys kept in it. Its first button has them as it
 * opens (or gets them once it can be pressed), Tab goes round in it, no key of it reaches the tracker behind, where it
 * would play or write a note, and as it closes the tracker has the keys again, or the MCP terminal beside it when that
 * had them. */
import React, { useEffect, useRef, type ReactNode } from 'react';
import { focusTerminal } from '../../lib/terminal';
import { giveKeys } from '../../lib/tracker-ui';
import { Modal } from '../Modal';

const STOPS = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

/** `step`: what the dialog is at; as it changes, keys that are on nothing any more go to the button to press then */
export function TrkDialog({ title, onClose, className, step, children }: { title: string; onClose: () => void; className?: string; step?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), typing = useRef<boolean | null>(null);
  typing.current ??= !!document.activeElement?.closest('.mcp-term-host');
  useEffect(() => {
    const modal = box.current?.querySelector<HTMLElement>('.modal'), a = document.activeElement;
    if (!modal || (a && a !== modal && modal.contains(a) && !a.matches(':disabled'))) return;
    modal.tabIndex = -1;
    (modal.querySelector<HTMLElement>('.btn.primary:not(:disabled)') ?? modal).focus({ preventScroll: true });
  }, [step]);
  // (a question can be over another dialog: that one has the keys then, else the tracker, at once: the next key is its)
  useEffect(() => () => {
    const left = [...document.querySelectorAll<HTMLElement>('.trk-dialogs .modal')].pop(), a = document.activeElement;
    if (left) { if (!left.contains(a)) left.focus({ preventScroll: true }); } else if (!a || a === document.body) { if (typing.current) focusTerminal(); else giveKeys(); }
  }, []);
  // (a button that was pressed and is off now leaves the keys on nothing: they are the dialog's all the same)
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const lost = (e: KeyboardEvent) => {
      const modal = box.current?.querySelector<HTMLElement>('.modal');
      if (e.target !== document.body || !modal || [...document.querySelectorAll('[role=dialog][aria-modal=true]')].pop() !== modal) return;
      e.stopPropagation(); e.preventDefault();
      if (e.key === 'Escape') close.current(); else { modal.tabIndex = -1; modal.focus({ preventScroll: true }); }
    };
    window.addEventListener('keydown', lost, true);
    return () => window.removeEventListener('keydown', lost, true);
  }, []);
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
    if (e.key !== 'Tab') return;
    const all = [...box.current?.querySelectorAll<HTMLElement>(STOPS) ?? []].filter(x => x.offsetParent), at = all.indexOf(document.activeElement as HTMLElement);
    if (!all.length || (e.shiftKey ? at > 0 : at >= 0 && at < all.length - 1)) return;
    e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus();
  };
  return <div ref={box} onKeyDown={key}><Modal title={title} onClose={onClose} className={className}>{children}</Modal></div>;
}
