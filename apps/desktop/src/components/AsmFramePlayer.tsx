/* The Inspector's frames of a block of graphics in an Assembler project (spec 10.7, Ramarna spelas i inspektorn): the
 * block's frames (lib/frames.ts: a sprite each, a tile of chars each, a screen each, a bitmap's colour steps) played one
 * after another as the program would show them, from the bytes the last check has, so a script's new frames play as
 * soon as it has run. ▶/⏸, a frame back and on, which one is shown, and how long each is shown (a number of the C64's
 * frames, 50 a second). A charset's tile is its script's cols and rows, else chosen here; screens are drawn in their
 * colour RAM, a frame's own when the script gives one for each. Shown for a block with two frames or more.
 * The player itself (FramesPlayer) is Insert block's too: there it plays what the script chosen makes, before the
 * block is in the source (spec 10.7, Animationer ur Insert block). */
import { useEffect, useMemo, useRef, useState } from 'react';
import { type Addr, type BlockGfx } from '@mimir/core';
import { useAsmLink, type AsmBlockScript } from '../store/asmlink';
import { Icon } from '../lib/icons';
import { C64, hexRgb } from '../lib/palette';
import { builtinFont, type GfxColors } from '../lib/gfxview';
import { charRom } from '../lib/charrom';
import { blockFrames, FRAME_SPEEDS, inputNumber, outputLength } from '../lib/frames';

const RGB = C64.map(hexRgb);
/** how long a frame is shown, kept from block to block */
let lastSpeed = 4;
/** the colours a screen is drawn in without colour RAM of its own: the C64's light blue on blue */
const SCREEN_COLORS: GfxColors = { bg: 6, fg: 14, mc1: 6, mc2: 14 };

export function AsmFramePlayer({ b, span, look }: { b: AsmBlockScript; span: { start: Addr; end: Addr }; look: { mc: boolean; colors: GfxColors } }) {
  const check = useAsmLink(s => s.check);
  // a charset's tile: its script's cols and rows
  const ins = b.sb?.ins ?? [], val = (name: string) => { const i = ins.find(x => x.name === name); return i ? inputNumber(i.calc ?? i.shown ?? i.text) : null; };
  const scriptTile = b.gfx === 'char' && val('cols') != null && val('rows') != null ? { cols: val('cols')!, rows: val('rows')! } : null;
  // what the block's script gives with it: a bitmap's colour cycle, the screens' colour RAM, the chars' colours
  // (as many bytes as the block's lines write there, at most `n`)
  const outBytes = (name: string, n: number) => {
    const o = b.sb?.outs.find(x => x.name === name), at = o && check ? check.names.get(o.label) : undefined;
    return at != null && check && b.sb ? check.asm.mem.slice(at, at + outputLength(check, b.file, at, b.sb.head, b.sb.last, n)) : null;
  };
  const countAt = (() => { const o = b.sb?.outs.find(x => x.name === 'count'); return o && check ? check.names.get(o.label) ?? null : null; })();
  const gives = useMemo(() => (check ? {
    bytes: check.asm.mem.slice(span.start, span.end), count: countAt,
    cycle: b.gfx === 'bitmap' ? outBytes('cycle', 12) : null, colorram: b.gfx === 'screen' ? outBytes('colorram', 32000) : b.gfx === 'char' ? outBytes('colorram', 256) : null,
  } : null), [check, span.start, span.end, b, countAt]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!gives) return null;
  return <FramesPlayer gfx={b.gfx} {...gives} look={look} tile={scriptTile} />;
}

/** what FramesPlayer plays: the graphics' bytes and what is drawn with them (lib/frames.ts FrameLook): how many frames
 *  there are (the script's count), a bitmap's colour cycle, the colour RAM, a charset's tile (the script's cols and
 *  rows: none, chosen in the player). `label`: what the group is called; `one`: a single frame is shown too (without
 *  the buttons), as Insert block shows what the script makes */
export interface FramesPlayerProps {
  gfx: BlockGfx; bytes: Uint8Array; count?: number | null; cycle?: ArrayLike<number> | null; colorram?: ArrayLike<number> | null;
  look: { mc: boolean; colors: GfxColors }; tile?: { cols: number; rows: number } | null; label?: string; one?: boolean;
}

