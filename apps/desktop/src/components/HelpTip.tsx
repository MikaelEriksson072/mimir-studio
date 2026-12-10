import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from '../lib/util';

/** A "?" that shows how something is used (spec 14.1, Hjälptexterna): the help that stood under it in every view, two or
 *  three lines of it, in a box under the button instead. A click opens and closes the box, as do a click outside it and
 *  Esc, which gives the keys back where `onClose` puts them. The box is in the button's place (absolute under it), not
 *  in a portal, so it scrolls with what it explains; `align` 'right' sets its right edge at the button's. */
export function HelpTip({ label, children, onClose, align = 'left' }: { label: string; children: ReactNode; onClose?: () => void; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      setOpen(false); close.current?.();
    };
    document.addEventListener('mousedown', out);
    window.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('mousedown', out); window.removeEventListener('keydown', esc, true); };
  }, [open]);
  return (
    <span className={cx('help-tip', align === 'right' && 'right')} ref={wrap}>
      <button type="button" className="help-q" aria-label={label} aria-expanded={open} title={label} onClick={() => setOpen(o => !o)}>?</button>
      {open && <span className="help-pop" role="note" aria-label={label}>{children}</span>}
    </span>
  );
}
