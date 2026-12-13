/* The C64 Ultimate window (spec 13.2i): the device on the network at the address in the settings. What it is, the
 * machine's buttons (reset, pause, the menu), what is sent to it (the program built, a file), its drives with the
 * disk Mimir has in drive 8 a click away, the C64's memory read (opened as a program, saved, compared with the
 * program in the window) and written, and a text typed on its keyboard. Every call goes through lib/ultimate.ts
 * (one at a time: the buttons are off while one goes on). */
import { useEffect, useRef, useState } from 'react';
import { makePrg, ultimateDiskType, ultimateDriveText, ultimateDumpName, ultimateTitle, type UltimateFound, type UltimateMachine } from '@mimir/core';
import { Modal } from './Modal';
import { Icon } from '../lib/icons';
import type { ToastKind } from '../lib/types';
import { typedAddress, typedBytes, ultimateAsk, ultimateDo, ultimateName, ultimateRefresh, ultimateScreen, ultimateSendFile, useUltimate, ultimateMountDisk } from '../lib/ultimate';
import { UltimateDisks } from './UltimateDisks';
import { cx, errorText, fmtBytes } from '../lib/util';

const kr = window.kr;
const h4 = (a: number) => a.toString(16).padStart(4, '0');

export interface UltimateModalProps {
  /** the address and the network password in the settings */
  host: string;
  password: string;
  /** the address (and password) typed here, kept as the app's settings */
  onAddress: (host: string, password: string) => Promise<boolean>;
  toast: (msg: string, kind?: ToastKind) => void;
  /** Build & Run on the device (the window closes for the build's log); null: there is nothing to build */
  onRun: (() => void) | null;
  /** what Build & Run sends, for its button's tooltip */
  runWhat: string;
  /** the disk in Mimir's drive 8, as it is (null: none) */
  disk: { name: string; bytes: Uint8Array } | null;
  /** the disks mounted in Mimir, for drive A's buttons: the one in drive 8 (-1: none), a disk put in Mimir's drive
   *  too, Mimir's dialog for more, and the file of the one in drive 8 (where Image… opens) */
  disks: readonly { name: string; bytes: Uint8Array }[];
  diskAt: number;
  onPutDisk: (i: number) => void;
  onMountDisks: ((add: boolean) => void) | null;
  near: string | null;
  /** the program in the window, for Compare: each file's name, where it loads and its bytes */
  files: { name: string; load: number; bytes: Uint8Array }[];
  /** the memory read opened as a program (null: not here, an Assembler project) */
  onOpen: ((name: string, prg: Uint8Array, what: string) => void) | null;
  /** the listing at an address (Compare's first difference); null: no listing here */
  onShow: ((a: number) => void) | null;
  onClose: () => void;
}

interface Diff { name: string; same: boolean; differ: number; total: number; first: number | null }

