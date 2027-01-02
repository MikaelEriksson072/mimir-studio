/* Paint's bar (spec 10.12): the menus, which are the commands of paint-commands.ts by their groups, undo and redo, what the picture
 * is, what happens when a cell is full, what the C64 has no room for, and the ways in and out of Paint: the palette, Convert
 * picture, export. */
import React, { useRef } from 'react';
import { formatLabel, hiddenInBorder, PAINT_MODES, PAINT_RULES, paintKind, troubles } from '@mimir/core';
import { setPaint, shownFrame, usePaint, usePaintLive, usePaintPlay } from '../../store/paint';
import { COMMANDS, runPaint, type CommandGroup } from '../../lib/paint-commands';
import { openPaintRecent, pntDesktop } from '../../lib/paint-files';
import { keyLabel } from '../../lib/paint-keys';
import { showPntMcp, usePntMcp } from '../../lib/paint-mcp';
import { palettesOf, useLoadedPalettes } from '../../lib/paint-palettes';
import { openPnt, pntUi, usePntBusy } from '../../lib/paint-ui';
import { seenNow, sightOn } from '../../lib/paint-view';
import { nextWrong, useWrong } from '../../lib/paint-wrong';
import type { MenuItem } from '../../lib/types';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { Ico, Sel, Swatch } from './PntParts';

