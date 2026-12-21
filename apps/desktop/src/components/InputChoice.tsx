/* =====================================================================
 * The field of an input of a script block that has alternatives (spec 10.7, Alternativ i en lista): a list of them
 * in place of a field to type in. A bool's are true and false; a text's or a number's are the ones its type names
 * (`text of over|cut|after`, `byte of 1|2|4|8`). The list's first line is the script's own value (nothing written
 * for the input); a value written that is none of them (a name of the program, arithmetic, a word the script knows
 * besides) is a line of its own; and Another value… gives the field back, to type one. The block's dialog, the
 * Inspector's Script and Insert block show their inputs with it.
 * ===================================================================== */
import { useState, type ReactNode } from 'react';
import type { BlockChoice } from '@mimir/core';
import { cx } from '../lib/util';

/** the list's line that gives the field back */
const TYPE = '\u0000type';

export function InputChoice({ choices, value, chosen, own, label, title, disabled, bad, onPick, children }: {
  /** the input's alternatives (none: the field alone) */
  choices: readonly BlockChoice[] | null | undefined;
  /** what is written for the input (empty: the script's own value), and the alternative that is (null: none of them) */
  value: string; chosen: string | null | undefined;
  /** the script's own value, as the list's first line says it */
  own: string;
  label: string; title?: string; disabled?: boolean; bad?: boolean;
  /** an alternative chosen, as it is written for the input ('': the script's own value) */
  onPick: (value: string) => void;
  /** the field, for a value typed */
  children: ReactNode;
}) {
  const [typing, setTyping] = useState(false);
  if (!choices?.length) return <>{children}</>;
  if (typing) return (
    <span className="input-choice-typed">
      {children}
      <button type="button" className="btn ghost input-choice-back" aria-label={`${label}: back to its list`} title="Back to the list of its values" disabled={disabled} onClick={() => setTyping(false)}>▾</button>
    </span>
  );
  const v = value.trim(), other = v !== '' && chosen == null;
  return (
    <select className={cx('input-choice mono', bad && 'bad')} aria-label={label} title={title} disabled={disabled} value={v === '' ? '' : chosen ?? v}
      onChange={e => { const x = e.target.value; if (x === TYPE) setTyping(true); else onPick(x); }}>
      <option value="">{own ? `${own} (the script's own)` : 'The script\'s own value'}</option>
      {choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
      {other && <option value={v}>{v}</option>}
      <option value={TYPE}>Another value…</option>
    </select>
  );
}
