/* Paint's keys (F1, spec 10.12): the tools', the commands' by their menus, and what the pointer does with each button. They are
 * those the keys are read by (lib/paint-commands.ts), as they are called on this keyboard. */
import React, { useState } from 'react';
import { COMMANDS, TOOLS, type CommandGroup } from '../../lib/paint-commands';
import { keyLabel, useKeyNames } from '../../lib/paint-keys';
import { closePnt, pntUi } from '../../lib/paint-ui';
import { Icon } from '../../lib/icons';
import { PntDialog } from './PntDialog';

const POINTER: readonly (readonly [string, string])[] = [
  ['Left button', 'draws with the first colour'], ['Right button', 'draws with the second'], ['Both', 'what was begun is left'], ['Shift', 'straight, square, even steps'], ['Ctrl', 'from the middle; a copy of what is moved'], ['Alt', 'picks up a colour; where the stamp takes from'],
  ['Wheel', 'closer and away'], ['Alt + wheel', 'the size of the tip'], ['Shift + wheel', 'to the sides'], ['Middle button, Space', 'moves the view'], ['Double click', 'ends a shape of corners, puts down what floats'],
];
const MORE: readonly (readonly [string, string])[] = [['Q', 'the quick wheel: tools and colours around the pointer'], ['A tool\'s key, held', 'that tool for as long as it is held'], ['1 to 8', 'black, white, red, cyan, purple, green, blue, yellow'], ['Shift+1 to 8', 'orange, brown, light red, dark grey, grey, light green, light blue, light grey'], ['Arrows', 'move what is selected or floats, all of the layer with Move and turn, or else the view; with Shift 8 pixels'], ['Esc', 'leaves what goes on, then what is selected']];
const GROUPS: readonly CommandGroup[] = ['File', 'Edit', 'Select', 'Picture', 'Layer', 'Frames', 'View', 'Colours'];
export function PntHelp() {
  const names = useKeyNames(), [find, setFind] = useState(''), f = find.trim().toLowerCase(), fits = (...t: string[]): boolean => !f || t.some(x => x.toLowerCase().includes(f));
  const row = (k: string, what: string, icon?: React.ReactNode) => <li key={k + what}><kbd>{k}</kbd>{icon}<span>{what}</span></li>;
  const block = (title: string, rows: React.ReactNode[]) => rows.length > 0 && <section key={title}><h4>{title}</h4><ul>{rows}</ul></section>;
  return (
    <PntDialog title="Paint's keys" className="pnt-help" onClose={closePnt}>
      <div className="modal-body">
        <input className="pnt-wide" data-first type="search" placeholder="Find a key or what it does" aria-label="Find a key or what it does" value={find} onChange={e => setFind(e.target.value)} />
        <div className="pnt-keys">
          {block('Tools', TOOLS.filter(t => fits(t.key, t.label, t.what)).map(t => row(t.key, t.label, <Icon name={t.icon} size={14} />)))}
          {block('The pointer', POINTER.filter(p => fits(...p)).map(p => row(...p)))}
          {block('Quick', MORE.filter(p => fits(...p)).map(p => row(...p)))}
          {GROUPS.map(g => block(g === 'Colours' ? 'Colours and tips' : g, COMMANDS.filter(c => c.group === g && c.key && fits(c.key, c.label)).map(c => row(keyLabel(c.key!, names), c.label.replace(/…$/, '')))))}
        </div>
      </div>
      <div className="modal-foot"><span className="pnt-note grow">A key with several tools goes to the one used last, and pressed again to the next.</span>{pntUi.manual && <button type="button" className="btn" onClick={() => { closePnt(); pntUi.manual?.(); }}>Open the manual</button>}<button type="button" className="btn primary" onClick={closePnt}>Close</button></div>
    </PntDialog>
  );
}
