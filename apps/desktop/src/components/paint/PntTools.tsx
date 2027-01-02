/* The tools' column (spec 10.12): every tool a press away, each with its key in its corner, those that belong together beside
 * each other; under them the two colours that are drawn with. */
import React from 'react';
import { NONE } from '@mimir/core';
import { setPaint, usePaint } from '../../store/paint';
import { runPaint, takeTool, TOOLS } from '../../lib/paint-commands';
import { keyLabel, useKeyNames } from '../../lib/paint-keys';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { colourTitle, Ico, Swatch } from './PntParts';

const LINES = [0, 6, 12, 16, 20];
export function PntTools() {
  const tool = usePaint(s => s.tool), names = useKeyNames(), a = usePaint(s => s.a), b = usePaint(s => s.b), mix = usePaint(s => s.mix), palette = usePaint(s => s.doc.palette);
  return (
    <div className="pnt-tools" role="toolbar" aria-label="Tools" aria-orientation="vertical">
      <div className="pnt-toolgrid" role="radiogroup" aria-label="Tool">
        {TOOLS.map((t, i) => (
          <React.Fragment key={t.tool}>
            {LINES.includes(i) && i > 0 && <i className="pnt-toolsep" aria-hidden="true" />}
            <button type="button" role="radio" aria-checked={tool === t.tool} aria-label={t.label} className={cx('pnt-tool', tool === t.tool && 'on')} title={`${t.label} (${keyLabel(t.key, names)}). ${t.what}`} onClick={() => takeTool(t.tool)}><Icon name={t.icon} size={18} /><kbd aria-hidden="true">{keyLabel(t.key, names)}</kbd></button>
          </React.Fragment>
        ))}
      </div>
      <div className="pnt-two">
        <Swatch c={b} palette={palette} className="pnt-b" title={`The second colour, drawn with the right button: ${colourTitle(b)}. Press to draw with it as the first`} label={`The second colour: ${colourTitle(b)}`} onClick={() => setPaint({ a: b, b: a })} />
        <Swatch c={a} palette={palette} className={cx('pnt-a', mix && b !== NONE && 'mixed')} title={`The first colour, drawn with the left button: ${colourTitle(a)}`} label={`The first colour: ${colourTitle(a)}`} />
        <Ico icon="pnt-swap" label="The two colours change places" title="The two colours change places (X)" size={13} className="pnt-swapbtn" onClick={() => runPaint('swap')} />
      </div>
    </div>
  );
}
