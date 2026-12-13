/* The C64 Ultimate's screen (spec 13.2j): a window over the app with the picture and the sound of the real C64, as
 * the device sends them over the network (its video and audio streams; an Ultimate 64 or a Commodore 64 Ultimate).
 * It is no dialog: it stays open beside the code, so that what Build & Run on the device (Alt+F5) starts is seen
 * and heard here. Open, it asks the main process to watch the device (kr.ultimate, `watch`); what comes is drawn in
 * the C64's palette and played; closed, the device is told to stop sending.
 *
 * The streams leave through the device's Ethernet port only. A device reached over Wi-Fi with no cable in it says
 * no, and the window then draws the picture from the C64's memory instead (`memory`: the VIC-II's registers, the
 * screen, the colours, the characters or the bitmap and the sprites read a few times a second), without sound; the
 * choice Picture in its foot says which, and is kept.
 *
 * Keys and joystick (spec 13.2k): the picture clicked has the focus, and the PC's keys held down are then held down
 * on the C64's keyboard (the device's machine:input call), where Mimir's own C64 screen has them (core c64Key: Esc
 * is RUN/STOP, Alt C=, Tab CTRL; Page Up taps RESTORE); with a joystick chosen the arrow keys are its directions
 * and Right Ctrl its fire button. All is let go when the picture loses the focus. A device with no such call (an
 * older firmware) takes what is typed through the KERNAL's keyboard buffer instead, and no joystick. */