export function FramesPlayer({ gfx, bytes, count = null, cycle = null, colorram = null, look, tile: scriptTile = null, label = 'The block\'s frames', one = false }: FramesPlayerProps) {
  const [font, setFont] = useState<{ rom: Uint8Array | null; asked: boolean }>({ rom: null, asked: false });
  useEffect(() => { if (gfx !== 'screen' || font.asked) return; let on = true; void charRom().then(r => { if (on) setFont({ rom: r?.found ? r.bytes.subarray(0, 0x800) : null, asked: true }); }); return () => { on = false; }; }, [gfx, font.asked]);
  // a charset's tile: its script's cols and rows, else as chosen here
  const [ownTile, setOwnTile] = useState({ cols: 1, rows: 1 });
  const tile = scriptTile ?? ownTile;
  const frames = useMemo(() => blockFrames(gfx, bytes, {
    limit: count, mc: look.mc, colors: gfx === 'screen' ? SCREEN_COLORS : look.colors, tile,
    cycle: gfx === 'bitmap' ? cycle : null, colorram: gfx === 'screen' || gfx === 'char' ? colorram : null,
    font: gfx === 'screen' ? font.rom ?? (font.asked ? builtinFont() : null) : null,
  }), [gfx, bytes, count, cycle, colorram, look.mc, look.colors.bg, look.colors.fg, look.colors.mc1, look.colors.mc2, tile.cols, tile.rows, font]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = frames.length;
  const [at, setAt] = useState(0), [playing, setPlaying] = useState(true), [speed, setSpeedState] = useState(lastSpeed);
  const setSpeed = (v: number) => { lastSpeed = v; setSpeedState(v); };
  const shown = n ? at % n : 0;
  useEffect(() => { if (!playing || n < 2) return; const id = setInterval(() => setAt(a => (a + 1) % n), speed * 20); return () => clearInterval(id); }, [playing, n, speed]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const f = frames[shown];
  useEffect(() => {
    const c = canvas.current, g = c?.getContext('2d');
    if (!c || !g || !f) return;
    const img = g.createImageData(f.w, f.h);
    for (let i = 0; i < f.px.length; i++) { const [r, gg, bb] = RGB[f.px[i]]; img.data[4 * i] = r; img.data[4 * i + 1] = gg; img.data[4 * i + 2] = bb; img.data[4 * i + 3] = 255; }
    g.putImageData(img, 0, 0);
  }, [f]);
  const word = gfx === 'bitmap' ? 'Colour step' : 'Frame';
  const tileRow = gfx === 'char' && (
    <div className="insp-asm-frames-tile">
      {scriptTile ? <span className="muted small">A frame is {tile.cols} × {tile.rows} chars (the script's cols and rows).</span> : <>
        <span className="small">A frame is</span>
        <select aria-label="Chars across a frame" value={ownTile.cols} onChange={e => setOwnTile(t => ({ ...t, cols: Number(e.target.value) }))}>{[1, 2, 3, 4, 5, 6, 8].map(v => <option key={v} value={v}>{v}</option>)}</select>
        <span className="small">×</span>
        <select aria-label="Chars down a frame" value={ownTile.rows} onChange={e => setOwnTile(t => ({ ...t, rows: Number(e.target.value) }))}>{[1, 2, 3, 4, 5, 6, 8].map(v => <option key={v} value={v}>{v}</option>)}</select>
        <span className="small">chars</span>
      </>}
    </div>
  );
  const fontNote = gfx === 'screen' && font.asked && !font.rom && <p className="muted small">Drawn with Mimir's own font, its letters and digits: VICE's character ROM was not found (Settings → Toolchain → VICE).</p>;
  // (fewer than two frames: nothing to play, but a tile chosen here can be made smaller again)
  if (n < 2 && !(one && n === 1)) return gfx === 'char' && !scriptTile && ownTile.cols * ownTile.rows > 1
    ? <div className="insp-asm-frames" role="group" aria-label={label}>{tileRow}<p className="muted small">The block has chars for {n === 1 ? 'one frame' : 'no frame'} of {ownTile.cols} × {ownTile.rows}: a smaller tile gives more frames.</p></div> : null;
  // (small frames drawn bigger, a whole number of times; a screen or bitmap as wide as the Inspector lets it be)
  const scale = f.w >= 320 ? 1 : Math.max(1, Math.min(8, Math.floor(192 / Math.max(f.w, f.h))));
  return (
    <div className="insp-asm-frames" role="group" aria-label={label}>
      <div className="sec-sub">Frames</div>
      <canvas ref={canvas} className="insp-asm-frames-pic" width={f.w} height={f.h} data-frame={shown} aria-label={`${word} ${shown + 1} of ${n}`}
        style={f.w >= 320 ? { width: '100%' } : { width: f.w * scale, height: f.h * scale }} />
      {n > 1 && <div className="insp-asm-frames-ctl">
        <button type="button" className="btn small" aria-label={`Previous ${word.toLowerCase()}`} title={`The ${word.toLowerCase()} before (paused)`} onClick={() => { setPlaying(false); setAt((shown + n - 1) % n); }}>‹</button>
        <button type="button" className="btn small" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Stop on this frame' : 'Play the frames one after another, round'} onClick={() => setPlaying(p => !p)}>
          <Icon name={playing ? 'pause' : 'play'} size={12} />
        </button>
        <button type="button" className="btn small" aria-label={`Next ${word.toLowerCase()}`} title={`The next ${word.toLowerCase()} (paused)`} onClick={() => { setPlaying(false); setAt((shown + 1) % n); }}>›</button>
        <span className="small mono" role="status" aria-label="The frame shown">{word} {shown + 1} of {n}</span>
        <select aria-label="Speed" value={speed} onChange={e => setSpeed(Number(e.target.value))} title="How long each frame is shown, in the C64's frames (50 a second)">
          {FRAME_SPEEDS.map(v => <option key={v} value={v}>{v === 1 ? 'every frame' : `every ${v} frames`} ({+(50 / v).toFixed(2)}/s)</option>)}
        </select>
      </div>}
      {tileRow}
      {fontNote}
    </div>
  );
}
