/* The notices in the window's corner: the workspace's (App's `toast`, which keeps them in the Messages tab too) and the
 * start screen's (useToasts: it has no Messages tab). An error stays until it is dismissed. */
import { useCallback, useState } from 'react';
import { Icon, LVL_ICON } from '../lib/icons';
import type { Toast, ToastKind } from '../lib/types';
import { cx, uid } from '../lib/util';

/** how long a notice is shown: long enough to read a long one */
export const toastTime = (msg: string): number => Math.min(9000, Math.max(4200, msg.length * 40));

export function Toasts({ list, onDismiss, dismissTip = 'Dismiss' }: { list: Toast[]; onDismiss: (id: string) => void; dismissTip?: string }) {
  return (
    <div className="toasts" aria-live="polite">{list.map(t => <div key={t.id} className={cx('toast', `t-${t.kind}`)}><Icon name={LVL_ICON[t.kind] || 'info'} size={15} /><span className="toast-msg">{t.msg}</span>
      {t.kind === 'err' && <button className="icon-btn toast-x" aria-label="Dismiss the message" title={dismissTip} onClick={() => onDismiss(t.id)}><Icon name="x" size={13} /></button>}</div>)}</div>
  );
}

/** notices of a view outside the workspace: the ones shown now, one more, and one taken away */
export function useToasts(): { toasts: Toast[]; toast: (msg: string, kind?: ToastKind) => void; dismiss: (id: string) => void } {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: string) => setToasts(t => t.filter(x => x.id !== id)), []);
  const toast = useCallback((msg: string, kind: ToastKind = 'info') => {
    const id = uid();
    setToasts(t => [...t.slice(-3), { id, msg, kind }]);
    if (kind !== 'err') setTimeout(() => dismiss(id), toastTime(msg));
  }, [dismiss]);
  return { toasts, toast, dismiss };
}