const GROUPS: readonly { group: CommandGroup; name: string; title: string }[] = [
  { group: 'File', name: 'File', title: 'New, open, save, export, and a picture of the computer converted' },
  { group: 'Edit', name: 'Edit', title: 'Undo, cut, copy and paste, flip and turn, and a brush of what is selected' },
  { group: 'Select', name: 'Select', title: 'All, nothing, the rest, and the selection grown and shrunk' },
  { group: 'Picture', name: 'Picture', title: 'Adjust and dither, put right what has no room, the mode, the palette, and the borders' },
  { group: 'Layer', name: 'Layer', title: 'Layers of pixels and of sprites: new, copied, merged, moved' },
  { group: 'Frames', name: 'Frames', title: 'The animation: frames, effects, movements and clips' },
  { group: 'View', name: 'View', title: 'What is seen, and how large' },
];
const OWNER = 'pnt-';
/** the items of a group's menu as it is now */
export function menuOf(group: CommandGroup): MenuItem[] {
  const st = usePaint.getState(), out: MenuItem[] = [];
  for (const c of COMMANDS) {
    if (c.group !== group || (c.when && !c.when(st))) continue;
    if (c.sep && out.length) out.push({ sep: true });
    out.push({ label: c.label, ...(c.key ? { key: keyLabel(c.key) } : {}), ...(c.icon ? { icon: c.icon } : {}), ...(c.on ? { checked: c.on(st) } : {}), run: () => runPaint(c.id) });
    if (c.id === 'open' && pntDesktop() && st.recent.length) out.push({ label: 'Open recent', icon: 'clock', children: st.recent.map((r): MenuItem => ({ label: r.name, run: () => void openPaintRecent(r) })) });
  }
  return out;
}
function Menus({ open }: { open: string | null }) {
  const row = useRef<HTMLDivElement>(null);
  const show = (k: number): void => { const b = row.current!.children[k].getBoundingClientRect(); pntUi.menu(b.left, b.bottom + 4, menuOf(GROUPS[k].group), { owner: OWNER + GROUPS[k].name, side: dir => show((k + dir + GROUPS.length) % GROUPS.length) }); };
  return (
    <div className="pnt-menus" ref={row}>
      {GROUPS.map(({ name, title }, k) => {
        const on = open === OWNER + name;
        return <button key={name} type="button" className={cx('pnt-chip', on && 'on')} aria-haspopup="menu" aria-expanded={on} title={title} onMouseDown={e => e.stopPropagation()} onClick={() => (on ? pntUi.noMenu() : show(k))} onMouseEnter={() => { if (open?.startsWith(OWNER) && !on) show(k); }}>{name}</button>;
      })}
    </div>
  );
}
/** how many places have more colours than there is room for: pressed, the next of them is gone to */
function Wrong() {
  const n = useWrong(), d = usePaint(s => s.doc), playing = usePaintPlay(s => s.on);
  usePaintLive(s => s.over == null);
  if (playing) return null;
  const said = troubles(d, seenNow().c), hid = n ? 0 : hiddenInBorder(d, seenNow().c).n;
  if (hid) return <button type="button" className="pnt-wrong bad" title={`${said.join('. ')}. Press to see what can be done`} onClick={() => openPnt('fix')}><Icon name="warn" size={14} />{hid}<span className="pnt-w2">hidden in the border</span></button>;
  return (
    <button type="button" className={cx('pnt-wrong', n ? 'bad' : 'good')} title={n ? `${said.join('. ')}. Press to go to the next of them; the menu Picture puts them right` : 'The C64 can show this frame as it is drawn'} onClick={() => { const b = nextWrong(); if (b) sightOn({ x: b.x - 20, y: b.y - 14, w: b.w + 40, h: b.h + 28 }); }}>
      <Icon name={n ? 'warn' : 'check'} size={14} />{n ? <>{n}<span className="pnt-w2">{n === 1 ? 'place' : 'places'} too full</span></> : <span className="pnt-w2">Fits the C64</span>}
    </button>
  );
}
/** the MCP terminal beside the picture, open or not; it is at the row's end, over where it opens */
function McpButton() {
  const on = usePntMcp(s => s.on);
  return <button type="button" className={cx('pnt-chip pnt-mcp-b', on && 'on')} aria-pressed={on} title={on ? 'Close the terminal: the AI client in it goes on, and is there again when it is opened' : 'The AI client of Settings → MCP (Claude Code as the app comes) in a terminal beside the picture: ask it for a drawing, an animation or a change, and see what it makes'} onClick={() => showPntMcp()}><Icon name="prompt" size={14} />MCP</button>;
}
/** `menu`: which of the window's menus is open, by what opened it; `mcp`: there is a terminal with an AI client to open */
export function PntBar({ menu, mcp }: { menu: string | null; mcp: boolean }) {
  const st = usePaint(), { doc: d } = st, busy = usePntBusy(s => s.what), held = usePaintLive(s => s.held), own = useLoadedPalettes(), kind = paintKind(d), undo = st.past[st.past.length - 1]?.what, redo = st.future[st.future.length - 1]?.what;
  const what = `${d.format ? ` · ${formatLabel(d.format)}` : d.sheet ? ' · charset' : kind === 'chars' ? ` · ${d.w / 8} × ${d.h / 8}` : ` · ${d.mat!.cols} × ${d.mat!.rows}`}`;
  return (
    <div className="pnt-bar" role="toolbar" aria-label="Paint">
      <Menus open={menu} />
      <i className="pnt-sep" />
      <Ico icon="undo" label="Undo" title={held ? 'Undo: leave what is not done yet (Ctrl+Z)' : undo ? `Undo: ${undo} (Ctrl+Z)` : 'Nothing to undo'} off={!st.past.length && !held} onClick={() => runPaint('undo')} />
      <Ico icon="redo" label="Redo" title={redo ? `Redo: ${redo} (Ctrl+Y)` : 'Nothing to redo'} off={!st.future.length} onClick={() => runPaint('redo')} />
      <span className="pnt-file" title={st.path ?? st.file ?? 'Not saved in a file yet'}><b>{d.name}</b>{st.dirty && <i title="Not saved as it is now">●</i>}</span>
      <button type="button" className="pnt-chip pnt-mode" title={`${PAINT_MODES[d.mode].what}. Press for another mode or format`} disabled={!!d.sheet} onClick={() => openPnt(kind === 'sprites' ? 'size' : 'mode')}><b>{PAINT_MODES[d.mode].label}</b><span className="pnt-w2">{what.replace(/^ /, '')}</span></button>
      <span className="grow" />
      {busy && <span className="pnt-busy" role="status">{busy}</span>}
      <Sel label="Full cell" value={st.rule} onChange={rule => setPaint({ rule })} of={PAINT_RULES} title={`When a cell of the C64 has no room for the colour that is drawn: ${PAINT_RULES.find(r => r.value === st.rule)!.what}`} />
      <Wrong />
      <button type="button" className="pnt-chip pnt-palbtn" title="The palette: another one, or colours of your own, for the C64 Ultimate too (Ctrl+P)" onClick={() => openPnt('palette')}><span className="pnt-pal16" aria-hidden="true">{Array.from({ length: 16 }, (_, c) => <Swatch key={c} c={c} palette={d.palette} />)}</span><span className="pnt-w4">{palettesOf(own, d.palette, d.paletteName).now.name}</span></button>
      <button type="button" className="btn small pnt-toconvert" title="Pictures of this computer, or a part of one, made a C64's: a picture of its own, a layer of this one, or its frames" onClick={() => runPaint('convert')}><Icon name="image" size={14} /><span className="pnt-w3">Convert…</span></button>
      <button type="button" className="btn small" title={`Save frame ${shownFrame() + 1} or all of them as C64 files, programs, PNG or GIF (Ctrl+Shift+E)`} onClick={() => openPnt('export')}><Icon name="upload" size={14} /><span className="pnt-w1">Export…</span></button>
      {mcp && <McpButton />}
      <Ico icon="help" label="Paint's keys" title="Paint's keys (F1)" onClick={() => openPnt('help')} />
    </div>
  );
}
