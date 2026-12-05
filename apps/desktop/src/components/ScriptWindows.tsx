/* The windows of the script that is running (spec 10.3, `gui`): each a small window inside Mimir's own, moved by its
 * head and sized by its corner, with the widgets the script put in it; its dialogs (questions the script waits for
 * the answer to); and the progress it says. What is done here is sent to the script's run (lib/scriptgui.ts), which
 * says what is to change. A widget the user types in keeps what is typed until the script sets its value. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { guiNumber, type GuiDialogSpec, type GuiFieldSpec, type GuiMenuItemSpec, type GuiNodeSpec, type GuiPointer } from '@mimir/core';
import { canvasLog, useScriptGui, watchCanvas, type GuiAsk, type GuiWin } from '../store/scriptgui';
import { answerGui, sendGui } from '../lib/scriptgui';
import { Icon } from '../lib/icons';
import { guiByteChar, guiColor, guiKeyMatches, guiNumberText } from '../lib/scriptgui-text';
import { cx } from '../lib/util';
import type { ContextMenuState, MenuItem } from '../lib/types';
import { ContextMenu } from './ContextMenu';

type Props = Record<string, unknown>;
/** what the user chose in a widget, kept with the window (the script's run is told with sendGui) */
const chose = (win: number, node: number, props: Props) => useScriptGui.getState().chose(win, node, props);
const str = (v: unknown): string => (v == null ? '' : String(v));
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** what a field shows: what the script last set (`rev` tells a new setting from the same value), then what is typed */
function useTyped<T>(value: T, rev: unknown): [T, (v: T) => void] {
  const [s, setS] = useState({ rev, value, v: value });
  if (s.rev !== rev || (rev === undefined && s.value !== value)) { const n = { rev, value, v: value }; setS(n); return [value, v => setS({ ...n, v })]; }
  return [s.v, v => setS({ ...s, v })];
}

