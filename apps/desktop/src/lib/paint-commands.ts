/* All that can be done in Paint (spec 10.12), in one list: the menus over the picture, the keys (paint-keys.ts) and the help are
 * made of it, so that they say the same. The tools are here too, each with its key; a key that has several goes from one to the
 * next. */
import {
  addFrame, addLayer, changeMode, copyLayer, layerOf, liftRest, matRoomFor, mergeDown, mergeProblem, moveLayer, NONE, PAINT_LAYERS_MAX, paintField, paintKind, putRight, removeFrames, removeLayer, reverseFrames, setLayer, type PaintDoc,
} from '@mimir/core';
import { atFrame, atLayer, doPaint, framesMarked, framesOfClip, hasPaintBorder, live, paint, redoPaint, setPaint, shownFrame, undoPaint, type PaintState, type PaintTool } from '../store/paint';
import type { IconName } from './icon-paths';
import { quickBrush } from './paint-brushes';
import { drawnIn, mayChange, setSize, sizeOf } from './paint-draw';
import { addFilesAsFrames } from './paint-frames';
import { flipNow, isPlacing, placeByPointer } from './paint-float';
import { addPaintToLibrary } from './paint-library';
import { openPaintFile, pntDesktop, savePaint, savePaintAs } from './paint-files';
import { stepFrame, togglePaint } from './paint-play';
import { copyNow, deleteNow, edgeNow, fillNow, growNow, pasteNow, selectAll, selectDrawn, selectNone, selectRest } from './paint-select';
import { showNow } from './paint-show';
import { docked, heldBack, leaveDock, onlyLooking, openPnt, pntUi } from './paint-ui';
import { fitSight, sight, sightOn, usePaintSight, zoomSight } from './paint-view';

// ---- the tools ----------------------------------------------------------------------------------------------------
export interface ToolInfo { tool: PaintTool; label: string; what: string; icon: IconName; key: string }
/** as they stand in the column: those of a group beside each other */
export const TOOLS: readonly ToolInfo[] = [
  { tool: 'brush', label: 'Brush', what: 'Draw with a tip, or with a picture that can move', icon: 'brush', key: 'B' },
  { tool: 'eraser', label: 'Eraser', what: 'Nothing where it goes: what is under the layer is seen', icon: 'eraser', key: 'E' },
  { tool: 'spray', label: 'Spray', what: 'Dots around the pointer for as long as it is held', icon: 'pnt-spray', key: 'A' },
  { tool: 'shade', label: 'Shade', what: 'A step lighter along the row of shades; the right button darker', icon: 'pnt-shade', key: 'D' },
  { tool: 'fill', label: 'Fill', what: 'All the pixels of a colour that hang together. Ctrl: everywhere', icon: 'pnt-fill', key: 'G' },
  { tool: 'gradient', label: 'Gradient', what: 'From the first colour to the second, through the shades between them, dithered', icon: 'pnt-gradient', key: 'G' },
  { tool: 'line', label: 'Line', what: 'Shift: level, upright or in even steps. Ctrl: from its middle', icon: 'pnt-line', key: 'L' },
  { tool: 'curve', label: 'Curve', what: 'Draw a line, then move to bend it and click', icon: 'pnt-curve', key: 'L' },
  { tool: 'rect', label: 'Rectangle', what: 'Shift: a square. Ctrl: from its middle', icon: 'pnt-rect', key: 'R' },
  { tool: 'ellipse', label: 'Ellipse', what: 'Shift: a circle. Ctrl: from its middle', icon: 'pnt-ellipse', key: 'O' },
  { tool: 'shape', label: 'Shapes', what: 'Polygons, stars, arrows, and a shape of corners you click', icon: 'pnt-shape', key: 'P' },
  { tool: 'text', label: 'Text', what: 'Click where it begins and type: the C64\'s letters or the computer\'s', icon: 'text', key: 'T' },
  { tool: 'cell', label: 'Cell colour', what: 'The colour you press on becomes the chosen one in that cell of the C64 alone', icon: 'pnt-cell', key: 'K' },
  { tool: 'pick', label: 'Pick a colour', what: 'Alt does the same in the tools that draw', icon: 'pipette', key: 'I' },
  { tool: 'clone', label: 'Clone stamp', what: 'Alt and a click says where it takes from', icon: 'pnt-stamp', key: 'S' },
  { tool: 'smear', label: 'Smear', what: 'The pixels are pulled along', icon: 'pnt-smear', key: 'S' },
  { tool: 'select', label: 'Select', what: 'A rectangle or an ellipse. Shift adds to it, Alt takes away. Drag what is selected to move it, with Ctrl a copy', icon: 'select', key: 'M' },
  { tool: 'lasso', label: 'Lasso', what: 'Draw round what is to be selected', icon: 'pnt-lasso', key: 'M' },
  { tool: 'wand', label: 'Wand', what: 'Select the pixels of a colour', icon: 'pnt-wand', key: 'W' },
  { tool: 'move', label: 'Move and turn', what: 'What is selected, or all of the layer: drag it, its corners, or the handle that turns it. Of a layer of sprites: the sprites', icon: 'pnt-move', key: 'V' },
  { tool: 'hand', label: 'Hand', what: 'Move the view. Space does it in every tool, and so does the middle button', icon: 'pnt-hand', key: 'H' },
  { tool: 'zoom', label: 'Zoom', what: 'Click to come closer, with the right button or Alt to go away. The wheel does it in every tool', icon: 'zoomin', key: 'Z' },
];
export const toolInfo = (t: PaintTool): ToolInfo => TOOLS.find(x => x.tool === t)!;
export function takeTool(t: PaintTool): void { const st = paint(), { key } = toolInfo(t); if (st.tool !== t || st.had[key] !== t) setPaint({ tool: t, had: { ...st.had, [key]: t } }); }
/** the tool a key stands for: the one of its tools that was used last, or the next of them when it is that already */
export function toolOfKey(key: string, now = paint().tool): PaintTool | null { const all = TOOLS.filter(t => t.key === key), i = all.findIndex(t => t.tool === now); return !all.length ? null : i >= 0 ? all[(i + 1) % all.length].tool : paint().had[key] ?? all[0].tool; }

