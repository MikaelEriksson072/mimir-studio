/* Export to a disk image (the Assembler, spec 10.7): the program the sources make and any of the project's files on a
 * D64 or a D81, in the order chosen, each with the name the disk lists it by, its type (PRG, SEQ, USR) and how its bytes
 * go on: as they are, after a load address (where the program has them, or one typed in), or a .sid's music at its
 * address. The disk is made in out\ beside the main file or saved where the user chooses, and can be started in VICE.
 * With music for more SIDs than one on it, the box says which, and how a VICE the user starts is set for them.
 * The program is built with KickAss.jar or 64tass when the disk is made (AssemblerView); until then its size is the one
 * Mimir's check gives. Core asm-disk.ts names the files, says how each goes on at first and makes the image. */
import { useEffect, useMemo, useState } from 'react';
import {
  ASM_DISK_INFO, ASM_TEXT, asmDiskBlocks, asmDiskBytes, asmDiskDefaults, asmDiskImage, asmDiskName, asmDiskNameProblem, asmDiskSids, h4, isProjectFile,
  type AsmCheck, type AsmDiskFile, type AsmDiskHow, type AsmDiskType,
} from '@mimir/core';
import type { AsmEntry } from '../../shared/ipc';
import { Icon } from '../lib/icons';
import { cx, fmtBytes } from '../lib/util';
import { viceStartSays } from '../lib/c64-sids';
import { Modal } from './Modal';
import { ViceSids } from './ViceSids';

type DiskKind = 'd64' | 'd81';
/** what is made: the disk, its files in their order (the program's path null: built when the disk is made), where it
 *  goes, whether VICE starts it, and the SIDs besides the C64's own that its music is for (VICE is started with them) */
export interface AsmDiskChoice {
  kind: DiskKind; name: string; id: string;
  files: { path: string | null; name: string; type: AsmDiskType; bytes: Uint8Array | null }[];
  where: 'out' | 'save'; run: boolean; sids: number[];
}

export interface AsmDiskExportProps {
  /** the main file, and Mimir's check of the program (its size; where data files are in it) */
  main: string;
  check: AsmCheck | null;
  /** the folder's files, and how one is read */
  entries: readonly AsmEntry[];
  read: (path: string) => Promise<Uint8Array | null>;
  /** a file to put on the disk at first (Put on a disk image… in its menu) */
  start: string | null;
  /** what is at work (building, making the disk) */
  busy: string | null;
  /** the user's own arguments for VICE (Settings) */
  viceArgs: string;
  onMake: (c: AsmDiskChoice) => void;
  onClose: () => void;
}

const PROGRAM = '\u0000program';
interface Row { key: string; path: string | null; size: number; on: boolean; file: AsmDiskFile; atText: string; bytes: Uint8Array | null | undefined }

const parseAddr = (s: string): number | null => { const t = s.trim().replace(/^\$|^0x/i, ''); return /^[0-9a-f]{1,4}$/i.test(t) ? parseInt(t, 16) : null; };
const HOW_LABEL: Record<AsmDiskHow, string> = { as: 'as it is', load: 'after a load address', music: 'its music, at its address' };