/** a picture ({ width, height, pixels, palette }) as a canvas of its own (a colour each pixel; 255 is nothing) */
function pictureCanvas(w: number, h: number, pixels: Uint8Array, palette: string[] | null): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!, img = g.createImageData(w, h), rgb = new Map<number, [number, number, number]>();
  const of = (i: number): [number, number, number] => {
    let v = rgb.get(i);
    if (!v) { const hex = guiColor(palette ? palette[i] ?? 0 : i).replace('#', ''), full = hex.length <= 4 ? hex.split('').map(x => x + x).join('') : hex, n = parseInt(full.slice(0, 6), 16); v = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; rgb.set(i, v); }
    return v;
  };
  for (let i = 0; i < w * h && i < pixels.length; i++) {
    const p = pixels[i];
    if (p === 255) continue;
    const [r, gg, b] = of(p);
    img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
/** one drawing command of a script's canvas (core's script-gui.ts makes them) */
function paint(g: CanvasRenderingContext2D, c: unknown[], width: number, height: number, background: string): void {
  const n = (i: number) => Number(c[i]) || 0;
  switch (c[0]) {
    case 'clear': g.fillStyle = c[1] == null ? background : guiColor(c[1]); g.fillRect(0, 0, width, height); return;
    case 'rect':
      if (c[6]) { g.fillStyle = guiColor(c[5]); g.fillRect(n(1), n(2), n(3), n(4)); }
      else { g.strokeStyle = guiColor(c[5]); g.lineWidth = n(7) || 1; g.strokeRect(n(1) + 0.5, n(2) + 0.5, n(3) - 1, n(4) - 1); }
      return;
    case 'line': g.strokeStyle = guiColor(c[5]); g.lineWidth = n(6) || 1; g.lineCap = 'square'; g.beginPath(); g.moveTo(n(1) + 0.5, n(2) + 0.5); g.lineTo(n(3) + 0.5, n(4) + 0.5); g.stroke(); return;
    case 'circle':
      g.beginPath(); g.arc(n(1) + 0.5, n(2) + 0.5, n(3), 0, Math.PI * 2);
      if (c[5]) { g.fillStyle = guiColor(c[4]); g.fill(); } else { g.strokeStyle = guiColor(c[4]); g.lineWidth = n(6) || 1; g.stroke(); }
      return;
    case 'text':
      g.fillStyle = guiColor(c[4]); g.textBaseline = 'top'; g.textAlign = (c[8] as CanvasTextAlign) ?? 'left';
      g.font = `${c[7] ? '600 ' : ''}${n(5) || 12}px ${c[6] ? 'JetBrains Mono, monospace' : 'IBM Plex Sans, sans-serif'}`;
      str(c[3]).split('\n').forEach((line, i) => g.fillText(line, n(1), n(2) + i * (n(5) || 12) * 1.25));
      return;
    case 'image': {
      if (!(c[5] instanceof Uint8Array)) return;
      const s = n(8) || 1;
      g.imageSmoothingEnabled = false;
      g.drawImage(pictureCanvas(n(3), n(4), c[5], (c[6] as string[] | null) ?? null), n(1), n(2), n(3) * s, n(4) * s);
      return;
    }
    default: return;
  }
}
const pointerOf = (e: { clientX: number; clientY: number; button: number; buttons: number; shiftKey: boolean; ctrlKey: boolean; altKey: boolean }, el: HTMLElement, w: number, h: number): GuiPointer => {
  const r = el.getBoundingClientRect();
  return { x: Math.max(0, Math.min(w - 1, Math.floor((e.clientX - r.left) / Math.max(1, r.width) * w))), y: Math.max(0, Math.min(h - 1, Math.floor((e.clientY - r.top) / Math.max(1, r.height) * h))), button: e.button, buttons: e.buttons, shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey };
};

function CanvasWidget({ win, node, p, style, common }: WidgetProps) {
  const ref = useRef<HTMLCanvasElement>(null), done = useRef({ epoch: -1, n: 0 });
  const w = num(p.width, 320), h = num(p.height, 200), scale = num(p.scale, 1), bg = guiColor(p.background);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const draw = (all: boolean) => {
      const g = el.getContext('2d'), log = canvasLog(node.id);
      if (!g) return;
      if (all || !log || log.epoch !== done.current.epoch) { g.fillStyle = bg; g.fillRect(0, 0, w, h); done.current = { epoch: log?.epoch ?? -1, n: 0 }; }
      if (!log) return;
      for (let i = done.current.n; i < log.cmds.length; i++) paint(g, log.cmds[i], w, h, bg);
      done.current.n = log.cmds.length;
    };
    draw(true);
    return watchCanvas(node.id, () => draw(false));
  }, [node.id, w, h, bg]);
  const tell = (name: string, e: RPointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>, key?: string, delta?: number) =>
    sendGui({ t: 'event', win, node: node.id, name, at: { ...pointerOf(e, e.currentTarget, w, h), ...(delta != null ? { delta } : {}) } }, key);
  return (
    <canvas ref={ref} {...common} className={cx('sg-canvas', !p.smooth && 'pixels')} width={w} height={h}
      style={{ ...style, width: Math.round(w * scale), height: Math.round(h * scale), cursor: str(p.cursor) || 'default' }}
      onClick={e => tell('click', e)}
      onPointerDown={p.downs ? e => { e.currentTarget.setPointerCapture(e.pointerId); tell('down', e); } : undefined}
      onPointerUp={p.ups ? e => tell('up', e) : undefined}
      onPointerMove={p.moves ? e => tell('move', e, `move:${node.id}`) : undefined}
      onWheel={p.wheels ? e => tell('wheel', e, undefined, Math.sign(e.deltaY)) : undefined} />
  );
}
function ImageWidget({ win, node, p, style, common }: WidgetProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const img = p.image as { width: number; height: number; pixels: Uint8Array; palette: string[] | null } | undefined, scale = num(p.scale, 1);
  useEffect(() => {
    const el = ref.current, g = el?.getContext('2d');
    if (!el || !g || !img) return;
    g.clearRect(0, 0, img.width, img.height);
    g.drawImage(pictureCanvas(img.width, img.height, img.pixels, img.palette), 0, 0);
  }, [img]);
  if (!img) return null;
  return <canvas ref={ref} {...common} className={cx('sg-canvas', !p.smooth && 'pixels')} width={img.width} height={img.height} style={{ ...style, width: Math.round(img.width * scale), height: Math.round(img.height * scale) }}
    onClick={e => sendGui({ t: 'event', win, node: node.id, name: 'click', at: pointerOf(e, e.currentTarget, img.width, img.height) })} />;
}

interface WidgetProps { win: number; node: GuiNodeSpec; p: Props; style: CSSProperties; common: { 'data-gui': string; 'data-name'?: string; title?: string } }
const LINE = 20;

function Labeled({ label, children, common, style, row }: { label: unknown; children: ReactNode; common: WidgetProps['common']; style: CSSProperties; row?: boolean }) {
  return <label {...common} className={cx('sg-field', row && 'row')} style={style}>{str(label) && <span className="sg-label">{str(label)}</span>}{children}</label>;
}

function InputWidget({ win, node, p, style, common }: WidgetProps) {
  const [v, setV] = useTyped(str(p.value), p.rev);
  return <Labeled label={p.label} common={common} style={style}>
    <input className={cx('sg-input', !!p.mono && 'mono')} type={p.password ? 'password' : 'text'} value={v} placeholder={str(p.placeholder)} disabled={!p.enabled} spellCheck={false} data-node={node.id}
      onChange={e => { setV(e.target.value); sendGui({ t: 'event', win, node: node.id, name: 'change', value: e.target.value }, `change:${node.id}`); }}
      onKeyDown={e => { if (e.key === 'Enter') sendGui({ t: 'event', win, node: node.id, name: 'enter' }); }} />
  </Labeled>;
}
function TextareaWidget({ win, node, p, style, common }: WidgetProps) {
  const [v, setV] = useTyped(str(p.value), p.rev);
  return <Labeled label={p.label} common={common} style={style}>
    <textarea className={cx('sg-input', 'sg-area', !!p.mono && 'mono')} rows={num(p.lines, 4)} value={v} placeholder={str(p.placeholder)} disabled={!p.enabled} spellCheck={false} data-node={node.id}
      onChange={e => { setV(e.target.value); sendGui({ t: 'event', win, node: node.id, name: 'change', value: e.target.value }, `change:${node.id}`); }} />
  </Labeled>;
}
/** a number or an address: what is typed goes to the script when the field is left or Enter is pressed (it reads it,
 *  and says the value back as it is written) */