// ---- the commands -------------------------------------------------------------------------------------------------
export type CommandGroup = 'File' | 'Edit' | 'Select' | 'Picture' | 'Layer' | 'Frames' | 'View' | 'Colours';
export interface PntCommand {
  id: string; group: CommandGroup; label: string;
  /** as it is said: Ctrl+Shift+S, Home, `,` */
  key?: string; icon?: IconName;
  run: () => void;
  /** it can be done now (when not said: always) */
  when?: (st: PaintState) => boolean;
  /** it is a switch, and is on */
  on?: (st: PaintState) => boolean;
  /** a line before it in its menu */
  sep?: boolean;
}
const many = (st: PaintState): boolean => st.doc.frames.length > 1, layer = (st: PaintState) => layerOf(st.doc, st.layer), over = (st: PaintState): boolean => !st.doc.mat && !!layer(st)?.sprites, flip = (k: 'cells' | 'spriteBox' | 'pixels' | 'marks' | 'heat' | 'tv' | 'onion' | 'tile' | 'snap') => (): void => setPaint({ [k]: !paint()[k] });
const size = (by: 1 | -1): void => { const st = paint(), n = sizeOf(st); setSize(by > 0 ? (n < 8 ? n + 1 : n < 32 ? n + 2 : n + 8) : n <= 8 ? n - 1 : n <= 32 ? n - 2 : n - 8); };
/** whether there is room for a layer more; that there is none is said */
function roomForLayer(): boolean { const ok = paint().doc.layers.length < PAINT_LAYERS_MAX; if (!ok) pntUi.toast(`A picture has ${PAINT_LAYERS_MAX} layers at most`, 'info'); return ok; }
/** a new layer over the one that is drawn in; `sprites`: one of sprites (in a picture of sprites every one is) */
export function newLayer(sprites = false, mc = false): void {
  const st = paint();
  if (!roomForLayer()) return;
  if (st.doc.mat && matRoomFor(st.doc) < 1) { pntUi.toast('The VIC shows eight sprites on a line, and these layers use them all: fewer columns, or fewer layers, make room for one more', 'info'); return; }
  doPaint(sprites || st.doc.mat ? 'New layer of sprites' : 'New layer', s => {
    // (sprites begin in the middle of what is seen)
    const a = sight(), f = paintField(s.doc), x = Math.round((a.w / 2 - a.ox) / a.z + f.x), y = Math.round((a.h / 2 - a.oy) / a.z + f.y);
    const r = addLayer(s.doc, { over: s.layer, ...(sprites || s.doc.mat ? { sprites: { mc, cols: 1, rows: 1, x: Math.max(0, Math.min(296, x - 12)), y: Math.max(0, Math.min(179, y - 10)) } } : {}) });
    return { doc: r.doc, layer: r.id };
  });
}
function copyTheLayer(): void { if (roomForLayer()) doPaint('Copy the layer', s => { const r = copyLayer(s.doc, s.layer); return { doc: r.doc, layer: r.id }; }); }
function mergeTheLayer(): void {
  let why: string | null = null, lost = 0;
  doPaint('Merge layers', (s) => { why = mergeProblem(s.doc, s.layer); if (why) return null; const r = mergeDown(s.doc, s.layer); lost = r.lost; return { doc: r.doc, layer: r.id }; });
  if (why) pntUi.toast(`It cannot be merged: ${why}`, 'info'); else if (lost) pntUi.toast(`${lost === 1 ? 'One of the sprites\' pixels lay' : `${lost} of the sprites' pixels lay`} outside the picture, and the picture has no room for ${lost === 1 ? 'it' : 'them'}`, 'info');
}
function dropTheLayer(): void { doPaint('Delete the layer', (s) => { const l = layer(s); if (!l || !mayChange(l)) return null; const i = s.doc.layers.indexOf(l), doc = removeLayer(s.doc, l.id); return doc === s.doc ? null : { doc, layer: doc.layers[Math.max(0, i - 1)].id }; }); }
function stillTheLayer(): void { doPaint('The same in every frame', (s) => { const l = layer(s); return l && mayChange(l) ? setLayer(s.doc, l.id, { still: !l.still }, shownFrame()) : null; }); }
/** a part that changes what the layer has, opened beside the picture: when that may be changed */
export function openOn(name: 'adjust' | 'effect' | 'move', of?: unknown): void { if (docked() === name) return; if (onlyLooking()) leaveDock(); if (drawnIn()) openPnt(name, of); }
function layerBy(by: 1 | -1): void { const st = paint(), i = st.doc.layers.findIndex(l => l.id === st.layer) + by; if (st.doc.layers[i]) atLayer(st.doc.layers[i].id); }
function moveBy(by: 1 | -1): void { doPaint('Move the layer', s => moveLayer(s.doc, s.layer, s.doc.layers.findIndex(l => l.id === s.layer) + by)); }
export function newFrame(copy: boolean): void { doPaint(copy ? 'Copy the frame' : 'New frame', s => { const f = shownFrame(); return { doc: addFrame(s.doc, f + 1, copy ? f : null), frame: f + 1 }; }); }
function dropFrames(): void { doPaint('Delete frames', s => { const [a, b] = framesMarked(s), doc = removeFrames(s.doc, a, b); return doc === s.doc ? null : { doc, frame: Math.min(a, doc.frames.length - 1) }; }); }
const onlyPicture = (): void => setPaint({ folded: { ...paint().folded, all: !paint().folded.all } });
const modeOf = (d: PaintDoc): boolean => paintKind(d) !== 'sprites' && !d.sheet;
/** the borders opened that hide something drawn in sprites */
export const openHidden = (h: { side: boolean; ends: boolean }): void => doPaint('Open the border', s => ({ ...s.doc, side: s.doc.side || h.side, ends: s.doc.ends || h.ends }));
/** the sprites left and right of, above and below the screen are seen: the borders opened or closed */
export const openBorder = (which: 'side' | 'ends'): void => doPaint(which === 'side' ? 'The borders at the sides' : 'The borders above and below', s => ({ ...s.doc, [which]: !s.doc[which] }));

export const COMMANDS: readonly PntCommand[] = [
  { id: 'new', group: 'File', label: 'New picture…', key: 'Ctrl+N', icon: 'doc', run: () => openPnt('new') },
  { id: 'open', group: 'File', label: 'Open…', key: 'Ctrl+O', icon: 'folder', run: () => void openPaintFile() },
  { id: 'convert', group: 'File', label: 'Convert pictures of this computer…', icon: 'image', run: () => pntUi.convert?.(null), when: () => !!pntUi.convert },
  { id: 'save', group: 'File', label: 'Save', key: 'Ctrl+S', icon: 'disk', run: () => void savePaint(), sep: true },
  { id: 'saveas', group: 'File', label: 'Save as…', key: 'Ctrl+Shift+S', run: () => void savePaintAs() },
  { id: 'library', group: 'File', label: 'Add to library', icon: 'library', run: () => void addPaintToLibrary(), when: () => pntDesktop() },
  { id: 'export', group: 'File', label: 'Export…', key: 'Ctrl+Shift+E', icon: 'upload', run: () => openPnt('export'), sep: true },
  { id: 'show', group: 'File', label: 'Show it in VICE', key: 'F5', icon: 'play', run: () => void showNow('vice'), when: () => pntDesktop() },
  { id: 'showultimate', group: 'File', label: 'Show it on the C64 Ultimate', key: 'Alt+F5', run: () => void showNow('ultimate'), when: () => pntDesktop() },

  { id: 'undo', group: 'Edit', label: 'Undo', key: 'Ctrl+Z', icon: 'undo', run: undoPaint, when: st => st.past.length > 0 || live().held },
  { id: 'redo', group: 'Edit', label: 'Redo', key: 'Ctrl+Y', icon: 'redo', run: redoPaint, when: st => st.future.length > 0 },
  { id: 'cut', group: 'Edit', label: 'Cut', key: 'Ctrl+X', icon: 'scissors', run: () => void copyNow(true), sep: true },
  { id: 'copy', group: 'Edit', label: 'Copy', key: 'Ctrl+C', icon: 'copy', run: () => void copyNow() },
  { id: 'copyseen', group: 'Edit', label: 'Copy as it is seen, all layers', key: 'Ctrl+Shift+C', run: () => void copyNow(false, true) },
  { id: 'paste', group: 'Edit', label: 'Paste', key: 'Ctrl+V', run: () => void pasteNow() },
  { id: 'pastethere', group: 'Edit', label: 'Paste where it was', key: 'Ctrl+Shift+V', run: () => void pasteNow(true) },
  { id: 'clear', group: 'Edit', label: 'Clear', key: 'Delete', run: () => deleteNow() },
  { id: 'fillsel', group: 'Edit', label: 'Fill with the first colour', key: 'Ctrl+Enter', run: () => fillNow() },
  { id: 'flipx', group: 'Edit', label: 'Flip across', key: 'Shift+H', run: () => flipNow('across'), sep: true },
  { id: 'flipy', group: 'Edit', label: 'Flip upside down', key: 'Shift+V', run: () => flipNow('down') },
  { id: 'right', group: 'Edit', label: 'Turn right', key: 'Shift+R', run: () => flipNow('right') },
  { id: 'left', group: 'Edit', label: 'Turn left', key: 'Ctrl+Shift+R', run: () => flipNow('left') },
  { id: 'brush', group: 'Edit', label: 'Brush of what is selected', key: 'Ctrl+B', icon: 'brush', run: () => void quickBrush(), sep: true },
  { id: 'brushnew', group: 'Edit', label: 'Animated brush of what is selected…', run: () => openPnt('brush') },

  { id: 'all', group: 'Select', label: 'All', key: 'Ctrl+A', run: selectAll },
  { id: 'none', group: 'Select', label: 'Nothing', key: 'Ctrl+D', run: selectNone, when: st => !!st.sel },
  { id: 'rest', group: 'Select', label: 'All but what is selected', key: 'Ctrl+Shift+I', run: selectRest },
  { id: 'drawn', group: 'Select', label: 'What is drawn in the layer', run: selectDrawn },
  { id: 'grow', group: 'Select', label: 'A pixel more around it', run: () => growNow(1), when: st => !!st.sel, sep: true },
  { id: 'shrink', group: 'Select', label: 'A pixel less around it', run: () => growNow(-1), when: st => !!st.sel },
  { id: 'edge', group: 'Select', label: 'Its edge alone', run: edgeNow, when: st => !!st.sel },
  { id: 'snap', group: 'Select', label: 'Keep to the C64\'s cells', key: 'Shift+M', run: flip('snap'), on: st => st.snap, sep: true },

  { id: 'adjust', group: 'Picture', label: 'Adjust and dither…', icon: 'sliders', run: () => openOn('adjust') },
  { id: 'fix', group: 'Picture', label: 'Put right what the C64 has no room for…', icon: 'check', run: () => openPnt('fix') },
  { id: 'lift', group: 'Picture', label: 'What has no room as sprites on top', run: liftNowRest, when: st => paintKind(st.doc) !== 'sprites' && hasPaintBorder(st.doc) },
  { id: 'near', group: 'Picture', label: 'Draw as the C64 shows it', run: () => doPaint('As the C64 shows it', s => putRight(s.doc, shownFrame(), 'near')) },
  { id: 'mode', group: 'Picture', label: 'Another mode…', run: () => openPnt('mode'), when: st => modeOf(st.doc), sep: true },
  { id: 'size', group: 'Picture', label: 'Another size…', run: () => openPnt('size'), when: st => (paintKind(st.doc) === 'chars' && !st.doc.sheet) || !!st.doc.mat },
  { id: 'palette', group: 'Picture', label: 'Palette…', key: 'Ctrl+P', icon: 'palette', run: () => openPnt('palette') },
  { id: 'side', group: 'Picture', label: 'Sprites in the borders at the sides', run: () => openBorder('side'), on: st => st.doc.side, when: st => hasPaintBorder(st.doc) && !st.doc.mat, sep: true },
  { id: 'ends', group: 'Picture', label: 'Sprites in the borders above and below', run: () => openBorder('ends'), on: st => st.doc.ends, when: st => hasPaintBorder(st.doc) && !st.doc.mat },

  { id: 'layer', group: 'Layer', label: 'New layer', key: 'Shift+N', icon: 'blocks', run: () => newLayer(), when: st => !st.doc.mat },
  { id: 'sprites', group: 'Layer', label: 'New layer of hires sprites', run: () => newLayer(true), when: st => hasPaintBorder(st.doc) || !!st.doc.mat },
  { id: 'spritesmc', group: 'Layer', label: 'New layer of multicolour sprites', run: () => newLayer(true, true), when: st => hasPaintBorder(st.doc) || !!st.doc.mat },
  { id: 'copylayer', group: 'Layer', label: 'Copy the layer', key: 'Ctrl+J', icon: 'copy', run: copyTheLayer, when: st => !st.doc.mat || matRoomFor(st.doc) > 0 },
  { id: 'merge', group: 'Layer', label: 'Merge with the one under it', key: 'Ctrl+E', run: mergeTheLayer, when: st => st.doc.layers[0].id !== st.layer },
  { id: 'droplayer', group: 'Layer', label: 'Delete the layer', icon: 'trash', run: dropTheLayer, when: st => st.doc.layers.length > 1 },
  { id: 'layerup', group: 'Layer', label: 'Go to the one above', key: 'PageUp', run: () => layerBy(1), when: st => st.doc.layers.length > 1, sep: true },
  { id: 'layerdown', group: 'Layer', label: 'Go to the one below', key: 'PageDown', run: () => layerBy(-1), when: st => st.doc.layers.length > 1 },
  { id: 'raise', group: 'Layer', label: 'Move it up', key: 'Ctrl+PageUp', run: () => moveBy(1), when: st => st.doc.layers.length > 1 },
  { id: 'lower', group: 'Layer', label: 'Move it down', key: 'Ctrl+PageDown', run: () => moveBy(-1), when: st => st.doc.layers.length > 1 },
  { id: 'place', group: 'Layer', label: 'Point out where its sprites are', key: 'Shift+P', icon: 'target', run: placeByPointer, on: () => isPlacing(), when: over, sep: true },
  { id: 'still', group: 'Layer', label: 'The same in every frame', run: stillTheLayer, on: st => !!layer(st)?.still, when: many, sep: true },

  { id: 'play', group: 'Frames', label: 'Play and stop', key: 'Enter', icon: 'play', run: togglePaint, when: many },
  { id: 'prev', group: 'Frames', label: 'The frame before', key: ',', run: () => atFrame(stepFrame(-1)), when: many },
  { id: 'next', group: 'Frames', label: 'The frame after', key: '.', run: () => atFrame(stepFrame(1)), when: many },
  { id: 'first', group: 'Frames', label: 'The first frame', key: 'Shift+,', run: () => atFrame(framesOfClip()[0]), when: many },
  { id: 'last', group: 'Frames', label: 'The last frame', key: 'Shift+.', run: () => atFrame(framesOfClip()[1]), when: many },
  { id: 'frame', group: 'Frames', label: 'New frame, a copy of this', key: 'F', icon: 'film', run: () => newFrame(true), sep: true },
  { id: 'frameempty', group: 'Frames', label: 'New empty frame', key: 'Shift+F', run: () => newFrame(false) },
  { id: 'framefiles', group: 'Frames', label: 'Frames from files…', run: () => void addFilesAsFrames() },
  { id: 'dropframe', group: 'Frames', label: 'Delete the frame', key: 'Shift+Delete', icon: 'trash', run: dropFrames, when: many },
  { id: 'reverse', group: 'Frames', label: 'Turn their order round', run: () => doPaint('Turn the frames round', s => { const [a, b] = s.marked ? framesMarked(s) : framesOfClip(s); return reverseFrames(s.doc, a, b); }), when: many },
  { id: 'effect', group: 'Frames', label: 'Effects…', icon: 'effects', run: () => openOn('effect'), sep: true },
  { id: 'movement', group: 'Frames', label: 'Move over the frames…', icon: 'moves', run: () => openOn('move') },
  { id: 'clip', group: 'Frames', label: 'New clip of these frames…', run: () => openPnt('clip'), when: many },
  { id: 'onion', group: 'Frames', label: 'Show the frames before and after (onion skin)', key: 'U', run: flip('onion'), on: st => st.onion, when: many, sep: true },

  { id: 'in', group: 'View', label: 'Closer', key: '+', icon: 'zoomin', run: () => zoomSight('in') },
  { id: 'out', group: 'View', label: 'Further away', key: '-', icon: 'zoomout', run: () => zoomSight('out') },
  { id: 'fit', group: 'View', label: 'Fit in the window', key: 'Home', icon: 'expand', run: fitSight },
  { id: 'onsel', group: 'View', label: 'What is selected', key: 'Shift+Home', run: () => { const { sel } = paint(); if (sel) sightOn(sel); }, when: st => !!st.sel },
  { id: 'one', group: 'View', label: 'One to one', run: () => zoomSight(Math.max(1, Math.round(usePaintSight.getState().dpr))) },
  { id: 'cells', group: 'View', label: 'Lines between the cells', key: 'C', icon: 'grid', run: flip('cells'), on: st => st.cells, sep: true },
  { id: 'spritebox', group: 'View', label: 'A frame round the layer\'s sprites', key: 'Shift+S', run: flip('spriteBox'), on: st => st.spriteBox, when: over },
  { id: 'pixels', group: 'View', label: 'Lines between the pixels, when they are large', key: 'Shift+C', run: flip('pixels'), on: st => st.pixels },
  { id: 'border', group: 'View', label: 'The border shaded', key: 'Shift+B', run: () => setPaint({ border: paint().border === 'shade' ? 'plain' : 'shade' }), on: st => st.border === 'shade', when: st => hasPaintBorder(st.doc) },
  { id: 'marks', group: 'View', label: 'Mark where there are too many colours', key: 'Shift+K', run: flip('marks'), on: st => st.marks },
  { id: 'heat', group: 'View', label: 'How many colours each cell has', key: 'Shift+J', run: flip('heat'), on: st => st.heat, when: st => paintKind(st.doc) !== 'sprites' },
  { id: 'asdrawn', group: 'View', label: 'As it was drawn, without the C64\'s limits', key: 'N', run: () => setPaint({ view: paint().view === 'c64' ? 'drawn' : 'c64' }), on: st => st.view === 'drawn', sep: true },
  { id: 'tv', group: 'View', label: 'As on a TV', key: 'J', run: flip('tv'), on: st => st.tv },
  { id: 'only', group: 'View', label: 'The picture alone', key: '§', run: onlyPicture, on: st => !!st.folded.all, sep: true },
  { id: 'help', group: 'View', label: 'Paint\'s keys', key: 'F1', icon: 'help', run: () => openPnt('help') },

  { id: 'swap', group: 'Colours', label: 'The two colours change places', key: 'X', run: () => { const { a, b } = paint(); setPaint({ a: b, b: a }); } },
  { id: 'mix', group: 'Colours', label: 'Draw with both colours mixed', key: 'Shift+X', run: () => setPaint({ mix: !paint().mix }), on: st => st.mix },
  { id: 'nothing', group: 'Colours', label: 'Nothing as the first colour: see-through', key: '0', run: () => setPaint({ a: NONE }) },
  { id: 'smaller', group: 'Colours', label: 'A smaller tip', key: '[', run: () => size(-1) },
  { id: 'larger', group: 'Colours', label: 'A larger tip', key: ']', run: () => size(1) },
  { id: 'symx', group: 'Colours', label: 'Mirror left and right', key: 'Y', run: () => setPaint({ sym: { ...paint().sym, x: !paint().sym.x } }), on: st => st.sym.x },
  { id: 'symy', group: 'Colours', label: 'Mirror up and down', key: 'Shift+Y', run: () => setPaint({ sym: { ...paint().sym, y: !paint().sym.y } }), on: st => st.sym.y },
  { id: 'tile', group: 'Colours', label: 'Draw over the edges: what goes out at one side comes in at the other', key: 'Shift+T', run: flip('tile'), on: st => st.tile },
];
export const commandOf = (id: string): PntCommand => COMMANDS.find(c => c.id === id)!;
/* While a part beside the picture shows what it would make of it, these only look at the picture too; those open something else,
 * which the part is left for. */
const LOOKS = new Set(['play', 'prev', 'next', 'first', 'last', 'snap', 'onion']), OPENS = new Set(['new', 'open', 'convert', 'export', 'brushnew', 'adjust', 'fix', 'mode', 'size', 'palette', 'effect', 'movement', 'clip']);
/** A command done, if it can be now: whether it was. What a part beside the picture shows is no part of the picture yet: Undo
 *  leaves it, and what would change the picture waits. */
export function runPaint(id: string): boolean {
  const c = commandOf(id);
  if (c.when && !c.when(paint())) return false;
  if (onlyLooking() && c.group !== 'View' && c.group !== 'Colours' && !LOOKS.has(id)) {
    if (id === 'undo') { leaveDock(); return true; }
    if (!OPENS.has(id)) { heldBack(); return false; }
  }
  c.run();
  return true;
}

/** what the cells have no room for taken out as sprites over the picture */
function liftNowRest(): void {
  let left = 0, done = false;
  doPaint('What has no room as sprites', (s) => { const r = liftRest(s.doc, shownFrame()); if (!r) return null; done = true; left = r.left; return { doc: r.doc, layer: r.id }; });
  pntUi.toast(!done ? 'Everything that is drawn has room: there is nothing to lift' : left ? `It is in a layer of sprites now. ${left} places are left: there were no sprites for them` : 'It is in a layer of sprites now, and the picture under it has room for the rest', done && !left ? 'ok' : 'info');
}