export function AsmDiskExport(p: AsmDiskExportProps) {
  const stem = p.main.replace(/^.*\//, '').replace(/\.[^.]*$/, '') || 'program';
  const prg = p.check?.ok ? p.check.asm.prg ?? null : null;
  const [kind, setKind] = useState<DiskKind>('d64');
  const [name, setName] = useState(asmDiskName(stem));
  const [id, setId] = useState('01');
  const [where, setWhere] = useState<'out' | 'save'>('out');
  const [run, setRun] = useState(false);
  const [texts, setTexts] = useState(false);
  const [rows, setRows] = useState<Row[]>(() => [
    { key: PROGRAM, path: null, size: prg?.length ?? 0, on: !!prg, file: { name: asmDiskName(stem), type: 'PRG', how: 'as', at: prg ? prg[0] | (prg[1] << 8) : null }, atText: '', bytes: prg },
    ...p.entries.filter(e => !e.dir && !isProjectFile(e.path)).sort((a, b) => Number(ASM_TEXT.test(a.path)) - Number(ASM_TEXT.test(b.path)) || a.path.localeCompare(b.path))
      .map((e): Row => ({ key: e.path, path: e.path, size: e.size, on: e.path === p.start, file: { name: asmDiskName(e.path), type: 'PRG', how: 'as', at: null }, atText: '', bytes: undefined })),
  ]);
  const set = (key: string, f: (r: Row) => Partial<Row>) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...f(r) } : r)));

  // a file put on the disk is read, and gets how it goes on at first (its name another than the others')
  useEffect(() => {
    for (const r of rows) {
      if (!r.on || r.bytes !== undefined || !r.path) continue;
      const path = r.path;
      set(r.key, () => ({ bytes: null }));
      void p.read(path).then(bytes => setRows(rs => {
        const taken = rs.filter(x => x.on && x.key !== path).map(x => x.file.name.toUpperCase());
        return rs.map(x => {
          if (x.key !== path) return x;
          if (!bytes) return { ...x, bytes: null, on: false };
          const d = asmDiskDefaults(path, bytes, p.check);
          let n = d.name;
          for (let k = 2; taken.includes(n.toUpperCase()); k++) n = `${d.name.slice(0, 16 - String(k).length - 1)} ${k}`;
          return { ...x, bytes, file: { ...d, name: n }, atText: d.at != null && d.how === 'load' ? `$${h4(d.at)}` : '' };
        });
      }));
    }
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  /** a file put on the disk goes after those on it already (the list's top is the disk, in the order chosen) */
  const tick = (key: string, on: boolean) => setRows(rs => {
    const r = rs.find(x => x.key === key);
    if (!r) return rs;
    if (!on) return rs.map(x => (x.key === key ? { ...x, on } : x));
    const rest = rs.filter(x => x.key !== key), last = rest.reduce((n, x, i) => (x.on ? i : n), -1);
    return [...rest.slice(0, last + 1), { ...r, on }, ...rest.slice(last + 1)];
  });
  const move = (key: string, by: -1 | 1) => setRows(rs => {
    const i = rs.findIndex(r => r.key === key), j = i + by;
    if (i < 0 || j < 0 || j >= rs.length) return rs;
    const n = [...rs];
    [n[i], n[j]] = [n[j], n[i]];
    return n;
  });

  const on = useMemo(() => rows.filter(r => r.on), [rows]);
  /** each file's bytes on the disk (the program's as the check makes it, until it is built), or what is wrong */
  const made = useMemo(() => on.map(r => {
    if (r.bytes === undefined || r.bytes === null) return { r, bytes: null, problem: r.bytes === null && r.path ? 'reading…' : null };
    const b = r.path ? asmDiskBytes(r.file, r.bytes) : r.bytes;
    const others = on.filter(x => x.key !== r.key).map(x => x.file.name);
    return { r, bytes: b instanceof Uint8Array ? b : null, problem: b instanceof Uint8Array ? asmDiskNameProblem(r.file.name, others) : b.problem };
  }), [on]);
  /** the SIDs the music on the disk is for, besides the C64's own */
  const sids = useMemo(() => asmDiskSids(made.map(m => ({ path: m.r.path, file: m.r.bytes ?? null, bytes: m.bytes })), p.check), [made, p.check]);
  const problemOf = new Map(made.map(m => [m.r.key, m.problem]));
  const reading = made.some(m => m.problem === 'reading…');
  const diskProblem = !name.trim() ? 'the disk needs a name' : [...name].length > 16 ? 'the disk\'s name: at most 16 characters' : !/^[\x20-\x7e]{2}$/.test(id) ? 'the ID: two characters' : null;
  const image = useMemo(() => {
    if (made.some(m => !m.bytes) || diskProblem) return null;
    return asmDiskImage(kind, name, id, made.map(m => ({ name: m.r.file.name, type: m.r.file.type, bytes: m.bytes! })));
  }, [made, kind, name, id, diskProblem]);
  const firstProblem = diskProblem ?? made.find(m => m.problem && m.problem !== 'reading…')?.problem ?? (image && 'problem' in image ? image.problem : null);
  const ready = !!image && 'bytes' in image && !p.busy && on.length > 0;
  const out = `${p.main.includes('/') ? `${p.main.slice(0, p.main.lastIndexOf('/'))}/` : ''}out/${stem}.${kind}`;
  const make = () => {
    if (!ready) return;
    p.onMake({ kind, name, id, where, run, sids, files: made.map(m => ({ path: m.r.path, name: m.r.file.name, type: m.r.file.type, bytes: m.r.path ? m.bytes : null })) });
  };
  const shown = rows.filter(r => r.on || texts || !r.path || !ASM_TEXT.test(r.path));
  const info = ASM_DISK_INFO[kind];

  return (
    <Modal title="Export to a disk image" onClose={p.onClose} className="asm-disk" wide>
      <div className="modal-body">
        <div className="ad-disk">
          <div className="seg" role="radiogroup" aria-label="Kind of disk">
            {(['d64', 'd81'] as const).map(k => <button key={k} role="radio" aria-checked={kind === k} className={cx(kind === k && 'on')} onClick={() => setKind(k)} title={`${ASM_DISK_INFO[k].blocks} blocks, ${ASM_DISK_INFO[k].files} files`}>{ASM_DISK_INFO[k].label}</button>)}
          </div>
          <label className="field"><span>Disk name</span><input className="mono" aria-label="Disk name" value={name} maxLength={16} spellCheck={false} onChange={e => setName(e.target.value.toUpperCase())} /></label>
          <label className="field ad-id"><span>ID</span><input className="mono" aria-label="ID" value={id} maxLength={2} spellCheck={false} onChange={e => setId(e.target.value.toUpperCase())} /></label>
        </div>
        <div className="ad-list" role="list" aria-label="Files on the disk">
          <div className="ad-row ad-head small muted"><span /><span>File</span><span>Name on the disk</span><span>Type</span><span>Its bytes</span><span>Blocks</span><span /></div>
          {shown.map(r => {
            const m = made.find(x => x.r.key === r.key), problem = problemOf.get(r.key);
            const sid = !!r.path && /\.sid$/i.test(r.path);
            const blocks = m?.bytes ? asmDiskBlocks(m.bytes.length) : r.on ? '…' : asmDiskBlocks(r.size);
            const label = r.path ?? `The program: ${p.main} built`;
            return (
              <div key={r.key} role="listitem" aria-label={r.path ?? 'The program'} className={cx('ad-row', !r.on && 'skip', !r.path && 'prog')}>
                <input type="checkbox" aria-label={`On the disk: ${r.path ?? 'the program'}`} checked={r.on} disabled={!r.path && !prg} onChange={e => tick(r.key, e.target.checked)} />
                <span className="ad-file" title={label}>
                  <span className="mono">{r.path ?? 'The program'}</span>
                  <small className="muted">{!r.path ? (prg ? `${p.main} built, ${fmtBytes(prg.length - 2)} from $${h4(prg[0] | (prg[1] << 8))}` : 'Mimir\'s check has problems: fix them first') : fmtBytes(r.size)}</small>
                </span>
                {r.on ? <>
                  <input className={cx('mono ad-name', problem && /name|characters|first|not "/.test(problem) && 'bad')} aria-label={`Name of ${r.path ?? 'the program'}`} value={r.file.name} maxLength={16} spellCheck={false}
                    onChange={e => set(r.key, x => ({ file: { ...x.file, name: e.target.value.toUpperCase() } }))} />
                  <select aria-label={`Type of ${r.path ?? 'the program'}`} value={r.file.type} disabled={!r.path} onChange={e => set(r.key, x => ({ file: { ...x.file, type: e.target.value as AsmDiskType } }))}>
                    {(['PRG', 'SEQ', 'USR'] as const).map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                  <span className="ad-how">
                    {r.path ? <select aria-label={`Bytes of ${r.path}`} value={r.file.how} onChange={e => set(r.key, x => ({ file: { ...x.file, how: e.target.value as AsmDiskHow } }))}>
                      {(['as', 'load', ...(sid ? ['music' as const] : [])] as const).map(h => <option key={h} value={h}>{h === 'music' && r.file.at != null ? `its music at $${h4(r.file.at)}` : HOW_LABEL[h]}</option>)}
                    </select> : <span className="small muted">with its load address</span>}
                    {r.path && r.file.how === 'load' && <input className={cx('mono ad-at', parseAddr(r.atText) == null && 'bad')} aria-label={`Load address of ${r.path}`} value={r.atText} placeholder="$c000" spellCheck={false}
                      onChange={e => { const v = e.target.value, a = parseAddr(v); set(r.key, x => ({ atText: v, file: { ...x.file, at: a } })); }} />}
                  </span>
                  <span className="mono small ad-blocks">{blocks}</span>
                  <span className="ad-move">
                    <button className="icon-btn" aria-label={`Up: ${r.path ?? 'the program'}`} title="Earlier on the disk" onClick={() => move(r.key, -1)}><Icon name="up" size={12} /></button>
                    <button className="icon-btn" aria-label={`Down: ${r.path ?? 'the program'}`} title="Later on the disk" onClick={() => move(r.key, 1)}><Icon name="down" size={12} /></button>
                  </span>
                </> : <span className="ad-off small muted">{r.path && r.bytes === null && r.on ? 'reading…' : `${typeof blocks === 'number' ? `${blocks} block${blocks === 1 ? '' : 's'}` : ''}`}</span>}
                {r.on && problem && problem !== 'reading…' && <span className="ad-problem small warn-text" role="alert">{problem}</span>}
              </div>
            );
          })}
        </div>
        <label className="check small"><input type="checkbox" checked={texts} onChange={e => setTexts(e.target.checked)} /><span>List the sources and texts too</span></label>
        <p className={cx('small', firstProblem ? 'warn-text' : 'muted')} role="status">
          {firstProblem ? firstProblem
            : reading ? 'Reading the files…'
              : image && 'bytes' in image ? `${on.length} file${on.length === 1 ? '' : 's'}, ${image.used} block${image.used === 1 ? '' : 's'}: ${image.free} of ${info.blocks} blocks free. The first file is the one LOAD"*",8,1 loads (and VICE autostarts).`
                : 'Put files on the disk: tick them in the list.'}
        </p>
        <div className="ab-row" role="radiogroup" aria-label="Where">
          <span className="ab-head">Where</span>
          <label className="check"><input type="radio" name="ad-where" checked={where === 'out'} onChange={() => setWhere('out')} /><span>In the project: <span className="mono">{out}</span></span></label>
          <label className="check"><input type="radio" name="ad-where" checked={where === 'save'} onChange={() => setWhere('save')} /><span>A file you choose…</span></label>
        </div>
        <label className="check"><input type="checkbox" checked={run} onChange={e => setRun(e.target.checked)} /><span>Start it in VICE (it autostarts the first file)</span></label>
        <ViceSids more={sids} started={viceStartSays(sids, p.viceArgs)} />
      </div>
      <div className="modal-foot">
        <span className="muted small grow">{p.busy ?? (on.some(r => !r.path) ? `The program is built with the project's assembler when the disk is made.` : '')}</span>
        <button className="btn" onClick={p.onClose}>Cancel</button>
        <button className="btn primary" disabled={!ready} onClick={make}><Icon name="disk" size={13} />{where === 'save' ? 'Make the disk…' : 'Make the disk'}</button>
      </div>
    </Modal>
  );
}