function NumberWidget({ win, node, p, style, common }: WidgetProps) {
  const address = node.kind === 'address';
  const shownText = address ? (p.value == null ? '' : guiNumberText(p.value, true, 4)) : guiNumberText(p.value, !!p.hex, num(p.digits));
  const [v, setV] = useTyped(shownText, p.rev);
  const sent = useRef(shownText);
  const commit = (text: string) => { if (text === sent.current) return; sent.current = text; sendGui({ t: 'event', win, node: node.id, name: 'change', value: text }); };
  useEffect(() => { sent.current = shownText; }, [shownText, p.rev]);
  // a step is from the number the field shows: the script's answer to the step before it may not have come yet
  const step = (by: number) => {
    if (address || typeof p.value !== 'number') return;
    let n = (guiNumber(v, !!p.hex) ?? p.value) + by * num(p.step, 1);
    if (typeof p.min === 'number') n = Math.max(p.min, n);
    if (typeof p.max === 'number') n = Math.min(p.max, n);
    const next = guiNumberText(n, !!p.hex, num(p.digits)); setV(next); commit(next);
  };
  return <Labeled label={p.label} common={{ ...common, title: str(p.error) || common.title }} style={style}>
    <input className={cx('sg-input', 'mono', 'sg-num', !!p.error && 'bad')} type="text" value={v} disabled={!p.enabled} spellCheck={false} data-node={node.id} aria-invalid={!!p.error}
      onChange={e => setV(e.target.value)} onBlur={() => commit(v)}
      onKeyDown={e => {
        if (e.key === 'Enter') { commit(v); sendGui({ t: 'event', win, node: node.id, name: 'enter' }); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); step(1); } else if (e.key === 'ArrowDown') { e.preventDefault(); step(-1); }
      }} />
    {!!p.error && <span className="sg-error">{str(p.error)}</span>}
  </Labeled>;
}
function SliderWidget({ win, node, p, style, common }: WidgetProps) {
  const v = num(p.value);
  return <Labeled label={p.label} common={common} style={style}>
    <span className="sg-slider">
      <input type="range" min={num(p.min)} max={num(p.max, 100)} step={num(p.step, 1)} value={v} disabled={!p.enabled} data-node={node.id}
        onChange={e => { const x = Number(e.target.value); chose(win, node.id, { value: x }); sendGui({ t: 'event', win, node: node.id, name: 'change', value: x }, `change:${node.id}`); }} />
      {!!p.show && <output className="mono">{v}</output>}
    </span>
  </Labeled>;
}
function ListWidget({ win, node, p, style, common }: WidgetProps) {
  const items = (p.items as string[] | undefined) ?? [];
  const sel = num(p.selected, -1);
  const pick = (i: number) => { if (i < 0 || i >= items.length) return; chose(win, node.id, { selected: i }); sendGui({ t: 'event', win, node: node.id, name: 'change', value: i }); };
  return <div {...common} className={cx('sg-list', !!p.mono && 'mono')} role="listbox" tabIndex={p.enabled ? 0 : -1} aria-disabled={!p.enabled} data-node={node.id} style={{ height: num(p.lines, 8) * LINE + 2, ...style }}
    onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); pick(Math.min(items.length - 1, sel + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); pick(Math.max(0, sel - 1)); } else if (e.key === 'Enter' && sel >= 0) sendGui({ t: 'event', win, node: node.id, name: 'open', value: sel }); }}>
    {items.map((t, i) => <div key={i} role="option" aria-selected={i === sel} className={cx('sg-row', i === sel && 'on')} onClick={() => { if (p.enabled) pick(i); }} onDoubleClick={() => { if (p.enabled) sendGui({ t: 'event', win, node: node.id, name: 'open', value: i }); }}>{t || ' '}</div>)}
  </div>;
}
function TableWidget({ win, node, p, style, common }: WidgetProps) {
  const cols = (p.columns as { title: string; width: number | null; align: string; mono: boolean }[] | undefined) ?? [], rows = (p.rows as (string | number | boolean)[][] | undefined) ?? [];
  const sel = num(p.selected, -1);
  const [sort, setSort] = useState<{ col: number; up: boolean } | null>(null);
  const order = rows.map((_, i) => i);
  if (sort && p.sortable) order.sort((a, b) => { const x = rows[a][sort.col], y = rows[b][sort.col], c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true }); return (sort.up ? c : -c) || a - b; });
  const pick = (i: number) => { chose(win, node.id, { selected: i }); sendGui({ t: 'event', win, node: node.id, name: 'select', value: i }); };
  const move = (by: number) => { if (!order.length) return; const at = order.indexOf(sel), next = order[Math.max(0, Math.min(order.length - 1, at < 0 ? 0 : at + by))]; pick(next); };
  return <div {...common} className="sg-table" tabIndex={p.enabled ? 0 : -1} data-node={node.id} style={{ height: (num(p.lines, 10) + 1) * (LINE + 2) + 2, ...style }}
    onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); } else if (e.key === 'Enter' && sel >= 0) sendGui({ t: 'event', win, node: node.id, name: 'open', value: sel }); }}>
    <table>
      <thead><tr>{cols.map((c, i) => <th key={i} style={{ width: c.width ?? undefined, textAlign: c.align as 'left' }} className={cx(!!p.sortable && 'sortable')}
        onClick={p.sortable ? () => setSort(s => (s?.col === i ? (s.up ? { col: i, up: false } : null) : { col: i, up: true })) : undefined}>{c.title}{sort?.col === i && <span className="sg-sort">{sort.up ? '▲' : '▼'}</span>}</th>)}</tr></thead>
      <tbody>{order.map(i => <tr key={i} aria-selected={i === sel} className={cx(i === sel && 'on')} onClick={() => { if (p.enabled) pick(i); }} onDoubleClick={() => { if (p.enabled) sendGui({ t: 'event', win, node: node.id, name: 'open', value: i }); }}>
        {cols.map((c, k) => <td key={k} className={cx(c.mono && 'mono')} style={{ textAlign: c.align as 'left' }}>{typeof rows[i][k] === 'boolean' ? (rows[i][k] ? '✓' : '') : str(rows[i][k])}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}
interface TreeNode { id: number; text: string; open: boolean; children: TreeNode[] }
function TreeWidget({ win, node, p, style, common }: WidgetProps) {
  const nodes = (p.nodes as TreeNode[] | undefined) ?? [];
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const sel = p.selected == null ? -1 : num(p.selected, -1);
  const isOpen = (n: TreeNode) => open[n.id] ?? n.open;
  const rows = (list: TreeNode[], depth: number): ReactNode[] => list.flatMap(n => [
    <div key={n.id} role="treeitem" aria-selected={n.id === sel} aria-expanded={n.children.length ? isOpen(n) : undefined} className={cx('sg-row', n.id === sel && 'on')} style={{ paddingLeft: 6 + depth * 14 }}
      onClick={() => { if (!p.enabled) return; chose(win, node.id, { selected: n.id }); sendGui({ t: 'event', win, node: node.id, name: 'select', value: n.id }); }}
      onDoubleClick={() => { if (p.enabled) sendGui({ t: 'event', win, node: node.id, name: 'open', value: n.id }); }}>
      <span className={cx('sg-twist', !n.children.length && 'none')} onClick={e => { e.stopPropagation(); setOpen(o => ({ ...o, [n.id]: !isOpen(n) })); sendGui({ t: 'event', win, node: node.id, name: 'toggle', value: n.id }); }}>{n.children.length ? (isOpen(n) ? '▾' : '▸') : ''}</span>{n.text}
    </div>,
    ...(n.children.length && isOpen(n) ? rows(n.children, depth + 1) : []),
  ]);
  return <div {...common} className="sg-list sg-tree" role="tree" tabIndex={p.enabled ? 0 : -1} data-node={node.id} style={{ height: num(p.lines, 10) * LINE + 2, ...style }}>{rows(nodes, 0)}</div>;
}
function HexWidget({ win, node, p, style, common }: WidgetProps) {
  const bytes = p.bytes instanceof Uint8Array ? p.bytes : new Uint8Array(0), cols = Math.max(1, num(p.columns, 16)), start = num(p.start), as = str(p.text) || 'petscii';
  const sel = p.selected == null ? -1 : num(p.selected, -1);
  const pick = (a: number) => { if (!p.enabled) return; chose(win, node.id, { selected: a }); sendGui({ t: 'event', win, node: node.id, name: 'select', value: a }); };
  const lines: ReactNode[] = [];
  for (let o = 0; o < bytes.length; o += cols) {
    const row = bytes.subarray(o, o + cols);
    lines.push(<div key={o} className="sg-hex-row">
      <span className="sg-hex-addr">{(start + o).toString(16).padStart(4, '0')}</span>
      <span className="sg-hex-bytes">{Array.from(row, (b, i) => <span key={i} data-addr={start + o + i} className={cx('sg-hex-b', start + o + i === sel && 'on')} onClick={() => pick(start + o + i)}>{b.toString(16).padStart(2, '0')}</span>)}</span>
      {as !== 'none' && <span className="sg-hex-text">{Array.from(row, b => guiByteChar(b, as)).join('')}</span>}
    </div>);
  }
  return <div {...common} className="sg-hex mono" data-node={node.id} style={{ height: num(p.lines, 8) * 18 + 6, ...style }}>{lines}</div>;
}
function TextWidget({ node, p, style, common }: WidgetProps) {
  const ref = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => { if (p.tail && ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [p.text, p.tail]);
  const lines = num(p.lines);
  return <pre ref={ref} {...common} className={cx('sg-text', !!p.mono && 'mono', !!p.wrap && 'wrap', lines > 0 && 'boxed')} data-node={node.id} style={{ ...(lines > 0 ? { height: lines * 17 + 10 } : {}), ...style }}>{str(p.text)}</pre>;
}
function TabsWidget({ win, node, p, style, common }: WidgetProps) {
  const kids = node.children ?? [];
  const sel = Math.max(0, Math.min(kids.length - 1, num(p.selected)));
  const cur = kids[sel] ?? kids[0];
  return <div {...common} className="sg-tabs" style={style}>
    <div className="sg-tabstrip" role="tablist">{kids.map((k, i) => <button key={k.id} role="tab" aria-selected={i === sel} className={cx('sg-tab', i === sel && 'on')} disabled={!p.enabled || !k.props.enabled}
      onClick={() => { chose(win, node.id, { selected: i }); sendGui({ t: 'event', win, node: node.id, name: 'change', value: i }); }}>{str(k.props.title)}</button>)}</div>
    {cur && <Widget key={cur.id} win={win} node={cur} />}
  </div>;
}

const FLEX: Record<string, string> = { start: 'flex-start', end: 'flex-end', center: 'center', stretch: 'stretch', baseline: 'baseline', between: 'space-between' };

/** a widget of a script's window, by its kind */
function Widget({ win, node }: { win: number; node: GuiNodeSpec }) {
  const p = node.props;
  if (p.visible === false) return null;
  const style: CSSProperties = {
    ...(p.width != null && node.kind !== 'canvas' ? { width: num(p.width), flex: 'none' } : {}), ...(p.height != null && node.kind !== 'canvas' ? { height: num(p.height) } : {}),
    ...(num(p.grow) > 0 ? { flex: `${num(p.grow)} 1 0`, minWidth: 0, minHeight: 0 } : {}), ...(num(p.span, 1) > 1 ? { gridColumn: `span ${num(p.span, 1)}` } : {}),
  };
  const common: WidgetProps['common'] = { 'data-gui': node.kind, ...(p.name ? { 'data-name': str(p.name) } : {}), ...(p.tooltip ? { title: str(p.tooltip) } : {}) };
  const w: WidgetProps = { win, node, p, style, common };
  const off = !p.enabled;
  const kids = () => (node.children ?? []).map(k => <Widget key={k.id} win={win} node={k} />);
  const click = () => sendGui({ t: 'event', win, node: node.id, name: 'click' });
  switch (node.kind) {
    case 'column': case 'tab':
      return <div {...common} className={cx('sg-col', !!p.scroll && 'scroll')} role={node.kind === 'tab' ? 'tabpanel' : undefined} style={{ gap: num(p.gap, 8), padding: num(p.pad), alignItems: FLEX[str(p.align)] ?? 'stretch', ...style }}>{kids()}</div>;
    case 'row':
      return <div {...common} className="sg-rowbox" style={{ gap: num(p.gap, 8), alignItems: FLEX[str(p.align)] ?? 'center', justifyContent: FLEX[str(p.justify)] ?? 'flex-start', flexWrap: p.wrap ? 'wrap' : 'nowrap', ...style }}>{kids()}</div>;
    case 'group':
      return <fieldset {...common} className="sg-group" disabled={off} style={style}>{str(p.title) && <legend>{str(p.title)}</legend>}<div className="sg-col" style={{ gap: num(p.gap, 8) }}>{kids()}</div></fieldset>;
    case 'grid':
      return <div {...common} className="sg-grid" style={{ gap: num(p.gap, 8), gridTemplateColumns: Array.isArray(p.columns) ? (p.columns as string[]).join(' ') : `repeat(${num(p.columns, 2)}, minmax(0, 1fr))`, ...style }}>{kids()}</div>;
    case 'tabs': return <TabsWidget {...w} />;
    case 'label': return <span {...common} className={cx('sg-lbl', !!p.bold && 'bold', !!p.dim && 'dim', !!p.mono && 'mono', !!p.wrap && 'wrap')} style={{ ...(p.color != null ? { color: guiColor(p.color) } : {}), ...style }}>{str(p.text)}</span>;
    case 'heading': return <div {...common} className="sg-heading" role="heading" aria-level={3} style={style}>{str(p.text)}</div>;
    case 'text': return <TextWidget {...w} />;
    case 'button': return <button {...common} className={cx('btn', 'sg-btn', !!p.primary && 'primary', !!p.danger && 'badish')} disabled={off} data-node={node.id} style={style} onClick={click}>{str(p.text)}</button>;
    case 'link': return <button {...common} className="sg-link" disabled={off} data-node={node.id} style={style} onClick={click}>{str(p.text)}</button>;
    case 'checkbox': return <CheckWidget {...w} />;
    case 'radio': {
      const opts = (p.options as string[] | undefined) ?? [];
      return <div {...common} className={cx('sg-field', 'sg-radio', !!p.row && 'across')} role="radiogroup" aria-label={str(p.label)} style={style}>{str(p.label) && <span className="sg-label">{str(p.label)}</span>}
        <span className="sg-radios">{opts.map((t, i) => <label key={i} className="sg-check"><input type="radio" name={`sg-${node.id}`} checked={i === p.index} disabled={off} onChange={() => { chose(win, node.id, { index: i }); sendGui({ t: 'event', win, node: node.id, name: 'change', value: i }); }} /><span>{t}</span></label>)}</span></div>;
    }
    case 'select': {
      const opts = (p.options as string[] | undefined) ?? [];
      return <Labeled label={p.label} common={common} style={style}><select className="sg-input" value={num(p.index, -1)} disabled={off} data-node={node.id} onChange={e => { chose(win, node.id, { index: Number(e.target.value) }); sendGui({ t: 'event', win, node: node.id, name: 'change', value: Number(e.target.value) }); }}>
        {num(p.index, -1) < 0 && <option value={-1} />}{opts.map((t, i) => <option key={i} value={i}>{t}</option>)}</select></Labeled>;
    }
    case 'input': return <InputWidget {...w} />;
    case 'textarea': return <TextareaWidget {...w} />;
    case 'number': case 'address': return <NumberWidget {...w} />;
    case 'slider': return <SliderWidget {...w} />;
    case 'progress': return <div {...common} className="sg-progress" role="progressbar" aria-valuenow={p.value == null ? undefined : Math.round(num(p.value) * 100)} style={style}><div className={cx('sg-bar', p.value == null && 'busy')}><i style={{ width: p.value == null ? undefined : `${Math.round(num(p.value) * 100)}%` }} /></div>{str(p.text) && <span>{str(p.text)}</span>}</div>;
    case 'list': return <ListWidget {...w} />;
    case 'table': return <TableWidget {...w} />;
    case 'tree': return <TreeWidget {...w} />;
    case 'hex': return <HexWidget {...w} />;
    case 'canvas': return <CanvasWidget {...w} />;
    case 'image': return <ImageWidget {...w} />;
    case 'separator': return <hr {...common} className="sg-sep" style={style} />;
    case 'space': return <span {...common} className="sg-space" style={{ flex: `0 0 ${num(p.size, 8)}px`, ...style }} />;
    default: return null;
  }
}
function CheckWidget({ win, node, p, style, common }: WidgetProps) {
  return <label {...common} className="sg-check" style={style}><input type="checkbox" checked={!!p.value} disabled={!p.enabled} data-node={node.id} onChange={e => { chose(win, node.id, { value: e.target.checked }); sendGui({ t: 'event', win, node: node.id, name: 'change', value: e.target.checked }); }} /><span>{str(p.text)}</span></label>;
}

/** a script's menu as the app's menus take it */
const menuItems = (items: readonly GuiMenuItemSpec[], run: (id: number) => void): MenuItem[] => items.map((m): MenuItem => (m.sep ? { sep: true }
  : m.children ? { label: m.text, children: menuItems(m.children, run) }
    : { label: m.text, ...(m.key ? { key: m.key } : {}), ...(m.checked != null ? { checked: m.checked } : {}), run: () => { if (m.enabled) run(m.id); } }));
const flatMenu = (items: readonly GuiMenuItemSpec[]): GuiMenuItemSpec[] => items.flatMap(m => [m, ...(m.children ? flatMenu(m.children) : [])]);

/** `rank`: how many of the script's windows are behind it */
function ScriptWindow({ w, rank, front, onMenu }: { w: GuiWin; rank: number; front: boolean; onMenu: (m: ContextMenuState) => void }) {
  const { raise, place } = useScriptGui.getState();
  const el = useRef<HTMLDivElement>(null), f = w.frame, id = f.id;
  // a new window has the keys (its menu's keys work, and nothing typed goes to what is behind it)
  useEffect(() => { el.current?.focus({ preventScroll: true }); }, []);
  // the widget the script asked to have the keys
  useEffect(() => {
    if (!w.focus) return;
    const target = w.focus.node == null ? el.current : el.current?.querySelector<HTMLElement>(`[data-node="${w.focus.node}"]`);
    target?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.focus?.n]);
  /** the head dragged moves it, the corner sizes it: the script is told when the button is let go */
  const drag = (e: RPointerEvent<HTMLElement>, size: boolean) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const box = el.current!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, start = { x: w.x, y: w.y, width: box.width, height: box.height };
    let last = start;
    const move = (m: PointerEvent) => {
      const dx = m.clientX - x0, dy = m.clientY - y0;
      last = size ? { ...start, width: Math.max(160, Math.round(start.width + dx)), height: Math.max(80, Math.round(start.height + dy)) }
        : { ...start, x: Math.max(-start.width + 60, Math.min(window.innerWidth - 60, Math.round(start.x + dx))), y: Math.max(0, Math.min(window.innerHeight - 30, Math.round(start.y + dy))) };
      place(id, size ? { width: last.width, height: last.height } : { x: last.x, y: last.y });
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (last !== start) sendGui({ t: 'frame', win: id, x: last.x, y: last.y, width: Math.round(last.width), height: Math.round(last.height) }, `frame:${id}`);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const keys = (e: RKeyboardEvent<HTMLDivElement>) => {
    // (the keys pressed in a script's window are its own: Mimir's do not act on the program behind it)
    e.stopPropagation();
    const item = flatMenu(f.menus).find(m => m.key && m.enabled && !m.children && guiKeyMatches(m.key, e));
    if (item) { e.preventDefault(); sendGui({ t: 'menu', win: id, item: item.id }); return; }
    if (!f.keys) return;
    const typing = !!(e.target as HTMLElement).closest('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select');
    if (typing && e.key.length === 1 && !e.ctrlKey && !e.altKey) return;
    if (typing && /^(Backspace|Delete|Enter|Tab|Home|End|Arrow)/.test(e.key)) return;
    if (/^(Shift|Control|Alt|Meta)$/.test(e.key)) return;
    sendGui({ t: 'key', win: id, key: e.key, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
  };
  return <>
    {f.modal && <div className="sg-modal-back" style={{ zIndex: rank * 2 + 1 }} />}
    <div ref={el} className={cx('sg-win', front && 'front')} role="dialog" aria-label={f.title} aria-modal={f.modal || undefined} tabIndex={-1} data-gui-window={id}
      style={{ left: w.x, top: w.y, width: w.width, ...(w.height != null ? { height: w.height } : {}), maxHeight: `calc(100vh - ${Math.max(0, w.y)}px - 4px)`, zIndex: rank * 2 + 2 }} onPointerDownCapture={() => raise(id)} onKeyDown={keys}>
      <div className="sg-head" onPointerDown={e => drag(e, false)}>
        <Icon name="script" size={13} /><span className="sg-title">{f.title}</span>
        {f.closable && <button className="icon-btn sg-x" aria-label="Close the window" title="Close the window" onClick={() => sendGui({ t: 'close', win: id })}><Icon name="x" size={13} /></button>}
      </div>
      {f.menus.length > 0 && <div className="sg-menubar" role="menubar">{f.menus.map(m => <button key={m.id} role="menuitem" className="sg-menu" disabled={!m.enabled}
        onClick={e => { const r = e.currentTarget.getBoundingClientRect(); onMenu({ x: Math.round(r.left), y: Math.round(r.bottom + 2), items: menuItems(m.children ?? [], item => sendGui({ t: 'menu', win: id, item })) }); }}>{m.text}</button>)}</div>}
      <div className="sg-body"><Widget win={id} node={w.root} /></div>
      {f.status && <div className="sg-status" role="status">{f.status}</div>}
      {f.resizable && <div className="sg-grip" onPointerDown={e => drag(e, true)} aria-hidden="true" />}
    </div>
  </>;
}

/** a number of a form as it is typed */
const fieldStart = (f: GuiFieldSpec): string | boolean => (f.type === 'check' ? !!f.value : f.type === 'number' ? guiNumberText(f.value, !!f.hex) : str(f.value));

function Dialog({ ask }: { ask: GuiAsk }) {
  const d = ask.dialog, id = ask.id;
  const [text, setText] = useState(d.kind === 'prompt' ? d.value : '');
  const [values, setValues] = useState<Record<string, string | boolean>>(() => (d.kind === 'form' ? Object.fromEntries(d.fields.map(f => [f.key, fieldStart(f)])) : {}));
  const [pick, setPick] = useState(0);
  const first = useRef<HTMLElement | null>(null);
  useEffect(() => { first.current?.focus(); if (first.current instanceof HTMLInputElement) first.current.select(); }, []);
  if (d.kind === 'open' || d.kind === 'save' || d.kind === 'menu') return null;
  const cancel = () => answerGui(id, d.kind === 'confirm' ? false : d.kind === 'alert' ? true : null);
  const ok = () => answerGui(id, d.kind === 'alert' || d.kind === 'confirm' ? true : d.kind === 'prompt' ? text : d.kind === 'choose' ? pick : values);
  const set = (k: string, v: string | boolean) => setValues(s => ({ ...s, [k]: v }));
  const focusFirst = (e: HTMLElement | null) => { if (e && !first.current) first.current = e; };
  return (
    <div className="modal-back sg-ask-back" onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') cancel(); else if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); ok(); } }}>
      <div className="modal sg-ask" role="dialog" aria-modal="true" aria-label={d.title} data-gui-dialog={d.kind}>
        <div className="modal-head"><span>{d.title}</span><button className="icon-btn" onClick={cancel} aria-label="Close"><Icon name="x" /></button></div>
        <div className="modal-body">
          {d.text && <p className="sg-ask-text">{d.text}</p>}
          {d.kind === 'prompt' && <input ref={focusFirst} className="sg-input" value={text} placeholder={d.placeholder} spellCheck={false} aria-label={d.text || d.title} onChange={e => setText(e.target.value)} />}
          {d.kind === 'choose' && <div className="sg-list sg-ask-list" role="listbox" tabIndex={0} ref={focusFirst}
            onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setPick(i => Math.min(d.items.length - 1, i + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setPick(i => Math.max(0, i - 1)); } }}>
            {d.items.map((t, i) => <div key={i} role="option" aria-selected={i === pick} className={cx('sg-row', i === pick && 'on')} onClick={() => setPick(i)} onDoubleClick={() => answerGui(id, i)}>{t || ' '}</div>)}</div>}
          {d.kind === 'form' && <div className="sg-form">{d.fields.map((f, i) => (f.type === 'check'
            ? <label key={f.key} className="sg-check"><input ref={i === 0 ? focusFirst : undefined} type="checkbox" checked={!!values[f.key]} onChange={e => set(f.key, e.target.checked)} /><span>{f.label}</span></label>
            : <label key={f.key} className="sg-field"><span className="sg-label">{f.label}</span>
              {f.type === 'select' ? <select ref={i === 0 ? focusFirst : undefined} className="sg-input" value={str(values[f.key])} onChange={e => set(f.key, e.target.value)}>{(f.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}</select>
                : f.type === 'area' ? <textarea ref={i === 0 ? focusFirst : undefined} className="sg-input sg-area mono" rows={5} value={str(values[f.key])} spellCheck={false} onChange={e => set(f.key, e.target.value)} />
                  : <input ref={i === 0 ? focusFirst : undefined} className={cx('sg-input', f.type === 'number' && 'mono')} value={str(values[f.key])} placeholder={f.placeholder} spellCheck={false} onChange={e => set(f.key, e.target.value)} />}
            </label>))}</div>}
        </div>
        <div className="modal-foot">
          <span style={{ flex: 1 }} />
          {d.kind !== 'alert' && <button className="btn" onClick={cancel}>{d.kind === 'confirm' ? d.no : 'Cancel'}</button>}
          <button className="btn primary" ref={d.kind === 'alert' || d.kind === 'confirm' ? focusFirst : undefined} onClick={ok}>{d.kind === 'confirm' ? d.yes : d.kind === 'alert' ? d.ok : d.kind === 'form' ? d.ok : 'OK'}</button>
        </div>
      </div>
    </div>
  );
}

/** A menu the script asked for (gui.menu): where the pointer is, or where it said; closing it without a choice answers
 *  with none. */
function PopupMenu({ ask, at }: { ask: GuiAsk & { dialog: Extract<GuiDialogSpec, { kind: 'menu' }> }; at: { x: number; y: number } }) {
  const chose = useRef(false);
  const [menu] = useState<ContextMenuState>(() => ({ x: ask.dialog.x ?? at.x, y: ask.dialog.y ?? at.y, items: menuItems(ask.dialog.items, item => { chose.current = true; answerGui(ask.id, item); }) }));
  // (the menu closes before the item chosen runs: none is answered only when nothing was chosen by then)
  return <ContextMenu menu={menu} onClose={() => { window.setTimeout(() => { if (!chose.current) { chose.current = true; answerGui(ask.id, null); } }, 0); }} />;
}

/** The running script's windows, dialogs and progress, over Mimir's window. `onStop`: Stop on the progress. */
export function ScriptWindows({ onStop }: { onStop?: () => void }) {
  const { wins, asks, progress, top } = useScriptGui();
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const pointer = useRef({ x: 200, y: 200 });
  useEffect(() => {
    const m = (e: PointerEvent) => { pointer.current = { x: e.clientX, y: e.clientY }; };
    window.addEventListener('pointermove', m, true); window.addEventListener('pointerdown', m, true);
    return () => { window.removeEventListener('pointermove', m, true); window.removeEventListener('pointerdown', m, true); };
  }, []);
  // (a window's menu goes with its windows)
  useEffect(() => { if (!wins.length) setMenu(null); }, [wins.length]);
  if (!wins.length && !asks.length && !progress) return null;
  const ask = asks[0], byZ = [...wins].sort((a, b) => a.z - b.z);
  return (
    <div className="sg-layer" data-script-windows={wins.length}>
      {wins.map(w => <ScriptWindow key={w.frame.id} w={w} rank={byZ.indexOf(w)} front={w.z === top} onMenu={setMenu} />)}
      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
      {ask && ask.dialog.kind === 'menu' ? <PopupMenu key={ask.id} ask={ask as GuiAsk & { dialog: Extract<GuiDialogSpec, { kind: 'menu' }> }} at={pointer.current} /> : ask ? <Dialog key={ask.id} ask={ask} /> : null}
      {progress && <div className="sg-run-progress" role="status" aria-label="Script progress">
        <div className={cx('sg-bar', progress.value == null && 'busy')}><i style={{ width: progress.value == null ? undefined : `${Math.round(progress.value * 100)}%` }} /></div>
        <span>{progress.text || (progress.value == null ? 'The script is working' : `${Math.round(progress.value * 100)}%`)}</span>
        {onStop && <button className="btn tiny" onClick={onStop}>Stop</button>}
      </div>}
    </div>
  );
}
