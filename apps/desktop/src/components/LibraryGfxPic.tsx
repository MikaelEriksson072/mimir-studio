/* A picture of characters or sprites of the library (spec 10.6, Mimirs bildfiler), whole beside the cards: all of it in its own
 * colours, its charset or a layer of its sprites alone, what is where it is clicked, in its real size, put in an Assembler
 * project's source, and exported as ordinary files, a program or a source, as Convert picture writes them. */
import { useCallback, useRef, useState } from 'react';
import { h2, h4, safeFileName, type GfxPic, type LibraryItem } from '@mimir/core';
import { picFiles, picOuts, picSpot, picViews, type PicOut, type PicView } from '../lib/gfxpic';
import { Icon } from '../lib/icons';
import { itemWhat, LIB_COLORS } from '../lib/library';
import { C64, C64_NAMES } from '../lib/palette';
import { cx, errorText } from '../lib/util';
import { LibraryPicture } from './LibraryPicture';
import { LibraryThumb } from './LibraryThumb';

/** what was exported last is what the next one starts with */
let lastOut: PicOut = 'prg';

export function LibraryGfxPic({ item, pic, onInsert, toast }: { item: LibraryItem; pic: GfxPic; onInsert: ((item: LibraryItem) => void) | null; toast: (msg: string, kind?: 'info' | 'ok' | 'warn' | 'err') => void }) {
  const [shown, setView] = useState<PicView>('all');
  const [zoom, setZoom] = useState(0);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [real, setReal] = useState(false);
  const realBtn = useRef<HTMLButtonElement>(null);
  const closeReal = useCallback(() => { setReal(false); realBtn.current?.focus(); }, []);
  // (its file replaced by one without that layer: all of it)
  const views = picViews(pic), view = views.some(v => v.view === shown) ? shown : 'all', outs = picOuts(pic, view);
  const [want, setWant] = useState<PicOut>(lastOut);
  // (one of the other kind's, or a layer that is not shown: the first)
  const out = outs.find(o => o.value === want) ?? outs[0];
  const spot = at ? picSpot(pic, view, at.x, at.y) : null;
  const save = async () => {
    const [first, ...beside] = picFiles(pic, out.value, view, safeFileName(item.name));
    try {
      const r = await window.kr!.saveFile({ name: first.name, bytes: first.bytes, title: `Export ${item.name}`, ...(beside.length ? { beside: beside.map((f, i) => ({ ext: out.exts[i + 1], bytes: f.bytes })) } : {}) });
      if (r) toast(`Exported ${[r.path, ...(r.beside ?? [])].join(', ')}`, 'ok');
    } catch (e) { toast(`Export failed: ${errorText(e)}`, 'err'); }
  };
  const swatch = (c: number) => <span className="lib-swatch"><i style={{ background: C64[c] }} />{C64_NAMES[c]}</span>;
  return <>
    <div className="merge-row lib-play-row">
      {onInsert && <button className="btn primary small" onClick={() => onInsert(item)} title={`Insert block with this picture picked: its ${pic.kind === 'chars' ? 'charset, its screen and its colours' : 'sprites and their colours'} go where the caret is, each a block with a label of its own`}><Icon name="blocks" size={13} />Insert in the source…</button>}
      <button className="btn small" disabled={!window.kr} onClick={() => void save()} title={`Write it as ${out.exts.length > 1 ? 'files' : 'a file'} of this computer: ${out.what}`}><Icon name="download" size={13} />Export…</button>
      <label className="lib-song small">as <select aria-label="What it is exported as" value={out.value} onChange={e => { lastOut = e.target.value as PicOut; setWant(lastOut); }}>{outs.map(o => <option key={o.value} value={o.value} title={o.what}>{o.label}</option>)}</select></label>
    </div>
    <div className="lib-tools">
      {views.length > 1 && <div className="seg lib-views" role="radiogroup" aria-label="What is shown">
        {views.map(v => <button key={v.view} type="button" role="radio" aria-checked={view === v.view} className={cx(view === v.view && 'on')} title={v.title} onClick={() => { setView(v.view); setAt(null); }}>{v.label}</button>)}
      </div>}
      <span className="grow" />
      <span className="lib-tools-end">
        <button ref={realBtn} className="btn small" title="The picture in its real size, as a C64 shows it" onClick={() => setReal(true)}><Icon name="screen" size={13} />Real size</button>
        <label className="gfxv-field small">Zoom <select aria-label="Zoom" value={zoom} onChange={e => setZoom(+e.target.value)}>{[0, 1, 2, 3, 4].map(v => <option key={v} value={v}>{v ? `${v}×` : 'Fit'}</option>)}</select></label>
      </span>
    </div>
    <div className="lib-big" title={`Click a ${pic.kind === 'chars' ? 'character' : 'sprite'} to see its bytes and its colour`}>
      <LibraryThumb item={item} view={view} per={1} mc={!!item.mc} colors={LIB_COLORS} scale={zoom} className="lib-thumb lib-big-pic" label={`${item.name}: ${view === 'all' ? itemWhat(item) : views.find(v => v.view === view)!.label.toLowerCase()}`} onSpot={(x, y) => setAt({ x, y })} />
    </div>
    {spot && <div className="lib-pick small mono" role="status">
      <b>{spot.title}</b> <span className="muted">+${h4(spot.at)}, {spot.color}</span>
      <div className="lib-pick-bytes">{[...spot.bytes].map(h2).join(' ')}</div>
    </div>}
    {real && <LibraryPicture item={item} onClose={closeReal} />}
    <dl className="kv lib-kv">
      <dt>Picture</dt><dd>{itemWhat(item)}</dd>
      <dt>Background</dt><dd>{swatch(pic.kind === 'chars' ? pic.pic.bgs[0] : pic.mat.bg)}</dd>
      {pic.kind === 'chars' && pic.pic.mode !== 'hires' && <><dt>{pic.pic.mode === 'multi' ? 'Shared' : 'The others'}</dt><dd>{(pic.pic.mode === 'multi' ? [1, 2] : [1, 2, 3]).map(k => <span key={k}>{swatch(pic.pic.bgs[k])} <span className="muted mono">$D02{k + 1}</span> </span>)}</dd></>}
      {pic.kind === 'sprites' && pic.mat.multi > 0 && <><dt>Shared</dt><dd>{pairsOf(pic.mat.mc).map(p => <div key={p.from}>{swatch(p.mc1)} {swatch(p.mc2)} <span className="muted">{p.all ? '$D025, $D026' : p.from === p.to ? `row ${p.from}` : `rows ${p.from}–${p.to}`}</span></div>)}</dd></>}
    </dl>
  </>;
}

/** the pairs of $d025 and $d026 down the rows of sprites, those that follow each other and are the same as one */
function pairsOf(mc: Uint8Array): { mc1: number; mc2: number; from: number; to: number; all: boolean }[] {
  const out: { mc1: number; mc2: number; from: number; to: number; all: boolean }[] = [];
  for (let r = 0; r * 2 < mc.length; r++) {
    const last = out[out.length - 1];
    if (last && last.mc1 === mc[r * 2] && last.mc2 === mc[r * 2 + 1]) last.to = r + 1; else out.push({ mc1: mc[r * 2], mc2: mc[r * 2 + 1], from: r + 1, to: r + 1, all: false });
  }
  if (out.length === 1) out[0].all = true;
  return out;
}
