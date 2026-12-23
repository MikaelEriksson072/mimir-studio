/* The Assembler's Copy… of a script block (spec 10.7, Skriptblock → Kopiera): asked from the lens over the block
 * (⧉ Copy…), from its row in Scripts in the code (the copy button, or right-click → Copy…). It asks what the copy is to
 * be called: the label of its table, with the next free number offered, the block's other outputs named after it. Copy
 * runs the block's scripts with the same inputs and puts the new block right after the one it is a copy of, checked as
 * every script block is (AssemblerView's copyBlock); what is wrong is said here, and nothing is written then. A marked
 * block with no script has the same (the line over it): its copy is its own lines (core asmBlockCopy). */
import { useState } from 'react';
import { Modal } from './Modal';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';

export function AsmCopyBlock({ title, about, name: offered, check, onCopy, onClose }: {
  title: string;
  /** what the copy has and where it goes */
  about: string;
  /** the name offered */
  name: string;
  /** a name read: the block's labels and the copy's, and why it cannot be used */
  check: (name: string) => { labels: { from: string; to: string }[]; problem: string | null };
  /** the copy made; what went wrong comes back (null: it is in the source, and the dialog is closed) */
  onCopy: (name: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [name, setName] = useState(offered), [busy, setBusy] = useState(false), [failed, setFailed] = useState<string | null>(null);
  const n = name.trim(), { labels, problem } = check(n), said = problem ?? failed;
  const copy = async () => {
    if (busy || problem) return;
    setBusy(true); setFailed(null);
    const wrong = await onCopy(n);
    setBusy(false);
    if (wrong) setFailed(wrong);
  };
  return (
    <Modal title={title} onClose={() => { if (!busy) onClose(); }} className="asm-copy-block">
      <div className="modal-body">
        <label className="field"><span>Name of the copy <span className="muted">· its label in the source</span></span>
          <input aria-label="Name of the copy" className={cx('mono', problem && 'bad')} aria-invalid={!!problem} value={name} disabled={busy} spellCheck={false} maxLength={64} autoFocus onFocus={e => e.currentTarget.select()}
            onChange={e => { setName(e.target.value); setFailed(null); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void copy(); } }} />
        </label>
        {labels.length > 1 && n && <ul className="acb-labels mono small" aria-label="The copy's labels">
          {labels.map(l => <li key={l.from}><span className="muted">{l.from} → </span>{l.to}</li>)}
        </ul>}
        {said
          ? <p className="warn-text small" role="alert">{said}</p>
          : <p className="muted small">{about}</p>}
      </div>
      <div className="modal-foot">
        <span className="grow" />
        <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn primary" onClick={() => void copy()} disabled={busy || !!problem}>{busy ? <span className="spinner" aria-hidden /> : <Icon name="copy" size={13} />}Copy</button>
      </div>
    </Modal>
  );
}
