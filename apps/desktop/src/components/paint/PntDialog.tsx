/* What Paint's dialogs are made of (spec 10.12). A dialog lies over the window and has the keys as long as it is open. A part
 * beside the picture (the palette, Adjust, an effect, a movement) stands in the column at the right instead, so that what it
 * changes is seen as it is changed: the picture is only looked at meanwhile, moved and brought closer as always. */
import React, { useEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from '../../lib/icons';
import { inTerminal } from '../../lib/paint-mcp';
import { inField, pntDock, pntKeys } from '../../lib/paint-ui';
import { focusTerminal } from '../../lib/terminal';
import { cx } from '../../lib/util';
import { Modal } from '../Modal';

const STOPS = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';
/** `onDone`: what Enter does in a field or on nothing, with what was typed in the field */
export function PntDialog({ title, onClose, onDone, className, children }: { title: string; onClose: () => void; onDone?: () => void; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), close = useRef(onClose), done = useRef(onDone), typing = useRef<boolean | null>(null);
  close.current = onClose; done.current = onDone;
  // (opened while the MCP terminal had the keys, by what the client in it asked for: they are its again afterwards)
  typing.current ??= inTerminal();
  const modal = (): HTMLElement | null => box.current?.querySelector<HTMLElement>('.modal') ?? null;
  useEffect(() => {
    const m = modal();
    if (m && !m.contains(document.activeElement)) { m.tabIndex = -1; (m.querySelector<HTMLElement>('[data-first]') ?? m.querySelector<HTMLElement>('.btn.primary:not(:disabled)') ?? m).focus({ preventScroll: true }); }
    const back = (): void => { if (typing.current) focusTerminal(); else pntKeys(); };
    return () => { const a = document.activeElement; if (!a || a === document.body || !a.isConnected) back(); else setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) back(); }); };
  }, []);
  // (a button that was pressed and is off now leaves the keys on nothing: they are the dialog's all the same)
  useEffect(() => {
    const lost = (e: KeyboardEvent) => {
      const m = modal();
      if (e.target !== document.body || !m || [...document.querySelectorAll('[role=dialog][aria-modal=true]')].pop() !== m) return;
      e.stopPropagation(); e.preventDefault();
      if (e.key === 'Escape') close.current(); else { m.tabIndex = -1; m.focus({ preventScroll: true }); }
    };
    window.addEventListener('keydown', lost, true);
    return () => window.removeEventListener('keydown', lost, true);
  }, []);
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
    if (e.key === 'Enter' && onDone && !(e.target as HTMLElement).closest('button:not([role=radio]), textarea, select')) { e.preventDefault(); (e.target as HTMLElement).blur?.(); setTimeout(() => done.current?.()); return; }
    if (e.key !== 'Tab') return;
    const all = [...box.current?.querySelectorAll<HTMLElement>(STOPS) ?? []].filter(x => x.offsetParent), at = all.indexOf(document.activeElement as HTMLElement);
    if (!all.length || (e.shiftKey ? at > 0 : at >= 0 && at < all.length - 1)) return;
    e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus();
  };
  return <div ref={box} onKeyDown={key}><Modal title={title} onClose={onClose} className={cx('pnt-dialog', className)}>{children}</Modal></div>;
}

/** A part beside the picture. `onLeave`: Cancel, its cross and Esc; `foot`: its buttons. */
export function PntDock({ title, icon, onLeave, children, foot, className }: { title: string; icon: IconName; onLeave: () => void; children: ReactNode; foot?: ReactNode; className?: string }) {
  const leave = useRef(onLeave), box = useRef<HTMLElement>(null);
  leave.current = onLeave;
  useEffect(() => { const f = (): void => leave.current(); pntDock.leave = f; return () => { if (pntDock.leave === f) pntDock.leave = null; const a = document.activeElement; if (!a || a === document.body || !a.isConnected) pntKeys(); }; }, []);
  // (its fields have the keys that are typed in them; the others are the picture's: closer, away, play)
  const key = (e: React.KeyboardEvent) => { if (e.key === 'Escape' && !inField(e.nativeEvent)) { e.preventDefault(); e.stopPropagation(); onLeave(); } };
  return (
    <section ref={box} className={cx('pnt-dock', className)} role="region" aria-label={title} onKeyDown={key}>
      <header><Icon name={icon} size={15} /><b>{title}</b><button type="button" className="pnt-ico" aria-label="Close" title="Close (Esc)" onClick={onLeave}><Icon name="x" size={14} /></button></header>
      <div className="pnt-dockin">{children}</div>
      {foot && <footer>{foot}</footer>}
    </section>
  );
}
/** some lines that belong together, with what they are about */
export function Group({ title, children, tools, className }: { title: string; children: ReactNode; tools?: ReactNode; className?: string }) {
  return <div className={cx('pnt-group', className)} role="group" aria-label={title}><h4>{title}{tools}</h4>{children}</div>;
}
/** one of several, each with what it is, in rows or cards; the arrows go between them, a double click takes one at once */
export interface Card<T extends string> { value: T; label: string; what?: ReactNode; side?: ReactNode; off?: boolean; head?: string }
export function Cards<T extends string>({ label, value, of, onChange, onTwice, className }: { label: string; value: T; of: readonly Card<T>[]; onChange: (v: T) => void; onTwice?: () => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const key = (e: React.KeyboardEvent) => {
    const by = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!by) return;
    e.preventDefault(); e.stopPropagation();
    const on = of.filter(o => !o.off), i = on.findIndex(o => o.value === value), to = on[(i + by + on.length) % on.length];
    if (to) { onChange(to.value); ref.current?.querySelector<HTMLElement>(`[data-v="${to.value}"]`)?.focus(); }
  };
  return (
    <div ref={ref} className={cx('pnt-cards', className)} role="radiogroup" aria-label={label} onKeyDown={key}>
      {of.map(o => (
        <React.Fragment key={o.value}>
          {o.head && <h4>{o.head}</h4>}
          <button type="button" role="radio" data-v={o.value} aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} disabled={o.off} data-first={o.value === value ? '' : undefined} className={cx('pnt-card', o.value === value && 'on')} onClick={() => onChange(o.value)} onDoubleClick={onTwice}>
            <span><b>{o.label}</b>{o.what && <small>{o.what}</small>}</span>{o.side}
          </button>
        </React.Fragment>
      ))}
    </div>
  );
}
