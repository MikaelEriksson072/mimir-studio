/* Which of Paint's dialogs is open (spec 10.12), and which part stands beside the picture in place of the colours and layers. */
import React from 'react';
import { createPortal } from 'react-dom';
import type { ConvertAsk } from '../../lib/paint-convert';
import { PNT_DOCKS, usePntAsk, usePntDialog } from '../../lib/paint-ui';
import { PntAdjust, PntFix } from './PntAdjust';
import { PntBrushNew, PntClip, PntEffect, PntMove } from './PntAnim';
import { PntConvert } from './PntConvert';
import { PntExport } from './PntExport';
import { PntHelp } from './PntHelp';
import { PntLeave, PntMode, PntNew, PntSize } from './PntNew';
import { PntPalette } from './PntPalette';

export function PntDialogs() {
  const { name, of } = usePntDialog();
  switch (name) {
    case 'new': return <PntNew />;
    case 'mode': return <PntMode />;
    case 'size': return <PntSize />;
    case 'export': return <PntExport />;
    case 'clip': return <PntClip of={of} />;
    case 'brush': return <PntBrushNew />;
    case 'help': return <PntHelp />;
    case 'convert': return <PntConvert ask={of as ConvertAsk} />;
    default: return null;
  }
}
/** the question, over everything else that is open (Files too, when what is made there is to be opened here) */
export function PntAsk() {
  const ask = usePntAsk(s => s.ask);
  return ask && createPortal(<PntLeave ask={ask} />, document.body);
}
/** the part beside the picture, or what stands there else */
export function PntBeside({ children }: { children: React.ReactNode }) {
  const name = usePntDialog(s => s.name);
  switch (name && PNT_DOCKS.includes(name) ? name : null) {
    case 'palette': return <PntPalette />;
    case 'adjust': return <PntAdjust />;
    case 'fix': return <PntFix />;
    case 'effect': return <PntEffect />;
    case 'move': return <PntMove />;
    default: return <>{children}</>;
  }
}