export function UltimateModal({ host, password, onAddress, toast, onRun, runWhat, disk, disks, diskAt, onPutDisk, onMountDisks, near, files, onOpen, onShow, onClose }: UltimateModalProps) {
  const u = useUltimate();
  const [addr, setAddr] = useState(host), [pw, setPw] = useState(password);
  const [found, setFound] = useState<UltimateFound[] | null>(null), [finding, setFinding] = useState(false);
  const [from, setFrom] = useState('$0801'), [to, setTo] = useState('$cfff'), [hold, setHold] = useState(true);
  const [pokeAt, setPokeAt] = useState('$d020'), [pokeBytes, setPokeBytes] = useState('00');
  const [text, setText] = useState(''), [ret, setRet] = useState(true);
  const [diffs, setDiffs] = useState<Diff[] | null>(null);
  const addrRef = useRef<HTMLInputElement>(null);
  const set = host.trim() !== '', busy = !!u.busy, on = set && !!u.info && !busy;
  const changed = addr.trim() !== host.trim() || pw !== password;

  // what it is, asked as the window opens (and anew when the address in the settings changes)
  useEffect(() => { if (host.trim()) void ultimateRefresh(); else addrRef.current?.focus(); }, [host, password]);

  const connect = async () => {
    if (!addr.trim()) { toast('Give the C64 Ultimate\'s address first: its IP address or host name, as 192.168.1.64 (the device shows it in its menu: F2, Network settings), or Find on the network', 'warn'); return; }
    // (kept only when the address is another: the effect above then asks; the same address is asked again here)
    if (changed) { if (!await onAddress(addr.trim(), pw)) return; } else {
      const r = await ultimateRefresh();
      if (!r.ok) toast(r.error, 'err');
    }
  };
  const find = async () => {
    setFinding(true);
    const r = await ultimateAsk({ op: 'find' });
    setFinding(false);
    if (!r.ok) { toast(r.error, 'err'); return; }
    setFound(r.found ?? []);
  };
  const machine = async (cmd: UltimateMachine, what: string, done: string) => {
    const r = await ultimateDo(what, { op: 'machine', cmd });
    toast(r.ok ? `${done} (${ultimateName(host)})` : r.error, r.ok ? 'ok' : 'err');
  };
  const drive = async (id: 'a' | 'b', cmd: 'eject' | 'reset' | 'on' | 'off', done: string) => {
    const r = await ultimateDo(`Drive ${id.toUpperCase()}`, { op: 'drive', drive: id, cmd });
    if (r.ok && id === 'a' && cmd === 'eject') useUltimate.getState().set({ diskIn: null });
    toast(r.ok ? `Drive ${id.toUpperCase()} of the C64 Ultimate: ${done}` : r.error, r.ok ? 'ok' : 'err');
  };
  const mount = (id: 'a' | 'b', name: string, bytes: Uint8Array, mounted: Uint8Array | null = null) => ultimateMountDisk(host, toast, id, name, bytes, '', mounted);
  const mountPicked = async (id: 'a' | 'b') => {
    if (!kr) return;
    try {
      // (it opens where the disk mounted in Mimir is, else where disk images were last picked)
      const p = await kr.pickFiles({ title: `A disk image for drive ${id.toUpperCase()} of the C64 Ultimate`, from: 'disk', ...(near ? { near } : {}), filters: [{ name: 'Disk images', extensions: ['d64', 'g64', 'd71', 'g71', 'd81'] }] });
      const f = p?.files[0];
      if (f) await mount(id, f.name, f.bytes);
    } catch (e) { toast(errorText(e), 'err'); }
  };

  /** the range typed, in order; null (and said) when it is none */
  const range = (): [number, number] | null => {
    const a = typedAddress(from), b = typedAddress(to);
    if (a == null || b == null) { toast(`${a == null ? from || 'The first address' : to || 'The last address'} is not an address: give it in hex, as $0801`, 'warn'); return null; }
    return a <= b ? [a, b] : [b, a];
  };
  const read = async (): Promise<{ a: number; b: number; bytes: Uint8Array } | null> => {
    const r0 = range();
    if (!r0) return null;
    const [a, b] = r0;
    const r = await ultimateDo(`Reading $${h4(a)}-$${h4(b)}`, { op: 'read', from: a, to: b, pause: hold });
    if (!r.ok) { toast(r.error, 'err'); return null; }
    return r.bytes ? { a, b, bytes: r.bytes } : null;
  };
  const what = (a: number, b: number) => `$${h4(a)}-$${h4(b)}, ${fmtBytes(b - a + 1)}: the memory of ${ultimateName(host)} as its bus showed it${hold ? ', the CPU held meanwhile' : ''} (ROM and I/O where the program has them banked in)`;
  const openRead = async () => {
    const m = await read();
    if (!m || !onOpen) return;
    onOpen(ultimateDumpName(m.a, m.b), makePrg(m.a, m.bytes), what(m.a, m.b));
  };
  const saveRead = async () => {
    const m = await read();
    if (!m || !kr) return;
    try {
      const r = await kr.saveFile({ name: ultimateDumpName(m.a, m.b), bytes: makePrg(m.a, m.bytes), title: 'Save the memory read as a PRG' });
      if (r) toast(`Saved ${r.path} (${what(m.a, m.b)})`, 'ok');
    } catch (e) { toast(errorText(e), 'err'); }
  };
  /** the program's files compared with the memory where they load, each read with the CPU held (when Hold is on) */
  const compare = async () => {
    const out: Diff[] = [];
    for (const f of files) {
      if (!f.bytes.length) continue;
      const end = Math.min(0xffff, f.load + f.bytes.length - 1);
      const r = await ultimateDo(`Comparing ${f.name}`, { op: 'read', from: f.load, to: end, pause: hold });
      if (!r.ok) { toast(r.error, 'err'); setDiffs(out.length ? out : null); return; }
      const mem = r.bytes ?? new Uint8Array(0);
      let differ = 0, first: number | null = null;
      for (let i = 0; i < mem.length; i++) if (mem[i] !== f.bytes[i]) { differ++; first ??= f.load + i; }
      out.push({ name: f.name, same: differ === 0, differ, total: mem.length, first });
    }
    setDiffs(out);
    const bad = out.filter(d => !d.same);
    toast(!out.length ? 'There is no program in the window to compare with' : bad.length ? `${bad.length} of ${out.length} file${out.length === 1 ? '' : 's'} differ from the C64 Ultimate's memory: the window lists them` : `The C64 Ultimate's memory has the program's ${out.length === 1 ? 'file' : `${out.length} files`} byte for byte`, !out.length ? 'warn' : bad.length ? 'info' : 'ok');
  };
  const poke = async () => {
    const a = typedAddress(pokeAt), b = typedBytes(pokeBytes);
    if (a == null) { toast(`${pokeAt || 'The address'} is not an address: give it in hex, as $d020`, 'warn'); return; }
    if (!b) { toast('Give the bytes in hex, two digits each, as a9 00 or $a9,$00', 'warn'); return; }
    if (a + b.length > 0x10000) { toast(`${b.length} bytes from $${h4(a)} go past $ffff`, 'warn'); return; }
    const r = await ultimateDo(`Writing at $${h4(a)}`, { op: 'write', parts: [{ address: a, bytes: b }] });
    toast(r.ok ? `${b.length} byte${b.length === 1 ? '' : 's'} written at $${h4(a)}${b.length > 1 ? `-$${h4(a + b.length - 1)}` : ''} of the C64 Ultimate's memory, as its bus has it now` : r.error, r.ok ? 'ok' : 'err');
  };
  const type = async () => {
    if (!text) return;
    const r = await ultimateDo('Typing', { op: 'type', text: ret ? `${text}\n` : text });
    toast(r.ok ? `${text}${ret ? ' and RETURN' : ''} typed on the C64 Ultimate (${r.typed} keys through the KERNAL's keyboard buffer)` : r.error, r.ok ? 'ok' : 'err');
    if (r.ok) setText('');
  };

  const drives = u.drives.filter(d => d.id === 'a' || d.id === 'b');
  return (
    <Modal title="C64 Ultimate" onClose={onClose} wide className="ult-modal">
      <div className="modal-body ult-body">
        <section className="ult-sec" aria-label="Connection">
          <div className="ult-row">
            <label className="ult-field grow"><span>Address</span>
              <input ref={addrRef} className="mono" value={addr} placeholder="192.168.1.64" spellCheck={false} aria-label="Address of the C64 Ultimate" onChange={e => setAddr(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void connect(); }} /></label>
            <label className="ult-field"><span>Network password</span>
              <input className="mono" type="password" value={pw} placeholder="none" autoComplete="off" aria-label="Network password of the C64 Ultimate" title="Only when the device has a network password set (its Network settings). Kept as typed in the app's settings on this computer" onChange={e => setPw(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void connect(); }} /></label>
            <button className="btn small primary" disabled={busy} onClick={() => void connect()} title={changed ? 'Keep this address in the settings and ask the device there what it is' : 'Ask the device what it is and what is in its drives, anew'}>{changed || !u.info ? 'Connect' : 'Refresh'}</button>
            <button className="btn small" disabled={finding} onClick={() => void find()} title="Ask the local network which C64 Ultimates are on it (each answers on UDP port 64; firmware 3.11 and later of an Ultimate-II+ and Ultimate 64, any of a Commodore 64 Ultimate; unless the service is switched off in its Network settings)">{finding ? 'Looking…' : 'Find on the network'}</button>
          </div>
          {found && <div className="ult-found" role="list" aria-label="C64 Ultimates found">
            {found.length ? found.map(f => <button key={f.id ?? f.address} role="listitem" className="ult-found-row" onClick={() => { setAddr(f.address); setFound(null); void onAddress(f.address, pw); }} title="Use this address">
              <Icon name="ultimate" size={14} /><b className="mono">{f.address}</b><span>{ultimateTitle(f)}{f.password ? ' · has a network password' : ''}</span></button>)
              : <p className="ult-note">No C64 Ultimate answered on this computer's network. One in another network (behind a router of its own) does not hear the search: give its address instead.</p>}
          </div>}
          <p className={cx('ult-status', u.error && !u.info && 'bad', u.info && 'ok')} role="status" aria-label="C64 Ultimate status">
            {busy ? `${u.busy}…` : u.info ? `Connected: ${ultimateTitle(u.info)}${u.info.core ? `, core ${u.info.core}` : ''} at ${u.at}` : u.error ? u.error : set ? 'Not asked yet' : 'No address is set: give the device\'s IP address (it shows it in its menu: F2, Network settings) or find it on the network.'}
          </p>
          {u.info && u.error && !busy && <p className="ult-status bad" role="alert">{u.error}</p>}
        </section>

        <section className="ult-sec" aria-label="Machine">
          <h3>The C64</h3>
          <div className="ult-row wrap">
            <button className="btn small primary" disabled={!on || u.info?.whole === false} onClick={() => { onClose(); ultimateScreen(); }}
              title={u.info?.whole === false ? 'A 1541 Ultimate in a real C64 has no picture or sound to send: the C64\'s own video output has them. An Ultimate 64 and a Commodore 64 Ultimate send theirs' : 'The C64\'s picture and sound in a window of their own, as the device sends them over the network; the window stays open beside the code. The device sends them through its Ethernet port only: it needs a network cable, also when it is reached over Wi-Fi'}><Icon name="screen" size={13} />Show its screen</button>
            <button className="btn small" disabled={!on} onClick={() => void machine('reset', 'Resetting', 'The C64 is reset')} title="The C64's reset line: the program in memory stays, the C64 starts anew"><Icon name="reset" size={13} />Reset</button>
            <button className="btn small" disabled={!on} onClick={() => void machine('reboot', 'Rebooting', 'The C64 is rebooted: the device\'s cartridge set up anew, then a reset')} title="The device sets its cartridge up anew (as its settings say), then resets the C64">Reboot</button>
            <button className="btn small" disabled={!on} onClick={() => void machine('pause', 'Pausing', 'The C64 is paused: its CPU is held (the timers go on)')} title="Hold the CPU (DMA): the picture stands still, the timers go on"><Icon name="pause" size={13} />Pause</button>
            <button className="btn small" disabled={!on} onClick={() => void machine('resume', 'Resuming', 'The C64 runs on')} title="Let the CPU go on"><Icon name="play" size={13} />Resume</button>
            <button className="btn small" disabled={!on} onClick={() => void machine('menu_button', 'Pressing the menu button', 'The menu button is pressed: the Ultimate\'s menu is on the C64\'s screen, or away again')} title="The device's menu button: its menu on the C64's screen, or away again">Menu button</button>
            {u.info?.whole && <button className="btn small" disabled={!on} onClick={() => void machine('poweroff', 'Switching off', 'The C64 is switched off')} title="Switch the machine off (a device that is the whole C64 only)">Power off</button>}
          </div>
        </section>

        <section className="ult-sec" aria-label="Send">
          <h3>Send to it</h3>
          <div className="ult-row wrap">
            {onRun && <button className="btn small primary" disabled={!on} onClick={() => { onClose(); onRun(); }} title={runWhat}><Icon name="play" size={13} />Build &amp; Run on it</button>}
            <button className="btn small" disabled={!on} onClick={() => void ultimateSendFile(host, toast)} title="A .prg is put in memory and run, a .crt started as a cartridge, a disk image put in drive A, a .sid or .mod played by the device's player">Send a file…</button>
          </div>
        </section>

        <section className="ult-sec" aria-label="Drives">
          <h3>Its drives</h3>
          {(disks.length > 0 || onMountDisks) && <UltimateDisks host={host} toast={toast} disks={disks} mimirAt={diskAt} onPut={onPutDisk} onMount={on || disks.length ? onMountDisks : null} className="ult-drive-disks" />}
          {drives.length ? drives.map(d => { const id = d.id as 'a' | 'b'; return (
            <div key={d.id} className="ult-drive">
              <span className="ult-drive-text" title={d.path ? `${d.path}/${d.image}` : undefined}><Icon name="disk" size={14} />{ultimateDriveText(d)}</span>
              {disk && <button className="btn small" disabled={!on} onClick={() => void mount(id, disk.name, disk.bytes, id === 'a' ? disk.bytes : null)} title={`Put ${disk.name}, the disk in Mimir's drive 8, in this drive: a copy on the device`}>Put {disk.name} in it</button>}
              <button className="btn small" disabled={!on} onClick={() => void mountPicked(id)} title="Put a disk image from this computer in this drive: a copy on the device. The dialog opens where the disk mounted in Mimir is, else where a disk image was last picked">Image…</button>
              <button className="btn small" disabled={!on || !d.image} onClick={() => void drive(id, 'eject', 'the disk is taken out')} title="Take the disk out"><Icon name="eject" size={13} />Eject</button>
              <button className="btn small" disabled={!on} onClick={() => void drive(id, d.enabled ? 'off' : 'on', d.enabled ? 'switched off (not on the serial bus)' : 'switched on')} title={d.enabled ? 'Switch the drive off: it is not on the serial bus then' : 'Switch the drive on'}>{d.enabled ? 'Switch off' : 'Switch on'}</button>
              <button className="btn small" disabled={!on || !d.enabled} onClick={() => void drive(id, 'reset', 'reset')} title="Reset the drive: a loader's code in it is over">Reset</button>
            </div>); })
            : <p className="ult-note">{u.info ? 'The device named no drives.' : 'Shown once the device has answered.'}</p>}
        </section>

        <section className="ult-sec" aria-label="Memory">
          <h3>The C64's memory</h3>
          <div className="ult-row wrap">
            <label className="ult-field narrow"><span>From</span><input className="mono" value={from} spellCheck={false} aria-label="Read from" onChange={e => setFrom(e.target.value)} /></label>
            <label className="ult-field narrow"><span>To</span><input className="mono" value={to} spellCheck={false} aria-label="Read to" onChange={e => setTo(e.target.value)} /></label>
            <label className="check" title="Hold the CPU while the memory is read, so that all of it is of one moment; it runs on afterwards. Off: a paused C64 stays paused, a running one is read as it runs"><input type="checkbox" checked={hold} onChange={e => setHold(e.target.checked)} />Hold the CPU meanwhile</label>
            {onOpen && <button className="btn small" disabled={!on} onClick={() => void openRead()} title="Read this memory from the running C64 and open it as a program of its own, to analyse and take apart">Open as a program</button>}
            <button className="btn small" disabled={!on} onClick={() => void saveRead()} title="Read this memory and save it as a PRG that loads where it was read">Save as PRG…</button>
            {files.length > 0 && <button className="btn small" disabled={!on} onClick={() => void compare()} title="Read the memory where the program's files load and say what differs from the files: what the running program has changed, or that it is another program">Compare with the program</button>}
          </div>
          <p className="ult-note">Read through DMA: what the C64's bus shows, so ROM and I/O where the program has them banked in, not the RAM under them. The CIAs' interrupt registers and the VIC-II's collision registers are left alone (a read would change them) and given as 0.</p>
          {diffs && <ul className="ult-diffs" aria-label="Compared with the program">{diffs.map(d => <li key={d.name} className={d.same ? 'same' : 'differs'}>
            <b>{d.name}</b>: {d.same ? `the same, ${fmtBytes(d.total)}` : `${d.differ} of ${d.total} bytes differ, the first at $${h4(d.first!)}`}
            {!d.same && onShow && <button className="btn small" onClick={() => { onClose(); onShow(d.first!); }}>Show ${h4(d.first!)}</button>}</li>)}</ul>}
          <div className="ult-row wrap">
            <label className="ult-field narrow"><span>Write at</span><input className="mono" value={pokeAt} spellCheck={false} aria-label="Write at" onChange={e => setPokeAt(e.target.value)} /></label>
            <label className="ult-field grow"><span>Bytes (hex)</span><input className="mono" value={pokeBytes} spellCheck={false} aria-label="Bytes to write" onChange={e => setPokeBytes(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void poke(); }} /></label>
            <button className="btn small" disabled={!on} onClick={() => void poke()} title="Write these bytes into the running C64's memory through DMA: RAM, or the I/O registers where I/O is banked in ($d020: the border). $00/$01 cannot be written this way">Write</button>
          </div>
        </section>

        <section className="ult-sec" aria-label="Keyboard">
          <h3>Its keyboard</h3>
          <div className="ult-row wrap">
            <label className="ult-field grow"><span>Type</span><input className="mono" value={text} placeholder={'load"$",8'} spellCheck={false} aria-label="Text to type on the C64" onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void type(); }} /></label>
            <label className="check"><input type="checkbox" checked={ret} onChange={e => setRet(e.target.checked)} />RETURN after it</label>
            <button className="btn small" disabled={!on || !text} onClick={() => void type()} title="Typed through the KERNAL's keyboard buffer ($0277, ten keys at a time): it works at READY and in programs that read the keyboard through the KERNAL">Type it</button>
          </div>
        </section>
      </div>
    </Modal>
  );
}
