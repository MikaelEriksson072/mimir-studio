/* The C64 Ultimate's screen (spec 13.2j): a window over the app with the picture and the sound of the real C64, as
 * the device sends them over the network (its video and audio streams; an Ultimate 64 or a Commodore 64 Ultimate).
 * It is no dialog: it stays open beside the code, so that what Build & Run on the device (Alt+F5) starts is seen
 * and heard here. Open, it asks the main process to watch the device (kr.ultimate, `watch`); what comes is drawn in
 * the C64's palette and played; closed, the device is told to stop sending.
 *
 * The streams leave through the device's Ethernet port only. A device reached over Wi-Fi with no cable in it says
 * no, and the window then draws the picture from the C64's memory instead (`memory`: the VIC-II's registers, the
 * screen, the colours, the characters or the bitmap and the sprites read a few times a second), without sound; the
 * choice Picture in its foot says which, and is kept. */
import React, { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { ultimateFrameRgba, ultimatePalette, ultimateTitle } from '@mimir/core';
import { Icon } from '../lib/icons';
import { C64 } from '../lib/palette';
import { cx } from '../lib/util';
import { ULTIMATE_MEMORY_RATES, ultimateAsk, ultimateDo, useUltimate } from '../lib/ultimate';
import { charRom } from '../lib/charrom';
import { builtinRom } from './SnapshotScreen';
import { UltimateSoundOut } from '../lib/ultimate-sound';
import type { ToastKind } from '../lib/types';

interface Seen { fps: number; height: number | null; lost: number; rate: number | null; hidden: boolean }
const NONE: Seen = { fps: 0, height: null, lost: 0, rate: null, hidden: false };

export function UltimateScreen({ toast, onWindow }: { toast: (msg: string, kind?: ToastKind) => void; onWindow: () => void }) {
  const win = useUltimate(s => s.screen), setWin = useUltimate(s => s.setScreen), host = useUltimate(s => s.host), info = useUltimate(s => s.info), at = useUltimate(s => s.at), busy = useUltimate(s => s.busy);
  const el = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), sound = useRef<UltimateSoundOut | null>(null);
  const heard = useRef(win.sound);
  heard.current = win.sound;
  // what the device was asked and how it went: `on` once it has said it sends
  const [state, setState] = useState<'asking' | 'on' | 'failed'>('asking');
  const [said, setSaid] = useState<string | null>(null);
  const [seen, setSeen] = useState<Seen>(NONE);
  const memory = win.from === 'memory';
  const [again, setAgain] = useState(0);

  useEffect(() => {
    const kr = window.kr;
    setState('asking'); setSaid(null); setSeen(NONE);
    if (!kr) { setState('failed'); setSaid('A C64 Ultimate is reached from the desktop app only'); return; }
    let alive = true, raf = 0, lost = 0, height: number | null = null, rate: number | null = null, hidden = false;
    // when each frame came: a second's worth says the stream's frames a second, five seconds' the pictures from memory
    let stamps: number[] = [];
    const began = Date.now(), span = memory ? 5000 : 1000;
    let latest: { width: number; height: number; pixels: Uint8Array } | null = null, image: ImageData | null = null;
    const pal = ultimatePalette(C64);
    const out = new UltimateSoundOut();
    out.setOn(heard.current);
    sound.current = out;
    const draw = () => {
      raf = 0;
      const f = latest, c = canvas.current;
      if (!f || !c) return;
      if (c.width !== f.width || c.height !== f.height) { c.width = f.width; c.height = f.height; image = null; }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      image ??= ctx.createImageData(f.width, f.height);
      ultimateFrameRgba(f, pal, image.data);
      ctx.putImageData(image, 0, 0);
    };
    const off = kr.onUltimateStream(e => {
      if (!alive) return;
      if (e.kind === 'frame') {
        latest = e; stamps.push(Date.now()); lost += e.lost; height = e.height; hidden = !!e.hidden;
        // drawn with the window's own frames: two that come within one are one picture
        if (!raf) raf = requestAnimationFrame(draw);
      } else if (e.kind === 'sound') { rate = e.rate; out.push(e.samples, e.rate); }
      else if (e.kind === 'note') setSaid(e.text);
      else { setState('failed'); setSaid(e.error ?? 'The C64 Ultimate\'s picture ended'); }
    });
    const count = () => {
      const now = Date.now();
      stamps = stamps.filter(t => now - t < span);
      const fps = memory ? Math.round(stamps.length / (Math.max(1000, Math.min(span, now - began)) / 1000) * 10) / 10 : stamps.length;
      if (stamps.length) setSaid(null);
      setSeen({ fps, height, lost, rate, hidden });
    };
    const tick = setInterval(count, 1000);
    // (the character ROM is VICE's where the settings have one, else Mimir's own letters: no read of the C64 gives it)
    const asked = memory
      ? charRom().then(r => (r?.found ? r.bytes : builtinRom()), () => builtinRom()).then(chars => (alive ? ultimateAsk({ op: 'watch', video: false, audio: false, memory: { rate: win.rate, chars } }) : null))
      : ultimateAsk({ op: 'watch', video: true, audio: true });
    void asked.then(r => {
      if (!alive || !r) return;
      if (r.ok) { setState('on'); count(); return; }
      if (r.kind === 'cable' && !memory) {
        // no cable for the streams: the picture from the C64's memory instead (the effect runs anew)
        toast(`${r.error.replace(/: connect a network cable.*$/, '')}. Until it has one the picture is drawn from the C64's memory instead, without sound`, 'warn');
        setWin({ from: 'memory' });
        return;
      }
      setState('failed'); setSaid(r.error);
    });
    return () => {
      alive = false; off(); clearInterval(tick); if (raf) cancelAnimationFrame(raf);
      out.close(); sound.current = null;
      void ultimateAsk({ op: 'watch', video: false, audio: false });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, again, memory, win.rate]);
  useEffect(() => { sound.current?.setOn(win.sound); }, [win.sound]);

  /** the head dragged moves the window, the corner sizes it */
  const drag = (e: RPointerEvent<HTMLElement>, size: boolean) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const box = el.current!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    const move = (m: PointerEvent) => {
      const dx = m.clientX - x0, dy = m.clientY - y0;
      if (size) setWin({ width: Math.max(240, Math.round(box.width + dx)), height: Math.max(200, Math.round(box.height + dy)) });
      else setWin({ x: Math.max(-box.width + 60, Math.min(window.innerWidth - 60, Math.round(box.left + dx))), y: Math.max(0, Math.min(window.innerHeight - 30, Math.round(box.top + dy))) });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const machine = async (cmd: 'reset' | 'pause' | 'resume', done: string) => {
    const r = await ultimateDo(cmd === 'reset' ? 'Resetting' : cmd === 'pause' ? 'Pausing' : 'Resuming', { op: 'machine', cmd });
    toast(r.ok ? done : r.error, r.ok ? 'ok' : 'err');
  };

  // (where it comes by itself: at the window's right edge, under the toolbar)
  const x = win.x ?? Math.max(8, window.innerWidth - win.width - 28), y = win.y ?? 96;
  const name = info ? ultimateTitle({ product: info.product, hostname: info.hostname, firmware: '' }) : 'C64 Ultimate';
  const status = state === 'asking' ? (memory ? `Reading the memory of the C64 in ${name}…` : `Asking ${name} to send its picture and sound…`)
    : state === 'failed' ? said ?? 'The picture ended'
    : said ? said
    : seen.fps && memory ? `384 × ${seen.height ?? 272} · drawn from the C64's memory, ${seen.fps} a second · no sound${seen.hidden ? ' · part of the VIC\'s memory is under the I/O area ($D000-$DFFF), where it is not seen' : ''}`
    : seen.fps ? `${seen.height ? `384 × ${seen.height}` : '384 wide'} · ${seen.fps} frames/s${seen.rate ? ` · sound ${seen.rate} Hz` : ''}${seen.lost ? ` · ${seen.lost} packet${seen.lost === 1 ? '' : 's'} lost` : ''}`
    : 'Waiting for the first frame…';
  const close = () => setWin({ open: false });
  return (
    <div ref={el} className={cx('sg-win front ult-screen', state === 'failed' && 'failed')} role="dialog" aria-label="C64 Ultimate screen" tabIndex={-1}
      style={{ left: x, top: y, width: win.width, height: win.height, maxHeight: `calc(100vh - ${Math.max(0, y)}px - 4px)` }}
      onKeyDown={e => { if (e.key === 'Escape' && !document.querySelector('.modal-back')) { e.stopPropagation(); close(); } }}>
      <div className="sg-head" onPointerDown={e => drag(e, false)}>
        <Icon name="ultimate" size={13} /><span className="sg-title">{name}{at ? ` at ${at}` : ''} · its screen</span>
        <button className="icon-btn sg-x" aria-label="Close the C64 Ultimate screen" title="Close the window: the device is told to stop sending its picture and sound" onClick={close}><Icon name="x" size={13} /></button>
      </div>
      <div className="ult-screen-body">
        <canvas ref={canvas} width={384} height={272} aria-label="The C64 Ultimate's picture" />
        {(state !== 'on' || (!seen.fps && said)) && <p className="ult-screen-over">{status}</p>}
      </div>
      <div className="ult-screen-foot">
        <select className="ult-screen-from" aria-label="Picture from" value={memory ? `m${win.rate}` : 'stream'}
          onChange={e => setWin(e.target.value === 'stream' ? { from: 'stream' } : { from: 'memory', rate: +e.target.value.slice(1) })}
          title={'Where the picture comes from. Stream: the picture and the sound as the device sends them, every frame; they leave through its Ethernet port only, so it needs a network cable, also when it is reached over Wi-Fi. Memory: the screen drawn from the C64\'s memory, read so many times a second; it works over Wi-Fi, has no sound, and shows what the VIC-II\'s registers say at the moment of the read (no raster effects). Each picture is five to fifteen reads, and a read holds the C64\'s CPU for a moment, which code that counts cycles may notice: fewer a second disturb less'}>
          <option value="stream">Stream (with sound)</option>
          {ULTIMATE_MEMORY_RATES.map(r => <option key={r} value={`m${r}`}>Memory, {r} a second</option>)}
        </select>
        <button className={cx('btn small', win.sound && !memory && 'on')} aria-pressed={win.sound && !memory} disabled={memory} onClick={() => setWin({ sound: !win.sound })}
          title={memory ? 'The picture drawn from the C64\'s memory has no sound: the sound comes with the device\'s streams, which need a network cable in it' : win.sound ? 'The C64\'s sound is heard on this computer: click for the picture alone' : 'The C64\'s sound is not heard here: click to hear it'}><Icon name="music" size={13} />Sound</button>
        <button className="btn small" disabled={!!busy} onClick={() => void machine('reset', 'The C64 is reset')} title="The C64's reset line: the program in memory stays, the C64 starts anew"><Icon name="reset" size={13} />Reset</button>
        <button className="btn small" disabled={!!busy} onClick={() => void machine('pause', 'The C64 is paused: its CPU is held (the timers go on)')} title="Hold the CPU (DMA): the picture stands still, the timers go on"><Icon name="pause" size={13} />Pause</button>
        <button className="btn small" disabled={!!busy} onClick={() => void machine('resume', 'The C64 runs on')} title="Let the CPU go on"><Icon name="play" size={13} />Resume</button>
        <span className="ult-screen-status" role="status" aria-label="C64 Ultimate screen status" title={status}>{status}</span>
        {state === 'failed' && <button className="btn small" onClick={() => setAgain(n => n + 1)} title="Ask the device again to send its picture and sound">Try again</button>}
        <button className="btn small ghost" onClick={onWindow} title="The C64 Ultimate window: its drives, its memory, its keyboard, the address">Window…</button>
      </div>
      <div className="sg-grip" onPointerDown={e => drag(e, true)} aria-hidden="true" />
    </div>
  );
}