import React, { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { c64Held, c64Key, type C64Key, KEY_BUFFER_SIZE, ULTIMATE_JOY_KEYS, ultimateFrameRgba, type UltimateInputEvent, ultimateJoyEvents, ultimateKeyCode, ultimateKeyEvents, ultimateKeysHeld, ultimatePalette, ultimateTitle } from '@mimir/core';
import { Icon } from '../lib/icons';
import { C64 } from '../lib/palette';
import { cx } from '../lib/util';
import { ULTIMATE_MEMORY_RATES, ultimateAsk, ultimateDo, useUltimate } from '../lib/ultimate';
import { charRom } from '../lib/charrom';
import { builtinRom } from './SnapshotScreen';
import { UltimateSoundOut } from '../lib/ultimate-sound';
import { UltimateDisks, ultimateNextDisk } from './UltimateDisks';
import type { ToastKind } from '../lib/types';

interface Seen { fps: number; height: number | null; lost: number; rate: number | null; hidden: boolean }
const NONE: Seen = { fps: 0, height: null, lost: 0, rate: null, hidden: false };

export interface UltimateScreenProps {
  toast: (msg: string, kind?: ToastKind) => void;
  onWindow: () => void;
  /** the disks mounted in Mimir, for the buttons under the picture (spec 13.2l): the one in Mimir's drive 8 (-1:
   *  none), a disk put in Mimir's drive too, and Mimir's dialog for more */
  disks: readonly { name: string; bytes: Uint8Array }[];
  diskAt: number;
  onPutDisk: (i: number) => void;
  onMountDisks: ((add: boolean) => void) | null;
}

export function UltimateScreen({ toast, onWindow, disks, diskAt, onPutDisk, onMountDisks }: UltimateScreenProps) {
  const win = useUltimate(s => s.screen), setWin = useUltimate(s => s.setScreen), host = useUltimate(s => s.host), info = useUltimate(s => s.info), at = useUltimate(s => s.at), busy = useUltimate(s => s.busy);
  const el = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), sound = useRef<UltimateSoundOut | null>(null);
  const heard = useRef(win.sound);
  heard.current = win.sound;
  // what the device was asked and how it went: `on` once it has said it sends
  const [state, setState] = useState<'asking' | 'on' | 'failed'>('asking');
  const [said, setSaid] = useState<string | null>(null);
  const [seen, setSeen] = useState<Seen>(NONE);
  const memory = win.from === 'memory';
  /** the memory's picture only when it is asked for: nothing is read in between */
  const still = memory && win.rate === 0;
  /** a picture is on the canvas (a still one read anew keeps it there meanwhile) */
  const drawn = useRef(false);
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
      drawn.current = true;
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
        toast(`${r.error.replace(/: connect a network cable.*$/, '')}. Until it has one the picture is drawn from the C64's memory instead, without sound. Each read of the memory halts the C64's CPU for a moment: a demo or a fast loader may crash from it, and for those the choice under the picture has Memory, on a click`, 'warn');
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

  // ---- keys and joystick: the PC's keys held with the picture in focus, held on the C64
  /** how the device takes keys: its input call, or (a firmware with none) the KERNAL's keyboard buffer */
  const [buffer, setBuffer] = useState(false);
  const way = useRef<'input' | 'buffer'>('input');
  const [focus, setFocus] = useState(false);
  const [keySaid, setKeySaid] = useState<string | null>(null);
  /** Right Ctrl is held as the joystick's fire button */
  const fireCtrl = useRef(false);
  const heldKeys = useRef(new Map<string, C64Key>()), sentKeys = useRef<string[]>([]), joyHeld = useRef(0), sentJoy = useRef<{ port: 1 | 2; bits: number } | null>(null);
  const send = (events: UltimateInputEvent[]) => {
    if (!events.length) return;
    void ultimateAsk({ op: 'input', events }).then(r => {
      if (r.ok) { setKeySaid(null); return; }
      if (r.kind !== 'input') { setKeySaid(r.error); return; }
      if (way.current === 'buffer') return;
      way.current = 'buffer'; setBuffer(true);
      toast(`${r.error}. What is typed on the picture goes through the KERNAL's keyboard buffer instead, which a program that reads the keyboard itself does not see, and there is no joystick`, 'warn');
    });
  };
  /** everything let go on the device (the picture lost the focus, the joystick's port changed, the window closed) */
  const letGo = () => {
    heldKeys.current.clear(); joyHeld.current = 0; fireCtrl.current = false;
    const had = sentKeys.current.length > 0 || !!sentJoy.current?.bits;
    sentKeys.current = []; sentJoy.current = null;
    if (had && way.current === 'input') send([{ kind: 'release_all' }]);
  };
  /** Keys for the KERNAL's keyboard buffer go to the device one call at a time, in the order typed; those typed while a
   *  call is on its way go together in the next (the buffer holds ten). A call reads the buffer's count before it
   *  writes: two at once both found it empty and wrote the same place, so a key typed fast was lost or came twice, and
   *  a C64 that takes no keys was not noticed (the second call is the one that finds the first key still there). */
  const bufKeys = useRef({ wait: [] as number[], busy: false });
  const typeBuffered = (code: number) => {
    const q = bufKeys.current;
    q.wait.push(code);
    if (q.busy) return;
    q.busy = true;
    void (async () => {
      try {
        while (q.wait.length) {
          const r = await ultimateAsk({ op: 'key', codes: q.wait.splice(0, KEY_BUFFER_SIZE) });
          setKeySaid(r.ok ? null : r.error);
          // (what was typed while the C64 took no keys is not kept for when it does)
          if (!r.ok) q.wait.length = 0;
        }
      } finally { q.busy = false; }
    })();
  };
  const onKey = (e: React.KeyboardEvent, down: boolean) => {
    if (way.current === 'buffer') {
      // (Ctrl and Alt with a key are the app's own commands)
      if (!down || e.ctrlKey || e.altKey || e.metaKey) return;
      const code = ultimateKeyCode(e.code, e.key, e.shiftKey);
      if (code == null) return;
      e.preventDefault(); e.stopPropagation();
      typeBuffered(code);
      return;
    }
    // a joystick's keys first (its fire button is Right Ctrl, which is held with the arrow keys)
    const port = win.joy, bit = port ? ULTIMATE_JOY_KEYS[e.code] ?? 0 : 0;
    if (port && bit) {
      e.preventDefault(); e.stopPropagation();
      const now = down ? joyHeld.current | bit : joyHeld.current & ~bit;
      joyHeld.current = now;
      if (e.code === 'ControlRight') fireCtrl.current = down;
      const was = sentJoy.current?.port === port ? sentJoy.current.bits : 0;
      sentJoy.current = { port, bits: now };
      send(ultimateJoyEvents(port, was, now));
      return;
    }
    // RESTORE is no key of the matrix: it is tapped
    if (e.code === 'PageUp') {
      e.preventDefault(); e.stopPropagation();
      if (down && !e.repeat) send([{ kind: 'keyboard', inputs: ['restore'], transition: 'tap' }]);
      return;
    }
    // (Ctrl with a key that is no letter or digit is a command of the app's, unless the Ctrl held is the joystick's
    // fire button: a game takes SPACE or F1 with the button down)
    if (e.ctrlKey && !fireCtrl.current && e.code !== 'ControlLeft' && e.code !== 'ControlRight' && !/^Key|^Digit/.test(e.code)) return;
    const k = c64Key(e.code, e.key);
    if (!k) return;
    e.preventDefault(); e.stopPropagation();
    if (down) heldKeys.current.set(e.code, k); else heldKeys.current.delete(e.code);
    const now = ultimateKeysHeld(c64Held([...heldKeys.current].map(([code, key]) => ({ code, key }))));
    const events = ultimateKeyEvents(sentKeys.current, now);
    sentKeys.current = now;
    send(events);
  };
  /** the picture got the focus: whatever an earlier window left held is let go, which also tells whether the device
   *  has the call at all, before a key is typed */
  const onFocus = () => { setFocus(true); if (way.current === 'input') send([{ kind: 'release_all' }]); };
  const letGoRef = useRef(letGo);
  letGoRef.current = letGo;
  // another device, another joystick port, the window closed: nothing stays held
  useEffect(() => { way.current = 'input'; setBuffer(false); setKeySaid(null); return () => letGoRef.current(); }, [host]);
  useEffect(() => () => letGoRef.current(), [win.joy]);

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
    : still && seen.height ? `384 × ${seen.height} · a still picture from the C64's memory: Take a picture reads it again · no sound${seen.hidden ? ' · part of the VIC\'s memory is under the I/O area ($D000-$DFFF), where it is not seen' : ''}`
    : seen.fps && memory ? `384 × ${seen.height ?? 272} · drawn from the C64's memory, ${seen.fps} a second · no sound · each read halts the C64 a moment${seen.hidden ? ' · part of the VIC\'s memory is under the I/O area ($D000-$DFFF), where it is not seen' : ''}`
    : seen.fps ? `${seen.height ? `384 × ${seen.height}` : '384 wide'} · ${seen.fps} frames/s${seen.rate ? ` · sound ${seen.rate} Hz` : ''}${seen.lost ? ` · ${seen.lost} packet${seen.lost === 1 ? '' : 's'} lost` : ''}`
    : 'Waiting for the first frame…';
  const keysHint = keySaid ? keySaid
    : buffer ? 'Click the picture and type: this device takes no keys over the network, so what is typed goes through the KERNAL\'s keyboard buffer (READY, and programs that ask the KERNAL for keys). No joystick.'
    : focus ? `The keys go to the C64${win.joy ? `; the arrow keys are the joystick in port ${win.joy}, Right Ctrl its fire button` : ''}. Esc is RUN/STOP, Alt is C=, Tab is CTRL, Page Up is RESTORE${disks.length > 1 ? ', Page Down the next disk' : ''}.`
    : `Click the picture and type: the keys go to the C64's keyboard${win.joy ? `, the arrow keys to the joystick in port ${win.joy}` : ''}.`;
  const close = () => setWin({ open: false });
  return (
    <div ref={el} className={cx('sg-win front ult-screen', state === 'failed' && 'failed')} role="dialog" aria-label="C64 Ultimate screen" tabIndex={-1}
      style={{ left: x, top: y, width: win.width, height: win.height, maxHeight: `calc(100vh - ${Math.max(0, y)}px - 4px)` }}
      onKeyDown={e => {
        if (e.key === 'Escape' && !document.querySelector('.modal-back')) { e.stopPropagation(); close(); }
        // Page Down is Next disk (13.2l), whether or not the keys go to the C64: it is no key of the C64's (in a
        // choice of the foot it is the choice's own key)
        else if (e.code === 'PageDown' && !e.ctrlKey && !e.altKey && !e.metaKey && !(e.target instanceof HTMLSelectElement)) {
          e.preventDefault(); e.stopPropagation();
          if (!e.repeat) ultimateNextDisk(host, toast, disks, diskAt, onPutDisk);
        }
      }}>
      <div className="sg-head" onPointerDown={e => drag(e, false)}>
        <Icon name="ultimate" size={13} /><span className="sg-title">{name}{at ? ` at ${at}` : ''} · its screen</span>
        <button className="icon-btn sg-x" aria-label="Close the C64 Ultimate screen" title="Close the window: the device is told to stop sending its picture and sound" onClick={close}><Icon name="x" size={13} /></button>
      </div>
      <div className={cx('ult-screen-body', focus && 'keys')} tabIndex={0} aria-label="The C64 Ultimate: keys typed here go to its keyboard"
        onKeyDown={e => onKey(e, true)} onKeyUp={e => onKey(e, false)} onFocus={onFocus} onBlur={() => { setFocus(false); letGo(); }}>
        <canvas ref={canvas} width={384} height={272} aria-label="The C64 Ultimate's picture" />
        {(state !== 'on' || (!seen.fps && said && !still)) && !(still && state === 'asking' && drawn.current) && <p className="ult-screen-over">{status}</p>}
      </div>
      <p className="ult-screen-info">
        <span className={cx('ult-screen-hint', keySaid && 'err')} aria-label="Keys on the C64 Ultimate" title={keysHint}>{keysHint}</span>
        <span className="ult-screen-status" role="status" aria-label="C64 Ultimate screen status" title={status}>{status}</span>
      </p>
      <UltimateDisks host={host} toast={toast} disks={disks} mimirAt={diskAt} onPut={onPutDisk} onMount={onMountDisks} keepFocus nextKey="Page Down" className="ult-screen-disks" />
      <div className="ult-screen-foot">
        <select className="ult-screen-from" aria-label="Picture from" value={memory ? `m${win.rate}` : 'stream'}
          onChange={e => setWin(e.target.value === 'stream' ? { from: 'stream' } : { from: 'memory', rate: +e.target.value.slice(1) })}
          title={'Where the picture comes from. Stream: the picture and the sound as the device sends them, every frame; they leave through its Ethernet port only, so it needs a network cable, also when it is reached over Wi-Fi. Memory: the screen drawn from the C64\'s memory, read so many times a second; it works over Wi-Fi, has no sound, and shows what the VIC-II\'s registers say at the moment of the read (no raster effects). Most pictures are two reads (the registers, and the screen or the bitmap), every fourth a whole one of five to fifteen, so a colour that changes shows a few pictures late. Mind: a read halts the C64\'s CPU while its bytes are copied (about a millisecond for the screen, eight for a bitmap). A program that counts cycles, as most demos and fast loaders do, can crash from that: for those choose Memory, on a click (nothing is read until Take a picture is clicked; the keys and the joystick go to the C64 all the same), or the stream, which does not touch the C64'}>
          <option value="stream">Stream (with sound)</option>
          {ULTIMATE_MEMORY_RATES.map(r => <option key={r} value={`m${r}`}>{r ? `Memory, ${r} a second` : 'Memory, on a click'}</option>)}
        </select>
        <select className="ult-screen-from" aria-label="Keys on the C64 Ultimate screen" value={buffer ? 0 : win.joy} disabled={buffer} onChange={e => setWin({ joy: Number(e.target.value) as 0 | 1 | 2 })}
          title={buffer ? 'This device takes no joystick over the network: its firmware has no call for it' : 'What the PC\'s keys are when the picture has the focus: the C64\'s keyboard, or with a joystick the arrow keys (or 8 2 4 6 on the number pad) its directions and Right Ctrl (or 0 on the number pad) its fire button; the other keys stay the keyboard\'s. Most games read the joystick in port 2'}>
          <option value={0}>Keyboard</option><option value={2}>Joystick 2</option><option value={1}>Joystick 1</option>
        </select>
        <button className={cx('btn small', win.sound && !memory && 'on')} aria-pressed={win.sound && !memory} disabled={memory} onClick={() => setWin({ sound: !win.sound })}
          title={memory ? 'The picture drawn from the C64\'s memory has no sound: the sound comes with the device\'s streams, which need a network cable in it' : win.sound ? 'The C64\'s sound is heard on this computer: click for the picture alone' : 'The C64\'s sound is not heard here: click to hear it'}><Icon name="music" size={13} />Sound</button>
        <button className="btn small" disabled={!!busy} onClick={() => void machine('reset', 'The C64 is reset')} title="The C64's reset line: the program in memory stays, the C64 starts anew"><Icon name="reset" size={13} />Reset</button>
        <button className="btn small" disabled={!!busy} onClick={() => void machine('pause', 'The C64 is paused: its CPU is held (the timers go on)')} title="Hold the CPU (DMA): the picture stands still, the timers go on"><Icon name="pause" size={13} />Pause</button>
        <button className="btn small" disabled={!!busy} onClick={() => void machine('resume', 'The C64 runs on')} title="Let the CPU go on"><Icon name="play" size={13} />Resume</button>
        {still && state !== 'failed' && <button className="btn small" disabled={state === 'asking'} onClick={() => setAgain(n => n + 1)} title="Read the C64's memory once and draw the picture: five to fifteen reads, each halting the C64's CPU for a moment"><Icon name="camera" size={13} />Take a picture</button>}
        {state === 'failed' && <button className="btn small" onClick={() => setAgain(n => n + 1)} title="Ask the device again to send its picture and sound">Try again</button>}
        <button className="btn small ghost" onClick={onWindow} title="The C64 Ultimate window: its drives, its memory, its keyboard, the address">Window…</button>
      </div>
      <div className="sg-grip" onPointerDown={e => drag(e, true)} aria-hidden="true" />
    </div>
  );
}
