/* The Assembler's Copy… of a script block (spec 10.7, Skriptblock → Kopiera): asked from the lens over the block
 * (⧉ Copy…), from its row in Scripts in the code (the copy button, or right-click → Copy…). It asks what the copy is to
 * be called: the label of its table, with the next free number offered, the block's other outputs named after it. Copy
 * runs the block's scripts with the same inputs and puts the new block right after the one it is a copy of, checked as
 * every script block is (AssemblerView's copyBlock); what is wrong is said here, and nothing is written then. */
import { useState } from 'react';
import type { AsmScriptBlock } from '@mimir/core';
import { Modal } from './Modal';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';

export function AsmCopyBlock({ block: b, script, name: offered, edited, check, onCopy, onClose }: {
  block: AsmScriptBlock;
  /** the names of its scripts */
  script: string;
  /** the name offered */
  name: string;
  /** its lines were changed by hand: the copy has the script's */
  edited: boolean;
  /** a name read: the labels it gives the outputs, and why it cannot be used */
  check: (name: string) => { labels: Record<string, string>; problem: string | null };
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
    <Modal title={`Copy the script block ${script}`} onClose={() => { if (!busy) onClose(); }} className="asm-copy-block">
      <div className="modal-body">
        <label className="field"><span>Name of the copy <span className="muted">· its label in the source</span></span>
          <input aria-label="Name of the copy" className={cx('mono', problem && 'bad')} aria-invalid={!!problem} value={name} disabled={busy} spellCheck={false} maxLength={64} autoFocus onFocus={e => e.currentTarget.select()}
            onChange={e => { setName(e.target.value); setFailed(null); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void copy(); } }} />
        </label>
        {b.outs.length > 1 && n && <ul className="acb-labels mono small" aria-label="The copy's labels">
          {b.outs.map(o => <li key={o.name}><span className="muted">{o.label} → </span>{labels[o.name]}</li>)}
        </ul>}
        {said
          ? <p className="warn-text small" role="alert">{said}</p>
          : <p className="muted small">The copy has the same {b.then.length ? 'scripts' : 'script'} and inputs, and goes right after this block in {b.file}. {b.then.length ? 'The scripts are' : 'The script is'} run to write its lines{edited ? ': what was changed by hand in this block\'s lines is not in them' : ''}.</p>}
      </div>
      <div className="modal-foot">
        <span className="grow" />
        <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn primary" onClick={() => void copy()} disabled={busy || !!problem}>{busy ? <span className="spinner" aria-hidden /> : <Icon name="copy" size={13} />}Copy</button>
      </div>
    </Modal>
  );
}
